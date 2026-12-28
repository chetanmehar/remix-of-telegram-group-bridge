import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { Query } from 'mingo';
import { ObjectId, type Db } from 'mongodb';
import { listDiscovery, requestDiscovery, saveDestinations } from './dialog-discovery.server';
import { discoveryInput, discoveryQuery } from './dialog-discovery';
import { indexSpecs } from './mongo.server';
const id = 'a'.repeat(24);
const actor = { tgId: 321, isOwner: false };
function database(account: Record<string, unknown> | Record<string, unknown>[] | null = { _id: id, user_id: 321, telegram_user_id: 321, encrypted_session_reference: 'test-only-reference', label: 'Test account', connection_status: 'connected', account_status: 'active', enabled: true }, sync: Record<string, unknown> | null = null, dialogs: Record<string, unknown>[] = []) {
  const calls: { name: string; op: string; args: unknown[] }[] = [];
  const single = Array.isArray(account) ? account[0] ?? null : account;
  const db = { collection: (name: string) => {
    const track = (op: string, args: unknown[]) => calls.push({ name, op, args });
    let filter: Record<string, unknown> = {};
    const matches = (row: Record<string, unknown>) => new Query(filter).test(name === 'telegram_accounts' && typeof row['_id'] === 'string' ? { ...row, _id: new ObjectId(row['_id']) } : row);
    const chain = { sort: () => chain, skip: () => chain, limit: () => chain, toArray: async () => name === 'telegram_accounts' ? (Array.isArray(account) ? account as Record<string, unknown>[] : account ? [account] : []).filter(matches) : name === 'telegram_dialog_syncs' ? sync && matches(sync) ? [sync] : [] : dialogs.filter(matches) };
    return { find: (...args: unknown[]) => { track('find', args); filter = args[0] as Record<string, unknown>; return chain; }, countDocuments: async () => 0, aggregate: (...args: unknown[]) => { track('aggregate', args); return { toArray: async () => [] }; },
      findOne: async (...args: unknown[]) => { track('findOne', args); filter = args[0] as Record<string, unknown>; return name === 'user_authorizations' ? { user_id: 321, status: 'approved' } : name === 'users' ? { account_status: 'active' } : name === 'telegram_accounts' ? single && matches(single) ? single : null : sync; },
      updateOne: async (...args: unknown[]) => { track('updateOne', args); return { matchedCount: 1 }; } };
  } } as unknown as Db;
  return { db, calls };
}
beforeEach(() => vi.stubEnv('OWNER_TELEGRAM_ID', '1000000001'));
afterEach(() => vi.unstubAllEnvs());
describe('account discovery security and queue contracts (not live MongoDB/Telegram)', () => {
  it('only reads accounts belonging to the signed-in user and filters catalogue by those IDs', async () => {
    const { db, calls } = database(); await listDiscovery(db, actor, {});
    expect(calls.find(c => c.name === 'telegram_accounts' && c.op === 'find')?.args[0]).toMatchObject({ $or: [{ user_id: 321, assigned_user_id: { $in: [null, 321] } }, { assigned_user_id: 321, authorized_user_ids: 321 }] });
    expect(calls.find(c => c.name === 'telegram_account_dialogs' && c.op === 'find')?.args[0]).toEqual({ account_id: { $in: [id] }, type: { $nin: ['private', 'bot'] }, access_status: 'accessible' });
  });
  it('marks source chats on every account the viewer connected, never on an assigned account, and never lists private chats', async () => {
    const d = (title: string, type: string, user = 321) => ({ _id: new ObjectId(), account_id: id, user_id: user, telegram_chat_id: title, title, type, access_status: 'accessible', owner_role: 'owner' });
    const rows = [d('Own bot', 'bot'), d('Own private', 'private'), d('Own channel', 'channel'), d('Own group', 'supergroup')];
    const sources = async (account?: Record<string, unknown>, who = actor, admin = false, query: unknown = { sources: '1' }) => (await listDiscovery(database(account, null, rows).db, who, query, admin)).items.filter(i => i.source).map(i => i.title).sort();
    const own = { _id: id, user_id: 321, telegram_user_id: 321, label: 'Own', connection_status: 'connected', account_status: 'active', enabled: true };
    expect(await sources(own)).toEqual(['Own bot', 'Own channel', 'Own group']);
    expect((await listDiscovery(database(own, null, rows).db, actor, { sources: '1' })).items.map(i => i.title)).not.toContain('Own private');
    // Without the source flag (group managers) nothing is a source and bots stay hidden.
    expect((await listDiscovery(database(own, null, rows).db, actor, {})).items.map(i => [i.title, i.source])).toEqual([['Own channel', false], ['Own group', false]]);
    // A second Telegram identity connected by the same user is that user's account too.
    expect(await sources({ ...own, telegram_user_id: 999 })).toEqual(['Own bot', 'Own channel', 'Own group']);
    // An account connected by someone else and assigned here: destinations stay listed, no source chats.
    const assigned = { ...own, user_id: 999, telegram_user_id: 999, assigned_user_id: 321, authorized_user_ids: [321] };
    rows.forEach(r => { r.user_id = 999; });
    expect(await sources(assigned)).toEqual([]);
    expect((await listDiscovery(database(assigned, null, rows).db, actor, { sources: '1' })).items.map(i => i.title)).toEqual(['Own channel', 'Own group']);
    // The Owner's admin view never exposes anyone's source chats.
    expect(await sources(assigned, { tgId: 1000000001, isOwner: true }, true)).toEqual([]);
  });
  it('offers as sources only chats the account owns or administers, with the verified role, and never labels an unverified chat', async () => {
    const d = (title: string, type: string, owner_role?: string) => ({ _id: new ObjectId(), account_id: id, user_id: 321, telegram_chat_id: title, title, type, access_status: 'accessible', ...(owner_role ? { owner_role } : {}) });
    const rows = [d('Created group', 'supergroup', 'owner'), d('Admin channel', 'channel', 'admin'), d('Joined group', 'supergroup', 'member'), d('Joined channel', 'channel', 'member'), d('Old row group', 'group'), d('Partial channel', 'channel', 'unverified'), d('My bot', 'bot', 'owner'), d('Some bot', 'bot', 'member'), d('Old row bot', 'bot')];
    const own = { _id: id, user_id: 321, telegram_user_id: 321, label: 'Own', connection_status: 'connected', account_status: 'active', enabled: true };
    const r = await listDiscovery(database(own, null, rows).db, actor, { sources: '1' });
    const by = (t: string) => r.items.find(i => i.title === t);
    expect(r.items.filter(i => i.source).map(i => [i.title, i.owner_role]).sort()).toEqual([['Admin channel', 'admin'], ['Created group', 'owner'], ['My bot', 'owner']]);
    expect(r.items.filter(i => i.source_unverified).map(i => i.title).sort()).toEqual(['Old row bot', 'Old row group', 'Partial channel']);
    expect(r.items.filter(i => i.source_unverified).every(i => i.owner_role === 'unverified' && !i.source)).toBe(true);
    // Merely joined chats are never sources; a bot the account only chatted with is not listed at all.
    expect(by('Joined group')).toMatchObject({ source: false, source_unverified: false, owner_role: 'member' });
    expect(by('Joined channel')).toMatchObject({ source: false, source_unverified: false });
    expect(by('Some bot')).toBeUndefined();
  });
  it('two users (one the Owner) with two connected accounts each see only their own accounts\' source chats', async () => {
    const owner = { tgId: 1000000001, isOwner: true }, user = { tgId: 555, isOwner: false };
    const o1 = id, o2 = 'b'.repeat(24), u1 = 'c'.repeat(24), u2 = 'd'.repeat(24);
    const acc = (_id: string, by: number, tg: number, label: string, extra: Record<string, unknown> = {}) => ({ _id, user_id: by, telegram_user_id: tg, label, phone_masked: `+91•••${tg % 1000}`, connection_status: 'connected', account_status: 'active', enabled: true, ...extra });
    const d = (title: string, type: string, account_id: string, by: number) => ({ _id: new ObjectId(), account_id, user_id: by, telegram_chat_id: title, title, type, access_status: 'accessible', owner_role: 'owner' });
    const all = [acc(o1, 1000000001, 1000000001, 'Owner Main'), acc(o2, 1000000001, 777, 'Owner Second'), acc(u1, 555, 555, 'User Main'), acc(u2, 555, 888, 'User Second')];
    const rows = [d('O1 group', 'supergroup', o1, 1000000001), d('O1 bot', 'bot', o1, 1000000001), d('O2 channel', 'channel', o2, 1000000001), d('O2 bot', 'bot', o2, 1000000001), d('U1 group', 'group', u1, 555), d('U1 bot', 'bot', u1, 555), d('U2 channel', 'channel', u2, 555), d('U2 bot', 'bot', u2, 555)];
    const run = async (who: typeof owner, accounts = all) => { const r = await listDiscovery(database(accounts, null, rows).db, who, { sources: '1' }); return { titles: r.items.map(i => i.title).sort(), sources: r.items.filter(i => i.source).map(i => `${i.title}@${i.account_id}`).sort(), accounts: r.accounts.map(a => [a.label, a.phone_masked, a.source]), state: r.source_account?.state, message: r.source_account?.message ?? '' }; };
    // The Owner login is not restricted to the OWNER_TELEGRAM_ID account: both accounts the Owner connected feed the list, each chat tied to its account.
    const o = await run(owner);
    expect(o.sources).toEqual([`O1 bot@${o1}`, `O1 group@${o1}`, `O2 bot@${o2}`, `O2 channel@${o2}`]);
    expect(o.titles).toEqual(['O1 bot', 'O1 group', 'O2 bot', 'O2 channel']);
    expect(o.accounts).toEqual([['Owner Main', '+91•••1', 'ready'], ['Owner Second', '+91•••777', 'ready']]);
    expect(o.state).toBe('ready');
    const u = await run(user);
    expect(u.sources).toEqual([`U1 bot@${u1}`, `U1 group@${u1}`, `U2 bot@${u2}`, `U2 channel@${u2}`]);
    expect(u.titles).toEqual(['U1 bot', 'U1 group', 'U2 bot', 'U2 channel']);
    expect(u.accounts.map(a => a[0])).toEqual(['User Main', 'User Second']);
    // The user's account assigned to the Owner: usable for sending, its chats never become Owner source chats.
    const lent = all.map(a => a._id === u2 ? { ...a, assigned_user_id: 1000000001, authorized_user_ids: [1000000001] } : a);
    const withLent = await run(owner, lent);
    expect(withLent.sources).toEqual(o.sources);
    expect(withLent.titles).not.toContain('U2 bot');
    expect(withLent.accounts.find(a => a[0] === 'User Second')?.[2]).toBeUndefined();
    expect((await run(user, lent)).sources).toEqual([`U1 bot@${u1}`, `U1 group@${u1}`]);
    // One account down: only that account's chats disappear, the other keeps working; nothing is borrowed from anyone else.
    for (const broken of [{ connection_status: 'disconnected' }, { account_status: 'expired' }, { enabled: false }, { owner_enabled: false }]) {
      const r = await run(owner, all.map(a => a._id === o1 ? { ...a, ...broken } : a));
      expect(r.sources).toEqual([`O2 bot@${o2}`, `O2 channel@${o2}`]); expect(r.titles).not.toContain('O1 bot');
      expect(r.accounts.find(a => a[0] === 'Owner Main')?.[2]).toBe('unavailable'); expect(r.state).toBe('ready');
    }
    // Every own account down, or none connected: clear message, no chats, no fallback to the other user's accounts.
    const down = await run(owner, all.map(a => a.user_id === 1000000001 ? { ...a, connection_status: 'disconnected' } : a));
    expect(down.sources).toEqual([]); expect(down.state).toBe('unavailable'); expect(down.message).toMatch(/None of the Telegram accounts you connected/);
    const none = await run(owner, all.filter(a => a.user_id === 555));
    expect(none.sources).toEqual([]); expect(none.titles).toEqual([]); expect(none.state).toBe('missing'); expect(none.message).toMatch(/not connected a Telegram account yet/);
    // Group managers and the admin view get no source information at all.
    const plain = await listDiscovery(database(all, null, rows).db, owner, {});
    expect(plain.source_account).toBeUndefined(); expect(plain.accounts.every(a => a.source === undefined)).toBe(true);
  });
  it('rejects another account selection before reading its catalogue', async () => {
    const { db, calls } = database(); await expect(listDiscovery(db, actor, { account_id: 'b'.repeat(24) })).rejects.toMatchObject({ status: 404 });
    expect(calls.some(c => c.name === 'telegram_account_dialogs')).toBe(false);
  });
  it('manual sync writes a durable marker, not a fake scan or client-supplied session', async () => {
    const { db, calls } = database(); expect(await requestDiscovery(db, actor, { account_id: id })).toMatchObject({ status: 'queued' });
    expect(calls.find(c => c.op === 'updateOne')?.args[0]).toMatchObject({ $or: [{ user_id: 321, assigned_user_id: { $in: [null, 321] } }, { assigned_user_id: 321, authorized_user_ids: 321 }], connection_status: 'connected', enabled: true });
    expect(calls.find(c => c.op === 'updateOne')?.args[1]).toMatchObject({ $set: { discovery_registered: true, discovery_requested_at: expect.any(Date) } });
  });
  it('manual sync does not reset a retry or bypass a Telegram flood wait', async () => {
    const { db, calls } = database(undefined, { status: 'retry' });
    expect(await requestDiscovery(db, actor, { account_id: id })).toMatchObject({ status: 'already_queued' }); expect(calls.some(c => c.op === 'updateOne')).toBe(false);
  });
  it('disconnected accounts cannot start discovery', async () => {
    const { db } = database({ _id: id, user_id: 321, telegram_user_id: 321, connection_status: 'disconnected' }); await expect(requestDiscovery(db, actor, { account_id: id })).rejects.toMatchObject({ status: 409 });
  });
  it('unknown/unowned accounts cannot be synced', async () => {
    const { db, calls } = database(null); await expect(requestDiscovery(db, actor, { account_id: id })).rejects.toMatchObject({ status: 404 });
    expect(calls.find(c => c.name === 'telegram_accounts')?.args[0]).toMatchObject({ $or: [{ user_id: 321, assigned_user_id: { $in: [null, 321] } }, { assigned_user_id: 321, authorized_user_ids: 321 }] });
  });
  it('Owner reads all nonremoved accounts, still filtering catalogue by their real IDs', async () => {
    const { db, calls } = database(); await listDiscovery(db, { ...actor, isOwner: true }, {}, true);
    expect(calls.find(c => c.name === 'telegram_accounts' && c.op === 'find')?.args[0]).not.toHaveProperty('user_id');
  });
  it('Owner Mini App is scoped to the opener\'s own accounts, not all managed accounts', async () => {
    const { db, calls } = database(); await listDiscovery(db, { ...actor, isOwner: true }, {});
    const filter = calls.find(c => c.name === 'telegram_accounts' && c.op === 'find')?.args[0];
    expect(filter).toMatchObject({ $or: [{ user_id: 321, assigned_user_id: { $in: [null, 321] } }, { assigned_user_id: 321, authorized_user_ids: 321 }] }); expect(filter).not.toHaveProperty('telegram_user_id');
  });
  it('every Telegram account the user connected is listed, including a second Telegram identity', async () => {
    const { db } = database({ _id: id, user_id: 321, telegram_user_id: 654, connection_status: 'expired', account_status: 'inactive', enabled: false });
    expect((await listDiscovery(db, actor, {})).accounts).toMatchObject([{ account_id: id, connection_status: 'expired', enabled: false }]);
  });
  it('accounts of another user never expose their dialogs', async () => {
    const { db } = database({ _id: id, user_id: 999, telegram_user_id: 321 });
    expect((await listDiscovery(db, actor, {})).accounts).toEqual([]);
    await expect(requestDiscovery(db, actor, { account_id: id })).rejects.toMatchObject({ status: 404 });
  });
  it('shows an Owner-assigned account and its original-owner dialogs only to the assignee', async () => {
    const assigned = { _id: id, user_id: 999, assigned_user_id: 321, authorized_user_ids: [321], telegram_user_id: 888, encrypted_session_reference: 'test-only-reference', label: 'Assigned', connection_status: 'connected', account_status: 'active', enabled: true };
    const dialog = { _id: 'b'.repeat(24), account_id: id, user_id: 999, telegram_chat_id: '-1001', title: 'Assigned group', access_status: 'accessible', type: 'supergroup', send_permission: 'allowed' };
    const { db } = database(assigned, null, [dialog]);
    const result = await listDiscovery(db, actor, {});
    expect(result.accounts.map(a => a.account_id)).toEqual([id]);
    expect(result.items.map(d => d.title)).toEqual(['Assigned group']);
    await expect(requestDiscovery(db, actor, { account_id: id })).resolves.toMatchObject({ status: 'queued' });
  });
  it('removes the original normal user from discovery after exclusive reassignment', async () => {
    const { db } = database({ _id: id, user_id: 321, assigned_user_id: 999, authorized_user_ids: [999], telegram_user_id: 321 });
    expect((await listDiscovery(db, actor, {})).accounts).toEqual([]);
  });
  it('missing MTProto session cannot start discovery', async () => {
    const { db } = database({ _id: id, user_id: 321, telegram_user_id: 321, connection_status: 'connected', account_status: 'active', enabled: true });
    await expect(requestDiscovery(db, actor, { account_id: id })).rejects.toMatchObject({ status: 409 });
  });
  it('saves multiple verified destinations on the same account and reads them back', async () => {
    const { ObjectId } = await import('mongodb');
    const targets = ['b'.repeat(24), 'c'.repeat(24)];
    const { db, calls } = database(undefined, null, targets.map(t => ({ _id: new ObjectId(t), account_id: id, user_id: 321, access_status: 'accessible', type: 'supergroup', send_permission: 'allowed' })));
    expect(await saveDestinations(db, actor, { account_id: id, destination_ids: targets })).toEqual({ account_id: id, destination_ids: targets });
    expect(calls.find(c => c.op === 'updateOne')?.args[0]).toMatchObject({ $or: [{ user_id: 321, assigned_user_id: { $in: [null, 321] } }, { assigned_user_id: 321, authorized_user_ids: 321 }] });
    expect(calls.find(c => c.op === 'updateOne')?.args[1]).toMatchObject({ $set: { forwarding_destination_ids: targets } });
    const readback = database({ _id: id, user_id: 321, telegram_user_id: 321, forwarding_destination_ids: targets });
    expect((await listDiscovery(readback.db, actor, {})).accounts[0]?.destination_ids).toEqual(targets);
  });
  it('rejects groups whose send permission is unverified or that are channels', async () => {
    const { ObjectId } = await import('mongodb'); const a = 'b'.repeat(24), b = 'c'.repeat(24);
    const { db, calls } = database(undefined, null, [{ _id: new ObjectId(a), account_id: id, user_id: 321, access_status: 'accessible', type: 'supergroup', send_permission: 'unverified' }, { _id: new ObjectId(b), account_id: id, user_id: 321, access_status: 'accessible', type: 'channel', send_permission: 'allowed' }]);
    await expect(saveDestinations(db, actor, { account_id: id, destination_ids: [a] })).rejects.toMatchObject({ status: 403 });
    await expect(saveDestinations(db, actor, { account_id: id, destination_ids: [b] })).rejects.toMatchObject({ status: 403 });
    expect(calls.some(c => c.op === 'updateOne')).toBe(false);
  });
  it('rejects foreign-account destinations without saving', async () => {
    const { ObjectId } = await import('mongodb'); const target = 'b'.repeat(24);
    const { db, calls } = database(undefined, null, [{ _id: new ObjectId(target), account_id: 'd'.repeat(24), user_id: 654, access_status: 'accessible' }]);
    await expect(saveDestinations(db, actor, { account_id: id, destination_ids: [target] })).rejects.toMatchObject({ status: 403 });
    expect(calls.some(c => c.op === 'updateOne')).toBe(false);
  });
  it('allows clearing destinations but rejects duplicates and inaccessible chats', async () => {
    const { db } = database();
    expect(await saveDestinations(db, actor, { account_id: id, destination_ids: [] })).toMatchObject({ destination_ids: [] });
    await expect(saveDestinations(db, actor, { account_id: id, destination_ids: [id, id] })).rejects.toThrow();
    await expect(saveDestinations(db, actor, { account_id: id, destination_ids: [id] })).rejects.toMatchObject({ status: 403 });
  });
  it('public status excludes stored access hashes, cursor and session data', async () => {
    const { db } = database(undefined, { _id: id, status: 'running', cursor: { secret: 'sensitive' }, lease_owner: 'private', discovered: 42 });
    const result = await listDiscovery(db, actor, {}); expect(result.accounts[0]?.discovered).toBe(42); expect(JSON.stringify(result)).not.toContain('sensitive'); expect(JSON.stringify(result)).not.toContain('private');
  });
  it('deduplication uses account ID plus Telegram chat ID, not globally unique chats', () => {
    expect(indexSpecs['telegram_account_dialogs']?.[0]).toEqual({ key: { account_id: 1, telegram_chat_id: 1 }, unique: true });
  });
  it('validates inputs and enforces bounded server pagination', () => {
    expect(discoveryInput.safeParse({ account_id: id, session: 'not accepted' }).success).toBe(false);
    expect(discoveryQuery.safeParse({ limit: 101 }).success).toBe(false);
    expect(discoveryQuery.parse({ page: '2' }).page).toBe(2);
  });
});
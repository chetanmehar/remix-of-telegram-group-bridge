import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Query } from 'mingo';
import { ObjectId, type Db } from 'mongodb';
import { requestMessagePreview, getMessagePreview } from './message-import.server';
// Isolated driver contract; no live MongoDB or Telegram.
const accountId = 'c'.repeat(24), dialogId = 'd'.repeat(24);
function database(auth = 'approved', accountOwner = 5, identity = 5) {
  const data: Record<string, Record<string, unknown>[]> = {
    users: [{ _id: new ObjectId(), telegram_id: 5, account_status: 'active' }, { _id: new ObjectId(), telegram_id: 6, account_status: 'active' }],
    user_authorizations: [{ user_id: 5, status: auth }, { user_id: 6, status: 'approved' }],
    telegram_accounts: [{ _id: new ObjectId(accountId), user_id: accountOwner, telegram_user_id: identity, assigned_user_id: null, account_status: 'active', connection_status: 'connected', enabled: true, forwarding_enabled: true }],
    telegram_account_dialogs: [{ _id: new ObjectId(dialogId), account_id: accountId, telegram_chat_id: '-1001', title: 'Source', type: 'supergroup', user_id: 5, access_status: 'accessible', owner_role: 'admin' }],
    telegram_message_previews: [],
  };
  const db = { collection: (name: string) => { const col = data[name] ??= []; return {
    findOne: async (f: Record<string, unknown>) => col.find(d => new Query(f).test(d)) ?? null,
    countDocuments: async (f: Record<string, unknown>) => col.filter(d => new Query(f).test(d)).length,
    insertOne: async (d: Record<string, unknown>) => { col.push(d); return { acknowledged: true }; },
  }; } } as unknown as Db;
  return { db, data };
}
beforeEach(() => vi.stubEnv('OWNER_TELEGRAM_ID', '1000000001'));
afterEach(() => vi.unstubAllEnvs());
const input = { accountId, sourceId: dialogId };
describe('Telegram message import requests', () => {
  it('queues a request for the Worker and never returns messages itself', async () => { const { db, data } = database(); const r = await requestMessagePreview(db, { tgId: 5, isOwner: false }, input); expect(r.status).toBe('queued'); expect(data['telegram_message_previews']?.[0]?.['chat_id']).toBe('-1001'); });
  it('refuses an account that belongs to another user', async () => { await expect(requestMessagePreview(database('approved', 6).db, { tgId: 5, isOwner: false }, input)).rejects.toMatchObject({ status: 403 }); });
  it('refuses users the Owner has not approved', async () => { await expect(requestMessagePreview(database('pending').db, { tgId: 5, isOwner: false }, input)).rejects.toMatchObject({ status: 403 }); });
  it('reads a source chat through any account the requester connected, never one connected by another user', async () => {
    // A second Telegram identity connected by user 5 is still user 5's account.
    expect((await requestMessagePreview(database('approved', 5, 77).db, { tgId: 5, isOwner: false }, input)).status).toBe('queued');
    const refused = { status: 403, message: 'Source chats can be read only through a Telegram account you connected yourself' };
    // User 6's account assigned to user 5: user 5 may send with it but never read its chats, and neither may the Owner.
    const assigned = database('approved', 6, 6); Object.assign(assigned.data['telegram_accounts']![0]!, { assigned_user_id: 5, authorized_user_ids: [5] }); assigned.data['telegram_account_dialogs']![0]!['user_id'] = 6;
    await expect(requestMessagePreview(assigned.db, { tgId: 5, isOwner: false }, input)).rejects.toMatchObject(refused);
    assigned.data['users']!.push({ _id: new ObjectId(), telegram_id: 1000000001, account_status: 'active' });
    await expect(requestMessagePreview(assigned.db, { tgId: 1000000001, isOwner: true }, input)).rejects.toMatchObject({ status: 403 });
    // User 6 cannot read user 5's account at all.
    await expect(requestMessagePreview(database().db, { tgId: 6, isOwner: false }, input)).rejects.toMatchObject({ status: 403 });
  });
  it('reads a bot conversation only for the user who connected the session, and never a private chat', async () => {
    const own = database(); own.data['telegram_account_dialogs']![0]!['type'] = 'bot'; own.data['telegram_account_dialogs']![0]!['user_id'] = 5;
    expect((await requestMessagePreview(own.db, { tgId: 5, isOwner: false }, input)).status).toBe('queued');
    const other = database(); other.data['telegram_account_dialogs']![0]!['type'] = 'bot'; other.data['telegram_account_dialogs']![0]!['user_id'] = 6;
    await expect(requestMessagePreview(other.db, { tgId: 5, isOwner: false }, input)).rejects.toMatchObject({ status: 403 });
  });
  it('reads only chats the account owns or administers, never one it merely joined or whose role is unverified', async () => {
    for (const role of ['owner', 'admin']) { const d = database(); d.data['telegram_account_dialogs']![0]!['owner_role'] = role; await expect(requestMessagePreview(d.db, { tgId: 5, isOwner: false }, input)).resolves.toMatchObject({ status: 'queued' }); }
    for (const role of ['member', 'unverified', undefined]) { const d = database(); d.data['telegram_account_dialogs']![0]!['owner_role'] = role; await expect(requestMessagePreview(d.db, { tgId: 5, isOwner: false }, input)).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/owns or administers/) }); }
  });
  it('never reads a private chat', async () => { const d = database(); d.data['telegram_account_dialogs']![0]!['type'] = 'private'; await expect(requestMessagePreview(d.db, { tgId: 5, isOwner: false }, input)).rejects.toMatchObject({ status: 403 }); });
  it('refuses a chat the account cannot read', async () => { await expect(requestMessagePreview(database().db, { tgId: 5, isOwner: false }, { accountId, sourceId: 'e'.repeat(24) })).rejects.toMatchObject({ status: 403 }); });
  it('shows a loaded list only to the user who requested it', async () => { const { db } = database(); const r = await requestMessagePreview(db, { tgId: 5, isOwner: false }, input); expect((await getMessagePreview(db, { tgId: 5, isOwner: false }, r.id)).status).toBe('queued'); await expect(getMessagePreview(db, { tgId: 6, isOwner: false }, r.id)).rejects.toMatchObject({ status: 404 }); });
});

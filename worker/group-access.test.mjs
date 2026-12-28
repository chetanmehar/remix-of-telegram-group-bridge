import { test } from "node:test";
import assert from "node:assert/strict";
import { groupFilter, permittedChat } from "./group-access.mjs";
test("targets are scoped to the task user and all Owner gates", () => {
  assert.deepEqual(groupFilter(123, "-1001234567890"), { user_id: 123, telegram_chat_id: "-1001234567890", is_active: true, access_enabled: true, user_removed: { $ne: true }, connection_status: "verified", "permissions.forwarding": true, "permissions.target": true, "bot_permissions.can_send": true });
});
test("sources require read and source permissions", () => { const f = groupFilter(123, "-1001234567890", true); assert.equal(f["permissions.source"], true); assert.equal(f["bot_permissions.can_read"], true); assert.equal(f["permissions.target"], undefined); });
test("banned users never invoke Telegram", async () => { const db = { collection: () => ({ findOne: async () => null }) }; let calls = 0; assert.equal(await permittedChat(db, async () => { calls++; }, 123, "-123"), null); assert.equal(calls, 0); });
test("a disabled group never invokes Telegram", async () => { const db = { collection: n => ({ findOne: async () => n === "users" ? { account_status: "active" } : n === "user_authorizations" ? { status: "approved" } : null }) }; let calls = 0; assert.equal(await permittedChat(db, async () => { calls++; }, 123, "-123"), null); assert.equal(calls, 0); });
test('discovered dialogs require the record owner and a Telegram-verified send right; any of the user\'s connected accounts may send', async () => {
  const { ObjectId } = await import('mongodb'); const { Query } = await import('mingo');
  const { permittedAccountDialog } = await import('./group-access.mjs');
  const accountId = 'a'.repeat(24);
  const rows = { users: [{telegram_id:123,account_status:'active'}], user_authorizations: [{user_id:123,status:'approved'}], telegram_accounts: [{_id:new ObjectId(accountId),user_id:123,telegram_user_id:123,connection_status:'connected',enabled:true,forwarding_enabled:true}], telegram_account_dialogs: [{account_id:accountId,user_id:123,telegram_chat_id:'-100111',access_status:'accessible',type:'supergroup',send_permission:'allowed'}], groups: [] };
  const db = {collection:name=>({findOne:async filter=>rows[name]?.find(row=>new Query(filter).test(row))??null})};
  assert.ok(await permittedAccountDialog(db,123,'-100111',accountId));
  assert.equal(await permittedAccountDialog(db,456,'-100111',accountId),null);
  rows.telegram_accounts[0].telegram_user_id=456; // a second Telegram account connected by the same user
  assert.ok(await permittedAccountDialog(db,123,'-100111',accountId));
  rows.telegram_accounts[0].user_id=456; rows.telegram_accounts[0].assigned_user_id=123; rows.telegram_accounts[0].authorized_user_ids=[123]; rows.telegram_account_dialogs[0].user_id=456;
  assert.ok(await permittedAccountDialog(db,123,'-100111',accountId), 'the exact Owner assignment may use the original session catalogue');
  rows.telegram_account_dialogs[0].send_permission='unverified';
  assert.equal(await permittedAccountDialog(db,123,'-100111',accountId),null);
  assert.equal(await permittedAccountDialog(db,123,'-100111',accountId,true),null,'an assigned account is never a message source');
  rows.telegram_account_dialogs[0].send_permission='allowed'; rows.telegram_account_dialogs[0].type='channel';
  assert.equal(await permittedAccountDialog(db,123,'-100111',accountId),null);
});
test('Owner group restrictions override visible discovered dialogs', async () => {
  const { ObjectId } = await import('mongodb'); const { Query } = await import('mingo');
  const { permittedAccountDialog } = await import('./group-access.mjs'); const accountId='a'.repeat(24);
  const rows={users:[{telegram_id:123,account_status:'active'}],user_authorizations:[{user_id:123,status:'approved'}],telegram_accounts:[{_id:new ObjectId(accountId),user_id:123,telegram_user_id:123,connection_status:'connected',enabled:true,forwarding_enabled:true}],telegram_account_dialogs:[{account_id:accountId,user_id:123,telegram_chat_id:'-100111',access_status:'accessible',type:'supergroup',send_permission:'allowed'}],groups:[{user_id:123,telegram_chat_id:'-100111',is_active:true,access_enabled:false,permissions:{forwarding:true,target:true}}]};
  const db={collection:name=>({findOne:async filter=>rows[name]?.find(row=>new Query(filter).test(row))??null})};
  assert.equal(await permittedAccountDialog(db,123,'-100111',accountId),null);
  rows.groups[0].access_enabled=true;assert.ok(await permittedAccountDialog(db,123,'-100111',accountId));
  rows.telegram_account_dialogs[0].access_status='no_longer_visible';assert.equal(await permittedAccountDialog(db,123,'-100111',accountId),null);
});
test("a Bot-verified channel is never a forwarding destination and keeps its status", async () => {
  const updates = [];
  const db = { collection: n => ({ findOne: async () => n === "users" ? { account_status: "active" } : n === "user_authorizations" ? { status: "approved" } : { _id: 1 }, updateOne: async (...a) => { updates.push(a); } }) };
  const tg = async (method) => method === "getMe" ? { ok: true, result: { id: 9 } } : method === "getChat" ? { ok: true, result: { type: "channel" } } : { ok: true, result: { status: "administrator", can_post_messages: true } };
  assert.equal(await permittedChat(db, tg, 123, "-100"), null);
  assert.equal(updates.length, 0);
});

test('source chats are read through any account the task owner connected, never one connected by another user', async () => {
  const { ObjectId } = await import('mongodb'); const { Query } = await import('mingo');
  const { permittedAccountDialog } = await import('./group-access.mjs'); const accountId = 'a'.repeat(24);
  const account = { _id: new ObjectId(accountId), user_id: 123, telegram_user_id: 123, connection_status: 'connected', enabled: true, forwarding_enabled: true };
  const dialog = { account_id: accountId, user_id: 123, telegram_chat_id: '-100111', type: 'supergroup', access_status: 'accessible', send_permission: 'unverified', owner_role: 'admin' };
  const rows = { users: [{ telegram_id: 123, account_status: 'active' }, { telegram_id: 456, account_status: 'active' }], user_authorizations: [{ user_id: 123, status: 'approved' }, { user_id: 456, status: 'approved' }], telegram_accounts: [account], telegram_account_dialogs: [dialog] };
  const db = { collection: name => ({ findOne: async filter => rows[name]?.find(row => new Query(filter).test(row)) ?? null }) };
  assert.ok(await permittedAccountDialog(db, 123, '-100111', accountId, true), 'own account: reading a source does not need send rights');
  for (const type of ['group', 'channel', 'bot']) { dialog.type = type; assert.ok(await permittedAccountDialog(db, 123, '-100111', accountId, true), type); }
  dialog.type = 'private'; assert.equal(await permittedAccountDialog(db, 123, '-100111', accountId, true), null, 'private chats are not sources');
  dialog.type = 'channel'; account.telegram_user_id = 999;
  assert.ok(await permittedAccountDialog(db, 123, '-100111', accountId, true), 'a second Telegram identity connected by the same user is a source');
  assert.equal(await permittedAccountDialog(db, 456, '-100111', accountId, true), null, 'another user never reads it');
  account.assigned_user_id = 456; account.authorized_user_ids = [456];
  assert.equal(await permittedAccountDialog(db, 456, '-100111', accountId, true), null, 'the assigned user never reads the account owner\'s chats');
  assert.equal(await permittedAccountDialog(db, 123, '-100111', accountId, true), null, 'an account handed to someone else is closed to its owner');
});

test('two users with two connected accounts each: source chats stay completely isolated', async () => {
  const { ObjectId } = await import('mongodb'); const { Query } = await import('mingo');
  const { permittedAccountDialog } = await import('./group-access.mjs');
  const ids = { a1: '1'.repeat(24), a2: '2'.repeat(24), b1: '3'.repeat(24), b2: '4'.repeat(24) };
  const acc = (id, user, tg) => ({ _id: new ObjectId(id), user_id: user, telegram_user_id: tg, connection_status: 'connected', enabled: true, forwarding_enabled: true });
  const dlg = (id, user, chat, type) => ({ account_id: id, user_id: user, telegram_chat_id: chat, type, access_status: 'accessible', send_permission: 'allowed', owner_role: 'owner' });
  const rows = { users: [{ telegram_id: 100, account_status: 'active' }, { telegram_id: 200, account_status: 'active' }], user_authorizations: [{ user_id: 100, status: 'approved' }, { user_id: 200, status: 'approved' }],
    telegram_accounts: [acc(ids.a1, 100, 100), acc(ids.a2, 100, 101), acc(ids.b1, 200, 200), acc(ids.b2, 200, 201)],
    telegram_account_dialogs: [dlg(ids.a1, 100, '-1', 'supergroup'), dlg(ids.a2, 100, '-2', 'channel'), dlg(ids.a2, 100, '77', 'bot'), dlg(ids.b1, 200, '-3', 'group'), dlg(ids.b2, 200, '-4', 'channel'), dlg(ids.b2, 200, '77', 'bot')] };
  const db = { collection: name => ({ findOne: async filter => rows[name]?.find(row => new Query(filter).test(row)) ?? null }) };
  const mine = { 100: [[ids.a1, '-1'], [ids.a2, '-2'], [ids.a2, '77']], 200: [[ids.b1, '-3'], [ids.b2, '-4'], [ids.b2, '77']] };
  for (const user of [100, 200]) for (const [account, chat] of mine[user]) assert.ok(await permittedAccountDialog(db, user, chat, account, true), `user ${user} reads ${chat} through own account`);
  for (const [user, other] of [[100, 200], [200, 100]]) for (const [account, chat] of mine[other]) {
    assert.equal(await permittedAccountDialog(db, user, chat, account, true), null, `user ${user} never reads user ${other}'s chat ${chat}`);
    assert.equal(await permittedAccountDialog(db, user, chat, account), null, `user ${user} never sends through user ${other}'s account`);
  }
  // The exact account matters: a chat seen only by the second account is not readable through the first, and nothing falls back.
  assert.equal(await permittedAccountDialog(db, 100, '-2', ids.a1, true), null);
  assert.equal(await permittedAccountDialog(db, 100, '-4', ids.a2, true), null);
});

test('a source chat must be owned or administered by the reading account; joined-only and unverified chats are refused', async () => {
  const { ObjectId } = await import('mongodb'); const { Query } = await import('mingo');
  const { permittedAccountDialog } = await import('./group-access.mjs'); const accountId = 'a'.repeat(24);
  const dialog = { account_id: accountId, user_id: 123, telegram_chat_id: '-100111', type: 'supergroup', access_status: 'accessible', send_permission: 'allowed' };
  const rows = { users: [{ telegram_id: 123, account_status: 'active' }], user_authorizations: [{ user_id: 123, status: 'approved' }],
    telegram_accounts: [{ _id: new ObjectId(accountId), user_id: 123, telegram_user_id: 123, connection_status: 'connected', enabled: true, forwarding_enabled: true }], telegram_account_dialogs: [dialog] };
  const db = { collection: name => ({ findOne: async filter => rows[name]?.find(row => new Query(filter).test(row)) ?? null }) };
  assert.equal(await permittedAccountDialog(db, 123, '-100111', accountId, true), null, 'a row scanned before roles were recorded is not a source');
  for (const role of ['member', 'unverified']) for (const type of ['group', 'supergroup', 'channel', 'bot']) { Object.assign(dialog, { owner_role: role, type }); assert.equal(await permittedAccountDialog(db, 123, '-100111', accountId, true), null, `${role} ${type}`); }
  for (const role of ['owner', 'admin']) for (const type of ['group', 'supergroup', 'channel']) { Object.assign(dialog, { owner_role: role, type }); assert.ok(await permittedAccountDialog(db, 123, '-100111', accountId, true), `${role} ${type}`); }
  Object.assign(dialog, { owner_role: 'member', type: 'supergroup' });
  assert.ok(await permittedAccountDialog(db, 123, '-100111', accountId), 'destinations are unchanged: a member with send permission can still receive');
});

test('bot conversations are sources only, and only for the user who connected the session', async () => {
  const { ObjectId } = await import('mongodb'); const { Query } = await import('mingo');
  const { permittedAccountDialog } = await import('./group-access.mjs'); const accountId = 'a'.repeat(24);
  const rows = { users: [{ telegram_id: 123, account_status: 'active' }], user_authorizations: [{ user_id: 123, status: 'approved' }], forwarding_settings: [{ key: 'global', values: { allowChannels: true } }],
    telegram_accounts: [{ _id: new ObjectId(accountId), user_id: 123, telegram_user_id: 123, connection_status: 'connected', enabled: true, forwarding_enabled: true }],
    telegram_account_dialogs: [{ account_id: accountId, user_id: 123, telegram_chat_id: '777', type: 'bot', access_status: 'accessible', send_permission: 'allowed', owner_role: 'owner' }] };
  const db = { collection: name => ({ findOne: async filter => rows[name]?.find(row => new Query(filter).test(row)) ?? null }) };
  assert.ok(await permittedAccountDialog(db, 123, '777', accountId, true));
  assert.equal(await permittedAccountDialog(db, 123, '777', accountId), null, 'never a destination, even if a row claimed send permission');
  rows.telegram_account_dialogs[0].user_id = 456;
  assert.equal(await permittedAccountDialog(db, 123, '777', accountId, true), null, 'another session owner\'s bot chats stay closed');
});

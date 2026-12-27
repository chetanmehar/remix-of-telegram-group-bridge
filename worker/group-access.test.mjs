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

test('source chats are read only through the task owner\'s own Telegram account', async () => {
  const { ObjectId } = await import('mongodb'); const { Query } = await import('mingo');
  const { permittedAccountDialog } = await import('./group-access.mjs'); const accountId = 'a'.repeat(24);
  const account = { _id: new ObjectId(accountId), user_id: 123, telegram_user_id: 123, connection_status: 'connected', enabled: true, forwarding_enabled: true };
  const dialog = { account_id: accountId, user_id: 123, telegram_chat_id: '-100111', type: 'supergroup', access_status: 'accessible', send_permission: 'unverified' };
  const rows = { users: [{ telegram_id: 123, account_status: 'active' }, { telegram_id: 456, account_status: 'active' }], user_authorizations: [{ user_id: 123, status: 'approved' }, { user_id: 456, status: 'approved' }], telegram_accounts: [account], telegram_account_dialogs: [dialog] };
  const db = { collection: name => ({ findOne: async filter => rows[name]?.find(row => new Query(filter).test(row)) ?? null }) };
  assert.ok(await permittedAccountDialog(db, 123, '-100111', accountId, true), 'own account: reading a source does not need send rights');
  for (const type of ['group', 'channel', 'bot']) { dialog.type = type; assert.ok(await permittedAccountDialog(db, 123, '-100111', accountId, true), type); }
  dialog.type = 'private'; assert.equal(await permittedAccountDialog(db, 123, '-100111', accountId, true), null, 'private chats are not sources');
  dialog.type = 'channel'; account.telegram_user_id = 999;
  assert.equal(await permittedAccountDialog(db, 123, '-100111', accountId, true), null, 'another profile connected by the same person is not a source');
  account.telegram_user_id = 123; account.assigned_user_id = 456; account.authorized_user_ids = [456];
  assert.equal(await permittedAccountDialog(db, 456, '-100111', accountId, true), null, 'the assigned user never reads the account owner\'s chats');
  assert.equal(await permittedAccountDialog(db, 123, '-100111', accountId, true), null, 'an account handed to someone else is closed to its owner');
});

test('bot conversations are sources only, and only for the user who connected the session', async () => {
  const { ObjectId } = await import('mongodb'); const { Query } = await import('mingo');
  const { permittedAccountDialog } = await import('./group-access.mjs'); const accountId = 'a'.repeat(24);
  const rows = { users: [{ telegram_id: 123, account_status: 'active' }], user_authorizations: [{ user_id: 123, status: 'approved' }], forwarding_settings: [{ key: 'global', values: { allowChannels: true } }],
    telegram_accounts: [{ _id: new ObjectId(accountId), user_id: 123, telegram_user_id: 123, connection_status: 'connected', enabled: true, forwarding_enabled: true }],
    telegram_account_dialogs: [{ account_id: accountId, user_id: 123, telegram_chat_id: '777', type: 'bot', access_status: 'accessible', send_permission: 'allowed' }] };
  const db = { collection: name => ({ findOne: async filter => rows[name]?.find(row => new Query(filter).test(row)) ?? null }) };
  assert.ok(await permittedAccountDialog(db, 123, '777', accountId, true));
  assert.equal(await permittedAccountDialog(db, 123, '777', accountId), null, 'never a destination, even if a row claimed send permission');
  rows.telegram_account_dialogs[0].user_id = 456;
  assert.equal(await permittedAccountDialog(db, 123, '777', accountId, true), null, 'another session owner\'s bot chats stay closed');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { Query } from 'mingo';
import { messagePreview, previewError, messageImportEngine } from './message-import.mjs';
import { sendPermission, discoveryChat } from './dialog-discovery-core.mjs';
// Test-only adapters; these are contracts, not live Telegram certification.
test('previews keep a short excerpt, the media kind and honest button counts', () => {
  const p = messagePreview({ id: 7, date: 1800000000, message: 'x'.repeat(500), photo: {}, media: {}, groupedId: 5n, replyMarkup: { rows: [{ buttons: [{ className: 'KeyboardButtonUrl' }, { className: 'KeyboardButtonCallback' }] }] } });
  assert.equal(p.text.length, 200); assert.equal(p.kind, 'photo'); assert.equal(p.album, true); assert.equal(p.buttons, 2); assert.equal(p.urlButtons, 1); assert.equal(p.forwardable, true); assert.deepEqual(p.buttonLabels.map(b => b.kind), ['link', 'callback']);
});
test('protected messages are marked not forwardable with the reason', () => { const p = messagePreview({ id: 1, message: 'a', noforwards: true }); assert.equal(p.forwardable, false); assert.match(p.reason, /Telegram blocks/); });
test('FloodWait and protected chats produce clear errors', () => { assert.match(previewError({ seconds: 30 }), /wait 30 seconds/); assert.match(previewError(new Error('Telegram chat identity or protected-content access denied')), /protects its content/); });
function db(rows, auth = 'approved') {
  const data = { telegram_message_previews: rows, users: [{ telegram_id: 5, account_status: 'active' }], user_authorizations: [{ user_id: 5, status: auth }] };
  const apply = (d, u) => Object.assign(d, u.$set ?? {});
  return { data, collection(name) { const col = data[name] ??= []; return {
    findOne: async f => col.find(d => new Query(f).test(d)) ?? null,
    findOneAndUpdate: async (f, u) => { const d = col.find(x => new Query(f).test(x)); if (!d) return null; apply(d, u); return { ...d }; },
    updateOne: async (f, u) => { const d = col.find(x => new Query(f).test(x)); if (d) apply(d, u); return { matchedCount: d ? 1 : 0 }; } }; } };
}
const request = () => ({ _id: new ObjectId(), user_id: 5, account_id: 'a'.repeat(24), chat_id: '-1001', before_id: 0, status: 'queued', items: [], created_at: new Date(), expires_at: new Date(Date.now() + 60000) });
const context = (messages, closed) => ({ account: { telegram_user_id: 9 }, client: { getMe: async () => ({ id: 9 }), getMessages: async () => messages }, close: async () => { closed.n++; } });
test('the Worker saves previews read through the user account and skips service messages', async () => {
  const d = db([request()]), closed = { n: 0 };
  const engine = messageImportEngine(d, { workerId: 'w', adapters: { taskAccount: async () => context([{ className: 'Message', id: 3, message: 'hello' }, { className: 'MessageService', id: 2 }], closed), peer: async () => ({}) } });
  assert.equal(await engine.tick(), true);
  const row = d.data.telegram_message_previews[0];
  assert.equal(row.status, 'ready'); assert.deepEqual(row.items.map(i => i.id), [3]); assert.equal(closed.n, 1);
});
test('a revoked user gets no messages and Telegram is never opened', async () => {
  const d = db([request()], 'revoked'); let opened = 0;
  await messageImportEngine(d, { workerId: 'w', adapters: { taskAccount: async () => { opened++; return null; } } }).tick();
  assert.equal(opened, 0); assert.equal(d.data.telegram_message_previews[0].status, 'failed');
});
test('a busy sending account is not interrupted; the request waits', async () => {
  const d = db([request()]);
  await messageImportEngine(d, { workerId: 'w', adapters: { taskAccount: async () => { throw Object.assign(new Error('busy'), { accountBusy: true }); } } }).tick();
  assert.equal(d.data.telegram_message_previews[0].status, 'queued');
});
test('channels are sendable only with the creator or post right, and keep the channel type', () => {
  assert.equal(sendPermission({ className: 'Channel', adminRights: { postMessages: true } }).send_permission, 'allowed');
  assert.equal(sendPermission({ className: 'Channel', adminRights: { postMessages: false } }).send_permission, 'denied');
  assert.equal(sendPermission({ className: 'Channel' }).send_permission, 'denied');
  assert.equal(sendPermission({ className: 'Channel', creator: true, left: true }).send_permission, 'denied');
  assert.equal(discoveryChat({ className: 'Channel', creator: true, title: 'c' }, '-1009').type, 'channel');
});

// Reads a short, safe preview of messages from a chat the user's own authorized account can read.
// Nothing is sent here; forwarding later goes through the normal queue and all of its checks.
import { taskAccount, peer } from './account-forwarding.mjs';
import { requireWorkerAuthorization } from './authorization.mjs';
import { telegramReason } from './forwarding-core.mjs';
export const PREVIEW_PAGE = 30;
const kindOf = m => m.photo ? 'photo' : m.video ? 'video' : m.voice ? 'voice' : m.audio ? 'audio' : m.sticker ? 'sticker' : m.gif ? 'gif' : m.poll ? 'poll' : m.document ? 'file' : m.media ? 'media' : 'text';
export function messagePreview(m) {
  const buttons = (m.replyMarkup?.rows ?? []).flatMap(r => r.buttons ?? []);
  const forwardable = !m.noforwards;
  return { id: m.id, date: Number.isFinite(m.date) ? new Date(m.date * 1000).toISOString() : null, text: String(m.message ?? '').slice(0, 200), kind: kindOf(m), album: Boolean(m.groupedId),
    buttons: buttons.length, buttonLabels: buttons.slice(0, 8).map(b => ({ text: String(b.text ?? '').slice(0, 40), kind: b.className === 'KeyboardButtonUrl' ? 'link' : b.className === 'KeyboardButtonCallback' ? 'callback' : 'other' })), urlButtons: buttons.filter(b => b.className === 'KeyboardButtonUrl').length, forwardable,
    reason: forwardable ? '' : 'Protected by the chat: Telegram blocks forwarding and copying this message' };
}
export function previewError(error) {
  const wait = Number(error?.seconds ?? 0);
  if (wait > 0) return `Telegram asks this account to wait ${wait} seconds before reading the chat`;
  if (/protected-content/.test(String(error?.message))) return 'This chat protects its content: Telegram blocks forwarding and copying from it';
  return error?.errorMessage ? telegramReason(error.errorMessage) : String(error?.message ?? 'Messages could not be loaded').slice(0, 200);
}
export async function initializeMessageImport(db) { await db.collection('telegram_message_previews').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }).catch(() => {}); }
export function messageImportEngine(db, { workerId, stopping = () => false, adapters = {} }) {
  const col = db.collection('telegram_message_previews'), open = adapters.taskAccount ?? taskAccount, resolve = adapters.peer ?? peer;
  return { async tick() {
    if (stopping()) return false;
    const now = new Date();
    const req = await col.findOneAndUpdate({ status: 'queued', expires_at: { $gt: now }, $or: [{ next_attempt_at: { $exists: false } }, { next_attempt_at: { $lte: now } }] }, { $set: { status: 'running', claimed_by: workerId, updated_at: now } }, { sort: { created_at: 1 }, returnDocument: 'after' });
    if (!req) return false;
    const actor = { _id: req._id, ownerTelegramId: req.user_id, accountIds: [req.account_id] };
    let context;
    try {
      await requireWorkerAuthorization(db, req.user_id);
      context = await open(db, actor, `${workerId}:preview`);
      if (!context) throw new Error('An authorized Telegram account is required');
      const me = await context.client.getMe(); context.client._yfpIdentity = me;
      if (Number(me.id) !== context.account.telegram_user_id) throw new Error('AUTH_KEY_INVALID');
      const from = await resolve(context.client, db, actor, req.chat_id, true);
      const messages = await context.client.getMessages(from, { limit: PREVIEW_PAGE, ...(req.before_id ? { offsetId: req.before_id } : {}) });
      const items = messages.filter(m => m?.className === 'Message' && (m.message || m.media)).map(messagePreview);
      await col.updateOne({ _id: req._id, status: 'running' }, { $set: { status: 'ready', items, more: messages.length >= PREVIEW_PAGE, error: '', updated_at: new Date() } });
    } catch (error) {
      // A busy account (currently sending) is retried until the request expires; the request never interrupts sending.
      if (error?.accountBusy) await col.updateOne({ _id: req._id, status: 'running' }, { $set: { status: 'queued', error: 'This account is busy sending; the list loads as soon as it is free', next_attempt_at: new Date(Date.now() + 3000) } });
      else await col.updateOne({ _id: req._id, status: 'running' }, { $set: { status: 'failed', error: previewError(error), updated_at: new Date() } });
    } finally { await context?.close().catch(() => {}); }
    return true;
  } };
}

import { ObjectId, type Db } from 'mongodb';
import { HttpError } from './http.server';
import { requireAuthorizedUser } from './authorization.server';
import { accountBlockReason } from './accounts';
import { oid } from './crud.server';
import { messagePreviewRequest, type MessagePreview } from './forwarding';
import { sourceDialog, ownSourceAccount } from '../../../worker/forwarding-core.mjs';
type Actor = { tgId: number; isOwner: boolean };
const COLLECTION = 'telegram_message_previews';
// The web service never talks to Telegram: it records a request and the Worker reads the chat with the user's authorized account.
export async function requestMessagePreview(db: Db, actor: Actor, input: unknown) {
  await requireAuthorizedUser(db, actor);
  const q = messagePreviewRequest.parse(input);
  const account = await db.collection('telegram_accounts').findOne({ _id: oid(q.accountId), removed_at: { $exists: false } });
  if (!account) throw new HttpError(404, 'Selected Telegram account was not found');
  const blocked = accountBlockReason(account, actor.tgId, { requireFresh: false });
  if (blocked) throw new HttpError(403, blocked);
  const dialog = await db.collection('telegram_account_dialogs').findOne({ _id: oid(q.sourceId), account_id: q.accountId, access_status: 'accessible' });
  if (!dialog) throw new HttpError(403, 'This Telegram account cannot read the selected chat; scan the account again');
  if (!ownSourceAccount(account, actor.tgId) || dialog['user_id'] !== actor.tgId) throw new HttpError(403, 'Source chats can be read only through a Telegram account you connected yourself');
  if (!sourceDialog(dialog)) throw new HttpError(403, 'Source chats are only chats this Telegram account owns or administers; Telegram has not verified that for this chat. Scan the account again');
  const now = new Date();
  const waiting = await db.collection(COLLECTION).countDocuments({ user_id: actor.tgId, status: { $in: ['queued', 'running'] }, expires_at: { $gt: now } });
  if (waiting >= 3) throw new HttpError(429, 'Earlier message requests are still loading; wait a moment');
  const doc = { _id: new ObjectId(), user_id: actor.tgId, account_id: q.accountId, chat_id: String(dialog['telegram_chat_id']), chat_title: String(dialog['title'] ?? ''), before_id: q.beforeId ?? 0, status: 'queued', items: [] as MessagePreview[], error: '', created_at: now, updated_at: now, expires_at: new Date(now.getTime() + 15 * 60000) };
  await db.collection(COLLECTION).insertOne(doc);
  return { id: String(doc._id), status: doc.status };
}
export async function getMessagePreview(db: Db, actor: Actor, id: string) {
  await requireAuthorizedUser(db, actor);
  // user_id in the filter keeps one user's chat excerpts invisible to every other user.
  const doc = await db.collection(COLLECTION).findOne({ _id: oid(id), user_id: actor.tgId, expires_at: { $gt: new Date() } });
  if (!doc) throw new HttpError(404, 'Message list expired; load it again');
  return { id, status: String(doc['status']), error: String(doc['error'] ?? ''), chatTitle: String(doc['chat_title'] ?? ''), items: (Array.isArray(doc['items']) ? doc['items'] : []) as MessagePreview[], more: doc['more'] === true };
}

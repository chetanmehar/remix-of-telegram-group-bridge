// Pure queue rules, shared by the persistent worker and its contract tests.
export const terminalJobs = new Set(['sent', 'failed', 'skipped', 'unknown', 'cancelled']);
export function jobKey(taskId, targetChatId, sourceMessageKey) { return `${taskId}:${targetChatId}:${sourceMessageKey}`; }
export function recoveryState(status) { return status === 'sending' ? 'unknown' : status === 'claimed' ? 'queued' : status; }
// Exact Telegram error code for each failed group, with a plain explanation for the common ones. No message text or credentials.
const REASONS = { CHAT_WRITE_FORBIDDEN: 'This account cannot write in this group', CHAT_SEND_PLAIN_FORBIDDEN: 'Text messages are not allowed in this group', CHAT_RESTRICTED: 'This group is restricted', CHAT_ADMIN_REQUIRED: 'Only admins can post here', USER_BANNED_IN_CHANNEL: 'This account is banned from sending in public groups', CHANNEL_PRIVATE: 'This account is no longer a member or was banned', USER_NOT_PARTICIPANT: 'This account is not a member of this group', SLOWMODE_WAIT: 'The group slow mode is active', PEER_ID_INVALID: 'Telegram does not recognise this group for this account; rescan', CHAT_FORWARDS_RESTRICTED: 'This chat does not allow forwarding', MESSAGE_TOO_LONG: 'The message is too long' };
export function telegramReason(code) {
 const c = String(code ?? '');
 if (!/^[A-Z][A-Z0-9_]{2,80}$/.test(c)) return 'Telegram forwarding attempt failed';
 const key = Object.keys(REASONS).find(k => c === k || c.startsWith(`${k}_`));
 return key ? `${REASONS[key]} (${c})` : `Telegram rejected the message (${c})`;
}
export function providerFailure(error, submitted, attempts, settings) {
 const wait = Number(error?.seconds ?? error?.retryAfter ?? 0);
 if (wait > 0) return { status: 'retry', retryable: true, waitMs: wait * 1000, message: `Telegram FloodWait: ${wait} seconds` };
 const message = error?.errorMessage ?? error?.message ?? '';
 if (/AUTH_KEY|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED/.test(message)) return { status: 'failed', retryable: false, pause: true, message: 'Telegram account authentication failed' };
 const rejected = (Number(error?.code) >= 400 && Number(error?.code) < 500 && Number(error?.code) !== 420) || /CHAT_|CHANNEL_|USER_NOT_PARTICIPANT|MESSAGE_ID_INVALID|MESSAGE_EMPTY|MEDIA_|SEND_AS_PEER_INVALID/.test(error?.errorMessage ?? '');
 if (submitted && !rejected && !error?.permissionError) return { status: 'unknown', retryable: false, pause: true, message: 'Telegram result is uncertain; no automatic resend' };
 const retryable = !submitted && !error?.permissionError && !/CHAT_|CHANNEL_|USER_NOT_PARTICIPANT|MESSAGE_ID_INVALID/.test(message);
 const retry = retryable && settings.autoRetry && attempts <= settings.maxRetries;
 return { status: retry ? 'retry' : 'failed', retryable, pause: settings.stopOnError && !retry && !rejected && !error?.permissionError, waitMs: retry ? Math.min(60000, 1000 * 2 ** attempts) : 0, message: error?.permissionError ? String(error.message) : telegramReason(error?.errorMessage ?? '') };
}
export function nextSendTime({ now, taskDelay, minDelay, speed, accountInterval, groupDelay, lastAttemptAt = 0, floodUntil = 0 }) {
 if (![now, taskDelay, minDelay, speed, accountInterval, groupDelay, lastAttemptAt, floodUntil].every(Number.isFinite) || speed <= 0) throw new Error('Invalid forwarding timing');
 return Math.max(now, floodUntil, lastAttemptAt + Math.max(1000, taskDelay * 1000, minDelay * 1000, 1000 / speed, accountInterval, groupDelay * 1000));
}
// A task stops when its owner's paid plan has lapsed, or when it was created under a paid plan and the owner is back on free.
export function subscriptionStop(user, planCode, now) {
 const code = user?.subscription_id ?? 'free', ends = user?.subscription_expires_at ? new Date(user.subscription_expires_at).getTime() : null;
 const lapsed = code !== 'free' && ends !== null && ends <= now, downgraded = Boolean(planCode) && planCode !== 'free' && code === 'free';
 return lapsed || downgraded ? 'Subscription expired; forwarding stopped. Renew the plan, then press Resume' : '';
}
// Daily counters use the UTC date, so a reached daily limit clears at the next UTC midnight.
// Source chats come from every Telegram account the person connected themselves (account.user_id), whatever Telegram identity it logs in as.
// Accounts connected by someone else (assigned to the person) and accounts handed to another user are never a message source. Private chats are not offered as sources.
export const SOURCE_TYPES = ['group', 'supergroup', 'channel', 'bot'];
// Of that account's chats, only those it owns or administers are sources: the scan's Telegram-verified owner_role must be 'owner' or 'admin'.
// Chats the account merely joined, and rows whose role was never verified, are not sources.
export const SOURCE_ROLES = ['owner', 'admin'];
export const sourceDialog = dialog => Boolean(dialog) && SOURCE_TYPES.includes(String(dialog.type)) && SOURCE_ROLES.includes(String(dialog.owner_role));
export function ownSourceAccount(account, userId) { const id = Number(userId); return Boolean(account) && Number.isFinite(id) && id > 0 && Number(account.user_id) === id && (account.assigned_user_id == null || Number(account.assigned_user_id) === id); }
export function nextUtcDay(now) { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); }
export function acknowledgementIds(result, randomId) {
 if (result?.className === 'UpdateShortSentMessage' && Number.isInteger(result.id) && result.id > 0) return [result.id];
 const ids = [];
 for (const update of result?.updates ?? []) {
  if (update.className === 'UpdateMessageID' && String(update.randomId) === String(randomId) && update.id > 0) ids.push(update.id);
 }
 return [...new Set(ids)];
}

// Compare every row, label and action, not just the presence of some markup.
const keyboard = message => (message?.replyMarkup?.rows ?? []).map(row => (row.buttons ?? []).map(b => ({
 type: b.className ?? '', text: b.text ?? '', url: b.url ?? '', data: b.data ? Array.from(b.data) : null,
 query: b.query ?? '', samePeer: Boolean(b.samePeer), requiresPassword: Boolean(b.requiresPassword),
})));
// Link buttons and bot-action (callback) buttons are counted separately, position by position, against the message Telegram delivered.
const KINDS = [['link', 'Link buttons'], ['callback', 'Bot-action buttons'], ['other', 'Other buttons']];
const kindOf = b => /^KeyboardButtonUrl(Auth)?$/.test(b.type) ? 'link' : b.type === 'KeyboardButtonCallback' ? 'callback' : 'other';
export function buttonReport(source, delivered) {
  const original = keyboard(source), actual = delivered ? keyboard(delivered) : null;
  const out = { link: { total: 0, kept: 0, changed: 0, removed: 0 }, callback: { total: 0, kept: 0, changed: 0, removed: 0 }, other: { total: 0, kept: 0, changed: 0, removed: 0 }, verified: Boolean(actual) };
  original.forEach((row, r) => row.forEach((button, i) => {
    const slot = out[kindOf(button)]; slot.total++;
    if (!actual) return;
    const now = actual[r]?.[i];
    if (!now) slot.removed++; else if (JSON.stringify(now) === JSON.stringify(button)) slot.kept++; else slot.changed++;
  }));
  return out;
}
const breakdown = report => KINDS.filter(([k]) => report[k].total).map(([k, label]) => `${label}: ${report[k].kept} of ${report[k].total} kept${report[k].changed ? `, ${report[k].changed} changed` : ''}${report[k].removed ? `, ${report[k].removed} removed` : ''}`).join(' · ');
export function buttonNote(source, response, messageIds, asCopy = false) {
  const original = keyboard(source);
  if (!original.some(row => row.length)) return '';
  const delivered = (response?.updates ?? []).find(u => messageIds.includes(u?.message?.id))?.message;
  if (!delivered) return 'Telegram did not report whether the inline buttons were kept; delivery is acknowledged, button preservation is unverified';
  const actual = keyboard(delivered), report = buttonReport(source, delivered), detail = breakdown(report);
  if (JSON.stringify(original) === JSON.stringify(actual)) return `Inline buttons kept · ${detail}${report.callback.total ? ' · Press a bot-action button in the group to confirm the original bot answers it' : ''}`;
  if (actual.some(row => row.length)) return `Telegram changed or removed some inline buttons; the delivered keyboard does not match the original · ${detail}`;
  const others = report.callback.total + report.other.total;
  return `Telegram removed the inline buttons from this ${asCopy ? 'copy' : 'forward'}; Telegram returned no reason for the removal · ${detail}${others ? ` · This keyboard has ${others} button(s) that are not links; a forward usually keeps a keyboard only when every button is a link` : ''}`;
}
// What Telegram answered, reduced to type names and message IDs: no message text, peers or credentials.
export function telegramSummary(response, messageIds) {
  const names = (response?.updates ?? []).map(u => String(u?.className ?? '')).filter(n => /^[A-Za-z]{1,60}$/.test(n));
  const message = (response?.updates ?? []).find(u => messageIds.includes(u?.message?.id))?.message;
  const parts = [`${/^[A-Za-z]{1,60}$/.test(String(response?.className ?? '')) ? response.className : 'Response'}${names.length ? ` [${[...new Set(names)].join(', ')}]` : ''}`, `message IDs ${messageIds.join(', ')}`];
  if (message) parts.push(message.fwdFrom ? 'forward header present' : 'no forward header', `${(message.replyMarkup?.rows ?? []).reduce((n, r) => n + (r.buttons?.length ?? 0), 0)} button(s) in the delivered message`);
  return parts.join(' · ').slice(0, 300);
}
export function nextRepeatRound(task, currentRound) {
  const limit = Number(task.repeatCount ?? 10);
  const next = Number(currentRound ?? 0) + 1;
  return task.repeat && task.messageType === 'Custom message' && Number.isInteger(limit) && limit >= 1 && limit <= 1000 && next < limit ? next : null;
}

export function requireNativeKeyboard(message, asCopy) {
  if (asCopy && (message?.replyMarkup?.rows ?? []).some(r => r.buttons?.length)) throw Object.assign(new Error('This source message has inline buttons. Turn off "Send as a copy" to use native forwarding; Telegram decides whether its buttons survive'), { permissionError: true });
}

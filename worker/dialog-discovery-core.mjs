// Browser-safe constants and pure rules. No Telegram requests or credentials here.
export const DISCOVERY_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const DISCOVERY_PAGE_SIZE = 100;
export const discoveryEligible = a => Boolean(a && !a.removed_at && a.connection_status === 'connected' && a.account_status === 'active' && a.enabled === true && a.owner_enabled !== false && a.encrypted_session_reference);
export function discoveryError(error, attempts = 0) {
  const code = String(error?.errorMessage ?? error?.message ?? '');
  const flood = Number(error?.seconds ?? /^FLOOD_WAIT_(\d+)$/.exec(code)?.[1]);
  if (Number.isFinite(flood) && flood > 0) return { retry: true, delay: flood * 1000, message: `Telegram FLOOD_WAIT: retry in ${flood} seconds`, flood: true };
  const network = /TIMEOUT|TIMEDOUT|ECONN|ENET|EAI_AGAIN|disconnected|Connection|RPC timed out|Request was unsuccessful|TELEGRAM_CONNECT_FAILED/i.test(code);
  return { retry: network && attempts < 5, delay: Math.min(300000, 5000 * 2 ** attempts), message: /^[A-Z][A-Z0-9_]{2,80}$/.test(code) ? `Telegram error ${code}` : network ? 'Telegram network error; discovery will retry' : 'Dialog discovery failed; retry sync or reconnect', flood: false };
}
// Send permission comes only from Telegram's own rights fields for the scanning account; missing fields mean "unverified".
const banned = (rights, nowSec) => Boolean(rights && (rights.sendMessages || rights.sendPlain) && !(rights.untilDate > 0 && rights.untilDate < nowSec));
export function sendPermission(entity, now = Date.now()) {
  const nowSec = Math.floor(now / 1000);
  if (!entity) return { send_permission: 'unverified', membership: 'unknown', send_reason: 'Telegram did not return this chat' };
  if (entity.className === 'ChatForbidden' || entity.className === 'ChannelForbidden') return { send_permission: 'denied', membership: 'banned', send_reason: 'This account was removed or banned from the group' };
  if (entity.className === 'Channel' && !entity.megagroup && !entity.gigagroup) {
    if (entity.left) return { send_permission: 'denied', membership: 'left', send_reason: 'This account is not a member' };
    // Broadcast channels: only Telegram's own post right counts, and they are destinations only when the Owner allows channels.
    return entity.creator || entity.adminRights?.postMessages ? { send_permission: 'allowed', membership: 'member', send_reason: entity.creator ? 'Owner of the channel' : 'Admin with the right to post' } : { send_permission: 'denied', membership: 'member', send_reason: 'Only admins with the post right can publish in this channel' };
  }
  if (entity.deactivated) return { send_permission: 'denied', membership: 'member', send_reason: 'Group was deactivated' };
  if (entity.migratedTo) return { send_permission: 'denied', membership: 'member', send_reason: 'Group was upgraded to a supergroup; rescan to use the new one' };
  if (entity.left) return { send_permission: 'denied', membership: 'left', send_reason: 'This account is not a member' };
  if (entity.kicked || entity.bannedRights?.viewMessages && !(entity.bannedRights.untilDate > 0 && entity.bannedRights.untilDate < nowSec)) return { send_permission: 'denied', membership: 'banned', send_reason: 'This account is banned in this group' };
  if (entity.creator || entity.adminRights) return { send_permission: 'allowed', membership: 'member', send_reason: entity.creator ? 'Owner of the group' : 'Admin of the group' };
  if (entity.min) return { send_permission: 'unverified', membership: 'member', send_reason: 'Telegram returned partial group data; rescan to verify' };
  if (entity.gigagroup) return { send_permission: 'denied', membership: 'member', send_reason: 'Only admins can post in this broadcast group' };
  if (banned(entity.bannedRights, nowSec)) return { send_permission: 'denied', membership: 'member', send_reason: 'This account is restricted from sending messages here' };
  if (!entity.defaultBannedRights) return { send_permission: 'unverified', membership: 'member', send_reason: 'Telegram did not return group permissions; rescan to verify' };
  if (banned(entity.defaultBannedRights, nowSec)) return { send_permission: 'denied', membership: 'member', send_reason: 'Only admins can send messages in this group' };
  return { send_permission: 'allowed', membership: 'member', send_reason: 'Member with permission to send messages' };
}
// Who the scanning account is in this chat, from Telegram's own fields only: 'owner' (creator flag, or a bot Telegram lets the account edit because it owns it),
// 'admin' (admin rights present), 'member' (joined or merely chatted with) or 'unverified' (Telegram returned partial data). Never guessed.
export function ownerRole(entity) {
  if (!entity) return 'unverified';
  if (entity.className === 'User') return !entity.bot ? 'member' : entity.min ? 'unverified' : entity.botCanEdit === true ? 'owner' : 'member';
  if (entity.className === 'ChatForbidden' || entity.className === 'ChannelForbidden' || entity.left || entity.deactivated || entity.kicked) return 'member';
  if (entity.creator === true) return 'owner';
  if (entity.adminRights) return 'admin';
  return entity.min ? 'unverified' : 'member';
}
// Private chats and bot conversations are catalogued only as message sources; they are never destinations.
export const PERSONAL_TYPES = ['private', 'bot'];
export function discoveryChat(entity, chatId, now = Date.now()) {
  if (entity?.className === 'User') {
    if (entity.deleted) return null;
    const name = entity.self ? 'Saved Messages' : [entity.firstName, entity.lastName].filter(Boolean).join(' ') || (entity.username ? `@${entity.username}` : chatId);
    return { telegram_chat_id: chatId, title: String(name).slice(0, 120), username: entity.username ?? null, type: entity.bot ? 'bot' : 'private', access_status: 'accessible', member_count: null, owner_role: ownerRole(entity),
      send_permission: 'denied', membership: 'private', send_reason: 'Private chats and bots are message sources only' };
  }
  if (!entity || !['Chat', 'ChatForbidden', 'Channel', 'ChannelForbidden'].includes(entity.className)) return null;
  const inaccessible = entity.className.endsWith('Forbidden') || entity.left === true || entity.deactivated === true;
  return { telegram_chat_id: chatId, title: String(entity.title ?? chatId), username: entity.username ?? null,
    type: entity.className.startsWith('Chat') ? 'group' : entity.megagroup || entity.gigagroup ? 'supergroup' : 'channel',
    access_status: inaccessible ? 'inaccessible' : 'accessible', member_count: entity.participantsCount ?? null, owner_role: ownerRole(entity), ...sendPermission(entity, now) };
}
// Rows written before send permissions or the owner/admin role were recorded are rescanned once.
export const DISCOVERY_SCHEMA = 5;
export const maskPhone = phone => { const d = String(phone ?? '').replace(/\D/g, ''); return d.length < 6 ? '' : `+${d.slice(0, 2)}${'•'.repeat(Math.max(3, d.length - 4))}${d.slice(-2)}`; };

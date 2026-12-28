// Browser-safe rules for the Mini App's unified group list and account-to-group matching.
// The server and Worker re-check every permission; these rules only decide what the user may pick.
import type { DiscoveredDialog, DiscoveryStatus } from './backend/dialog-discovery';

export type GroupAccountLink = { accountId: string; dialogId: string; permission: DiscoveredDialog['send_permission']; reason: string; membership: string };
export type UnifiedGroup = { chatId: string; title: string; type: string; members: number | null; links: GroupAccountLink[] };

const destinationType = (d: DiscoveredDialog, allowChannels: boolean) => d.type === 'group' || d.type === 'supergroup' || (allowChannels && d.type === 'channel');

/** One row per Telegram chat, keeping every account that sees it. Denied rows never appear; channels only when the Owner allows them. */
export function unifyGroups(items: DiscoveredDialog[], allowChannels = false): UnifiedGroup[] {
  const byChat = new Map<string, UnifiedGroup>();
  for (const d of items) {
    if (d.access_status !== 'accessible' || !destinationType(d, allowChannels) || d.send_permission === 'denied') continue;
    const group = byChat.get(d.telegram_chat_id) ?? { chatId: d.telegram_chat_id, title: d.title, type: d.type, members: d.member_count, links: [] };
    if (!group.links.some(l => l.accountId === d.account_id)) group.links.push({ accountId: d.account_id, dialogId: d.id, permission: d.send_permission, reason: d.send_reason, membership: d.membership });
    if (group.members == null && d.member_count != null) group.members = d.member_count;
    byChat.set(d.telegram_chat_id, group);
  }
  return [...byChat.values()].sort((a, b) => a.title.localeCompare(b.title) || a.chatId.localeCompare(b.chatId));
}

/** One source chat as seen by one account: `id` is that account's own row, so history and forwarding always use exactly this account. */
export type SourceChat = { id: string; chatId: string; accountId: string; title: string; type: string; members: number | null; username: string | null; role: 'owner' | 'admin' | 'unverified' };
export const SOURCE_KINDS = ['Groups', 'Channels', 'Bots'] as const;
export type SourceKind = typeof SOURCE_KINDS[number];
export const sourceKind = (type: string): SourceKind => type === 'channel' ? 'Channels' : type === 'bot' ? 'Bots' : 'Groups';
/** Chats offered as a forwarding source: rows the server marked as owned or administered by an account the viewer connected themselves, kept apart per account.
 * Rows whose role Telegram has not verified are listed as 'unverified' and cannot be picked; merely joined chats never appear. */
export function unifySources(items: DiscoveredDialog[]): SourceChat[] {
  const seen = new Set<string>();
  const out: SourceChat[] = [];
  for (const d of items) {
    const role = d.source === true && (d.owner_role === 'owner' || d.owner_role === 'admin') ? d.owner_role : d.source_unverified === true ? 'unverified' as const : null;
    if (d.access_status !== 'accessible' || !role || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push({ id: d.id, chatId: d.telegram_chat_id, accountId: d.account_id, title: d.title, type: d.type, members: d.member_count, username: d.username, role });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}
/** Accounts that may feed the source picker: only those the server marked as connected by the viewer. */
export type SourceOwner = { id: string; name: string; phone: string; ready: boolean };
export function sourceOwners(accounts: DiscoveryStatus[]): SourceOwner[] {
  return accounts.filter(a => a.source !== undefined).map(a => ({ id: a.account_id, name: a.label, phone: a.phone_masked, ready: a.source === 'ready' }));
}

/** The account that will send to this group: the first chosen account with Telegram-verified send permission. */
export function senderFor(group: UnifiedGroup, accountOrder: string[]): GroupAccountLink | null {
  for (const id of accountOrder) {
    const link = group.links.find(l => l.accountId === id && l.permission === 'allowed');
    if (link) return link;
  }
  return null;
}

/** Why a group cannot be selected right now, or '' when it can. */
export function groupBlockReason(group: UnifiedGroup, accountOrder: string[]) {
  if (senderFor(group, accountOrder)) return '';
  const verified = group.links.filter(l => l.permission === 'allowed');
  if (verified.length) return 'The account that can send here is not selected for forwarding';
  return group.links[0]?.reason || 'Send permission not verified';
}

/** Split the selection into one task per sending account; groups with no eligible sender are reported, never sent. */
export function planSends(selectedChatIds: Iterable<string>, groups: UnifiedGroup[], accountOrder: string[], sourceChatId = '') {
  const byChat = new Map(groups.map(g => [g.chatId, g]));
  const perAccount = new Map<string, string[]>();
  const unassigned: string[] = [];
  for (const chatId of selectedChatIds) {
    const group = byChat.get(chatId);
    const link = group && chatId !== sourceChatId ? senderFor(group, accountOrder) : null;
    if (!link) { unassigned.push(chatId); continue; }
    perAccount.set(link.accountId, [...(perAccount.get(link.accountId) ?? []), link.dialogId]);
  }
  return { perAccount, unassigned };
}

/** Selection kept across refreshes and filters, limited to groups that are still sendable. */
export function effectiveSelection(selected: Set<string>, groups: UnifiedGroup[], accountOrder: string[]) {
  return groups.filter(g => selected.has(g.chatId) && senderFor(g, accountOrder)).map(g => g.chatId);
}

/** How many selected groups each sending account would receive, to compare with the per-task limit. */
export function perAccountCounts(selectedChatIds: Iterable<string>, groups: UnifiedGroup[], accountOrder: string[]) {
  const { perAccount } = planSends(selectedChatIds, groups, accountOrder);
  return new Map([...perAccount].map(([id, list]) => [id, list.length]));
}
/** Select every shown sendable group without pushing any sending account past the per-task limit. */
export function selectWithinLimit(current: string[], candidates: UnifiedGroup[], groups: UnifiedGroup[], accountOrder: string[], max: number) {
  const next = new Set(current), counts = perAccountCounts(current, groups, accountOrder);
  let skipped = 0;
  for (const g of candidates) {
    if (next.has(g.chatId)) continue;
    const sender = senderFor(g, accountOrder);
    if (!sender) continue;
    const used = counts.get(sender.accountId) ?? 0;
    if (used >= max) { skipped++; continue; }
    counts.set(sender.accountId, used + 1); next.add(g.chatId);
  }
  return { next, skipped };
}

// Both services report the commit Koyeb deployed; nothing is claimed when either side did not report one.
export function versionLine(web: string | null, workers: (string | null)[]) {
  const worker = workers.length ? [...new Set(workers.map(c => c ?? "not reported"))].join(", ") : "offline";
  const same = Boolean(web) && workers.length > 0 && workers.every(c => c === web);
  return `Web ${web ?? "not reported"} · Worker ${worker} · ${same ? "Same commit" : web && workers.length && workers.every(Boolean) ? "Different commits — redeploy" : "Cannot compare"}`;
}

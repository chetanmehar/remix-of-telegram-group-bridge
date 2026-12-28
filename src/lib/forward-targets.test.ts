import { describe, expect, it } from 'vitest';
import type { DiscoveredDialog, DiscoveryStatus } from './backend/dialog-discovery';
import { unifyGroups, senderFor, groupBlockReason, planSends, effectiveSelection, unifySources, sourceOwners } from './forward-targets';

// Test-only catalogue rows; these prove selection rules, not a live Telegram scan.
const row = (id: string, chat: string, account: string, extra: Partial<DiscoveredDialog> = {}): DiscoveredDialog => ({ id, account_id: account, telegram_chat_id: chat, title: `Group ${chat}`, member_count: null, username: null, type: 'supergroup', access_status: 'accessible', send_permission: 'allowed', send_reason: 'Member with permission to send messages', membership: 'member', source: false, owner_role: 'member', source_unverified: false, last_synced_at: null, ...extra });

describe('unified group list across accounts', () => {
  it('merges the same chat seen by two accounts into one row and keeps both accounts', () => {
    const groups = unifyGroups([row('d1', '-1001', 'A'), row('d2', '-1001', 'B'), row('d3', '-1002', 'B')]);
    expect(groups.map(g => g.chatId)).toEqual(['-1001', '-1002']);
    expect(groups[0]?.links.map(l => l.accountId)).toEqual(['A', 'B']);
  });
  it('excludes channels, denied groups and chats the account left', () => {
    const groups = unifyGroups([row('c', '-1', 'A', { type: 'channel' }), row('d', '-2', 'A', { send_permission: 'denied' }), row('l', '-3', 'A', { access_status: 'inaccessible' }), row('g', '-4', 'A', { type: 'group' })]);
    expect(groups.map(g => g.chatId)).toEqual(['-4']);
  });
  it('offers as sources only the chats the server marked as the viewer\'s own account', () => {
    expect(unifySources([row('c', '-1', 'A', { type: 'channel', source: true, owner_role: 'owner' }), row('o', '-2', 'B', { type: 'channel' }), row('g', '-3', 'B', { source: false })]).map(s => s.chatId)).toEqual(['-1']);
  });
  it('keeps the same chat apart per account, so history and forwarding use exactly the account that was picked', () => {
    const list = unifySources([row('a1', '-1', 'A', { source: true, owner_role: 'owner' }), row('b1', '-1', 'B', { source: true, owner_role: 'owner' })]);
    expect(list.map(s => [s.id, s.accountId, s.chatId])).toEqual([['a1', 'A', '-1'], ['b1', 'B', '-1']]);
  });
  it('offers only owned or administered chats, lists unverified ones as such and never a merely joined chat', () => {
    const list = unifySources([row('o', '-1', 'A', { source: true, owner_role: 'owner' }), row('a', '-2', 'A', { source: true, owner_role: 'admin' }), row('u', '-3', 'A', { owner_role: 'unverified', source_unverified: true }), row('m', '-4', 'A', { owner_role: 'member' }), row('x', '-5', 'A', { source: true, owner_role: 'member' })]);
    expect(list.map(s => [s.id, s.role])).toEqual([['o', 'owner'], ['a', 'admin'], ['u', 'unverified']]);
  });
  it('lists as source accounts only those the server marked, with name and masked phone', () => {
    const acc = (account_id: string, extra: Partial<DiscoveryStatus>): DiscoveryStatus => ({ account_id, label: `Acc ${account_id}`, connection_status: 'connected', account_status: 'active', enabled: true, forwarding_enabled: true, phone_masked: '+91•••••210', sendable: 0, unverified: 0, destination_ids: [], status: 'synced', discovered: 0, synced: 0, failed: 0, pages: 0, pagination_complete: true, last_synced_at: null, next_sync_at: null, next_attempt_at: null, error: '', ...extra });
    expect(sourceOwners([acc('A', { source: 'ready' }), acc('B', { source: 'unavailable' }), acc('C', {})])).toEqual([{ id: 'A', name: 'Acc A', phone: '+91•••••210', ready: true }, { id: 'B', name: 'Acc B', phone: '+91•••••210', ready: false }]);
  });
});

describe('account-to-group matching', () => {
  const groups = unifyGroups([row('a1', '-1', 'A', { send_permission: 'unverified', send_reason: 'Telegram did not return group permissions; rescan to verify' }), row('b1', '-1', 'B'), row('a2', '-2', 'A'), row('a3', '-3', 'A', { send_permission: 'unverified', send_reason: 'Not verified' })]);
  it('sends through an account that has verified permission, never one that is unverified', () => {
    expect(senderFor(groups[0]!, ['A', 'B'])?.accountId).toBe('B');
  });
  it('unverified-only groups cannot be selected and show the reason', () => {
    expect(senderFor(groups[2]!, ['A', 'B'])).toBeNull();
    expect(groupBlockReason(groups[2]!, ['A', 'B'])).toBe('Not verified');
  });
  it('a group whose only permitted account is not chosen is not sendable', () => {
    expect(senderFor(groups[0]!, ['A'])).toBeNull();
    expect(groupBlockReason(groups[0]!, ['A'])).toBe('The account that can send here is not selected for forwarding');
  });
  it('splits the selection into one task per sending account with that account’s own dialog IDs', () => {
    const plan = planSends(['-1', '-2', '-3'], groups, ['A', 'B']);
    expect(Object.fromEntries(plan.perAccount)).toEqual({ B: ['b1'], A: ['a2'] });
    expect(plan.unassigned).toEqual(['-3']);
  });
  it('never sends to the source group', () => {
    expect(planSends(['-2'], groups, ['A'], '-2').unassigned).toEqual(['-2']);
  });
  it('keeps selections across refresh only while still sendable', () => {
    expect(effectiveSelection(new Set(['-1', '-2', '-3', '-9']), groups, ['A', 'B'])).toEqual(['-1', '-2']);
  });
});

describe('deployed version line', () => {
  it('says Same commit only when the Web Service and every live Worker report the same one', async () => {
    const { versionLine } = await import('./forward-targets');
    expect(versionLine('abc1234', ['abc1234'])).toBe('Web abc1234 · Worker abc1234 · Same commit');
    expect(versionLine('abc1234', ['def5678'])).toBe('Web abc1234 · Worker def5678 · Different commits — redeploy');
    expect(versionLine('abc1234', [])).toBe('Web abc1234 · Worker offline · Cannot compare');
    expect(versionLine(null, [null])).toBe('Web not reported · Worker not reported · Cannot compare');
  });
});

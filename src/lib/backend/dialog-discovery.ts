import { z } from 'zod';
const accountId = z.string().regex(/^[a-f0-9]{24}$/i).transform(v => v.toLowerCase());
export const discoveryInput = z.object({ account_id: accountId }).strict();
export const destinationInput = z.object({ account_id: accountId, destination_ids: z.array(accountId).max(1000).refine(ids => new Set(ids).size === ids.length, 'Duplicate destinations') }).strict();
export const discoveryQuery = z.object({ account_id: accountId.optional(), page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(100).default(25), sources: z.literal('1').optional() });
// Private chats and bot conversations are never destinations; bots are message sources only from accounts the viewer connected themselves.
export const personalTypes = ['private', 'bot'];
export type DiscoveredDialog = { id: string; account_id: string; telegram_chat_id: string; title: string; member_count: number | null; username: string | null; type: string; access_status: string; send_permission: 'allowed' | 'unverified' | 'denied'; send_reason: string; membership: string; source: boolean; owner_role: 'owner' | 'admin' | 'member' | 'unverified'; source_unverified: boolean; last_synced_at: string | null };
export type DiscoveryStatus = { account_id: string; label: string; connection_status: string; account_status: string; enabled: boolean; forwarding_enabled: boolean; phone_masked: string; sendable: number; unverified: number; destination_ids: string[]; status: string; discovered: number; synced: number; failed: number; pages: number; pagination_complete: boolean; last_synced_at: string | null; next_sync_at: string | null; next_attempt_at: string | null; error: string; source?: 'ready' | 'unavailable' };
export type DiscoveryList = { accounts: DiscoveryStatus[]; items: DiscoveredDialog[]; total: number; page: number; pages: number; source_account?: SourceAccount };
// Whether any Telegram account the viewer connected themselves can feed the source chat picker right now; each account row carries its own `source` state.
export type SourceAccount = { state: 'ready' | 'unavailable' | 'missing'; label: string; message: string };
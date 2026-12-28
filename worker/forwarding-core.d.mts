export function subscriptionStop(user: Record<string, unknown> | null | undefined, planCode: unknown, now: number): string;
export function nextUtcDay(now: number): number;
export const SOURCE_TYPES: string[];
export const SOURCE_ROLES: string[];
export function sourceDialog(dialog: Record<string, unknown> | null | undefined): boolean;
export function ownSourceAccount(account: Record<string, unknown> | null | undefined, userId: unknown): boolean;

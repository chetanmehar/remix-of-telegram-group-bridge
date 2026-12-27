import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SOURCE_KINDS, sourceKind, type SourceChat, type SourceKind } from '@/lib/forward-targets';
import type { SourceAccount } from '@/lib/backend/dialog-discovery';

const ONE: Record<SourceKind, string> = { Groups: 'group', Channels: 'channel', Bots: 'bot conversation' };
const detail = (c: SourceChat) => [c.type === 'supergroup' ? 'Supergroup' : c.type === 'channel' ? 'Channel' : c.type === 'bot' ? 'Bot' : 'Group', c.username ? `@${c.username}` : '', c.type === 'bot' ? '' : c.members != null ? `${c.members.toLocaleString()} ${c.type === 'channel' ? 'subscribers' : 'members'}` : '', `ID ${c.chatId}`].filter(Boolean).join(' · ');

/** Source chat choice: three kinds, one chat at a time, only chats the server marked as the viewer's own Telegram account. */
export function SourceChatPicker({ sources, account, loading, value, onChange }: { sources: SourceChat[]; account: SourceAccount | undefined; loading: boolean; value: string; onChange: (chatId: string) => void }) {
  const [open, setOpen] = useState<SourceKind | null>(null);
  const [search, setSearch] = useState('');
  const ready = account?.state === 'ready';
  const picked = sources.find(s => s.chatId === value);
  const rows = open ? sources.filter(s => sourceKind(s.type) === open) : [];
  const shown = rows.filter(s => !search.trim() || s.title.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="space-y-2 text-xs">
      <p className="text-sm font-semibold">Source Chat{ready && account.label ? <span className="font-normal text-muted-foreground"> · from {account.label} only</span> : null}</p>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Source chat kind">
        {SOURCE_KINDS.map(k => <Button key={k} type="button" variant="outline" aria-pressed={open === k} onClick={() => { setOpen(open === k ? null : k); setSearch(''); }} className={`min-h-11 ${open === k ? 'border-primary bg-primary/30' : ''}`}>{k}</Button>)}
      </div>
      {loading && <p className="text-muted-foreground">Loading your chats…</p>}
      {!loading && account && !ready && <p role="alert" className="break-words text-destructive">{account.message}</p>}
      {picked ? <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-primary bg-input/40 p-2">
        <div className="min-w-0"><p className="truncate text-sm font-semibold">Source: {picked.title}</p><p className="break-words text-muted-foreground">{detail(picked)}</p></div>
        <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => onChange('')}>Clear Source</Button>
      </div> : !open && <p className="text-muted-foreground">No source chat chosen: your typed message is sent to all selected groups. Press Groups, Channels or Bots to forward original messages instead.</p>}
      {open && !loading && (!account || ready) && <div className="space-y-2 rounded-md border border-border p-2">
        <p className="text-muted-foreground">{rows.length} {ONE[open]}{rows.length === 1 ? '' : 's'} in your own Telegram account</p>
        {rows.length > 8 && <input aria-label={`Search ${open.toLowerCase()}`} value={search} onChange={e => setSearch(e.target.value)} placeholder={`Search ${open.toLowerCase()}…`} className="w-full rounded-md border border-border bg-input p-2 text-sm" />}
        {shown.length > 0 && <ul aria-label={`Your ${open.toLowerCase()}`} className="max-h-72 divide-y divide-border overflow-y-auto">
          {shown.map(c => <li key={c.chatId}>
            <button type="button" aria-pressed={c.chatId === value} onClick={() => { onChange(c.chatId); setOpen(null); }} className={`block min-h-12 w-full p-2 text-left ${c.chatId === value ? 'bg-primary/30' : ''}`}>
              <span className="block truncate text-sm font-semibold">{c.title}</span>
              <span className="block break-words text-muted-foreground">{detail(c)}</span>
            </button>
          </li>)}
        </ul>}
        {!rows.length && <p className="text-muted-foreground">No {ONE[open]}s found in your own Telegram account yet. Press Scan All Accounts below, then open this list again.</p>}
        {rows.length > 0 && !shown.length && <p className="text-muted-foreground">No {ONE[open]} matches this search.</p>}
      </div>}
    </div>
  );
}

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { SOURCE_KINDS, sourceKind, type SourceChat, type SourceKind, type SourceOwner } from '@/lib/forward-targets';
import type { SourceAccount } from '@/lib/backend/dialog-discovery';

const ONE: Record<SourceKind, string> = { Groups: 'group', Channels: 'channel', Bots: 'bot conversation' };
const ROLE: Record<SourceChat['role'], string> = { owner: 'Owner', admin: 'Admin', unverified: 'Ownership not verified' };
const detail = (c: SourceChat) => [ROLE[c.role], c.type === 'supergroup' ? 'Supergroup' : c.type === 'channel' ? 'Channel' : c.type === 'bot' ? 'Bot' : 'Group', c.username ? `@${c.username}` : '', c.type === 'bot' ? '' : c.members != null ? `${c.members.toLocaleString()} ${c.type === 'channel' ? 'subscribers' : 'members'}` : '', `ID ${c.chatId}`].filter(Boolean).join(' · ');
const ownerName = (o: SourceOwner | undefined) => o ? `${o.name}${o.phone ? ` · ${o.phone}` : ''}` : 'Unknown account';

/** Source chat choice: three kinds, one chat at a time, listed per account the viewer connected themselves (the server decides which). */
export function SourceChatPicker({ sources, owners, account, loading, value, onChange }: { sources: SourceChat[]; owners: SourceOwner[]; account: SourceAccount | undefined; loading: boolean; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState<SourceKind | null>(null);
  const [search, setSearch] = useState('');
  const ready = account?.state === 'ready';
  const picked = sources.find(s => s.id === value && s.role !== 'unverified');
  const rows = open ? sources.filter(s => sourceKind(s.type) === open) : [];
  const shown = rows.filter(s => !search.trim() || s.title.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="space-y-2 text-xs">
      <p className="text-sm font-semibold">Source Chat{ready ? <span className="font-normal text-muted-foreground"> · chats your connected accounts own or administer</span> : null}</p>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Source chat kind">
        {SOURCE_KINDS.map(k => <Button key={k} type="button" variant="outline" aria-pressed={open === k} onClick={() => { setOpen(open === k ? null : k); setSearch(''); }} className={`min-h-11 ${open === k ? 'border-primary bg-primary/30' : ''}`}>{k}</Button>)}
      </div>
      {loading && <p className="text-muted-foreground">Loading your chats…</p>}
      {!loading && account && !ready && <p role="alert" className="break-words text-destructive">{account.message}</p>}
      {picked ? <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-primary bg-input/40 p-2">
        <div className="min-w-0"><p className="truncate text-sm font-semibold">Source: {picked.title}</p><p className="break-words text-muted-foreground">{detail(picked)}</p><p className="break-words text-muted-foreground">Account: {ownerName(owners.find(o => o.id === picked.accountId))}</p></div>
        <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => onChange('')}>Clear Source</Button>
      </div> : !open && <p className="text-muted-foreground">No source chat chosen: your typed message is sent to all selected groups. Press Groups, Channels or Bots to forward original messages instead.</p>}
      {open && !loading && (!account || ready) && <div className="space-y-3 rounded-md border border-border p-2">
        {rows.length > 8 && <input aria-label={`Search ${open.toLowerCase()}`} value={search} onChange={e => setSearch(e.target.value)} placeholder={`Search ${open.toLowerCase()}…`} className="w-full rounded-md border border-border bg-input p-2 text-sm" />}
        {owners.map(o => {
          const mine = shown.filter(s => s.accountId === o.id), all = rows.filter(s => s.accountId === o.id).length;
          return <section key={o.id} aria-label={`${open} of ${ownerName(o)}`} className="space-y-1">
            <h3 className="break-words text-sm font-semibold">{ownerName(o)} <span className="font-normal text-muted-foreground">· {all} {ONE[open]}{all === 1 ? '' : 's'}</span></h3>
            {!o.ready ? <p className="text-destructive">This account is not connected or enabled right now, so its chats are not shown. Reconnect it in Accounts.</p>
              : mine.length ? <ul className="max-h-72 divide-y divide-border overflow-y-auto">
                {mine.map(c => <li key={c.id}>
                  <button type="button" aria-pressed={c.id === value} disabled={c.role === 'unverified'} onClick={() => { onChange(c.id); setOpen(null); }} className={`block min-h-12 w-full p-2 text-left disabled:opacity-60 ${c.id === value ? 'bg-primary/30' : ''}`}>
                    <span className="block truncate text-sm font-semibold">{c.title}</span>
                    <span className="block break-words text-muted-foreground">{detail(c)}</span>
                    {c.role === 'unverified' && <span className="block break-words text-muted-foreground">Telegram has not confirmed this account owns or administers this chat, so it cannot be picked. Press Scan All Accounts below to check again.</span>}
                  </button>
                </li>)}
              </ul>
              : <p className="text-muted-foreground">{all ? `No ${ONE[open]} matches this search.` : `This account does not own or administer any ${ONE[open]} that Telegram has confirmed. Chats it only joined are not listed. Press Scan All Accounts below to check again.`}</p>}
          </section>;
        })}
      </div>}
    </div>
  );
}

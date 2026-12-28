import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import type { MessagePreview } from '@/lib/backend/forwarding';

type Loaded = { id: string; status: string; error: string; items: MessagePreview[]; more: boolean };
const KIND: Record<string, string> = { text: 'Text', photo: 'Photo', video: 'Video', voice: 'Voice', audio: 'Audio', sticker: 'Sticker', gif: 'GIF', poll: 'Poll', file: 'File', media: 'Media' };

/** Lists real messages of the chosen source chat, read by the Worker through the user's own account. */
export function MessagePicker({ accountId, sourceId, selected, onChange, max, emptyNote = 'No message chosen: the newest messages of the source chat are forwarded.' }: { accountId: string; sourceId: string; selected: number[]; onChange: (ids: number[]) => void; max: number; emptyNote?: string }) {
  const [items, setItems] = useState<MessagePreview[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const [note, setNote] = useState('');
  const [more, setMore] = useState(false);
  const run = useRef(0);
  // A different chat or account starts from an empty list; nothing from the previous chat stays selectable.
  useEffect(() => () => { run.current++; }, []);
  const load = async (older: boolean) => {
    const mine = ++run.current; setState('loading'); setNote('');
    try {
      const beforeId = older && items.length ? Math.min(...items.map(i => i.id)) : undefined;
      const { id } = await apiFetch<{ id: string }>('/api/me/forwarding/messages', { method: 'POST', body: JSON.stringify({ accountId, sourceId, ...(beforeId ? { beforeId } : {}) }) });
      for (let i = 0; i < 90 && mine === run.current; i++) {
        const r = await apiFetch<Loaded>(`/api/me/forwarding/messages?id=${id}`);
        if (mine !== run.current) return;
        if (r.status === 'ready') { setItems(prev => older ? [...prev, ...r.items.filter(n => !prev.some(p => p.id === n.id))] : r.items); setMore(r.more); setState('ready'); return; }
        if (r.status === 'failed') { setNote(r.error || 'Messages could not be loaded'); setState('failed'); return; }
        if (r.error) setNote(r.error);
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      if (mine === run.current) { setNote('The Worker did not answer in time; check that it is running and try again'); setState('failed'); }
    } catch (e) { if (mine === run.current) { setNote(e instanceof Error ? e.message : 'Messages could not be loaded'); setState('failed'); } }
  };
  // The chosen chat's history opens by itself; "Reload Messages" asks again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setItems([]); setMore(false); void load(false); }, [accountId, sourceId]);
  const toggle = (id: number) => onChange(selected.includes(id) ? selected.filter(x => x !== id) : selected.length >= max ? selected : [...selected, id].sort((a, b) => a - b));
  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={state === 'loading'} onClick={() => void load(false)}>{state === 'loading' ? 'Loading messages…' : 'Reload Messages'}</Button>
        <span className={selected.length >= max ? 'text-gold' : 'text-muted-foreground'}>{selected.length} of {max} selected</span>
        {selected.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() => onChange([])}>Clear</Button>}
      </div>
      {note && <p role={state === 'failed' ? 'alert' : 'status'} className={`break-words ${state === 'failed' ? 'text-destructive' : 'text-gold'}`}>{note}</p>}
      {!selected.length && <p className="text-muted-foreground">{emptyNote}</p>}
      {state === 'ready' && !items.length && <p className="text-muted-foreground">No forwardable messages found in this chat.</p>}
      {items.length > 0 && <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {items.map(m => { const on = selected.includes(m.id); return (
          <li key={m.id}>
            <button type="button" role="checkbox" aria-checked={on} disabled={!m.forwardable || (!on && selected.length >= max)} onClick={() => toggle(m.id)} className="grid min-h-12 w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-2 p-2 text-left disabled:opacity-60">
              <span className={`mt-0.5 grid size-5 place-items-center rounded-md border-2 ${on ? 'border-primary bg-primary' : 'border-muted-foreground'}`}>{on && <Check className="size-3.5 text-primary-foreground" />}</span>
              <span className="min-w-0">
                <span className="block break-words text-sm">{m.kind !== 'text' && <span className="mr-1 rounded-sm bg-primary/30 px-1 text-xs">{KIND[m.kind] ?? 'Media'}</span>}{m.text || 'No caption'}</span>
                <span className="block text-muted-foreground">#{m.id} · {KIND[m.kind] ?? 'Media'}{m.album ? ' · part of an album' : ''}{m.date ? ` · ${new Date(m.date).toLocaleString()}` : ''}{m.buttons ? ` · ${m.buttons} button${m.buttons > 1 ? 's' : ''}` : ''}</span>
                {(m.buttonLabels ?? []).length > 0 && <span className="block break-words text-muted-foreground">Buttons: {(m.buttonLabels ?? []).map(b => `[${b.text || 'Button'}${b.kind === 'link' ? ' · link' : b.kind === 'callback' ? ' · bot action' : ''}]`).join(' ')}{m.buttons > (m.buttonLabels ?? []).length ? ` +${m.buttons - (m.buttonLabels ?? []).length} more` : ''}</span>}
                {!m.forwardable && <span className="block text-destructive">{m.reason}</span>}
              </span>
            </button>
          </li>); })}
      </ul>}
      {more && state !== 'loading' && <Button type="button" variant="outline" size="sm" onClick={() => void load(true)}>Load Older Messages</Button>}
      {items.some(m => m.buttons > 0) && <p className="text-muted-foreground">Buttons are never removed by this app: messages are sent with Telegram's own forward. Telegram decides whether they stay: link buttons usually survive a forward, while a keyboard that contains bot-action buttons is usually dropped as a whole. Turn off Send as a copy for button messages. A matching keyboard does not verify that the original bot still answers its actions. After sending, the task history shows for each group whether Telegram kept the buttons.</p>}
    </div>
  );
}

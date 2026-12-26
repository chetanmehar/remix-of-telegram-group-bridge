import { createFileRoute } from '@tanstack/react-router';
import { withGatedDb } from '@/lib/backend/app-config.server';
import { api, readJson, requireUser, HttpError } from '@/lib/backend/http.server';
import { requestMessagePreview, getMessagePreview } from '@/lib/backend/message-import.server';
export const Route = createFileRoute('/api/me/forwarding/messages')({ server: { handlers: {
  GET: api(async ({ request }) => { const actor = { ...await requireUser(request), isOwner: false }; const id = new URL(request.url).searchParams.get('id') ?? ''; if (!/^[a-f\d]{24}$/i.test(id)) throw new HttpError(400, 'Invalid request id'); return withGatedDb(request, 'forwarding', db => getMessagePreview(db, actor, id)); }),
  POST: api(async ({ request }) => { const actor = { ...await requireUser(request), isOwner: false }; const body = await readJson(request); return withGatedDb(request, 'forwarding', db => requestMessagePreview(db, actor, body)); }),
} } });

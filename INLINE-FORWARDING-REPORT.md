# Inline buttons and multi-group forwarding — 28 December 2026

## Changes
- Original source messages still use `messages.ForwardMessages` via the existing Koyeb Worker; no text-only fallback, recreated keyboard, Bot API fallback or new sending path.
- Messages with inline buttons now refuse copy mode before submission with a clear instruction to turn it off. Ordinary messages still support copies.
- Button outcome compares rows, labels, action types, URL targets and callback data. Partial loss no longer counts as “Inline buttons kept”. If the acknowledged update contains no delivered message, the Worker reads the acknowledged IDs through the exact destination peer. A failed read-back reports preservation as unverified and never resends.
- Telegram RPC rejection codes remain in per-destination errors. When Telegram returns a delivered message without its keyboard, the note says it removed the buttons and did not return a reason; no invented cause.
- Isolated permission/rejection failures no longer pause safe remaining destinations even with Stop on Error enabled. Account/source/plan/authorization blocks and uncertain submissions still pause; uncertain sends never retry automatically.
- Existing text-repeat controls now include total sends per group (first send included), 1–1,000; default 10. Next rounds are queued only after acknowledgement and only below the finite count. Older repeat tasks without the new count use 10.
- Existing Scheduler controls include total scheduled runs, 1–1,000; new UI schedules default to 10, Once uses 1. Source-message campaigns reuse the existing forwarding engine; scheduled runs never become nested repeats. Skipped busy occurrences consume a scheduled occurrence, not a delivery. Older forwarding schedules without a count stop at 1,000 occurrences. Unrelated legacy notification/broadcast/automation behavior is unchanged unless an explicit count is supplied.
- Selected destination count, Select All, separate source categories, ownership, permissions, batch limits, FloodWait, Pause/Resume/Stop and durable queues remain in place. The 100-group rule was already supported and was exercised separately by automated selection/schema tests.

## Verification
- Application suite: 666 tests passed after the final cross-app changes; the targeted Scheduler suite also passed (24 tests).
- Worker suite: 152 tests passed, including partial/changed keyboards, safe read-back failure, isolated group failure, finite one/two-pass repeats, restart recovery, Stop, expiry and uncertainty.
- Build log: clean after code edits.
- Real running app at 1280×1800 and 485×1800: finite text-repeat count/interval and Scheduler count/Once controls exercised without network stubs or simulated accounts; no page exceptions or horizontal overflow. Signed-out only; authenticated submissions were not exercised.
- Unit/driver contracts use isolated test fixtures. They are NOT actual Telegram delivery, live MongoDB state, or proof that 100 real destinations were selected/delivered. No demo data or synthetic delivery confirmations were added to the application.

## Still blocked
There is no MONGO_URI, MTProto API ID/hash or account-session key available in this environment, and no Koyeb deployment access. A real source keyboard, forwarding to a few authorized groups, and actual callback behavior have not been tested. The earlier Koyeb registry deployment failure is not resolved by these changes, and no deployment success is claimed. No Dockerfile, application secret or MongoDB credential was modified.

## Live acceptance after deployment
1. Ensure Koyeb reports a healthy Web service and one running Worker; do not run duplicate Workers.
2. Pick one real bot message with inline URL/callback buttons through its owning account; leave Send as a copy off. Select two or three explicitly authorized test groups.
3. Start once; inspect each job’s pending/sent/failed status and Telegram acknowledgement IDs, and open the delivered messages to check their keyboard and callbacks.
4. If Telegram removes buttons, keep the exact per-group note/RPC error. Matching markup is not proof that the original bot still handles callbacks.
5. Test 100-group selection without starting the task unless the real plan, account and permissions permit it. The selection count must match the selected eligible destinations.
6. Test a finite two-run schedule and Pause/Resume/Stop; inspect logs across an actual Worker restart. Never retry an uncertain submission without inspecting Telegram.

Telegram native forwarding reference: https://core.telegram.org/method/messages.forwardMessages

## Cross-app rule audit
Rule: original messages must not become plain text, each selected authorized group gets its own truthful result, isolated failures must not block safe remaining groups, and repeated forwarding must end at a finite count.

| Place | Code read this turn / verification | Rule outcome |
| --- | --- | --- |
| Mini App `/`, SourceChatPicker, MessagePicker | Source, UI controls exercised signed out; no authenticated source selection | Native selection/account identity retained; finite count control added; copy refused for button messages by shared Worker |
| Mini App `/settings` | Entire screen read; shared taskInput/create APIs read | Same send path/keyboard guard; no alternate sender; safety explanation corrected |
| Owner `/admin/forwarding` | Editor, monitor, controls, detail code read | Shared API/Worker safeguards apply; added missing per-destination status, acknowledgement and button notes in existing detail panel |
| Mini App `/schedule` | Screen exercised signed out; create/edit/control/duplicate APIs read | Configurable finite count; schedule preserves its source task/account/destinations |
| Owner `/admin/scheduler` | Editor, existing schedule value forwarding and APIs read | Existing schedule values preserved; added missing count control for forwarding/group-message campaigns only |
| Shared forwarding API/schema/client and forwarding_tasks/queue/log operations | Read; automated contracts passed | Per-account cap/ownership, idempotency and acknowledgement-only counters preserved; count stored for new tasks; no settled rows rewritten |
| Message preview API, Worker importer, group/account peer gates | Read; existing regression suites passed | Exact owning account, source/destination separation, no other-user fallback; preview remains read-only |
| Koyeb Worker dispatcher, forwarding engine, native account sender | Read; Worker contracts passed | One sender, bounded batches, finite custom repeats; isolated failures continue; uncertainty/expiry/revocation still pause |
| Scheduler Worker hand-offs, recovery, create/edit/duplicate/control | Read; Scheduler contracts passed | Same delivery engine and source account; finite occurrence cap; duplicate remains a new paused campaign, not an edit to delivered records |
| ForwardTaskControls and Owner log views | Read; no signed-in rows available | Mini App already displayed per-job notes; Owner detail gap fixed; shared logs include button outcomes |
| Broadcasts and notification senders | Read | Separate composed Bot API messages already include configured reply_markup; they do not forward originals and were not changed |
| Public Telegram welcome webhook | Sending call read | Composed Open App keyboard, not original-message forwarding; untouched |
| Server role entrypoint | Read | Worker role loads the same Worker; no independent sending path |

No settled sent/paid/refunded/closed records, permissions, stored Owner settings, secrets or example application data were modified.

Owner-screen browser check correctly reached the “Owner only” gate without authentication; no Owner table row, new per-destination detail or Owner count control was exercised live. Both Mini App repeat controls were exercised at both viewport sizes after the final changes.

## Final audit — 28 December 2026 (later)
- Gap fixed: an access refusal raised while checking a destination (left, banned, cannot send, needs rescan) was retried as an unexplained error and, with Stop on Error, paused the whole task. It now fails only that group with its reason. A refused source stops the task with all destinations still pending.
- The per-group note counts link buttons, bot-action (callback) buttons and other buttons separately: kept, changed, removed. When every button is kept and bot-action buttons are present, the note asks for one press in the group, because a matching keyboard does not prove the bot answers.
- Each delivered job stores Telegram's reply reduced to type names, message IDs, forward header and delivered button count (no text, peers or credentials); shown in the Owner task details.
- Worker heartbeat and the Web Service report Koyeb's `KOYEB_GIT_SHA`; Owner > Forwarding > Service Status shows both and says "Same commit" only when they match.
- Telegram limitation (community-reported, not confirmed on these accounts): a forward keeps its keyboard only when every button is a link; one bot-action button drops the whole keyboard. Callback presses are answered only by the bot that sent the message. Supported alternatives: the bot itself posts the message in each group, or the bot's inline mode / a share button (`switch_inline_query`).
- Not done: no real Telegram delivery, deployment or commit comparison was performed from the sandbox.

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
- Application suite: 666 tests passed before the final narrow Scheduler compatibility adjustment; the targeted Scheduler suite was rerun afterwards.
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

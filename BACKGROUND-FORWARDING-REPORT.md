# Persistent background forwarding — report

## What was already in place (checked, not rebuilt)
- Sending runs only in the Koyeb Background Worker; the Mini App and the web service never send.
- Task configuration, status, schedule, per-destination queue and history are MongoDB documents (`forwarding_tasks`, `forwarding_queue`, `forwarding_logs`, `scheduled_tasks`, `task_execution_logs`).
- Closing the Mini App does not touch a task: no browser code pauses, stops or deletes on close.
- Destinations must be explicitly selected and have Telegram-verified send permission for the sending account (server, Worker and UI).
- Pause, Resume, Stop; FloodWait and per-send intervals; uncertain submissions are never resent.

## Gaps found and fixed
| Gap | Fix |
| --- | --- |
| An expired paid plan only downgraded the task to free-plan limits, and expiry was processed only when someone opened the app. | The Worker now stops the task the moment the paid plan date passes, or when a task created under a paid plan finds its owner on the free plan. Reason shown: "Subscription expired; forwarding stopped. Renew the plan, then press Resume". Resume is refused by the server until the plan is active again. The Owner is never gated. |
| A plan/authorization/account block detected while a destination was being prepared marked that destination as failed (lost after Resume). | Such blocks now stop the whole task and put the destination back to pending; nothing is counted as failed and nothing was sent. |
| Owner disabling or unassigning an account mid-batch caused retries and failed destinations. | The Worker re-reads the account before every send and stops the task cleanly. |
| A reached daily limit (account or plan) burned destinations as failed after a few retries. | The task now waits until the next UTC day and continues by itself; the list shows "Continues automatically at …". A missing daily limit (0) stops the task with the reason. |
| Recurring schedule could stack a new run on top of one still sending, then fail on the task limit. | One run per campaign at a time: the occurrence is skipped and logged, the schedule continues. |
| Recurring schedules ignored subscription expiry. | The schedule stops (Failed, with the reason) and hands nothing to the Worker. |
| Cancel/Pause on a schedule left its current run sending. | Cancel stops the run and cancels its unsent deliveries; Pause pauses it (Resume it from Forwarding Tasks). |
| Schedule repeat interval was fixed at 1 hour. | The existing Repeat dropdown offers every 15 min, 30 min, 1 h, 6 h, 12 h, daily, weekly, monthly. |

## Limits that still apply (not bypassed)
- One account sends about one message per 3 seconds at most; FloodWait is waited out in full.
- Per-account daily limit, plan daily/monthly limits, Owner group limit, batch size and parallel-account settings.
- Automatic plan renewal from the wallet still happens only when the app or Owner Panel is opened (existing billing behaviour). With the app closed, an expired plan stops forwarding until renewed.
- After a hard Worker crash the account lock can take up to 5 minutes to free; the task then continues by itself.

## Verification
Automated (stand-in MongoDB and Telegram adapters, no live services):
- Worker: 139 tests pass (10 new): restart mid-task, restart mid-recurring task, interrupted submission stays uncertain, expiry before and during a task, renewal + Resume delivers once, downgrade, Owner disables account, revocation mid-send, daily-limit wait, Stop during a batch.
- App: 654 tests pass (5 new): no stacked runs, expiry stops a campaign, Cancel/Pause reach the run, other users cannot control it, Resume refused after expiry.
- Phone-sized browser check with stand-in API data: schedule page interval choice, create request, Cancel request, and the forwarding list note.

Not tested: real Telegram delivery, real MongoDB Atlas, and the deployed Koyeb Worker (no access from this environment). A real restart test on Koyeb is still needed after redeploying the Web Service and the Worker.

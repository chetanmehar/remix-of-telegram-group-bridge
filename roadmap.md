# Current roadmap — Step 18 integration audit

## Automatic account dialog discovery
- [x] Add durable, account-scoped, fully paginated discovery after authorization and periodic resync with safe retries.
- [x] Add scoped manual Sync Now, persisted progress, and discovered dialogs to both existing group managers without changing forwarding permissions.
- [x] Run automated tests (96 worker / 130 app) and signed-out desktop/mobile checks; report: TELEGRAM-DISCOVERY-REPORT.md.
- [ ] Verify live discovery and manual sync with multiple real authorized Telegram accounts: blocked by unavailable MongoDB/MTProto credentials and Koyeb access; signed-in Owner screen is also unverified.

- [x] Replace external backup storage with bounded encrypted MongoDB files; preserve validation, restore safety, Owner-only downloads and the existing screen.
- [x] Remove external storage dependency/configuration; update deployment guidance; 574 app + 70 worker tests and phone/desktop download checks passed. Report: MONGODB-BACKUP-REPORT.md.

- [x] Stages 1–3: functionality, security/database and worker source audits.
- [x] Stage 4: real Dashboard/Analytics/Profile reads, honest Tools controls, generic-write restrictions, notification batch/result fencing and restore drain fixes; tests, browser checks and Git.
- [ ] Shared notification gates and shared Telegram cooldown: deferred by Owner (small fixes only); require separate estimate/approval.
- [x] Stage 5: final report, 567 app + 70 worker tests, typecheck/build, 14 real signed-out phone/desktop screen checks and 25 API rejection checks; narrow Telegram attribute compatibility fixes.
- [ ] Live API & Integrations manager: existing non-secret preview only; awaits separate Owner scope/approval.
- [ ] Live acceptance for Steps 1–17: requires MongoDB Atlas, Telegram, account credentials, backup encryption key and deployed single Koyeb worker; Owner db-init required. Backup snapshot cap remains 12 MiB.

Steps 1–17 remain intact. No Step 19 work.
- [ ] Update OWNER_TELEGRAM_ID, SESSION_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET: secure form declined; awaiting values entered directly in Koyeb (or Lovable Project Settings > Secrets for preview).
- [x] Give Koyeb web/worker env var placement and post-deploy db-init/webhook steps for GitHub-based hosting.
- [x] Restore Owner Logs list, CSV export and summary/retention API routes; 13 tests and preview build pass.
- [ ] Diagnose Telegram phone login: inspect real Koyeb Worker logs and capture the exact Telegram RPC error.
- [ ] Audit sendCode, code/hash verification, 2FA, session persistence and QR parity; implement only the root-cause fix.
- [ ] Surface safe exact errors in Mini App and Owner Panel; run targeted tests and report whether real Telegram login was tested.

## Mini App account-specific discovery and destinations
- [x] Keep Start submission progress and server errors beside the button; block repeat clicks while submitting without changing forwarding permissions or limits.
- [x] Scope Mini App discovery to the validated opener, including Owner sessions; require explicit MTProto authorization.
- [x] Integrate account-linked discovered destinations with saved forwarding tasks and worker permission checks.
- [x] Test identity validation, isolation, pagination, selection and forwarding; 106 app / 66 worker tests and three signed-out browser sizes; report in TELEGRAM-DISCOVERY-REPORT.md.
- [ ] Verify real multi-user Telegram scanning, saved selections and forwarding: blocked by unavailable MongoDB/MTProto credentials and authorized Koyeb access.
- [x] Fix "Invalid input" on Start: 538 groups exceeded the 500-per-task cap; Mini App now shows selected/max, caps Select All and explains field errors.

## Integrated accounts → scan → selection → forwarding fix
- [x] List every connected account with status, masked phone, Use for Forwarding and the blocking reason; multi-account choice.
- [x] Scan all accounts; unified de-duplicated group list with sending account, search, account filter, Select/Deselect All, 1,000 cap.
- [x] Record Telegram send permission per account at scan time; exclude channels/denied, show unverified as unselectable; enforce on server and Worker.
- [x] Start creates one Worker task per sending account; exact Telegram error per failed group; live per-group results.
- [ ] Live test with real accounts, groups, MongoDB and Koyeb Worker: blocked (no access from here).

## Second account daily sending limit
- [x] Make Owner account-limit saves atomic for the exact account ID, read the committed value back from MongoDB, and surface save/read-back failures.
- [x] Refresh Owner and Forwarding account data from the verified result; add two-account isolation and eligibility regression tests.
- [ ] Verify the second account's deployed MongoDB record and live Forwarding eligibility: blocked until deployed database/Owner access is available.

## Owner authorization and multi-user assignments
- [x] Add unique per-user Pending/Approved/Rejected/Revoked MongoDB records; new non-Owner users default to Pending and no roles are stored.
- [x] Add Owner-only approve/reject/revoke and multi-account assignment APIs with activity logs and committed-read verification.
- [x] Enforce authorization and assigned-account isolation in account, discovery, forwarding and Worker paths; revocation pauses pending work without touching sessions.
- [x] Add the Authorization section to existing User Management with assigned accounts and history, preserving the current UI.
- [x] Run authorization, isolation, regression, Worker and browser checks; document automated separately from unavailable live MongoDB/Telegram verification (638 app + 117 Worker; report OWNER-AUTHORIZATION-REPORT.md).
- [ ] Verify Jennifer and deployed authorization/assignment records in real MongoDB and live Telegram workflows: blocked by unavailable Atlas/Koyeb/Telegram access from this environment.

## Forwarding upgrade (limits, message import, queue)
- [x] Owner-configurable group limit (default 1,000, no 50 default); Mini App names the limit that applies and counts per sending account.
- [x] Pick Telegram messages from an authorized source chat (Worker reads previews); native forward keeps the sender, protected messages are refused with a clear reason.
- [x] Optional channel destinations only where the account has post rights and the Owner allows it.
- [x] Worker: batches per account session, configurable parallel accounts, fewer repeated Telegram/Mongo calls; limits and FloodWait unchanged.
- [x] History shows delivered / failed / pending / uncertain per task and per destination (649 app + 129 Worker tests; report FORWARDING-UPGRADE-REPORT.md).
- [ ] Live Telegram delivery test of the upgrade: blocked from here (no Atlas/Koyeb/Telegram access); needs redeploy of web + Worker.

## UI cleanup (unused buttons)
- [x] Removed dead, duplicate and decorative controls on Mini App pages and Owner Accounts/Groups/Integrations/Forwarding; removed vs retained listed in the report.
- [ ] Owner table row actions (Broadcasts, Notifications, Content, Referrals, Plans, Scheduler, Database) are still icon-only: awaiting your decision to convert them to text labels.

## Persistent background forwarding
- [x] Worker stops tasks on plan expiry, revoked authorization or a disabled account, keeping unsent destinations pending for Resume.
- [x] Reached daily limits wait for the next UTC day instead of failing destinations.
- [x] Recurring schedules: selectable interval (15 min – monthly), one run at a time, stop on plan expiry, Pause/Cancel reach the running send.
- [x] Tests for persistence, restart recovery, expiry, Stop and duplicate prevention (139 Worker + 654 app); report BACKGROUND-FORWARDING-REPORT.md.
- [ ] Live restart/delivery test on Koyeb with real Telegram and Atlas: blocked from here; needs redeploy of web + Worker.


## Complete UI button cleanup (27 Dec)
- [x] Label every icon-only action, remove duplicate header shortcuts and the decorative Owner bell, confirm remaining Deletes; all pages opened at phone and desktop size. Report: UI-CLEANUP-REPORT.md.
- [ ] Click through Owner table rows with real data: needs the deployed app with MongoDB.

## Telegram message picker upgrade (27 Dec)
- [x] Bots and private chats as sources (own session only), picker for any source chat with older pages and button labels, per-delivery button report, per-account source rule; report: MESSAGE-PICKER-REPORT.md.
- [ ] Live test with a real account, bot chat and test group on Koyeb: blocked (no access from here).


## Own-account source chats (27 Dec)
- [x] Source Chat lists only the viewer's own Telegram account in three sections (Groups and Supergroups, Channels, Bots); server, message preview, task creation and Worker refuse any other account; destinations unchanged.
- [x] Confirmed: the Owner's own account is the one matching the Owner login identity; normal users keep their own account only.
- [ ] Live check with the real Owner account on Koyeb: blocked (no access from here).

## Source chat picker with three buttons (27 Dec)
- [x] Dropdown replaced by Groups / Channels / Bots buttons; one source chat, history opens on selection; server reports whether the own (Owner) account is usable and never falls back to other accounts; tests + phone-sized check.
- [ ] Live check with the real Owner account, a bot message with buttons and a test group on Koyeb: blocked (no access from here).

## Per-user connected-account source chats (27 Dec)
- [x] Source chats come from every account the logged-in user connected (not only the Owner-ID account); Groups / Channels / Bots lists are split per account with name and masked phone; history and forwarding use exactly the owning account; two-user, two-accounts-each isolation tests on server and Worker.

## Inline buttons and multi-group delivery (28 Dec)
- [x] Tighten native keyboard outcome checks; reject copy mode for button messages without recreating buttons.
- [x] Continue after isolated destination failures; test 100-group selection and finite repeat limits.
- [x] Add finite repeat count to existing repeat and schedule controls; verify Worker persistence and checks.
- [ ] Real inline-button delivery to a few authorized groups: blocked by missing MongoDB and MTProto credentials and Koyeb access; no live delivery claim.

## Owned and admin-managed source chats (28 Dec)
- [x] Scan records each chat's Telegram-verified role (owner / admin / member / unverified); Source Chat offers only owned or administered groups, channels and owned bots per account, shows unverified ones as unpickable, hides joined-only chats; server, message loading, task creation and Worker enforce it; tests + desktop and phone checks with stand-in data.
- [ ] Real Telegram check after the Worker deploys (needs the deployed Koyeb Worker and the Owner's accounts): rescan, confirm Owner/Admin labels, forward one button message to 2 test groups.

## Final inline-button forwarding audit (28 Dec)
- [x] Per-group button report now counts link, bot-action and other buttons separately (kept / changed / removed); Telegram's reply summary stored per group and shown in the Owner task details; a refused destination fails only itself; Owner Service Status shows Web and Worker commit.
- [ ] Real Telegram test: one message with link + bot-action buttons to 2 authorized test groups, after Web Service and Worker are Healthy on the same commit. Waits on the Owner's Koyeb deployment and Telegram accounts; not reachable from the sandbox.

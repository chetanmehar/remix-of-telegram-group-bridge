# Forwarding Upgrade and UI Cleanup Report

## 1. Forwarding upgrade

| Area | What changed |
| --- | --- |
| Group selection | No 50-group default. Owner sets "Group Limit / Task (per sending account)" in Owner Panel → Forwarding → Settings (1–1,000, default 1,000). The limit is `min(Owner limit, user's personal limit or plan limit)`, checked per sending account in the Mini App, the API and the Worker. Errors name the rule that applies. A saved Owner value of 50 stays until the Owner changes it. |
| Message import | "Choose Messages" on the forwarding screen (Photo/Video/File/Poll with a source chat). The web service records a request; the Worker reads the 30 newest messages through the user's own authorized account and stores short excerpts for 15 minutes, visible only to that user. "Load Older Messages" pages back. |
| Sender attribution | Default is Telegram's native forward (sender name, formatting, captions, media kept). Optional "Send as a copy without the original sender name". Protected messages/chats are shown disabled with the reason; they are never copied around the protection. |
| Buttons | The picker shows how many buttons a message has and states that Telegram decides whether they stay; nothing promises that buttons are copied or work. |
| Destinations | Groups and supergroups with verified send permission. Channels only when the Owner turns on "Allow Channels Where the Account Can Post" and the scan verified the account's post right. Accounts are rescanned once to record channel rights. |
| Queue | One opened account session now serves a batch of sends (Owner setting, 1–25) instead of reconnecting for every message; several accounts can send at the same time (Owner setting, 1–5); repeated identity/source checks are reused for 60 seconds; task lists use one grouped count query. Every send still waits the account interval (3 s minimum), Owner delay, FloodWait and daily limits. |
| History | Each task shows delivered / failed / pending / uncertain; the per-destination list shows failures first with Telegram's reason. Pause, Resume, Stop, Retry and Delete are labelled buttons. Uncertain submissions pause the task and are never resent. |

Throughput is bounded by Telegram: one account sends at most about one message every 3 seconds. No setting delivers 100 messages in 5 seconds.

## 2. UI cleanup

### Removed
- Forwarding (Mini App): six disabled formatting icons, "Refresh" (data refreshes itself), the duplicate select-all checkbox, the raw "Source Message IDs" box (replaced by the picker).
- Task history: icon-only actions, duplicate Cancel next to Stop, manual refresh icon.
- Profile: change-photo button, edit pencils, Quick Actions (four duplicate links), theme circles, disabled language and auto-delete switches, Two-Step, Login Sessions, Change Password, Privacy Settings, Logout, duplicate help link.
- Accounts: disabled "Import Session", "Parallel Sending", "Auto Rotate", "Account Health Check" toggles, disabled speed selector; "Bulk ▾" renamed "Refresh All".
- Settings: decorative tab strip, disabled Parallel Threads, Ultra Parallel, Smart Distribution, non-editable safety toggles, disabled Daily Limit, duplicate delay selector, Speed Test, Import List, duplicate Drafts tile.
- Tools: all information-only toggles, selectors and buttons; the page is now a list of working links.
- Support: six "coming soon" guide tiles, Support Group / Email / Live Chat cards with no real contact, duplicate "Contact Now".
- Plans: Promo Code tab ("not set up yet"). Wallet: "Contact Support" now opens Support. Referrals: notice-only milestone and "Use Earnings" buttons.
- Decorative bell/user icons in Wallet, Support, Analytics and the Owner header.
- Owner Accounts: "Sync Sessions", second "Refresh Status", "Bulk Verify" (all the same action), "Renew Sessions", duplicate Export/Import Metadata, disabled plan selector.
- Owner Groups: disabled auto-join checkbox (now text). Owner Integrations: disabled "Regenerate", duplicate "Validate Key", disabled API-key box. Owner Forwarding: duplicate Cancel; actions labelled; Delete and Stop ask for confirmation.

### Retained (reviewed, working)
Start Mass Forward, Pause/Resume/Stop/Retry/Delete, Scan All Accounts, Save Destinations, Select All/Deselect All, search and account filter, account checkboxes, Add Account / Add via QR / Refresh All, group add/import/export/edit/delete, schedule create/edit/pause/resume/run/cancel/duplicate/delete (now labelled), wallet deposit/withdraw, plan choose/renew/cancel/auto-renew, tickets, notifications, and all Owner panels (Users, Authorization, Plans, Wallet, Broadcasts, Content, App Settings, Appearance, Security, Logs, Database & Backup, Scheduler, Referrals, Notifications, Support).

### Not changed
Icon-only row actions in Owner tables for Broadcasts, Notifications, Content, Referrals, Plans, Scheduler and Database remain icons (each works and has a tooltip); only their handlers were reviewed in code, not clicked.

## 3. Verification

Automated (no live services): 649 app tests and 129 Worker tests pass; typecheck clean. New tests cover the limit rule, batch/interval/pause/FloodWait/uncertain behaviour, message previews, user isolation and channel rights.

Browser (phone size 485×1839, stand-in API responses): Select All stops at the Owner limit and names it; messages load, the protected one is disabled; Start sends one request with the picked message; history shows delivered/failed/pending and the per-destination error; Tools, Profile, Settings, Accounts, Support and Schedule render.

Not done: no live Telegram delivery, MongoDB Atlas or Koyeb test (no access from this environment); Owner pages were not clicked through in a browser; desktop layout was not screenshotted.

## 4. After deploying
1. Redeploy the Koyeb Web Service and the Worker.
2. Owner Panel → Forwarding → Settings: set Group Limit, batch size and parallel accounts, then Save.
3. Run "Scan All Accounts" once.
4. Test with 2–3 groups before a large run.

# UI button cleanup — report (27 Dec 2026)

Scope: every Mini App page and every Owner page. Design, colours and all backend actions are unchanged.

## Removed
- Header shortcut icons that duplicated the main menu: Profile icon on Notifications, Plans and Referrals; Notifications icon on Referrals and Profile.
- Decorative bell next to "Owner" in the Owner Panel header (it did nothing).
- (Earlier pass, still in place) formatting icons, duplicate Refresh/select-all, placeholder Profile/Accounts/Settings/Tools/Support/Plans/Referrals controls, duplicate Owner Accounts/Forwarding/Integrations controls — see FORWARDING-UPGRADE-REPORT.md.

## Icon-only buttons replaced with labelled buttons (same action)
- Mini App: Groups (Filters, Edit, More, Close), Accounts (More, Previous, Next, Close), Discovery list (Previous, Next), Profile (Copy, Dismiss), Referrals (Copy x2), Schedule history (Close), Support ticket (Close), Analytics (Download), menu and info panels (Close).
- Owner: Users (Edit, View, Ban/Unban), Accounts (Edit, Details, Delete, Close), Appearance themes (Edit, Duplicate, Delete), Broadcasts (Previous, Next, Refresh, View, Duplicate, Edit, Start, Pause, Resume, Retry, Cancel, Stop repeat, Delete, Remove, Close), Content (Edit, Duplicate, Unpublish, Delete, Remove, Close), Database backups (Download, Verify, Restore, Delete), Forwarding (Close), Groups (Edit, Delete), Integrations (Edit, Delete), Notifications (Search, Send, Edit, Pause, Resume, Cancel, Retry, Delete), Plans (Edit, Duplicate, Delete), Referrals (Report, Activate/Deactivate, Delete, Close), Scheduler (Pause, Resume, Run now, Cancel, Edit, Duplicate, Delete), Support (Send, Add note, Edit, Duplicate, Delete), Wallet (Approve, Reject, Edit, Delete).
- Action rows now wrap instead of overflowing on narrow screens.

## Kept as icons on purpose
- Menu (☰) button, on/off switches and checkboxes.

## Confirmation added before Delete
- Integrations (API and webhook), Content category, Support canned reply, Referral promo.

## Verification
- Automated: scan of all 457 buttons — none without a handler/submit, none permanently disabled, no icon-only action left besides the items above.
- Browser (stand-in sign-in, no real data): all 13 Mini App pages and 19 Owner pages opened at 485 px and 1280 px with no page errors, no sideways overflow and no unlabelled button.
- Not checked: Owner table rows with real data (only Integrations rows were seen), and no button was exercised against real MongoDB or Telegram.

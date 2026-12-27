# Telegram message picker upgrade — report (27 Dec 2026)

## What changed
- Source Chat list: groups, channels, bots and private chats from every connected, authorized account, grouped by kind and naming the account that can read each chat. Bots and private chats are scanned from now on (scan version 4 triggers one automatic rescan per account).
- Privacy rule: bots and private chats are offered only to the person who connected that Telegram account, never to an assigned user, never in the group managers or the Owner view, and never as destinations.
- Message picker: opens for any chosen source chat (also with the Text type). It loads the chat's real history through the account that can read it, 30 messages per page, with "Load Older Messages" back to the first message. Button labels and their kind (link / bot action) are listed per message.
- Sending: picked messages use Telegram's native forward (sender name, formatting, captions, media, polls). The app never strips an inline keyboard.
- Button report: after each delivery the Worker compares the original with the message Telegram returned and records "Inline buttons kept", "Telegram removed the inline buttons…" (with the copy reason when "Send as a copy" is on) or "Telegram did not report…". It is shown per group in the task history and in the forwarding log.
- Multi-account: each sending account forwards only messages it can read itself. An account that cannot see the source chat is refused with that reason; no other account is used in its place.
- Destinations are unchanged: only groups (and Owner-allowed channels) where the sending account has Telegram-verified send permission.

## Limits that Telegram sets
- Protected messages and protected chats can be neither forwarded nor copied; they are shown but cannot be picked.
- Whether a forwarded message keeps its inline buttons is decided by Telegram. A copy from a personal account cannot carry them. Bot action buttons answer only while the original bot still handles them.
- A private chat or bot conversation exists only in the account that has it, so only that account can forward from it.

## Verification
- Automated: Worker and app test suites pass (see the commit). New tests cover scanning bots/private chats, the privacy rule on list / preview / send, button labels and the button report.
- Browser at phone size with stand-in data: source list sections, loading a bot chat, button labels, protected message disabled, older page, Start (one native forward task; second account refused with the reason), history counts and button report.
- Not tested: real Telegram, MongoDB Atlas and Koyeb. Whether Telegram keeps buttons on a real forward has not been observed here.

## After deploy
Redeploy the Web Service and the Worker. Each account rescans once on its own; "Scan All Accounts" starts it immediately.

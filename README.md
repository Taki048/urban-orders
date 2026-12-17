# הזמנות אורבן

A mobile web app for the bar crew to order produce and handle shifts.

- **Crew**: log in with your 4–6 digit PIN, pick a vendor, tick what's needed (+/− for quantity, add items that aren't listed), and send. An unsent list stays as a draft on that phone until it is sent or reset with "איפוס" (press twice); nothing clears it by itself, and "הזמנה חוזרת" adds to it rather than replacing it. Send which days you can open or close, with notes, and see your shifts.
- **Everyone**: "משימות" is a shared to-do list. Anyone on the team sees what needs doing, ticks an item when it's done (with undo), and adds items of their own, once or repeating every day, week or month. Managers can delete any task and clear the done ones; others can delete only what they added.
- **Everyone**: "סטטיסטיקה", also under "משימות", shows how many tasks you did this week or month and per shift; managers see the whole team side by side (below).
- **Everyone**: "פתיחה" and "סגירה", next to the tasks under "משימות", are checklists for opening and closing. Whoever is on the shift ticks each item as they do it and sees how much is left; the ticks clear by themselves each day. Managers write and order the items.
- **Managers**: see every open list added up per vendor, send it on WhatsApp or SMS with one tap (each vendor has its own message), and the list moves into the order history. "הזמן" on a vendor's card moves its lists into your own draft on "הזמנה" instead, quantities added up, so you can change and add to them and send them as one list. Until you send, they wait under "בטיוטה אצל מנהל" so nobody orders them twice; "איפוס" on the draft gives them back. Build the weekly shift plan from everyone's availability and send it to the team. Manage vendors, products and the team.

The board ("לוח") has three parts. **בריף**: managers write what the team needs to know for the shift, and everyone sees the latest one on top. **הודעות**: anyone writes a short message the whole team sees. **חוסרים**: someone on the crew writes what they need for work that isn't a supplier order, like a new sink strainer or a knife; managers see all open ones in one list, tick each one when it's handled, and the person who asked sees that.

Static site on GitHub Pages; data lives in Firebase (Firestore + anonymous auth), project `urban-orders-e992`.

## Files

| File | What it is |
|---|---|
| `index.html` | Page and styles (Hebrew, RTL) |
| `app.js` | The app |
| `config.js` | Firebase settings, country code, default message opening, shift names |
| `firestore.rules` | Who can read and write what. Deploy after changing: `npx firebase-tools deploy --only firestore:rules` |
| `guide-crew.pdf`, `guide-admins.pdf` | One-page Hebrew guides with a QR code, for the crew and for managers |

## Access

Each user's document in `users` is keyed by their 4–6 digit PIN. Logging in links the device's anonymous Firebase session to that PIN; removing a user (or changing their PIN) cuts off their access at once. Managers have `role: "admin"`. Phone numbers are stored only for WhatsApp invites. Users can be read one PIN at a time but only listed by managers, and only those with `hidden: false`; a `hidden: true` user can only be created from the Firebase console and is invisible in the app.

Codes a manager sets are temporary: on first login the person must choose their own (weak ones like 1111 or 1234 are refused), and managers can't see personal codes in the app. A PIN is convenient, not strong: a 4-digit PIN can be guessed by anyone who tries enough. Use 6 digits for managers. First-admin setup is closed once `meta/setup` exists; open `?setup` on a fresh project to make the first manager.

Managers see a warning on a vendor's card, and must confirm before sending, if someone else already ordered from that vendor in the last 12 hours.

## Tasks

The to-do list lives in Firestore (`todos`). Deploy the rules once after merging, or the "משימות" page says the list isn't on yet: `npx firebase-tools deploy --only firestore:rules`. The page shows every open task and the latest 40 done ones.

A repeating task stays on the list: ticked, it counts as done for that day, week (from Sunday) or month, and comes back by itself when the next one starts. The day turns over at 5 AM, so a task ticked at closing still counts for that night; change `dayStartHour` in `config.js` to move it. "מחיקת מה שבוצע" never deletes repeating tasks; delete one with its ×.

## The board

Briefs, messages and shortages live in Firestore (`briefs`, `messages`, `requests`). Deploy the rules once after merging, or the "לוח" page says each part isn't on yet: `npx firebase-tools deploy --only firestore:rules`.

- **בריף**: only managers write it. The newest brief stands on top for everyone, with the previous ones under it (the latest 20 are kept on screen). Managers delete briefs.
- **הודעות**: anyone writes, everyone sees the latest 60. People delete their own messages; managers delete any.
- **חוסרים**: crew see only their own: open ones say they're waiting for a manager, handled ones say who handled them and when. They can delete one until it's handled. Managers see every open one (oldest first), tick it when it's handled (with undo), delete any, and clear the handled ones. A new one alerts managers the same way a new list does (below), and opens "חוסרים" when tapped.

The number on "לוח" counts briefs and messages from others that you haven't opened yet (from the last two days, remembered per phone), plus open shortages for managers. Someone who has the app open on another page gets a short message on screen when a new brief or message comes in.

## Opening and closing checklists

The "משימות" page has three tabs: the tasks, then one checklist per shift in `config.js` (`shifts`: פתיחה, סגירה). Items live in Firestore (`checks`). Deploy the rules once after merging, or the checklist tabs say they aren't on yet: `npx firebase-tools deploy --only firestore:rules`.

- Managers add items, move them up or down, and delete them (× twice). Crew can't change the items.
- Anyone on the team ticks an item, or unticks it, and the item shows who ticked it and when. A tick counts for that day only: the day turns over at `dayStartHour` (5 AM), so each opening starts with a clean list and nothing has to be reset. An item not ticked today shows who did it last.
- Each tab shows how much is done today (for example 3/8), and the list says when everything is done.

## Stats

The "משימות" page has a fourth tab, "סטטיסטיקה", for this week, this month or last month.

- **Crew** see their own numbers: how many tasks and checklist items they ticked, how many shifts they had, the average per shift, and the list of what they did.
- **Managers** see everyone, ranked by how much each person did per shift, with the team's totals on top. A person's card shows their shifts, how many of those shifts they ticked something in, their share of everything the team did, and what they did.

Every tick also writes an entry to Firestore (`done`) in the same write, and unticking removes it, so a repeating task counts once for each day it was done. A task or item counts at most once per work day (the day turns over at `dayStartHour`). Shifts come from the shift plan: who was put on which shift, counting days up to today. Someone who wasn't on the plan in that period shows at the end, by how much they did.

Entries are kept from when this was added. For earlier work, only the latest tick still on each task and checklist item counts. Deploy the rules once after merging, or the tab says it isn't on yet: `npx firebase-tools deploy --only firestore:rules`. Until then, ticking works as before and just isn't counted.

## Alerts for managers

When someone from the crew sends a list, managers hear about it while the app is open or still running in the background: a message on screen, a phone notification when the app isn't in view, and the number of open lists on the home-screen icon (where the phone supports it). Each manager turns notifications on once per phone, from the button on the "להזמנה" page. On iPhone this needs iOS 16.4 or later and the app added to the home screen. Reopening the app also says how many lists came in since the last visit. `sw.js` only shows notifications and caches nothing.

For phones where the app is fully closed, alerts go through [ntfy](https://ntfy.sh), a free notification app with no account:

1. Deploy the rules once after merging (they add `settings`): `npx firebase-tools deploy --only firestore:rules`
2. A manager opens "להזמנה" and taps "יצירת ערוץ התראות". This makes a long random channel name and saves it in Firestore (`settings/alerts`), where only signed-in team members can read it.
3. Each manager installs ntfy ([Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy), [iPhone](https://apps.apple.com/app/ntfy/id1625396347)), taps +, and pastes the channel name. "שליחת התראת בדיקה" checks it works.

From then on, the phone that sends a list also posts it to that channel (who sent it, the vendor and the items); tapping the alert opens "להזמנה". Anyone who knows the channel name can read these alerts, and ntfy.sh keeps them for about 12 hours, so keep the name among managers. "ערוץ חדש" replaces it, and everyone subscribes again. Once a channel exists, the app stops showing its own background notifications so phones don't get each alert twice. To use your own ntfy server, set `ntfyServer` in `config.js`.

| File | What it is |
|---|---|
| `sw.js` | Service worker that shows the notifications and opens the app when one is tapped |
| `manifest.webmanifest`, `icon-192.png`, `icon-512.png` | Lets the app be added to the home screen with an icon |

## Local testing

```sh
python3 -m http.server 5173
npx firebase-tools emulators:start --only firestore,auth
# open http://localhost:5173/?emu
```

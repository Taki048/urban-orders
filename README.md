# הזמנות אורבן

A mobile web app for the bar crew to order produce and handle shifts.

- **Crew**: log in with your 4–6 digit PIN, pick a vendor, tick what's needed (+/− for quantity, add items that aren't listed), and send. Send which days you can open or close, with notes, and see your shifts.
- **Managers**: see every open list added up per vendor, send it on WhatsApp or SMS with one tap (each vendor has its own message), and the list moves into the order history. Build the weekly shift plan from everyone's availability and send it to the team. Manage vendors, products and the team.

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

## Local testing

```sh
python3 -m http.server 5173
npx firebase-tools emulators:start --only firestore,auth
# open http://localhost:5173/?emu
```

# הזמנות אורבן

A mobile web app for the bar crew to order produce and handle shifts.

- **Crew**: log in with your phone number, pick a vendor, tick what's needed (+/− for quantity, add items that aren't listed), and send. Send which days you can open or close, with notes, and see your shifts.
- **Managers**: see every open list added up per vendor, send it on WhatsApp or SMS with one tap (each vendor has its own message), and the list moves into the order history. Build the weekly shift plan from everyone's availability and send it to the team. Manage vendors, products and the team.

Static site on GitHub Pages; data lives in Firebase (Firestore + anonymous auth), project `urban-orders-e992`.

## Files

| File | What it is |
|---|---|
| `index.html` | Page and styles (Hebrew, RTL) |
| `app.js` | The app |
| `config.js` | Firebase settings, country code, default message opening, shift names |
| `firestore.rules` | Who can read and write what. Deploy after changing: `npx firebase-tools deploy --only firestore:rules` |
| `quickstart.pdf` | One-page guide for the crew and managers |

## Access

Each user's document in `users` is keyed by their phone number (digits with country code, e.g. `972501234567`). Logging in links the device's anonymous Firebase session to that number; removing a user cuts off their access immediately. Managers have `role: "admin"`.

Phone-number login is convenient, not strong: anyone who knows a registered number can log in as that person.

## Local testing

```sh
python3 -m http.server 5173
npx firebase-tools emulators:start --only firestore,auth
# open http://localhost:5173/?emu
```

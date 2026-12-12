# Daily Kickoff

An online soccer management game set in one shared world that moves on a real clock. Every manager runs a
club. Lineups, tactics and pre-match orders lock at 5:30 PM Eastern; at 6:00 PM every match kicks off at once
and plays out live, minute by minute, with commentary, finishing around 7:50 PM. Between matches managers train
players, bring through youngsters, bid in 48-hour auctions, make offers and trades, and build their stadium.
Every club starts weak and equal. Screen-reader first (VoiceOver and JAWS), free, and nothing can be bought that
affects results.

* Design: [DESIGN.md](DESIGN.md) (with implementation notes at the end)
* Switching on the online world: [SETUP.md](SETUP.md)
* How to play: in the game, under More

## Status

All seven milestones are built except the App Store step (milestone 7's beta and store submission):

1. Accounts, choosing a club, the world (48 equal clubs: a Premier Division with two First Divisions below)
2. Scheduled server simulation and the live broadcast, with pre-match orders and no spoilers
3. Squad, tactics, training by position group, tactics familiarity, youth academy, staff
4. Transfer market with 48-hour auctions (each bid adds 10 minutes), offers, trades and free agents
5. Finances, ticket prices, stadium expansion and facilities rated out of 20
6. Computer managers, inactive-manager handling, the national cup with byes, promotion and relegation
7. Friendlies (instant or live), news, inbox, reminders, the Discord link

The online world needs the one-time setup in SETUP.md. Until then the app offers a **practice world**: the
whole game offline on one device, run by the same server code, with a clock you can move forward to play match
days whenever you like.

## How it runs, for free

* `index.html`, `css/`, `js/app/`: the app (GitHub Pages).
* `js/engine/`: the game itself, shared by the app and the server: players, tactics, the match engine (adapted
  from Ninety Minutes), the world, clubs, the market, and the server's daily and 15-minute work.
* `server/run.mjs`: run by GitHub Actions (`.github/workflows/`). The match day job waits for 5:30 PM Eastern,
  simulates every match, then releases the commentary on the real clock from 6:00 PM. The club business job
  runs every 15 minutes.
* `database.rules.json`: the Firebase Realtime Database rules, which enforce the 5:30 PM lock with Firebase's own
  clock, club ownership, and fair bidding.

## Tests

`node test/run-all.mjs` runs:

* `test/engine-stats.mjs`: hundreds of matches; checks goals, home advantage and how much commentary there is.
* `test/season-sim.mjs`: a whole season of the world with the real server logic.
* `test/integration.mjs`: a local stand-in for Firebase that enforces the real rules, the real GitHub jobs, and
  several managers (60 checks: the lock, ownership, auctions, offers, friendlies, a full match day).

The app itself was run through in headless Chrome, in the practice world and online against the stand-in.

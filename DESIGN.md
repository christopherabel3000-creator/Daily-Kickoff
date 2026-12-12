# Daily Kickoff — Design Document

## 1. Concept

Daily Kickoff is an online soccer management game set in one shared world that moves on a real clock. Every player manages a club. Between matches you pick your lineup, set tactics and pre-match orders, train players, buy and sell in a live market against other real managers, and grow your club and stadium. Every day at 6:00 PM Eastern, every match kicks off at once and plays out in real time with rich commentary. Every club starts weak and equal; the managers who build smartly over months rise through the divisions.

Core principle: **no manager is ever at a disadvantage for not being online at a particular moment.** Everything that affects a match is decided before kickoff.

## 2. Platforms and accessibility

- iPhone app (VoiceOver) and a web version (JAWS and other screen readers on computer), both connected to the same world.
- Every screen fully usable with a screen reader, without repetitive spoken instructions.
- Live matches are delivered as spoken commentary plus a readable log, with sound effects for key moments (goals, whistles, crowd).
- Optional commentary setting on iPhone: full commentary (default) or key moments only.

## 3. The world

- One shared world, starting with one fictional country and a small pyramid: a 16-club top division with two 16-club leagues below it (48 clubs). All leagues have 16 clubs.
- New leagues open at the bottom as more players join.
- Fictional club names; managers can rename their club and choose its colors when they take over.
- A new manager takes over a computer-run club in the lowest division.

## 4. Calendar

- **One match per day**, kicking off at **6:00 PM Eastern** (this may change in the future).
- **16-club leagues, 30 league match days per season** (each club plays every other club home and away).
- **Cup matches have their own days.** A match day is either a league day or a cup day for the whole world, never both, so no club ever has a league and a cup match on the same day and nothing ever needs postponing.
- Cup days are spread through the season. A season is the 30 league days plus the cup days (for example 6 rounds for a world of 33–64 clubs, growing by one round each time the number of clubs doubles), plus a short off-season (awards, contract renewals, promotion and relegation, youth intake): about five and a half to six weeks.
- Clubs knocked out of the cup simply have no match on later cup days.
- Kickoff stays at 6:00 PM Eastern all year, through daylight saving time changes.

## 5. Match day

### Before kickoff
- Managers set their lineup, tactics and **pre-match orders** at any time before the lock.
- **Lineups lock at 5:30 PM Eastern.** The database rejects any change after the lock, using the server's clock.
- A manager who sets nothing keeps their last lineup, with injured or suspended players swapped out automatically.
- The next day's lineup can be set as soon as the current match ends.

### Pre-match orders
Pre-match orders are the only way to influence a match once it starts. There is **no manager involvement during the match**, so the simulation never has to adjust for live input and no one is disadvantaged for missing kickoff.
- **Triggers:** score state (trailing, level, leading, by how many), match minute, a red card for either side, a player tiring or getting injured.
- **Actions:** a substitution, a formation change (for example pulling a centre-back for a forward to move from 5-3-2 to 4-3-3), a style change (push forward, hold the lead, slow the game down), or a combination.
- Example: "If trailing in the 60th minute, bring on Martinez for Robinson and switch to 4-3-3."
- Orders are checked in order from top to bottom; each fires at most once. A limit of around five orders per match.
- When an order fires, the commentary announces it ("Martinez comes on for Robinson as they switch to a 4-3-3").

### Simulation
- At the 5:30 PM lock, the server simulates every match in full, including all pre-match orders.
- Results are kept on the server and are never sent to phones before their real time arrives, so they cannot be found early.

### Live broadcast
- Matches play out in **real time: 90 minutes plus a 15-minute halftime break**, plus stoppage time, finishing around 7:45 PM Eastern.
- **As much commentary as possible**: nearly every match minute gets something, such as build-up play, chances, near misses, fouls, tackles, saves, tactical observations, crowd reactions, injury updates and orders firing. Big moments get extra detail.
- **Halftime show:** first-half stats, scores around the league, the live table, and pundit-style analysis of how each team is playing.
- Every match in the world is revealed live at the same pace, so scores around the league are always the real current scores.

### No spoilers
- **No skipping ahead.** No one can see the final score before the final whistle.
- During the live window the league table, news feed, other results and player ratings stay frozen at their pre-match state until the final whistle.
- Push notifications never contain a score (for example "Kickoff in 30 minutes" or "Your match is live").

### After the match
- No spoiler protection after the final whistle: results, the table and the news are shown normally to everyone.
- Full match replay from the start at any time, with all commentary, plus the readable log.
- Player ratings, stats (goals, assists, expected goals, expected assists) and a league roundup.

## 6. Players and squad

- Detailed player skills, in the style of Ninety Minutes, deciding how well each player plays each position.
- Players age once per season, with believable career lengths and hidden potential.
- Form, morale, fitness, injuries, and yellow and red card suspensions.
- Contracts and wages, with renewals at the end of the season.

## 7. Training and youth

- Weekly training focus by position group (centre-backs, goalkeepers, wingers and so on), plus team tactics familiarity that builds over time.
- Youth academy producing new young players each season; better academy facilities produce better prospects.
- Staff (coaches, physio, scouts) hired and paid from club finances.

## 8. Transfer market

- **Auctions** on the transfer list lasting **48 hours**, **extended by 10 minutes every time a new bid comes in**.
- Direct offers and trades between managers.
- Game-generated free agents so the market never dries up.
- Anti-collusion rules: no transfers far below a player's market value, a cooldown before a newly bought player can be sold again, and flags on trades between accounts that appear connected.

## 9. Finances

- Income: ticket sales, sponsors, prize money, transfer fees.
- Costs: wages, staff, stadium upkeep, construction projects.
- Going too far into debt brings restrictions (such as a transfer ban), not the end of your game.

## 10. Stadium and facilities

- Stadium expansions that take real days to build, raising capacity and ticket income.
- Facility upgrades (training ground, youth academy, medical centre), each rated out of 20.
- Long-term projects give managers a reason to check in every day.

## 11. Computer managers and inactive players

- Empty spots in leagues are filled by computer-run clubs.
- A manager inactive for a set number of days has their club run by the computer; after a longer absence the club is opened up for new players.
- Computer clubs behave fairly (no hoarding players or distorting the market).

## 12. Competitions

- League with promotion and relegation.
- National cup open to every club, single-match knockout rounds played only on dedicated cup days. When the number of clubs isn't a power of two, the highest-ranked clubs get byes in the first round.
- Later: a continental-style competition once the world has several countries.

## 13. Social

- Friendlies against friends (instant result or a scheduled live match).
- News feed and inbox: transfers, results, injuries, offers.
- Season awards and a Hall of Fame for title winners.
- Discord link in the game.
- Push notifications before lineup lock and at kickoff (never containing scores).

## 14. Fairness and money

- Free to play.
- Optional tips only, as in the other playbyear apps. Nothing that can be bought affects results.

## 15. Technical plan

Goal: run the game **without paying anything** to start.

- **Firebase on the free plan** for accounts and the database, in its own Firebase project.
- **Match simulation runs in a scheduled GitHub Actions job** in this repo (free for public repos), not in paid Firebase server functions.
  - The job starts well before 5:30 PM Eastern and waits, because GitHub's scheduled jobs can start several minutes late.
  - At 5:30 PM it reads the locked lineups and orders and simulates every match.
  - From 6:00 PM it releases the matches minute by minute, writing each new piece of commentary to a single shared live matchday record in Firebase. One job can run for up to six hours, so the roughly 2-hour broadcast fits.
  - It writes to Firebase with its own secret key (stored as a repo secret).
  - Schedules are in UTC, so the job checks Eastern time itself to keep 6:00 PM correct through daylight saving changes.
  - A backup scheduled run catches a missed start, and a manual "run now" button in GitHub is available.
- **Phones only send** lineups, tactics, orders, bids and other choices. The server decides every result.
- **Database rules** enforce the 5:30 PM lineup lock and keep results unreadable until they are released.
- The match engine is adapted from the Ninety Minutes engine.
- Firebase's free plan caps daily reads; one shared live matchday record should comfortably handle a few hundred listeners a night. If the game outgrows that, move to the paid plan.

## 16. Milestones

1. Accounts, joining a club, and world generation.
2. Scheduled server simulation and the live real-time broadcast (including pre-match orders and spoiler protection).
3. Squad, tactics, training and youth.
4. Transfer market with 48-hour auctions.
5. Finances, stadium and facilities.
6. Computer managers, inactive-player handling, and the national cup.
7. Friendlies, notifications, beta with Discord testers, then the App Store.

## 17. Open decisions

- None right now.

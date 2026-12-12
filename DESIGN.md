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

## 18. Implementation notes (December 12, 2026)

Details decided while building, all easy to change. The design above still stands.

### World and calendar
- The country is called **Arland** (a placeholder name). Money is in dollars.
- The pyramid branches: the Premier Division at the top, then two First Divisions (North and South). Every league can have up to two leagues below it. Two clubs go up from each league below; a league relegates two clubs into each league under it (so the Premier Division relegates four).
- New leagues open at the start of a season, at the bottom, when the lowest division has six or fewer clubs without a manager (or someone is on the waiting list). A new manager takes a computer-run club in the lowest division that has one free.
- Season 1 starts straight away with league match day 1. Later seasons start with 3 preseason days (friendlies only), then 30 league days and the cup days. Cup rounds are spread evenly, with the final shortly before the last league day.
- The cup draw for the next round is made after each round's final whistle. First-round byes go to the top-ranked clubs (by division, then last season's finishing place).

### Match day
- The match day job starts at 3:50 or 4:50 PM Eastern (depending on daylight saving) and waits for 5:30. Backups start an hour and an hour and a half later. A broadcast cut off by a failure resumes exactly where it left off, because a match day's simulation is fully determined by its locked lineups.
- If a match day is missed entirely, it moves to the next evening; nothing is lost.
- Pre-match commentary starts about three minutes before kickoff. Each match has its own stoppage time, so they finish a few minutes apart. Half-time has statistics, a pundit, the scores elsewhere at that moment, and the table as it stands. The live page also reads out goals elsewhere in the same competition.
- Five substitutes from a bench of seven, in up to three stoppages plus half-time (one more of each in extra time). If a player is injured and no order covers it, the assistant brings on the best substitute (managers can switch this off).
- A manager can let the assistant pick a rested eleven each day (keeping their formation, approach and orders). Otherwise the last lineup is used, with injured or suspended players swapped out.
- New clubs start with five standard orders (tired-player substitutions at 60, 70 and 80 minutes, push forward if losing from 75, hold the lead if winning from 80). Computer clubs use the same orders, so they never react live either.
- Cards: five yellows mean a one-match ban; a second yellow one match; a straight red three. Bans count down with each competitive match.

### Players, training and youth
- Attributes and position ratings work as in Ninety Minutes (1 to 100). Every club starts with an equal best eleven, rated about 45.
- One season counts as one year: players age at the end of each season. Growth toward hidden potential happens a little every day, faster for young players and with better coaches and a better training ground.
- Players lose about a third of their fitness in a full match and recover roughly 20 to 30 points a night, so rotation matters with a match every day.
- Potential is hidden. Your own players and prospects show a scout's estimate (a range that narrows with a better scout). For other players, ask your scout for a report (a few each day, more with a better scout).
- Each season the academy takes in 2 to 7 prospects aged 15 or 16. They can sign professional contracts from 16; anyone unsigned at 19 leaves.

### Market
- Bids must beat the last by 5 percent and at least $1,000. Each bid adds 10 minutes. The winner pays when the auction is settled (within 15 minutes of the end); if the winner can no longer pay, the player goes to the previous bidder.
- Anti-collusion: nothing changes hands for less than half the player's value (auction starting prices, offers and trades), players who joined in the last 7 days can't be sold, and deals between clubs whose managers have used the same device are blocked.
- Computer clubs bid only on players they need, only in the last day of an auction, never above 115 percent of value, and never hold more than 26 players. They sell surplus players near their value.
- Free agents: unattached players ask a weekly wage; if several clubs offer, the best wage wins. Unsigned free agents disappear after 12 days, and the pool is topped up daily.
- Squads must stay between 16 and 30 players. If a squad ever drops below 16, academy players and then trialists are signed automatically.

### Money and building
- Every club starts with $500,000, a 5,000-seat stadium and facilities at level 3 of 20. Income: ticket sales (crowds follow the division, form, reputation and ticket price), daily sponsor and TV money by division, prize money at the end of the season, cup prize money each round, and transfer fees.
- Stadium expansions: 500, 1,000, 2,000 or 5,000 seats, taking 3 to 14 days. Facility upgrades take a few days and cost more at each level.
- More than $250,000 in debt brings a transfer ban (selling is still allowed) until the balance is back above zero.

### Computer managers and inactivity
- 7 days without visiting: the computer picks the team and runs training. 28 days: the club is opened up for a new manager. Deleting an account hands the club back at once.

### Friendlies
- Only between clubs with managers. Instant friendlies are played within 15 minutes with full commentary to replay; live ones are played at 6:00 PM on the next day both clubs are free (preseason days, or cup days when neither is playing). Friendlies cause no injuries, suspensions or tiredness and don't count for anything.

### Technical
- Firebase Realtime Database on the free plan (100 simultaneous connections, 10 GB downloaded a month). The app reads with short requests and only keeps a connection open while someone listens to a live match, so 100 simultaneous listeners is the practical ceiling.
- The club business job (every 15 minutes) carries out requests that need money or checks: building, staff, contracts, releases, signings, scouting, settling auctions, accepted offers and instant friendlies. Managers write lineups, training, ticket prices, bids, listings, offers and friendly invitations directly, checked by the database rules.
- Reminders before the lock and at kickoff work in the browser while the game is open; when the iPhone app is built they become on-device notifications. They never include a score.
- Names are checked for rude words; the server resets a club name that slips through.

### Still to decide
- The country's name (Arland), and whether money should be dollars.
- Whether to keep the offline practice world in the released app (it is useful for trying the game and for App Store review).

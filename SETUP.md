# Daily Kickoff: switching on the online world

Everything in the game is built and tested. Until these steps are done, the app offers only the offline
practice world. All of it is free: GitHub Pages, GitHub Actions in a public repository, and Firebase's
free Spark plan.

## 1. Turn on GitHub Pages

1. Open the repository on GitHub, then Settings, then Pages.
2. Under "Build and deployment", set Source to "Deploy from a branch", Branch to `main` and the folder to `/ (root)`, then Save.
3. After a minute or two the game is at https://christopherabel3000-creator.github.io/Daily-Kickoff/

## 2. Create the Firebase project

1. Go to https://console.firebase.google.com and choose "Create a project". Name it Daily Kickoff. Google Analytics is not needed.
2. Realtime Database: in the left menu, Build, then Realtime Database, then "Create database". Pick a location (United States is fine), choose "Start in locked mode", then Enable.
3. Still in Realtime Database, open the Rules tab, replace everything with the contents of `database.rules.json` from this repository, and Publish.
4. Accounts: Build, then Authentication, then "Get started". Under Sign-in method choose Email/Password, switch on the first toggle (Email/Password, not the email link one), and Save.
5. The web app settings: open Project settings (the gear next to Project Overview), General tab, "Your apps", and choose the Web button (`</>`). Name it Daily Kickoff, leave Hosting unticked, and Register. Copy four values from the `firebaseConfig` it shows: `apiKey`, `authDomain`, `databaseURL` and `projectId`. Put them in `js/config.js` (or send them to Claude to do it). These values are not secret; the database rules protect the data.

## 3. Give the GitHub jobs their key

The match day and club business jobs write to the database with a service account key. This is the one secret.

1. In Firebase: Project settings, then the "Service accounts" tab, then "Generate new private key", then Generate key. A `.json` file downloads.
2. On GitHub: the repository's Settings, then "Secrets and variables", then Actions, then "New repository secret".
3. Name: `FIREBASE_SERVICE_ACCOUNT`. Secret: open the downloaded file in Notepad, select all, copy, and paste it in. Then "Add secret".
4. Delete the downloaded file from your computer afterwards.

## 4. Create the world

1. On GitHub: Actions, then "World admin" in the list on the left, then "Run workflow".
2. Leave job on `create` (change it from `status`), and run it. After about a minute the world exists: 48 clubs, and the first lineup lock at the next 5:30 PM Eastern.
3. Open the game, create an account and take a club.

## 5. That's it

* "Match day" runs by itself every evening: it starts before 5:30 PM Eastern (it waits for the exact time), plays every match live from 6:00 PM, and updates the world after the final whistle. Two backup runs cover a late or failed start.
* "Club business" runs every 15 minutes: building, staff, contracts, signings, scouting, auctions that have ended, accepted offers and instant friendlies.
* To try a match day straight away: Actions, then "Match day", then "Run workflow" with mode `fast` (the whole night in about two minutes) or `now` (real speed). This plays the world's real next match day early, so do it before you invite players, then start fresh with World admin, job `create`, confirm `RESET`.
* "World admin" with job `status` prints where the season is.

## Free plan limits

Firebase's free Realtime Database allows 100 people connected at the same moment, 1 GB stored and
10 GB downloaded a month. The app only holds a connection open while someone listens to a live match, so
100 simultaneous listeners is the practical ceiling. If the game outgrows that, switch the Firebase
project to the pay-as-you-go Blaze plan; nothing in the game needs to change.

## Not done yet (on purpose)

* The iPhone app and App Store submission (wrapper, tips, store listing), as asked. The web app is ready
  to be wrapped the same way as the other playbyear apps; reminders are written to use on-device
  notifications when the app is wrapped.

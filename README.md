# Team Commander Chess — Full-Stack Web & Android App

A real-time multiplayer **Team Commander Chess** project built with Node.js, Express, Socket.io, WebRTC Voice Chat, and Capacitor for Android.

## Features
- **Squad Gameplay:** Two teams (White vs. Black) with live team-only **WebRTC voice chat** and private squad text chat.
- **Ghost Move Suggestions & Captain Lock-In:** Teammates suggest moves with brass tactical arrows; only the **Team Captain** executes the official move.
- **Automatic Computer AI Opponent:** Built-in Minimax AI (Easy / Medium / Hard) plays whenever the opposite side has 0 human players.
- **Realistic Tabletop UI:** Rosewood, Boxwood & Walnut wood-grain board, lathe-turned 3D-shaded Staunton pieces, wood sound effects, and haptic feedback.
- **Dual ELO Ranking:** Tracks both Team ELO and individual player ELO (with a +25% Captain leadership bonus).
- **Ready for Mobile App:** Pre-configured Capacitor wrapper in `mobile-app/` to build an Android APK after web testing.

## Project Structure
```
team-commander-chess-fullstack/
├── .gitignore
├── README.md
├── ANTIGRAVITY_PROMPT.md
├── server/
│   ├── package.json
│   └── server.js
└── mobile-app/
    ├── package.json
    ├── capacitor.config.json
    ├── add-android-permissions.js
    ├── BUILD_ANDROID_APP.bat
    └── www/
        ├── index.html
        ├── style.css
        └── app.js
```

## Quick Start (Web Testing)
```bash
cd server
npm install
npm start
```
Open `http://localhost:3000` in your browser.

## Push to GitHub
```bash
git init
git add .
git commit -m "Initial commit: Team Commander Chess web + Capacitor app"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

## Build Android App (After Testing)
```bash
cd mobile-app
npm install
npm run setup:android
npm run open:android
```

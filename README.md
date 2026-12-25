# Team Commander Chess — Full-Stack Web & Android App

A real-time multiplayer **Team Commander Chess** game built with Node.js, Express, Socket.io, WebRTC Voice Chat, and Capacitor for Android.

## Download Android App (APK)

Install the latest Android debug build directly from GitHub Releases:

- **Latest Release:** [Download from Releases](https://github.com/krishnapalpatidar660/Team-Commander-Chess/releases/latest)
- **Direct APK (`v2.0.0`):** [app-debug.apk](https://github.com/krishnapalpatidar660/Team-Commander-Chess/releases/download/v2.0.0/app-debug.apk)

### Connecting the Android App to the Server
Tap **Server** on the lobby screen (auto-shown inside the Android app) and enter:
- **Android Emulator:** `http://10.0.2.2:3000` (default)
- **Physical phone on the same Wi-Fi:** `http://<your-PC-IPv4>:3000` (find via `ipconfig` on Windows; ensure `npm start` is running in `server/` and port `3000` is allowed through Firewall)
- **Internet / Live Team Voice:** Deploy `server/` to an HTTPS host (e.g., Render / Railway) and enter `https://<your-deployed-server-url>`

## Features
- **Two Clear Game Modes:**
  - **Play with Friends (Team Mode):** Supports **2v2**, **3v3**, or **Open Squad** with a live Waiting Lobby, copyable **6-Digit Table ID**, **Share Invite Link** (`?room=XXXXXX`), **Switch Side**, and a **Start vs AI Instead** button when no opponent is ready yet.
  - **Play vs Computer AI (Solo Mode):** Play immediately against the built-in Minimax chess engine with **Easy (~1050)**, **Moderate (~1350)**, and **Difficult (~1650)** levels.
- **Team-Only Live WebRTC Voice Chat:** Private squad audio with single-initiator Perfect Negotiation signaling, ICE candidate queuing, live peer connection status, **Join / Mute / Leave** controls, and real-time **speaking glow** indicators (`AnalyserNode`).
- **Move Suggestions, Voting & Captain Control:** Teammates suggest moves with glowing brass arrows and **`+1 Vote`** counts; only the **Team Captain** executes official moves. Includes mid-game **`👑 Pass Crown`** captaincy transfer.
- **Official Chess Rules (incl. En Passant):** Full legal chess validation on both server and client with **En Passant** auto-hint banners, `EP` target capture rings, fade-out capture animation, `e.p.` score tags, smooth sliding moves (including castling rooks), and an in-app **Rules** modal.
- **Persistent Dual ELO & Rank Tiers:** Team and individual Player ratings persist to `server/data/ratings.json` (gitignored) with Rank Tiers (**Bronze / Silver / Gold / Platinum / Diamond / Grandmaster**), a **+25% Captain leadership bonus**, and a **Leaderboard** modal (`Top Teams` & `Top Players`).
- **Ultra-Realistic Tabletop UI:** Handcrafted Boxwood & Rosewood wood-grain board, 3D-shaded Staunton pieces with green baize felt bases, wooden thud/capture sound effects, haptic feedback, parchment **PGN Move History** strip, and responsive portrait-phone layout.

## Project Structure
```text
team-commander-chess-fullstack/
├── .gitignore
├── README.md
├── ANTIGRAVITY_PROMPT.md
├── server/
│   ├── package.json
│   ├── package-lock.json
│   └── server.js
└── mobile-app/
    ├── package.json
    ├── package-lock.json
    ├── capacitor.config.json
    ├── add-android-permissions.js
    ├── BUILD_ANDROID_APP.bat
    ├── android/                   # Capacitor Android Studio / Gradle project
    └── www/
        ├── index.html
        ├── style.css
        └── app.js
```

## Quick Start (Web Testing)
```powershell
cd server
npm install
npm start
```
Open `http://localhost:3000` in your browser (or `http://<your-PC-IPv4>:3000` on the same Wi-Fi).

## Build Android APK from Source
Requires **Android SDK (`android-34`)** and **JDK 17** (Gradle 8.2.1 is incompatible with JDK 25).

```powershell
cd mobile-app
npm install
npx cap sync android
cd android
$env:JAVA_HOME = "C:\Users\<you>\.jdks\jbr-17.0.14"
.\gradlew.bat assembleDebug
```
The built APK is generated at:
`mobile-app/android/app/build/outputs/apk/debug/app-debug.apk`

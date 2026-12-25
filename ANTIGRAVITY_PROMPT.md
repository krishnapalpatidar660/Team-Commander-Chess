# Antigravity IDE Prompt — Team Commander Chess (Web + GitHub + Android App)

Copy and paste the prompt below into **Antigravity IDE** after opening the `team-commander-chess-fullstack` folder.

```text
I have opened the `team-commander-chess-fullstack` project, which contains:
1. `server/` — Node.js + Express + Socket.io backend (`server.js`) with 6-digit Table ID rooms, team-only WebRTC voice signaling, dual Team/Player ELO rankings, and an automatic Minimax Chess AI bot (Easy/Medium/Hard) when the opposite team has 0 human players.
2. `mobile-app/` — Capacitor wrapper (`capacitor.config.json`, `add-android-permissions.js`, `www/` with the realistic wooden Staunton chess UI).
3. `.gitignore` and `README.md` configured for clean GitHub commits.

Please complete these steps in order:

1. **Web Testing Setup:**
   - Install dependencies in `server/` (`npm install`) and verify `server.js` starts cleanly on port 3000 without errors.
   - Check `mobile-app/www/app.js` so that when opened in a desktop/mobile browser from the Node server, it connects to `window.location.origin` automatically, and when running inside Capacitor on Android, it defaults to `http://10.0.2.2:3000` (with an editable Server URL input for real Wi-Fi IPs or deployed HTTPS URLs).

2. **GitHub Readiness:**
   - Verify `.gitignore` excludes `node_modules/`, `dist/`, `build/`, `.gradle/`, and `local.properties`.
   - Organize changes into clean, logical Git commits so I can push directly to my GitHub repository.

3. **Capacitor Android App Polish (for post-testing build):**
   - Verify `mobile-app/capacitor.config.json` has no deprecated `bundledWebRuntime` key, with `androidScheme: "https"` and `cleartext: true`.
   - Ensure `mobile-app/add-android-permissions.js` adds `INTERNET`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, and `ACCESS_NETWORK_STATE` to `AndroidManifest.xml`.
   - When I confirm web testing is done, run `npm install`, `npx cap add android`, `node add-android-permissions.js`, and `npx cap sync` inside `mobile-app/`, set `networkTimeout=120000` in `android/gradle/wrapper/gradle-wrapper.properties`, and help me build `app-debug.apk`.

Summarize the status and give me the exact commands to test and push to GitHub.
```

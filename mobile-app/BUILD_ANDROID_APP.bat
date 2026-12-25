@echo off
echo ======================================================
echo   TEAM COMMANDER CHESS - ANDROID PROJECT SETUP
echo ======================================================
call npm install
call npx cap add android
node add-android-permissions.js
call npx cap sync
echo.
echo Opening Android Studio...
call npx cap open android
pause

@echo off
title SyncBoard Server

echo Starting SyncBoard...
echo.

:: Automatically open the web browser on the PC
start http://localhost:3111

:: Start the Node server
node index.js

pause
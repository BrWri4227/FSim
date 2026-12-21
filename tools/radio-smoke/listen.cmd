@echo off
rem Opens the packaged game with the radio listening panel. Works with the network off.
node "%~dp0run.cjs" --listen
if errorlevel 1 pause

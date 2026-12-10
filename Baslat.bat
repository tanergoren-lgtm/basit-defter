@echo off
chcp 65001 >nul
title Basit Defter
cd /d "%~dp0"
echo Basit Defter baslatiliyor...
echo Bu pencere acik kaldikca program calisir. Kapatinca program da kapanir.
echo.
py -3 server.py
if errorlevel 1 python server.py
pause

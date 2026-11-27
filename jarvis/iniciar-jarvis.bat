@echo off
chcp 65001 >nul
title JARVIS
cd /d "%~dp0"
where node >nul 2>nul || (echo Necesitas instalar Node.js: https://nodejs.org & pause & exit /b)
if not exist node_modules (echo Instalando Jarvis por primera vez... & call npm install)
if not exist .env (copy .env.example .env >nul & echo Se ha creado el archivo .env: abrelo para configurar correo, WhatsApp...)
node src/server.js
pause

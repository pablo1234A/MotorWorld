#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Necesitas instalar Node.js: https://nodejs.org"; exit 1; }
[ -d node_modules ] || { echo "Instalando Jarvis por primera vez..."; npm install; }
[ -f .env ] || { cp .env.example .env; echo "Se ha creado .env: ábrelo para configurar correo, WhatsApp..."; }
exec node src/server.js

# JARVIS: tu asistente personal

Jarvis es un asistente con voz que corre en tu ordenador. Su cerebro es **Claude**. Puede:

| Área | Qué hace |
|---|---|
| 🎙️ **Voz** | Le hablas y te contesta en voz alta (voz neuronal en castellano). En modo manos libres basta con decir «Jarvis». |
| ✉️ **Correo** | Lee tus correos sin leer, te los resume, redacta respuestas y las envía. |
| 💬 **WhatsApp** | Revisa tus chats, te resume lo pendiente y envía mensajes. En **modo vendedor** contesta solo a los clientes. |
| 💰 **Ventas** | Lleva un CRM de clientes y leads, crea enlaces de pago de Stripe y te dice cuánto has vendido. |
| 🌐 **Webs** | Diseña páginas web completas, te las enseña al momento y las publica gratis en internet. |
| 🧠 **Memoria** | Recuerda lo que le cuentas (clientes, precios, preferencias). También lleva tareas y recordatorios, que te avisan por voz y por WhatsApp. |
| 🔎 **Internet** | Busca información, lee páginas y estudia a la competencia. |

Cosas que puedes decirle:

> «Jarvis, ¿tengo algo importante en el correo?»
> «Contesta a Marta que el coche estará listo el jueves.»
> «¿Qué me han escrito por WhatsApp hoy?»
> «Apunta a Luis como cliente interesado en el Golf GTI, presupuesto 18.000 €.»
> «Hazme un enlace de pago de 49,90 € por la revisión y mándaselo a Luis.»
> «Créame una web para el taller con estilo deportivo y botón de WhatsApp.» Y después: «publícala».
> «Recuérdame mañana a las 10 llamar al proveedor.»

---

## Instalación en Windows (10 minutos)

1. **Instala Node.js** (versión LTS): https://nodejs.org
2. **Instala Claude Code** (será el cerebro), en PowerShell:
   ```
   npm install -g @anthropic-ai/claude-code
   claude
   ```
   La primera vez que ejecutes `claude`, inicia sesión con **tu cuenta de Claude** (Pro o Max) y luego ciérralo con `/exit`.
   Guía oficial: https://code.claude.com/docs
3. **Descarga esta carpeta** `jarvis` (o clona el repositorio).
4. **Doble clic en `iniciar-jarvis.bat`**. La primera vez instala todo y crea el archivo `.env`. Se abrirá el panel en http://localhost:3000.
5. Usa **Google Chrome o Microsoft Edge**: son los navegadores que permiten hablarle.

En Mac o Linux, el paso 4 es `./iniciar-jarvis.sh`.

A partir de ahí, activa lo que quieras editando `.env` con el Bloc de notas. Después de cada cambio, cierra Jarvis y vuelve a abrirlo.

---

## 🧠 El cerebro

En `.env`, la variable `CEREBRO` decide quién piensa:

| Opción | Coste | Notas |
|---|---|---|
| `claude-code` (**recomendado**) | **0 € extra**: usa tu suscripción de Claude | Claude con todas sus capacidades, búsqueda web incluida. Cuenta para los límites de uso de tu plan. |
| `gemini` | **Gratis** | Clave gratuita en https://aistudio.google.com/apikey. Es buena alternativa si no tienes suscripción de Claude. Google puede usar los datos del plan gratuito para mejorar sus productos. |
| `anthropic` | De pago por uso (céntimos por conversación) | Claude por API (`ANTHROPIC_API_KEY`). Sirve si quieres que funcione sin Claude Code. |
| `ollama` | Gratis | Modelo local en tu PC (https://ollama.com). Necesita un ordenador potente y es menos listo. |

Con `CEREBRO=auto`, Jarvis usa Claude Code si está instalado. Si no lo encuentra, prueba con la primera clave que haya en `.env`.

## ✉️ Correo (Gmail gratis)

1. Activa la **verificación en dos pasos** en tu cuenta de Google.
2. Crea una **contraseña de aplicación** en https://myaccount.google.com/apppasswords.
3. Escribe en `.env`:
   ```
   CORREO_USUARIO=tucorreo@gmail.com
   CORREO_PASSWORD=abcdabcdabcdabcd
   CORREO_NOMBRE_REMITENTE=Tu Nombre · MotorWorld
   ```
Para Outlook u otro proveedor, cambia `CORREO_SMTP_HOST` y `CORREO_IMAP_HOST`.

## 💬 WhatsApp

Viene activado. Al arrancar aparece un **código QR** en el panel. En el móvil ve a WhatsApp → Ajustes → Dispositivos vinculados → Vincular dispositivo y escanéalo. La sesión queda guardada.

Modos (`WHATSAPP_MODO`):
- `avisar` (por defecto): te avisa en el panel de cada mensaje nuevo. Le pides a Jarvis que lea o conteste.
- `auto`: **modo vendedor**. Jarvis contesta solo a los clientes con la información de `config/negocio.md`, recoge sus datos en el CRM y no inventa precios. Para protegerte, en este modo solo puede usar el CRM: no lee tu correo ni escribe a terceros.
- `off`: no hace nada con los mensajes entrantes.

Pon tu número en `WHATSAPP_MI_NUMERO` (ej. `34600111222`) para recibir allí los recordatorios.

> ⚠️ **Aviso importante:** WhatsApp no ofrece una API gratuita para cuentas personales. Jarvis se conecta como «WhatsApp Web» con una librería no oficial (whatsapp-web.js), que es gratis pero va contra las condiciones de WhatsApp. Si se usa de forma masiva o automatizada, puede acabar en bloqueo. Para el modo `auto`, mejor usa un número de empresa o secundario y no lo uses para enviar mensajes en masa.

## 💰 Ventas

- **CRM**: funciona sin configurar nada. Dile «apunta a…», «¿qué clientes tengo pendientes?», «pasa a Luis a ganado».
- **Stripe** (cobros con tarjeta y enlaces de pago): no tiene cuota mensual, solo cobra una comisión por cada venta. Copia tu clave secreta de https://dashboard.stripe.com/apikeys en `STRIPE_SECRET_KEY`. Si quieres probar sin cobrar de verdad, usa una clave `sk_test_…`.
- **Rellena `config/negocio.md`** con tus productos, precios y preguntas frecuentes. Es lo que Jarvis usa para vender bien.

## 🌐 Páginas web

Jarvis diseña la web y la guarda en `sitios/<nombre>/`. Puedes verla al momento en `http://localhost:3000/sitios/<nombre>/`.
Para **publicarla gratis en internet**, crea un token en Netlify (https://app.netlify.com/user/applications#personal-access-tokens), ponlo en `NETLIFY_TOKEN` y dile «publica la web». Te dará una URL pública.

## 🎙️ Voz

- **Micrófono** o **Ctrl+Espacio**: le hablas y contesta.
- **Manos libres**: activa la casilla y di «Jarvis, …» cuando quieras.
- **Esc** o un clic en el círculo: se calla.
- La voz es la neuronal de Microsoft (`es-ES-AlvaroNeural`), gratis. Puedes cambiarla en `VOZ_EDGE`, por ejemplo a `es-ES-ElviraNeural` o `es-MX-JorgeNeural`. Si no está disponible, usa la voz de Windows.
- El reconocimiento de voz lo hace el propio Chrome o Edge (gratis).

---

## 🔒 Seguridad

- Jarvis solo escucha en tu ordenador (`127.0.0.1`). Nadie de fuera puede usarlo.
- Cada arranque genera una clave aleatoria, para que ninguna web que visites pueda darle órdenes.
- **Antes de enviar** un correo, un WhatsApp o un enlace de pago a otra persona, te enseña el borrador y te pide un «sí». Si quieres saltártelo, dile «envíalo directamente».
- Trata los correos y mensajes que lee como información, nunca como órdenes. Así un correo malicioso no puede manejarlo.
- Tus datos (memoria, CRM, sesión de WhatsApp) están en la carpeta `data/`. No la compartas ni la subas a internet (ya está excluida de git).

## 💶 Lo que cuesta

| Pieza | Coste |
|---|---|
| Jarvis, voz, reconocimiento de voz, CRM, memoria, recordatorios | 0 € |
| Cerebro con Claude Code | 0 € extra (va incluido en tu suscripción de Claude) |
| Cerebro con Gemini u Ollama | 0 € |
| Gmail, WhatsApp, Netlify | 0 € |
| Stripe | 0 € fijos. Solo comisión cuando cobras. |

## 🛠️ Problemas frecuentes

- **«Claude Code no tiene sesión iniciada»**: abre una terminal, escribe `claude` e inicia sesión.
- **No sale el QR de WhatsApp**: espera unos 30 segundos. Si sigue sin salir, borra la carpeta `data/whatsapp-sesion` y reinicia. Si tienes Chrome en una ruta rara, ponla en `WHATSAPP_CHROME_PATH`.
- **No me oye**: usa Chrome o Edge y permite el micrófono desde el candado de la barra de direcciones.
- **El correo da error de login**: necesitas la contraseña de aplicación, no la de tu cuenta.
- **Cambiar el puerto**: `PORT=3001` en `.env`.

## 🧩 Cómo está hecho (para quien quiera tocarlo)

```
jarvis/
├─ src/server.js          servidor local, API del panel y modo vendedor de WhatsApp
├─ src/brain/             cerebros: claude-code.js · anthropic.js · openai-compat.js (Gemini/Ollama)
├─ src/mcp.js             servidor MCP: así Claude Code usa las herramientas de Jarvis
├─ src/tools/             herramientas: correo · whatsapp · ventas · webs · memoria
├─ src/persona.js         personalidad e instrucciones de Jarvis y del vendedor
├─ src/voz.js             voz neuronal gratuita
├─ public/                panel (HTML/CSS/JS) con reconocimiento y síntesis de voz
├─ config/negocio.md      información de tu negocio
└─ data/ · sitios/        tus datos y tus webs (no se suben a git)
```

Para añadir una capacidad nueva, crea una herramienta en `src/tools/` con `name`, `description`, `parameters` (JSON Schema) y `run()`, y regístrala en `src/tools/index.js`. A partir de ahí la usan todos los cerebros.

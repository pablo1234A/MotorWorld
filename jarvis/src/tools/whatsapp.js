// WhatsApp: se vincula como "WhatsApp Web" escaneando un QR desde el panel de Jarvis.
// Usa whatsapp-web.js (gratis, no oficial). Ver aviso en el README.
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { config, DATA_DIR } from '../config.js';
import { emit } from '../events.js';

const estado = { activo: config.whatsapp.activo, listo: false, qr: null, error: null, yo: null };
let client = null;
const recientes = []; // últimos mensajes entrantes (para avisos y resúmenes)
let onIncoming = null; // lo engancha el servidor para el modo vendedor automático

export const whatsappEstado = () => ({ ...estado, recientes: recientes.slice(-20) });
export const setWhatsappIncomingHandler = (fn) => { onIncoming = fn; };

function findChrome() {
  if (config.whatsapp.chromePath) return config.whatsapp.chromePath;
  const candidatos = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ];
  return candidatos.find((p) => fs.existsSync(p));
}

export async function iniciarWhatsapp() {
  if (!config.whatsapp.activo) return;
  let wweb;
  try {
    wweb = (await import('whatsapp-web.js')).default;
  } catch {
    estado.error = 'No está instalado whatsapp-web.js. Ejecuta "npm install" de nuevo.';
    return;
  }
  const { Client, LocalAuth } = wweb;
  const executablePath = findChrome();
  client = new Client({
    authStrategy: new LocalAuth({ dataPath: path.join(DATA_DIR, 'whatsapp-sesion') }),
    puppeteer: { headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'], ...(executablePath ? { executablePath } : {}) },
  });

  client.on('qr', async (qr) => {
    estado.qr = await QRCode.toDataURL(qr, { margin: 1, width: 280 });
    estado.listo = false;
    emit('whatsapp', { estado: 'qr' });
  });
  client.on('ready', () => {
    estado.listo = true; estado.qr = null; estado.error = null;
    estado.yo = client.info?.wid?.user || null;
    emit('whatsapp', { estado: 'listo' });
    emit('aviso', { texto: 'WhatsApp conectado.' });
  });
  client.on('auth_failure', (m) => { estado.error = `Fallo de autenticación: ${m}`; emit('whatsapp', { estado: 'error' }); });
  client.on('disconnected', (r) => {
    estado.listo = false; estado.error = `Desconectado: ${r}`;
    emit('whatsapp', { estado: 'desconectado' });
  });
  client.on('message', async (msg) => {
    try {
      if (msg.fromMe || msg.from === 'status@broadcast' || msg.isStatus) return;
      const chat = await msg.getChat();
      const contacto = await msg.getContact().catch(() => null);
      const nombre = chat.name || contacto?.pushname || msg.from.replace(/@.*/, '');
      const item = {
        chatId: chat.id._serialized, nombre, grupo: chat.isGroup,
        texto: msg.body || (msg.hasMedia ? '[archivo adjunto]' : ''),
        hora: new Date(msg.timestamp * 1000).toISOString(),
      };
      recientes.push(item);
      if (recientes.length > 100) recientes.shift();
      emit('whatsapp_mensaje', item);
      if (!chat.isGroup && onIncoming) onIncoming(item).catch((e) => console.error('[whatsapp] auto-respuesta:', e.message));
    } catch (e) {
      console.error('[whatsapp] error procesando mensaje:', e.message);
    }
  });

  client.initialize().catch((e) => {
    estado.error = `No se pudo arrancar WhatsApp: ${e.message}`;
    console.error('[whatsapp]', e.message);
  });
}

function requireReady() {
  if (!config.whatsapp.activo) throw new Error('WhatsApp está desactivado (WHATSAPP_ACTIVO=false).');
  if (!estado.listo) throw new Error('WhatsApp no está conectado todavía. Abre el panel de Jarvis y escanea el código QR con tu móvil (WhatsApp > Dispositivos vinculados).');
}

const norm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

async function resolverChat(destino) {
  const digits = destino.replace(/\D/g, '');
  if (digits.length >= 8 && digits.length === destino.replace(/[\s+()-]/g, '').length) {
    const id = await client.getNumberId(digits);
    if (!id) throw new Error(`El número ${destino} no tiene WhatsApp.`);
    return { id: id._serialized, nombre: destino };
  }
  const chats = await client.getChats();
  const q = norm(destino);
  const exacto = chats.find((ch) => norm(ch.name) === q);
  const parcial = chats.filter((ch) => norm(ch.name).includes(q));
  const elegido = exacto || (parcial.length === 1 ? parcial[0] : null);
  if (!elegido) {
    if (parcial.length > 1) {
      throw new Error(`Hay varios chats que coinciden con "${destino}": ${parcial.slice(0, 8).map((c) => c.name).join(', ')}. Pide al usuario que concrete.`);
    }
    throw new Error(`No encuentro ningún chat llamado "${destino}". Prueba con el número de teléfono con prefijo (ej. 34600111222).`);
  }
  return { id: elegido.id._serialized, nombre: elegido.name, chat: elegido };
}

export const whatsappTools = [
  {
    name: 'whatsapp_chats',
    description: 'Lista los chats de WhatsApp más recientes con su número de mensajes sin leer y el último mensaje. Úsala para "revisar el WhatsApp".',
    parameters: {
      type: 'object',
      properties: {
        solo_no_leidos: { type: 'boolean', description: 'true = solo chats con mensajes sin leer (por defecto true)' },
        max: { type: 'number', description: 'Máximo de chats (por defecto 15)' },
      },
    },
    async run({ solo_no_leidos = true, max = 15 }) {
      requireReady();
      let chats = await client.getChats();
      if (solo_no_leidos) chats = chats.filter((c) => c.unreadCount > 0);
      chats = chats.slice(0, Math.min(max, 40));
      if (!chats.length) return solo_no_leidos ? 'No hay mensajes sin leer en WhatsApp.' : 'No hay chats.';
      return chats.map((c) => ({
        nombre: c.name, grupo: c.isGroup, sin_leer: c.unreadCount,
        ultimo: c.lastMessage ? `${c.lastMessage.fromMe ? 'Tú: ' : ''}${(c.lastMessage.body || '[adjunto]').slice(0, 160)}` : '',
        hora: c.timestamp ? new Date(c.timestamp * 1000).toLocaleString('es-ES', { timeZone: config.zonaHoraria }) : '',
      }));
    },
  },
  {
    name: 'whatsapp_leer',
    description: 'Lee los últimos mensajes de un chat de WhatsApp (por nombre del contacto/grupo o número con prefijo).',
    parameters: {
      type: 'object',
      properties: {
        chat: { type: 'string', description: 'Nombre del contacto o grupo, o número (ej. 34600111222)' },
        cantidad: { type: 'number', description: 'Número de mensajes (por defecto 20)' },
        marcar_leido: { type: 'boolean', description: 'Marcar como leído (por defecto false)' },
      },
      required: ['chat'],
    },
    async run({ chat, cantidad = 20, marcar_leido = false }) {
      requireReady();
      const r = await resolverChat(chat);
      const ch = r.chat || (await client.getChatById(r.id));
      const msgs = await ch.fetchMessages({ limit: Math.min(cantidad, 60) });
      if (marcar_leido) await ch.sendSeen().catch(() => {});
      return {
        chat: ch.name || r.nombre,
        mensajes: msgs.map((m) => ({
          de: m.fromMe ? 'Yo' : (m.author || ch.name || 'Ellos').toString().replace(/@.*/, ''),
          texto: m.body || (m.hasMedia ? '[archivo adjunto]' : ''),
          hora: new Date(m.timestamp * 1000).toLocaleString('es-ES', { timeZone: config.zonaHoraria }),
        })),
      };
    },
  },
  {
    name: 'whatsapp_enviar',
    description: 'Envía un mensaje de WhatsApp a un contacto, grupo o número. IMPORTANTE: muestra el texto y pide confirmación antes de enviar a otra persona, salvo que el usuario te haya dado el texto exacto o diga que lo envíes directamente.',
    peligrosa: true,
    parameters: {
      type: 'object',
      properties: {
        destino: { type: 'string', description: 'Nombre del chat o número con prefijo de país (ej. 34600111222)' },
        mensaje: { type: 'string' },
      },
      required: ['destino', 'mensaje'],
    },
    async run({ destino, mensaje }) {
      requireReady();
      const r = await resolverChat(destino);
      await client.sendMessage(r.id, mensaje);
      return `Mensaje enviado a ${r.nombre}.`;
    },
  },
];

// Para el propio Jarvis: mensajes al usuario (recordatorios) y respuestas automáticas.
export async function enviarWhatsappA(chatId, texto) {
  if (!estado.listo) return false;
  await client.sendMessage(chatId, texto);
  return true;
}

export async function historialChat(chatId, n = 12) {
  if (!estado.listo) return [];
  const ch = await client.getChatById(chatId);
  const msgs = await ch.fetchMessages({ limit: n });
  return msgs.map((m) => ({ fromMe: m.fromMe, texto: m.body || '[adjunto]' }));
}

export async function avisarmePorWhatsapp(texto) {
  const n = config.whatsapp.miNumero || estado.yo;
  if (!n || !estado.listo) return false;
  return enviarWhatsappA(`${n}@c.us`, texto);
}

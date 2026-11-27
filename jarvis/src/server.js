// Jarvis: servidor local. Abre http://localhost:3000 en Chrome o Edge.
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import spawn from 'cross-spawn';
import { config, ROOT, SITES_DIR, SESSION_TOKEN } from './config.js';
import { bus, emit, avisosRecientes } from './events.js';
import { montarMcp } from './mcp.js';
import { crearConversacion, cerebroActivo, descripcionCerebro } from './brain/index.js';
import { personaPrincipal, personaVendedor } from './persona.js';
import { herramientasModoVendedor } from './tools/index.js';
import { correoConfigurado } from './tools/correo.js';
import { iniciarWhatsapp, whatsappEstado, setWhatsappIncomingHandler, enviarWhatsappA } from './tools/whatsapp.js';
import { iniciarRecordatorios } from './tools/memoria.js';
import { load } from './store.js';
import { sintetizar } from './voz.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

// ---------- Panel ----------
const PUBLIC = path.join(ROOT, 'public');
app.get('/', (_req, res) => {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
    .replaceAll('__TOKEN__', SESSION_TOKEN)
    .replaceAll('__ASISTENTE__', config.asistente);
  res.type('html').set('Cache-Control', 'no-store').send(html);
});
app.use('/static', express.static(PUBLIC, { index: false }));
app.use('/sitios', express.static(SITES_DIR));

// ---------- MCP para Claude Code ----------
montarMcp(app);

// ---------- API (protegida con el token de sesión) ----------
app.use('/api', (req, res, next) => {
  const t = req.get('x-jarvis-token') || req.query.t;
  if (t !== SESSION_TOKEN) return res.status(401).json({ error: 'Recarga la página de Jarvis.' });
  next();
});

let vozNeuronalOk = null; // se comprueba al arrancar
let principal = null;
const conversacion = () => (principal ??= crearConversacion({ id: 'principal', sistema: personaPrincipal(), perfil: 'principal' }));

app.get('/api/estado', (_req, res) => {
  const c = cerebroActivo();
  res.json({
    asistente: config.asistente,
    usuario: config.usuario,
    cerebro: { id: c, nombre: descripcionCerebro[c] || c },
    correo: correoConfigurado() ? config.correo.usuario : null,
    whatsapp: { ...whatsappEstado(), modo: config.whatsapp.modoRespuesta },
    stripe: Boolean(config.stripe.secretKey),
    netlify: Boolean(config.netlify.token),
    voz: config.voz.motor === 'edge' && vozNeuronalOk !== false ? 'edge' : 'navegador',
    avisos: avisosRecientes(),
    tareas: load('tareas', []).filter((t) => !t.hecha),
  });
});

app.post('/api/chat', async (req, res) => {
  const mensaje = (req.body?.mensaje || '').toString().trim();
  if (!mensaje) return res.status(400).json({ error: 'Mensaje vacío' });
  emit('pensando', { activo: true });
  try {
    const respuesta = await conversacion().enviar(mensaje);
    res.json({ respuesta });
  } catch (e) {
    console.error('[chat]', e);
    res.status(500).json({ error: e.message });
  } finally {
    emit('pensando', { activo: false });
  }
});

app.post('/api/reset', (_req, res) => {
  conversacion().reset();
  res.json({ ok: true });
});

app.get('/api/eventos', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  const enviar = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  bus.on('evento', enviar);
  req.on('close', () => { clearInterval(ping); bus.off('evento', enviar); });
});

app.get('/api/voz', async (req, res) => {
  const texto = (req.query.texto || '').toString();
  if (!texto) return res.status(400).end();
  try {
    const audio = await sintetizar(texto);
    res.type('audio/mpeg').set('Cache-Control', 'no-store').send(audio);
  } catch (e) {
    res.status(503).json({ error: `Voz neuronal no disponible: ${e.message}` });
  }
});

// ---------- WhatsApp: modo vendedor automático ----------
const conversacionesClientes = new Map();
const pendientes = new Map();

setWhatsappIncomingHandler(async (item) => {
  const modo = config.whatsapp.modoRespuesta;
  if (modo === 'off') return;
  if (modo !== 'auto') {
    emit('aviso', { texto: `WhatsApp de ${item.nombre}: ${item.texto.slice(0, 140)}` });
    return;
  }
  // Agrupa los mensajes que el cliente manda seguidos y responde una sola vez.
  const p = pendientes.get(item.chatId) || { textos: [] };
  p.textos.push(item.texto);
  clearTimeout(p.timer);
  p.timer = setTimeout(async () => {
    pendientes.delete(item.chatId);
    let conv = conversacionesClientes.get(item.chatId);
    if (!conv) {
      conv = crearConversacion({
        id: `wa-${item.chatId}`, perfil: 'vendedor', permitidas: herramientasModoVendedor,
        sistema: personaVendedor(),
      });
      conversacionesClientes.set(item.chatId, conv);
    }
    const telefono = item.chatId.replace(/@.*/, '');
    try {
      const respuesta = await conv.enviar(`Cliente: ${item.nombre} (tel. ${telefono})\nMensaje:\n${p.textos.join('\n')}`);
      if (respuesta) {
        await enviarWhatsappA(item.chatId, respuesta);
        emit('aviso', { texto: `Respondí a ${item.nombre} por WhatsApp: "${respuesta.slice(0, 120)}"` });
      }
    } catch (e) {
      emit('aviso', { texto: `No pude responder a ${item.nombre}: ${e.message}` });
    }
  }, 8000);
  pendientes.set(item.chatId, p);
});

// ---------- Arranque ----------
app.listen(config.port, config.host, () => {
  const url = `http://localhost:${config.port}`;
  console.log(`\n  ⚡ ${config.asistente} en línea → ${url}`);
  console.log(`  🧠 Cerebro: ${descripcionCerebro[cerebroActivo()] || cerebroActivo()}`);
  console.log(`  ✉️  Correo: ${correoConfigurado() ? config.correo.usuario : 'sin configurar'}`);
  console.log(`  💬 WhatsApp: ${config.whatsapp.activo ? `activo (modo ${config.whatsapp.modoRespuesta}) — escanea el QR en el panel` : 'desactivado'}\n`);
  iniciarWhatsapp();
  iniciarRecordatorios();
  if (config.voz.motor === 'edge') {
    sintetizar('Hola').then(() => { vozNeuronalOk = true; }).catch((e) => {
      vozNeuronalOk = false;
      console.log(`  🔈 Voz neuronal no disponible (${e.message}); uso la voz del navegador.`);
    });
  }
  if ((process.env.ABRIR_NAVEGADOR ?? 'true') !== 'false') {
    const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* sin navegador */ }
  }
});

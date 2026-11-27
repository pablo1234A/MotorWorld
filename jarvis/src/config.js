// Configuración central de Jarvis. Todo se lee del archivo .env (copia .env.example).
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');
export const DATA_DIR = process.env.JARVIS_DATA_DIR || path.join(ROOT, 'data');
export const SITES_DIR = process.env.JARVIS_SITIOS_DIR || path.join(ROOT, 'sitios');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SITES_DIR, { recursive: true });

const env = (k, def = '') => (process.env[k] ?? def).toString().trim();
const bool = (k, def = false) => {
  const v = env(k, def ? 'true' : 'false').toLowerCase();
  return ['1', 'true', 'si', 'sí', 'yes', 'on'].includes(v);
};

export const config = {
  port: Number(env('PORT', '3000')),
  host: env('HOST', '127.0.0.1'),

  asistente: env('ASISTENTE_NOMBRE', 'Jarvis'),
  usuario: env('USUARIO_NOMBRE', 'jefe'),
  zonaHoraria: env('ZONA_HORARIA', 'Europe/Madrid'),

  // Cerebro: auto | claude-code | anthropic | gemini | ollama | openai-compatible
  cerebro: env('CEREBRO', 'auto').toLowerCase(),
  claudeCode: {
    comando: env('CLAUDE_CODE_COMANDO', 'claude'),
    modelo: env('CLAUDE_CODE_MODELO', ''),
  },
  anthropic: {
    apiKey: env('ANTHROPIC_API_KEY'),
    modelo: env('ANTHROPIC_MODELO', 'claude-opus-5-5'),
    esfuerzo: env('ANTHROPIC_ESFUERZO', 'medium'),
    busquedaWeb: bool('ANTHROPIC_BUSQUEDA_WEB', true),
  },
  gemini: {
    apiKey: env('GEMINI_API_KEY'),
    modelo: env('GEMINI_MODELO', 'gemini-flash-latest'),
  },
  ollama: {
    url: env('OLLAMA_URL', 'http://localhost:11434/v1'),
    modelo: env('OLLAMA_MODELO', 'qwen3'),
  },
  openaiCompatible: {
    url: env('OPENAI_COMPATIBLE_URL'),
    apiKey: env('OPENAI_COMPATIBLE_API_KEY'),
    modelo: env('OPENAI_COMPATIBLE_MODELO'),
  },

  correo: {
    usuario: env('CORREO_USUARIO'),
    password: env('CORREO_PASSWORD'),
    nombre: env('CORREO_NOMBRE_REMITENTE'),
    smtpHost: env('CORREO_SMTP_HOST', 'smtp.gmail.com'),
    smtpPuerto: Number(env('CORREO_SMTP_PUERTO', '465')),
    imapHost: env('CORREO_IMAP_HOST', 'imap.gmail.com'),
    imapPuerto: Number(env('CORREO_IMAP_PUERTO', '993')),
  },

  whatsapp: {
    activo: bool('WHATSAPP_ACTIVO', true),
    miNumero: env('WHATSAPP_MI_NUMERO').replace(/\D/g, ''),
    // off: no responde | avisar: te avisa en el panel | auto: responde solo como vendedor
    modoRespuesta: env('WHATSAPP_MODO', 'avisar').toLowerCase(),
    chromePath: env('WHATSAPP_CHROME_PATH'),
  },

  stripe: { secretKey: env('STRIPE_SECRET_KEY'), moneda: env('STRIPE_MONEDA', 'eur').toLowerCase() },
  netlify: { token: env('NETLIFY_TOKEN') },

  voz: {
    motor: env('VOZ_MOTOR', 'edge'), // edge (voz neuronal gratis) | navegador
    nombreEdge: env('VOZ_EDGE', 'es-ES-AlvaroNeural'),
  },
};

// Token aleatorio por arranque: protege la API local frente a webs maliciosas
// (otra pestaña no puede leerlo) y protege el endpoint MCP.
export const SESSION_TOKEN = crypto.randomBytes(24).toString('hex');

export function negocioInfo() {
  const f = path.join(ROOT, 'config', 'negocio.md');
  try { return fs.readFileSync(f, 'utf8'); } catch { return ''; }
}

export function ahora() {
  return new Date().toLocaleString('es-ES', {
    timeZone: config.zonaHoraria, weekday: 'long', year: 'numeric', month: 'long',
    day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

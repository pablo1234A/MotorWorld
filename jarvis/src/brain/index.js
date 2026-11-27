// Elige el cerebro según CEREBRO en el .env (o automáticamente) y gestiona las conversaciones.
import { config, ahora } from '../config.js';
import { claudeCodeDisponible, conversacionClaudeCode } from './claude-code.js';
import { conversacionAnthropic } from './anthropic.js';
import { conversacionOpenAICompat } from './openai-compat.js';
import { memoriaComoTexto } from '../tools/memoria.js';

let elegido = null;

export function cerebroActivo() {
  if (elegido) return elegido;
  let c = config.cerebro;
  if (c === 'auto') {
    if (claudeCodeDisponible()) c = 'claude-code';
    else if (config.anthropic.apiKey) c = 'anthropic';
    else if (config.gemini.apiKey) c = 'gemini';
    else if (config.openaiCompatible.url) c = 'openai-compatible';
    else c = 'ollama';
  }
  elegido = c;
  return c;
}

export const descripcionCerebro = {
  'claude-code': 'Claude (vía Claude Code, con tu suscripción)',
  anthropic: `Claude por API (${config.anthropic.modelo})`,
  gemini: `Google Gemini gratis (${config.gemini.modelo})`,
  ollama: `Ollama local (${config.ollama.modelo})`,
  'openai-compatible': `Compatible OpenAI (${config.openaiCompatible.modelo})`,
};

function crearBase({ id, sistema, permitidas, perfil }) {
  const c = cerebroActivo();
  switch (c) {
    case 'claude-code': return conversacionClaudeCode({ id, sistema, perfil });
    case 'anthropic': return conversacionAnthropic({ sistema, permitidas, perfil });
    case 'gemini':
      if (!config.gemini.apiKey) throw new Error('Falta GEMINI_API_KEY en el .env.');
      return conversacionOpenAICompat({
        sistema, permitidas, nombre: 'Gemini', apiKey: config.gemini.apiKey, modelo: config.gemini.modelo,
        url: 'https://generativelanguage.googleapis.com/v1beta/openai',
      });
    case 'ollama':
      return conversacionOpenAICompat({ sistema, permitidas, nombre: 'Ollama', url: config.ollama.url, modelo: config.ollama.modelo });
    case 'openai-compatible':
      return conversacionOpenAICompat({
        sistema, permitidas, nombre: 'Proveedor', url: config.openaiCompatible.url,
        apiKey: config.openaiCompatible.apiKey, modelo: config.openaiCompatible.modelo,
      });
    default:
      throw new Error(`Cerebro desconocido: ${c}. Usa claude-code, anthropic, gemini, ollama u openai-compatible.`);
  }
}

// Conversación con cola (no se pisan dos peticiones) y contexto de fecha + memoria.
export function crearConversacion(opts) {
  const base = crearBase(opts);
  let cola = Promise.resolve();
  return {
    enviar(texto) {
      const tarea = cola.then(async () => {
        let contexto = `[Ahora: ${ahora()} (${config.zonaHoraria})]`;
        if (base.nueva && opts.perfil !== 'vendedor') {
          const mem = memoriaComoTexto();
          if (mem) contexto += `\n[Lo que recuerdas del usuario:\n${mem}]`;
        }
        return base.enviar(`${contexto}\n\n${texto}`);
      });
      cola = tarea.catch(() => {});
      return tarea;
    },
    reset: () => base.reset(),
  };
}

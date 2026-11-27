// Cerebro "anthropic": Claude por la API oficial (pago por uso, céntimos por conversación).
// Bucle de herramientas propio con streaming, búsqueda web del servidor y respaldo ante rechazos.
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';
import { definiciones, ejecutarHerramienta } from '../tools/index.js';

const MODELOS_CON_FALLBACK = ['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'];
let client;

// Validación mínima de la entrada de cada herramienta (con eager_input_streaming el servidor no la valida).
function entradaValida(schema, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  for (const k of schema.required || []) if (input[k] === undefined) return false;
  for (const [k, v] of Object.entries(input)) {
    const tipo = schema.properties?.[k]?.type;
    if (!tipo || v === null) continue;
    const real = Array.isArray(v) ? 'array' : typeof v;
    if (tipo === 'number' ? real !== 'number' : tipo !== real) return false;
  }
  return true;
}

function textoDe(content) {
  return content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

export function conversacionAnthropic({ sistema, permitidas, perfil = 'principal' }) {
  client ??= new Anthropic({ apiKey: config.anthropic.apiKey || undefined });
  const defs = definiciones(permitidas);
  const tools = defs.map((t) => ({
    name: t.name, description: t.description, input_schema: t.parameters, eager_input_streaming: true,
  }));
  if (perfil === 'principal' && config.anthropic.busquedaWeb) {
    tools.push({ type: 'web_search_20260209', name: 'web_search', max_uses: 5 });
  }
  const schemas = Object.fromEntries(defs.map((t) => [t.name, t.parameters]));
  const modelo = config.anthropic.modelo;
  let messages = [];

  async function llamar() {
    const params = {
      model: modelo,
      max_tokens: 64000,
      system: sistema,
      tools,
      messages,
      cache_control: { type: 'ephemeral' },
      output_config: { effort: config.anthropic.esfuerzo },
    };
    if (MODELOS_CON_FALLBACK.includes(modelo)) {
      params.betas = ['server-side-fallback-2026-07-01'];
      params.fallbacks = 'default';
    }
    return client.beta.messages.stream(params).finalMessage();
  }

  return {
    async enviar(texto) {
      // Compactación simple: si la conversación crece mucho, se sustituye entera por un resumen de texto.
      if (messages.length > 60) {
        const resumen = messages.slice(-10)
          .map((m) => `${m.role === 'user' ? 'Usuario' : 'Tú'}: ${typeof m.content === 'string' ? m.content : textoDe(m.content.filter((b) => b.type === 'text'))}`)
          .filter((l) => !l.endsWith(': ')).join('\n').slice(-6000);
        messages = [];
        texto = `(Contexto de la conversación anterior:\n${resumen})\n\n${texto}`;
      }
      messages.push({ role: 'user', content: texto });
      let reintentosJson = 0;

      for (let vuelta = 0; vuelta < 25; vuelta++) {
        let resp;
        try {
          resp = await llamar();
          reintentosJson = 0;
        } catch (e) {
          if (e instanceof Anthropic.AuthenticationError) throw new Error('La clave ANTHROPIC_API_KEY no es válida.');
          if (e instanceof Anthropic.RateLimitError) throw new Error('La API de Claude está limitando peticiones; prueba en un minuto.');
          if (e instanceof Anthropic.APIError || reintentosJson++ >= 2) throw e;
          continue; // entrada de herramienta ilegible o conexión cortada: repetimos el turno
        }

        if (resp.stop_reason === 'refusal') {
          messages.push({ role: 'assistant', content: resp.content });
          return textoDe(resp.content) || 'Lo siento, con eso no puedo ayudarte.';
        }
        messages.push({ role: 'assistant', content: resp.content });
        if (resp.stop_reason === 'pause_turn') continue;

        const usos = resp.content.filter((b) => b.type === 'tool_use');
        if (!usos.length) return textoDe(resp.content);
        if (resp.stop_reason === 'max_tokens') {
          messages.push({
            role: 'user',
            content: usos.map((u) => ({ type: 'tool_result', tool_use_id: u.id, is_error: true, content: 'La llamada se cortó por longitud. Hazla de nuevo más corta.' })),
          });
          continue;
        }

        const resultados = await Promise.all(usos.map(async (u) => {
          if (!schemas[u.name] || !entradaValida(schemas[u.name], u.input)) {
            return { type: 'tool_result', tool_use_id: u.id, is_error: true, content: JSON.stringify({ INVALID_JSON: JSON.stringify(u.input) }) };
          }
          const r = await ejecutarHerramienta(u.name, u.input, { permitidas });
          return { type: 'tool_result', tool_use_id: u.id, content: r.texto, ...(r.ok ? {} : { is_error: true }) };
        }));
        messages.push({ role: 'user', content: resultados });
      }
      return 'He hecho demasiados pasos seguidos; dime si continúo.';
    },
    reset() { messages = []; },
    get nueva() { return messages.length === 0; },
  };
}

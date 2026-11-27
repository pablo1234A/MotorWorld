// Cerebros gratuitos alternativos con API compatible "chat/completions":
// Google Gemini (clave gratis en aistudio.google.com), Ollama (local, en tu PC) o cualquier otro compatible.
import { definiciones, ejecutarHerramienta } from '../tools/index.js';

export function conversacionOpenAICompat({ sistema, permitidas, url, apiKey, modelo, nombre }) {
  const tools = definiciones(permitidas).map((t) => ({
    type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
  let historial = [];

  async function llamar() {
    const res = await fetch(`${url.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ model: modelo, messages: [{ role: 'system', content: sistema }, ...historial], tools }),
      signal: AbortSignal.timeout(5 * 60 * 1000),
    });
    const txt = await res.text();
    if (!res.ok) throw new Error(`${nombre} respondió ${res.status}: ${txt.slice(0, 300)}`);
    return JSON.parse(txt);
  }

  return {
    async enviar(texto) {
      if (historial.length > 50) {
        // recorta por el principio en un mensaje de usuario para no dejar respuestas de herramientas huérfanas
        const corte = historial.findIndex((m, i) => i >= historial.length - 30 && m.role === 'user');
        historial = corte > 0 ? historial.slice(corte) : [];
      }
      historial.push({ role: 'user', content: texto });
      for (let vuelta = 0; vuelta < 15; vuelta++) {
        const data = await llamar();
        const msg = data.choices?.[0]?.message;
        if (!msg) throw new Error(`${nombre} devolvió una respuesta vacía.`);
        historial.push({ role: 'assistant', content: msg.content ?? '', ...(msg.tool_calls?.length ? { tool_calls: msg.tool_calls } : {}) });
        if (!msg.tool_calls?.length) return (msg.content || '').trim();
        for (const call of msg.tool_calls) {
          let args = {};
          try { args = JSON.parse(call.function.arguments || '{}'); } catch { /* argumentos ilegibles */ }
          const r = await ejecutarHerramienta(call.function.name, args, { permitidas });
          historial.push({ role: 'tool', tool_call_id: call.id, content: r.texto });
        }
      }
      return 'He hecho demasiados pasos seguidos; dime si continúo.';
    },
    reset() { historial = []; },
    get nueva() { return historial.length === 0; },
  };
}

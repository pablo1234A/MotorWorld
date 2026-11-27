// Memoria a largo plazo, tareas, recordatorios y búsqueda web gratuita.
import { config } from '../config.js';
import { load, save, update, newId } from '../store.js';
import { emit } from '../events.js';
import { avisarmePorWhatsapp } from './whatsapp.js';

export function memoriaComoTexto() {
  const m = load('memoria', []);
  return m.length ? m.map((x) => `- ${x.texto}`).join('\n') : '';
}

// ---- Recordatorios: el servidor revisa cada 20 s y avisa por voz en el panel (y por WhatsApp si está conectado).
export function iniciarRecordatorios() {
  setInterval(async () => {
    const lista = load('recordatorios', []);
    const ahora = Date.now();
    const vencidos = lista.filter((r) => !r.hecho && new Date(r.cuando).getTime() <= ahora);
    if (!vencidos.length) return;
    for (const r of vencidos) {
      r.hecho = true;
      emit('aviso', { texto: `Recordatorio: ${r.texto}`, hablar: true });
      await avisarmePorWhatsapp(`⏰ Recordatorio de ${config.asistente}: ${r.texto}`).catch(() => {});
    }
    save('recordatorios', lista);
  }, 20000).unref();
}

const sinHtml = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

export const memoriaTools = [
  {
    name: 'memoria_guardar',
    description: 'Guarda un dato importante sobre el usuario o su negocio para recordarlo siempre (gustos, personas, precios, datos de clientes, preferencias). Úsala sin preguntar cuando el usuario te cuente algo que convenga recordar.',
    parameters: {
      type: 'object',
      properties: { dato: { type: 'string', description: 'El dato, en una frase clara' } },
      required: ['dato'],
    },
    async run({ dato }) {
      update('memoria', [], (m) => { m.push({ id: newId(), texto: dato, fecha: new Date().toISOString() }); });
      return 'Guardado en memoria.';
    },
  },
  {
    name: 'memoria_consultar',
    description: 'Devuelve todo lo que Jarvis recuerda del usuario (o lo que coincida con un texto).',
    parameters: { type: 'object', properties: { buscar: { type: 'string' } } },
    async run({ buscar }) {
      let m = load('memoria', []);
      if (buscar) m = m.filter((x) => x.texto.toLowerCase().includes(buscar.toLowerCase()));
      return m.length ? m.map((x) => ({ id: x.id, dato: x.texto })) : 'No tengo nada guardado sobre eso.';
    },
  },
  {
    name: 'memoria_olvidar',
    description: 'Borra un dato de la memoria por su id (obtenido con memoria_consultar).',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    async run({ id }) {
      update('memoria', [], (m) => m.filter((x) => x.id !== id));
      return 'Olvidado.';
    },
  },
  {
    name: 'tareas',
    description: 'Gestiona la lista de tareas del usuario: añadir, listar o completar.',
    parameters: {
      type: 'object',
      properties: {
        accion: { type: 'string', enum: ['añadir', 'listar', 'completar', 'borrar'] },
        texto: { type: 'string', description: 'Texto de la tarea (para añadir)' },
        id: { type: 'string', description: 'id de la tarea (para completar/borrar)' },
        prioridad: { type: 'string', enum: ['alta', 'media', 'baja'] },
        fecha_limite: { type: 'string', description: 'Fecha límite ISO (opcional)' },
      },
      required: ['accion'],
    },
    async run({ accion, texto, id, prioridad = 'media', fecha_limite }) {
      if (accion === 'añadir') {
        if (!texto) throw new Error('Falta el texto de la tarea.');
        const t = { id: newId(), texto, prioridad, fecha_limite, hecha: false, creada: new Date().toISOString() };
        update('tareas', [], (l) => { l.push(t); });
        emit('tareas');
        return { añadida: t };
      }
      if (accion === 'completar' || accion === 'borrar') {
        update('tareas', [], (l) => (accion === 'borrar' ? l.filter((t) => t.id !== id) : l.map((t) => (t.id === id ? { ...t, hecha: true } : t))));
        emit('tareas');
        return accion === 'borrar' ? 'Tarea borrada.' : 'Tarea completada.';
      }
      const pend = load('tareas', []).filter((t) => !t.hecha);
      return pend.length ? pend : 'No hay tareas pendientes.';
    },
  },
  {
    name: 'recordatorio_crear',
    description: 'Programa un recordatorio. A la hora indicada Jarvis lo dirá en voz alta en el panel y lo enviará por WhatsApp al usuario. Calcula la fecha y hora exactas a partir de la fecha actual que aparece en el mensaje.',
    parameters: {
      type: 'object',
      properties: {
        texto: { type: 'string' },
        cuando: { type: 'string', description: `Fecha y hora ISO 8601 con zona horaria, ej. 2026-05-04T17:30:00+02:00 (zona del usuario: ${config.zonaHoraria})` },
      },
      required: ['texto', 'cuando'],
    },
    async run({ texto, cuando }) {
      const d = new Date(cuando);
      if (Number.isNaN(d.getTime())) throw new Error('Fecha no válida. Usa formato ISO, ej. 2026-05-04T17:30:00+02:00');
      update('recordatorios', [], (l) => { l.push({ id: newId(), texto, cuando: d.toISOString(), hecho: false }); });
      return `Recordatorio programado para ${d.toLocaleString('es-ES', { timeZone: config.zonaHoraria })}.`;
    },
  },
  {
    name: 'recordatorio_listar',
    description: 'Lista los recordatorios pendientes.',
    parameters: { type: 'object', properties: {} },
    async run() {
      const l = load('recordatorios', []).filter((r) => !r.hecho);
      return l.length ? l.map((r) => ({ ...r, cuando: new Date(r.cuando).toLocaleString('es-ES', { timeZone: config.zonaHoraria }) })) : 'No hay recordatorios pendientes.';
    },
  },
  {
    name: 'buscar_web',
    description: 'Busca en internet (DuckDuckGo, gratis) y devuelve títulos, enlaces y extractos.',
    parameters: { type: 'object', properties: { consulta: { type: 'string' } }, required: ['consulta'] },
    async run({ consulta }) {
      const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(consulta)}&kl=es-es`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' },
      });
      const html = await res.text();
      const out = [];
      const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
      let m;
      while ((m = re.exec(html)) && out.length < 8) {
        let url = m[1];
        const uddg = url.match(/uddg=([^&]+)/);
        if (uddg) url = decodeURIComponent(uddg[1]);
        out.push({ titulo: sinHtml(m[2]), url, extracto: sinHtml(m[3]) });
      }
      return out.length ? out : 'Sin resultados (o el buscador bloqueó la petición). Prueba otra consulta.';
    },
  },
  {
    name: 'leer_pagina',
    description: 'Descarga una página web y devuelve su texto (para investigar, leer noticias, precios, la competencia…).',
    parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
    async run({ url }) {
      if (!/^https?:\/\//i.test(url)) throw new Error('La URL debe empezar por http:// o https://');
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 Jarvis' }, signal: AbortSignal.timeout(20000) });
      const texto = sinHtml(await res.text());
      return texto.slice(0, 12000) || 'La página no tiene texto legible.';
    },
  },
];

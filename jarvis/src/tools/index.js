// Registro único de herramientas. Lo usan todos los cerebros (Claude Code vía MCP, API de Claude, Gemini, Ollama).
import { correoTools } from './correo.js';
import { whatsappTools } from './whatsapp.js';
import { websTools } from './webs.js';
import { ventasTools } from './ventas.js';
import { memoriaTools } from './memoria.js';
import { emit } from '../events.js';

export const tools = [...memoriaTools, ...correoTools, ...whatsappTools, ...ventasTools, ...websTools];
const porNombre = new Map(tools.map((t) => [t.name, t]));

// Herramientas permitidas cuando Jarvis atiende solo a un cliente desconocido por WhatsApp
// (entrada no fiable: nada de leer tu correo, enviar mensajes a terceros ni ver tu CRM).
export const herramientasModoVendedor = ['crm_guardar_cliente'];

const ETIQUETAS = {
  correo_listar: 'Revisando el correo', correo_leer: 'Leyendo un correo', correo_enviar: 'Enviando correo',
  whatsapp_chats: 'Revisando WhatsApp', whatsapp_leer: 'Leyendo WhatsApp', whatsapp_enviar: 'Enviando WhatsApp',
  web_crear: 'Diseñando la web', web_publicar: 'Publicando la web', web_leer: 'Leyendo la web', web_listar: 'Mirando tus webs',
  crm_guardar_cliente: 'Actualizando el CRM', crm_listar: 'Consultando clientes',
  stripe_crear_link_pago: 'Creando enlace de pago', stripe_ventas: 'Consultando ventas',
  memoria_guardar: 'Memorizando', memoria_consultar: 'Recordando', memoria_olvidar: 'Olvidando',
  tareas: 'Gestionando tareas', recordatorio_crear: 'Programando recordatorio', recordatorio_listar: 'Mirando recordatorios',
  buscar_web: 'Buscando en internet', leer_pagina: 'Leyendo una página',
};

export async function ejecutarHerramienta(nombre, args = {}, { permitidas } = {}) {
  const t = porNombre.get(nombre);
  if (!t || (permitidas && !permitidas.includes(nombre))) {
    return { ok: false, texto: `Herramienta no disponible: ${nombre}` };
  }
  emit('herramienta', { nombre, etiqueta: ETIQUETAS[nombre] || nombre });
  try {
    const r = await t.run(args || {});
    const texto = typeof r === 'string' ? r : JSON.stringify(r, null, 1);
    return { ok: true, texto: texto.length > 30000 ? `${texto.slice(0, 30000)}\n…(recortado)` : texto };
  } catch (e) {
    console.error(`[herramienta ${nombre}]`, e.message);
    return { ok: false, texto: `Error: ${e.message}` };
  }
}

export function definiciones(permitidas) {
  return tools
    .filter((t) => !permitidas || permitidas.includes(t.name))
    .map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
}

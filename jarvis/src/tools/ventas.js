// Ventas: mini-CRM local de clientes/leads + cobros con Stripe (sin cuota mensual; Stripe cobra solo comisión por venta).
import { config } from '../config.js';
import { load, update, newId } from '../store.js';

const ESTADOS = ['nuevo', 'contactado', 'interesado', 'presupuesto', 'ganado', 'perdido'];

async function stripe(method, ruta, params) {
  if (!config.stripe.secretKey) {
    throw new Error('Stripe no está configurado. Pon tu clave secreta en STRIPE_SECRET_KEY del .env (dashboard.stripe.com > Desarrolladores > Claves API).');
  }
  const body = params ? new URLSearchParams(params).toString() : undefined;
  const url = `https://api.stripe.com/v1${ruta}${method === 'GET' && body ? `?${body}` : ''}`;
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${config.stripe.secretKey}`, ...(method !== 'GET' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: method !== 'GET' ? body : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Stripe: ${json.error?.message || res.status}`);
  return json;
}

const dinero = (cent, moneda) => `${(cent / 100).toFixed(2)} ${moneda.toUpperCase()}`;

export const ventasTools = [
  {
    name: 'crm_guardar_cliente',
    description: 'Añade un cliente o lead al CRM, o actualiza uno existente si pasas su id. Guarda nombre, contacto, interés, estado del embudo y notas.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Solo para actualizar un cliente existente' },
        nombre: { type: 'string' },
        telefono: { type: 'string' },
        email: { type: 'string' },
        interes: { type: 'string', description: 'Qué quiere comprar / servicio' },
        valor: { type: 'number', description: 'Valor estimado de la venta' },
        estado: { type: 'string', enum: ESTADOS },
        nota: { type: 'string', description: 'Nota a añadir al historial' },
        proximo_paso: { type: 'string', description: 'Siguiente acción (ej. "llamar el lunes")' },
      },
    },
    async run(a) {
      let resultado;
      update('crm', [], (lista) => {
        let c = a.id ? lista.find((x) => x.id === a.id) : null;
        if (!c && a.nombre) c = lista.find((x) => x.nombre.toLowerCase() === a.nombre.toLowerCase());
        if (!c) {
          if (!a.nombre) throw new Error('Para crear un cliente necesito al menos el nombre.');
          c = { id: newId(), nombre: a.nombre, estado: 'nuevo', notas: [], creado: new Date().toISOString() };
          lista.push(c);
        }
        for (const k of ['nombre', 'telefono', 'email', 'interes', 'valor', 'estado', 'proximo_paso']) if (a[k] !== undefined) c[k] = a[k];
        if (a.nota) c.notas.push({ fecha: new Date().toISOString(), texto: a.nota });
        c.actualizado = new Date().toISOString();
        resultado = c;
        return lista;
      });
      return { guardado: true, cliente: resultado };
    },
  },
  {
    name: 'crm_listar',
    description: 'Lista clientes/leads del CRM. Puedes filtrar por estado o buscar por texto. Incluye un resumen del embudo de ventas.',
    parameters: {
      type: 'object',
      properties: {
        estado: { type: 'string', enum: ESTADOS },
        buscar: { type: 'string', description: 'Texto a buscar en nombre, email, teléfono, interés o notas' },
      },
    },
    async run({ estado, buscar }) {
      const lista = load('crm', []);
      const embudo = Object.fromEntries(ESTADOS.map((e) => [e, lista.filter((c) => c.estado === e).length]));
      let r = lista;
      if (estado) r = r.filter((c) => c.estado === estado);
      if (buscar) {
        const q = buscar.toLowerCase();
        r = r.filter((c) => JSON.stringify(c).toLowerCase().includes(q));
      }
      return { embudo, total: lista.length, clientes: r.slice(-50) };
    },
  },
  {
    name: 'stripe_crear_link_pago',
    description: 'Crea un enlace de pago de Stripe para cobrar a un cliente (tarjeta, Bizum/Apple Pay/Google Pay según tu cuenta). Devuelve la URL para enviársela.',
    peligrosa: true,
    parameters: {
      type: 'object',
      properties: {
        concepto: { type: 'string', description: 'Nombre del producto o servicio' },
        importe: { type: 'number', description: 'Precio por unidad en la moneda (ej. 49.90)' },
        cantidad: { type: 'number', description: 'Unidades (por defecto 1)' },
        moneda: { type: 'string', description: 'Código de moneda (por defecto la del .env, eur)' },
      },
      required: ['concepto', 'importe'],
    },
    async run({ concepto, importe, cantidad = 1, moneda }) {
      const cur = (moneda || config.stripe.moneda).toLowerCase();
      const price = await stripe('POST', '/prices', {
        unit_amount: String(Math.round(importe * 100)), currency: cur, 'product_data[name]': concepto,
      });
      const link = await stripe('POST', '/payment_links', {
        'line_items[0][price]': price.id, 'line_items[0][quantity]': String(cantidad),
      });
      return `Enlace de pago (${concepto}, ${dinero(Math.round(importe * 100) * cantidad, cur)}): ${link.url}`;
    },
  },
  {
    name: 'stripe_ventas',
    description: 'Muestra los últimos cobros de Stripe y el saldo disponible. Úsala para "¿cuánto he vendido?".',
    parameters: {
      type: 'object',
      properties: { dias: { type: 'number', description: 'Días hacia atrás (por defecto 7)' } },
    },
    async run({ dias = 7 }) {
      const desde = Math.floor(Date.now() / 1000) - dias * 86400;
      const [cargos, saldo] = await Promise.all([
        stripe('GET', '/charges', { limit: '50', 'created[gte]': String(desde) }),
        stripe('GET', '/balance'),
      ]);
      const ok = cargos.data.filter((c) => c.paid && c.status === 'succeeded' && !c.refunded);
      const total = {};
      for (const c of ok) total[c.currency] = (total[c.currency] || 0) + c.amount;
      return {
        periodo_dias: dias,
        numero_ventas: ok.length,
        total: Object.entries(total).map(([m, v]) => dinero(v, m)),
        saldo_disponible: saldo.available.map((b) => dinero(b.amount, b.currency)),
        saldo_pendiente: saldo.pending.map((b) => dinero(b.amount, b.currency)),
        ultimas: ok.slice(0, 10).map((c) => ({
          importe: dinero(c.amount, c.currency), cliente: c.billing_details?.name || c.billing_details?.email || c.receipt_email || '—',
          descripcion: c.description, fecha: new Date(c.created * 1000).toLocaleString('es-ES', { timeZone: config.zonaHoraria }),
        })),
      };
    },
  },
];

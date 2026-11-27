// Correo: leer (IMAP) y enviar (SMTP). Gratis con Gmail usando una "contraseña de aplicación".
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { config } from '../config.js';

const c = config.correo;
export const correoConfigurado = () => Boolean(c.usuario && c.password);

function requireConfig() {
  if (!correoConfigurado()) {
    throw new Error('El correo no está configurado. Rellena CORREO_USUARIO y CORREO_PASSWORD en el archivo .env (ver README).');
  }
}

let transporter;
function smtp() {
  transporter ??= nodemailer.createTransport({
    host: c.smtpHost, port: c.smtpPuerto, secure: c.smtpPuerto === 465,
    auth: { user: c.usuario, pass: c.password },
  });
  return transporter;
}

async function withImap(fn) {
  requireConfig();
  const client = new ImapFlow({
    host: c.imapHost, port: c.imapPuerto, secure: true,
    auth: { user: c.usuario, pass: c.password }, logger: false,
  });
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try { return await fn(client); } finally { lock.release(); }
  } finally {
    await client.logout().catch(() => {});
  }
}

const recorta = (s, n) => (s && s.length > n ? `${s.slice(0, n)}…` : s || '');

export const correoTools = [
  {
    name: 'correo_listar',
    description: 'Lista correos de la bandeja de entrada (por defecto los no leídos). Devuelve uid, remitente, asunto, fecha y un extracto. Usa correo_leer con el uid para ver el contenido completo.',
    parameters: {
      type: 'object',
      properties: {
        solo_no_leidos: { type: 'boolean', description: 'true = solo no leídos (por defecto true)' },
        de: { type: 'string', description: 'Filtrar por remitente (texto o email)' },
        asunto: { type: 'string', description: 'Filtrar por texto en el asunto' },
        dias: { type: 'number', description: 'Solo correos de los últimos N días (por defecto 7)' },
        max: { type: 'number', description: 'Máximo de correos a devolver (por defecto 10, máx 30)' },
      },
    },
    async run({ solo_no_leidos = true, de, asunto, dias = 7, max = 10 }) {
      max = Math.min(Math.max(1, max), 30);
      return withImap(async (client) => {
        const criterio = { since: new Date(Date.now() - dias * 86400000) };
        if (solo_no_leidos) criterio.seen = false;
        if (de) criterio.from = de;
        if (asunto) criterio.subject = asunto;
        const uids = (await client.search(criterio, { uid: true })) || [];
        const ultimos = uids.slice(-max).reverse();
        if (!ultimos.length) return 'No hay correos que coincidan.';
        const out = [];
        for await (const msg of client.fetch(ultimos, { envelope: true, uid: true, source: true }, { uid: true })) {
          const parsed = await simpleParser(msg.source);
          out.push({
            uid: msg.uid,
            de: parsed.from?.text,
            asunto: parsed.subject,
            fecha: parsed.date?.toLocaleString('es-ES', { timeZone: config.zonaHoraria }),
            extracto: recorta((parsed.text || '').replace(/\s+/g, ' ').trim(), 220),
          });
        }
        return out.sort((a, b) => b.uid - a.uid);
      });
    },
  },
  {
    name: 'correo_leer',
    description: 'Lee el contenido completo de un correo por su uid (obtenido con correo_listar) y lo marca como leído.',
    parameters: {
      type: 'object',
      properties: { uid: { type: 'number', description: 'uid del correo' } },
      required: ['uid'],
    },
    async run({ uid }) {
      return withImap(async (client) => {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg) return `No encuentro el correo con uid ${uid}.`;
        const p = await simpleParser(msg.source);
        await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => {});
        return {
          uid, de: p.from?.text, para: p.to?.text, asunto: p.subject,
          fecha: p.date?.toLocaleString('es-ES', { timeZone: config.zonaHoraria }),
          message_id: p.messageId,
          adjuntos: (p.attachments || []).map((a) => a.filename),
          texto: recorta(p.text || '', 8000),
        };
      });
    },
  },
  {
    name: 'correo_enviar',
    description: 'Envía un correo electrónico. IMPORTANTE: antes de usarla con un destinatario que no sea el propio usuario, muestra el borrador y pide confirmación, salvo que el usuario haya dicho explícitamente que lo envíes sin preguntar.',
    peligrosa: true,
    parameters: {
      type: 'object',
      properties: {
        para: { type: 'string', description: 'Email(s) del destinatario, separados por comas' },
        asunto: { type: 'string' },
        cuerpo: { type: 'string', description: 'Texto del correo (se admite HTML simple)' },
        cc: { type: 'string', description: 'Copia (opcional)' },
        responder_a_message_id: { type: 'string', description: 'message_id del correo al que respondes (opcional, para mantener el hilo)' },
      },
      required: ['para', 'asunto', 'cuerpo'],
    },
    async run({ para, asunto, cuerpo, cc, responder_a_message_id }) {
      requireConfig();
      const esHtml = /<\/?[a-z][\s\S]*>/i.test(cuerpo);
      const info = await smtp().sendMail({
        from: c.nombre ? `"${c.nombre}" <${c.usuario}>` : c.usuario,
        to: para, cc, subject: asunto,
        ...(esHtml ? { html: cuerpo } : { text: cuerpo }),
        ...(responder_a_message_id ? { inReplyTo: responder_a_message_id, references: responder_a_message_id } : {}),
      });
      return `Correo enviado a ${para} (id ${info.messageId}).`;
    },
  },
];

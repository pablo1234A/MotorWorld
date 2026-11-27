// Páginas web: Jarvis las diseña, las guarda en sitios/<nombre>/ y las publica gratis en Netlify.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, SITES_DIR } from '../config.js';
import { load, save } from '../store.js';

const slugify = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'mi-web';

function dirDe(slug) {
  const d = path.resolve(SITES_DIR, slugify(slug));
  if (!d.startsWith(path.resolve(SITES_DIR) + path.sep)) throw new Error('Nombre de web no válido.');
  return d;
}

function seguro(dir, archivo) {
  const f = path.resolve(dir, archivo);
  const rel = path.relative(dir, f);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Ruta no permitida: ${archivo}`);
  return f;
}

function listarArchivos(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listarArchivos(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  });
}

const urlLocal = (slug) => `http://localhost:${config.port}/sitios/${slug}/`;

async function netlify(method, url, body, headers = {}) {
  const res = await fetch(`https://api.netlify.com/api/v1${url}`, {
    method,
    headers: { Authorization: `Bearer ${config.netlify.token}`, ...headers },
    body,
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Netlify ${res.status}: ${txt.slice(0, 300)}`);
  return txt ? JSON.parse(txt) : {};
}

export const websTools = [
  {
    name: 'web_crear',
    description: 'Crea o reemplaza una página web completa. Escribe tú el HTML entero (con CSS y JS dentro), moderno, responsive y bonito, en el idioma del usuario. Puedes añadir archivos extra (p. ej. "contacto.html"). Devuelve la URL local para verla.',
    parameters: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre corto de la web (ej. "taller-motorworld")' },
        html: { type: 'string', description: 'Contenido completo del index.html' },
        archivos_extra: {
          type: 'array',
          description: 'Archivos adicionales opcionales',
          items: {
            type: 'object',
            properties: { ruta: { type: 'string' }, contenido: { type: 'string' } },
            required: ['ruta', 'contenido'],
          },
        },
      },
      required: ['nombre', 'html'],
    },
    async run({ nombre, html, archivos_extra = [] }) {
      const slug = slugify(nombre);
      const dir = dirDe(slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'index.html'), html);
      for (const a of archivos_extra) {
        const f = seguro(dir, a.ruta);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, a.contenido);
      }
      return `Web "${slug}" guardada. Vista previa: ${urlLocal(slug)} . Para publicarla en internet usa web_publicar.`;
    },
  },
  {
    name: 'web_listar',
    description: 'Lista las webs creadas por Jarvis, con su URL local y la pública si ya está publicada.',
    parameters: { type: 'object', properties: {} },
    async run() {
      const pub = load('webs-publicadas', {});
      const slugs = fs.readdirSync(SITES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
      if (!slugs.length) return 'Todavía no hay webs creadas.';
      return slugs.map((s) => ({ nombre: s, local: urlLocal(s), publica: pub[s]?.url || null, archivos: listarArchivos(path.join(SITES_DIR, s)) }));
    },
  },
  {
    name: 'web_leer',
    description: 'Lee el código de un archivo de una web existente (para modificarla después con web_crear).',
    parameters: {
      type: 'object',
      properties: { nombre: { type: 'string' }, archivo: { type: 'string', description: 'Por defecto index.html' } },
      required: ['nombre'],
    },
    async run({ nombre, archivo = 'index.html' }) {
      const f = seguro(dirDe(nombre), archivo);
      if (!fs.existsSync(f)) return `No existe ${archivo} en la web ${slugify(nombre)}.`;
      return fs.readFileSync(f, 'utf8');
    },
  },
  {
    name: 'web_publicar',
    description: 'Publica (o actualiza) una web en internet gratis con Netlify y devuelve la URL pública. Requiere NETLIFY_TOKEN en el .env.',
    peligrosa: true,
    parameters: {
      type: 'object',
      properties: { nombre: { type: 'string', description: 'Nombre de la web creada con web_crear' } },
      required: ['nombre'],
    },
    async run({ nombre }) {
      if (!config.netlify.token) {
        throw new Error('Falta NETLIFY_TOKEN en el .env. Crea uno gratis en app.netlify.com > User settings > Applications > Personal access tokens. Mientras tanto la web se ve en local.');
      }
      const slug = slugify(nombre);
      const dir = dirDe(slug);
      if (!fs.existsSync(dir)) throw new Error(`No existe la web "${slug}". Créala primero con web_crear.`);
      const pub = load('webs-publicadas', {});
      let site = pub[slug];
      if (!site) {
        const s = await netlify('POST', '/sites', JSON.stringify({}), { 'Content-Type': 'application/json' });
        site = { id: s.id, url: s.ssl_url || s.url };
      }
      const archivos = listarArchivos(dir);
      const hashes = {};
      const porHash = {};
      for (const a of archivos) {
        const buf = fs.readFileSync(path.join(dir, a));
        const h = crypto.createHash('sha1').update(buf).digest('hex');
        hashes[`/${a}`] = h;
        porHash[h] = a;
      }
      const deploy = await netlify('POST', `/sites/${site.id}/deploys`, JSON.stringify({ files: hashes }), { 'Content-Type': 'application/json' });
      for (const h of deploy.required || []) {
        const a = porHash[h];
        await netlify('PUT', `/deploys/${deploy.id}/files/${a.split('/').map(encodeURIComponent).join('/')}`,
          fs.readFileSync(path.join(dir, a)), { 'Content-Type': 'application/octet-stream' });
      }
      pub[slug] = { ...site, publicado: new Date().toISOString() };
      save('webs-publicadas', pub);
      return `Web publicada en ${site.url} (puede tardar unos segundos en verse).`;
    },
  },
];

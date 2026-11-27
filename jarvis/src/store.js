// Almacenamiento sencillo en archivos JSON dentro de data/. Sin base de datos, sin coste.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export function load(name, def) {
  const f = path.join(DATA_DIR, `${name}.json`);
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return structuredClone(def); }
}

export function save(name, value) {
  const f = path.join(DATA_DIR, `${name}.json`);
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, f);
}

export function update(name, def, fn) {
  const v = load(name, def);
  const out = fn(v) ?? v;
  save(name, out);
  return out;
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Pruebas de las herramientas locales (sin red ni cuentas). Ejecuta: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let ejecutar;
let tmp;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-test-'));
  process.env.JARVIS_DATA_DIR = path.join(tmp, 'data');
  process.env.JARVIS_SITIOS_DIR = path.join(tmp, 'sitios');
  // valores vacíos: dotenv no sobrescribe variables ya definidas, así el .env real no interfiere
  Object.assign(process.env, { WHATSAPP_ACTIVO: 'false', CORREO_USUARIO: '', CORREO_PASSWORD: '', STRIPE_SECRET_KEY: '', NETLIFY_TOKEN: '' });
  ({ ejecutarHerramienta: ejecutar } = await import('../src/tools/index.js'));
});

test('web_crear guarda la web y bloquea rutas fuera de la carpeta', async () => {
  const ok = await ejecutar('web_crear', { nombre: 'Taller Pérez', html: '<h1>Hola</h1>', archivos_extra: [{ ruta: 'css/x.css', contenido: 'h1{}' }] });
  assert.ok(ok.ok, ok.texto);
  assert.match(ok.texto, /taller-perez/);
  assert.equal(fs.readFileSync(path.join(tmp, 'sitios', 'taller-perez', 'css', 'x.css'), 'utf8'), 'h1{}');

  const malo = await ejecutar('web_crear', { nombre: 'x', html: 'x', archivos_extra: [{ ruta: '../../fuera.txt', contenido: 'no' }] });
  assert.equal(malo.ok, false);
  assert.ok(!fs.existsSync(path.join(tmp, 'fuera.txt')));

  const leer = await ejecutar('web_leer', { nombre: 'taller-perez', archivo: '../../../etc/passwd' });
  assert.equal(leer.ok, false);
});

test('el CRM crea, actualiza por nombre y resume el embudo', async () => {
  await ejecutar('crm_guardar_cliente', { nombre: 'Luis', interes: 'Golf GTI', valor: 18000 });
  await ejecutar('crm_guardar_cliente', { nombre: 'luis', estado: 'interesado', nota: 'Quiere probarlo el sábado' });
  const r = JSON.parse((await ejecutar('crm_listar', {})).texto);
  assert.equal(r.total, 1);
  assert.equal(r.embudo.interesado, 1);
  assert.equal(r.clientes[0].interes, 'Golf GTI');
  assert.equal(r.clientes[0].notas.length, 1);
});

test('memoria: guardar, consultar y olvidar', async () => {
  await ejecutar('memoria_guardar', { dato: 'El taller abre a las 9' });
  const lista = JSON.parse((await ejecutar('memoria_consultar', { buscar: 'taller' })).texto);
  assert.equal(lista.length, 1);
  await ejecutar('memoria_olvidar', { id: lista[0].id });
  assert.match((await ejecutar('memoria_consultar', {})).texto, /No tengo nada/);
});

test('recordatorio con fecha inválida devuelve error', async () => {
  const r = await ejecutar('recordatorio_crear', { texto: 'x', cuando: 'mañana' });
  assert.equal(r.ok, false);
  const ok = await ejecutar('recordatorio_crear', { texto: 'Llamar', cuando: '2030-01-01T10:00:00+01:00' });
  assert.ok(ok.ok);
});

test('el modo vendedor solo puede usar las herramientas permitidas', async () => {
  const r = await ejecutar('correo_listar', {}, { permitidas: ['crm_guardar_cliente'] });
  assert.equal(r.ok, false);
  assert.match(r.texto, /no disponible/);
});

test('sin configurar, correo y Stripe explican qué falta', async () => {
  assert.match((await ejecutar('correo_enviar', { para: 'a@b.c', asunto: 'x', cuerpo: 'y' })).texto, /CORREO_USUARIO/);
  assert.match((await ejecutar('stripe_ventas', {})).texto, /STRIPE_SECRET_KEY/);
  assert.match((await ejecutar('whatsapp_chats', {})).texto, /desactivado/);
});

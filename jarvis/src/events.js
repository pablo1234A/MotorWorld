// Bus de eventos: lo que pasa en Jarvis (herramientas, avisos, WhatsApp) llega al panel en vivo.
import { EventEmitter } from 'node:events';

export const bus = new EventEmitter();
bus.setMaxListeners(50);

const historial = [];

export function emit(tipo, datos = {}) {
  const ev = { tipo, ...datos, ts: Date.now() };
  if (tipo === 'aviso') {
    historial.push(ev);
    if (historial.length > 50) historial.shift();
  }
  bus.emit('evento', ev);
}

export const avisosRecientes = () => [...historial];

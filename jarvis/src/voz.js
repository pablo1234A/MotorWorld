// Voz neuronal gratuita (la de "Leer en voz alta" de Microsoft Edge). Si falla, el panel usa la voz del navegador.
import { config } from './config.js';

let tts = null;
let listo = null;

async function motor() {
  if (tts && listo) { await listo; return tts; }
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
  tts = new MsEdgeTTS();
  listo = tts.setMetadata(config.voz.nombreEdge, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  try { await listo; } catch (e) { tts = null; listo = null; throw e; }
  return tts;
}

const escaparXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function sintetizar(texto) {
  if (config.voz.motor !== 'edge') throw new Error('Voz Edge desactivada');
  const t = await motor();
  const { audioStream } = t.toStream(escaparXml(texto.slice(0, 3000)), { rate: '+4%', pitch: '-4Hz' });
  return new Promise((resolve, reject) => {
    const partes = [];
    audioStream.on('data', (d) => partes.push(d));
    audioStream.on('close', () => (partes.length ? resolve(Buffer.concat(partes)) : reject(new Error('audio vacío'))));
    audioStream.on('error', (e) => { tts = null; listo = null; reject(e); });
  });
}

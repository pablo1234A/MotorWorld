// Cerebro "claude-code": usa Claude a través de Claude Code instalado en tu PC.
// Funciona con tu suscripción de Claude (Pro/Max): sin pagar API aparte.
// Claude Code se conecta a las herramientas de Jarvis por MCP (src/mcp.js).
import fs from 'node:fs';
import path from 'node:path';
import spawn from 'cross-spawn';
import { config, DATA_DIR, SESSION_TOKEN } from '../config.js';
import { emit } from '../events.js';
import { load, update } from '../store.js';

const WORKDIR = path.join(DATA_DIR, 'claude-espacio');
fs.mkdirSync(WORKDIR, { recursive: true });

export function claudeCodeDisponible() {
  try {
    const r = spawn.sync(config.claudeCode.comando, ['--version'], { encoding: 'utf8', timeout: 15000 });
    return r.status === 0;
  } catch { return false; }
}

function archivoMcp(perfil) {
  const f = path.join(DATA_DIR, `mcp-${perfil}.json`);
  fs.writeFileSync(f, JSON.stringify({
    mcpServers: {
      jarvis: {
        type: 'http',
        url: `http://127.0.0.1:${config.port}/mcp/${perfil}`,
        headers: { Authorization: `Bearer ${SESSION_TOKEN}` },
      },
    },
  }, null, 2));
  return f;
}

export function conversacionClaudeCode({ id, sistema, perfil = 'principal' }) {
  const promptFile = path.join(DATA_DIR, `prompt-${perfil}.txt`);
  fs.writeFileSync(promptFile, sistema);
  const mcpFile = archivoMcp(perfil);
  const permitidas = perfil === 'vendedor' ? ['mcp__jarvis'] : ['mcp__jarvis', 'WebSearch', 'WebFetch'];
  const prohibidas = ['Bash', 'Edit', 'Write', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'Task', 'Agent',
    ...(perfil === 'vendedor' ? ['WebSearch', 'WebFetch'] : [])];

  const sesiones = () => load('sesiones-claude', {});
  let sessionId = sesiones()[id] || null;

  function ejecutar(texto, resume) {
    const args = ['-p', '--output-format', 'stream-json', '--verbose',
      '--mcp-config', mcpFile, '--strict-mcp-config',
      '--allowedTools', permitidas.join(','),
      '--disallowedTools', prohibidas.join(','),
      '--append-system-prompt-file', promptFile];
    if (resume) args.push('--resume', resume);
    if (config.claudeCode.modelo) args.push('--model', config.claudeCode.modelo);

    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY; // así Claude Code usa tu suscripción, no la API de pago

    return new Promise((resolve, reject) => {
      const child = spawn(config.claudeCode.comando, args, { cwd: WORKDIR, env });
      let buffer = '';
      let resultado = null;
      let stderr = '';
      const timer = setTimeout(() => child.kill(), 10 * 60 * 1000);

      child.stdout.on('data', (chunk) => {
        buffer += chunk.toString();
        let i;
        while ((i = buffer.indexOf('\n')) >= 0) {
          const linea = buffer.slice(0, i).trim();
          buffer = buffer.slice(i + 1);
          if (!linea) continue;
          let ev;
          try { ev = JSON.parse(linea); } catch { continue; }
          if (ev.type === 'assistant') {
            for (const b of ev.message?.content || []) {
              if (b.type === 'tool_use' && (b.name === 'WebSearch' || b.name === 'WebFetch')) {
                emit('herramienta', { nombre: b.name, etiqueta: 'Buscando en internet' });
              }
            }
          } else if (ev.type === 'result') {
            resultado = ev;
          }
        }
      });
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.on('error', (e) => { clearTimeout(timer); reject(new Error(`No pude ejecutar "${config.claudeCode.comando}": ${e.message}. ¿Está instalado Claude Code?`)); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (resultado) return resolve(resultado);
        reject(new Error(`Claude Code terminó sin respuesta (código ${code}). ${stderr.slice(-500)}`));
      });
      child.stdin.end(texto);
    });
  }

  return {
    async enviar(texto) {
      let r;
      try {
        r = await ejecutar(texto, sessionId);
      } catch (e) {
        if (!sessionId) throw e;
        sessionId = null; // la sesión anterior pudo caducar: empezamos una nueva
        r = await ejecutar(texto, null);
      }
      if (r.session_id) {
        sessionId = r.session_id;
        update('sesiones-claude', {}, (s) => { s[id] = sessionId; });
      }
      if (r.is_error || r.subtype !== 'success') {
        const detalle = r.result || r.subtype || 'error desconocido';
        if (/login|auth|credit|log in/i.test(detalle)) {
          throw new Error(`Claude Code no tiene sesión iniciada. Abre una terminal, escribe "claude" e inicia sesión con tu cuenta. (${detalle})`);
        }
        throw new Error(`Claude Code: ${detalle}`);
      }
      return r.result || '';
    },
    reset() {
      sessionId = null;
      update('sesiones-claude', {}, (s) => { delete s[id]; });
    },
    get nueva() { return !sessionId; },
  };
}

/* Panel de Jarvis: chat, voz (hablar y escuchar), estado de sistemas y avisos en vivo. */
(() => {
  const TOKEN = document.querySelector('meta[name="jarvis-token"]').content;
  const NOMBRE = document.getElementById('nombre').textContent.trim();
  const $ = (id) => document.getElementById(id);
  const el = {
    chat: $('chat'), form: $('form'), texto: $('texto'), mic: $('mic'), estado: $('estado'),
    nucleo: $('nucleo'), corazon: $('corazon'), sistemas: $('sistemas'), tareas: $('tareas'),
    avisos: $('avisos'), waCard: $('wa-card'), waQr: $('wa-qr'), cerebro: $('cerebro'),
    manos: $('manos-libres'), vozOn: $('voz-on'), avisosVoz: $('avisos-voz'), reloj: $('reloj'),
  };
  const pref = {
    get: (k, d) => { try { const v = localStorage.getItem(`jarvis.${k}`); return v === null ? d : v === 'true'; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(`jarvis.${k}`, String(v)); } catch { /* sin almacenamiento */ } },
  };
  el.vozOn.checked = pref.get('vozOn', true);
  el.avisosVoz.checked = pref.get('avisosVoz', false);
  el.vozOn.onchange = () => pref.set('vozOn', el.vozOn.checked);
  el.avisosVoz.onchange = () => pref.set('avisosVoz', el.avisosVoz.checked);

  const api = (url, opts = {}) => fetch(url, { ...opts, headers: { 'x-jarvis-token': TOKEN, 'Content-Type': 'application/json', ...(opts.headers || {}) } });

  let estadoSrv = null;
  let ocupado = false;
  let hablando = false;

  // ---------- Reloj ----------
  const tic = () => { el.reloj.textContent = new Date().toLocaleString('es-ES', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  tic(); setInterval(tic, 15000);

  // ---------- Estado visual ----------
  function setEstado(modo, texto) {
    el.nucleo.dataset.estado = modo;
    el.estado.textContent = texto ?? { reposo: 'En línea', escuchando: 'Escuchando…', pensando: 'Pensando…', hablando: 'Hablando', error: 'Error' }[modo];
  }

  // ---------- Markdown mínimo ----------
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function md(t) {
    const bloques = [];
    t = t.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, c) => `\u0000${bloques.push(c) - 1}\u0000`);
    let h = esc(t)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
      .replace(/^#{1,4} (.+)$/gm, '<strong>$1</strong>')
      .replace(/^(?:[-*] .+(?:\n|$))+/gm, (m) => `<ul>${m.trim().split('\n').map((l) => `<li>${l.slice(2)}</li>`).join('')}</ul>`)
      .replace(/\n/g, '<br>');
    h = h.replace(/\u0000(\d+)\u0000/g, (_, i) => `<pre>${esc(bloques[i])}</pre>`);
    return h;
  }

  function addMsg(tipo, texto) {
    const d = document.createElement('div');
    d.className = `msg ${tipo}`;
    if (tipo.startsWith('el')) d.innerHTML = md(texto); else d.textContent = texto;
    el.chat.appendChild(d);
    el.chat.scrollTop = el.chat.scrollHeight;
    return d;
  }

  // ---------- Hablar ----------
  function paraVoz(t) {
    return t
      .replace(/```[\s\S]*?```/g, ' Te dejo el código en pantalla. ')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[*_#>`|~]/g, '')
      .replace(/^\s*[-•]\s+/gm, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function trocear(t, max = 260) {
    const frases = t.match(/[^.!?¿¡]+[.!?]*|\S+/g) || [t];
    const out = [];
    let cur = '';
    for (const f of frases) {
      if ((cur + f).length > max && cur) { out.push(cur.trim()); cur = ''; }
      cur += f;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  let audioCtx = null;
  let analizador = null;
  let audioActual = null;
  let cancelarVoz = false;
  let edgeNoDisponible = false;

  function animarCorazon() {
    if (!hablando) { el.corazon.style.transform = ''; return; }
    let nivel = 0.5 + Math.random() * 0.5;
    if (analizador && audioActual) {
      const datos = new Uint8Array(analizador.frequencyBinCount);
      analizador.getByteFrequencyData(datos);
      nivel = datos.reduce((a, b) => a + b, 0) / datos.length / 110;
    }
    el.corazon.style.transform = `scale(${0.9 + Math.min(nivel, 1) * 0.35})`;
    requestAnimationFrame(animarCorazon);
  }

  async function pedirAudio(texto) {
    const r = await fetch(`/api/voz?t=${TOKEN}&texto=${encodeURIComponent(texto)}`);
    if (!r.ok) throw new Error('sin voz neuronal');
    return URL.createObjectURL(await r.blob());
  }

  async function hablarEdge(texto) {
    const trozos = trocear(texto);
    let siguiente = pedirAudio(trozos[0]);
    for (let i = 0; i < trozos.length; i++) {
      let url;
      try { url = await siguiente; } catch { if (i === 0) return false; break; }
      if (i + 1 < trozos.length) siguiente = pedirAudio(trozos[i + 1]);
      if (cancelarVoz) return true;
      await new Promise((resolve) => {
        const a = new Audio(url);
        audioActual = a;
        try {
          audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
          const src = audioCtx.createMediaElementSource(a);
          analizador = audioCtx.createAnalyser();
          analizador.fftSize = 256;
          src.connect(analizador); analizador.connect(audioCtx.destination);
        } catch { analizador = null; }
        a.onended = a.onerror = () => { URL.revokeObjectURL(url); resolve(); };
        a.play().catch(resolve);
      });
      audioActual = null;
      if (cancelarVoz) return true;
    }
    return true;
  }

  function vozNavegador() {
    const voces = speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('es'));
    const pref = [/alvaro|álvaro/i, /pablo/i, /jorge/i, /google.*español/i, /es-es/i];
    for (const re of pref) { const v = voces.find((x) => re.test(`${x.name} ${x.lang}`)); if (v) return v; }
    return voces[0] || null;
  }

  async function hablarNavegador(texto) {
    if (!('speechSynthesis' in window)) return;
    for (const trozo of trocear(texto, 200)) {
      if (cancelarVoz) return;
      await new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(trozo);
        const v = vozNavegador();
        if (v) u.voice = v;
        u.lang = v?.lang || 'es-ES';
        u.rate = 1.03; u.pitch = 0.9;
        u.onend = u.onerror = resolve;
        speechSynthesis.speak(u);
      });
    }
  }

  async function hablar(texto) {
    const limpio = paraVoz(texto);
    if (!limpio) return;
    pararVoz();
    cancelarVoz = false;
    hablando = true;
    setEstado('hablando');
    pausarEscucha();
    requestAnimationFrame(animarCorazon);
    try {
      let ok = false;
      if (estadoSrv?.voz !== 'navegador' && !edgeNoDisponible) {
        ok = await hablarEdge(limpio);
        if (!ok) edgeNoDisponible = true;
      }
      if (!ok) await hablarNavegador(limpio);
    } finally {
      hablando = false;
      if (!ocupado) setEstado('reposo');
      reanudarEscucha();
    }
  }

  function pararVoz() {
    cancelarVoz = true;
    if (audioActual) { audioActual.pause(); audioActual = null; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  // ---------- Escuchar ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let escuchando = false;
  let pausado = false;
  let esperandoOrden = false;
  let timerOrden = null;
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nombreN = norm(NOMBRE);
  const palabrasClave = [nombreN, ...(nombreN === 'jarvis' ? ['yarvis', 'jarvi', 'charvis', 'jervis', 'harvis', 'yervis'] : [])];

  function detectarClave(texto) {
    const t = norm(texto);
    for (const p of palabrasClave) {
      const i = t.indexOf(p);
      if (i >= 0) return texto.slice(i + p.length).replace(/^[\s,.:;!?¡¿]+/, '').trim();
    }
    return null;
  }

  function crearRec(continuo) {
    const r = new SR();
    r.lang = 'es-ES';
    r.continuous = continuo;
    r.interimResults = true;
    r.onresult = (e) => {
      let final = '';
      let parcial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) final += e.results[i][0].transcript; else parcial += e.results[i][0].transcript;
      }
      if (!continuo) { el.texto.value = final || parcial; }
      if (!final.trim()) return;
      if (!continuo) { el.texto.value = ''; enviar(final.trim()); return; }
      if (esperandoOrden) {
        esperandoOrden = false; clearTimeout(timerOrden);
        enviar(final.trim());
        return;
      }
      const orden = detectarClave(final);
      if (orden === null) return;
      if (hablando) pararVoz();
      if (orden.length > 2) enviar(orden);
      else {
        esperandoOrden = true;
        setEstado('escuchando', '¿Sí?');
        timerOrden = setTimeout(() => { esperandoOrden = false; if (!ocupado && !hablando) setEstado('reposo'); }, 9000);
      }
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        el.manos.checked = false;
        addMsg('el error', 'No tengo permiso para usar el micrófono. Pulsa el candado de la barra de direcciones y permite el micrófono.');
      }
    };
    r.onend = () => {
      escuchando = false;
      el.mic.classList.remove('activo');
      if (!continuo && !ocupado && !hablando) setEstado('reposo');
      if (continuo && el.manos.checked && !pausado) setTimeout(iniciarManosLibres, 250);
    };
    return r;
  }

  function iniciarManosLibres() {
    if (!SR || escuchando || pausado || !el.manos.checked) return;
    rec = crearRec(true);
    try { rec.start(); escuchando = true; } catch { /* ya activo */ }
  }

  function pulsarParaHablar() {
    if (!SR) { addMsg('el error', 'Tu navegador no permite reconocimiento de voz. Usa Google Chrome o Microsoft Edge.'); return; }
    pararVoz();
    if (escuchando && rec) { rec.abort(); }
    rec = crearRec(false);
    try {
      rec.start(); escuchando = true;
      el.mic.classList.add('activo');
      setEstado('escuchando');
    } catch { /* ya activo */ }
  }

  function pausarEscucha() { pausado = true; if (escuchando && rec) rec.abort(); }
  function reanudarEscucha() { pausado = false; if (el.manos.checked) iniciarManosLibres(); }

  el.manos.checked = pref.get('manos', false) && Boolean(SR);
  el.manos.onchange = () => {
    pref.set('manos', el.manos.checked);
    if (el.manos.checked) { pausado = false; iniciarManosLibres(); } else if (rec) rec.abort();
  };
  if (el.manos.checked) iniciarManosLibres();
  if (!SR) { el.mic.title = 'Usa Chrome o Edge para hablar'; el.manos.disabled = true; }

  el.mic.onclick = pulsarParaHablar;
  el.nucleo.onclick = () => (hablando ? pararVoz() : pulsarParaHablar());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') pararVoz();
    if (e.code === 'Space' && e.ctrlKey) { e.preventDefault(); pulsarParaHablar(); }
  });

  // ---------- Conversación ----------
  async function enviar(texto) {
    texto = texto.trim();
    if (!texto) return;
    pararVoz();
    addMsg('yo', texto);
    $('sugerencias').hidden = true;
    ocupado = true;
    setEstado('pensando');
    try {
      const r = await api('/api/chat', { method: 'POST', body: JSON.stringify({ mensaje: texto }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      addMsg('el', j.respuesta || '(sin respuesta)');
      ocupado = false;
      if (el.vozOn.checked && j.respuesta) await hablar(j.respuesta);
    } catch (e) {
      ocupado = false;
      addMsg('el error', e.message);
      setEstado('error', 'Algo ha fallado');
      setTimeout(() => { if (!ocupado && !hablando) setEstado('reposo'); }, 4000);
    } finally {
      ocupado = false;
      if (!hablando && el.nucleo.dataset.estado !== 'error') setEstado('reposo');
      refrescar();
    }
  }

  el.form.onsubmit = (e) => { e.preventDefault(); const t = el.texto.value; el.texto.value = ''; enviar(t); };
  document.querySelectorAll('#sugerencias button').forEach((b) => { b.onclick = () => enviar(b.textContent); });
  $('nueva').onclick = async () => {
    await api('/api/reset', { method: 'POST' });
    el.chat.innerHTML = '';
    addMsg('el', 'Conversación nueva. Lo que tengo en memoria sigue ahí.');
  };

  // ---------- Panel de sistemas ----------
  function li(led, nombre, det) {
    return `<li><span class="led ${led}"></span><span>${esc(nombre)}</span><span class="det">${esc(det)}</span></li>`;
  }
  function pintarEstado(s) {
    estadoSrv = s;
    el.cerebro.textContent = s.cerebro.nombre;
    const w = s.whatsapp;
    let wa = li('', 'WhatsApp', 'desactivado');
    if (w.activo) {
      if (w.listo) wa = li('ok', 'WhatsApp', `conectado${w.yo ? ` (+${w.yo})` : ''} · ${w.modo}`);
      else if (w.qr) wa = li('warn', 'WhatsApp', 'escanea el QR');
      else if (w.error) wa = li('bad', 'WhatsApp', w.error);
      else wa = li('warn', 'WhatsApp', 'arrancando…');
    }
    el.sistemas.innerHTML = [
      li('ok', 'Cerebro', s.cerebro.nombre),
      li(s.correo ? 'ok' : 'warn', 'Correo', s.correo || 'sin configurar'),
      wa,
      li(s.stripe ? 'ok' : 'warn', 'Ventas (Stripe)', s.stripe ? 'conectado' : 'sin configurar'),
      li(s.netlify ? 'ok' : 'warn', 'Publicar webs', s.netlify ? 'Netlify conectado' : 'solo en local'),
      li('ok', 'Voz', s.voz === 'navegador' || edgeNoDisponible ? 'voz del navegador' : 'neuronal'),
    ].join('');
    el.waCard.hidden = !(w.activo && w.qr && !w.listo);
    if (w.qr) el.waQr.src = w.qr;
    el.tareas.innerHTML = s.tareas.length
      ? s.tareas.map((t) => `<li>${esc(t.texto)}${t.prioridad === 'alta' ? ' <strong style="color:var(--warn)">!</strong>' : ''}</li>`).join('')
      : '<li class="muted">Sin tareas pendientes.</li>';
    if (!avisosPintados) {
      avisosPintados = true;
      s.avisos.forEach((a) => addAviso(a, false));
    }
  }
  let avisosPintados = false;

  function addAviso(a, nuevo = true) {
    if (el.avisos.querySelector('.muted')) el.avisos.innerHTML = '';
    const item = document.createElement('li');
    const hora = new Date(a.ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    item.innerHTML = `<time>${hora}</time>${esc(a.texto)}`;
    el.avisos.prepend(item);
    while (el.avisos.children.length > 30) el.avisos.lastChild.remove();
    if (nuevo && (a.hablar || el.avisosVoz.checked) && !ocupado) hablar(a.texto);
  }

  async function refrescar() {
    try {
      const r = await api('/api/estado');
      if (r.status === 401) { location.reload(); return; }
      pintarEstado(await r.json());
    } catch { el.cerebro.textContent = 'sin conexión con el servidor'; }
  }

  // ---------- Eventos en vivo ----------
  let ultimoPaso = null;
  function conectarEventos() {
    const es = new EventSource(`/api/eventos?t=${TOKEN}`);
    es.onmessage = (m) => {
      const ev = JSON.parse(m.data);
      if (ev.tipo === 'herramienta') {
        setEstado('pensando', `${ev.etiqueta}…`);
        if (ultimoPaso?.textContent !== `› ${ev.etiqueta}`) ultimoPaso = addMsg('paso', `› ${ev.etiqueta}`);
      } else if (ev.tipo === 'aviso') addAviso(ev);
      else if (ev.tipo === 'whatsapp' || ev.tipo === 'tareas' || ev.tipo === 'whatsapp_mensaje') refrescar();
    };
    es.onerror = () => { es.close(); setTimeout(conectarEventos, 3000); };
  }

  // ---------- Inicio ----------
  (async () => {
    await refrescar();
    conectarEventos();
    setInterval(refrescar, 15000);
    const h = new Date().getHours();
    const saludo = h < 6 ? 'Trabajando tarde' : h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
    addMsg('el', `${saludo}, ${estadoSrv?.usuario || ''}. Todos los sistemas en línea. Pulsa el micrófono, di «${NOMBRE}» en modo manos libres o escríbeme.`);
  })();
})();

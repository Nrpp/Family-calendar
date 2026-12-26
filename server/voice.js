'use strict';
// Control por voz:
//  - Google Home (Matter): cada «orden» es un enchufe virtual; encenderlo la ejecuta (ver voice-matter.js).
//  - Desde el móvil: frases como «enséñame el calendario» o «manda un aviso: bajad a cenar».
const path = require('path');
const crypto = require('crypto');
const { fork } = require('child_process');

const VIEWS = { home: 'Inicio', calendar: 'Calendario', board: 'Pizarra', notes: 'Notas', house: 'Hogar', family: 'Familia', photos: 'Álbum de fotos', extras: 'Más' };
const SCREENS = { saver: 'Pase de fotos', night: 'Modo noche', wake: 'Encender la pantalla', dismiss: 'Quitar los avisos' };
const DEFAULTS = [
  { name: 'Calendario', kind: 'view', arg: 'calendar' },
  { name: 'Inicio', kind: 'view', arg: 'home' },
  { name: 'Pase de fotos', kind: 'screen', arg: 'saver' },
  { name: 'Modo noche', kind: 'screen', arg: 'night' },
  { name: 'Quitar avisos', kind: 'screen', arg: 'dismiss' },
  { name: 'Aviso a comer', kind: 'announce', text: '¡A comer!', emoji: '🍽️' },
  { name: 'Aviso a cenar', kind: 'announce', text: '¡A cenar!', emoji: '🍲' },
  { name: 'Aviso a dormir', kind: 'announce', text: '¡A dormir!', emoji: '😴' },
  { name: 'Aviso nos vamos', kind: 'announce', text: '¡Nos vamos!', emoji: '🚗' },
];

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¡!¿?.,;:"«»]/g, ' ').replace(/\s+/g, ' ').trim();

// Entiende una frase en español. Devuelve { kind, arg?, text?, emoji? } o null.
function parse(said, buttons = [], members = []) {
  const raw = String(said || '').trim(), t = norm(raw);
  if (!t) return null;
  // ⭐ Estrellas: «dale una estrella a Peque», «quita una estrella a Peque»
  if (/\bestrell(a|as|ita|itas)\b/.test(t) && !/^(manda|mandame|envia|pon|haz|lanza|crea|aviso|avisa|di|diles|anuncia)\b/.test(t)) {
    const m = members.filter(x => x && x.name).sort((a, b) => b.name.length - a.name.length).find(x => new RegExp('\\b' + norm(x.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(t));
    if (m) {
      const nums = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 }, nm = t.match(/\b(\d+|una|un|dos|tres|cuatro|cinco)\s+estrell/);
      const n = Math.min(10, nm ? (+nm[1] || nums[nm[1]] || 1) : 1);
      return { kind: /\b(quita|quitale|resta|restale|menos)\b/.test(t) ? 'unstar' : 'star', arg: m.id, n };
    }
  }
  // 0) Quitar los avisos de la pantalla
  if (/\b(quita|quitar|cierra|cerrar|borra|borrar|fuera|elimina)\b.*\bavisos?\b|\bavisos? fuera\b/.test(t)) return { kind: 'screen', arg: 'dismiss' };
  // 1) Aviso con texto libre: «manda un aviso: …», «avisa de que …», «di que …»
  const m = raw.match(/^\s*(?:(?:manda|mandame|envia|envía|pon|haz|lanza|crea)\s+(?:un\s+)?aviso|aviso|avisa(?:\s+a\s+todos)?|di(?:les)?|anuncia)\s*(?:a\s+todos\s*)?(?:de\s+que|que\s+diga|diciendo|que|:|,|-)?\s*(.+)$/i);
  if (m && m[1] && norm(m[1]).length > 1) {
    let text = m[1].trim().replace(/^["«]|["»]$/g, '');
    text = text.charAt(0).toUpperCase() + text.slice(1);
    return { kind: 'announce', text: text.slice(0, 200), emoji: '📣' };
  }
  // 2) Una orden que hayáis creado (por su nombre)
  const own = buttons.filter(b => b.name).sort((a, b) => b.name.length - a.name.length).find(b => { const n = norm(b.name); return t === n || t.endsWith(' ' + n) || t.includes(n) && n.length > 4; });
  if (own) return own;
  // 3) Avisos de siempre
  const quick = [[/\ba comer\b/, '¡A comer!', '🍽️'], [/\ba cenar\b/, '¡A cenar!', '🍲'], [/\ba dormir\b/, '¡A dormir!', '😴'], [/\bnos vamos\b/, '¡Nos vamos!', '🚗'], [/\ba recoger\b/, '¡A recoger!', '🧸'], [/\bal bano\b|\ba la ducha\b/, '¡Al baño!', '🛁'], [/\bdeberes\b/, '¡Deberes!', '📚'], [/\breunion\b/, '¡Reunión familiar!', '💞']];
  for (const [re, text, emoji] of quick) if (re.test(t)) return { kind: 'announce', text, emoji };
  // 4) Tele
  if (/\b(enciende|pon|prende)\b.*\b(tele|television|tv)\b/.test(t)) return { kind: 'tv', arg: 'on' };
  if (/\bapaga\b.*\b(tele|television|tv)\b/.test(t)) return { kind: 'tv', arg: 'off' };
  // 5) Pantalla
  if (/\b(pase|presentacion|salvapantallas)\b|\bpon (las )?fotos\b/.test(t)) return { kind: 'screen', arg: 'saver' };
  if (/\b(modo )?noche\b|\bapaga (la )?pantalla\b/.test(t)) return { kind: 'screen', arg: 'night' };
  if (/\b(enciende|despierta)\b.*\bpantalla\b/.test(t)) return { kind: 'screen', arg: 'wake' };
  // 6) Vistas
  const views = [[/\b(calendario|agenda|eventos|planes)\b/, 'calendar'], [/\b(inicio|principal|portada)\b/, 'home'], [/\bpizarra\b/, 'board'], [/\bnotas?\b/, 'notes'],
    [/\b(compra|hogar|menu|tareas)\b/, 'house'], [/\bfamilia\b/, 'family'], [/\b(album|fotos)\b/, 'photos'], [/\b(mas|extras|juegos)\b/, 'extras']];
  for (const [re, v] of views) if (re.test(t)) return { kind: 'view', arg: v };
  return null;
}

function describe(a, members = []) {
  if (!a) return '';
  const who = id => ((members.find(m => m.id === id) || {}).name || '¿?');
  if (a.kind === 'star') return `⭐ ${a.n > 1 ? a.n + ' estrellas' : 'Una estrella'} para ${who(a.arg)}`;
  if (a.kind === 'unstar') return `➖ Quitar ${a.n > 1 ? a.n + ' estrellas' : 'una estrella'} a ${who(a.arg)}`;
  if (a.kind === 'view') return `📺 ${VIEWS[a.arg] || a.arg}`;
  if (a.kind === 'screen') return `📺 ${SCREENS[a.arg] || a.arg}`;
  if (a.kind === 'announce') return `${a.emoji || '📣'} Aviso: «${a.text}»`;
  if (a.kind === 'tv') return a.arg === 'off' ? '📺 Apagar la tele' : '📺 Encender la tele';
  return '';
}

function createVoice({ store, dataDir, act, broadcast, log = () => {}, extra = () => ({}) }) {
  const S = () => store.state;
  const cfg = () => Object.assign({ matter: false, buttons: null }, S().settings.voice || {});
  function buttons() {
    const c = cfg();
    if (Array.isArray(c.buttons)) {
      // Órdenes que llegaron después: se añaden una sola vez (si luego la borras, no vuelve)
      // ⭐ Una «Estrella para …» por persona de la familia (también para las que añadáis luego; una sola vez cada una)
      const done = c.starsFor || [], fresh = (S().members || []).filter(m => m && m.id && m.name && !done.includes(m.id));
      if (fresh.length) {
        const have = new Set(c.buttons.filter(b => b.kind === 'star').map(b => b.arg));
        const list = c.buttons.concat(fresh.filter(m => !have.has(m.id)).map(m => ({ id: store.uid(), name: ('Estrella para ' + m.name).slice(0, 32), kind: 'star', arg: m.id })));
        store.applyOp({ t: 'op', col: 'settings', op: 'merge', patch: { voice: { buttons: list, starsFor: done.concat(fresh.map(m => m.id)) } } });
        return buttons();
      }
      if (!c.addedDismiss) {
        const list = c.buttons.some(b => b.kind === 'screen' && b.arg === 'dismiss') ? c.buttons : c.buttons.concat({ id: store.uid(), name: 'Quitar avisos', kind: 'screen', arg: 'dismiss' });
        store.applyOp({ t: 'op', col: 'settings', op: 'merge', patch: { voice: { buttons: list, addedDismiss: true } } });
        return list;
      }
      return c.buttons;
    }
    // Primera vez: órdenes de ejemplo
    const list = DEFAULTS.map(b => Object.assign({ id: store.uid() }, b));
    store.applyOp({ t: 'op', col: 'settings', op: 'merge', patch: { voice: { buttons: list, addedDismiss: true } } });
    return list;
  }

  function run(a, who = 'voz') {
    if (!a) return false;
    if (a.kind === 'view' && VIEWS[a.arg]) { act.screen('wake'); act.nav(a.arg); }
    else if (a.kind === 'screen' && SCREENS[a.arg]) act.screen(a.arg);
    else if (a.kind === 'announce' && a.text) act.announce({ text: a.text, emoji: a.emoji || '📣', from: who });
    else if (a.kind === 'tv') act.tv(a.arg === 'off' ? 'off' : 'on');
    else if ((a.kind === 'star' || a.kind === 'unstar') && act.star) return act.star(a.arg, (a.kind === 'unstar' ? -1 : 1) * Math.max(1, Math.min(10, +a.n || 1)), who);
    else return false;
    return true;
  }

  // ---- registro para ver qué pasa al emparejar (data/matter/registro.txt, máx. ~400 KB)
  const fs = require('fs'), os = require('os');
  const LOG = path.join(dataDir, 'matter', 'registro.txt');
  const events = [];
  const ev = text => { events.push({ ts: Date.now(), text }); if (events.length > 30) events.shift(); };
  function writeLog(d) {
    try {
      fs.mkdirSync(path.dirname(LOG), { recursive: true });
      const txt = String(d).replace(/\x1b\[[0-9;]*m/g, '');
      fs.appendFileSync(LOG, txt);
      if (fs.statSync(LOG).size > 400e3) { const all = fs.readFileSync(LOG, 'utf8'); fs.writeFileSync(LOG, all.slice(-200e3)); }
      // Momentos clave, en castellano, para enseñarlos en el mando
      if (/PASE.*(established|success)|Commissioning session|pase.*session/i.test(txt)) ev('📲 El móvil ha conectado con la Raspberry');
      if (/AddNOC|Added fabric|fabric.*added/i.test(txt)) ev('🔑 Google Home ha dado de alta la Raspberry');
      if (/CASE.*(established|session)|operational/i.test(txt) && /CASE/i.test(txt)) ev('🏠 El altavoz ha conectado con la Raspberry');
      if (/fail.?safe.*(expir|timer)|Failsafe.*expired|arm.*fail/i.test(txt)) ev('⏱️ No se completó a tiempo: se cancela el emparejamiento');
      if (/commissioning.*complete|CommissioningComplete/i.test(txt)) ev('✅ Emparejamiento completado');
    } catch (e) {}
  }
  // La red de casa (WiFi o cable). Sin esto también se anunciaría por Tailscale/Docker/VPN, y el altavoz
  // intentaría llegar por una dirección a la que no tiene acceso.
  function lanIface() {
    if (process.env.FC_MATTER_IFACE) return process.env.FC_MATTER_IFACE;
    const skip = /^(lo|tailscale|docker|br-|veth|wg|zt|tun|tap|virbr|ham)/;
    const priv = a => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
    const list = Object.entries(os.networkInterfaces()).filter(([n, l]) => !skip.test(n) && (l || []).some(a => a.family === 'IPv4' && !a.internal && priv(a.address)));
    const pick = list.find(([n]) => /^(eth|en)/.test(n)) || list.find(([n]) => /^(wlan|wl)/.test(n)) || list[0];
    return pick ? pick[0] : '';
  }
  function ipv6() {
    const out = [];
    for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv6' && !a.internal) out.push(`${name}: ${a.address.startsWith('fe80') ? 'local' : a.address.startsWith('fd') ? 'ULA' : 'global'}`);
    return [...new Set(out)];
  }

  // ---- Google Home (proceso aparte)
  let child = null, state = { enabled: false, running: false, commissioned: false, fabrics: [], qr: '', manual: '', error: '' }, restartT = 0, fails = 0, stopping = false;
  const publish = () => broadcast({ t: 'voice', s: snapshot() });
  function secrets() {
    const s = store.secrets.matter = store.secrets.matter || {};
    if (!s.passcode) {
      const bad = new Set([11111111, 22222222, 33333333, 44444444, 55555555, 66666666, 77777777, 88888888, 12345678, 87654321]);
      let p; do { p = 10000000 + crypto.randomInt(89999998); } while (bad.has(p));
      s.passcode = p; s.discriminator = crypto.randomInt(4096); s.serial = crypto.randomBytes(6).toString('hex');
      store.saveNow();
    }
    return s;
  }
  function stop() {
    clearTimeout(restartT);
    if (!child) return;
    stopping = true; const c = child; child = null;
    try { c.kill('SIGTERM'); } catch (e) {}
    setTimeout(() => { try { c.kill('SIGKILL'); } catch (e) {} }, 4000);
  }
  function start() {
    state.enabled = !!cfg().matter && !S().settings.perf; // el modo rendimiento pausa Matter (90 MB)
    if (!state.enabled) { stop(); state.running = false; publish(); return; }
    if (child) return;
    stopping = false; state.error = '';
    const list = buttons().map(b => ({ id: b.id, name: b.name }));
    const sec = secrets();
    let c;
    try {
      c = fork(path.join(__dirname, 'voice-matter.js'), [], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { FC_MATTER_DIR: path.join(dataDir, 'matter'), FC_MATTER_LOG: process.env.FC_MATTER_LOG || '1', FC_MATTER_IFACE: lanIface(), NO_COLOR: '1', FORCE_COLOR: '0' }), stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        // Modo ligero de Node: ~30 % menos memoria (la Pi 3 solo tiene 1 GB y la pantalla también la necesita)
        execArgv: ['--lite-mode', '--max-old-space-size=96', '--max-semi-space-size=1'] });
    } catch (e) { state.error = 'No se pudo arrancar: ' + e.message; publish(); return; }
    child = c;
    try { os.setPriority(c.pid, 15); } catch (e) {} // la pantalla primero
    let errTail = '';
    c.stderr.on('data', d => { errTail = (errTail + d).slice(-600); writeLog(d); });
    c.stdout.on('data', writeLog);
    writeLog(`\n===== ${new Date().toLocaleString('es-ES')} · arranca el puente de Google Home · red: ${lanIface() || '¿?'} · IPv6: ${ipv6().join(', ') || 'NINGUNA'} =====\n`);
    c.on('message', m => {
      if (!m || c !== child) return;
      if (m.t === 'ready') c.send({ t: 'start', list, cfg: { passcode: sec.passcode, discriminator: sec.discriminator, serial: sec.serial, port: Number(process.env.FC_MATTER_PORT) || 5540 } });
      else if (m.t === 'state') { if (m.commissioned !== state.commissioned && state.running) ev(m.commissioned ? '🔗 Emparejado' : '❌ Se ha cancelado el emparejamiento'); fails = 0; Object.assign(state, { running: true, commissioned: m.commissioned, fabrics: m.fabrics || [], qr: m.qr, manual: m.manual, error: '' }); publish(); }
      else if (m.t === 'press') { const b = buttons().find(x => x.id === m.id); if (b) { log('Google Home: ' + b.name); run(b, 'Google Home'); } }
      else if (m.t === 'error') { state.error = m.text; state.missing = m.code === 'missing'; publish(); }
    });
    c.on('exit', code => {
      if (c !== child && !stopping) return;
      const was = c === child; if (was) child = null;
      state.running = false;
      if (stopping || !cfg().matter || state.missing) { publish(); return; }
      if (!state.error) state.error = 'Se ha parado' + (errTail ? ': ' + errTail.trim().split('\n').pop() : '');
      publish();
      fails++; restartT = setTimeout(start, Math.min(10 * 60e3, 15e3 * fails)); // vuelve a intentarlo
    });
  }
  let refreshT = 0;
  function refresh() { clearTimeout(refreshT); refreshT = setTimeout(() => { stop(); setTimeout(start, 1500); }, 1500); }
  function reset() {
    // Olvida el emparejamiento con Google Home (hay que volver a añadirlo)
    const done = () => { delete store.secrets.matter; store.saveNow(); require('fs').rmSync(path.join(dataDir, 'matter'), { recursive: true, force: true }); Object.assign(state, { commissioned: false, fabrics: [], qr: '', manual: '' }); setTimeout(start, 1000); };
    if (child) { const c = child; stopping = true; child = null; let ok = false; c.on('exit', () => { if (!ok) { ok = true; done(); } }); try { c.send({ t: 'reset' }); } catch (e) {} setTimeout(() => { try { c.kill('SIGKILL'); } catch (e) {} }, 8000); }
    else done();
  }
  function snapshot() { return Object.assign({}, state, { enabled: !!cfg().matter, perfPaused: !!cfg().matter && !!S().settings.perf, iface: lanIface(), ipv6: ipv6(), events: events.slice(-8) }, extra()); }

  const _sim = id => { if (child) try { child.send({ t: 'sim', id }); } catch (e) {} }; // solo pruebas (FC_MATTER_OFFLINE=1)
  return { _sim, publish, parse: said => parse(said, buttons(), S().members || []), describe: a => describe(a, S().members || []), run, start, stop, refresh, reset, snapshot, buttons, VIEWS, SCREENS };
}

module.exports = { createVoice, parse, describe, norm };

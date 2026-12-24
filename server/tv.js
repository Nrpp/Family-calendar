'use strict';
// Tele Samsung (Tizen, 2016 o más nueva) en la red de casa: encenderla, abrir en su navegador la página
// del aviso y, al terminar, dejarla como estaba.
// - Encender: «Wake-on-LAN» (en la tele: «Encender con el móvil» activado).
// - Órdenes: la API local de Samsung (puerto 8001 info, 8002 mando). La primera vez la tele pide permiso.
// - FC_TV_TEST=1: usa ws:// y los puertos de FC_TV_PORTS ("info,mando") para probar con una tele simulada.
const dgram = require('dgram');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const WebSocket = require('ws');

const TEST = process.env.FC_TV_TEST === '1';
const [P_INFO, P_CTRL] = (process.env.FC_TV_PORTS || '8001,8002').split(',').map(Number);
const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
const MAC_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/;
const APP_NAME = Buffer.from('Calendario familiar').toString('base64');

function getJson(url, timeout = 2500) {
  return new Promise(resolve => {
    const req = http.get(url, { timeout }, res => {
      let b = ''; res.on('data', d => { b += d; if (b.length > 1e5) req.destroy(); });
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } });
    });
    req.on('timeout', () => req.destroy()); req.on('error', () => resolve(null));
  });
}

// La dirección de la Raspberry que ve la tele: la de la misma red que la tele
function lanIp(near) {
  const all = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) all.push(a);
  const n = x => x.split('.').reduce((v, o) => v * 256 + +o, 0);
  if (near && IP_RE.test(near)) { const hit = all.find(a => a.netmask && ((n(a.address) ^ n(near)) & n(a.netmask)) === 0); if (hit) return hit.address; }
  const home = all.find(a => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address) && !/^172\.17\./.test(a.address));
  return (home || all[0] || { address: '127.0.0.1' }).address;
}
function req(method, url, timeout = 3000) {
  return new Promise(resolve => {
    const r = http.request(url, { method, timeout }, res => { let b = ''; res.on('data', d => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); });
    r.on('timeout', () => r.destroy()); r.on('error', () => resolve({ status: 0, body: '' })); r.end();
  });
}

function createTv({ store, port, log = () => {} }) {
  const S = () => store.state;
  const cfg = () => S().settings.tv || null; // { ip, mac, name, model, mode, autoOff, showSec }
  const tok = () => (store.secrets.tvAuth || '');
  const live = { power: '', busy: '', error: '', found: [], scanning: false, current: null, test: TEST, diag: [] };
  const diag = (txt, ok) => { live.diag.push({ t: Date.now(), txt, ok }); if (live.diag.length > 14) live.diag.shift(); log('[tele] ' + txt); onChange(); };
  let job = 0;

  const key = () => { if (!store.secrets.tvKey) { store.secrets.tvKey = crypto.randomBytes(16).toString('base64url'); store.saveNow(); } return store.secrets.tvKey; };
  const host = () => process.env.FC_TV_HOST || (cfg() && cfg().host) || lanIp(cfg() && cfg().ip);
  const pageUrl = () => `http://${host()}:${port}/tv/?k=${key()}`;
  // Dirección corta para escribirla a mano en la tele
  const short = () => { if (!store.secrets.tvShort) { store.secrets.tvShort = String(crypto.randomInt(100000, 999999)); store.saveNow(); } return store.secrets.tvShort; };
  const shortUrl = () => `http://${host()}:${port}/t/${short()}`;
  const snapshot = () => { const c = cfg() || {}; return { configured: !!c.ip, ip: c.ip || '', name: c.name || '', model: c.model || '', mode: c.mode || 'all', autoOff: c.autoOff !== false, showSec: c.showSec || 60,
    power: live.power, busy: live.busy, error: live.error, found: live.found, scanning: live.scanning, showing: !!live.current, test: TEST, diag: live.diag, shortUrl: c.ip ? shortUrl() : '', launcher: c.launcher || '', openMode: c.openMode || 'auto' }; };
  let onChange = () => {};

  async function info(ip) { return getJson(`http://${ip}:${P_INFO}/api/v2/`); }
  async function power(ip) {
    const i = await info(ip);
    if (!i) return 'off';
    return (i.device && i.device.PowerState) || 'on'; // las teles antiguas no lo dicen: si responde, está encendida
  }

  // Abre el canal del mando, manda las órdenes y lo cierra
  function remote(ip, msgs, { wantToken = false, timeout = 8000, waitLaunch = false, waitEvent = '' } = {}) {
    return new Promise(resolve => {
      const t = tok();
      const url = TEST ? `ws://${ip}:${P_CTRL}/api/v2/channels/samsung.remote.control?name=${APP_NAME}${t ? '&token=' + t : ''}`
        : `wss://${ip}:${P_CTRL}/api/v2/channels/samsung.remote.control?name=${APP_NAME}${t ? '&token=' + t : ''}`;
      let ws, done = false;
      const end = r => { if (done) return; done = true; clearTimeout(tm); setTimeout(() => { try { ws.close(); } catch (e) {} }, 600); resolve(r); };
      const tm = setTimeout(() => end({ ok: false, why: wantToken ? 'No has aceptado en la tele a tiempo' : 'La tele no responde' }), timeout);
      try { ws = new WebSocket(url, { rejectUnauthorized: false, handshakeTimeout: 5000 }); } catch (e) { return end({ ok: false, why: 'No se pudo conectar' }); }
      ws.on('message', raw => {
        let m; try { m = JSON.parse(raw); } catch (e) { return; }
        if (m.event === 'ms.channel.connect') {
          if (m.data && m.data.token) { store.secrets.tvAuth = String(m.data.token); store.save(); }
          for (const x of msgs) ws.send(JSON.stringify(x));
          if (waitEvent) { clearTimeout(tm); setTimeout(() => end({ ok: false, why: 'sin respuesta' }), 6000); return; }
          if (!waitLaunch) return end({ ok: true });
          clearTimeout(tm); setTimeout(() => end({ ok: true, answer: 'sin respuesta' }), 4000);
        } else if (waitEvent && m.event === waitEvent) {
          end({ ok: true, data: m.data });
        } else if (waitLaunch && m.event === 'ed.apps.launch') {
          end({ ok: true, answer: String(m.data) }); // 200 = abierta; 404 = esa app no existe en la tele
        } else if (m.event === 'ms.channel.unauthorized') end({ ok: false, why: 'La tele no ha dado permiso. Pulsa «Permitir» cuando salga el aviso.' });
      });
      ws.on('error', () => end({ ok: false, why: 'La tele no responde' }));
    });
  }
  const keyMsg = k => ({ method: 'ms.remote.control', params: { Cmd: 'Click', DataOfCmd: k, Option: 'false', TypeOfRemote: 'SendRemoteKey' } });
  // Formas de abrir el navegador con una dirección: cambia según el año de la tele.
  // Se prueban por orden y se recuerda la que funciona (la página de la tele avisa al cargar).
  // El número de la app «Internet» cambia según el modelo: se le pregunta a la tele qué apps tiene.
  const KNOWN_BROWSERS = ['3202010022079', 'org.tizen.browser']; // Internet de 2019+ y el de antes
  async function browserIds(ip) {
    const c = cfg() || {}, out = [];
    const r = await remote(ip, [{ method: 'ms.channel.emit', params: { event: 'ed.installedApp.get', to: 'host' } }], { waitEvent: 'ed.installedApp.get' });
    const apps = r.ok && r.data && Array.isArray(r.data.data) ? r.data.data : null;
    if (apps) {
      const hits = apps.filter(a => /internet|browser|navegador/i.test(String(a.name || '') + ' ' + String(a.appId || '')) && !/netflix/i.test(String(a.name || '')));
      diag(`La tele tiene ${apps.length} apps; navegador: ${hits.length ? hits.map(a => a.name + ' (' + a.appId + ')').join(', ') : 'no lo encuentro'}`, hits.length ? null : false);
      hits.forEach(a => out.push(String(a.appId)));
    } else diag('La tele no da su lista de apps (' + (r.why || '¿?') + '): pruebo los navegadores conocidos', null);
    if (c.browserId) out.unshift(c.browserId);
    for (const id of KNOWN_BROWSERS) out.push(id);
    return [...new Set(out)];
  }
  const launchersFor = ids => ids.flatMap(appId => [{ id: appId + ':dl', appId, type: 'DEEP_LINK' }, { id: appId + ':nl', appId, type: 'NATIVE_LAUNCH' }]);
  const launchMsg = (url, L) => ({ method: 'ms.channel.emit', params: { event: 'ed.apps.launch', to: 'host', data: { appId: L.appId, action_type: L.type, metaTag: url } } });
  let seenAt = 0, seenFor = '';
  const markSeen = aId => { seenAt = Date.now(); if (aId) seenFor = aId; };
  let opening = null;
  function openPage(ip, url, aId) {
    if (opening) return opening;
    opening = openPage1(ip, url, aId).finally(() => { opening = null; });
    return opening;
  }
  async function openPage1(ip, url, aId) {
    const c = cfg() || {};
    const seen = async (t0, n) => { for (let i = 0; i < n; i++) { await new Promise(res => setTimeout(res, 500)); if (seenAt >= t0) return true; /* vale también la página que el navegador reabre solo */ } return false; };
    const remember = id => { if (c.launcher !== id) { c.launcher = id; store.save(); onChange(true); } };
    // Modo «solo si ya está abierta»: no se abre nada, solo se espera un poco por si la tele vuelve sola al navegador
    if (c.openMode === 'open') {
      diag('Modo «solo si la página ya está abierta»: no intento abrir nada');
      if (await seen(Date.now(), 16)) { diag('¡La página está abierta en la tele!', true); return { ok: true }; }
      return { ok: false, why: 'La página del calendario no está abierta en la tele. Déjala abierta en Internet para que salgan los avisos.' };
    }
    // Lo guardado por versiones anteriores (nombres viejos o el número de Netflix) no sirve
    if (c.launcher && (!/^(rest:[\w.]+|[\w.]+:(dl|nl))$/.test(c.launcher) || c.launcher.includes('3201907018807'))) { delete c.launcher; store.save(); }
    // Primero, solo lo que funcionó la última vez
    if (c.launcher) {
      const t0 = Date.now(), rest = c.launcher.startsWith('rest:'), kind = rest ? 'rest' : 'ws', appId = rest ? c.launcher.slice(5) : c.launcher.replace(/:(dl|nl)$/, '');
      if (kind === 'rest') { const r = await req('POST', `http://${ip}:${P_INFO}/api/v2/applications/${appId}`, 10000); diag(`Abrir el navegador como la última vez (${appId}): ${r.status || 'sin respuesta'}`); }
      else { const L = { appId, type: /:nl$/.test(c.launcher) ? 'NATIVE_LAUNCH' : 'DEEP_LINK' }; const r = await remote(ip, [launchMsg(url, L)], { waitLaunch: true }); if (!r.ok) { diag('El mando de la tele no responde: ' + r.why, false); return r; } diag(`Abrir como la última vez (${appId}, ${L.type})`); }
      if (await seen(t0, 20)) { diag('¡La página se ha abierto en la tele!', true); return { ok: true }; }
      diag('Esta vez no ha funcionado: pruebo las demás formas', false);
    }
    const ids = await browserIds(ip);
    const order = launchersFor(ids).filter(L => L.id !== c.launcher);
    diag('Página: ' + url.replace(/k=[^&]+/, 'k=…').replace(/&a=.*/, ''));
    for (const L of order) {
      const st = await req('GET', `http://${ip}:${P_INFO}/api/v2/applications/${L.appId}`);
      if (st.status === 404) { diag(`${L.appId}: no está en esta tele`, false); continue; }
      const t0 = Date.now();
      const r = await remote(ip, [launchMsg(url, L)], { waitLaunch: true });
      if (!r.ok) { diag('El mando de la tele no responde: ' + r.why, false); return r; }
      diag(`Abrir con ${L.appId} (${L.type}): la tele contesta «${r.answer}»`, r.answer === '200' ? null : false);
      if (r.answer === '404') continue;
      if (await seen(t0, 20)) { diag('¡La página se ha abierto en la tele!', true); c.browserId = L.appId; remember(L.id); return { ok: true }; }
      diag('…pero la página no ha llegado a cargarse', false);
    }
    // Último recurso: abrir el navegador sin dirección (vuelve a la última página que tuviera abierta)
    for (const id of ids) {
      if (c.launcher === 'rest:' + id) continue;
      const t0 = Date.now(), r = await req('POST', `http://${ip}:${P_INFO}/api/v2/applications/${id}`, 10000);
      diag(`Abrir el navegador ${id} tal cual: ${r.status || 'sin respuesta'}`, r.status === 200 ? null : false);
      if (r.status === 200 && await seen(t0, 16)) { diag('¡La página se ha abierto en la tele!', true); c.browserId = id; remember('rest:' + id); return { ok: true }; }
    }
    return { ok: false, why: 'La tele se enciende pero no abre la página del aviso. Mira abajo «Qué ha pasado» y prueba a abrir la página a mano en la tele una vez.' };
  }

  function wol(mac) {
    if (!MAC_RE.test(String(mac || '').toUpperCase())) return Promise.resolve(false);
    const b = Buffer.alloc(102, 0xff), m = Buffer.from(mac.replace(/:/g, ''), 'hex');
    for (let i = 0; i < 16; i++) m.copy(b, 6 + i * 6);
    return new Promise(resolve => {
      const s = dgram.createSocket('udp4');
      s.on('error', () => { try { s.close(); } catch (e) {} resolve(false); });
      s.bind(() => {
        s.setBroadcast(true);
        let n = 0; const go = () => { s.send(b, 9, '255.255.255.255', () => { if (++n < 4) setTimeout(go, 250); else { s.close(); resolve(true); } }); };
        go();
      });
    });
  }
  async function turnOn() {
    const c = cfg(); if (!c) return false;
    if (await power(c.ip) === 'on') return true;
    await wol(c.mac);
    for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 1000)); if (await power(c.ip) === 'on') return true; if (i === 6) await wol(c.mac); }
    // En espera de red (sin Wake-on-LAN) a veces basta con la tecla de encender
    if (await info(c.ip)) { await remote(c.ip, [keyMsg('KEY_POWER')]); await new Promise(r => setTimeout(r, 3000)); return (await power(c.ip)) === 'on'; }
    return false;
  }
  async function turnOff() { const c = cfg(); if (c && await power(c.ip) === 'on') await remote(c.ip, [keyMsg('KEY_POWER')]); }

  // Buscar teles Samsung: preguntas SSDP + el puerto 8001 de cada una
  function scan() {
    if (live.scanning) return;
    live.scanning = true; live.error = ''; live.found = []; onChange();
    const ips = new Set(), s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const q = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: urn:samsung.com:device:RemoteControlReceiver:1\r\n\r\n');
    const q2 = Buffer.from(q.toString().replace('urn:samsung.com:device:RemoteControlReceiver:1', 'urn:dial-multiscreen-org:service:dial:1'));
    s.on('message', (msg, r) => ips.add(r.address)); // se filtra después preguntando a cada una
    s.on('error', () => {});
    s.bind(() => { try { s.send(q, 1900, '239.255.255.250'); s.send(q2, 1900, '239.255.255.250'); setTimeout(() => { try { s.send(q, 1900, '239.255.255.250'); } catch (e) {} }, 800); } catch (e) {} });
    if (process.env.FC_TV_SCAN) process.env.FC_TV_SCAN.split(',').forEach(ip => ips.add(ip));
    setTimeout(async () => {
      try { s.close(); } catch (e) {}
      const out = [];
      for (const ip of [...ips].slice(0, 30)) {
        const i = await info(ip);
        if (!i || !i.device) continue;
        const d = i.device;
        if (!/samsung|tizen/i.test(JSON.stringify(i))) continue;
        out.push({ ip, name: String(d.name || i.name || 'Tele Samsung').replace(/^\[TV\]\s*/, '').slice(0, 40), model: String(d.modelName || d.model || '').slice(0, 30), mac: String(d.wifiMac || d.mac || '').toUpperCase(), power: d.PowerState || 'on' });
      }
      live.found = out; live.scanning = false;
      if (!out.length) live.error = 'No encuentro ninguna tele Samsung. Tiene que estar encendida y en la misma WiFi. También puedes escribir su IP.';
      onChange();
    }, 3500);
  }

  async function pair(ip, name) {
    ip = String(ip || '').trim(); if (!IP_RE.test(ip) || live.busy) return;
    live.busy = 'pairing'; live.error = ''; onChange();
    const i = await info(ip);
    if (!i) { live.busy = ''; live.error = 'No contesta ninguna tele en ' + ip + '. ¿Está encendida?'; return onChange(); }
    const d = i.device || {};
    store.secrets.tvAuth = ''; // permiso nuevo para esta tele
    const r = await remote(ip, [], { wantToken: true, timeout: 35000 });
    live.busy = '';
    if (!r.ok) { live.error = r.why; return onChange(); }
    S().settings.tv = Object.assign({ mode: 'all', autoOff: true, showSec: 60 }, cfg() || {}, { ip, name: String(name || d.name || 'Tele').replace(/^\[TV\]\s*/, '').slice(0, 40), model: String(d.modelName || '').slice(0, 30), mac: String(d.wifiMac || '').toUpperCase() });
    store.save(); live.found = []; live.power = 'on';
    log('tele emparejada'); onChange(true);
  }
  function forget() { delete S().settings.tv; store.secrets.tvAuth = ''; store.save(); live.current = null; onChange(true); }

  // Enseña un aviso en la tele y luego la deja como estaba
  async function show(a, { force = false } = {}) {
    const c = cfg(); if (!c || !c.ip) return;
    const mode = c.mode || 'all';
    if (!force && (mode === 'off' || (mode === 'ask' && !a.tv))) return;
    const my = ++job;
    live.diag = [];
    live.current = { a, until: Date.now() + (c.showSec || 60) * 1000 }; live.busy = 'showing'; onChange();
    const was = await power(c.ip);
    if (live.current && live.current.a === a) live.current.was = was;
    let ok = was === 'on' || await turnOn();
    if (!ok) { live.error = 'No he podido encender la tele. Activa «Encender con el móvil» en sus ajustes de red.'; live.busy = ''; live.current = null; return onChange(); }
    if (my !== job) return;
    await new Promise(r => setTimeout(r, was === 'on' ? 0 : 2500)); // que termine de arrancar
    // Si la página ya está abierta en la tele, enseña el aviso sola
    const already = Date.now() - seenAt < 5000;
    if (already) diag('La página ya estaba abierta en la tele: el aviso sale directamente', true);
    const r = already ? { ok: true } : await openPage(c.ip, pageUrl() + '&a=' + encodeURIComponent(a.id), a.id);
    if (!r.ok) { live.error = r.why; live.busy = ''; onChange(); }
    else { live.error = ''; live.power = 'on'; onChange(); }
    const ms = (c.showSec || 60) * 1000;
    setTimeout(() => finish(my, already ? 'keep' : was), ms);
  }
  async function finish(my, was) {
    if (my !== job) return; // llegó otro aviso: manda el nuevo
    live.current = null; live.busy = ''; onChange();
    const c = cfg(); if (!c || was === 'keep') return; // la dejasteis abierta a propósito
    if (was !== 'on' && c.autoOff !== false) { await turnOff(); live.power = 'standby'; }
    else await remote(c.ip, [keyMsg('KEY_EXIT')]); // cierra el navegador y vuelve a lo que estuviera viendo
    onChange(); setTimeout(refresh, 4000);
  }
  function dismiss(annId) { const cur = live.current; if (cur && cur.a.id === annId) { const my = job; cur.until = Date.now() + 1500; setTimeout(() => finish(my, cur.was || 'on'), 1500); } }

  async function refresh() { const c = cfg(); if (!c) return; const p = await power(c.ip); if (p !== live.power) { live.power = p; onChange(); } }
  setTimeout(refresh, 5000); const iv = setInterval(refresh, 60e3); if (iv.unref) iv.unref();

  return {
    snapshot, scan, pair, forget, show, dismiss, key, pageUrl, markSeen, short,
    current: () => live.current,
    test: () => { return show({ id: 'test-' + Date.now(), emoji: '📺', text: '¡Hola desde el calendario!', from: '', ts: Date.now(), answers: {}, tv: true }, { force: true }); },
    on: async () => { live.busy = 'on'; onChange(); const ok = await turnOn(); live.busy = ''; live.power = ok ? 'on' : live.power; if (!ok) live.error = 'No he podido encenderla. Activa «Encender con el móvil» en sus ajustes de red.'; onChange(); },
    off: async () => { await turnOff(); live.power = 'standby'; onChange(); },
    set: patch => { const c = cfg(); if (!c) return; if ('openMode' in patch) c.openMode = patch.openMode === 'open' ? 'open' : 'auto';
      if ('forgetLauncher' in patch) delete c.launcher;
      if ('host' in patch) { const h = String(patch.host || '').trim(); if (!h) delete c.host; else if (IP_RE.test(h)) c.host = h; }
      for (const k of ['mode', 'autoOff', 'showSec']) if (k in patch) c[k] = k === 'showSec' ? Math.max(10, Math.min(1800, +patch[k] || 60)) : k === 'autoOff' ? !!patch[k] : ['all', 'ask', 'off'].includes(patch[k]) ? patch[k] : c[k]; store.save(); onChange(true); },
    onChange: fn => { onChange = fn; }
  };
}

module.exports = { createTv, lanIp };

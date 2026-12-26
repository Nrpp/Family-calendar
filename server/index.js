'use strict';
// Servidor del Calendario Familiar Liquid Glass.
// - Sirve la pantalla (/display) para la Raspberry Pi y el mando (/remote) para los móviles.
// - Sincroniza todo en tiempo real por WebSocket.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode-svg');
const store = require('./store');
const usb = require('./usbphotos');
const resizer = require('./resize').createResizer({ dataDir: store.DATA_DIR, log: m => console.log('   ' + m) });
// Ruta en disco de una foto de la lista («usb/…» o un archivo de data/photos)
function photoPath(file) { return String(file).startsWith('usb/') ? usb.resolve(String(file).slice(4)) : path.join(store.PHOTO_DIR, path.basename(String(file))); }
let warmW = 1920, warmT = 0;
function warmPhotos(delay = 20e3) {
  clearTimeout(warmT);
  warmT = setTimeout(() => resizer.warm(store.publicCol('photos').map(p => photoPath(p.file)).filter(Boolean), warmW).catch(() => {}), delay);
}
store.extra.usbPhotos = () => usb.list();
store.extra.photoFiles = () => new Set(usb.list().map(p => p.file));
const ics = require('./ics');

const PORT = parseInt(process.env.PORT || '3000', 10);
const PUBLIC = path.join(__dirname, '..', 'public');
// Versión de la app: cambia cuando cambia cualquier archivo de public/. Va en las direcciones de los
// .js/.css para que ni Cloudflare ni el móvil sirvan copias viejas, y los clientes se recargan solos al cambiar.
function computeVersion() {
  const h = crypto.createHash('sha1');
  (function walk(d) {
    for (const n of fs.readdirSync(d).sort()) {
      const f = path.join(d, n), st = fs.statSync(f);
      if (st.isDirectory()) walk(f); else h.update(n + ':' + st.size + ':' + st.mtimeMs);
    }
  })(PUBLIC);
  return h.digest('hex').slice(0, 10);
}
const APP_VERSION = computeVersion();
const NO_STORE = { 'Cache-Control': 'no-store, max-age=0', 'CDN-Cache-Control': 'no-store', 'Cloudflare-CDN-Cache-Control': 'no-store' };

store.load();
const S = () => store.state;

// ---------------------------------------------------------------- utilidades
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2'
};

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }
  return out;
}

const loopback = a => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
// ¿Llega desde Internet a través de un túnel o proxy (Cloudflare Tunnel, nginx…)?
function viaProxy(req) {
  const h = req.headers;
  return !!(h['x-forwarded-for'] || h['cf-connecting-ip'] || h['cf-ray'] || h['x-real-ip'] || h['forwarded']);
}
// IP real del cliente (las cabeceras solo se creen si la conexión viene del propio equipo, que es el túnel)
function clientIp(req) {
  const a = req.socket.remoteAddress || '';
  if (loopback(a) && viaProxy(req)) return String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.headers['x-real-ip'] || a).trim();
  return a;
}
// ¿Es un móvil de la WiFi de casa? (no pasa por un proxy y la dirección es privada)
function isLan(req) {
  if (viaProxy(req)) return false;
  const a = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return loopback(a) || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|fe80:|fc|fd)/i.test(a);
}
const https = req => req.headers['x-forwarded-proto'] === 'https' || /https/.test(String(req.headers['cf-visitor'] || ''));
function isLocal(req) {
  const a = req.socket.remoteAddress || '';
  if (!(a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1')) return false;
  // Lo que llega a través de un proxy o túnel (Cloudflare Tunnel, nginx…) también entra por
  // 127.0.0.1, pero viene de fuera: no es la pantalla y tiene que dar el PIN.
  const h = req.headers;
  if (h['x-forwarded-for'] || h['cf-connecting-ip'] || h['cf-ray'] || h['x-real-ip'] || h['forwarded']) return false;
  const host = String(h.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '';
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function tokenOf(req, url) {
  return url.searchParams.get('token') || parseCookies(req).fc_token || (req.headers.authorization || '').replace(/^Bearer /, '');
}

// PIN de perfil (cifrado con sal; nunca sale del servidor)
const pinFails = new Map();
function hashPin(pin) { const salt = crypto.randomBytes(12).toString('hex'); return { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') }; }
function checkPin(rec, pin) { if (!rec || !/^\d{4,8}$/.test(String(pin || ''))) return false; const h = crypto.scryptSync(String(pin), rec.salt, 32); return crypto.timingSafeEqual(h, Buffer.from(rec.hash, 'hex')); }
function FC_ymd() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function FC_familyTitle() { const st = S().settings || {}; const sur = String(st.familySurname || '').trim(); return sur ? 'Familia ' + sur : (st.familyName || 'Familia'); }
function isAuthed(req, url) {
  if (isLocal(req)) return true;
  // «Pedir PIN» apagado solo vale en la WiFi de casa: desde Internet siempre hace falta un móvil emparejado
  if (!S().settings.requirePin && isLan(req)) return true;
  const t = tokenOf(req, url);
  return !!(t && store.secrets.tokens[t]);
}

function send(res, code, body, type = 'application/json', extra = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, extra));
  res.end(data);
}

function readBody(req, limit = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function qrSvg(text) {
  return new QRCode({ content: text, padding: 2, width: 256, height: 256, color: '#0b1020', background: '#ffffff', ecl: 'M', join: true }).svg();
}

function remoteUrl() {
  const ip = lanAddresses()[0] || os.hostname() + '.local';
  return `http://${ip}${PORT === 80 ? '' : ':' + PORT}/remote/`;
}

// ---------------------------------------------------------------- tiempo (Open-Meteo, sin API key)
let weather = null;
const { createNotifier } = require('./notify');
const notifier = createNotifier({ store, getWeather: () => weather, onAlert: a => broadcast(Object.assign({ t: 'alert' }, a)) });
async function refreshWeather() {
  const loc = S().settings.location || {};
  if (typeof loc.lat !== 'number') return;
  const q = new URLSearchParams({
    latitude: loc.lat, longitude: loc.lon, timezone: 'auto', forecast_days: '7',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,precipitation',
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max'
  });
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?' + q, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    weather = Object.assign(await r.json(), { fetched: Date.now(), place: loc.name });
    broadcast({ t: 'weather', weather });
  } catch (e) {
    console.warn('[tiempo] No se pudo actualizar:', e.message);
  }
}

// ---------------------------------------------------------------- calendarios externos
// ---------------------------------------------------------------- escribir en Google Calendar
const { createGcal } = require('./gcal');
const gcal = createGcal({ store });
// Cambios hechos desde la app que el ICS de Google aún no refleja (tarda unos minutos): uid -> { ev | deleted, until }
const pendingExt = new Map();
function publishGcalStatus() {
  const stt = gcal.status(S().settings.icsFeeds || []);
  if (JSON.stringify(stt) !== JSON.stringify(S().settings.gcalStatus || {})) { S().settings.gcalStatus = stt; store.save(); broadcastCol('settings'); }
}
function extFromApp(feed, ev, uid) {
  return { id: 'ics-' + feed.id + '-' + uid, title: (ev.emoji ? ev.emoji + ' ' : '') + ev.title, start: ev.start, end: ev.end || '', allDay: !!ev.allDay, location: ev.location || '', notes: ev.notes || '',
    memberIds: feed.memberId ? [feed.memberId] : (ev.memberIds || []), type: feed.type || ev.type || undefined, repeat: ev.repeat || { freq: 'none' }, exdates: [],
    external: feed.name || 'ICS', feedId: feed.id, uid, readonly: true, pending: true };
}
function applyPending(list) {
  const now = Date.now();
  for (const [uid, p] of pendingExt) if (p.until < now) pendingExt.delete(uid);
  const fetched = new Set(list.map(e => e.uid));
  let out = list.filter(e => { const p = pendingExt.get(e.uid); return !(p && p.deleted); });
  for (const [uid, p] of pendingExt) {
    if (p.deleted) continue;
    if (fetched.has(uid)) { pendingExt.delete(uid); continue; } // Google ya lo tiene: fuera el provisional
    out.push(p.ev);
  }
  return out;
}

async function refreshIcs() {
  const feeds = S().settings.icsFeeds || [];
  let evs = feeds.length ? await ics.fetchFeeds(feeds) : [];
  // Calendarios de festivos: fuera las «celebraciones» (San Valentín, cambio de hora…) si así se pide
  const KEEP = /constituci|todos los santos|jueves santo|inmaculada|asunci|hispanidad|navidad|año nuevo|epifan|reyes/i;
  const feedOf = new Map(feeds.map(f => [f.id, f]));
  evs = evs.filter(e => { const f = feedOf.get(e.feedId); return !(f && f.type === 'festivo' && f.onlyHolidays !== false && /^\s*Celebraci[oó]n/i.test(e.notes || '') && !KEEP.test(e.title || '')); })
    .map(e => { const f = feedOf.get(e.feedId); return f && f.type === 'festivo' && /^\s*(Día festivo|Celebración)/i.test(e.notes || '') ? Object.assign({}, e, { notes: '' }) : e; });
  S().extEvents = applyPending(evs);
  store.save();
  broadcastCol('extEvents');
  publishGcalStatus();
}
function refreshExtSoon() {
  S().extEvents = applyPending((S().extEvents || []).filter(e => !e.pending));
  broadcastCol('extEvents');
  clearTimeout(refreshExtSoon.t); // comprobaciones seguidas hasta que el ICS de Google lo refleje
  refreshExtSoon.t = setTimeout(function loop(i = 0) { refreshIcs().catch(() => {}); if (pendingExt.size && i < 4) refreshExtSoon.t = setTimeout(() => loop(i + 1), [40e3, 60e3, 180e3, 300e3][i]); }, 20e3);
}

// ---------------------------------------------------------------- HTTP
const failed = new Map(); // intentos de PIN fallidos por IP
const outsideFails = { n: 0, t: Date.now() };
const handoffs = new Map(); // códigos para activar fuera de casa un móvil emparejado en casa

// ---------------------------------------------------------------- móviles y registro de accesos
// Los móviles se identifican por un resumen del token (el token en sí nunca sale del servidor).
const devId = t => crypto.createHash('sha256').update(String(t)).digest('hex').slice(0, 12);
const shortUa = req => String(req.headers['user-agent'] || '').slice(0, 160);
const recentAudit = new Map(); // evita repetir el mismo aviso muchas veces seguidas
function audit(type, req, extra = {}, every = 0) {
  const ip = clientIp(req);
  if (every) {
    const k = type + '|' + ip + '|' + (extra.dev || '');
    if (Date.now() - (recentAudit.get(k) || 0) < every) return;
    recentAudit.set(k, Date.now());
    if (recentAudit.size > 2000) recentAudit.clear();
  }
  const log = store.secrets.log = store.secrets.log || [];
  const tok = extra.dev && Object.entries(store.secrets.tokens).find(([t]) => devId(t) === extra.dev);
  log.push(Object.assign({ ts: Date.now(), type, ip, outside: viaProxy(req), ua: shortUa(req), member: tok ? tok[1].member : undefined }, extra));
  if (log.length > 400) log.splice(0, log.length - 400);
  store.save();
}
// Apunta cuándo y desde dónde se usó cada móvil por última vez (sin escribir en la SD a cada momento)
function touch(token, req) {
  const meta = store.secrets.tokens[token]; if (!meta) return;
  const ip = clientIp(req), out = viaProxy(req);
  const changed = meta.lastIp !== ip || !!meta.lastOutside !== out;
  if (!changed && Date.now() - (meta.lastSeen || 0) < 10 * 60e3) return;
  meta.lastSeen = Date.now(); meta.lastIp = ip; meta.lastOutside = out || undefined; meta.ua = shortUa(req) || meta.ua;
  store.save();
}
function kickToken(token) {
  for (const c of wss.clients) if (c.token === token) { try { c.close(4001, 'revocado'); } catch (e) {} }
}

function issueToken(req, res, how, member) {
  const token = crypto.randomBytes(18).toString('base64url');
  store.secrets.tokens[token] = { member: member || undefined, created: Date.now(), ua: shortUa(req), outside: viaProxy(req) || undefined, lastSeen: Date.now(), lastIp: clientIp(req), lastOutside: viaProxy(req) || undefined };
  audit(how || 'paired', req, { dev: devId(token) });
  store.save();
  return send(res, 200, { token }, 'application/json', { 'Set-Cookie': `fc_token=${token}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${https(req) ? '; Secure' : ''}` });
} // fallos desde Internet, entre todas las IP

async function handleApi(req, res, url) {
  const p = url.pathname;
  const st = S();

  if (p === '/api/login' && req.method === 'POST') {
    const ip = clientIp(req), lan = isLan(req);
    const f = failed.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - f.t > 5 * 60e3) { f.n = 0; f.t = Date.now(); }
    if (f.n >= (lan ? 15 : 6)) { audit('locked', req, {}, 5 * 60e3); return send(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' }); }
    // Desde Internet, además, un límite común para todos: frena a quien pruebe desde muchas IP
    if (!lan) {
      if (Date.now() - outsideFails.t > 15 * 60e3) { outsideFails.n = 0; outsideFails.t = Date.now(); }
      if (outsideFails.n >= 30) return audit('locked', req, {}, 5 * 60e3), send(res, 429, { error: 'Demasiados intentos desde fuera de casa. Prueba dentro de un rato.' });
    }
    // Por defecto, los móviles nuevos solo se emparejan en la WiFi de casa. Se responde antes de mirar
    // el PIN: desde fuera no se puede ni probar.
    if (!lan && !st.settings.allowRemotePairing) {
      audit('outside-refused', req, {}, 10 * 60e3);
      return send(res, 403, { error: 'Desde fuera de casa no se pueden emparejar móviles nuevos. Conéctate a la WiFi de casa, mete el PIN y después funcionará también fuera.', code: 'home-only' });
    }
    const body = await readBody(req).catch(() => ({}));
    if (String(body.pin || '') !== String(st.settings.pin)) { if (!lan || String(body.pin || '').length >= String(st.settings.pin).length) audit('pin-fail', req); f.n++; failed.set(ip, f); if (!lan) outsideFails.n++; return send(res, 401, { error: 'PIN incorrecto' }); }
    if (!lan && String(st.settings.pin).length < 6) {
      return send(res, 403, { error: 'Para usar el mando fuera de casa, el PIN tiene que tener 6 cifras o más. Cámbialo en Más → Ajustes estando en la WiFi de casa.' });
    }
    failed.delete(ip);
    return issueToken(req, res, 'paired');
  }

  // Paso de un móvil ya emparejado en casa a la dirección de Internet: código de un solo uso, 10 minutos
  if (p === '/api/handoff' && req.method === 'POST') {
    const ip = clientIp(req), f = failed.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - f.t > 5 * 60e3) { f.n = 0; f.t = Date.now(); }
    if (f.n >= 10) return send(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
    const body = await readBody(req).catch(() => ({}));
    const h = handoffs.get(String(body.code || ''));
    if (!h || h.exp < Date.now()) { audit('handoff-fail', req); f.n++; failed.set(ip, f); return send(res, 401, { error: 'El enlace ha caducado. Vuelve a pulsarlo desde casa.' }); }
    handoffs.delete(String(body.code));
    return issueToken(req, res, 'handoff', h.member);
  }

  if (p === '/api/version') return send(res, 200, { v: APP_VERSION }, undefined, NO_STORE);
  // La página de la tele: solo en casa y con su clave (la tele no tiene PIN ni móvil emparejado)
  if (p === '/api/tv/state') {
    if (viaProxy(req) || url.searchParams.get('k') !== tv.key()) return send(res, 404, { error: 'No encontrado' });
    tv.markSeen(String(url.searchParams.get('a') || '').slice(0, 40)); // la página está abierta en la tele
    const cur = tv.current(), a = cur && (announcements.find(x => x.id === cur.a.id) || cur.a);
    const ms = (S().members || []).map(m => ({ id: m.id, name: m.name, emoji: m.emoji, color: m.color, photo: m.photo || '' }));
    return send(res, 200, { a: a || null, until: cur ? cur.until : 0, family: FC_familyTitle(), members: ms, serverTime: Date.now() });
  }
  // «Parar el aviso» desde la notificación (el móvil puede estar bloqueado: vale la clave de esa llegada)
  if (p === '/api/greet/stop' && req.method === 'POST') {
    const k = url.searchParams.get('k') || '';
    if (!(greetStops.get(k) > Date.now())) return send(res, 404, { error: 'Ya no hay saludo' });
    broadcast({ t: 'greetStop' });
    return send(res, 200, { ok: true });
  }
  if (p === '/api/session') return send(res, 200, { ok: isAuthed(req, url), local: isLocal(req), lan: isLan(req), pairOutside: !!S().settings.allowRemotePairing });

  if (!isAuthed(req, url)) return send(res, 401, { error: 'No autorizado' });
  { const t = tokenOf(req, url); if (store.secrets.tokens[t]) touch(t, req); }
  // Copia de seguridad: todo menos el PIN y las claves
  if (p === '/api/backup' && req.method === 'GET') {
    const out = JSON.parse(JSON.stringify(store.state));
    if (out.settings) { delete out.settings.pin; delete out.settings.wifi; delete out.settings.publicUrl; }
    audit('backup', req);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="calendario-familiar-${FC_ymd()}.json"`, 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(out, null, 1));
  }

  // Desde Internet solo se ofrece el mando: nada que sea propio de la pantalla
  if (viaProxy(req) && (p === '/api/pairqr' || p === '/api/voiceqr' || p === '/api/wifiqr' || p === '/api/export' || p === '/api/import')) return send(res, 403, { error: 'Solo desde casa' });
  if (p === '/api/devices') {
    const mine = tokenOf(req, url);
    const devices = Object.entries(store.secrets.tokens).map(([t, m]) => ({
      id: devId(t), created: m.created, lastSeen: m.lastSeen, lastIp: m.lastIp, outside: !!m.lastOutside, everOutside: !!(m.outside || m.lastOutside),
      ua: m.ua, member: m.member, current: t === mine, online: [...wss.clients].some(c => c.token === t)
    })).sort((a, b) => (b.lastSeen || b.created) - (a.lastSeen || a.created));
    return send(res, 200, { devices, log: (store.secrets.log || []).slice(-150).reverse() });
  }
  // PIN de perfil: elegir un perfil con PIN pide ese PIN; se recuerda en ese móvil hasta cambiar de persona
  if (p === '/api/profile/unlock' && req.method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const ip = clientIp(req), f = pinFails.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - f.t > 10 * 60e3) { f.n = 0; f.t = Date.now(); }
    if (f.n >= 6) return send(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
    const id = String(body.member || ''), rec = (store.secrets.memberPins || {})[id];
    if (rec && !checkPin(rec, body.pin)) { f.n++; pinFails.set(ip, f); audit('profile-pin-fail', req, { member: id }); return send(res, 401, { error: 'PIN incorrecto' }); }
    pinFails.delete(ip);
    const meta = store.secrets.tokens[tokenOf(req, url)];
    if (meta) { meta.meOk = id; store.save(); }
    return send(res, 200, { ok: true });
  }
  if (p === '/api/profile/pin' && req.method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const id = String(body.member || ''), pins = store.secrets.memberPins = store.secrets.memberPins || {}, meta = store.secrets.tokens[tokenOf(req, url)];
    if (!(S().members || []).some(m => m.id === id)) return send(res, 404, { error: 'No existe' });
    // Para cambiarlo o quitarlo: el PIN actual o el PIN de la familia (por si se olvida)
    if (pins[id] && !checkPin(pins[id], body.old) && String(body.old || '') !== String(S().settings.pin)) return send(res, 401, { error: 'El PIN actual no es correcto' });
    if (!pins[id] && meta && meta.member && meta.member !== id) return send(res, 403, { error: 'Solo puedes poner PIN a tu perfil' });
    if (body.remove) { delete pins[id]; audit('profile-pin-removed', req, { member: id }); }
    else {
      const pin = String(body.pin || '');
      if (!/^\d{4,8}$/.test(pin)) return send(res, 400, { error: 'El PIN tiene que ser de 4 a 8 números' });
      pins[id] = hashPin(pin); audit('profile-pin-set', req, { member: id });
      if (meta) meta.meOk = id;
    }
    store.saveNow(); broadcastCol('members');
    return send(res, 200, { ok: true });
  }
  if (p === '/api/devices/me' && req.method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const tk = tokenOf(req, url), meta = store.secrets.tokens[tk];
    const want = String(body.member || '');
    if (meta && want && (store.secrets.memberPins || {})[want] && meta.meOk !== want) return send(res, 403, { error: 'Ese perfil tiene PIN', locked: true });
    if (meta && meta.meOk && meta.meOk !== want) delete meta.meOk; // al cambiar de persona se vuelve a pedir
    if (meta && meta.member !== body.member) { meta.member = String(body.member || '').slice(0, 40) || undefined; store.save(); }
    if (meta) notifier.setMember(devId(tk), meta.member);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/devices/revoke' && req.method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const t = Object.keys(store.secrets.tokens).find(k => devId(k) === body.id);
    if (!t) return send(res, 404, { error: 'Ese móvil ya no está' });
    const m = store.secrets.tokens[t];
    delete store.secrets.tokens[t];
    notifier.removeDevice(devId(t));
    audit('revoked', req, { target: devId(t), targetMember: m.member, targetUa: m.ua });
    kickToken(t);
    return send(res, 200, { ok: true });
  }
  // ---- calendario para suscribirse y datos de ejemplo
  if (p === '/api/calfeed') {
    if (req.method === 'POST') { store.secrets.calToken = ''; calToken(); audit('calfeed-rotated', req); }
    return send(res, 200, { token: calToken(), publicUrl: S().settings.publicUrl || '' });
  }
  if (p === '/api/gcal/script' && req.method === 'POST') return send(res, 200, { script: gcal.script() });
  if (p === '/api/gcal/connect' && req.method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    try { const r = await gcal.connect(body.url); publishGcalStatus(); audit('google-connected', req); return send(res, 200, { ok: true, calendars: r.calendars.map(c => c.name) }); }
    catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === '/api/gcal/disconnect' && req.method === 'POST') { gcal.disconnect(); publishGcalStatus(); return send(res, 200, { ok: true }); }
  if (p === '/api/gcal/refresh' && req.method === 'POST') { await gcal.refreshList(); publishGcalStatus(); return send(res, 200, S().settings.gcalStatus); }
  if (p === '/api/demo') return send(res, 200, { items: demoItems(), names: DEMO_NAMES });
  if (p === '/api/demo/remove' && req.method === 'POST') {
    const items = demoItems(); let n = 0;
    for (const col of Object.keys(items)) {
      const ids = new Set(items[col].map(x => x.id));
      S()[col] = S()[col].filter(x => !ids.has(x.id)); n += ids.size;
      broadcastCol(col);
    }
    store.save();
    return send(res, 200, { removed: n });
  }
  // ---- notificaciones push
  if (p.startsWith('/api/push/') && req.method === 'POST') {
    const body = await readBody(req).catch(() => ({}));
    const tk = tokenOf(req, url), meta = store.secrets.tokens[tk];
    if (!meta) return send(res, 403, { error: 'Empareja antes este móvil' });
    const dev = devId(tk);
    if (p === '/api/push/status') {
      const s = store.secrets.push && store.secrets.push.find(x => x.endpoint === body.endpoint);
      return send(res, 200, { key: notifier.publicKey(), subscribed: !!s, prefs: s ? s.prefs : notifier.DEFAULT_PREFS });
    }
    if (p === '/api/push/subscribe') {
      try { notifier.subscribe(body.sub, { dev, member: meta.member, ua: shortUa(req), prefs: body.prefs }); }
      catch (e) { return send(res, 400, { error: e.message }); }
      audit('push-on', req, { dev });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/push/prefs') {
      const s = store.secrets.push && store.secrets.push.find(x => x.endpoint === body.endpoint && x.dev === dev);
      if (!s) return send(res, 404, { error: 'Activa antes los avisos' });
      s.prefs = notifier.cleanPrefs(body.prefs || {}); store.save();
      return send(res, 200, { ok: true, prefs: s.prefs });
    }
    if (p === '/api/push/unsubscribe') { notifier.unsubscribe(String(body.endpoint || '')); return send(res, 200, { ok: true }); }
    if (p === '/api/push/test') { const n = await notifier.test(dev); return send(res, 200, { sent: n }); }
    return send(res, 404, { error: 'No encontrado' });
  }
  if (p === '/api/handoff/new' && req.method === 'POST') {
    // Solo desde un móvil ya emparejado y conectado a la WiFi de casa
    if (!isLan(req)) return send(res, 403, { error: 'Hazlo conectado a la WiFi de casa' });
    const base = String(st.settings.publicUrl || '').replace(/\/+$/, '');
    if (!/^https:\/\/[^/]+$/.test(base)) return send(res, 400, { error: 'Escribe antes la dirección de Internet (https://…)' });
    const code = crypto.randomBytes(24).toString('base64url');
    for (const [k, v] of handoffs) if (v.exp < Date.now()) handoffs.delete(k);
    const from = store.secrets.tokens[tokenOf(req, url)];
    handoffs.set(code, { exp: Date.now() + 10 * 60e3, member: from && from.member });
    return send(res, 200, { url: base + '/remote/#pair=' + code });
  }
  if (p === '/api/info') {
    return send(res, 200, { remoteUrl: remoteUrl(), addresses: lanAddresses(), hostname: os.hostname(), port: PORT, version: require('../package.json').version });
  }
  if (p === '/api/voice-press') {
    // TRIGGERcmd (o cualquier programa de la propia Raspberry) ejecuta una orden de «Control por voz»
    if (!isLocal(req)) return send(res, 404, { error: 'No encontrado' });
    const b = voice.buttons().find(x => x.id === url.searchParams.get('id'));
    if (!b) return send(res, 404, { error: 'Esa orden ya no existe' });
    voice.run(b, 'Google Home');
    return send(res, 200, { ok: true, said: voice.describe(b) });
  }
  if (p === '/api/voice-sync') {
    if (!isLocal(req)) return send(res, 404, { error: 'No encontrado' });
    return triggercmd.sync(voice.buttons()).then(s => { voice.publish(); send(res, 200, s); }, e => send(res, 500, { error: e.message }));
  }
  if (p === '/api/perf') {
    // Lo lee kiosk.sh para abrir el navegador en modo ligero
    if (!isLocal(req)) return send(res, 404, { error: 'No encontrado' });
    return send(res, 200, S().settings.perf ? '1' : '0', 'text/plain');
  }
  if (p === '/api/display-alive') {
    if (!isLocal(req)) return send(res, 404, { error: 'No encontrado' });
    const age = Math.round((Date.now() - (displayAlive || BOOT)) / 1000);
    return send(res, 200, String(age), 'text/plain');
  }
  if (p === '/api/voiceqr') {
    // QR de Matter para añadir la Raspberry en la app Google Home (solo desde casa)
    const q = voice.snapshot().qr;
    return q ? send(res, 200, qrSvg(q), 'image/svg+xml') : send(res, 404, { error: 'Google Home no está activado' });
  }
  if (p === '/api/pairqr') {
    // Escanear este QR abre el mando ya emparejado (lleva el PIN). Solo se muestra en la pantalla.
    return send(res, 200, qrSvg(remoteUrl() + '?pin=' + encodeURIComponent(st.settings.pin)), 'image/svg+xml');
  }
  if (p === '/api/wifiqr') {
    const w = st.settings.wifi || {};
    const esc = s => String(s || '').replace(/([\\;,:"])/g, '\\$1');
    if (!w.ssid) return send(res, 404, { error: 'Sin WiFi configurada' });
    return send(res, 200, qrSvg(`WIFI:T:${w.enc || 'WPA'};S:${esc(w.ssid)};P:${esc(w.pass)};;`), 'image/svg+xml');
  }
  if (p === '/api/weather') {
    if (!weather || Date.now() - weather.fetched > 30 * 60e3) await refreshWeather();
    return send(res, 200, weather || {});
  }
  if (p === '/api/geocode') {
    try {
      const q = new URLSearchParams({ name: url.searchParams.get('q') || '', count: '6', language: 'es', format: 'json' });
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + q, { signal: AbortSignal.timeout(10000) });
      return send(res, 200, await r.json());
    } catch (e) { return send(res, 502, { error: e.message }); }
  }
  if (p === '/api/photo' && req.method === 'POST') {
    const body = await readBody(req).catch(() => null);
    const m = body && typeof body.data === 'string' && body.data.match(/^data:image\/(jpeg|png|webp);base64,(.+)$/);
    if (!m) return send(res, 400, { error: 'Imagen no válida' });
    const id = store.uid();
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1], buf = Buffer.from(m[2], 'base64');
    // Con carpeta de USB configurada (y conectada), la foto se guarda ahí; si no, en data/photos
    const rel = usb.saveUpload(buf, ext);
    let file, isUsb = false;
    if (rel) { file = 'usb/' + encodeURIComponent(rel); isUsb = true; }
    else { file = id + '.' + ext; fs.writeFileSync(path.join(store.PHOTO_DIR, file), buf); }
    const pid = isUsb ? usb.idOf(rel) : id;
    store.applyOp({ col: 'photos', op: 'add', item: { id: pid, file, usb: isUsb || undefined, ts: Date.now(), caption: String(body.caption || '').slice(0, 140), by: String(body.by || ''), w: body.w | 0, h: body.h | 0 } });
    broadcastCol('photos');
    return send(res, 200, { id: pid, file });
  }
  if (p === '/api/photofolder') {
    // Estado de la carpeta del USB y carpetas candidatas para elegir desde el móvil
    return send(res, 200, { status: usb.status(), candidates: usb.candidates() });
  }
  if (p === '/api/export') {
    const data = store.publicState();
    data.capsules = st.capsules; // copia completa
    return send(res, 200, JSON.stringify(data, null, 1), 'application/json', { 'Content-Disposition': 'attachment; filename="calendario-familiar-backup.json"' });
  }
  if (p === '/api/import' && req.method === 'POST') {
    const body = await readBody(req).catch(() => null);
    if (!body || typeof body !== 'object') return send(res, 400, { error: 'JSON no válido' });
    for (const k of store.LISTS.concat(store.OBJECTS)) {
      if (k in body && typeof body[k] === 'object' && body[k] !== null) st[k] = body[k];
    }
    store.saveNow();
    for (const k of store.LISTS.concat(store.OBJECTS)) broadcastCol(k);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'No encontrado' });
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  let base = PUBLIC;
  if (p.startsWith('/photos/')) {
    if (!isAuthed(req, url)) return send(res, 401, 'No autorizado', 'text/plain');
    base = store.PHOTO_DIR; p = p.slice('/photos'.length);
    // ?w=1280: copia achicada para la pantalla (si no se puede, la original)
    const w = Number(url.searchParams.get('w'));
    if (w > 0 && !url.searchParams.has('orig')) {
      const src = p.startsWith('/usb/') ? usb.resolve(url.pathname.slice('/photos/usb/'.length)) : path.normalize(path.join(store.PHOTO_DIR, p));
      if (src && (src.startsWith(store.PHOTO_DIR) || p.startsWith('/usb/'))) {
        if (w > 800 && resizer.pick(w) !== warmW) { warmW = resizer.pick(w); warmPhotos(); } // se preparan las del pase (las miniaturas, al pedirlas)
        return resizer.make(src, w).then(out => {
          if (!out) { url.searchParams.set('orig', '1'); return serveStatic(req, res, url); }
          fs.stat(out, (e, st2) => {
            if (e) { url.searchParams.set('orig', '1'); return serveStatic(req, res, url); }
            res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': st2.size, 'Cache-Control': 'public, max-age=604800', 'X-Fc-Resized': '1' });
            fs.createReadStream(out).pipe(res);
          });
        });
      }
    }
    if (p.startsWith('/usb/')) {
      const f = usb.resolve(url.pathname.slice('/photos/usb/'.length));
      if (!f) return send(res, 404, 'No encontrado', 'text/plain');
      return fs.stat(f, (err, stat) => {
        if (err || !stat.isFile()) return send(res, 404, 'No encontrado', 'text/plain');
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'image/jpeg', 'Content-Length': stat.size, 'Cache-Control': 'public, max-age=86400' });
        fs.createReadStream(f).pipe(res);
      });
    }
  }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(base, p));
  if (!file.startsWith(base)) return send(res, 403, 'Prohibido', 'text/plain');
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      if (!path.extname(p)) { res.writeHead(301, { Location: url.pathname + '/' }); return res.end(); }
      return send(res, 404, 'No encontrado', 'text/plain');
    }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    if (base !== store.PHOTO_DIR && ext === '.html') {
      // Las páginas nunca se guardan en caché y enlazan cada archivo con la versión actual
      return fs.readFile(file, 'utf8', (e, txt) => {
        if (e) return send(res, 500, 'Error', 'text/plain');
        const out = txt.replace(/(<(?:script|link)\b[^>]*?\s(?:src|href)=")([^"?#:]+\.(?:js|css|webmanifest))"/g, `$1$2?v=${APP_VERSION}"`)
          .replace('<head>', `<head>\n  <meta name="fc-version" content="${APP_VERSION}">`);
        res.writeHead(200, Object.assign({ 'Content-Type': type }, NO_STORE));
        res.end(out);
      });
    }
    let headers;
    if (base === store.PHOTO_DIR || url.searchParams.get('v') === APP_VERSION) headers = { 'Cache-Control': 'public, max-age=31536000, immutable' };
    else headers = Object.assign({}, NO_STORE);
    res.writeHead(200, Object.assign({ 'Content-Type': type, 'Content-Length': stat.size }, headers));
    fs.createReadStream(file).pipe(res);
  });
}

// ---------------------------------------------------------------- calendario para suscribirse (.ics)
const { buildIcs } = require('./calexport');
function calToken() {
  if (!store.secrets.calToken) { store.secrets.calToken = crypto.randomBytes(18).toString('base64url'); store.saveNow(); }
  return store.secrets.calToken;
}
const sameTok = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function serveCal(req, res, url) {
  // /cal/<token>.ics · /cal/<token>/p/<persona>.ics · /cal/<token>/e/<evento>.ics
  const m = url.pathname.match(/^\/cal\/([\w-]{10,})(?:\/(p|e)\/([\w-]{1,40}))?\.ics$/);
  if (!m || !sameTok(m[1], calToken())) return send(res, 404, 'No encontrado', 'text/plain');
  const st = S();
  let body, file = 'calendario-familiar.ics';
  if (m[2] === 'e') {
    const ev = (st.events || []).find(e => e.id === m[3]);
    if (!ev) return send(res, 404, 'No encontrado', 'text/plain');
    body = buildIcs(st, { single: ev, tz: weather && weather.timezone }); file = 'evento.ics';
  } else body = buildIcs(st, { member: m[2] === 'p' ? m[3] : '', tz: weather && weather.timezone });
  res.writeHead(200, Object.assign({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `inline; filename="${file}"` }, NO_STORE));
  res.end(body);
}

// ---------------------------------------------------------------- datos de ejemplo
// Lo que trae un calendario recién instalado. En instalaciones antiguas no estaba marcado,
// así que se reconoce por su contenido exacto (lo que hayas cambiado no se toca).
const DEMO = {
  events: e => e.demo || (e.title === 'Cena familiar' && e.location === 'Casa' && (e.repeat || {}).freq === 'weekly') || (e.title === 'Natación' && e.location === 'Polideportivo' && e.notes === 'Llevar gafas'),
  notes: n => n.demo || /^¡Bienvenidos a vuestro nuevo calendario!/.test(n.text || ''),
  chores: c => c.demo || ((c.title === 'Poner la mesa' || c.title === 'Sacar la basura') && !c.lastDone),
  rewards: r => r.demo || ['Elegir la peli del viernes', '30 min extra de juego'].includes(r.title),
  shopping: s => s.demo || ((s.text === 'Leche' && s.qty === '2' && s.cat === 'lácteos') || (s.text === 'Pan' && s.cat === 'panadería' && !s.qty)),
  routines: r => r.demo || (r.name === 'Rutina de mañana' && (r.steps || []).length === 5 && (r.steps[0] || {}).text === 'Lavarse la cara')
};
const DEMO_NAMES = { events: 'eventos', notes: 'notas', chores: 'tareas', rewards: 'recompensas', shopping: 'cosas de la compra', routines: 'rutinas' };
function demoItems() {
  const out = {};
  for (const [col, test] of Object.entries(DEMO)) {
    const list = (S()[col] || []).filter(x => { try { return test(x); } catch (e) { return false; } });
    if (list.length) out[col] = list.map(x => ({ id: x.id, label: x.title || x.text || x.name || '' }));
  }
  return out;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  try {
    // Se aprende sola la dirección de Internet (la del túnel) para el botón «usar fuera de casa»
    if (viaProxy(req) && https(req) && !S().settings.publicUrl && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(req.headers.host || ''))) {
      S().settings.publicUrl = 'https://' + req.headers.host; store.save(); broadcastCol('settings');
    }
    // Desde Internet solo se ve el mando: la pantalla del calendario queda para casa
    if (viaProxy(req) && (url.pathname === '/display' || url.pathname.startsWith('/display/') || url.pathname === '/tv' || url.pathname.startsWith('/tv/'))) {
      res.writeHead(302, { Location: '/remote/' });
      return res.end();
    }
    if (url.pathname === '/') {
      res.writeHead(302, { Location: isLocal(req) ? '/display/' : '/remote/' });
      return res.end();
    }
    // Dirección corta para abrir la página de la tele a mano (solo dentro de casa)
    if (url.pathname.startsWith('/t/')) {
      if (!isLan(req) || url.pathname.slice(3) !== tv.short()) return send(res, 404, 'No encontrado', 'text/plain');
      res.writeHead(302, { Location: '/tv/?k=' + tv.key() }); return res.end();
    }
    if (url.pathname.startsWith('/cal/')) return serveCal(req, res, url);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'Error interno' });
  }
});

// ---------------------------------------------------------------- WebSocket
const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
const pendingStrokes = new Map();
const announcements = []; // últimos anuncios (para quien se conecte tarde)

function broadcast(msg, except) {
  const data = JSON.stringify(msg);
  for (const c of wss.clients) if (c !== except && c.readyState === 1) c.send(data);
}
function broadcastCol(col) {
  broadcast({ t: 'col', col, value: store.publicCol(col) });
}

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  // Evita que otra web abra la conexión en nombre de un móvil ya emparejado
  const origin = req.headers.origin;
  if (origin) { let oh = ''; try { oh = new URL(origin).host; } catch (e) {} if (oh !== req.headers.host) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return socket.destroy(); } }
  if (url.pathname !== '/ws' || !isAuthed(req, url)) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
  wss.handleUpgrade(req, socket, head, ws => {
    ws.role = url.searchParams.get('role') || (isLocal(req) ? 'display' : 'remote');
    ws.token = tokenOf(req, url) || '';
    ws.req = { headers: req.headers, socket: { remoteAddress: req.socket.remoteAddress } };
    ws.lan = isLan(req);
    if (store.secrets.tokens[ws.token]) {
      touch(ws.token, req);
      if (viaProxy(req)) audit('outside-connect', req, { dev: devId(ws.token) }, 30 * 60e3);
    }
    ws.isAlive = true;
    wss.emit('connection', ws, req);
  });
});

// Última vez que cada persona usó el mando desde la WiFi de casa (cuenta como «en casa»)
const lanSeenAt = {};
function markLan(ws) {
  if (!ws.lan || ws.role !== 'remote') return;
  const meta = store.secrets.tokens[ws.token];
  if (meta && meta.member) lanSeenAt[meta.member] = Date.now();
}
const { createPresence } = require('./presence');
const { createSpeaker } = require('./speaker');
const { createTv } = require('./tv');
const tv = createTv({ store, port: PORT, log: m => console.log(m) });
tv.onChange(cfgChanged => { broadcast({ t: 'tv', s: tv.snapshot() }); if (cfgChanged) broadcastCol('settings'); });
const speaker = createSpeaker({ store, broadcast: m => broadcast(m), broadcastCol: c => broadcastCol(c) });
// Saludo de llegada: notificación en el móvil de quien llega para poder pararlo
const greetStops = new Map(); // clave → caduca
function onArrived(m) {
  const k = crypto.randomBytes(12).toString('base64url');
  greetStops.set(k, Date.now() + 15 * 60e3);
  for (const [x, t] of greetStops) if (t < Date.now()) greetStops.delete(x);
  if ((S().settings.presence || {}).greetPush === false && !m.test) return;
  const guests = new Set((S().guests || []).map(g => g.id));
  notifier.arrived((m.members || []).filter(id => !guests.has(id)), k, { test: !!m.test }).catch(() => {});
  notifier.guestArrived((m.members || []).filter(id => guests.has(id)), k).catch(() => {});
}
const presence = createPresence({ store, broadcast: m => { broadcast(m); if (m.t === 'arrived') onArrived(m); }, lanSeen: id => lanSeenAt[id] || 0, audio: () => speaker.snapshot() });

wss.on('connection', ws => {
  ws.on('pong', () => { ws.isAlive = true; markLan(ws); });
  markLan(ws);
  ws.send(JSON.stringify({
    t: 'hello', v: APP_VERSION, role: ws.role, serverTime: Date.now(), state: store.publicState(), weather, presence: presence.snapshot(), speaker: speaker.snapshot(), tv: tv.snapshot(),
    live: [...pendingStrokes.values()], announcements: announcements.filter(a => Date.now() - a.ts < 10 * 60e3)
  }));
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    markLan(ws);
    try { handleMessage(ws, m); } catch (e) { console.error('[ws]', e); }
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 30000);

const triggercmd = require('./triggercmd').createTriggerCmd({ port: PORT, log: t => console.log('   ' + t) });
const perf = require('./perf').createPerf({ store, log: t => console.log('   ' + t) });
let cloud = null;
const voice = require('./voice').createVoice({ store, dataDir: store.DATA_DIR, broadcast: m => broadcast(m), log: t => console.log('   ' + t), extra: () => ({ tc: triggercmd.state(), cloud: cloud ? cloud.state() : {} }),
  act: { nav: view => broadcast({ t: 'nav', view }), screen: mode => broadcast({ t: 'screen', mode }), announce: m => doAnnounce(m), tv: x => (x === 'off' ? tv.off() : tv.on()),
    // ⭐ Estrellas por voz
    star: (memberId, n, who) => {
      const mm = (S().members || []).find(x => x.id === memberId); if (!mm) return false;
      addPoints(memberId, n, n > 0 ? `⭐ Por voz (${who})` : `Quitada por voz (${who})`);
      store.save(); broadcastCol('pointsLog');
      if (n > 0) broadcast({ t: 'confetti', memberId, text: `⭐ ${n > 1 ? '+' + n + ' estrellas' : '¡Una estrella'} para ${mm.name}${n > 1 ? '' : '!'}` });
      return true;
    } } });
// Google Home propio (Cloudflare Worker de cloud/google-home): la Raspberry se conecta hacia fuera
cloud = require('./cloudvoice').createCloudVoice({ store, getUrl: () => (S().settings.voice || {}).cloudUrl, buttons: () => voice.buttons(),
  press: b => voice.run(b, 'Google Home'), checkPin: pin => /^\d{4,8}$/.test(pin) && pin === String(S().settings.pin || ''),
  onState: () => voice.publish(), log: t => console.log('   ' + t) });
// La pantalla de la Raspberry (kiosk) avisa cada 30 s de que sigue viva: lo usa el vigilante de kiosk.sh
let displayAlive = 0, lastScrollables = { t: 'scrollables', view: '', list: [] };
const BOOT = Date.now();
const RELAY = new Set(['nav', 'scroll', 'screen', 'cursor', 'ping', 'confetti', 'wheel-close', 'say']);

// Aviso en la pantalla (y en la tele y los móviles). Lo usan el mando y el control por voz.
function doAnnounce(m, fromDev = null) {
  const a = { t: 'announce', id: store.uid(), text: String(m.text || '').slice(0, 200), emoji: String(m.emoji || '📣').slice(0, 8), from: m.from || '', rsvp: !!m.rsvp, ts: Date.now(), answers: {}, sound: m.sound === 'bell' ? 'bell' : 'chime' };
  const num = (v, lo, hi) => v === '' || v == null || isNaN(+v) ? undefined : Math.max(lo, Math.min(hi, Math.round(+v)));
  const ss = num(m.soundSec, -1, 600), sh = num(m.showSec, 0, 3600);
  if (ss !== undefined) a.soundSec = ss; if (sh !== undefined) a.showSec = sh;
  announcements.push(a); if (announcements.length > 20) announcements.shift();
  a.tv = !!m.tv;
  broadcast(a);
  tv.show(a).catch(() => {});
  notifier.announce(a, fromDev).catch(() => {});
  return a;
}

function handleMessage(ws, m) {
  const st = S();
  if (m.t === 'alive') { if (m.pi) displayAlive = Date.now(); return; }
  // La pantalla cuenta qué recuadros se pueden desplazar en la pestaña que enseña (el móvil pone botones)
  if (m.t === 'scrollables') { lastScrollables = { t: 'scrollables', view: String(m.view || ''), list: (Array.isArray(m.list) ? m.list : []).slice(0, 20).map(x => ({ id: String(x.id).slice(0, 40), title: String(x.title || '').slice(0, 60) })) }; broadcast(lastScrollables, ws); return; }
  if (m.t === 'op') {
    const col = store.applyOp(m);
    if (col) {
      broadcastCol(col);
      if (col === 'settings' && m.patch) {
        if (m.patch.location) refreshWeather();
        if (m.patch.icsFeeds) refreshIcs();
        if (m.patch.presence) presence.refresh();
        if ('perf' in m.patch) { perf.apply(!!S().settings.perf); voice.refresh(); }
        if (m.patch.voice) { voice.refresh(); triggercmd.syncSoon(voice.buttons, voice.publish); cloud.refresh(); }
        if ('photoFolder' in m.patch) usb.setFolder(m.patch.photoFolder).then(() => { broadcastCol('photos'); broadcast({ t: 'photofolder', status: usb.status() }); });
      }
    }
    return;
  }

  if (m.t === 'draw') {
    // Trazos en vivo de la pizarra: se reenvían a todos mientras se dibujan.
    if (m.phase === 'start') {
      pendingStrokes.set(m.id, { id: m.id, color: String(m.color || '#fff').slice(0, 30), size: +m.size || 4, tool: m.tool || 'pen', member: m.member || '', pts: Array.isArray(m.pts) ? m.pts.slice(0, 4000) : [] });
    } else if (m.phase === 'move') {
      const s = pendingStrokes.get(m.id);
      if (s && Array.isArray(m.pts) && s.pts.length < 6000) s.pts.push(...m.pts);
    } else if (m.phase === 'end') {
      const s = pendingStrokes.get(m.id);
      if (s) {
        pendingStrokes.delete(m.id);
        if (s.pts.length) {
          st.board.strokes.push(s);
          if (st.board.strokes.length > 1500) st.board.strokes.splice(0, st.board.strokes.length - 1500);
          store.save();
        }
      }
    }
    broadcast(m, ws);
    return;
  }

  if (m.t === 'act') return handleAct(ws, m);
  if (RELAY.has(m.t)) return broadcast(m, ws);
}

function addPoints(memberId, points, reason) {
  S().pointsLog.push({ id: store.uid(), memberId, points, reason, ts: Date.now(), date: store.today() });
  if (S().pointsLog.length > 3000) S().pointsLog.splice(0, S().pointsLog.length - 3000);
}
function pointsOf(memberId) {
  return S().pointsLog.filter(p => p.memberId === memberId).reduce((a, p) => a + p.points, 0);
}

function handleAct(ws, m) {
  const st = S();
  const reply = msg => ws.readyState === 1 && ws.send(JSON.stringify(msg));
  switch (m.a) {
    case 'vote': {
      const poll = st.polls.find(p => p.id === m.pollId);
      if (!poll || poll.closed) return;
      poll.votes = poll.votes || {};
      if (poll.votes[m.voter] === m.optionId) delete poll.votes[m.voter];
      else poll.votes[m.voter] = m.optionId;
      store.save(); broadcastCol('polls'); return;
    }
    case 'choreDone': {
      const c = st.chores.find(x => x.id === m.id);
      if (!c) return;
      const who = m.memberId || c.memberId;
      if (m.undo) {
        if (c.lastDone) addPoints(c.doneBy || who, -(c.points || 0), 'Deshacer: ' + c.title);
        c.lastDone = ''; c.doneBy = '';
      } else {
        c.lastDone = store.today(); c.doneBy = who;
        if (who) addPoints(who, c.points || 0, c.title);
        broadcast({ t: 'confetti', memberId: who, text: `+${c.points || 0} ⭐ ${c.title}` });
      }
      store.save(); broadcastCol('chores'); broadcastCol('pointsLog'); return;
    }
    case 'points': {
      if (!m.memberId || !Number.isFinite(+m.points)) return;
      addPoints(m.memberId, Math.round(+m.points), String(m.reason || 'Puntos extra').slice(0, 80));
      store.save(); broadcastCol('pointsLog'); return;
    }
    case 'redeem': {
      const r = st.rewards.find(x => x.id === m.rewardId);
      if (!r || !m.memberId) return;
      if (pointsOf(m.memberId) < r.cost) return reply({ t: 'toast', text: 'No hay suficientes estrellas todavía ⭐', kind: 'warn' });
      addPoints(m.memberId, -r.cost, 'Canje: ' + r.title);
      store.save(); broadcastCol('pointsLog');
      const mem = st.members.find(x => x.id === m.memberId);
      broadcast({ t: 'confetti', memberId: m.memberId, text: `${mem ? mem.name : ''} canjea ${r.emoji || '🎁'} ${r.title}` });
      return;
    }
    case 'announce': doAnnounce(m, ws.token && store.secrets.tokens[ws.token] ? devId(ws.token) : null); return;
    // ---- control por voz
    case 'voiceState': reply({ t: 'voice', s: voice.snapshot() }); return;
    case 'cloudInfo': reply({ t: 'cloudInfo', info: cloud.info() }); return;
    case 'scrollables': reply(lastScrollables); return;
    case 'sysInfo': perf.info().then(i => reply({ t: 'sysInfo', info: i })); return;
    case 'voiceCmd': {
      const a = voice.parse(m.text);
      if (!a) return reply({ t: 'voiceRes', ok: false, said: String(m.text || '').slice(0, 200), text: 'No lo he entendido 🤔' });
      voice.run(a, m.from || 'voz');
      return reply({ t: 'voiceRes', ok: true, said: String(m.text || '').slice(0, 200), text: voice.describe(a) });
    }
    case 'voiceRun': { const b = voice.buttons().find(x => x.id === m.id); if (b) { voice.run(b, m.from || 'voz'); reply({ t: 'toast', text: '✅ ' + voice.describe(b) }); } return; }
    case 'voiceReset': voice.reset(); return;
    case 'rsvp': {
      const a = announcements.find(x => x.id === m.annId);
      if (a) a.answers[m.memberId] = String(m.answer || '').slice(0, 40);
      broadcast({ t: 'rsvp', annId: m.annId, memberId: m.memberId, answer: m.answer });
      return;
    }
    case 'dismissAnnounce': broadcast({ t: 'dismissAnnounce', annId: m.annId }); tv.dismiss(m.annId); return;
    // Tele Samsung
    case 'tvState': broadcast({ t: 'tv', s: tv.snapshot() }); return;
    case 'tvScan': tv.scan(); return;
    case 'tvPair': tv.pair(m.ip, m.name); return;
    case 'tvTest': tv.test(); return;
    case 'tvOn': tv.on(); return;
    case 'tvOff': tv.off(); return;
    case 'tvForget': tv.forget(); return;
    case 'tvSet': tv.set(m.patch || {}); return;
    // ---- ¿quién está en casa? (Bluetooth)
    // ---- guardar o borrar en un calendario de Google (ICS con escritura)
    case 'gcalSave': {
      const feed = (st.settings.icsFeeds || []).find(f => f.id === m.feedId);
      if (!feed || !gcal.writable([feed]).length) return reply({ t: 'toast', text: 'Ese calendario no se puede escribir: conecta Google en Ajustes', kind: 'warn' });
      const ev = m.ev || {};
      if (!ev.title || !/^\d{4}-\d{2}-\d{2}/.test(String(ev.start || ''))) return;
      const clean = { title: String(ev.title).slice(0, 200), emoji: String(ev.emoji || '').slice(0, 8), start: String(ev.start).slice(0, 16), end: String(ev.end || '').slice(0, 16), allDay: !!ev.allDay,
        location: String(ev.location || '').slice(0, 200), notes: String(ev.notes || '').slice(0, 2000), repeat: ev.repeat || { freq: 'none' }, reminderMin: typeof ev.reminderMin === 'number' ? ev.reminderMin : -1, memberIds: ev.memberIds || [], type: ev.type };
      const old = m.uid ? String(m.uid) : '';
      if (old) pendingExt.set(old, { deleted: true, until: Date.now() + 15 * 60e3 });
      refreshExtSoon();
      gcal.save(feed, clean, old).then(r => {
        pendingExt.set(r.id, { ev: extFromApp(feed, clean, r.id), until: Date.now() + 15 * 60e3 });
        refreshExtSoon();
        reply({ t: 'toast', text: `Guardado en «${feed.name}» ✅` });
      }).catch(e => { if (old) pendingExt.delete(old); refreshExtSoon(); reply({ t: 'toast', text: 'Google: ' + e.message, kind: 'warn' }); });
      return;
    }
    case 'gcalDelete': {
      const feed = (st.settings.icsFeeds || []).find(f => f.id === m.feedId);
      if (!feed || !m.uid) return;
      pendingExt.set(String(m.uid), { deleted: true, until: Date.now() + 15 * 60e3 });
      refreshExtSoon();
      gcal.remove(feed, String(m.uid)).then(() => { if (!m.quiet) reply({ t: 'toast', text: `Borrado de «${feed.name}» 🗑️` }); })
        .catch(e => { pendingExt.delete(String(m.uid)); refreshExtSoon(); reply({ t: 'toast', text: 'Google: ' + e.message, kind: 'warn' }); });
      return;
    }
    case 'greetTest': { const a = { t: 'arrived', members: (Array.isArray(m.members) ? m.members : []).slice(0, 8).map(String), wasEmpty: true, test: true }; broadcast(a); onArrived(a); return; }
    case 'greetStop': broadcast({ t: 'greetStop' }); return;
    case 'presenceScan': presence.scan(); return;
    // Sonidos y altavoz Bluetooth
    case 'soundTest': broadcast({ t: 'sound', name: String(m.name || 'arrive').slice(0, 20), test: true }); return;
    case 'speakerState': speaker.publish(); return;
    case 'speakerScan': speaker.scan(); return;
    case 'speakerPair': speaker.pair(m.mac, m.name); return;
    case 'speakerConnect': speaker.connect(); return;
    case 'speakerDisconnect': speaker.disconnect(); return;
    case 'speakerForget': speaker.forget(); return;
    case 'speakerAuto': speaker.setAuto(m.on); return;
    case 'presenceAdd': {
      const mac = presence.normMac(m.mac);
      if (!presence.MAC_RE.test(mac)) return reply({ t: 'toast', text: 'La dirección Bluetooth no es válida (ej: A4:C3:F0:12:34:56)', kind: 'warn' });
      const cur = Object.assign({ devices: [] }, st.settings.presence || {});
      const devices = (cur.devices || []).filter(d => d.mac !== mac);
      devices.push({ id: store.uid(), mac, label: String(m.label || 'Móvil').slice(0, 40), member: String(m.member || '').slice(0, 40), added: Date.now() });
      store.applyOp({ t: 'op', col: 'settings', op: 'merge', patch: { presence: { enabled: true, devices } } });
      broadcastCol('settings'); presence.test(mac).catch(() => {}); return;
    }
    case 'presenceRemove': {
      const cur = st.settings.presence || {};
      store.applyOp({ t: 'op', col: 'settings', op: 'merge', patch: { presence: { devices: (cur.devices || []).filter(d => d.id !== m.id) } } });
      broadcastCol('settings'); presence.publish(true); return;
    }
    case 'presenceTest': presence.test(m.mac).then(ok => reply({ t: 'toast', text: ok ? '✅ ¡Te veo! El móvil responde por Bluetooth' : '😕 No responde. ¿Tiene el Bluetooth encendido y está cerca?', kind: ok ? '' : 'warn' })).catch(e => reply({ t: 'toast', text: e.message, kind: 'warn' })); return;
    case 'spin': {
      const options = (m.options || []).map(String).filter(Boolean).slice(0, 16);
      if (options.length < 2) return;
      broadcast({ t: 'spin', id: store.uid(), title: String(m.title || 'Ruleta').slice(0, 60), options, result: Math.floor(Math.random() * options.length), from: m.from || '' });
      return;
    }
    case 'timerAdd': {
      const secs = Math.max(5, Math.min(24 * 3600, +m.seconds || 0));
      st.timers.push({ id: store.uid(), label: String(m.label || 'Temporizador').slice(0, 40), emoji: m.emoji || '⏲️', endsAt: Date.now() + secs * 1000, duration: secs, by: m.by || '' });
      store.save(); broadcastCol('timers'); return;
    }
    case 'boardClear': st.board.strokes = []; pendingStrokes.clear(); store.save(); broadcastCol('board'); return;
    case 'boardUndo': {
      for (let i = st.board.strokes.length - 1; i >= 0; i--) {
        if (!m.member || st.board.strokes[i].member === m.member) { st.board.strokes.splice(i, 1); break; }
      }
      store.save(); broadcastCol('board'); return;
    }
    case 'boardSave': {
      if (!st.board.strokes.length) return;
      st.boards.push({ id: store.uid(), name: String(m.name || 'Pizarra').slice(0, 60), strokes: st.board.strokes, bg: st.board.bg, by: m.by || '', created: Date.now() });
      if (st.boards.length > 60) st.boards.shift();
      store.save(); broadcastCol('boards');
      reply({ t: 'toast', text: 'Pizarra guardada en la galería 🖼️' }); return;
    }
    case 'boardLoad': {
      const b = st.boards.find(x => x.id === m.id);
      if (!b) return;
      st.board.strokes = JSON.parse(JSON.stringify(b.strokes)); st.board.bg = b.bg || 'glass';
      store.save(); broadcastCol('board'); return;
    }
    case 'mood': {
      const d = store.today();
      st.moods[d] = st.moods[d] || {};
      const mood = String(m.mood || '').slice(0, 8);
      if (mood) st.moods[d][m.memberId] = mood; else delete st.moods[d][m.memberId]; // vacío = quitar
      // Solo guardamos 60 días de historial de ánimo
      const keys = Object.keys(st.moods).sort();
      while (keys.length > 60) delete st.moods[keys.shift()];
      store.save(); broadcastCol('moods'); return;
    }
    case 'routineStep': {
      const r = st.routines.find(x => x.id === m.id);
      if (!r) return;
      const d = store.today();
      r.progress = r.progress && r.progress[d] ? { [d]: r.progress[d] } : { [d]: {} };
      if (m.done) r.progress[d][m.stepId] = true; else delete r.progress[d][m.stepId];
      if (m.done && r.steps.length && r.steps.every(s => r.progress[d][s.id]) && r.memberId) {
        addPoints(r.memberId, 10, 'Rutina completa: ' + r.name);
        broadcast({ t: 'confetti', memberId: r.memberId, text: `¡${r.name} completada! +10 ⭐` });
        broadcastCol('pointsLog');
      }
      store.save(); broadcastCol('routines'); return;
    }
    case 'react': {
      const n = st.notes.find(x => x.id === m.id);
      if (!n) return;
      n.reactions = n.reactions || {};
      n.reactions[m.emoji] = (n.reactions[m.emoji] || 0) + 1;
      store.save(); broadcastCol('notes'); return;
    }
    case 'photoDelete': {
      const i = st.photos.findIndex(x => x.id === m.id);
      if (i >= 0) {
        const [ph] = st.photos.splice(i, 1);
        // Foto subida desde la app: se borra el archivo (también si está en el USB)
        const f = ph.usb ? usb.resolve(ph.file.slice(4)) : path.join(store.PHOTO_DIR, path.basename(ph.file));
        if (f) fs.unlink(f, () => usb.rescan());
      } else if (String(m.id).startsWith('usb-')) {
        // Foto que ya estaba en el USB: no se toca el archivo, solo se deja de mostrar
        st.settings.hiddenPhotos = (st.settings.hiddenPhotos || []).concat(m.id).slice(-5000);
        broadcastCol('settings');
      } else return;
      store.save(); broadcastCol('photos'); return;
    }
    case 'icsRefresh': refreshIcs().then(() => reply({ t: 'toast', text: 'Calendarios externos actualizados 🔄' })); return;
    case 'weatherRefresh': refreshWeather(); return;
    case 'revokeTokens': store.secrets.tokens = {}; store.secrets.push = []; audit('revoked-all', ws.req || { headers: {}, socket: {} }); store.saveNow();
      for (const c of wss.clients) if (c.token) { try { c.close(4001, 'revocado'); } catch (e) {} } reply({ t: 'toast', text: 'Todos los móviles tendrán que volver a emparejarse' }); return;
  }
}

// ---------------------------------------------------------------- tareas periódicas
let lastDay = store.today();
setInterval(() => {
  const st = S();
  // Limpieza de temporizadores caducados
  const before = st.timers.length;
  st.timers = st.timers.filter(t => t.endsAt > Date.now() - 10 * 60e3);
  if (st.timers.length !== before) { store.save(); broadcastCol('timers'); }
  // Cambio de día: se abren cápsulas del tiempo y se reinician tareas diarias
  const d = store.today();
  if (d !== lastDay) {
    lastDay = d;
    broadcastCol('capsules'); broadcastCol('chores'); broadcastCol('routines');
    broadcast({ t: 'newday', date: d });
  }
}, 20000);

setInterval(refreshWeather, 15 * 60e3);
setInterval(refreshIcs, 30 * 60e3);

process.on('SIGINT', () => { store.saveNow(); process.exit(0); });
process.on('SIGTERM', () => { store.saveNow(); voice.stop(); process.exit(0); });

server.listen(PORT, () => {
  console.log(`\n✨ Calendario familiar en marcha`);
  console.log(`   Pantalla: http://localhost:${PORT}/display/`);
  console.log(`   Mando:    ${remoteUrl()}   (PIN: ${S().settings.pin})\n`);
  refreshWeather();
  voice.buttons(); // crea las órdenes de ejemplo la primera vez
  cloud.refresh();
  perf.apply(!!S().settings.perf);
  triggercmd.syncSoon(voice.buttons, voice.publish); setInterval(() => triggercmd.syncSoon(voice.buttons, voice.publish), 5 * 60e3); // por si instalas el agente luego
  // Google Home espera a que la pantalla haya arrancado (en la Pi 3 cargar las dos cosas a la vez agota la memoria)
  const waitScreen = () => (displayAlive && Date.now() - displayAlive < 60e3 && Date.now() - BOOT > 45e3) || Date.now() - BOOT > 4 * 60e3 ? voice.start() : setTimeout(waitScreen, 10e3);
  setTimeout(waitScreen, 20e3);
  if ((S().settings.icsFeeds || []).length) refreshIcs();
  usb.start(S().settings.photoFolder || '', () => { broadcastCol('photos'); warmPhotos(); }).then(s => {
    warmPhotos(60e3); setTimeout(() => resizer.prune(), 5 * 60e3);
    if (S().settings.photoFolder) console.log(s.ok ? `   Fotos del USB: ${s.count} en ${S().settings.photoFolder}` : `   Fotos del USB: ${s.error}`);
  });
});

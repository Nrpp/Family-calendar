'use strict';
// ¿Quién está en casa? La Raspberry «hace ping» por Bluetooth a los móviles de la familia.
// - Funciona con el Bluetooth del móvil encendido; no hace falta emparejarlo ni tenerlo visible
//   (solo se necesita su dirección Bluetooth, que el asistente encuentra con una búsqueda).
// - También cuenta como «en casa» haber usado el mando desde la WiFi de casa hace poco.
// - No usa la shell: los comandos se lanzan con execFile y la dirección validada.
const fs = require('fs');
const { execFile } = require('child_process');

const MAC_RE = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;
const normMac = m => String(m || '').trim().toUpperCase().replace(/-/g, ':');

function run(cmd, args, timeout) {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout, killSignal: 'SIGKILL', maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (err.code ?? 1) : 0, out: String(stdout || ''), err: String(stderr || '') + (err && err.code === 'ENOENT' ? 'ENOENT' : '') });
    });
  });
}

// Para probar sin Bluetooth: FC_BT_MOCK=/ruta/fichero.json con { "scan": [{"mac","name"}], "present": ["MAC"] }
function mockData() {
  const f = process.env.FC_BT_MOCK;
  if (!f) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return { scan: [], present: [] }; }
}

function createPresence({ store, broadcast, lanSeen, audio = () => ({}) }) {
  const S = () => store.state;
  const cfg = () => Object.assign({ enabled: false, devices: [], awayMode: 'saver', awayAfterMin: 10, greet: true }, S().settings.presence || {});
  const live = new Map(); // mac -> { seen, ok, fails }
  const homeSince = {};   // memberId -> { home, since }
  let method = null, available = null, lastError = '', scanning = false, lastScan = [];
  let queue = Promise.resolve();
  const exclusive = fn => (queue = queue.then(fn, fn)); // el adaptador no puede buscar y hacer ping a la vez

  async function checkAvailable() {
    if (mockData()) return (available = true);
    let has = false;
    try { has = fs.readdirSync('/sys/class/bluetooth').some(n => /^hci\d/.test(n)); } catch (e) {}
    if (!has) { available = false; lastError = 'Esta máquina no tiene Bluetooth o está apagado'; return false; }
    const r = await run('bluetoothctl', ['--version'], 4000);
    if (!r.ok) { available = false; lastError = 'Falta instalar BlueZ: bash scripts/bluetooth.sh'; return false; }
    await run('bluetoothctl', ['power', 'on'], 6000);
    available = true; lastError = '';
    return true;
  }

  // ---------------------------------------------------------------- ping a un móvil
  async function ping(mac) {
    const mock = mockData();
    if (mock) return (mock.present || []).map(normMac).includes(mac);
    const tries = method ? [method] : ['l2ping', 'name', 'info'];
    for (const m of tries) {
      let r;
      if (m === 'l2ping') {
        r = await run('l2ping', ['-c', '1', '-t', '4', mac], 8000);
        if (r.ok) { method = m; return true; }
        if (/Operation not permitted|ENOENT|Permission/i.test(r.err)) continue; // sin permisos: probar otro método
        if (!method) method = m;
        return false;
      }
      if (m === 'name') {
        r = await run('hcitool', ['name', mac], 9000);
        if (r.ok && r.out.trim()) { method = m; return true; }
        if (/ENOENT|Permission|not permitted/i.test(r.err)) continue;
        if (r.ok && !method) method = m;
        if (r.ok) return false;
        continue;
      }
      r = await run('bluetoothctl', ['info', mac], 6000);
      if (r.ok && /Connected: yes/i.test(r.out)) { method = 'info'; return true; }
      if (r.ok && !method) method = 'info';
      return false;
    }
    return false;
  }

  // ---------------------------------------------------------------- búsqueda de móviles visibles
  function scan() {
    if (scanning) return Promise.resolve({ busy: true, found: lastScan });
    scanning = true;
    broadcast({ t: 'presence', p: snapshot() });
    return exclusive(async () => {
      const found = new Map();
      const mock = mockData();
      try {
        if (mock) {
          await new Promise(r => setTimeout(r, Number(process.env.FC_BT_MOCK_DELAY || 1500)));
          for (const d of mock.scan || []) found.set(normMac(d.mac), d.name || '');
        } else {
          if (available === null) await checkAvailable();
          if (!available) throw new Error(lastError);
          // Búsqueda clásica (dirección real del móvil, no la aleatoria de BLE)
          const a = await run('hcitool', ['scan', '--flush'], 30000);
          for (const line of a.out.split('\n')) {
            const m = line.match(/^\s*(([0-9A-F]{2}:){5}[0-9A-F]{2})\s+(.*)$/i);
            if (m) found.set(normMac(m[1]), m[3].trim() === 'n/a' ? '' : m[3].trim());
          }
          // Y con bluetoothctl, que en sistemas nuevos es lo que funciona
          await run('bluetoothctl', ['--timeout', '15', 'scan', 'on'], 25000);
          const b = await run('bluetoothctl', ['devices'], 6000);
          for (const line of b.out.split('\n')) {
            const m = line.match(/Device\s+(([0-9A-F]{2}:){5}[0-9A-F]{2})\s*(.*)$/i);
            if (!m) continue;
            const mac = normMac(m[1]), name = m[3].trim();
            if (name.replace(/-/g, ':').toUpperCase() === mac) continue; // sin nombre: suele ser una dirección aleatoria
            if (!found.has(mac) || !found.get(mac)) found.set(mac, name);
          }
        }
      } catch (e) { lastError = e.message; }
      const known = new Set(cfg().devices.map(d => d.mac));
      lastScan = [...found].map(([mac, name]) => ({ mac, name, known: known.has(mac), phone: /iphone|ipad|galaxy|pixel|xiaomi|redmi|huawei|oneplus|oppo|motorola|moto|android|honor|realme|nokia|sony|xperia|poco|vivo/i.test(name) }))
        .sort((a, b) => (b.phone - a.phone) || (!!b.name - !!a.name));
      scanning = false;
      broadcast({ t: 'presence', p: snapshot() });
      return { found: lastScan, error: lastScan.length ? '' : lastError };
    });
  }

  // ---------------------------------------------------------------- bucle
  function computeHome() {
    const c = cfg(), now = Date.now(), away = Number(process.env.FC_AWAY_MS) || Math.max(2, c.awayAfterMin || 10) * 60e3;
    const out = {};
    const guests = new Set((S().guests || []).map(g => g.id));
    for (const m of (S().members || []).concat(S().guests || [])) {
      const devs = c.devices.filter(d => d.member === m.id);
      let seen = 0, via = '';
      for (const d of devs) { const l = live.get(d.mac); if (l && l.seen > seen) { seen = l.seen; via = 'bt'; } }
      const w = lanSeen(m.id);
      if (w && w > seen) { seen = w; via = 'wifi'; }
      const tracked = devs.length > 0 || !!w;
      const home = tracked && seen > 0 && now - seen < away;
      const prev = homeSince[m.id];
      if (!prev || prev.home !== home) homeSince[m.id] = { home, since: prev ? now : (home ? seen : now) };
      out[m.id] = { home, tracked, since: homeSince[m.id].since, via, seen };
      if (guests.has(m.id)) out[m.id].guest = true;
    }
    return out;
  }

  let lastSig = '';
  let prevHome = null;
  function snapshot() {
    const c = cfg(), members = computeHome();
    const fam = Object.values(members).filter(x => !x.guest); // los invitados no cuentan para «nadie en casa»
    const trackedAny = fam.some(x => x.tracked);
    const devices = c.devices.map(d => { const l = live.get(d.mac) || {}; return { id: d.id, mac: d.mac, label: d.label, member: d.member, seen: l.seen || 0, ok: !!l.ok }; });
    return { enabled: c.enabled, available, error: lastError, method, scanning, members, anyone: !trackedAny || fam.some(x => x.home), trackedAny, devices, lastScan };
  }

  function publish(force) {
    const p = snapshot();
    const sig = JSON.stringify([p.enabled, p.available, p.method, p.scanning, p.error, p.anyone, Object.entries(p.members).map(([k, v]) => [k, v.home, v.via]), p.devices.map(d => [d.id, d.ok])]);
    // Llegadas: para saludar en la pantalla
    if (prevHome && p.enabled) {
      const arrived = Object.entries(p.members).filter(([k, v]) => v.home && prevHome[k] === false).map(([k]) => k);
      if (arrived.length) broadcast({ t: 'arrived', members: arrived, guests: arrived.filter(k => p.members[k].guest), wasEmpty: !Object.values(prevHome).some(Boolean) });
      const left = Object.entries(p.members).filter(([k, v]) => !v.home && prevHome[k] === true).map(([k]) => k);
      if (left.length) broadcast({ t: 'left', members: left, nobody: !Object.values(p.members).some(v => v.home) });
    }
    prevHome = Object.fromEntries(Object.entries(p.members).map(([k, v]) => [k, v.home]));
    if (force || sig !== lastSig) { lastSig = sig; broadcast({ t: 'presence', p }); }
  }

  let busy = false, last = 0;
  async function tick() {
    const c = cfg();
    if (busy) return;
    if (!c.enabled || !c.devices.length) { publish(); return; }
    // Si alguien está en casa basta con mirar cada ~45 s; si no hay nadie, cada 15 s para notar antes la llegada.
    // Con un altavoz Bluetooth conectado se mira con más calma para no cortar el sonido,
    // y nada mientras se busca o empareja el altavoz.
    const a = audio() || {};
    if (a.busy || a.scanning) { publish(); return; }
    const anyoneHome = Object.values(computeHome()).some(x => x.home);
    const every = (anyoneHome ? 45e3 : 15e3) * (a.connected ? 2 : 1);
    if (Date.now() - last < every) { publish(); return; }
    busy = true; last = Date.now();
    try {
      if (available === null || (!available && !mockData())) await checkAvailable();
      if (available) {
        for (const d of c.devices) {
          if (!MAC_RE.test(d.mac)) continue;
          // Si su móvil tiene el mando abierto en la WiFi de casa, ya sabemos que está: no hace falta el ping
          const w = d.member && lanSeen(d.member);
          if (w && Date.now() - w < 90e3) continue;
          const ok = await exclusive(() => ping(d.mac));
          const l = live.get(d.mac) || { seen: 0, fails: 0 };
          l.ok = ok; if (ok) { l.seen = Date.now(); l.fails = 0; } else l.fails++;
          live.set(d.mac, l);
        }
      }
    } catch (e) { lastError = e.message; }
    finally { busy = false; publish(); }
  }
  setInterval(tick, 5000);
  setTimeout(tick, 1500);

  async function test(mac) {
    mac = normMac(mac);
    if (!MAC_RE.test(mac)) throw new Error('Dirección no válida');
    if (available === null) await checkAvailable();
    const ok = await exclusive(() => ping(mac));
    if (ok) { const l = live.get(mac) || { fails: 0 }; l.seen = Date.now(); l.ok = true; live.set(mac, l); }
    publish(true);
    return ok;
  }

  return { snapshot, scan, test, publish, normMac, MAC_RE, refresh: () => { last = 0; return tick(); } };
}

module.exports = { createPresence };

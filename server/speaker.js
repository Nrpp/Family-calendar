'use strict';
// Altavoz Bluetooth (p. ej. un Google Home o Nest Mini): buscarlo, emparejarlo, reconectarlo solo
// y mandar el sonido de la Raspberry hacia él.
// - Sin shell: los comandos van con execFile/spawn y la dirección MAC validada.
// - FC_SPK_MOCK=1 simula un altavoz para probar sin Bluetooth.
const { execFile, spawn } = require('child_process');

const MAC_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/;
const MOCK = process.env.FC_SPK_MOCK === '1';

function run(cmd, args, { timeout = 15000, env } = {}) {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout, killSignal: 'SIGKILL', maxBuffer: 1 << 20, env: env || process.env }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') }));
  });
}

// bluetoothctl interactivo: manda órdenes y espera respuestas concretas
function btSession(steps, totalMs = 60000) {
  return new Promise(resolve => {
    let p;
    try { p = spawn('bluetoothctl', [], { stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return resolve({ ok: false, why: 'Falta bluetoothctl' }); }
    let buf = '', i = -1, timer = null, done = false;
    const finish = r => { if (done) return; done = true; clearTimeout(timer); clearTimeout(all); try { p.stdin.write('quit\n'); } catch (e) {} setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) {} }, 800); resolve(r); };
    const next = () => {
      i++;
      if (i >= steps.length) return finish({ ok: true, log: buf });
      const s = steps[i]; buf = '';
      try { p.stdin.write(s.cmd + '\n'); } catch (e) { return finish({ ok: false, why: 'bluetoothctl se cerró' }); }
      if (!s.ok) { timer = setTimeout(next, s.wait || 400); return; }
      timer = setTimeout(() => s.optional ? next() : finish({ ok: false, why: s.timeoutMsg || 'No responde', step: s.cmd }), s.timeout || 20000);
    };
    const all = setTimeout(() => finish({ ok: false, why: 'Tardó demasiado' }), totalMs);
    p.stdout.on('data', d => {
      // quita colores y avisos del prompt
      buf += String(d).replace(/\x1b\[[0-9;]*m/g, '');
      const s = steps[i]; if (!s || !s.ok) return;
      if (s.bad && s.bad.test(buf)) { clearTimeout(timer); const m = buf.match(s.bad); return s.optional ? next() : finish({ ok: false, why: s.badMsg ? s.badMsg(m) : m[0], step: s.cmd }); }
      if (s.ok.test(buf)) { clearTimeout(timer); setTimeout(next, 300); }
    });
    p.on('error', () => finish({ ok: false, why: 'Falta bluetoothctl (instala BlueZ)' }));
    p.on('exit', () => finish({ ok: i >= steps.length, why: 'bluetoothctl se cerró' }));
    next();
  });
}

// pactl con la sesión de audio del usuario (el servicio corre sin escritorio)
function audioEnv() {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
  return Object.assign({}, process.env, { XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || `/run/user/${uid}` });
}

function createSpeaker({ store, broadcast, broadcastCol, log = () => {} }) {
  const S = () => store.state;
  const cfg = () => S().settings.speaker || null; // { mac, name, auto }
  const live = { status: 'none', connected: false, busy: '', error: '', devices: [], scanning: false, sink: '', lastOk: 0 };
  const mock = { paired: new Set(), connected: false };
  let fails = 0, nextTry = 0;

  const snapshot = () => {
    const c = cfg();
    return { configured: !!(c && c.mac), mac: c && c.mac || '', name: c && c.name || '', auto: !c || c.auto !== false,
      connected: live.connected, busy: live.busy, error: live.error, devices: live.devices, scanning: live.scanning, sink: live.sink, mock: MOCK };
  };
  const publish = () => broadcast({ t: 'speaker', s: snapshot() });

  async function info(mac) {
    if (MOCK) return { connected: mock.connected && cfg() && cfg().mac === mac, paired: mock.paired.has(mac) };
    const r = await run('bluetoothctl', ['info', mac], { timeout: 8000 });
    return { connected: /Connected:\s*yes/i.test(r.out), paired: /Paired:\s*yes/i.test(r.out), name: (r.out.match(/Name:\s*(.+)/) || [])[1] };
  }

  // Manda todo el sonido al altavoz Bluetooth (PipeWire o PulseAudio)
  async function routeAudio() {
    if (MOCK) { live.sink = 'bluez_output.mock.1'; return true; }
    const env = audioEnv();
    for (let k = 0; k < 6; k++) { // el altavoz tarda unos segundos en aparecer como salida
      const r = await run('pactl', ['list', 'short', 'sinks'], { env, timeout: 6000 });
      if (!r.ok) { live.sink = ''; return false; }
      const line = r.out.split('\n').find(l => /bluez/i.test(l));
      if (line) {
        const name = line.split('\t')[1];
        await run('pactl', ['set-default-sink', name], { env });
        const ins = await run('pactl', ['list', 'short', 'sink-inputs'], { env });
        for (const l of ins.out.split('\n')) { const id = l.split('\t')[0]; if (/^\d+$/.test(id)) await run('pactl', ['move-sink-input', id, name], { env }); }
        live.sink = name; return true;
      }
      await new Promise(r => setTimeout(r, 1500));
    }
    live.sink = ''; return false;
  }

  async function connect(quiet) {
    const c = cfg(); if (!c || !c.mac || live.busy) return false;
    live.busy = 'connecting'; if (!quiet) { live.error = ''; publish(); }
    let ok;
    if (MOCK) { await new Promise(r => setTimeout(r, 800)); ok = mock.paired.has(c.mac); mock.connected = ok; }
    else { const r = await run('bluetoothctl', ['connect', c.mac], { timeout: 20000 }); ok = /Connection successful|already connected/i.test(r.out) || (await info(c.mac)).connected; }
    live.busy = '';
    if (ok) { live.connected = true; fails = 0; live.error = ''; await routeAudio(); log('altavoz conectado'); }
    else if (!quiet) live.error = '¿Está encendido y cerca? Si lo has emparejado con otro móvil, puede que esté conectado a él.';
    publish();
    return ok;
  }

  async function scan() {
    if (live.scanning) return;
    live.scanning = true; live.error = ''; live.devices = []; publish();
    let list = [];
    if (MOCK) {
      await new Promise(r => setTimeout(r, 2500));
      list = [{ mac: 'F4:F5:D8:11:22:33', name: 'Altavoz del salón', google: true }, { mac: '00:1A:7D:44:55:66', name: 'JBL Flip 5', google: false }];
    } else {
      await run('bluetoothctl', ['power', 'on'], { timeout: 5000 });
      await run('bluetoothctl', ['--timeout', '14', 'scan', 'on'], { timeout: 18000 });
      const r = await run('bluetoothctl', ['devices'], { timeout: 6000 });
      const devs = r.out.split('\n').map(l => l.match(/^Device\s+([0-9A-F:]{17})\s+(.+)$/i)).filter(Boolean).map(m => ({ mac: m[1].toUpperCase(), name: m[2].trim() }));
      for (const d of devs.slice(0, 40)) {
        const x = await run('bluetoothctl', ['info', d.mac], { timeout: 5000 });
        const audio = /Audio Sink|0000110b|Icon:\s*audio|Class:\s*0x..04/i.test(x.out);
        if (!audio) continue;
        d.google = /google|nest|home/i.test(d.name);
        list.push(d);
      }
      list.sort((a, b) => (b.google - a.google) || a.name.localeCompare(b.name));
    }
    live.devices = list; live.scanning = false;
    if (!list.length) live.error = 'No encuentro ningún altavoz. ¿Está en modo de vinculación?';
    publish();
  }

  async function pair(mac, name) {
    mac = String(mac || '').toUpperCase();
    if (!MAC_RE.test(mac) || live.busy) return;
    live.busy = 'pairing'; live.error = ''; publish();
    let res;
    if (MOCK) { await new Promise(r => setTimeout(r, 2500)); mock.paired.add(mac); mock.connected = true; res = { ok: true }; }
    else {
      await run('bluetoothctl', ['power', 'on'], { timeout: 5000 });
      res = await btSession([
        { cmd: 'agent NoInputNoOutput' }, { cmd: 'default-agent' },
        { cmd: 'scan on', wait: 4000 },
        { cmd: `pair ${mac}`, ok: /Pairing successful|AlreadyExists|Already paired/i, bad: /Failed to pair[^\n]*|not available/i, timeout: 30000, timeoutMsg: 'No ha aceptado el emparejamiento' , badMsg: () => 'No se pudo emparejar. Pon el altavoz en modo de vinculación y prueba otra vez.' },
        { cmd: `trust ${mac}`, ok: /trust succeeded|Changing .* trust/i, timeout: 6000, optional: true },
        { cmd: 'scan off', wait: 500 },
        { cmd: `connect ${mac}`, ok: /Connection successful|already connected/i, bad: /Failed to connect[^\n]*/i, timeout: 25000, badMsg: () => 'Emparejado, pero no conecta. Comprueba que no esté conectado a un móvil.' }
      ], 90000);
    }
    live.busy = '';
    if (res.ok) {
      store.state.settings.speaker = { mac, name: String(name || 'Altavoz').slice(0, 40), auto: true };
      store.save(); broadcastCol('settings');
      live.connected = true; fails = 0; live.devices = [];
      await routeAudio();
      log('altavoz emparejado');
    } else live.error = res.why || 'No se pudo emparejar';
    publish();
  }

  async function disconnect() {
    const c = cfg(); if (!c) return;
    if (MOCK) mock.connected = false; else await run('bluetoothctl', ['disconnect', c.mac], { timeout: 10000 });
    live.connected = false; publish();
  }
  async function forget() {
    const c = cfg(); if (!c) return;
    if (MOCK) { mock.paired.delete(c.mac); mock.connected = false; } else await run('bluetoothctl', ['remove', c.mac], { timeout: 10000 });
    delete store.state.settings.speaker; store.save(); broadcastCol('settings');
    live.connected = false; live.sink = ''; publish();
  }
  function setAuto(on) {
    const c = cfg(); if (!c) return;
    c.auto = !!on; store.save(); publish();
  }

  // Vigilante: comprueba la conexión y reconecta si se ha caído (con calma si falla mucho)
  async function watch() {
    const c = cfg(); if (!c || !c.mac || live.busy || live.scanning) return;
    const x = await info(c.mac);
    const was = live.connected; live.connected = x.connected;
    if (x.connected && !was) { await routeAudio(); publish(); }
    if (!x.connected && was) publish();
    if (!x.connected && c.auto !== false && Date.now() >= nextTry) {
      const ok = await connect(true);
      if (!ok) { fails++; nextTry = Date.now() + (fails < 3 ? 60e3 : 5 * 60e3); }
    }
  }
  setTimeout(watch, 8000);
  const iv = setInterval(watch, 45e3); if (iv.unref) iv.unref();

  return { snapshot, publish, scan, pair, connect: () => connect(false), disconnect, forget, setAuto, routeAudio };
}

module.exports = { createSpeaker };

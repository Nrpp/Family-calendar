'use strict';
// TRIGGERcmd: cada orden de «Control por voz» se convierte en un comando del agente de TRIGGERcmd,
// que la app Google Home enseña como un interruptor («Ok Google, enciende Calendario»).
// El agente va por Internet (no depende del router), y el comando solo llama al calendario dentro
// de la propia Raspberry (http://127.0.0.1/api/voice-press), así que no se abre nada hacia fuera.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MARK = '/api/voice-press?id=';

function run(cmd, args, input) {
  return new Promise(resolve => {
    let out = '', err = '', p;
    try { p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return resolve({ code: -1, out, err: e.message }); }
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('error', e => resolve({ code: -1, out, err: e.message }));
    p.on('close', code => resolve({ code, out, err }));
    p.stdin.end(input || '');
  });
}

function createTriggerCmd({ port, log = () => {}, dirs } = {}) {
  // La carpeta buena es la que usa el servicio (ExecStart … daemon.js --run CARPETA); si no, las de siempre
  const fromService = () => { try { const m = fs.readFileSync('/etc/systemd/system/triggercmdagent.service', 'utf8').match(/--run\s+(\S+)/); return m ? [m[1]] : []; } catch (e) { return []; } };
  const dirList = () => dirs || [...new Set([...fromService(), path.join(os.homedir(), '.TRIGGERcmdData'), '/root/.TRIGGERcmdData'])];
  const state = { installed: false, file: '', n: 0, error: '', at: 0 };
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  const direct = f => { try { fs.accessSync(path.dirname(f), fs.constants.W_OK); return true; } catch (e) { return false; } };

  async function findDir() {
    for (const d of dirList()) {
      try { if (fs.statSync(d).isDirectory()) return d; } catch (e) {}
      if (!isRoot && d.startsWith('/root/')) { const r = await run('sudo', ['-n', 'test', '-d', d]); if (r.code === 0) return d; }
    }
    return '';
  }
  async function read(f) {
    try { return fs.readFileSync(f, 'utf8'); } catch (e) {}
    if (isRoot) return '';
    const r = await run('sudo', ['-n', 'cat', f]); return r.code === 0 ? r.out : '';
  }
  async function write(f, text) {
    if (direct(f)) { fs.writeFileSync(f + '.tmp', text); fs.renameSync(f + '.tmp', f); return ''; }
    const r = await run('sudo', ['-n', 'tee', f], text);
    return r.code === 0 ? '' : (r.err.trim() || 'sin permiso para escribir ' + f);
  }

  // Deja en commands.json una entrada por orden (respeta los comandos que el usuario tenga suyos)
  async function sync(buttons) {
    const dir = await findDir();
    state.installed = !!dir || fs.existsSync('/usr/share/triggercmdagent');
    state.file = dir ? path.join(dir, 'commands.json') : '';
    if (!dir) { state.n = 0; state.error = state.installed ? 'Falta conectar el agente con tu cuenta (paso 2).' : ''; return state; }
    let list = [];
    try { const j = JSON.parse((await read(state.file)) || '[]'); if (Array.isArray(j)) list = j; } catch (e) {}
    const mine = c => String((c && c.command) || '').includes(MARK);
    const seen = new Set();
    const ours = (buttons || []).filter(b => b && b.id && b.name && String(b.name).trim()).map(b => {
      let name = String(b.name).trim().slice(0, 40), k = name.toLowerCase(), i = 2;
      while (seen.has(k)) { name = String(b.name).trim().slice(0, 36) + ' ' + i++; k = name.toLowerCase(); }
      seen.add(k);
      return { trigger: name, command: `curl -s -m 8 "http://127.0.0.1:${port}${MARK}${encodeURIComponent(b.id)}"`, ground: 'background', voice: name, voiceReply: '', allowParams: 'false' };
    });
    const next = list.filter(c => !mine(c)).concat(ours);
    const text = JSON.stringify(next, null, 2) + '\n';
    if (JSON.stringify(list.filter(mine)) !== JSON.stringify(ours)) {
      const err = await write(state.file, text);
      if (err) { state.error = 'No pude guardar las órdenes: ' + err; log('TRIGGERcmd: ' + state.error); return state; }
      log(`TRIGGERcmd: ${ours.length} órdenes guardadas en ${state.file}`);
    }
    state.n = ours.length; state.error = ''; state.at = Date.now();
    return state;
  }
  let t = 0;
  const syncSoon = (buttons, done) => { clearTimeout(t); t = setTimeout(() => sync(buttons()).then(done, e => { state.error = e.message; done && done(); }), 2000); };
  return { sync, syncSoon, state: () => Object.assign({}, state), MARK };
}

module.exports = { createTriggerCmd };

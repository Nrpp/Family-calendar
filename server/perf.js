'use strict';
// Modo rendimiento en la Raspberry: el procesador va siempre a su velocidad máxima (gobernador
// «performance» en vez de ir subiendo y bajando) y se informa de temperatura, memoria y corriente.
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');

const CPU = process.env.FC_CPU_DIR || '/sys/devices/system/cpu'; // FC_CPU_DIR solo para pruebas
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
const read = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { return ''; } };
const govFiles = () => { try { return fs.readdirSync(CPU).filter(d => /^cpu\d+$/.test(d)).map(d => `${CPU}/${d}/cpufreq/scaling_governor`).filter(f => fs.existsSync(f)); } catch (e) { return []; } };

function writeRoot(file, value) {
  return new Promise(resolve => {
    try { fs.writeFileSync(file, value); return resolve(true); } catch (e) { if (isRoot) return resolve(false); }
    let p; try { p = spawn('sudo', ['-n', 'tee', file], { stdio: ['pipe', 'ignore', 'ignore'] }); } catch (e) { return resolve(false); }
    p.on('error', () => resolve(false)); p.on('close', code => resolve(code === 0)); p.stdin.end(value);
  });
}

function createPerf({ store, log = () => {} }) {
  let last = null, cpuPrev = null;
  async function apply(on) {
    const files = govFiles(); if (!files.length) return;
    const now = read(files[0]);
    const avail = read(files[0].replace('scaling_governor', 'scaling_available_governors')).split(/\s+/);
    if (on) {
      if (now !== 'performance') { store.secrets.perfPrevGov = now; store.saveNow && store.saveNow(); }
      if (!avail.includes('performance')) return;
      var want = 'performance';
    } else {
      const prev = store.secrets.perfPrevGov;
      want = prev && prev !== 'performance' && avail.includes(prev) ? prev : ['ondemand', 'schedutil', 'conservative'].find(g => avail.includes(g));
      if (!want || now !== 'performance') return; // no lo cambiamos si no fuimos nosotros
    }
    if (now === want || last === want + on) return;
    const ok = (await Promise.all(files.map(f => writeRoot(f, want)))).every(Boolean);
    last = want + on;
    log(ok ? `Rendimiento: procesador en «${want}»` : 'Rendimiento: no pude cambiar el procesador (falta sudo sin contraseña)');
  }
  function cpuLoad() {
    const t = os.cpus().reduce((a, c) => { for (const k in c.times) a[k === 'idle' ? 'idle' : 'busy'] += c.times[k]; return a; }, { idle: 0, busy: 0 });
    const p = cpuPrev; cpuPrev = t;
    if (!p) return null;
    const di = t.idle - p.idle, db = t.busy - p.busy;
    return di + db > 0 ? Math.round(db / (di + db) * 100) : null;
  }
  function throttled() {
    return new Promise(resolve => execFile('vcgencmd', ['get_throttled'], { timeout: 3000 }, (err, out) => {
      if (err) return resolve(null);
      const m = String(out).match(/0x([0-9a-f]+)/i); resolve(m ? parseInt(m[1], 16) : null);
    }));
  }
  async function info() {
    const temp = +read('/sys/class/thermal/thermal_zone0/temp');
    const f = govFiles()[0];
    const th = await throttled();
    let memAvail = 0;
    const mi = read('/proc/meminfo').match(/MemAvailable:\s+(\d+)/); if (mi) memAvail = Math.round(+mi[1] / 1024);
    return {
      temp: temp ? Math.round(temp / 100) / 10 : null,
      cpu: cpuLoad(),
      load: os.loadavg()[0].toFixed(2),
      memFree: memAvail || Math.round(os.freemem() / 1048576), memTotal: Math.round(os.totalmem() / 1048576),
      governor: f ? read(f) : '',
      mhz: f ? Math.round(+read(f.replace('scaling_governor', 'scaling_cur_freq')) / 1000) || null : null,
      // Bits de vcgencmd get_throttled: 0 falta corriente ahora · 2 frenada ahora · 3 límite de temperatura · 16/18 lo mismo «desde que arrancó»
      underVoltNow: th != null && !!(th & 0x1), underVoltEver: th != null && !!(th & 0x10000),
      throttledNow: th != null && !!(th & 0x6), throttledEver: th != null && !!(th & 0x60000), hot: th != null && !!(th & 0x8)
    };
  }
  cpuLoad();
  return { apply, info };
}

module.exports = { createPerf };

'use strict';
// Carpeta de fotos externa (p. ej. un USB): se leen sus fotos, se vigila por si cambian y las
// fotos que se suben desde el móvil se guardan dentro. Como en el módulo de fotos de MagicMirror.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const IMG = /\.(jpe?g|png|webp|gif)$/i;
const SKIP = /^(\.|\$RECYCLE\.BIN$|System Volume Information$|lost\+found$|@eaDir$)/i;
const MAX_FILES = 8000, MAX_DEPTH = 6;
// Solo se permiten carpetas de discos externos o de la carpeta personal: así nadie puede
// pedir desde el móvil que se muestren fotos de cualquier sitio del sistema.
const ROOTS = ['/media', '/mnt', '/run/media', os.homedir()];

let folder = '', files = [], status = { ok: false, count: 0, error: '' }, timer = 0, watcher = null, onChange = () => {};

const idOf = rel => 'usb-' + crypto.createHash('md5').update(rel).digest('hex').slice(0, 12);

function allowed(dir) {
  if (!dir || !path.isAbsolute(dir)) return false;
  let real; try { real = fs.realpathSync(dir); } catch (e) { real = path.resolve(dir); }
  return ROOTS.some(r => real === r || real.startsWith(r.replace(/\/$/, '') + '/'));
}

async function walk(dir, rel, depth, out) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    if (out.length >= MAX_FILES) return;
    if (SKIP.test(e.name)) continue;
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) await walk(path.join(dir, e.name), r, depth + 1, out);
    else if (e.isFile() && IMG.test(e.name)) {
      let st; try { st = await fs.promises.stat(path.join(dir, e.name)); } catch (er) { continue; }
      if (st.size < 8 * 1024) continue; // iconos y miniaturas
      out.push({ rel: r, mtime: st.mtimeMs });
    }
  }
}

async function scan() {
  if (!folder) { files = []; status = { ok: false, count: 0, error: '' }; return; }
  if (!allowed(folder)) { files = []; status = { ok: false, count: 0, error: 'Esa carpeta no está permitida (usa una de /media, /mnt o tu carpeta personal)' }; return; }
  try { if (!fs.statSync(folder).isDirectory()) throw new Error(); }
  catch (e) { files = []; status = { ok: false, count: 0, error: 'No se encuentra la carpeta. ¿Está el USB conectado?' }; return; }
  const out = [];
  await walk(folder, '', 0, out);
  out.sort((a, b) => b.mtime - a.mtime);
  const sig = out.map(f => f.rel).join('\n');
  const old = files.map(f => f.rel).join('\n');
  files = out;
  status = { ok: true, count: out.length, error: '' };
  if (sig !== old) onChange();
}

function watch() {
  if (watcher) { try { watcher.close(); } catch (e) {} watcher = null; }
  if (!status.ok) return;
  try {
    let t = 0;
    watcher = fs.watch(folder, { recursive: true }, () => { clearTimeout(t); t = setTimeout(scan, 3000); });
    watcher.on('error', () => {});
  } catch (e) { /* sin vigilancia: queda el repaso periódico */ }
}

async function setFolder(dir) {
  const d = String(dir || '').trim();
  if (d === folder && status.ok) return status;
  folder = d;
  const before = files.length;
  await scan();
  watch();
  if (!status.ok && before) onChange();
  return status;
}

function start(dir, cb) {
  onChange = cb || onChange;
  clearInterval(timer);
  // Repaso cada 2 minutos: detecta cuando se conecta o se quita el USB
  timer = setInterval(async () => { const was = status.ok; await scan(); if (status.ok !== was) { watch(); onChange(); } }, 120000);
  return setFolder(dir);
}

// Lista para la app: [{ id, file, usb: true, ts }]
function list() {
  return files.map(f => ({ id: idOf(f.rel), file: 'usb/' + f.rel.split('/').map(encodeURIComponent).join('/'), usb: true, ts: Math.round(f.mtime), caption: '' }));
}

function resolve(relUrl) {
  if (!status.ok) return null;
  const rel = relUrl.split('/').map(s => { try { return decodeURIComponent(s); } catch (e) { return ''; } }).join('/');
  const file = path.normalize(path.join(folder, rel));
  if (!file.startsWith(path.normalize(folder + '/')) || !IMG.test(file)) return null;
  return file;
}

// Guarda una foto subida en la carpeta. Devuelve la ruta relativa, o null si no hay carpeta.
function saveUpload(buf, ext) {
  if (!status.ok) return null;
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = `calendario-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${crypto.randomBytes(2).toString('hex')}.${ext}`;
  try {
    fs.writeFileSync(path.join(folder, name), buf);
    files.unshift({ rel: name, mtime: Date.now() });
    status.count = files.length;
    return name;
  } catch (e) { return null; }
}

// Busca carpetas candidatas en los discos conectados (para elegirlas desde el móvil)
function candidates() {
  const out = [];
  const add = d => { try { if (fs.statSync(d).isDirectory()) out.push(d); } catch (e) {} };
  const sub = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory() && !SKIP.test(e.name)).map(e => path.join(d, e.name)); } catch (e) { return []; } };
  for (const root of ['/media', '/mnt', '/run/media']) {
    for (const a of sub(root)) {
      // /media/USUARIO/DISCO (Raspberry Pi OS) o /mnt/DISCO
      const disks = root === '/mnt' ? [a] : sub(a).length ? sub(a) : [a];
      for (const disk of disks) { add(disk); for (const f of sub(disk).slice(0, 30)) add(f); }
    }
  }
  return [...new Set(out)].slice(0, 80);
}

module.exports = { start, setFolder, rescan: scan, list, resolve, saveUpload, candidates, idOf, status: () => Object.assign({ folder }, status) };

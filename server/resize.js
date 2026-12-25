'use strict';
// Fotos achicadas al tamaño de la pantalla. Una foto de móvil (12 Mpx o más) ocupa ~50 MB al descomprimirse;
// la Raspberry Pi 3 se queda sin memoria de vídeo y parpadea en blanco. Aquí se hace una copia pequeña
// (una sola vez, con prioridad baja) y se guarda en data/cache/fotos.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, execFileSync } = require('child_process');

const SIZES = [800, 1280, 1920];
const IMG = /\.(jpe?g|png|webp|heic|heif|gif|bmp|tiff?)$/i;

function createResizer({ dataDir, log = () => {} }) {
  const dir = path.join(dataDir, 'cache', 'fotos');
  let tool;
  function findTool() {
    if (tool !== undefined) return tool;
    const has = c => { try { execFileSync('sh', ['-c', `command -v ${c}`], { stdio: 'ignore' }); return true; } catch (e) { return false; } };
    tool = has('vipsthumbnail') ? 'vips' : has('magick') ? 'magick' : has('convert') ? 'convert' : null;
    log(tool ? `Fotos: se achican con ${tool}` : 'Fotos: no hay herramienta para achicarlas (instala libvips-tools); se envían tal cual');
    return tool;
  }
  const pick = w => SIZES.find(s => s >= w) || SIZES[SIZES.length - 1];
  const nice = () => { try { execFileSync('sh', ['-c', 'command -v nice'], { stdio: 'ignore' }); return true; } catch (e) { return false; } };
  let useNice;

  function args(src, out, s) {
    if (tool === 'vips') return ['vipsthumbnail', [src, '--size', `${s}x${s}>`, '-o', `${out}[Q=82,strip]`]];
    const bin = tool === 'magick' ? 'magick' : 'convert';
    // jpeg:size hace que ImageMagick lea el JPEG ya reducido: mucha menos memoria
    return [bin, ['-define', `jpeg:size=${s * 2}x${s * 2}`, src + '[0]', '-auto-orient', '-resize', `${s}x${s}>`, '-quality', '82', '-strip', 'jpg:' + out]];
  }

  // Cola de una en una: la Pi no se ahoga aunque haya cientos de fotos
  let queue = Promise.resolve();
  const pending = new Map();
  function make(src, s) {
    let st;
    try { st = fs.statSync(src); } catch (e) { return Promise.resolve(null); }
    const key = crypto.createHash('sha1').update(`${src}|${st.size}|${st.mtimeMs}|${s}`).digest('hex');
    const out = path.join(dir, String(s), key + '.jpg');
    if (fs.existsSync(out)) return Promise.resolve(out);
    if (pending.has(out)) return pending.get(out);
    if (!findTool()) return Promise.resolve(null);
    const job = (queue = queue.then(() => new Promise(resolve => {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const tmp = out + '.tmp.jpg';
      let [bin, a] = args(src, tmp, s);
      if (useNice === undefined) useNice = nice();
      if (useNice) { a = ['-n', '15', bin].concat(a); bin = 'nice'; }
      execFile(bin, a, { timeout: 90e3 }, err => {
        pending.delete(out);
        if (err || !fs.existsSync(tmp)) { try { fs.unlinkSync(tmp); } catch (e) {} log('Fotos: no se pudo achicar ' + path.basename(src)); return resolve(null); }
        fs.renameSync(tmp, out); resolve(out);
      });
    })));
    pending.set(out, job);
    return job;
  }

  // Prepara en segundo plano las fotos que aún no estén hechas (lista: rutas en disco)
  let warming = false;
  async function warm(files, w = 1920) {
    if (warming || !findTool()) return;
    warming = true;
    try { for (const f of files) await make(f, pick(w)); } finally { warming = false; }
  }

  // Borra copias viejas que ya no se usan (más de 90 días sin tocar)
  function prune() {
    for (const s of SIZES) {
      const d = path.join(dir, String(s));
      let list = []; try { list = fs.readdirSync(d); } catch (e) { continue; }
      for (const f of list) { const p = path.join(d, f); try { if (Date.now() - fs.statSync(p).atimeMs > 90 * 864e5) fs.unlinkSync(p); } catch (e) {} }
    }
  }

  return { make: (src, w) => IMG.test(src) ? make(src, pick(w)) : Promise.resolve(null), warm, prune, pick, tool: findTool };
}

module.exports = { createResizer, SIZES };

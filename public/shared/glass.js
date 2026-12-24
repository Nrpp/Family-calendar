/* Motor Liquid Glass ligero.
 *
 * Inspirado en los shaders de liquidGL (naughtyduk) y LiquidGlass (ybouane), pero sin capturar el DOM
 * a una textura WebGL en cada frame (inviable en una Raspberry Pi 3). Tres niveles de calidad:
 *
 *  - lite     → "vidrio esmerilado" falso: cada panel pinta una copia pre-desenfocada del fondo
 *               con background-attachment: fixed, alineada píxel a píxel. Coste de GPU ≈ 0. (Pi 3)
 *  - balanced → backdrop-filter real (blur + saturación). Móviles y tablets.
 *  - ultra    → refracción real: filtro SVG con mapa de desplazamiento generado para cada tamaño
 *               de panel (bisel tipo "squircle"), aberración cromática por canal y brillo especular
 *               que sigue al dedo/ratón. Chromium de escritorio.
 */
(function () {
  const root = document.documentElement;

  const THEMES = {
    aurora:    { base: ['#0a0f2e', '#1a2366'], blobs: ['#7b5cff', '#00d1ff', '#ff4fd8', '#3dffb0', '#2a5bff', '#9a6bff'] },
    atardecer: { base: ['#2a0e38', '#5a1846'], blobs: ['#ff7a59', '#ffb347', '#ff4f81', '#c86bfa', '#ffd36e', '#ff5e62'] },
    oceano:    { base: ['#021a33', '#03396c'], blobs: ['#00c2ff', '#00ffd5', '#4f7cff', '#0093e9', '#80f0ff', '#2ec5ce'] },
    bosque:    { base: ['#0a1f15', '#123d2a'], blobs: ['#3ddc84', '#c3f584', '#00b894', '#7bd389', '#f6d365', '#1fab89'] },
    noche:     { base: ['#04050b', '#0e1126'], blobs: ['#3a3f9e', '#6b2fb3', '#1d6fa3', '#252a6b', '#8e44ad', '#16407a'] },
    navidad:   { base: ['#0b1d14', '#3a0c12'], blobs: ['#e63946', '#2a9d8f', '#f4d35e', '#c1121f', '#1b998b', '#ffb703'] },
    caramelo:  { base: ['#3b1d4a', '#7a3b69'], blobs: ['#ffafcc', '#bde0fe', '#cdb4db', '#ffc8dd', '#a2d2ff', '#fde2e4'] },
    // Temas claros: fondo casi blanco, vidrio blanco esmerilado y texto oscuro
    blanco:    { light: true, base: ['#f7f8fc', '#eef1f8'], blobs: ['#a9cdff', '#ffc9e0', '#bff0d8', '#ffe8a8', '#d6ccff', '#b3ecff'] },
    nube:      { light: true, base: ['#fbfbfd', '#f1f3f7'], blobs: ['#dfe6f2', '#e9e4f5', '#e2eef0', '#f3ece3', '#e4e9f6', '#eef0f4'] }
  };
  const isLight = theme => !!(THEMES[theme] && THEMES[theme].light);

  function rng(seed) { // mulberry32: el fondo es igual en cada arranque
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function lowGpu() {
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      return /VideoCore|V3D|VC4|Broadcom|llvmpipe|softpipe|SwiftShader|Mali-4/i.test(String(r));
    } catch (e) { return false; }
  }
  function detectQuality() {
    const ua = navigator.userAgent;
    const mobile = /Android|iPhone|iPad|Mobile/i.test(ua);
    if (!mobile && /armv7|armv8|aarch64|Raspbian/i.test(ua)) return 'lite'; // Raspberry Pi
    // Chromium moderno oculta la arquitectura (dice «Linux x86_64» también en la Pi):
    // se mira la GPU y la memoria. La Pi 3 usa VideoCore/V3D o render por software.
    if (!mobile && (lowGpu() || (navigator.deviceMemory && navigator.deviceMemory <= 2))) return 'lite';
    if (!CSS.supports('backdrop-filter', 'blur(2px)') && !CSS.supports('-webkit-backdrop-filter', 'blur(2px)')) return 'lite';
    const chromium = /Chrome\//.test(ua) && !/Edg\/|OPR\//.test(ua) || /Edg\//.test(ua);
    if (mobile) return 'balanced';
    return chromium && (navigator.hardwareConcurrency || 2) >= 4 ? 'ultra' : 'balanced';
  }

  // ---------------------------------------------------------------- fondo de pantalla
  let wallUrls = [];
  function canvasToUrl(c) {
    return new Promise(res => c.toBlob(b => res(URL.createObjectURL(b)), 'image/jpeg', 0.9));
  }

  async function paintWallpaper(theme, photoUrl) {
    const W = Math.min(1920, Math.round(window.innerWidth * Math.min(window.devicePixelRatio || 1, 1.5))) || 1280;
    const H = Math.min(1920, Math.round(window.innerHeight * Math.min(window.devicePixelRatio || 1, 1.5))) || 720;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    root.classList.toggle('light', !photoUrl && isLight(theme));
    let ok = false;
    if (photoUrl) {
      try {
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = photoUrl; });
        const s = Math.max(W / img.width, H / img.height);
        ctx.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
        ctx.fillStyle = 'rgba(5,8,20,.28)'; ctx.fillRect(0, 0, W, H);
        ok = true;
      } catch (e) { /* si falla la foto, se usa el tema */ }
    }
    if (!ok) {
      const t = THEMES[theme] || THEMES.aurora;
      const r = rng(theme.length * 7919 + 17);
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, t.base[0]); g.addColorStop(1, t.base[1]);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      t.blobs.forEach(col => {
        const x = r() * W, y = r() * H, rad = (0.3 + r() * 0.4) * Math.max(W, H);
        const rg = ctx.createRadialGradient(x, y, 0, x, y, rad);
        rg.addColorStop(0, col + 'b0'); rg.addColorStop(0.5, col + '40'); rg.addColorStop(1, col + '00');
        ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
      });
      // Capa de oscurecido: garantiza contraste del texto blanco sobre el vidrio
      const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.75);
      if (t.light) { v.addColorStop(0, 'rgba(255,255,255,.35)'); v.addColorStop(1, 'rgba(255,255,255,.05)'); }
      else { v.addColorStop(0, 'rgba(6,8,28,.22)'); v.addColorStop(1, 'rgba(4,5,20,.5)'); }
      ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
      const light = !!t.light;
      const ink = a => light ? `rgba(90,110,170,${a * 0.9})` : `rgba(255,255,255,${a})`;
      // "Bokeh" y anillos: dan detalle para que se note la refracción del vidrio.
      for (let i = 0; i < 46; i++) {
        const x = r() * W, y = r() * H, rad = 6 + r() * r() * 110;
        ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
        if (r() < 0.55) { ctx.fillStyle = light ? `rgba(255,255,255,${0.35 + r() * 0.4})` : ink(0.03 + r() * 0.09); ctx.fill(); }
        else { ctx.strokeStyle = ink(0.06 + r() * 0.12); ctx.lineWidth = 1 + r() * 2.5; ctx.stroke(); }
      }
      // Curvas suaves tipo "seda"
      ctx.lineWidth = 1.2;
      for (let k = 0; k < 7; k++) {
        ctx.strokeStyle = ink(0.035 + r() * 0.05);
        ctx.beginPath();
        const y0 = r() * H;
        ctx.moveTo(-20, y0);
        ctx.bezierCurveTo(W * 0.3, y0 + (r() - 0.5) * H, W * 0.7, y0 + (r() - 0.5) * H, W + 20, y0 + (r() - 0.5) * H * 0.6);
        ctx.stroke();
      }
    }
    // Versión desenfocada (para el modo lite): reducir y ampliar = desenfoque gratis.
    const bw = Math.max(64, Math.round(W / 4)), bh = Math.max(36, Math.round(H / 4));
    const b = document.createElement('canvas'); b.width = bw; b.height = bh;
    const bctx = b.getContext('2d');
    if ('filter' in bctx) {
      bctx.filter = 'blur(9px) saturate(150%)';
      bctx.drawImage(c, -20, -20, bw + 40, bh + 40);
      bctx.filter = 'none';
    } else {
      const tiny = document.createElement('canvas'); tiny.width = 40; tiny.height = Math.round(40 * H / W);
      tiny.getContext('2d').drawImage(c, 0, 0, tiny.width, tiny.height);
      bctx.imageSmoothingQuality = 'high';
      bctx.drawImage(tiny, 0, 0, bw, bh);
    }
    const [u1, u2] = await Promise.all([canvasToUrl(c), canvasToUrl(b)]);
    wallUrls.forEach(u => URL.revokeObjectURL(u));
    wallUrls = [u1, u2];
    root.style.setProperty('--wall', `url(${u1})`);
    root.style.setProperty('--wall-blur', `url(${u2})`);
    root.dataset.theme = theme;
  }

  // ---------------------------------------------------------------- refracción (modo ultra)
  let svgHost = null;
  const filters = new Map();
  let ro = null, mo = null;

  function ensureSvg() {
    if (svgHost) return;
    svgHost = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgHost.setAttribute('width', '0'); svgHost.setAttribute('height', '0');
    svgHost.setAttribute('aria-hidden', 'true');
    svgHost.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(svgHost);
  }

  /** Genera el mapa de desplazamiento de un rectángulo redondeado: bisel convexo en los bordes. */
  function displacementMap(w, h, radius, bezel) {
    const s = 0.5; // a media resolución: el filtro lo escala
    const cw = Math.max(2, Math.round(w * s)), ch = Math.max(2, Math.round(h * s));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(cw, ch);
    const d = img.data;
    const r = Math.min(radius, w / 2, h / 2) * s, b = Math.max(1, bezel * s);
    const hx = cw / 2, hy = ch / 2;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const px = x + 0.5 - hx, py = y + 0.5 - hy;
        const qx = Math.abs(px) - (hx - r), qy = Math.abs(py) - (hy - r);
        let dist, nx, ny;
        if (qx > 0 && qy > 0) {
          const L = Math.hypot(qx, qy) || 1;
          dist = r - L; nx = (qx / L) * Math.sign(px); ny = (qy / L) * Math.sign(py);
        } else if (qx > qy) {
          dist = r - qx; nx = Math.sign(px); ny = 0;
        } else {
          dist = r - qy; nx = 0; ny = Math.sign(py);
        }
        let k = 0;
        if (dist < b) { const t = 1 - Math.max(0, dist) / b; k = t * t; }
        const i = (y * cw + x) * 4;
        d[i] = 128 - nx * k * 127;
        d[i + 1] = 128 - ny * k * 127;
        d[i + 2] = 128; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  function filterFor(w, h, radius) {
    w = Math.round(w); h = Math.round(h); radius = Math.round(radius);
    const key = `${w}x${h}r${radius}`;
    if (filters.has(key)) return filters.get(key);
    ensureSvg();
    const id = 'lg-' + key;
    const bezel = Math.min(Math.max(radius * 1.1, 14), Math.min(w, h) * 0.32);
    const scale = Math.min(70, Math.max(18, Math.min(w, h) * 0.22));
    const map = displacementMap(w, h, radius, bezel);
    const NS = 'http://www.w3.org/2000/svg';
    const f = document.createElementNS(NS, 'filter');
    f.setAttribute('id', id);
    f.setAttribute('x', '0'); f.setAttribute('y', '0');
    f.setAttribute('width', String(w)); f.setAttribute('height', String(h));
    f.setAttribute('filterUnits', 'userSpaceOnUse');
    f.setAttribute('color-interpolation-filters', 'sRGB');
    const ch = (n, m) => `<feColorMatrix in="d${n}" type="matrix" values="${m}" result="c${n}"/>`;
    f.innerHTML =
      `<feGaussianBlur in="SourceGraphic" stdDeviation="2.2" result="bl"/>` +
      `<feImage href="${map}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>` +
      `<feDisplacementMap in="bl" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="dR"/>` +
      `<feDisplacementMap in="bl" in2="map" scale="${scale * 0.9}" xChannelSelector="R" yChannelSelector="G" result="dG"/>` +
      `<feDisplacementMap in="bl" in2="map" scale="${scale * 0.8}" xChannelSelector="R" yChannelSelector="G" result="dB"/>` +
      ch('R', '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0') +
      ch('G', '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0') +
      ch('B', '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0') +
      `<feBlend in="cR" in2="cG" mode="screen" result="rg"/>` +
      `<feBlend in="rg" in2="cB" mode="screen" result="rgb"/>` +
      `<feColorMatrix in="rgb" type="saturate" values="1.55"/>`;
    svgHost.appendChild(f);
    filters.set(key, id);
    if (filters.size > 80) { // limpieza simple
      const [k0, id0] = filters.entries().next().value;
      filters.delete(k0);
      const old = svgHost.querySelector('#' + CSS.escape(id0)); if (old) old.remove();
    }
    return id;
  }

  function refract(el) {
    if (Glass.quality !== 'ultra' || el.classList.contains('no-refract')) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    if (w < 24 || h < 24 || w * h > 1400 * 900) { el.style.backdropFilter = ''; return; }
    const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20;
    const id = filterFor(w, h, rad);
    el.style.backdropFilter = `url(#${id}) brightness(1.05)`;
  }

  function scan(node) {
    if (!(node instanceof Element)) return;
    const list = node.matches('.glass') ? [node] : [];
    list.push(...node.querySelectorAll('.glass'));
    for (const el of list) {
      if (!el.__glass) { el.__glass = true; ro && ro.observe(el); }
      refract(el);
    }
  }

  function startUltra() {
    if (!ro) ro = new ResizeObserver(entries => { for (const e of entries) refract(e.target); });
    if (!mo) mo = new MutationObserver(muts => { for (const m of muts) m.addedNodes.forEach(scan); });
    mo.observe(document.body, { childList: true, subtree: true });
    scan(document.body);
  }
  function stopUltra() {
    if (mo) mo.disconnect();
    if (ro) ro.disconnect();
    document.querySelectorAll('.glass').forEach(el => { el.style.backdropFilter = ''; el.__glass = false; });
  }

  // ---------------------------------------------------------------- brillo especular interactivo
  function onPointer(e) {
    if (Glass.quality === 'lite') return;
    const el = e.target.closest && e.target.closest('.glass');
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
    el.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
  }

  const Glass = {
    quality: 'lite',
    themes: Object.keys(THEMES),
    detect: detectQuality,
    setQuality(q) {
      const real = !q || q === 'auto' ? detectQuality() : q;
      if (real === this.quality && root.classList.contains('q-' + real)) return real;
      root.classList.remove('q-lite', 'q-balanced', 'q-ultra');
      root.classList.add('q-' + real);
      this.quality = real;
      if (real === 'ultra') startUltra(); else stopUltra();
      return real;
    },
    setWallpaper: paintWallpaper,
    isLight,
    refresh() { if (this.quality === 'ultra') scan(document.body); }
  };

  document.addEventListener('pointermove', onPointer, { passive: true });
  document.addEventListener('pointerdown', onPointer, { passive: true });
  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { if (Glass._theme) paintWallpaper(Glass._theme, Glass._photo); }, 400);
  });
  const origSet = paintWallpaper;
  Glass.setWallpaper = (theme, photo) => { Glass._theme = theme; Glass._photo = photo; return origSet(theme, photo); };

  window.Glass = Glass;
})();

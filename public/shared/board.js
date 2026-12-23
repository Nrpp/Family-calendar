/* Pizarra compartida: dibuja trazos normalizados (0..10000) sobre un lienzo 16:9.
 * La usan la pantalla y el mando; los trazos se transmiten en vivo mientras se dibujan. */
(function () {
  const ASPECT = 16 / 9;
  const N = 10000;

  class Board {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.strokes = [];
      this.live = new Map();
      this.opts = opts;
      this.dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr || 2);
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(canvas.parentElement || canvas);
      this.resize();
    }
    destroy() { this.ro.disconnect(); }
    resize() {
      const host = this.canvas.parentElement;
      const bw = host.clientWidth, bh = host.clientHeight;
      if (!bw || !bh) return;
      let w = bw, h = bw / ASPECT;
      if (h > bh) { h = bh; w = bh * ASPECT; }
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
      this.w = this.canvas.width; this.h = this.canvas.height;
      this.redraw();
    }
    scale() { return this.w / 1600; } // grosor relativo al tamaño del lienzo
    setStrokes(strokes) { this.strokes = strokes || []; this.redraw(); }
    redraw() {
      const c = this.ctx;
      if (!c || !this.w) return;
      c.clearRect(0, 0, this.w, this.h);
      for (const s of this.strokes) this.drawStroke(s, 0, true);
      for (const s of this.live.values()) this.drawStroke(s, 0, true);
    }
    style(s, i) {
      const c = this.ctx;
      const k = this.scale();
      c.globalCompositeOperation = s.tool === 'eraser' ? 'destination-out' : 'source-over';
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.globalAlpha = s.tool === 'marker' ? 0.45 : 1;
      c.lineWidth = Math.max(1, (s.size || 4) * k * (s.tool === 'marker' ? 2.6 : s.tool === 'eraser' ? 4 : 1));
      let col = s.color || '#fff';
      // Tinta adaptable: el blanco se dibuja oscuro en los temas claros (si no, no se vería)
      if ((col === '#ffffff' || col === '#fff') && document.documentElement.classList.contains('light')) col = '#1e2440';
      if (col === 'rainbow') col = `hsl(${(i * 6) % 360} 95% 65%)`;
      c.strokeStyle = col; c.fillStyle = col;
      c.shadowBlur = s.tool === 'neon' && !this.opts.lite ? 14 * k : 0;
      c.shadowColor = col;
    }
    pt(p) { return [p[0] / N * this.w, p[1] / N * this.h]; }
    /** Dibuja el trazo desde el índice `from` (dibujo incremental en vivo). */
    drawStroke(s, from = 0, full = false) {
      const c = this.ctx, pts = s.pts;
      if (!pts || !pts.length) return;
      const rainbow = s.color === 'rainbow';
      if (pts.length === 1 || (full && pts.length < 3 && !rainbow)) {
        this.style(s, 0);
        const [x, y] = this.pt(pts[0]);
        if (pts.length === 1) {
          c.beginPath(); c.arc(x, y, c.lineWidth / 2, 0, Math.PI * 2); c.fill();
        } else {
          const [x2, y2] = this.pt(pts[1]);
          c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke();
        }
        this.reset(); return;
      }
      if (full && !rainbow) {
        this.style(s, 0);
        c.beginPath();
        let [x0, y0] = this.pt(pts[0]);
        c.moveTo(x0, y0);
        for (let i = 1; i < pts.length - 1; i++) {
          const [x1, y1] = this.pt(pts[i]); const [x2, y2] = this.pt(pts[i + 1]);
          c.quadraticCurveTo(x1, y1, (x1 + x2) / 2, (y1 + y2) / 2);
        }
        const [xl, yl] = this.pt(pts[pts.length - 1]);
        c.lineTo(xl, yl);
        c.stroke();
        this.reset(); return;
      }
      for (let i = Math.max(1, from); i < pts.length; i++) {
        this.style(s, i);
        const a = this.pt(pts[i - 2] || pts[i - 1]), b = this.pt(pts[i - 1]), d = this.pt(pts[i]);
        c.beginPath();
        c.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        c.quadraticCurveTo(b[0], b[1], (b[0] + d[0]) / 2, (b[1] + d[1]) / 2);
        c.stroke();
      }
      this.reset();
    }
    reset() { const c = this.ctx; c.globalAlpha = 1; c.shadowBlur = 0; c.globalCompositeOperation = 'source-over'; }

    // --- trazos en vivo (de otros dispositivos o propios)
    liveStart(s) { s.pts = s.pts || []; this.live.set(s.id, s); this.drawStroke(s, 0); }
    liveMove(id, pts) {
      const s = this.live.get(id);
      if (!s) return;
      const from = s.pts.length;
      s.pts.push(...pts);
      this.drawStroke(s, from);
    }
    liveEnd(id) {
      const s = this.live.get(id);
      if (!s) return;
      this.live.delete(id);
      this.strokes.push(s);
    }

    /** Convierte un evento de puntero a coordenadas normalizadas. */
    norm(e) {
      const r = this.canvas.getBoundingClientRect();
      return [Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * N), Math.round(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * N)];
    }

    /** Activa el dibujo con el dedo/ratón. getStyle() devuelve {color,size,tool,member}. */
    enableDrawing(getStyle, send) {
      let cur = null, buf = [], timer = null;
      const flush = () => { if (cur && buf.length) { send({ t: 'draw', phase: 'move', id: cur.id, pts: buf }); buf = []; } };
      const cv = this.canvas;
      cv.style.touchAction = 'none';
      cv.addEventListener('pointerdown', e => {
        if (cur) return;
        cv.setPointerCapture(e.pointerId);
        const st = getStyle();
        cur = Object.assign({ id: FC.uid(), pts: [this.norm(e)] }, st);
        this.liveStart(Object.assign({}, cur, { pts: cur.pts.slice() }));
        send({ t: 'draw', phase: 'start', id: cur.id, color: cur.color, size: cur.size, tool: cur.tool, member: cur.member, pts: cur.pts });
        timer = setInterval(flush, 50);
      });
      cv.addEventListener('pointermove', e => {
        if (!cur) return;
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        const pts = [];
        for (const ev of evs.length ? evs : [e]) {
          const p = this.norm(ev);
          const last = cur.pts[cur.pts.length - 1];
          if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 12) continue;
          cur.pts.push(p); pts.push(p);
        }
        if (pts.length) { this.liveMove(cur.id, pts); buf.push(...pts); }
        if (this.opts.onCursor) this.opts.onCursor(cur.pts[cur.pts.length - 1]);
      });
      const end = () => {
        if (!cur) return;
        clearInterval(timer); flush();
        send({ t: 'draw', phase: 'end', id: cur.id });
        this.liveEnd(cur.id);
        cur = null;
      };
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', end);
    }

    /** Miniatura PNG (para la galería de pizarras). */
    static thumb(strokes, w = 320) {
      const c = document.createElement('canvas');
      const holder = document.createElement('div');
      holder.style.cssText = `position:absolute;left:-9999px;width:${w}px;height:${w / ASPECT}px`;
      holder.appendChild(c); document.body.appendChild(holder);
      const b = new Board(c, { maxDpr: 1, lite: true });
      b.setStrokes(strokes);
      const url = c.toDataURL('image/png');
      b.destroy(); holder.remove();
      return url;
    }
  }
  Board.ASPECT = ASPECT;
  Board.COLORS = ['#ffffff', '#ffd166', '#ff6b9a', '#7ee0ff', '#5cf2a5', '#c9a7ff', '#ffa94d', '#ff4d4d', '#1e1e2e', 'rainbow'];
  Board.TOOLS = [
    { id: 'pen', label: 'Boli', icon: '✏️' },
    { id: 'marker', label: 'Rotulador', icon: '🖍️' },
    { id: 'neon', label: 'Neón', icon: '✨' },
    { id: 'eraser', label: 'Goma', icon: '🧽' }
  ];
  window.Board = Board;
})();

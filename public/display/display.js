/* Pantalla principal del calendario familiar (Raspberry Pi en modo kiosco). */
(function () {
  const { html, raw, $, $$, ymd, hm, parseLocal, addDays, startOfDay, sameDay, daysBetween, startOfWeek, fmt, cap,
    DAYS_SHORT, relDay, inWords, ago, mmss, occurrences, allEvents, eventTitle, wIcon, wText } = FC;

  const params = new URLSearchParams(location.search);
  if (params.has('kiosk')) document.documentElement.classList.add('kiosk');

  const VIEWS = [
    { id: 'home', icon: '🏠', label: 'Inicio' },
    { id: 'calendar', icon: '📅', label: 'Calendario' },
    { id: 'board', icon: '🎨', label: 'Pizarra' },
    { id: 'notes', icon: '📝', label: 'Notas' },
    { id: 'house', icon: '🛒', label: 'Hogar' },
    { id: 'family', icon: '💞', label: 'Familia' },
    { id: 'photos', icon: '🖼️', label: 'Fotos' },
    { id: 'extras', icon: '✨', label: 'Más' }
  ];
  let current = 'home';
  const cal = { mode: 'month', anchor: new Date(), sel: startOfDay(new Date()) };
  const S = () => FC.state;
  const safeColor = c => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#7ee0ff';
  const mem = id => FC.member(id);
  const okPhoto = p => typeof p === 'string' && p.length < 200000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p);
  const avatar = (m, cls = '') => m ? html`<span class="avatar ${cls} ${okPhoto(m.photo) ? 'ph' : ''}" style="--c:${safeColor(m.color)}" title="${m.name}">${okPhoto(m.photo) ? html`<img src="${m.photo}" alt="">` : m.emoji || m.name[0]}</span>` : '';
  const evColor = ev => safeColor(ev.color || (FC.typeOf(ev) === 'festivo' && !(ev.memberIds || []).length ? '#ff7b72' : '') || (mem((ev.memberIds || [])[0]) || {}).color || (ev.external ? '#c9a7ff' : '#7ee0ff'));
  const occIndex = new Map();
  // Herramientas de casa en «Más»: lo próximo, hábitos, objetivos y huchas
  function houseCards(st, now) {
    const H = window.FCH, due = H.dueList(st, { horizon: 14 }).slice(0, 7);
    const habits = st.habits || [], goals = st.goals || [], k = ymd(now);
    const kids = (st.members || []).filter(m => (st.piggy || []).some(p => p.member === m.id));
    return html`<section class="card glass"><header><h2>🧰 Próximo en casa</h2></header><div class="body scroll">
        ${due.length ? due.map(x => html`<div class="tip-row"><i>${x.tool.icon}</i><span><b>${x.title}</b> · <span class="${x.days < 0 ? 'h-bad' : ''}">${H.dueText(x)}</span></span></div>`) : html`<div class="empty">Nada que caduque o venza en dos semanas ✨</div>`}</div></section>
      ${habits.length || goals.length || kids.length ? html`<section class="card glass"><header><h2>🎯 Hábitos y metas</h2></header><div class="body scroll">
        ${habits.slice(0, 5).map(h => { const m = mem(h.member); return html`<div class="tip-row"><i>${(h.checks || {})[k] ? '✅' : '⬜'}</i><span>${h.emoji || ''} <b>${h.text}</b>${m ? ' · ' + m.name : ''} · 🔥 ${H.habitStreak(h)}</span></div>`; })}
        ${goals.slice(0, 3).map(g => html`<div class="col" style="gap:.3rem"><span>🎯 <b>${g.text}</b> · ${H.num(g.cur)}/${H.num(g.target)} ${g.unit || ''}</span><div class="poll-opt" style="height:10px"><i style="width:${Math.round(Math.min(1, H.num(g.cur) / (H.num(g.target) || 1)) * 100)}%"></i></div></div>`)}
        ${kids.map(m => html`<div class="tip-row"><i>🐷</i><span><b>${m.name}</b> tiene ${H.euro(H.piggy(st, m.id))}</span></div>`)}</div></section>` : ''}`;
  }

  // ------------------------------------------------------------------ dock
  function renderDock() {
    $('#dock').innerHTML = html`${VIEWS.map(v => html`<button class="${v.id === current ? 'on' : ''}" data-go="${v.id}"><i>${v.icon}</i>${v.label}</button>`)}`.s;
  }
  function go(id) {
    if (!VIEWS.some(v => v.id === id)) return;
    if (id === current) { dirty.add(id); schedule(); return; }
    current = id;
    renderDock();
    schedule(true);
  }

  // ------------------------------------------------------------------ render
  // Cada apartado tiene su propio contenedor y se conserva al cambiar de apartado:
  // solo se vuelve a dibujar si sus datos han cambiado (clave para que la Pi 3 vaya fluida).
  let raf = 0, fresh = false;
  const panes = {};
  const dirty = new Set(VIEWS.map(v => v.id));
  function pane(id) {
    if (!panes[id]) {
      const el = document.createElement('div');
      el.className = 'pane'; el.dataset.view = id;
      $('#view').appendChild(el);
      panes[id] = el;
    }
    return panes[id];
  }
  // Prepara en segundo plano los apartados ocultos que estén desactualizados, de uno en uno
  // y solo cuando el navegador está libre: así el primer cambio de apartado también es instantáneo.
  let idleT = 0;
  const idle = window.requestIdleCallback || (fn => setTimeout(() => fn({ timeRemaining: () => 8 }), 50));
  function prerenderSoon() {
    clearTimeout(idleT);
    idleT = setTimeout(() => idle(prerenderOne, { timeout: 4000 }), 1200);
  }
  function prerenderOne() {
    if (!S() || saverOn || S().settings.perf) return; // en modo rendimiento solo se pinta la pestaña que se ve
    const id = VIEWS.map(v => v.id).find(v => v !== current && v !== 'board' && dirty.has(v));
    if (!id) return;
    const el = pane(id);
    el.hidden = true;
    dirty.delete(id);
    el.innerHTML = `<div class="view v-${id}">${(RENDER[id] || RENDER.home)().s}</div>`;
    el.dataset.glass = '1';
    prerenderSoon();
  }
  // Que nada salga cortado: lo que no cabe entero en una tarjeta se esconde y se indica «+N más».
  function fitCards(root) {
    for (const body of root.querySelectorAll('[data-fit]')) {
      body.querySelectorAll('.fit-more').forEach(x => x.remove());
      body.querySelectorAll('[data-fithide]').forEach(x => { x.hidden = false; delete x.dataset.fithide; });
      if (body.scrollHeight <= body.clientHeight + 1) continue;
      const agenda = body.dataset.fit === 'agenda';
      let hiddenN = 0, guard = 200;
      const items = () => agenda ? [...body.querySelectorAll('.ev:not([hidden])')] : [...body.children].filter(x => !x.hidden && !x.classList.contains('fit-more'));
      const more = document.createElement('div'); more.className = 'more fit-more';
      body.appendChild(more);
      while (body.scrollHeight > body.clientHeight + 1 && guard--) {
        const list = items(); if (list.length <= 1) break;
        const last = list[list.length - 1];
        last.hidden = true; last.dataset.fithide = '1'; hiddenN++;
        if (agenda) {
          const g = last.closest('.day-group');
          if (g && !g.querySelector('.ev:not([hidden])')) { g.hidden = true; g.dataset.fithide = '1'; g.querySelectorAll('.more').forEach(m => { m.hidden = true; m.dataset.fithide = '1'; }); }
        }
        more.textContent = `+${hiddenN} más`;
      }
      if (!hiddenN) more.remove();
    }
  }
  window.addEventListener('resize', () => { const el = panes[current]; if (el) { fitCards(el); setupScrolls(el); } });

  function schedule(isNew) {
    if (isNew) fresh = true;
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; renderView(); });
  }
  function renderView() {
    if (!S()) return;
    const el = pane(current);
    for (const [id, p] of Object.entries(panes)) p.hidden = id !== current;
    if (current === 'board') { mountBoard(el); dirty.delete('board'); }
    else if (dirty.has(current)) {
      dirty.delete(current);
      el.innerHTML = `<div class="view v-${current}">${(RENDER[current] || RENDER.home)().s}</div>`;
      Glass.refresh();
    } else if (el.dataset.glass) Glass.refresh();
    delete el.dataset.glass;
    prerenderSoon();
    fitCards(el);
    setupScrolls(el);
    const v = el.firstElementChild;
    if (v) {
      v.classList.remove('anim');
      if (fresh && Glass.quality !== 'lite') { void v.offsetWidth; v.classList.add('anim'); }
    }
    fresh = false;
  }

  function evRow(o, now) {
    const ev = o.ev;
    occIndex.set(o.key, o);
    const isNow = !o.allDay && o.start <= now && o.end > now;
    const past = o.end <= now;
    const who = (ev.memberIds || []).map(mem).filter(Boolean);
    return html`<div class="ev ${isNow ? 'now' : ''} ${past ? 'past' : ''}" style="--c:${evColor(ev)}" data-ev="${o.key}">
      <div class="when">${o.allDay ? raw('Todo<small>el día</small>') : html`${hm(o.start)}<small>${isNow ? 'ahora' : hm(o.end)}</small>`}</div>
      <div class="grow"><div class="what ellipsis">${ev.emoji ? ev.emoji + ' ' : ''}${eventTitle(o)}</div>
      ${ev.location ? html`<div class="where ellipsis">📍 ${ev.location}</div>` : ''}</div>
      <div class="who">${who.map(m => avatar(m, 'sm'))}</div></div>`;
  }

  const RENDER = {
    home() {
      const st = S(), now = new Date();
      const nDays = Math.max(1, Math.min(31, +st.settings.homeDays || 8));
      const from = startOfDay(now), to = addDays(from, nDays);
      const occ = occurrences(allEvents(st), from, to);
      const groups = [];
      for (let i = 0; i < nDays; i++) {
        const d = addDays(from, i);
        const list = occ.filter(o => o.start < addDays(d, 1) && o.end > d && (i === 0 || sameDay(o.start, d) || o.allDay));
        if (i < 2 || list.length) groups.push({ d, list });
      }
      let budget = 30;
      const agenda = groups.map(g => {
        if (budget <= 0) return '';
        const items = g.list.slice(0, Math.max(1, budget));
        budget -= items.length + 1;
        const fest = g.list.find(o => FC.typeOf(o.ev) === 'festivo');
        return html`<div class="day-group"><div class="tag ${fest ? 'holiday' : ''}">${relDay(g.d, now)} · ${fmt(g.d, { day: 'numeric', month: 'long' })}${fest ? ' · 🎉 Festivo' : ''}</div>
          ${items.length ? items.map(o => evRow(o, now)) : html`<div class="muted" style="padding:.2rem .4rem">Nada planeado ✨</div>`}
          ${g.list.length > items.length ? html`<div class="more">+${g.list.length - items.length} más</div>` : ''}</div>`;
      });

      const notes = (st.notes || []).filter(n => !n.expires || n.expires >= ymd(now)).slice().sort((a, b) => (b.pinned - a.pinned) || (b.created - a.created)).slice(0, 8);
      const today = ymd(now), tomorrow = ymd(addDays(now, 1));
      const meal = (d, slot) => ((st.meals || []).find(m => m.date === d && m.slot === slot) || {}).text;
      const tips = FC.assistantTips(st, FC.weather, now);
      const [quote, author] = FC.quoteOfDay();
      const moods = (st.moods || {})[today] || {};
      const pend = (st.shopping || []).filter(x => !x.done);

      // «Ahora mismo»: el estado, el mensaje y la carita de cada uno (solo si alguien ha puesto algo)
      const nowRows = (st.members || []).map(m => { const ss = (st.statuses || {})[m.id], sd = ss && ss.status && FC.STATUSES.find(x => x.id === ss.status); return { m, ss, sd, mood: moods[m.id] }; }).filter(x => x.sd || x.mood).slice(0, 4);
      const nowCard = nowRows.length ? html`<section class="card glass now-mini"><header><h2>💬 Ahora mismo</h2></header><div class="now-list">
          ${nowRows.map(x => html`<div class="now-row" style="--c:${safeColor(x.m.color)}">${avatar(x.m)}<b class="now-name">${x.m.name}</b>
            ${x.mood ? html`<span class="now-mood" title="${FC.MOOD_LABEL[x.mood] || ''}">${x.mood}</span>` : ''}
            <span class="now-msg">${x.sd ? html`${x.sd.emoji} ${x.ss.text || x.sd.label}` : html`<span class="muted">${FC.MOOD_LABEL[x.mood] || ''}</span>`}</span></div>`)}
        </div></section>` : '';

      return html`<div class="home view-inner" style="height:100%">
        <div class="stack left">
        <section class="card glass agenda grow"><header><h2>📅 Agenda</h2><span class="chip">${occ.filter(o => sameDay(o.start, now) && !o.allDay && o.end > now).length} hoy</span></header>
          <div class="body scroll">${agenda}</div></section>
        ${nowCard}
        </div>
        <div class="stack">
        <section class="card glass wx">${weatherCard()}</section>
        <section class="card glass tips grow"><header><h2>🧠 Asistente</h2>${tips.length > 1 ? html`<span class="chip">${tips.length}</span>` : ''}</header><div class="body tips-scroll" data-scroll="tips">
          ${tips.length ? tips.map(t => html`<div class="tip-row"><i>${t.icon}</i><span>${t.text}</span></div>`) : html`<div class="tip-row"><i>💬</i><span><b>«${quote}»</b> <span class="muted">— ${author}</span></span></div>`}
        </div></section>
        <section class="card glass menu"><header><h2>🍽️ Menú</h2><span class="chip">🛒 ${pend.length} en la lista</span></header>
          <div class="meal-row">
            <div><span class="tag">🥗 Comida</span><b>${meal(today, 'comida') || '—'}</b></div>
            <div><span class="tag">🍲 Cena</span><b>${meal(today, 'cena') || '—'}</b></div>
            <div><span class="tag">📆 Mañana</span><b>${[meal(tomorrow, 'comida'), meal(tomorrow, 'cena')].filter(Boolean).join(' · ') || '—'}</b></div>
          </div></section>
        </div>
        <div class="stack">
        <section class="card glass notes-mini grow"><header><h2>📝 Notas</h2><span class="chip">${(st.notes || []).length}</span></header><div class="body scroll">
          ${notes.length ? notes.map(miniNote) : html`<div class="empty">Escribe una nota desde el móvil ✍️</div>`}
        </div></section>
        <section class="card glass family-mini"><header><h2>💞 Familia</h2></header><div class="body fam-body">
          ${(st.members || []).slice(0, 4).map(m => { const ss = (st.statuses || {})[m.id], sd = ss && ss.status && FC.STATUSES.find(x => x.id === ss.status); return html`<div class="fam-row">${avatar(m)}<span class="fam-who"><b>${m.name}</b>${sd && !nowRows.length ? html`<small class="fam-st">${sd.emoji} ${ss.text || sd.label}</small>` : ''}</span><span class="mood">${nowRows.length ? '' : moods[m.id] || ''}</span>
            <span class="pts">⭐ ${FC.points(st, m.id)}</span></div>`; })}
          <div class="qod muted">💬 ${FC.questionOfDay()}</div>
        </div></section>
        </div>
      </div>`;
    },

    calendar() {
      const st = S(), now = new Date();
      const ws = st.settings.weekStart ?? 1;
      const evs = allEvents(st);
      let main;
      const title = cal.mode === 'month' ? cap(fmt(cal.anchor, { month: 'long', year: 'numeric' }))
        : cal.mode === 'week' ? (() => { const s = startOfWeek(cal.anchor, ws); const e = addDays(s, 6); return `${s.getDate()} ${fmt(s, { month: 'short' })} – ${e.getDate()} ${fmt(e, { month: 'short', year: 'numeric' })}`; })()
          : 'Próximos 30 días';

      if (cal.mode === 'month') {
        const first = new Date(cal.anchor.getFullYear(), cal.anchor.getMonth(), 1);
        const start = startOfWeek(first, ws), end = addDays(start, 42);
        const occ = occurrences(evs, start, end);
        const buckets = {};
        for (const o of occ) {
          occIndex.set(o.key, o);
          let d = startOfDay(o.start); let guard = 0;
          do { (buckets[ymd(d)] = buckets[ymd(d)] || []).push(o); d = addDays(d, 1); } while (d < o.end && guard++ < 40);
        }
        const dows = []; for (let i = 0; i < 7; i++) dows.push(DAYS_SHORT[(ws + i) % 7]);
        const cells = [];
        for (let i = 0; i < 42; i++) {
          const d = addDays(start, i), k = ymd(d), list = buckets[k] || [];
          const cls = [d.getMonth() !== cal.anchor.getMonth() ? 'other' : '', sameDay(d, now) ? 'today' : '', sameDay(d, cal.sel) ? 'sel' : '', list.some(o => FC.typeOf(o.ev) === 'festivo') ? 'holiday' : ''].join(' ');
          cells.push(html`<div class="cell ${cls}" data-day="${k}"><div class="n"><span>${d.getDate()}</span></div>
            ${list.slice(0, 3).map(o => html`<div class="pill" style="--c:${evColor(o.ev)}">${o.allDay ? '' : hm(o.start) + ' '}${o.ev.emoji || ''}${eventTitle(o)}</div>`)}
            ${list.length > 3 ? html`<div class="more">+${list.length - 3}</div>` : ''}</div>`);
        }
        main = html`<div class="month">${dows.map(d => html`<div class="dow">${d}</div>`)}${cells}</div>`;
      } else if (cal.mode === 'week') {
        const start = startOfWeek(cal.anchor, ws);
        const H0 = 7, H1 = 23, span = H1 - H0;
        const occ = occurrences(evs, start, addDays(start, 7));
        const heads = [], alld = [], cols = [];
        for (let i = 0; i < 7; i++) {
          const d = addDays(start, i);
          const dayOcc = occ.filter(o => o.start < addDays(d, 1) && o.end > d);
          heads.push(html`<div class="wh ${sameDay(d, now) ? 'today' : ''} ${dayOcc.some(o => FC.typeOf(o.ev) === 'festivo') ? 'holiday' : ''}" data-day="${ymd(d)}"><small class="muted">${DAYS_SHORT[d.getDay()]}</small><b>${d.getDate()}</b></div>`);
          alld.push(html`<div class="allday">${dayOcc.filter(o => o.allDay).map(o => html`<div class="pill" style="--c:${evColor(o.ev)}">${o.ev.emoji || ''}${eventTitle(o)}</div>`)}</div>`);
          const timed = dayOcc.filter(o => !o.allDay);
          // reparto en columnas si se solapan
          const lanes = [];
          const blocks = timed.map(o => {
            occIndex.set(o.key, o);
            const s = Math.max(H0, o.start.getHours() + o.start.getMinutes() / 60 + (sameDay(o.start, d) ? 0 : -24));
            const e = Math.min(H1, (sameDay(o.end, d) ? o.end.getHours() + o.end.getMinutes() / 60 : 24));
            let lane = lanes.findIndex(x => x <= s); if (lane < 0) { lane = lanes.length; lanes.push(e); } else lanes[lane] = e;
            return { o, s, e: Math.max(e, s + 0.5), lane };
          });
          const nl = Math.max(1, lanes.length);
          const nowTop = sameDay(d, now) ? ((now.getHours() + now.getMinutes() / 60 - H0) / span * 100) : -1;
          cols.push(html`<div class="daycol" data-day="${ymd(d)}">
            ${Array.from({ length: span }, (_, h) => html`<div class="line" style="top:${(h / span * 100).toFixed(3)}%"></div>`)}
            ${blocks.map(b => html`<div class="blk" data-ev="${b.o.key}" style="--c:${evColor(b.o.ev)};top:${((b.s - H0) / span * 100).toFixed(2)}%;height:${((b.e - b.s) / span * 100).toFixed(2)}%;left:${(3 + b.lane * 94 / nl).toFixed(1)}%;right:auto;width:${(94 / nl - 1).toFixed(1)}%">
              ${b.o.ev.emoji || ''}${eventTitle(b.o)}<small>${hm(b.o.start)}–${hm(b.o.end)}</small></div>`)}
            ${nowTop >= 0 && nowTop <= 100 ? html`<div class="nowline" style="top:${nowTop.toFixed(2)}%"></div>` : ''}
          </div>`);
        }
        main = html`<div class="week"><div></div>${heads}<div></div>${alld}
          <div class="hours">${Array.from({ length: span }, (_, h) => html`<div class="h" style="top:${(h / span * 100).toFixed(3)}%">${H0 + h}:00</div>`)}</div>${cols}</div>`;
      } else {
        const from = startOfDay(now);
        const occ = occurrences(evs, from, addDays(from, 30));
        let lastDay = '';
        main = html`<div class="agenda-list">${occ.length ? occ.map(o => {
          const k = ymd(o.start < from ? from : o.start);
          const head = k !== lastDay ? html`<div class="tag" style="margin-top:.6rem">${relDay(parseLocal(k), now)} · ${fmt(parseLocal(k), { day: 'numeric', month: 'long' })}</div>` : '';
          lastDay = k;
          return html`${head}${evRow(o, now)}`;
        }) : html`<div class="empty">No hay nada en los próximos 30 días</div>`}</div>`;
      }

      const sel = cal.sel;
      const selOcc = occurrences(evs, sel, addDays(sel, 1));
      return html`<div class="calendar" style="height:100%">
        <section class="cal-main glass">
          <div class="cal-head"><h2>${title}</h2>
            <div class="seg">${[['month', 'Mes'], ['week', 'Semana'], ['agenda', 'Agenda']].map(([k, l]) => html`<button class="${cal.mode === k ? 'on' : ''}" data-calmode="${k}">${l}</button>`)}</div>
            <button class="btn icon glass press" data-cal="-1">‹</button><button class="btn glass press" data-cal="0">Hoy</button><button class="btn icon glass press" data-cal="1">›</button>
          </div>${main}
        </section>
        <aside class="side glass"><div class="tag">${relDay(sel, now)}</div><h3>${cap(fmt(sel, { weekday: 'long', day: 'numeric', month: 'long' }))}</h3>
          <div class="agenda-list">${selOcc.length ? selOcc.map(o => evRow(o, now)) : html`<div class="empty">Día libre 🌿</div>`}</div>
          ${weatherForDay(sel)}
        </aside>
      </div>`;
    },

    notes() {
      const st = S(), t = ymd(new Date());
      const notes = (st.notes || []).filter(n => !n.expires || n.expires >= t).slice().sort((a, b) => (b.pinned - a.pinned) || (b.created - a.created));
      if (!notes.length) return html`<div class="glass card" style="height:100%;justify-content:center;align-items:center"><div class="big-emoji">📝</div><h2>El muro está vacío</h2><p class="muted">Deja un mensaje desde el móvil: texto, dibujo o para alguien en concreto.</p></div>`;
      return html`<div class="wall">${notes.map(n => {
        const a = mem(n.author), to = mem(n.to);
        return html`<article class="note ${to ? 'to' : ''}" style="--nc:${FC.NOTE_COLORS[n.color] || FC.NOTE_COLORS.yellow};${to ? '--c:' + safeColor(to.color) : ''}" data-note="${n.id}">
          ${n.pinned ? html`<span class="pin">📌</span>` : ''}
          ${to ? html`<div class="tag" style="color:#333">Para ${to.emoji} ${to.name}</div>` : ''}
          ${n.text ? html`<div class="txt ${n.style === 'hand' ? 'hand' : ''}">${n.text}</div>` : ''}
          ${n.img && /^data:image\/(png|jpeg|webp);base64,/.test(n.img) ? html`<img src="${n.img}" alt="">` : ''}
          <div class="meta">${a ? avatar(a, 'sm') : ''}<span>${a ? a.name : ''} · ${ago(n.created)}</span>
            <span class="reacts">${Object.entries(n.reactions || {}).map(([e, c]) => html`<span>${e} ${c}</span>`)}</span></div>
        </article>`;
      })}</div>`;
    },

    house() {
      const st = S(), now = new Date();
      const shop = (st.shopping || []);
      const cats = {};
      for (const it of shop) (cats[it.cat || 'otros'] = cats[it.cat || 'otros'] || []).push(it);
      const ws = startOfWeek(now, st.settings.weekStart ?? 1);
      const meal = (d, slot) => ((st.meals || []).find(m => m.date === d && m.slot === slot) || {}).text || '';
      const chores = st.chores || [];
      return html`<div class="homeview" style="height:100%">
        <section class="card glass"><header><h2>🛒 Lista de la compra</h2><span class="chip">${shop.filter(x => !x.done).length} pendientes</span></header>
          <div class="body scroll">${shop.length ? Object.entries(cats).map(([c, items]) => html`<div class="tag catlabel">${c}</div>
            ${items.sort((a, b) => a.done - b.done).map(it => html`<div class="li press" data-shop="${it.id}"><span class="check ${it.done ? 'on' : ''}"></span>
              <span class="grow ${it.done ? 'done-text' : ''}">${it.text}</span><span class="qty">${it.qty || ''}</span></div>`)}`) : html`<div class="empty">Lista vacía 🎉</div>`}</div></section>
        <section class="card glass"><header><h2>🧹 Tareas</h2><span class="chip">${chores.filter(c => FC.choreDone(c)).length}/${chores.length} hechas</span></header>
          <div class="body scroll">${chores.length ? chores.map(c => {
            const done = FC.choreDone(c), who = mem(done ? c.doneBy : c.memberId);
            return html`<div class="li press" data-chore="${c.id}"><span class="check ${done ? 'on' : ''}"></span><span class="emoji">${c.emoji || '✅'}</span>
              <span class="grow"><span class="${done ? 'done-text' : ''}">${c.title}</span><br><small class="muted">${c.freq === 'weekly' ? 'Semanal' : c.freq === 'once' ? 'Una vez' : 'Diaria'} · +${c.points || 0} ⭐</small></span>${who ? avatar(who, 'sm') : html`<span class="chip">Cualquiera</span>`}</div>`;
          }) : html`<div class="empty">Sin tareas</div>`}</div></section>
        <section class="card glass"><header><h2>🍽️ Menú de la semana</h2></header>
          <div class="body"><div class="meals"><div></div><div class="h">Comida</div><div class="h">Cena</div>
          ${Array.from({ length: 7 }, (_, i) => { const d = addDays(ws, i), k = ymd(d), t = sameDay(d, now) ? 'today' : '';
            return html`<div class="d ${t}">${cap(DAYS_SHORT[d.getDay()])}<small>${d.getDate()}</small></div><div class="m ${t}">${meal(k, 'comida')}</div><div class="m ${t}">${meal(k, 'cena')}</div>`; })}
          </div></div></section>
      </div>`;
    },

    family() {
      const st = S(), now = new Date(), t = ymd(now);
      const moods = (st.moods || {})[t] || {};
      const statuses = st.statuses || {};
      const cards = (st.members || []).map(m => {
        const s = statuses[m.id] && FC.STATUSES.find(x => x.id === statuses[m.id].status);
        const routines = (st.routines || []).filter(r => r.memberId === m.id);
        const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(now, i - 6); return { d, e: ((st.moods || {})[ymd(d)] || {})[m.id] || '·' }; });
        return html`<section class="card glass member-card">
          ${avatar(m, 'lg')}<h2>${m.name}</h2>
          <div class="row">${s ? html`<span class="chip" style="background:${s.color}33">${s.emoji} ${statuses[m.id].text || s.label}</span>` : html`<span class="chip">Sin estado</span>`}
            ${moods[m.id] ? html`<span class="chip">${moods[m.id]} ${FC.MOOD_LABEL[moods[m.id]] || ''}</span>` : ''}</div>
          <div class="stat"><div><b>⭐ ${FC.points(st, m.id)}</b><small>estrellas</small></div><div><b>🔥 ${FC.streak(st, m.id)}</b><small>racha</small></div></div>
          <div class="mood-week">${week.map(w => html`<span>${w.e}<small>${DAYS_SHORT[w.d.getDay()][0]}</small></span>`)}</div>
          ${routines.map(r => { const p = (r.progress || {})[t] || {}; const done = r.steps.filter(x => p[x.id]).length;
            return html`<div class="routine"><div class="row"><b>${r.emoji || '📋'} ${r.name}</b><span class="grow"></span><small class="muted">${done}/${r.steps.length}</small></div>
              <div class="progress"><i style="width:${r.steps.length ? done / r.steps.length * 100 : 0}%"></i></div>
              <div class="steps">${r.steps.map(x => html`<span class="step ${p[x.id] ? 'on' : ''}" data-step="${r.id}|${x.id}">${x.emoji || '•'} ${x.text}</span>`)}</div></div>`; })}
        </section>`;
      });
      const grat = (st.gratitude || []).slice(-5).reverse();
      const rewards = st.rewards || [];
      cards.push(html`<section class="card glass"><header><h2>🫙 Tarro de gratitud</h2><span class="chip">${(st.gratitude || []).length}</span></header>
        <div class="body jar">${grat.length ? grat.map(g => { const a = mem(g.author); return html`<div class="g">💛 ${g.text} <small class="muted">— ${a ? a.name : ''}</small></div>`; }) : html`<div class="empty">¿Qué agradecéis hoy?</div>`}</div>
        <header><h2>🎁 Recompensas</h2></header>
        <div class="body">${rewards.map(r => html`<div class="tip-row"><i>${r.emoji || '🎁'}</i><span class="grow">${r.title}</span><b>⭐ ${r.cost}</b></div>`)}</div></section>`);
      return html`<div class="familyview" style="height:100%">${cards}</div>`;
    },

    photos() {
      const ph = (S().photos || []).slice().reverse();
      if (!ph.length) return html`<div class="glass card" style="height:100%;justify-content:center;align-items:center"><div class="big-emoji">🖼️</div><h2>Aún no hay fotos</h2><p class="muted">Súbelas desde el móvil: aparecerán aquí y en el salvapantallas.</p></div>`;
      return html`<div class="col" style="height:100%"><div class="row"><h2 class="grow">🖼️ Álbum familiar</h2>${ph.length > 40 ? html`<span class="muted">40 más recientes de ${ph.length}</span>` : ''}<button class="btn glass press" data-saver="1">▶︎ Pase de fotos</button></div>
        <div class="photos">${ph.slice(0, S().settings.perf ? 18 : 40).map(p => html`<div class="ph"><img loading="lazy" decoding="async" src="/photos/${p.file}?w=800" alt="">${p.caption ? html`<span class="glass dark">${p.caption}</span>` : ''}</div>`)}</div></div>`;
    },

    extras() {
      const st = S(), now = new Date(), t = ymd(now);
      const polls = (st.polls || []).filter(p => !p.closed).slice(-2).reverse();
      const cds = (st.countdowns || []).map(c => ({ c, n: daysBetween(now, parseLocal(c.date)) })).filter(x => x.n >= 0).sort((a, b) => a.n - b.n).slice(0, 5);
      const caps = (st.capsules || []).slice().sort((a, b) => a.openDate < b.openDate ? -1 : 1).slice(-4);
      const [quote, author] = FC.quoteOfDay();
      const w = st.settings.wifi || {};
      return html`<div class="extras" style="height:100%">
        <section class="card glass"><header><h2>🗳️ Votaciones</h2></header><div class="body scroll">
          ${polls.length ? polls.map(p => { const votes = Object.entries(p.votes || {}); const total = votes.length || 1;
            return html`<div class="col"><b style="font-size:1.15rem">${p.question}</b>${p.options.map(o => { const vs = votes.filter(v => v[1] === o.id);
              return html`<div class="poll-opt"><i style="width:${(vs.length / total * 100).toFixed(0)}%"></i><span>${o.text}</span><span class="voters">${vs.map(v => mem(v[0])).filter(Boolean).map(m => avatar(m, 'sm'))} <b>${vs.length}</b></span></div>`; })}</div>`; })
            : html`<div class="empty">Crea una votación desde el móvil: «¿Qué cenamos el viernes?»</div>`}</div></section>
        <section class="card glass"><header><h2>⏳ Cuentas atrás</h2></header><div class="body">
          ${cds.length ? cds.map(({ c, n }) => html`<div class="cd"><div class="num">${n === 0 ? '¡HOY!' : n}<small>${n === 0 ? '' : n === 1 ? 'día' : 'días'}</small></div><span class="big-emoji" style="font-size:1.8rem">${c.emoji || '🎉'}</span><div class="grow"><b>${c.title}</b><br><small class="muted">${cap(fmt(parseLocal(c.date), { weekday: 'long', day: 'numeric', month: 'long' }))}</small></div></div>`)
            : html`<div class="empty">Añade cuentas atrás para vacaciones, viajes o fiestas</div>`}</div></section>
        <section class="card glass"><header><h2>💌 Cápsula del tiempo</h2></header><div class="body scroll">
          ${caps.length ? caps.map(c => { const a = mem(c.author), open = !c.locked; const n = daysBetween(now, parseLocal(c.openDate));
            return html`<div class="capsule ${open ? 'open' : ''}"><span class="lock">${open ? '💌' : '🔒'}</span><div class="grow">
              ${open ? html`<b>${c.message}</b>` : html`<b>Mensaje sellado</b>`}<br><small class="muted">${a ? 'De ' + a.name : ''} ${open ? '· abierta el ' + fmt(parseLocal(c.openDate), { day: 'numeric', month: 'short', year: 'numeric' }) : `· se abre en ${n} día${n === 1 ? '' : 's'}`}</small></div></div>`; })
            : html`<div class="empty">Escribid mensajes al futuro: se quedan sellados hasta la fecha elegida.</div>`}</div></section>
        ${window.FCH ? houseCards(st, now) : ''}
        ${voiceCard(st)}
        <section class="card glass"><header><h2>💬 Pregunta del día</h2></header><div class="body">
          <div class="qod" style="font-size:1.6rem">${FC.questionOfDay()}</div>
          <div class="muted" style="margin-top:auto">«${quote}» — ${author}</div></div></section>
        <section class="card glass"><header><h2>📱 Conecta tu móvil</h2></header><div class="body row" style="align-items:center">
          <div class="qr"><img src="/api/pairqr" alt="QR"></div>
          <div class="col"><span class="muted">Escanea el código con la cámara del móvil para usarlo como mando.</span>
            <span class="muted">PIN: <b style="font-size:1.4rem;color:var(--text);letter-spacing:.2em">${st.settings.requirePin ? st.settings.pin : '—'}</b></span>
            <small class="faint" id="remote-url"></small></div></div></section>
        <section class="card glass"><header><h2>📶 WiFi para invitados</h2></header><div class="body row" style="align-items:center">
          ${w.ssid ? html`<div class="qr"><img src="/api/wifiqr?v=${encodeURIComponent(w.ssid + w.pass)}" alt="WiFi"></div><div class="col"><b style="font-size:1.3rem">${w.ssid}</b><span class="muted">Escanea para conectarte sin escribir la contraseña.</span></div>`
            : html`<div class="empty">Configura la WiFi de invitados en Ajustes del mando.</div>`}</div></section>
      </div>`;
    }
  };

  // Pestaña «Más»: lo que se le puede decir a Google Home
  function voiceCard(st) {
    const btns = ((st.settings.voice || {}).buttons || []).filter(b => b && b.name);
    if (!btns.length) return '';
    const icon = b => b.kind === 'star' ? '⭐' : b.kind === 'unstar' ? '➖' : b.kind === 'announce' ? (b.emoji || '📣') : b.kind === 'view' ? '📺' : b.kind === 'tv' ? '📺' : ({ saver: '🖼️', night: '🌙', wake: '☀️', dismiss: '✖️' })[b.arg] || '🎙️';
    return html`<section class="card glass voice-card"><header><h2>🎙️ Dile a Google Home</h2><span class="chip">${btns.length}</span></header><div class="body scroll">
      <div class="vc-say">Di <b>«Ok Google, enciende…»</b> y una de estas:</div>
      <div class="vc-list">${btns.map(b => html`<div class="vc-row"><i>${icon(b)}</i><b>${b.name}</b></div>`)}</div>
      <small class="faint">Se cambian en el móvil: Más → Control por voz.</small></div></section>`;
  }
  function miniNote(n) {
    const a = mem(n.author), to = mem(n.to);
    return html`<div class="mini-note" style="--nc:${FC.NOTE_COLORS[n.color] || FC.NOTE_COLORS.yellow}" data-go="notes">
      ${n.pinned ? '📌 ' : ''}${to ? html`<b>Para ${to.name}: </b>` : ''}${(n.text || '').slice(0, 140)}${n.img && !n.text ? html`<img src="${n.img}" alt="">` : ''}
      <small>${a ? avatar(a, 'sm') : ''}${a ? a.name : ''} · ${ago(n.created)}</small></div>`;
  }

  function weatherCard() {
    const w = FC.weather;
    if (!w || !w.daily) return html`<header><h2>🌤️ Tiempo</h2></header><div class="empty">Cargando el tiempo… (necesita Internet)</div>`;
    const now = new Date();
    const hours = [];
    if (w.hourly) {
      const i0 = w.hourly.time.findIndex(t => new Date(t) > now);
      for (let i = Math.max(0, i0); i < Math.min(w.hourly.time.length, i0 + 18) && hours.length < 6; i += 3) {
        hours.push(html`<span>${new Date(w.hourly.time[i]).getHours()}h<b>${wIcon(w.hourly.weather_code[i])}</b>${Math.round(w.hourly.temperature_2m[i])}°</span>`);
      }
    }
    return html`<header><h2>${wIcon(w.current?.weather_code, w.current?.is_day)} ${w.place || 'Tiempo'}</h2><span class="chip">${wText(w.current?.weather_code)}</span></header>
      <div class="wx-hours">${hours}</div>
      <div class="wx-days">${w.daily.time.slice(0, 7).map((t, i) => { const d = parseLocal(t);
        return html`<div class="${i === 0 ? 'today' : ''}"><small>${i === 0 ? 'Hoy' : cap(DAYS_SHORT[d.getDay()])}</small><b>${wIcon(w.daily.weather_code[i])}</b>
          <span>${Math.round(w.daily.temperature_2m_max[i])}°</span><small>${Math.round(w.daily.temperature_2m_min[i])}°</small>
          <span class="rain">${w.daily.precipitation_probability_max[i] >= 20 ? '💧' + w.daily.precipitation_probability_max[i] + '%' : ' '}</span></div>`; })}</div>`;
  }
  function weatherForDay(d) {
    const w = FC.weather;
    if (!w || !w.daily) return '';
    const i = w.daily.time.indexOf(ymd(d));
    if (i < 0) return '';
    return html`<div class="tip-row" style="margin-top:auto"><i>${wIcon(w.daily.weather_code[i])}</i><span>${wText(w.daily.weather_code[i])} · ${Math.round(w.daily.temperature_2m_min[i])}° / ${Math.round(w.daily.temperature_2m_max[i])}°${w.daily.precipitation_probability_max[i] ? ' · 💧' + w.daily.precipitation_probability_max[i] + '%' : ''}</span></div>`;
  }

  // ------------------------------------------------------------------ pizarra
  let board = null, boardHost = null, boardStyle = { color: '#ffffff', size: 6, tool: 'pen', member: 'pantalla' };
  const pending = new Map();
  const thumbs = new Map();
  let clearArmed = 0;

  function mountBoard(host) {
    const st = S();
    if (board && boardHost && host.contains(boardHost)) { renderBoardTools(); return; }
    host.innerHTML = `<div class="view boardview">
      <section class="board-frame glass"><div class="board-host bg-${esc(st.board.bg || 'glass')}"><canvas></canvas></div><div class="board-empty"></div></section>
      <aside class="board-tools glass"></aside></div>`;
    boardHost = $('.board-host', host);
    board = new Board($('canvas', host), { maxDpr: Glass.quality === 'lite' ? 1 : 2, lite: Glass.quality === 'lite' });
    board.setStrokes(st.board.strokes);
    for (const s of pending.values()) board.liveStart(s);
    board.enableDrawing(() => boardStyle, m => FC.send(m));
    renderBoardTools();
    Glass.refresh();
  }
  const esc = FC.esc;
  function unmountBoard() {
    if (board) { board.destroy(); board = null; boardHost = null; }
  }
  function renderBoardTools() {
    const st = S();
    const host = $('.board-tools');
    if (!host) return;
    const empty = $('.board-empty');
    if (empty) empty.textContent = st.board.strokes.length || pending.size ? '' : '🎨 Dibuja aquí o desde el móvil';
    host.innerHTML = html`<div class="tag">Color</div>
      <div class="swatches">${Board.COLORS.map(c => html`<button class="sw ${c === 'rainbow' ? 'rainbow' : ''} ${boardStyle.color === c ? 'on' : ''}" style="${c !== 'rainbow' ? 'background:' + c : ''}" data-bcolor="${c}"></button>`)}</div>
      <div class="tag">Grosor</div>
      <div class="seg">${[3, 6, 12, 24].map(s => html`<button class="${boardStyle.size === s ? 'on' : ''}" data-bsize="${s}">${s === 3 ? '·' : s === 6 ? '•' : s === 12 ? '●' : '⬤'}</button>`)}</div>
      <div class="tag">Herramienta</div>
      <div class="swatches">${Board.TOOLS.map(t => html`<button class="btn icon glass press ${boardStyle.tool === t.id ? 'primary' : ''}" data-btool="${t.id}" title="${t.label}">${t.icon}</button>`)}</div>
      <div class="tag">Fondo</div>
      <div class="swatches">${[['glass', '🫧'], ['dark', '🌑'], ['white', '⬜'], ['grid', '#️⃣']].map(([k, i]) => html`<button class="btn icon glass press ${(st.board.bg || 'glass') === k ? 'primary' : ''}" data-bbg="${k}">${i}</button>`)}</div>
      <button class="btn glass press block" data-bact="undo">↶ Deshacer</button>
      <button class="btn glass press block" data-bact="save">💾 Guardar</button>
      <button class="btn glass press block ${clearArmed > Date.now() ? 'danger' : ''}" data-bact="clear">${clearArmed > Date.now() ? '¿Seguro? Toca otra vez' : '🗑️ Borrar todo'}</button>
      ${(st.boards || []).length ? html`<div class="tag">Galería</div>${(st.boards || []).slice(-6).reverse().map(b => {
        if (!thumbs.has(b.id)) thumbs.set(b.id, Board.thumb(b.strokes, 200));
        return html`<button class="glass press" style="border:0;padding:.3rem;border-radius:1rem;cursor:pointer" data-bload="${b.id}" title="${b.name}"><img src="${thumbs.get(b.id)}" style="width:100%;border-radius:.7rem;background:rgba(0,0,0,.25)"></button>`;
      })}` : ''}`.s;
  }

  FC.on('draw', m => {
    const st = S(); if (!st) return;
    if (m.phase === 'start') {
      const s = { id: m.id, color: m.color, size: m.size, tool: m.tool, member: m.member, pts: (m.pts || []).slice() };
      pending.set(m.id, s);
      if (board) { board.liveStart(s); const e = $('.board-empty'); if (e) e.textContent = ''; }
      if (current !== 'board' && !saverOn) {
        const who = mem(m.member);
        toast(`${who ? who.emoji + ' ' + who.name : 'Alguien'} está dibujando en la pizarra 🎨`);
      }
    } else if (m.phase === 'move') {
      const s = pending.get(m.id); if (!s) return;
      if (board && board.live.has(m.id)) board.liveMove(m.id, m.pts || []); else s.pts.push(...(m.pts || []));
    } else if (m.phase === 'end') {
      const s = pending.get(m.id); if (!s) return;
      pending.delete(m.id);
      if (board && board.live.has(m.id)) board.liveEnd(m.id); else st.board.strokes.push(s);
    }
  });

  const ghosts = new Map();
  FC.on('cursor', m => {
    if (!board || current !== 'board') return;
    const r = board.canvas.getBoundingClientRect();
    let g = ghosts.get(m.member);
    const who = mem(m.member);
    if (!g) {
      g = document.createElement('div'); g.className = 'ghost';
      g.textContent = who ? `${who.emoji || ''} ${who.name}` : '✏️';
      g.style.setProperty('--c', who ? safeColor(who.color) : '#fff');
      $('#cursors').appendChild(g); ghosts.set(m.member, g);
    }
    g.style.left = (r.left + m.x / 10000 * r.width) + 'px';
    g.style.top = (r.top + m.y / 10000 * r.height) + 'px';
    g.style.opacity = 1;
    clearTimeout(g._t); g._t = setTimeout(() => { g.style.opacity = 0; }, 1500);
  });

  // ------------------------------------------------------------------ barra superior
  let tipIdx = 0, lastTicker = 0;
  const perfOn = () => document.documentElement.classList.contains('perf');
  function setText(sel, t) { const el = $(sel); if (el && el.textContent !== t) el.textContent = t; }
  function tick() {
    const now = new Date(FC.now());
    setText('#clock-h', hm(now));
    if (!perfOn()) setText('#clock-s', String(now.getSeconds()).padStart(2, '0'));
    if (now.getSeconds() === 0 || !$('#clock-date').textContent) setText('#clock-date', cap(fmt(now, { weekday: 'long', day: 'numeric', month: 'long' })));
    if (S() && Date.now() - lastTicker > 9000) { lastTicker = Date.now(); renderTicker(); }
    renderTimers();
    if (nightEl && !nightEl.classList.contains('hidden')) renderNight();
    if (saverOn) { const sc = $('.saver .sclock b'); if (sc) sc.textContent = hm(now); }
    if (now.getMinutes() === 0 && now.getSeconds() < 2 && lastHour !== now.getHours()) { lastHour = now.getHours(); if (S()) FC.play('hour'); }
  }
  let lastHour = new Date().getHours();
  function renderTicker() {
    const st = S(), h = new Date().getHours();
    const greet = h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
    const tips = FC.smartTips(st, FC.weather);
    const [q, a] = FC.quoteOfDay();
    const pool = tips.map(t => `${t.icon} ${t.text}`).concat([`💬 ${FC.questionOfDay()}`, `✨ «${q}» — ${a}`]);
    const tip = pool[tipIdx++ % pool.length];
    $('#ticker-inner').innerHTML = html`<div class="greet ellipsis">${greet}, ${FC.familyTitle(st)} 👋</div><div class="tip ellipsis">${tip}</div>`.s;
  }
  function renderWeatherNow() {
    const w = FC.weather, el = $('#weather-now');
    if (!w || !w.current) { el.innerHTML = '<span class="wi">🌡️</span><span class="wd">Sin datos<br>del tiempo</span>'; return; }
    const c = w.current, i = w.daily ? 0 : -1;
    el.innerHTML = html`<span class="wi">${wIcon(c.weather_code, c.is_day)}</span><div><div class="wt">${Math.round(c.temperature_2m)}°</div>
      <div class="wd">${i >= 0 ? `↑${Math.round(w.daily.temperature_2m_max[0])}° ↓${Math.round(w.daily.temperature_2m_min[0])}°` : ''}<br>Sensación ${Math.round(c.apparent_temperature)}°</div></div>`.s;
  }
  // ------------------------------------------------------------------ ¿quién está en casa?
  function presOf(id) {
    const p = FC.presence;
    if (!p || !p.enabled || !p.members || !p.members[id] || !p.members[id].tracked) return null;
    return p.members[id];
  }
  let awayActive = false;
  function checkAway() {
    const p = FC.presence, st = S(); if (!st) return;
    const c = st.settings.presence || {};
    const empty = !!(p && p.enabled && p.trackedAny && !p.anyone);
    if (empty && !awayActive && (c.awayMode || 'saver') !== 'none') {
      awayActive = true;
      if (c.awayMode === 'night') { stopSaver(); forceNight = true; nightEl.classList.remove('hidden'); renderNight(); }
      else { stopSaver(); startSaver({ away: true }); }
    } else if (!empty && awayActive) {
      awayActive = false;
      wake();
    }
  }
  FC.on('presence', () => { renderFamily(); checkAway(); });
  // Señal de vida para el vigilante de la Raspberry (scripts/kiosk.sh): si deja de llegar, reabre la pantalla
  const isPi = new URLSearchParams(location.search).get('pi') === '1';
  const alive = () => { if (FC.connected) FC.send({ t: 'alive', pi: isPi }); };
  setInterval(alive, 30e3); FC.on('connected', () => setTimeout(alive, 1500));
  FC.on('connected', () => setTimeout(checkAway, 800));
  // Saludo al llegar. Si llega alguien más mientras se ve, se suma al mismo mensaje.
  let welcome = null; // { el, ids }
  FC.on('arrived', m => {
    const st = S(); if (!st) return;
    const c = st.settings.presence || {};
    if (c.greet === false && !m.test) return;
    wake();
    let ids = (m.members || []).filter(id => FC.person(id));
    if (!ids.length) return;
    let wasEmpty = m.wasEmpty;
    if (welcome && welcome.el.isConnected) { ids = Array.from(new Set(welcome.ids.concat(ids))); wasEmpty = welcome.wasEmpty || wasEmpty; welcome.el.close(); }
    const ms = ids.map(id => FC.person(id));
    const onlyGuests = ms.every(x => !mem(x.id));
    const now = new Date(), end = addDays(startOfDay(now), 1);
    const set = new Set(ids);
    const next = occurrences(allEvents(st), now, end).filter(o => o.start > now || o.allDay).filter(o => !(o.ev.memberIds || []).length || o.ev.memberIds.some(i => set.has(i))).slice(0, onlyGuests ? 0 : ms.length > 1 ? 4 : 3);
    const notes = (st.notes || []).filter(n => n.to && set.has(n.to)).length;
    const names = ms.map(x => x.name);
    const who = names.length > 1 ? names.slice(0, -1).join(', ') + ' y ' + names[names.length - 1] : names[0];
    const h = now.getHours(), hi = h < 6 ? '¡Buenas noches' : h < 13 ? '¡Buenos días' : h < 21 ? '¡Hola' : '¡Buenas noches';
    const title = `¡${FC.welcomeWord(ms)}, ${who}! 👋`;
    const w = FC.weather && FC.weather.current;
    const secs = Math.max(5, Math.min(600, +c.greetSec || 15));
    const el = showOverlay(html`<div class="welcome glass strong no-refract">
        <div class="wl-avs">${ms.map(x => html`<div class="wl-av" style="--c:${safeColor(x.color)}">${avatar(x)}</div>`)}</div>
        <h1>${title}</h1>
        <p class="muted">${hi.slice(1)} · ${onlyGuests ? (ms.length > 1 ? 'Qué alegría veros por aquí' : 'Qué alegría verte por aquí') : ms.length > 1 ? 'Qué bien que estéis en casa' : wasEmpty ? 'Ya estás en casa 🏡' : 'Qué bien que estés en casa'}${w ? html` · ${wIcon(w.weather_code, w.is_day)} ${Math.round(w.temperature_2m)}°` : ''}</p>
        ${onlyGuests ? '' : next.length ? html`<div class="wl-list">${next.map(o => html`<div class="wl-ev" style="--c:${evColor(o.ev)}"><b>${o.allDay ? 'Hoy' : hm(o.start)}</b> ${o.ev.emoji || ''} ${eventTitle(o)}</div>`)}</div>` : html`<p class="wl-free">Nada más en la agenda hoy ✨</p>`}
        ${notes ? html`<p class="wl-notes">📝 ${ms.length > 1 ? 'Tenéis' : 'Tienes'} ${notes} ${notes === 1 ? 'nota' : 'notas'} en el muro</p>` : ''}
        <div class="wl-bar" style="animation-duration:${secs}s"></div>
      </div>`, { timeout: secs * 1000, id: 'welcome' });
    welcome = { el, ids, wasEmpty };
    FC.play('arrive', { force: !!m.test });
    if (FC.soundCfg().arriveLoop !== false) repeatSound('arrive', el, secs * 1000, 4200, { force: !!m.test });
  });

  // «Parar el aviso» desde la notificación del móvil
  FC.on('greetStop', () => { if (welcome && welcome.el.isConnected) welcome.el.close(); });

  function renderFamily() {
    const st = S();
    $('#family-strip').innerHTML = html`${(st.members || []).map(m => { const s = (st.statuses || {})[m.id]; const def = s && FC.STATUSES.find(x => x.id === s.status);
      const pr = presOf(m.id);
      return html`<div class="fam ${pr ? (pr.home ? 'is-home' : 'is-away') : ''}" style="--c:${safeColor(m.color)}">${avatar(m)}${def ? html`<span class="st">${def.emoji}</span>` : ''}${pr ? html`<span class="pr" title="${pr.home ? 'En casa' : 'Fuera'}">${pr.home ? '🏠' : ''}</span>` : ''}<small>${m.name}</small></div>`; })}
      ${(st.guests || []).filter(g => { const pr = presOf(g.id); return pr && pr.home; }).map(g => html`<div class="fam is-home guest" style="--c:${safeColor(g.color)}">${avatar(g)}<span class="pr" title="De visita">👋</span><small>${g.name}</small></div>`)}
      <span class="conn ${FC.connected ? '' : 'off'}" title="Conexión"></span>`.s;
  }

  // ------------------------------------------------------------------ superposiciones
  const overlay = $('#overlay');
  function showOverlay(content, { onClose, timeout, id } = {}) {
    const el = document.createElement('div');
    el.className = 'scrim';
    if (id) el.dataset.id = id;
    el.innerHTML = content.s || content;
    overlay.appendChild(el);
    const close = () => { if (!el.isConnected) return; el.remove(); clearTimeout(t); onClose && onClose(); };
    el.addEventListener('click', e => { if (e.target === el || e.target.closest('[data-close]')) close(); });
    const t = timeout ? setTimeout(close, timeout) : 0;
    Glass.refresh();
    el.close = close;
    return el;
  }

  // Anuncios ("¡A cenar!") con respuestas desde los móviles
  const anns = new Map();
  // Repite un sonido mientras el mensaje siga en pantalla (y como mucho maxMs)
  function repeatSound(name, el, maxMs, every, opt) {
    const t0 = Date.now();
    const iv = setInterval(() => { if (!el.isConnected || Date.now() - t0 + every > maxMs + 200) return clearInterval(iv); FC.play(name, opt); }, every);
  }
  function showAnnounce(a) {
    const c = FC.soundCfg();
    const showSec = a.showSec != null ? +a.showSec : +c.annShowSec; // 0 = hasta que se cierre
    const soundSec = a.soundSec != null ? +a.soundSec : +c.annSoundSec; // 0 = una vez · -1 = hasta que se cierre
    wake();
    const prev = anns.get(a.id); if (prev) prev.el.close();
    const from = mem(a.from);
    const el = showOverlay(html`<div class="announce glass strong no-refract"><div class="e">${a.emoji}</div><h1>${a.text}</h1>
      <div class="from">${from ? `${from.emoji || ''} ${from.name} · ` : ''}${hm(new Date(a.ts))}</div>
      ${a.rsvp ? html`<div class="answers" id="ans-${a.id}"></div><div class="faint">Responde desde el móvil</div>` : ''}
      <button class="btn glass press" data-close>Cerrar</button></div>`, { timeout: showSec > 0 ? showSec * 1000 : 0, onClose: () => anns.delete(a.id) });
    anns.set(a.id, { a, el });
    renderAnswers(a);
    const snd = a.sound === 'bell' ? 'bell' : 'chime';
    FC.play(snd);
    if (soundSec !== 0) repeatSound(snd, el, soundSec < 0 ? Infinity : soundSec * 1000, snd === 'bell' ? 2600 : 2200);
    else if (snd === 'bell') setTimeout(() => anns.has(a.id) && FC.play('bell'), 2600);
  }
  function renderAnswers(a) {
    const host = document.getElementById('ans-' + a.id);
    if (!host) return;
    host.innerHTML = html`${Object.entries(a.answers || {}).map(([id, ans]) => { const m = mem(id); return m ? html`<div class="ans">${avatar(m, 'sm')} ${m.name}: ${ans}</div>` : ''; })}`.s;
  }
  FC.on('announce', showAnnounce);
  FC.on('rsvp', m => { const x = anns.get(m.annId); if (x) { x.a.answers[m.memberId] = m.answer; renderAnswers(x.a); FC.play('pop'); } });
  FC.on('dismissAnnounce', m => { const x = anns.get(m.annId); if (x) x.el.close(); });

  // Ruleta de decisiones
  function showWheel(m) {
    wake();
    const el = showOverlay(html`<div class="wheel-box glass strong no-refract"><h1>🎡 ${m.title}</h1><div class="wheel-wrap"><canvas width="680" height="680"></canvas><div class="needle">🔻</div></div><div class="wheel-result"></div></div>`, { timeout: 30000 });
    const cv = $('canvas', el), ctx = cv.getContext('2d');
    const n = m.options.length, R = 340, cols = ['#ff6b9a', '#7ee0ff', '#ffd166', '#5cf2a5', '#c9a7ff', '#ffa94d', '#74c0fc', '#f783ac'];
    const seg = Math.PI * 2 / n;
    const draw = rot => {
      ctx.clearRect(0, 0, 680, 680);
      for (let i = 0; i < n; i++) {
        ctx.beginPath(); ctx.moveTo(R, R); ctx.arc(R, R, R - 4, rot + i * seg, rot + (i + 1) * seg); ctx.closePath();
        ctx.fillStyle = cols[i % cols.length]; ctx.fill();
        ctx.save(); ctx.translate(R, R); ctx.rotate(rot + (i + .5) * seg);
        ctx.fillStyle = '#1b1b2b'; ctx.font = `700 ${n > 8 ? 24 : 30}px system-ui, sans-serif`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText(m.options[i].slice(0, 18), R - 30, 0); ctx.restore();
      }
      ctx.beginPath(); ctx.arc(R, R, 46, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill();
    };
    // La aguja está arriba (-90°). Rotación final para que el centro del resultado quede bajo la aguja.
    const target = -Math.PI / 2 - (m.result + 0.5) * seg + Math.PI * 2 * 7 + (Math.random() - .5) * seg * 0.6;
    const t0 = performance.now(), D = 5200;
    let lastSeg = -1;
    const frame = now => {
      const p = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - p, 4);
      const rot = target * e;
      draw(rot);
      const s = Math.floor(((-Math.PI / 2 - rot) % (Math.PI * 2) + Math.PI * 4) % (Math.PI * 2) / seg);
      if (s !== lastSeg) { lastSeg = s; if (p < 0.97) FC.play('tick'); }
      if (p < 1) requestAnimationFrame(frame);
      else { $('.wheel-result', el).textContent = '👉 ' + m.options[m.result]; FC.play('tada'); FC.confetti(70); }
    };
    requestAnimationFrame(frame);
  }
  FC.on('spin', showWheel);

  FC.on('confetti', m => { FC.confetti(); FC.play('tada'); if (m.text) toast(m.text); });
  const toast = FC.toast;

  // Temporizadores de cocina
  const rung = new Set();
  let alarmEl = null;
  function renderTimers() {
    const st = S(); if (!st) return;
    const host = $('#timers');
    const now = FC.now();
    const list = (st.timers || []).filter(t => !rung.has(t.id) || t.endsAt > now - 60e3);
    const sig = list.map(t => t.id + (t.endsAt <= now ? '!' : '') + t.label).join('|');
    if (sig === host.dataset.sig) {
      for (const t of list) {
        const el = host.querySelector(`[data-timer="${t.id}"]`); if (!el) continue;
        const left = (t.endsAt - now) / 1000, p = Math.max(0, Math.min(1, left / t.duration));
        const b = el.querySelector('b'), txt = left > 0 ? mmss(left) : '¡Ya!';
        if (b.textContent !== txt) b.textContent = txt;
        el.querySelectorAll('circle')[1].setAttribute('stroke-dasharray', `${(p * 94.25).toFixed(2)} 94.25`);
      }
    } else host.dataset.sig = sig, host.innerHTML = html`${list.map(t => { const left = (t.endsAt - now) / 1000, p = Math.max(0, Math.min(1, left / t.duration));
      return html`<div class="timer glass ${left <= 0 ? 'ringing' : ''}" data-timer="${t.id}"><svg class="ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="4"/>
        <circle cx="18" cy="18" r="15" fill="none" stroke="#7ee0ff" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(p * 94.25).toFixed(2)} 94.25" transform="rotate(-90 18 18)"/></svg>
        <div><b>${left > 0 ? mmss(left) : '¡Ya!'}</b><small>${t.emoji || '⏲️'} ${t.label}</small></div></div>`; })}`.s;
    for (const t of list) {
      if (t.endsAt <= now && !rung.has(t.id)) {
        rung.add(t.id); wake();
        if (alarmEl) alarmEl.close();
        let n = 0;
        const iv = setInterval(() => { if (!alarmEl || n++ > 20) return clearInterval(iv); FC.play('alarm'); }, 3000);
        FC.play('alarm');
        alarmEl = showOverlay(html`<div class="alarm glass strong no-refract"><div class="e">⏰</div><h1>${t.label}</h1><p class="muted">¡El temporizador ha terminado!</p><button class="btn glass press primary" data-close>Vale 👍</button></div>`,
          { timeout: 90000, onClose: () => { clearInterval(iv); alarmEl = null; FC.remove('timers', t.id); } });
      }
    }
  }

  // Avisos de eventos
  const notified = new Set();
  function checkReminders() {
    const st = S(); if (!st) return;
    const now = new Date();
    const occ = occurrences(allEvents(st), addDays(now, -1), addDays(now, 1));
    for (const o of occ) {
      if (o.allDay) continue;
      const rem = o.ev.reminderMin ?? (o.ev.external ? -1 : 10);
      if (rem < 0) continue;
      const at = +o.start - rem * 60e3;
      if (now >= at && now < +o.start + 60e3 && !notified.has(o.key)) {
        notified.add(o.key);
        wake();
        FC.play('reminder');
        const who = (o.ev.memberIds || []).map(mem).filter(Boolean).map(m => m.emoji + ' ' + m.name).join(', ');
        showOverlay(html`<div class="announce glass strong no-refract"><div class="e">${o.ev.emoji || '🔔'}</div><h1>${o.ev.title}</h1>
          <div class="from">${rem > 0 ? inWords(o.start - now) : 'Ahora'} · ${hm(o.start)}${o.ev.location ? ' · 📍 ' + o.ev.location : ''}</div>
          ${who ? html`<div class="from">${who}</div>` : ''}<button class="btn glass press" data-close>Entendido</button></div>`, { timeout: 60000 });
      }
    }
  }

  // ------------------------------------------------------------------ salvapantallas y modo noche
  let lastActive = Date.now(), saverOn = false, saverEl = null, saverTimer = 0, wakeUntil = 0, forceNight = false;
  const nightEl = $('#night');
  function wake() {
    lastActive = Date.now();
    if (saverOn) stopSaver();
    if (!nightEl.classList.contains('hidden')) { nightEl.classList.add('hidden'); wakeUntil = Date.now() + 3 * 60e3; forceNight = false; }
  }
  function startSaver(opts = {}) {
    if (saverOn) return;
    saverOn = true;
    const photos = (S().photos || []).slice();
    saverEl = document.createElement('div');
    saverEl.className = 'saver' + (photos.length ? '' : ' nophotos') + (opts.away ? ' away' : '');
    saverEl.innerHTML = '<div class="sclock glass"><b></b><span></span>' + (opts.away ? '<em class="away-chip">🏡 No hay nadie en casa</em>' : '') + '</div>' + (photos.length ? '<div class="scap glass dark hidden"></div>' : '');
    document.body.appendChild(saverEl);
    $('.sclock span', saverEl).textContent = cap(fmt(new Date(), { weekday: 'long', day: 'numeric', month: 'long' }));
    $('.sclock b', saverEl).textContent = hm(new Date());
    document.body.classList.add('saving'); // el calendario de detrás deja de pintarse
    // Tamaño justo para la pantalla: la Raspberry recibe una copia pequeña en vez de la foto original
    const W = Math.min(1920, Math.round(Math.max(screen.width, screen.height) * Math.min(devicePixelRatio || 1, Glass.quality === 'lite' ? 1 : 1.5)));
    const lite = Glass.quality === 'lite' || /arm|aarch/i.test(navigator.platform || '');
    if (lite) saverEl.classList.add('lite');
    let i = Math.floor(Math.random() * Math.max(1, photos.length)), busy = false, fails = 0;
    // Prepara la siguiente foto ya descomprimida (fuera del hilo principal) y luego hace el fundido
    async function load(p) {
      const r = await fetch('/photos/' + p.file + (p.file.includes('?') ? '&' : '?') + 'w=' + W, { credentials: 'same-origin', headers: FC.token ? { Authorization: 'Bearer ' + FC.token } : {} });
      if (!r.ok) throw new Error(r.status);
      const blob = await r.blob();
      let bmp;
      if (r.headers.get('X-Fc-Resized') === '1') bmp = await createImageBitmap(blob);
      else bmp = await createImageBitmap(blob, { resizeWidth: W, resizeQuality: 'medium' }); // sin copia pequeña: la achica el navegador
      const cv = document.createElement('canvas');
      cv.width = bmp.width; cv.height = bmp.height;
      cv.getContext('2d', { alpha: false }).drawImage(bmp, 0, 0);
      if (bmp.close) bmp.close();
      return cv;
    }
    const drop = x => { x.width = x.height = 0; x.parentNode && x.parentNode.removeChild(x); };
    const next = async () => {
      if (!photos.length || busy || !saverOn) return;
      busy = true;
      const p = photos[i++ % photos.length];
      try {
        const cv = await load(p); fails = 0;
        if (!saverOn) return;
        $$('canvas.slide', saverEl).forEach(x => { x.classList.remove('on'); setTimeout(() => drop(x), 1600); });
        cv.className = 'slide';
        saverEl.insertBefore(cv, saverEl.firstChild);
        requestAnimationFrame(() => requestAnimationFrame(() => cv.classList.add('on')));
        const cap = $('.scap', saverEl);
        cap.textContent = p.caption || ''; cap.classList.toggle('hidden', !p.caption);
      } catch (e) { busy = false; if (++fails < 5) setTimeout(next, 500); return; }
      busy = false;
    };
    next();
    saverTimer = setInterval(next, Math.max(S().settings.perf ? 20 : 0, S().settings.saverSec || 12) * 1000);
    saverEl.addEventListener('pointerdown', () => wake());
  }
  function stopSaver() {
    saverOn = false; clearInterval(saverTimer);
    document.body.classList.remove('saving');
    if (saverEl) { $$('canvas', saverEl).forEach(x => { x.width = x.height = 0; }); saverEl.parentNode && saverEl.parentNode.removeChild(saverEl); saverEl = null; }
  }
  function inNight() {
    const st = S(); if (!st) return false;
    if (forceNight) return true;
    if (!st.settings.nightMode || Date.now() < wakeUntil) return false;
    const now = hm(new Date()), a = st.settings.nightStart || '23:00', b = st.settings.nightEnd || '07:00';
    return a < b ? now >= a && now < b : now >= a || now < b;
  }
  function renderNight() {
    $('.night-clock', nightEl).textContent = hm(new Date());
    const st = S(), now = new Date();
    const t = startOfDay(addDays(now, now.getHours() >= 12 ? 1 : 0));
    const first = occurrences(allEvents(st), t, addDays(t, 1)).find(o => !o.allDay && o.start > now);
    $('.night-next', nightEl).textContent = first ? `${relDay(first.start, now)}: ${first.ev.title} a las ${hm(first.start)}` : 'Que descanséis 🌙';
  }
  function checkScreen() {
    const st = S(); if (!st) return;
    const night = inNight();
    if (night && nightEl.classList.contains('hidden')) { stopSaver(); nightEl.classList.remove('hidden'); renderNight(); }
    else if (!night && !nightEl.classList.contains('hidden')) nightEl.classList.add('hidden');
    const idleMin = st.settings.screensaverMin || 0;
    if (!night && idleMin > 0 && !saverOn && Date.now() - lastActive > idleMin * 60e3 && current !== 'board') startSaver();
    if (awayActive && !saverOn && nightEl.classList.contains('hidden') && Date.now() - lastActive > 2 * 60e3) { awayActive = false; checkAway(); }
    if (!saverOn && st.settings.rotateHome && current !== 'home' && current !== 'board' && Date.now() - lastActive > 3 * 60e3) go('home');
  }
  nightEl.addEventListener('pointerdown', () => wake());

  FC.on('screen', m => {
    if (m.mode === 'saver') { lastActive = Date.now(); startSaver(); }
    else if (m.mode === 'night') { stopSaver(); forceNight = true; nightEl.classList.remove('hidden'); renderNight(); }
    else if (m.mode === 'wake') wake();
    else if (m.mode === 'dismiss') { wake(); $$('.scrim', overlay).forEach(s => s.close && s.close()); }
    else if (m.mode === 'reload') location.reload();
  });

  // ↕️ Desplazar cualquier recuadro desde el móvil (asistente, compra, tareas, votaciones…)
  function markScroll(el) { if (!el) return; const c = el.closest('.card'); if (!c) return; c.classList.toggle('more-below', el.scrollTop + el.clientHeight < el.scrollHeight - 4); c.classList.toggle('more-above', el.scrollTop > 4); }
  const scrollPos = {};
  let sentScroll = '', scrollResetT = 0;
  function setupScrolls(root) {
    if (!root) return;
    const view = root.dataset.view, list = [];
    let i = 0;
    for (const el of root.querySelectorAll('.card .scroll, .card [data-scroll]')) {
      const sid = el.dataset.scroll === 'tips' ? 'tips' : view + ':' + (i++);
      el.dataset.sid = sid;
      const card = el.closest('.card');
      if (card && !card.querySelector(':scope > .sc-arrow')) card.insertAdjacentHTML('beforeend', '<span class="sc-arrow up">▲</span><span class="sc-arrow down">▼ más</span>');
      if (el.scrollTop !== (scrollPos[sid] || 0)) el.scrollTop = scrollPos[sid] || 0;
      el.onscroll = () => { scrollPos[sid] = el.scrollTop; markScroll(el); };
      markScroll(el);
      if (el.scrollHeight > el.clientHeight + 4) list.push({ id: sid, title: ((card && card.querySelector('h2')) || {}).textContent?.trim() || 'Recuadro' });
    }
    if (view !== current) return;
    const key = JSON.stringify([view, list]);
    if (key !== sentScroll && FC.connected) { sentScroll = key; FC.send({ t: 'scrollables', view, list }); }
  }
  FC.on('connected', () => { sentScroll = ''; setTimeout(() => setupScrolls(panes[current]), 800); });
  FC.on('scroll', m => {
    wake();
    const target = String(m.target || 'tips'), view = target === 'tips' ? 'home' : target.split(':')[0];
    if (current !== view && VIEWS.some(v => v.id === view)) go(view);
    setTimeout(() => {
      const el = panes[current] && panes[current].querySelector(`[data-sid="${CSS.escape(target)}"]`); if (!el) return;
      const lite = Glass.quality === 'lite' || document.documentElement.classList.contains('perf');
      if (m.dir === 0) el.scrollTo({ top: 0, behavior: lite ? 'auto' : 'smooth' });
      else el.scrollBy({ top: (m.dir > 0 ? 1 : -1) * el.clientHeight * 0.8, behavior: lite ? 'auto' : 'smooth' });
      const card = el.closest('.card'); if (card) { card.classList.add('sc-hit'); setTimeout(() => card.classList.remove('sc-hit'), 900); }
      setTimeout(() => { scrollPos[target] = el.scrollTop; markScroll(el); }, lite ? 50 : 450);
      // A los 3 minutos sin tocar nada, todo vuelve arriba
      clearTimeout(scrollResetT); scrollResetT = setTimeout(() => { for (const k in scrollPos) delete scrollPos[k]; Object.values(panes).forEach(p => p.querySelectorAll('[data-sid]').forEach(e => { e.scrollTop = 0; markScroll(e); })); }, 3 * 60e3);
    }, current === view ? 0 : 450);
  });
  FC.on('nav', m => {
    wake();
    if (m.view) go(m.view);
    if (m.calMode) { cal.mode = m.calMode; if (current !== 'calendar') go('calendar'); }
    if (m.dir !== undefined && (current === 'calendar')) shiftCal(m.dir);
    if (m.day) { cal.sel = parseLocal(m.day); cal.anchor = parseLocal(m.day); }
    if (m.calMode || m.dir !== undefined || m.day) dirty.add('calendar');
    schedule();
  });

  function shiftCal(dir) {
    if (dir === 0) { cal.anchor = new Date(); cal.sel = startOfDay(new Date()); return; }
    if (cal.mode === 'month') cal.anchor = new Date(cal.anchor.getFullYear(), cal.anchor.getMonth() + dir, 1);
    else if (cal.mode === 'week') { cal.anchor = addDays(cal.anchor, 7 * dir); cal.sel = startOfWeek(cal.anchor, S().settings.weekStart ?? 1); }
  }

  // ------------------------------------------------------------------ interacción táctil
  document.addEventListener('pointerdown', () => { lastActive = Date.now(); }, { passive: true });
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-go],[data-cal],[data-calmode],[data-day],[data-ev],[data-shop],[data-chore],[data-step],[data-note],[data-saver],[data-bcolor],[data-bsize],[data-btool],[data-bbg],[data-bact],[data-bload],[data-timer],[data-pick]');
    if (!t) return;
    const d = t.dataset, st = S();
    if (d.go) go(d.go);
    else if (d.cal !== undefined) { shiftCal(+d.cal); dirty.add('calendar'); schedule(); }
    else if (d.calmode) { cal.mode = d.calmode; dirty.add('calendar'); schedule(); }
    else if (d.ev) showEvent(d.ev);
    else if (d.day) { cal.sel = parseLocal(d.day); if (cal.mode !== 'month') { cal.anchor = cal.sel; } dirty.add('calendar'); schedule(); }
    else if (d.shop) { const it = st.shopping.find(x => x.id === d.shop); if (it) FC.update('shopping', it.id, { done: !it.done }); }
    else if (d.chore) {
      const c = st.chores.find(x => x.id === d.chore); if (!c) return;
      if (FC.choreDone(c)) FC.act('choreDone', { id: c.id, undo: true });
      else if (c.memberId) FC.act('choreDone', { id: c.id });
      else pickMember(`¿Quién ha hecho «${c.title}»?`, id => FC.act('choreDone', { id: c.id, memberId: id }));
    }
    else if (d.step) { const [rid, sid] = d.step.split('|'); const r = st.routines.find(x => x.id === rid); if (r) FC.act('routineStep', { id: rid, stepId: sid, done: !((r.progress || {})[ymd(new Date())] || {})[sid] }); }
    else if (d.note) FC.act('react', { id: d.note, emoji: '❤️' });
    else if (d.saver) startSaver();
    else if (d.bcolor) { boardStyle.color = d.bcolor; if (boardStyle.tool === 'eraser') boardStyle.tool = 'pen'; renderBoardTools(); }
    else if (d.bsize) { boardStyle.size = +d.bsize; renderBoardTools(); }
    else if (d.btool) { boardStyle.tool = d.btool; renderBoardTools(); }
    else if (d.bbg) FC.merge('board', { bg: d.bbg });
    else if (d.bload) FC.act('boardLoad', { id: d.bload });
    else if (d.bact === 'undo') FC.act('boardUndo', { member: 'pantalla' });
    else if (d.bact === 'save') FC.act('boardSave', { name: 'Pizarra ' + fmt(new Date(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), by: 'pantalla' });
    else if (d.bact === 'clear') {
      if (clearArmed > Date.now()) { clearArmed = 0; FC.act('boardClear'); }
      else { clearArmed = Date.now() + 3000; setTimeout(renderBoardTools, 3100); }
      renderBoardTools();
    }
  });

  function pickMember(title, cb) {
    const el = showOverlay(html`<div class="ev-detail glass strong no-refract"><h1>${title}</h1><div class="row wrap">${(S().members || []).map(m => html`<button class="btn glass press" data-pick="${m.id}">${avatar(m, 'sm')} ${m.name}</button>`)}</div><button class="btn glass press" data-close>Cancelar</button></div>`);
    el.addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) { cb(b.dataset.pick); el.close(); } });
  }

  function showEvent(key) {
    const o = occIndex.get(key); if (!o) return;
    const ev = o.ev, who = (ev.memberIds || []).map(mem).filter(Boolean);
    const rep = { daily: 'Cada día', weekly: 'Cada semana', monthly: 'Cada mes', yearly: 'Cada año' }[(ev.repeat || {}).freq];
    showOverlay(html`<div class="ev-detail glass strong no-refract" style="box-shadow: inset 6px 0 0 ${evColor(ev)}">
      <div class="tag">${ev.external ? '📥 ' + ev.external : ev.kind === 'birthday' ? '🎂 Cumpleaños' : 'Evento'}</div>
      <h1>${ev.emoji || ''} ${eventTitle(o)}</h1>
      <div class="muted" style="font-size:1.2rem">🗓️ ${cap(fmt(o.start, { weekday: 'long', day: 'numeric', month: 'long' }))}${o.allDay ? ' · todo el día' : ` · ${hm(o.start)} – ${hm(o.end)}`}</div>
      ${rep ? html`<div class="muted">🔁 ${rep}</div>` : ''}
      ${ev.location ? html`<div class="muted">📍 ${ev.location}</div>` : ''}
      ${who.length ? html`<div class="row wrap">${who.map(m => html`<span class="chip">${m.emoji} ${m.name}</span>`)}</div>` : ''}
      ${ev.notes ? html`<p style="white-space:pre-wrap">${ev.notes}</p>` : ''}
      <button class="btn glass press" data-close>Cerrar</button></div>`, { timeout: 45000 });
  }

  // ------------------------------------------------------------------ ajustes visuales
  let appliedTheme = '', appliedQuality = '';
  function themeName(st) {
    const t = st.settings.theme || 'aurora';
    if (t !== 'auto') return t;
    const now = new Date();
    if (now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6)) return 'navidad';
    const h = now.getHours();
    return h >= 21 || h < 7 ? 'noche' : h >= 18 ? 'atardecer' : 'aurora';
  }
  function applySettings() {
    const st = S();
    let q = params.get('q') || st.settings.quality || 'auto';
    if (q === 'auto' && params.get('pi')) q = 'lite'; // lanzado por kiosk.sh en la Raspberry
    // ⚡ Modo rendimiento: vidrio ligero, sin animaciones ni sombras, sin segundos, sin pre-pintar pestañas
    const pf = !!st.settings.perf;
    if (pf) q = 'lite';
    if (pf !== document.documentElement.classList.contains('perf')) { document.documentElement.classList.toggle('perf', pf); VIEWS.forEach(v => dirty.add(v.id)); schedule(true); if (saverOn) stopSaver(); }
    if (q !== appliedQuality) { appliedQuality = q; Glass.setQuality(q); unmountBoard(); if (panes.board) panes.board.innerHTML = ''; VIEWS.forEach(v => dirty.add(v.id)); schedule(true); }
    const theme = themeName(st);
    let photo = '';
    if (theme === 'photo') { const p = (st.photos || []).find(x => x.id === st.settings.wallpaperPhoto) || (st.photos || []).slice(-1)[0]; if (p) photo = '/photos/' + p.file + '?w=1920'; }
    const key = theme + '|' + photo;
    if (key !== appliedTheme) { appliedTheme = key; Glass.setWallpaper(theme === 'photo' ? 'aurora' : theme, photo); thumbs.clear(); if (board) { board.redraw(); renderBoardTools(); } }
  }

  // ------------------------------------------------------------------ arranque
  const VIEW_COLS = {
    home: ['events', 'extEvents', 'members', 'notes', 'meals', 'shopping', 'moods', 'pointsLog', 'chores', 'capsules', 'weather', 'settings'],
    calendar: ['events', 'extEvents', 'members', 'weather', 'settings'],
    notes: ['notes', 'members'], house: ['shopping', 'chores', 'meals', 'members', 'pointsLog'],
    family: ['members', 'moods', 'statuses', 'pointsLog', 'routines', 'gratitude', 'rewards'],
    photos: ['photos'], extras: ['polls', 'countdowns', 'capsules', 'settings', 'members'],
    board: ['board', 'boards']
  };
  let noteIds = null;
  FC.on('change', col => {
    if (col === '*' || col === 'settings') FC.keepAwake(FC.soundCfg().keepAwake !== false && S().settings.sound !== false);
    if (col === '*' || col === 'notes') {
      const ids = new Set((S().notes || []).map(n => n.id));
      if (noteIds && col === 'notes' && [...ids].some(id => !noteIds.has(id))) FC.play('note');
      noteIds = ids;
    }
    if (col === '*' || col === 'settings' || col === 'photos') applySettings();
    if (col === '*' || col === 'members' || col === 'statuses') renderFamily();
    if (col === '*' || col === 'weather') renderWeatherNow();
    if (col === '*') { renderTicker(); renderDock(); } else if (col === 'settings') renderTicker();
    if (board && (col === 'board' || col === '*')) {
      board.setStrokes(S().board.strokes);
      const h = $('.board-host'); if (h) h.className = 'board-host bg-' + (S().board.bg || 'glass');
    }
    for (const [v, cols] of Object.entries(VIEW_COLS)) if (col === '*' || cols.includes(col)) dirty.add(v);
    if (dirty.has(current)) schedule();
  });
  FC.on('connected', () => {
    $('#offline').classList.add('hidden'); renderFamily();
    fetch('/api/info').then(r => r.json()).then(i => { FC.info = i; const el = $('#remote-url'); if (el) el.textContent = i.remoteUrl; }).catch(() => {});
  });
  FC.on('connected', m => { for (const s of m.live || []) pending.set(s.id, s); (m.announcements || []).forEach(a => { if (Date.now() - a.ts < 90000) showAnnounce(a); }); });
  FC.on('disconnected', () => { $('#offline').classList.remove('hidden'); renderFamily(); });
  // Sonidos que llegan del servidor o del móvil
  FC.on('sound', m => { FC.play(m.name, { force: !!m.test }); });
  FC.on('left', m => {
    const st = S(); if (!st) return;
    const ns = (m.members || []).map(mem).filter(Boolean).map(x => x.name);
    if (!ns.length) return;
    FC.play('leave');
    toast(`👋 ¡Hasta luego, ${ns.length > 1 ? ns.slice(0, -1).join(', ') + ' y ' + ns[ns.length - 1] : ns[0]}!`);
  });
  FC.on('alert', a => {
    wake(); FC.play('rain');
    showOverlay(html`<div class="announce glass strong no-refract"><div class="e">${a.kind === 'snow' ? '❄️' : '☔'}</div><h1>${a.title}</h1><div class="from">${a.body}</div><button class="btn glass press" data-close>Entendido</button></div>`, { timeout: 45000 });
  });
  FC.on('newday', () => { VIEWS.forEach(v => dirty.add(v.id)); schedule(); });

  Glass.setQuality('auto');
  Glass.setWallpaper('blanco');
  renderDock();
  FC.connect('display');
  setInterval(tick, 1000);
  setInterval(() => { checkReminders(); checkScreen(); dirty.add('home'); dirty.add('calendar'); dirty.add('extras'); if (dirty.has(current)) schedule(); if (S()) applySettings(); }, 30000);
  setTimeout(() => { checkReminders(); checkScreen(); }, 3000);
  tick();
})();

/* Mando a distancia: controla la pantalla y gestiona todo desde el móvil. */
(function () {
  const { html, raw, $, $$, ymd, hm, parseLocal, addDays, startOfDay, sameDay, daysBetween, startOfWeek, fmt, cap,
    DAYS_SHORT, relDay, ago, mmss, occurrences, allEvents, eventTitle, wIcon, toast } = FC;

  const S = () => FC.state;
  const safeColor = c => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#7ee0ff';
  const mem = id => FC.member(id);
  const okPhoto = p => typeof p === 'string' && p.length < 200000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p);
  const avatar = (m, cls = '') => m ? html`<span class="avatar ${cls} ${okPhoto(m.photo) ? 'ph' : ''}" style="--c:${safeColor(m.color)}">${okPhoto(m.photo) ? html`<img src="${m.photo}" alt="">` : m.emoji || m.name[0]}</span>` : '';
  const evColor = ev => safeColor(ev.color || (mem((ev.memberIds || [])[0]) || {}).color || (ev.external ? '#c9a7ff' : '#7ee0ff'));
  let me = localStorage.getItem('fc_me') || '';
  const meM = () => mem(me);

  const TABS = [
    { id: 'mando', icon: '🎮', label: 'Mando' },
    { id: 'agenda', icon: '📅', label: 'Agenda' },
    { id: 'pizarra', icon: '🎨', label: 'Pizarra' },
    { id: 'notas', icon: '📝', label: 'Notas' },
    { id: 'hogar', icon: '🛒', label: 'Hogar' },
    { id: 'familia', icon: '💞', label: 'Familia' },
    { id: 'mas', icon: '✨', label: 'Más' }
  ];
  let tab = localStorage.getItem('fc_tab') || 'mando';
  let sub = { hogar: 'compra', mas: '' };

  // ------------------------------------------------------------------ entrada con PIN
  const gate = $('#gate');
  async function authFlow() {
    // Llegada desde casa con el botón «usar fuera de casa»: #pair=CÓDIGO&me=PERSONA
    const hs = new URLSearchParams(location.hash.slice(1));
    if (hs.get('pair')) {
      history.replaceState(null, '', location.pathname);
      const r = await fetch('/api/handoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: hs.get('pair') }) });
      if (r.ok) {
        const { token } = await r.json(); FC.token = token; localStorage.setItem('fc_token', token);
        if (hs.get('me')) { me = hs.get('me'); localStorage.setItem('fc_me', me); }
        setTimeout(() => toast('Listo: este mando ya funciona fuera de casa 🌍'), 800);
      } else { const e = await r.json().catch(() => ({})); setTimeout(() => toast(e.error || 'No se pudo activar', 'bad'), 800); }
    }
    const qs = new URLSearchParams(location.search);
    if (qs.get('pin')) {
      await login(qs.get('pin'));
      history.replaceState(null, '', location.pathname);
    }
    const r = await fetch('/api/session', { headers: FC.token ? { Authorization: 'Bearer ' + FC.token } : {} }).then(r => r.json()).catch(() => ({ ok: false }));
    onLan = r.lan !== false;
    if (r.ok) return start();
    if (!onLan && !r.pairOutside) return showHomeOnly();
    showPin();
  }
  let onLan = true;
  async function login(pin, quiet) {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
    if (!r.ok) {
      if (!quiet && r.status !== 401) { const e = await r.json().catch(() => ({})); if (e.error) toast(e.error, 'bad'); }
      return false;
    }
    const { token } = await r.json();
    FC.token = token; localStorage.setItem('fc_token', token);
    return true;
  }
  function showHomeOnly() {
    gate.classList.remove('hidden');
    gate.innerHTML = html`<div class="gate-card glass"><div class="big-emoji">🏠</div><h2>Empareja este móvil en casa</h2>
      <p class="muted" style="margin:0">Por seguridad, los móviles nuevos solo se pueden emparejar conectados a la WiFi de casa.
      En casa, abre el mando y pulsa <b>Más → Ajustes → Activar en este móvil</b> (sección «Usar fuera de casa»).
      Solo hay que hacerlo una vez en cada móvil.</p>
      <button class="btn glass press primary block" onclick="location.reload()">🔄 Ya estoy en casa</button></div>`.s;
  }
  function showPin() {
    let pin = '';
    gate.classList.remove('hidden');
    const draw = () => {
      gate.innerHTML = html`<div class="gate-card glass"><div class="big-emoji">🏡</div><h2>Mando familiar</h2>
        <p class="muted" style="margin:0">Escribe el PIN que aparece en la pantalla del calendario (Más → Conecta tu móvil).</p>
        <div class="pin-dots">${[...Array(Math.max(onLan ? 4 : 6, pin.length))].map((_, i) => html`<i class="${i < pin.length ? 'on' : ''}"></i>`)}</div>
        ${onLan ? '' : html`<p class="muted" style="margin:0;font-size:.85rem">Fuera de casa: escribe el PIN y pulsa ✓</p>`}
        <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, '✓'].map(k => html`<button class="glass press" data-k="${k}">${k}</button>`)}</div></div>`.s;
    };
    draw();
    const fail = () => { $('.gate-card').classList.add('shake'); pin = ''; setTimeout(draw, 450); };
    gate.onclick = async e => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      const k = b.dataset.k;
      if (k === '✓') { if (pin.length < 4 || !(await login(pin))) return fail(); return start(); }
      if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 8) pin += k;
      draw();
      // En la WiFi de casa se prueba solo a partir de 4 cifras (los PIN pueden tener de 4 a 8).
      // Desde fuera hay que pulsar ✓: los intentos fallidos están muy limitados.
      if (onLan && pin.length >= 4) {
        const tried = pin;
        if (await login(tried, tried.length < 8)) return start();
        if (tried.length === 8) fail();
      }
    };
  }

  // ------------------------------------------------------------------ app
  let started = false;
  function start() {
    if (started) return; started = true;
    gate.classList.add('hidden');
    $('#app').classList.remove('hidden');
    Glass.setQuality('auto');
    Glass.setWallpaper('blanco');
    FC.connect('remote');
  }

  function renderTabs() {
    $('#tabs').innerHTML = html`${TABS.map(t => html`<button class="${t.id === tab ? 'on' : ''}" data-tab="${t.id}"><i>${t.icon}</i>${t.label}</button>`)}`.s;
  }
  function renderTop() {
    const st = S();
    $('#fam-name').textContent = st ? FC.familyTitle(st, true) : '';
    const t = TABS.find(x => x.id === tab);
    $('#title').textContent = tab === 'mas' && sub.mas ? MAS.find(x => x.id === sub.mas)?.label || t.label : t.label;
    const m = meM();
    $('#me-btn').innerHTML = m ? avatar(m).s : '<span class="avatar">👤</span>';
    $('#conn').className = 'conn' + (FC.connected ? '' : ' off');
  }

  let raf = 0;
  function schedule(force) {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const a = document.activeElement;
      if (!force && a && $('#page').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && !/radio|checkbox|range|button|submit/.test(a.type)) { pendingRender = true; return; }
      render();
    });
  }
  let pendingRender = false;
  document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender) { pendingRender = false; schedule(); } }, 50));

  function render() {
    if (!S()) return;
    reportMe();
    renderTop(); renderTabs();
    if (!me || !meM()) return whoAmI();
    if (!welcomedOnce) { welcomedOnce = true; showWelcome(); } else refreshWelcome();
    const page = $('#page');
    if (tab === 'pizarra') return mountBoard(page);
    unmountBoard();
    const keep = page.scrollTop;
    const fn = PAGES[tab] || PAGES.mando;
    page.innerHTML = fn().s;
    page.scrollTop = keep;
    drawVoiceQr();
    if (tab === 'mas' && sub.mas === 'voz' && !FC.voice && !askedVoice) { askedVoice = true; FC.act('voiceState'); }
    if (tab === 'mas' && sub.mas === 'ajustes' && !FC.sys) FC.act('sysInfo');
  }
  let askedVoice = false;

  // ---------------------------------------------------------------- bienvenida al abrir la app
  const WEL_KEY = 'fc_welcome';
  let welcomeEl = null, hiddenAt = 0;
  const welcomeOn = () => localStorage.getItem(WEL_KEY) !== 'off';
  function welcomeHtml() {
    const st = S(), m = meM(), now = new Date(), h = now.getHours();
    const hi = h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
    const mine = o => !(o.ev.memberIds || []).length || o.ev.memberIds.includes(me);
    const end = addDays(startOfDay(now), 1);
    const all = occurrences(allEvents(st), startOfDay(now), addDays(end, 1));
    const today = all.filter(o => o.start < end && (o.allDay || o.end > now));
    const fest = today.find(o => FC.typeOf(o.ev) === 'festivo');
    const bdays = today.filter(o => FC.typeOf(o.ev) === 'cumple');
    const next = today.filter(o => mine(o) && FC.typeOf(o.ev) !== 'festivo' && FC.typeOf(o.ev) !== 'cumple').slice(0, 4);
    const tomorrow = all.filter(o => o.start >= end && mine(o) && FC.typeOf(o.ev) !== 'festivo').length;
    const w = FC.weather, cur = w && w.current, dl = w && w.daily;
    const rain = dl && dl.precipitation_probability_max ? dl.precipitation_probability_max[0] : 0;
    const notes = (st.notes || []).filter(n => n.to === me && (!n.expires || n.expires >= ymd(now))).length;
    const shop = (st.shopping || []).filter(x => !x.done).length;
    const pr = FC.presence && FC.presence.trackedAny ? FC.presence.members || {} : null;
    const fam = (st.members || []).filter(x => x.id !== me);
    const visit = pr ? (st.guests || []).filter(g => pr[g.id] && pr[g.id].home) : []; // invitados: solo si están en casa
    const myS = (st.statuses || {})[me], myDef = myS && myS.status && FC.STATUSES.find(x => x.id === myS.status);
    const chips = [
      notes ? html`<button class="wel-chip press" data-weltab="notas">📝 ${notes} ${notes === 1 ? 'nota' : 'notas'} para ti</button>` : '',
      shop ? html`<button class="wel-chip press" data-weltab="hogar">🛒 ${shop} en la compra</button>` : '',
      rain >= 50 ? html`<span class="wel-chip warn">☔ ${rain} % de lluvia hoy</span>` : '',
      tomorrow ? html`<button class="wel-chip press" data-weltab="agenda">📅 Mañana: ${tomorrow} ${tomorrow === 1 ? 'plan' : 'planes'}</button>` : ''
    ].filter(Boolean);
    return html`<div class="wel-inner">
      <div class="wel-head">
        <div class="wel-av">${m ? avatar(m, 'lg') : ''}</div>
        <div class="wel-date">${cap(fmt(now, { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
        <h1 class="wel-hi">${hi}, <span>${m ? m.name : ''}</span> 👋</h1>
        ${cur ? html`<div class="wel-wx"><b>${wIcon(cur.weather_code, cur.is_day)}</b> ${Math.round(cur.temperature_2m)}°${dl ? html` <small>· ↑${Math.round(dl.temperature_2m_max[0])}° ↓${Math.round(dl.temperature_2m_min[0])}°</small>` : ''}${w.place ? html` <small>· ${w.place}</small>` : ''}</div>` : ''}
      </div>
      ${fest ? html`<div class="wel-banner fest">🎉 Hoy es festivo: <b>${eventTitle(fest)}</b></div>` : ''}
      ${bdays.map(o => html`<div class="wel-banner bday">🎂 Hoy: <b>${eventTitle(o)}</b> 🥳</div>`)}
      <section class="wel-card glass">
        <div class="wel-card-h"><b>Tu día</b><small class="muted">${next.length ? next.length + (next.length === 1 ? ' cosa' : ' cosas') : ''}</small></div>
        ${next.length ? next.map(o => html`<div class="wel-ev" style="--c:${safeColor(o.ev.color || ((mem((o.ev.memberIds || [])[0]) || {}).color) || '#7ee0ff')}"><b>${o.allDay ? 'Todo el día' : hm(o.start)}</b><span>${o.ev.emoji || FC.typeInfo(st, FC.typeOf(o.ev)).emoji} ${eventTitle(o)}</span></div>`)
          : html`<div class="wel-free">Nada más en tu agenda hoy ✨</div>`}
      </section>
      ${chips.length ? html`<div class="wel-chips">${chips}</div>` : ''}
      ${fam.length || visit.length ? html`<section class="wel-card glass wel-fam"><div class="wel-card-h"><b>${pr ? '¿Quién está en casa?' : 'La familia'}</b></div>
        <div class="wel-people">${fam.map(x => { const ss = (st.statuses || {})[x.id], sd = ss && ss.status && FC.STATUSES.find(y => y.id === ss.status), home = pr && pr[x.id] && pr[x.id].home;
          return html`<div class="wel-p ${pr ? (home ? 'home' : 'away') : ''}">${avatar(x)}<small>${x.name}</small><i>${pr ? (home ? '🏠' : '') : sd ? sd.emoji : ''}</i></div>`; })}${visit.map(g => html`<div class="wel-p home guest" title="De visita">${avatar(g)}<small>${g.name}</small><i>👋</i></div>`)}</div></section>` : ''}
      <div class="wel-acts">
        ${[['mando', '🎮', 'Mando'], ['agenda', '📅', 'Agenda'], ['@event-new', '➕', 'Evento'], ['@note-new', '📝', 'Nota'], ['hogar', '🛒', 'Compra'], ['@announce-custom', '📣', 'Avisar']].map(([k, i, l]) => html`<button class="wel-act glass press" ${k[0] === '@' ? raw(`data-welact="${k.slice(1)}"`) : raw(`data-weltab="${k}"`)}><i>${i}</i>${l}</button>`)}
      </div>
      <button class="btn glass press primary block wel-go" data-weltab="${tab === 'pizarra' ? 'mando' : tab}">Entrar ›</button>
      <div class="wel-foot">${myDef ? html`Tu estado: ${myDef.emoji} ${myS.text || myDef.label} · ` : ''}<button class="linkish" data-welstatus="1">${myDef ? 'cambiar' : '¿Cómo estás? Pon tu estado'}</button></div>
    </div>`;
  }
  function showWelcome() {
    if (!welcomeOn() || !S() || !me || !meM()) return;
    if (!welcomeEl) {
      welcomeEl = document.createElement('div'); welcomeEl.id = 'welcome'; welcomeEl.className = 'welcome-screen';
      document.body.appendChild(welcomeEl);
      welcomeEl.addEventListener('click', e => {
        const b = e.target.closest('[data-weltab],[data-welact],[data-welstatus]'); if (!b) return;
        const d = b.dataset;
        hideWelcome();
        if (d.weltab) { tab = d.weltab; localStorage.setItem('fc_tab', tab); if (tab === 'mas') sub.mas = ''; $('#page').scrollTop = 0; render(); }
        else if (d.welact) setTimeout(() => ACTIONS[d.welact] && ACTIONS[d.welact](), 250);
        else if (d.welstatus) { tab = 'mando'; render(); setTimeout(() => { const y = [...document.querySelectorAll('.sec h2')].find(h => h.textContent.includes('Yo ahora')); if (y) y.scrollIntoView({ behavior: 'smooth' }); }, 300); }
      });
      // Deslizar hacia arriba para entrar
      let y0 = null;
      welcomeEl.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; }, { passive: true });
      welcomeEl.addEventListener('touchend', e => { if (y0 != null && y0 - e.changedTouches[0].clientY > 90 && welcomeEl.scrollTop + welcomeEl.clientHeight >= welcomeEl.scrollHeight - 4) hideWelcome(); y0 = null; });
    }
    welcomeEl.innerHTML = welcomeHtml().s;
    welcomeEl.classList.remove('out'); welcomeEl.classList.add('in');
    document.body.classList.add('welcoming');
  }
  function refreshWelcome() { if (welcomeEl && welcomeEl.classList.contains('in')) { const y = welcomeEl.scrollTop; welcomeEl.innerHTML = welcomeHtml().s; welcomeEl.classList.add('static'); welcomeEl.scrollTop = y; } }
  function hideWelcome() {
    if (!welcomeEl) return;
    welcomeEl.classList.remove('in', 'static'); welcomeEl.classList.add('out');
    document.body.classList.remove('welcoming');
  }
  let welcomedOnce = false;
  // Al volver a la app tras un rato (20 min) se saluda otra vez
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 20 * 60e3) { hiddenAt = 0; showWelcome(); }
  });

  function whoAmI() {
    const st = S();
    $('#page').innerHTML = html`<section class="sec glass"><h2>¿Quién eres? 👋</h2><p class="muted" style="margin:0">Así sabremos quién escribe notas, vota o hace tareas.</p>
      <div class="who-grid">${(st.members || []).map(m => html`<button class="glass press" data-me="${m.id}">${avatar(m, 'lg')}${m.name}${m.locked ? ' 🔒' : ''}</button>`)}
      <button class="glass press" data-act="member-new"><span class="avatar lg" style="--c:#555">＋</span>Añadir</button></div></section>`.s;
  }

  // ------------------------------------------------------------------ páginas
  const sendNav = (m) => FC.send(Object.assign({ t: 'nav' }, m));
  const ANN = [['🍽️', '¡A comer!'], ['🍲', '¡A cenar!'], ['🚗', '¡Nos vamos!'], ['😴', '¡A dormir!'], ['🧸', '¡A recoger!'], ['🛁', '¡Al baño!'], ['📚', '¡Deberes!'], ['💞', '¡Reunión familiar!']];

  const PAGES = {
    mando() {
      const st = S();
      const views = [['home', '🏠', 'Inicio'], ['calendar', '📅', 'Calendario'], ['board', '🎨', 'Pizarra'], ['notes', '📝', 'Notas'], ['house', '🛒', 'Hogar'], ['family', '💞', 'Familia'], ['photos', '🖼️', 'Fotos'], ['extras', '✨', 'Más']];
      const myStatus = (st.statuses || {})[me] || {};
      const myMood = ((st.moods || {})[ymd(new Date())] || {})[me];
      const tips = FC.assistantTips(st, FC.weather, new Date());
      return html`
      ${tips.length ? html`<section class="sec glass asis"><header><h2>🧠 Asistente</h2><span class="chip">${tips.length}</span></header>
        <div class="asis-list">${tips.map(t => html`<div class="asis-row"><i>${t.icon}</i><span>${t.text}</span></div>`)}</div>
        <div class="grid3"><button class="btn glass press sm" data-tscroll="-1">▲ Subir</button><button class="btn glass press sm" data-tscroll="0">Arriba</button><button class="btn glass press sm" data-tscroll="1">▼ Bajar</button></div>
        <small class="muted">Los botones mueven el asistente en la pantalla.</small></section>` : ''}
      ${scrollBox()}
      <section class="sec glass"><header><h2>📺 Pantalla</h2></header>
        <div class="grid4">${views.map(([v, i, l]) => html`<button class="tile glass press" data-nav="${v}"><i>${i}</i>${l}</button>`)}</div>
        <div class="dpad"><button class="btn glass press" data-cal="-1">‹ Anterior</button><button class="btn glass press" data-cal="0">Hoy</button><button class="btn glass press" data-cal="1">Siguiente ›</button></div>
        <div class="grid3"><button class="btn glass press sm" data-calmode="month">Mes</button><button class="btn glass press sm" data-calmode="week">Semana</button><button class="btn glass press sm" data-calmode="agenda">Agenda</button></div>
        <div class="grid4"><button class="tile glass press" data-screen="saver"><i>🖼️</i>Fotos</button><button class="tile glass press" data-screen="night"><i>🌙</i>Noche</button>
          <button class="tile glass press" data-screen="wake"><i>☀️</i>Despertar</button><button class="tile glass press" data-screen="dismiss"><i>✖️</i>Cerrar avisos</button></div>
      </section>
      <section class="sec glass"><header><h2>📣 Llamar a todos</h2></header>
        <div class="grid4">${ANN.map(([e, t]) => html`<button class="tile glass press" data-ann="${e}|${t}"><i>${e}</i>${t.replace(/[¡!]/g, '')}</button>`)}</div>
        <button class="btn glass press block" data-act="announce-custom">✍️ Mensaje personalizado</button>
      </section>
      <section class="sec glass"><header><h2>⏲️ Temporizador</h2></header>
        <div class="grid4">${[1, 3, 5, 10, 15, 20, 30, 45].map(n => html`<button class="btn glass press" data-timer="${n}">${n} min</button>`)}</div>
        <button class="btn glass press block" data-act="timer-custom">Personalizado…</button>
        ${(st.timers || []).filter(t => t.endsAt > FC.now()).map(t => html`<div class="item"><span>${t.emoji || '⏲️'}</span><span class="grow t">${t.label}</span><b data-countdown="${t.endsAt}">${mmss((t.endsAt - FC.now()) / 1000)}</b><div class="acts"><button data-del="timers|${t.id}">✕</button></div></div>`)}
      </section>
      <section class="sec glass"><header><h2>🙋 Yo ahora</h2></header>
        ${(() => { const def = myStatus.status && FC.STATUSES.find(x => x.id === myStatus.status); return def ? html`<div class="st-now" style="--c:${def.color}"><span class="st-emo">${def.emoji}</span><span class="grow"><b>${myStatus.text || def.label}</b><br><small class="muted">${myStatus.text && !def.hidden ? def.label + ' · ' : ''}${ago(myStatus.ts)} · se ve en la pantalla</small></span><button class="btn sm glass press" data-act="status-clear">Quitar</button></div>` : ''; })()}
        <form class="row st-form" data-form="mystatus"><input name="text" type="text" maxlength="60" placeholder="✍️ Escribe algo: «Llego a las 8»…" value="${myStatus.text || ''}" autocomplete="off"><button class="btn glass press primary">Poner</button></form>
        <div class="st-sugs">${['Llego en 10 min', 'Vuelvo para cenar', 'En casa de la abuela', 'En el médico', 'Comprando', 'Llámame si necesitas algo'].map(t => html`<button class="mchip" data-sttext="${t}"><span>${t}</span></button>`)}</div>
        <div class="tag">Mi estado</div>
        <div class="mchips">${FC.STATUSES.filter(s => !s.hidden).map(s => html`<label class="mchip" style="--c:${s.color}"><input type="radio" name="mystatus" value="${s.id}" ${myStatus.status === s.id ? 'checked' : ''} data-status="${s.id}"><span>${s.emoji} ${s.label}</span></label>`)}<label class="mchip" style="--c:#adb5bd"><input type="radio" name="mystatus" value="" ${!myStatus.status ? 'checked' : ''} data-status="none"><span>➖ Nada</span></label></div>
        <small class="muted">Toca otra vez tu estado para quitarlo.</small>
        <div class="tag">¿Cómo me siento hoy?${myMood ? html` <small class="muted" style="text-transform:none;letter-spacing:0">· toca otra vez para quitarlo</small>` : ''}</div>
        <div class="emojis">${FC.MOODS.map(e => html`<button class="${myMood === e ? 'on' : ''}" data-mood="${e}">${e}</button>`)}</div>
      </section>
      <section class="sec glass"><header><h2>🎡 Ruleta</h2></header><p class="muted" style="margin:0">¿Quién friega? ¿Qué peli vemos? Que decida la suerte en la pantalla.</p>
        <div class="grid2"><button class="btn glass press" data-act="spin-members">👨‍👩‍👧 Entre la familia</button><button class="btn glass press" data-act="spin-custom">✏️ Opciones propias</button></div></section>`;
    },

    agenda() {
      const st = S(), now = new Date(), from = startOfDay(now);
      const segs = html`<div class="seg seg3"><button class="${sub.agenda !== 'cumples' ? 'on' : ''}" data-sub="agenda|">📅 Próximos</button><button class="${sub.agenda === 'cumples' ? 'on' : ''}" data-sub="agenda|cumples">🎂 Cumpleaños</button></div>`;
      if (sub.agenda === 'cumples') {
        // Cada cumpleaños una vez: el próximo de los siguientes 12 meses
        const seen = new Set();
        const list = occurrences(allEvents(st), from, addDays(from, 366)).filter(o => FC.typeOf(o.ev) === 'cumple').filter(o => !seen.has(o.ev.id) && seen.add(o.ev.id));
        let lastM = '';
        return html`${segs}<button class="btn glass press primary block" data-act="bday-new">🎂 Añadir cumpleaños</button>
          <section class="sec glass">${list.length ? list.map(o => {
            const days = Math.round((startOfDay(o.start) - from) / 864e5);
            const mk = fmt(o.start, { month: 'long', year: 'numeric' });
            const head = mk !== lastM ? html`<div class="tag" style="margin-top:.4rem">${cap(mk)}</div>` : ''; lastM = mk;
            const age = o.ev.birthYear ? o.start.getFullYear() - o.ev.birthYear : 0;
            const who = (o.ev.memberIds || []).map(mem).filter(Boolean)[0];
            const name = o.ev.title.replace(/^cumple(años)?\s+de\s+/i, '');
            return html`${head}<div class="item bday-item press ${days === 0 ? 'today' : ''}" data-edit="${o.ev.id}">
              <span class="bday-date"><b>${o.start.getDate()}</b><small>${fmt(o.start, { month: 'short' })}</small></span>
              <span class="grow"><span class="t">${who ? who.emoji + ' ' : ''}${name}</span><br><small>${age > 0 && age < 130 ? `Cumple ${age} · ` : ''}${days === 0 ? '🎉 ¡Es hoy!' : days === 1 ? 'Mañana' : `Faltan ${days} días`}${o.ev.external ? ' · 📥 ' + o.ev.external : ''}</small></span>
              <span class="bday-cake">${days === 0 ? '🥳' : o.ev.emoji || '🎂'}</span></div>`;
          }) : html`<div class="empty">Aún no hay cumpleaños. Añade los de la familia en Ajustes o pulsa «Añadir cumpleaños».</div>`}</section>`;
      }
      const occ = occurrences(allEvents(st), from, addDays(from, 45));
      let last = '';
      return html`${segs}<button class="btn glass press primary block" data-act="event-new">＋ Nuevo evento</button>
      <section class="sec glass">${occ.length ? occ.map(o => {
        const k = ymd(o.start < from ? from : o.start);
        const head = k !== last ? html`<div class="row" style="margin-top:.4rem"><div class="tag grow">${relDay(parseLocal(k), now)} · ${fmt(parseLocal(k), { day: 'numeric', month: 'short' })}</div><button class="btn sm glass press" data-showday="${k}">📺</button></div>` : '';
        last = k;
        const who = (o.ev.memberIds || []).map(mem).filter(Boolean);
        return html`${head}<div class="item ev-item press" style="--c:${evColor(o.ev)}" data-edit="${o.ev.id}"><span class="when">${o.allDay ? 'Día' : hm(o.start)}</span>
          <span class="grow"><span class="t">${o.ev.emoji || ''} ${eventTitle(o)}</span>${o.ev.location ? html`<br><small>📍 ${o.ev.location}</small>` : ''}${o.ev.external ? html`<br><small>📥 ${o.ev.external}</small>` : ''}</span>
          <span class="row" style="gap:0">${who.map(m => avatar(m, 'sm'))}</span></div>`;
      }) : html`<div class="empty">No hay eventos en las próximas semanas</div>`}</section>`;
    },

    notas() {
      const st = S();
      const notes = (st.notes || []).slice().sort((a, b) => (b.pinned - a.pinned) || (b.created - a.created));
      return html`<div class="grid2"><button class="btn glass press primary" data-act="note-new">✍️ Escribir nota</button><button class="btn glass press primary" data-act="note-draw">🖌️ Nota a mano</button></div>
      ${notes.map(n => { const a = mem(n.author), to = mem(n.to);
        return html`<section class="sec glass" style="box-shadow: inset 4px 0 0 ${FC.NOTE_COLORS[n.color] || '#ffe066'}">
          <div class="row">${avatar(a, 'sm')}<small class="muted grow">${a ? a.name : ''}${to ? ' → ' + to.name : ''} · ${ago(n.created)}</small>
            <div class="acts row" style="gap:.3rem"><button class="btn icon sm glass press" data-pin="${n.id}">${n.pinned ? '📌' : '📍'}</button><button class="btn icon sm glass press" data-react="${n.id}">❤️</button><button class="btn icon sm glass press" data-del="notes|${n.id}">🗑️</button></div></div>
          ${n.text ? html`<div style="white-space:pre-wrap;font-size:1.05rem">${n.text}</div>` : ''}
          ${n.img && /^data:image\//.test(n.img) ? html`<img src="${n.img}" style="max-width:100%;border-radius:1rem">` : ''}
          ${Object.keys(n.reactions || {}).length ? html`<small>${Object.entries(n.reactions).map(([e, c]) => `${e} ${c}  `)}</small>` : ''}</section>`; })}
      ${notes.length ? '' : html`<div class="empty glass sec">Todavía no hay notas</div>`}`;
    },

    hogar() {
      const st = S();
      const s = sub.hogar;
      const seg = html`<div class="seg" style="align-self:center">${[['compra', '🛒 Compra'], ['tareas', '🧹 Tareas'], ['menu', '🍽️ Menú'], ['premios', '⭐ Premios']].map(([k, l]) => html`<button class="${s === k ? 'on' : ''}" data-sub="hogar|${k}">${l}</button>`)}</div>`;
      if (s === 'compra') {
        const items = (st.shopping || []).slice().sort((a, b) => a.done - b.done || (a.cat || '').localeCompare(b.cat || ''));
        const cats = ['frutas y verduras', 'carne y pescado', 'lácteos', 'panadería', 'despensa', 'congelados', 'bebidas', 'limpieza', 'higiene', 'otros'];
        return html`${seg}<section class="sec glass"><form class="quick-add" data-form="shop"><input name="text" type="text" placeholder="Añadir… (ej: 2 tomates)" autocomplete="off" enterkeyhint="done"><button class="btn glass press primary">＋</button></form>
          <select name="cat" id="shop-cat">${cats.map(c => html`<option ${c === (localStorage.getItem('fc_cat') || 'otros') ? 'selected' : ''}>${c}</option>`)}</select>
          ${items.map(it => html`<div class="item press" data-shop="${it.id}"><span class="check ${it.done ? 'on' : ''}"></span><span class="grow"><span class="t ${it.done ? 'done-text' : ''}">${it.qty ? it.qty + ' × ' : ''}${it.text}</span><br><small>${it.cat || ''}</small></span><div class="acts"><button data-del="shopping|${it.id}">✕</button></div></div>`)}
          ${items.some(i => i.done) ? html`<button class="btn glass press" data-act="shop-clear">🧹 Quitar los tachados</button>` : ''}</section>`;
      }
      if (s === 'tareas') {
        return html`${seg}<button class="btn glass press primary block" data-act="chore-new">＋ Nueva tarea</button><section class="sec glass">
          ${(st.chores || []).map(c => { const done = FC.choreDone(c), who = mem(done ? c.doneBy : c.memberId);
            return html`<div class="item"><button class="check ${done ? 'on' : ''}" style="border:0;background:transparent" data-chore="${c.id}"></button><span>${c.emoji || '✅'}</span>
              <span class="grow"><span class="t ${done ? 'done-text' : ''}">${c.title}</span><br><small>${who ? who.name : 'Cualquiera'} · +${c.points} ⭐ · ${c.freq === 'weekly' ? 'semanal' : c.freq === 'once' ? 'una vez' : 'diaria'}</small></span>
              <div class="acts"><button data-editchore="${c.id}">✎</button><button data-del="chores|${c.id}">✕</button></div></div>`; })}
          ${(st.chores || []).length ? '' : html`<div class="empty">Sin tareas</div>`}</section>`;
      }
      if (s === 'menu') {
        const ws = startOfWeek(new Date(), st.settings.weekStart ?? 1);
        const meal = (d, slot) => ((st.meals || []).find(m => m.date === d && m.slot === slot) || {}).text || '';
        const weeks = [0, 7];
        return html`${seg}${weeks.map(off => html`<section class="sec glass"><header><h2>${off ? 'Semana que viene' : 'Esta semana'}</h2></header>
          <div class="meal-grid"><span></span><span class="tag">Comida</span><span class="tag">Cena</span>
          ${Array.from({ length: 7 }, (_, i) => { const d = addDays(ws, i + off), k = ymd(d);
            return html`<span class="d ${sameDay(d, new Date()) ? 'today' : ''}">${cap(DAYS_SHORT[d.getDay()])} ${d.getDate()}</span>
              <input type="text" value="${meal(k, 'comida')}" data-meal="${k}|comida" placeholder="—"><input type="text" value="${meal(k, 'cena')}" data-meal="${k}|cena" placeholder="—">`; })}
          </div></section>`)}
          <button class="btn glass press block" data-act="meal-shop">🛒 Pasar ingredientes de hoy a la compra</button>`;
      }
      // premios
      return html`${seg}<section class="sec glass"><header><h2>⭐ Estrellas</h2></header>
        ${(st.members || []).map(m => html`<div class="item">${avatar(m, 'sm')}<span class="grow t">${m.name}</span><b>⭐ ${FC.points(st, m.id)}</b><small>🔥${FC.streak(st, m.id)}</small><div class="acts"><button data-give="${m.id}">＋</button></div></div>`)}</section>
        <section class="sec glass"><header><h2>🎁 Recompensas</h2><button class="btn sm glass press" data-act="reward-new">＋</button></header>
        ${(st.rewards || []).map(r => html`<div class="item"><span>${r.emoji || '🎁'}</span><span class="grow"><span class="t">${r.title}</span><br><small>⭐ ${r.cost}</small></span>
          <button class="btn sm glass press good" data-redeem="${r.id}" ${FC.points(st, me) < r.cost ? 'disabled' : ''}>Canjear</button><div class="acts"><button data-del="rewards|${r.id}">✕</button></div></div>`)}</section>
        <section class="sec glass"><header><h2>📜 Historial</h2></header>${(st.pointsLog || []).slice(-12).reverse().map(p => { const m = mem(p.memberId);
          return html`<div class="row"><small class="grow">${m ? m.emoji + ' ' + m.name : ''} · ${p.reason}</small><b style="color:${p.points >= 0 ? 'var(--good)' : 'var(--bad)'}">${p.points > 0 ? '+' : ''}${p.points}</b></div>`; })}</section>`;
    },

    familia() {
      const st = S(), t = ymd(new Date());
      const moods = (st.moods || {})[t] || {};
      return html`<section class="sec glass"><header><h2>👨‍👩‍👧 Ahora mismo</h2></header>
        ${(st.members || []).map(m => { const s = (st.statuses || {})[m.id]; const def = s && FC.STATUSES.find(x => x.id === s.status);
          return html`<div class="item">${avatar(m)}<span class="grow"><span class="t">${m.name}</span> ${moods[m.id] || ''}<br><small>${def ? def.emoji + ' ' + (s.text || def.label) + ' · ' + ago(s.ts) : 'Sin estado'}</small></span></div>`; })}
        <button class="btn glass press" data-act="status-text">💬 Estado con mensaje</button></section>
      <section class="sec glass"><header><h2>📋 Rutinas</h2><button class="btn sm glass press" data-act="routine-new">＋</button></header>
        ${(st.routines || []).map(r => { const p = (r.progress || {})[t] || {}; const m = mem(r.memberId); const done = r.steps.filter(x => p[x.id]).length;
          return html`<div class="col"><div class="row"><b class="grow">${r.emoji || '📋'} ${r.name} ${m ? '· ' + m.name : ''}</b><small class="muted">${done}/${r.steps.length}</small><button class="btn icon sm glass press" data-editroutine="${r.id}">✎</button></div>
            <div class="progress"><i style="width:${r.steps.length ? done / r.steps.length * 100 : 0}%"></i></div>
            ${r.steps.map(x => html`<div class="item press" data-step="${r.id}|${x.id}"><span class="check ${p[x.id] ? 'on' : ''}"></span><span>${x.emoji || '•'}</span><span class="grow ${p[x.id] ? 'done-text' : ''}">${x.text}</span></div>`)}</div>`; })}
        ${(st.routines || []).length ? '' : html`<div class="empty">Crea rutinas para los peques: mañana, noche, deberes…</div>`}</section>
      <section class="sec glass"><header><h2>🫙 Tarro de gratitud</h2></header>
        <form class="quick-add" data-form="grat"><input name="text" type="text" placeholder="Hoy agradezco…" autocomplete="off"><button class="btn glass press primary">💛</button></form>
        ${(st.gratitude || []).slice(-15).reverse().map(g => { const a = mem(g.author); return html`<div class="item"><span>💛</span><span class="grow">${g.text}<br><small>${a ? a.name : ''} · ${ago(g.created)}</small></span><div class="acts"><button data-del="gratitude|${g.id}">✕</button></div></div>`; })}</section>`;
    },

    mas() {
      if (sub.mas && sub.mas.startsWith('h-')) return html`<button class="btn glass press sm" style="align-self:flex-start" data-sub="mas|casa">‹ Herramientas</button>${hPage(sub.mas.slice(2))}`;
      if (sub.mas === 'casa') return html`<button class="btn glass press sm" style="align-self:flex-start" data-sub="mas|">‹ Volver</button>${hHome()}`;
      if (sub.mas === 'buscar') return html`<button class="btn glass press sm" style="align-self:flex-start" data-sub="mas|">‹ Volver</button>${hSearchPage()}`;
      if (sub.mas === 'copia') return html`<button class="btn glass press sm" style="align-self:flex-start" data-sub="mas|">‹ Volver</button>${hBackupPage()}`;
      if (sub.mas) return html`<button class="btn glass press sm" style="align-self:flex-start" data-sub="mas|">‹ Volver</button>${(MASP[sub.mas] || (() => ''))()}`;
      const hn = H.dueList(S()).length + H.doses(S()).filter(d => !d.taken && d.at < new Date()).length;
      return html`<button class="tile glass press h-big" data-sub="mas|casa"><i>🧰</i><span>Herramientas de casa<br><small class="muted">Despensa, medicinas, recibos, plantas, coche, gastos…</small></span>${hn ? html`<b class="h-badge">${hn}</b>` : ''}</button>
        <div class="grid2">${MAS.map(x => html`<button class="tile glass press" data-sub="mas|${x.id}"><i>${x.icon}</i>${x.label}</button>`)}</div>
        <section class="sec glass"><div class="muted">💬 ${FC.questionOfDay()}</div></section>`;
    }
  };

  // ---------------------------------------------------------------- herramientas de casa (public/shared/house.js)
  const H = window.FCH;
  const hItems = tool => {
    const list = (S()[tool.col] || []).slice();
    const due = i => { const d = tool.due && tool.due(i); return d && d.date && !isNaN(d.date) ? +d.date : Infinity; };
    list.sort(tool.sort || ((a, b) => (tool.done ? !!tool.done(a) - !!tool.done(b) : 0) || due(a) - due(b) || (b.created || 0) - (a.created || 0)));
    return list;
  };
  const hDue = (tool, i) => {
    if (!tool.due) return null;
    const d = tool.due(i); if (!d || !d.date || isNaN(d.date)) return null;
    const days = daysBetween(startOfDay(new Date()), d.date);
    const x = { date: d.date, days, word: d.word, exact: d.exact, warn: d.warn };
    return { txt: H.dueText(x), cls: days < 0 || (d.exact && d.date < new Date()) ? 'bad' : days <= d.warn ? 'warn' : '', far: days > d.warn };
  };
  const hLabel = (a, i) => typeof a.l === 'function' ? a.l(i, me) : a.l;
  function hCtx(tool, i) {
    return {
      me, toast, ask: q => confirm(q), prompt: (q, d) => prompt(q, d),
      patch: p => FC.update(tool.col, i.id, p),
      remove: () => FC.remove(tool.col, i.id),
      shop: (text, qty) => FC.add('shopping', { text: String(text).slice(0, 80), qty: qty || '', cat: 'otros', done: false }),
      meal: (date, slot, text) => { const ex = (S().meals || []).find(m => m.date === date && m.slot === slot); if (ex) FC.update('meals', ex.id, { text }); else FC.add('meals', { date, slot, text }); }
    };
  }
  function hRow(tool, i) {
    const due = hDue(tool, i), done = tool.done && tool.done(i);
    const sub = tool.sub ? tool.sub(i, me) : '';
    const acts = (tool.acts || []).filter(a => !a.show || a.show(i, me));
    const extra = tool.extra === 'checklist' ? html`<div class="h-check">${H.lines(i.items).map(l => html`<label class="h-cl ${(i.checked || {})[l] ? 'on' : ''}"><input type="checkbox" data-hcheck="${i.id}" value="${l}" ${(i.checked || {})[l] ? 'checked' : ''}><span>${l}</span></label>`)}
        <button class="btn sm glass press" data-hact="${tool.id}|${i.id}|reset">↺ Empezar de nuevo</button></div>` : '';
    const link = i.url && /^https?:\/\//.test(i.url) ? html` <a href="${i.url}" target="_blank" rel="noopener">🔗</a>` : '';
    const tel = i.tel ? html` <a class="btn sm glass press" href="tel:${String(i.tel).replace(/[^\d+]/g, '')}">📞 Llamar</a>` : '';
    return html`<div class="h-item ${done ? 'is-done' : ''}">
      <div class="row"><span class="grow"><span class="t ${done ? 'done-text' : ''}">${H.titleOf(tool, i, me)}</span>${link}${sub ? html`<br><small class="muted">${sub}</small>` : ''}${due && !done ? html`<br><span class="h-due ${due.cls}">${due.far ? '📆 ' : due.cls === 'bad' ? '🔴 ' : '🟠 '}${due.txt}</span>` : ''}</span>
        <div class="acts"><button data-hedit="${tool.id}|${i.id}" title="Editar">✎</button><button data-hact="${tool.id}|${i.id}|del" title="Borrar">✕</button></div></div>
      ${tool.progress ? html`<div class="progress"><i style="width:${Math.round(tool.progress(i) * 100)}%"></i></div>` : ''}
      ${i.notes && tool.id !== 'documentos' ? html`<small class="muted h-notes">${i.notes}</small>` : ''}
      ${i.steps ? html`<details><summary class="muted">Ver la receta</summary><small>${H.lines(i.ingredients).map(x => '• ' + x).join('\n')}</small><p>${i.steps}</p></details>` : ''}
      ${acts.length || tel ? html`<div class="h-acts">${acts.map(a => html`<button class="btn sm glass press" data-hact="${tool.id}|${i.id}|${a.id}">${hLabel(a, i)}</button>`)}${tel}</div>` : ''}
      ${extra}</div>`;
  }
  function hExtra(tool) {
    const st = S();
    if (tool.id === 'medicinas') {
      const ds = H.doses(st);
      return ds.length ? html`<section class="sec glass"><header><h2>💊 Tomas de hoy</h2></header>${ds.map(d => { const m = mem(d.med.member), late = !d.taken && d.at < new Date();
        return html`<button class="item press h-dose ${d.taken ? 'on' : late ? 'late' : ''}" data-hdose="${d.med.id}|${d.time}"><span class="check ${d.taken ? 'on' : ''}"></span><b>${d.time}</b><span class="grow">${d.med.text}${d.med.dose ? ' · ' + d.med.dose : ''}<br><small class="muted">${m ? m.emoji + ' ' + m.name : 'Todos'}${late ? ' · ⏰ ¡pendiente!' : ''}</small></span></button>`; })}</section>` : '';
    }
    if (tool.extra === 'balances') {
      const bal = H.balances(st), pays = H.settle(bal);
      if (!(st.expenses || []).length) return '';
      return html`<section class="sec glass"><header><h2>⚖️ Cuentas</h2></header>
        ${(st.members || []).map(m => html`<div class="row">${avatar(m, 'sm')}<span class="grow">${m.name}</span><b style="color:${bal[m.id] > 0.004 ? 'var(--good)' : bal[m.id] < -0.004 ? 'var(--bad)' : 'inherit'}">${bal[m.id] > 0.004 ? 'le deben ' : bal[m.id] < -0.004 ? 'debe ' : ''}${H.euro(Math.abs(bal[m.id] || 0))}</b></div>`)}
        ${pays.length ? html`<div class="tag">Para quedar en paz</div>${pays.map(p => html`<div class="row">💸 <b>${(mem(p.from) || {}).name}</b> paga <b>${H.euro(p.amount)}</b> a <b>${(mem(p.to) || {}).name}</b></div>`)}
        <button class="btn glass press" data-hbulk="gastos|settle">✔️ Ya hemos saldado: empezar de cero</button>` : html`<div class="muted">Estáis en paz ✨</div>`}</section>`;
    }
    if (tool.extra === 'piggy') {
      return html`<section class="sec glass"><header><h2>🐷 Saldos</h2></header>${(st.members || []).map(m => html`<div class="row">${avatar(m, 'sm')}<span class="grow">${m.name}</span><b>${H.euro(H.piggy(st, m.id))}</b><button class="btn sm glass press" data-hbulk="hucha|pay|${m.id}">＋ Paga</button></div>`)}</section>`;
    }
    return '';
  }
  function hPage(id) {
    const tool = H.BY_ID[id]; if (!tool) return '';
    const items = hItems(tool), past = tool.past ? items.filter(tool.past) : [], cur = tool.past ? items.filter(i => !tool.past(i)) : items;
    return html`<section class="sec glass"><header><h2>${tool.icon} ${tool.label}</h2><button class="btn sm glass press primary" data-hadd="${tool.id}">＋ Añadir</button></header>
        <p class="muted" style="margin:0">${tool.hint}</p>
        <div class="row" style="gap:.4rem;flex-wrap:wrap">${items.length ? html`<button class="btn sm glass press" data-hshare="${tool.id}">📤 Compartir</button>` : ''}${tool.bulk && items.length ? html`<button class="btn sm glass press" data-hbulk="${tool.id}|bulk">${tool.bulk.l}</button>` : ''}</div></section>
      ${hExtra(tool)}
      <section class="sec glass">${cur.length ? cur.map(i => hRow(tool, i)) : html`<div class="empty">Nada todavía. Pulsa «＋ Añadir».</div>`}</section>
      ${past.length ? html`<section class="sec glass"><header><h2>📜 Historial</h2></header>${past.slice().reverse().map(i => hRow(tool, i))}</section>` : ''}`;
  }
  function hHome() {
    const st = S(), due = H.dueList(st), ds = H.doses(st).filter(d => !d.taken && d.at < new Date(Date.now() + 3600e3)), bins = H.binsToday(st);
    const cs = c => (st[H.BY_ID[c] ? H.BY_ID[c].col : c] || []).length;
    return html`${due.length || ds.length || bins.length ? html`<section class="sec glass"><header><h2>⏰ Pendientes de casa</h2></header>
        ${bins.length ? html`<div class="row">🗑️ <span class="grow">Esta noche: <b>${bins.map(b => b.text).join(', ')}</b></span></div>` : ''}
        ${ds.map(d => html`<button class="item press" data-hdose="${d.med.id}|${d.time}"><span class="check"></span><span class="grow">💊 ${d.time} · ${d.med.text}${(mem(d.med.member) || {}).name ? ' · ' + mem(d.med.member).name : ''}</span></button>`)}
        ${due.slice(0, 8).map(x => html`<button class="item press" data-sub="mas|h-${x.tool.id}"><span>${x.tool.icon}</span><span class="grow">${x.title}<br><small class="h-due ${x.days < 0 ? 'bad' : 'warn'}">${H.dueText(x)}</small></span><b>›</b></button>`)}</section>` : ''}
      ${H.GROUPS.map(([g, gl]) => html`<section class="sec glass"><header><h2>${gl}</h2></header><div class="h-grid">${H.TOOLS.filter(t => t.group === g).map(t => html`<button class="h-tile press" data-sub="mas|h-${t.id}"><i>${t.icon}</i><span>${t.label}</span>${cs(t.id) ? html`<small>${cs(t.id)}</small>` : ''}</button>`)}</div></section>`)}
      <section class="sec glass"><header><h2>🔔 Avisos de casa</h2></header>
        <p class="muted" style="margin:0">Lo que vence o toca avisa al móvil (actívalo en <i>Avisos al móvil</i>). Las medicinas y los recordatorios, a su hora.</p>
        ${[['hour', 'Avisar de lo que vence a las', '09:00'], ['binTime', 'Avisar de la basura a las', '20:30'], ['summary', 'Resumen del día a las', '']].map(([k, l, d]) => html`<label class="field">${l}<select data-hset="${k}">${(k === 'summary' ? [''] : []).concat(['07:00', '07:30', '08:00', '08:30', '09:00', '10:00', '12:00', '14:00', '18:00', '19:00', '20:00', '20:30', '21:00', '22:00']).map(h => html`<option value="${h}" ${((st.settings.house || {})[k] ?? d) === h ? 'selected' : ''}>${h || 'No mandar resumen'}</option>`)}</select></label>`)}
      </section>`;
  }
  function hSearchPage() {
    return html`<section class="sec glass"><header><h2>🔍 Buscar en todo</h2></header>
      <input type="search" data-hsearch placeholder="Dentista, adornos, lentejas, ITV…" autocomplete="off" value="${hq}">
      <div id="h-results">${hResults(hq)}</div></section>`;
  }
  let hq = '';
  function hResults(q) {
    const r = H.search(S(), q);
    if (!q || q.trim().length < 2) return html`<p class="muted">Busca en el calendario, las notas, la compra, el menú y todas las herramientas de casa.</p>`;
    if (!r.length) return html`<p class="muted">No encuentro nada con «${q}».</p>`;
    return html`${r.map((x, n) => html`<button class="item press" data-hgo="${n}"><span class="grow"><span class="t">${x.title}</span><br><small class="muted">${x.sub}</small></span><b>›</b></button>`)}`;
  }
  function hBackupPage() {
    return html`<section class="sec glass"><header><h2>💾 Copia de seguridad</h2></header>
      <p class="muted" style="margin:0">Descarga todo (calendario, notas, listas, herramientas…) en un archivo. Guárdalo en tu móvil o en la nube por si un día se estropea la tarjeta de la Raspberry. No incluye el PIN ni las claves.</p>
      <a class="btn glass press primary block" href="/api/backup" download>⬇️ Descargar la copia</a>
      <small class="muted">Para recuperarla, copia el archivo como <code>data/db.json</code> en la Raspberry (con el calendario parado).</small></section>`;
  }
  function hSheet(tool, it) {
    const isNew = !it; it = it || {};
    const defv = f => f.def === 'today' ? ymd(new Date()) : f.def === 'me' ? me : f.def === 'hour' ? FC.localStr(new Date(Math.ceil(Date.now() / 1800e3) * 1800e3 + 1800e3)) : '';
    const v = f => it[f.k] != null ? it[f.k] : isNew ? defv(f) : '';
    const field = f => {
      const req = f.req ? 'required' : '';
      if (f.t === 'area') return html`<label class="field">${f.l}<textarea name="${f.k}" rows="4" placeholder="${f.ph || ''}" ${req}>${v(f)}</textarea></label>`;
      if (f.t === 'select') return html`<label class="field">${f.l}<select name="${f.k}">${f.opts.map(o => html`<option ${v(f) === o ? 'selected' : ''}>${o}</option>`)}</select></label>`;
      if (f.t === 'member') return html`<label class="field">${f.l}<select name="${f.k}" ${req}>${f.noAll ? '' : html`<option value="">Todos</option>`}${(S().members || []).map(m => html`<option value="${m.id}" ${v(f) === m.id ? 'selected' : ''}>${m.emoji} ${m.name}</option>`)}</select></label>`;
      if (f.t === 'members') return html`<div class="tag">${f.l}</div>${memberChips(f.k, v(f) || [])}`;
      if (f.t === 'days') return html`<div class="tag">${f.l}</div><div class="mchips">${[1, 2, 3, 4, 5, 6, 0].map(d => html`<label class="mchip"><input type="checkbox" name="${f.k}" value="${d}" ${(v(f) || []).map(Number).includes(d) ? 'checked' : ''}><span>${H.WD[d]}</span></label>`)}</div>`;
      const type = { date: 'date', datetime: 'datetime-local', num: 'number', money: 'text', url: 'url', tel: 'tel' }[f.t] || 'text';
      return html`<label class="field">${f.l}<input name="${f.k}" type="${type}" ${f.t === 'money' ? raw('inputmode="decimal"') : f.t === 'num' ? raw('inputmode="decimal" step="any"') : ''} value="${v(f)}" placeholder="${f.ph || ''}" maxlength="${f.t === 'url' ? 400 : 120}" ${req}></label>`;
    };
    sheet(html`<h2>${tool.icon} ${isNew ? 'Añadir' : 'Editar'} · ${tool.label}</h2><form class="col">${tool.fields.map(field)}
      <button class="btn glass press primary block">${isNew ? 'Añadir' : 'Guardar'}</button><button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    fd => {
      const item = {};
      for (const f of tool.fields) {
        if (f.t === 'members' || f.t === 'days') item[f.k] = fd.getAll(f.k).map(x => f.t === 'days' ? +x : x);
        else { let x = String(fd.get(f.k) || '').trim(); if (f.t === 'money' || f.t === 'num') x = x ? String(H.num(x)) : ''; if (f.t === 'url' && x && !/^https?:\/\//.test(x)) x = 'https://' + x; item[f.k] = x.slice(0, f.t === 'area' ? 4000 : 400); }
      }
      if (tool.id === 'medicinas' && !H.times(item.times).length) { toast('Pon al menos una hora, como 08:00'); return false; }
      if (isNew) { item.by = tool.id === 'deseos' ? '' : undefined; item.author = me; FC.add(tool.col, item); toast(`${tool.icon} Añadido`); }
      else FC.update(tool.col, it.id, item);
    });
  }
  function hShare(tool) {
    const text = `${tool.icon} ${tool.label}\n` + hItems(tool).filter(i => !(tool.done && tool.done(i))).map(i => { const d = hDue(tool, i); const s = tool.sub ? tool.sub(i, me) : ''; return `• ${H.titleOf(tool, i, me)}${s ? ' (' + s + ')' : ''}${d && !d.far ? ' — ' + d.txt : ''}`; }).join('\n');
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Copiado: pégalo en WhatsApp 📋'));
    else prompt('Copia esto:', text);
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-hadd],[data-hedit],[data-hact],[data-hdose],[data-hshare],[data-hbulk],[data-hgo]'); if (!t) return;
    const d = t.dataset, st = S();
    if (d.hadd) return hSheet(H.BY_ID[d.hadd]);
    if (d.hshare) return hShare(H.BY_ID[d.hshare]);
    if (d.hgo) {
      const x = H.search(st, hq)[+d.hgo]; if (!x) return;
      if (x.kind === 'tool') sub.mas = 'h-' + x.tool.id;
      else if (x.kind === 'event') { tab = 'agenda'; }
      else if (x.kind === 'note') tab = 'notas';
      else { tab = 'hogar'; sub.hogar = x.kind === 'chore' ? 'tareas' : x.kind === 'meal' ? 'menu' : 'compra'; }
      localStorage.setItem('fc_tab', tab); $('#page').scrollTop = 0; return render();
    }
    if (d.hdose) {
      const [id, tm] = d.hdose.split('|'), m = (st.meds || []).find(x => x.id === id); if (!m) return;
      const k = ymd(new Date()), cur = ((m.taken || {})[k] || []).slice(), on = cur.includes(tm);
      FC.update('meds', id, { taken: { [k]: on ? cur.filter(x => x !== tm) : cur.concat(tm) } }); FC.play('pop');
      if (!on) toast(`💊 ${m.text} de las ${tm}: tomada`);
      return;
    }
    if (d.hbulk) {
      const [tid, kind, arg] = d.hbulk.split('|'), tool = H.BY_ID[tid];
      if (kind === 'bulk') tool.bulk.run(hItems(tool), hCtx(tool, {}));
      else if (kind === 'settle') { if (confirm('¿Borrar todos los gastos y empezar de cero?')) (st.expenses || []).forEach(x => FC.remove('expenses', x.id)); }
      else if (kind === 'pay') { const v = prompt(`¿Cuánto le das a ${(mem(arg) || {}).name}? (€)`, (st.settings.house || {}).allowance || '5'); if (v != null && H.num(v)) { FC.add('piggy', { member: arg, amount: String(H.num(v)), text: 'Paga' }); FC.merge('settings', { house: { allowance: String(H.num(v)) } }); toast('🐷 ¡Paga añadida!'); } }
      return;
    }
    const [tid, id, act] = (d.hedit || d.hact).split('|'), tool = H.BY_ID[tid], it = (st[tool.col] || []).find(x => x.id === id); if (!it) return;
    if (d.hedit) return hSheet(tool, it);
    if (act === 'del') { if (confirm(`¿Borrar «${H.titleOf(tool, it, me)}»?`)) FC.remove(tool.col, id); return; }
    if (act === 'reset') return FC.update(tool.col, id, { checked: null });
    const a = (tool.acts || []).find(x => x.id === act); if (a) { a.run(it, hCtx(tool, it)); FC.play('pop'); }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.hcheck) { const it = (S().packing || []).find(x => x.id === t.dataset.hcheck); if (it) FC.update('packing', it.id, { checked: { [t.value]: t.checked ? 1 : null } }); }
    else if (t.dataset.hset) FC.merge('settings', { house: { [t.dataset.hset]: t.value } });
  });
  document.addEventListener('input', e => { if (e.target.dataset && 'hsearch' in e.target.dataset) { hq = e.target.value; const r = $('#h-results'); if (r) r.innerHTML = hResults(hq).s; } });

  // ---------------------------------------------------------------- control por voz
  const VZ_VIEWS = { home: 'Inicio', calendar: 'Calendario', board: 'Pizarra', notes: 'Notas', house: 'Hogar', family: 'Familia', photos: 'Álbum de fotos', extras: 'Más' };
  const VZ_SCREENS = { saver: 'Pase de fotos', night: 'Modo noche', wake: 'Encender la pantalla', dismiss: 'Quitar los avisos' };
  function voiceDesc(b) {
    if (b.kind === 'view') return '📺 Enseña ' + (VZ_VIEWS[b.arg] || b.arg);
    if (b.kind === 'screen') return '📺 ' + (VZ_SCREENS[b.arg] || b.arg);
    if (b.kind === 'announce') return `${b.emoji || '📣'} Aviso: «${b.text}»`;
    if (b.kind === 'tv') return b.arg === 'off' ? '📺 Apaga la tele' : '📺 Enciende la tele';
    if (b.kind === 'star') return '⭐ Una estrella para ' + ((FC.person(b.arg) || {}).name || '¿?');
    if (b.kind === 'unstar') return '➖ Quita una estrella a ' + ((FC.person(b.arg) || {}).name || '¿?');
    return '';
  }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canListen = !!SR && window.isSecureContext;
  let vRec = null, vLast = null;
  function voiceBox() {
    return html`<form class="vz-box" data-vform="1"><input type="text" name="vtext" placeholder="${canListen ? 'Toca 🎤 y habla, o escribe aquí' : 'Escribe o usa el 🎤 del teclado'}" autocomplete="off" enterkeyhint="send">
      <button type="button" class="vz-mic press ${vRec ? 'on' : ''}" data-vmic="1" aria-label="Hablar">🎤</button><button class="vz-send press" aria-label="Enviar">➤</button></form>
      ${vLast ? html`<div class="vz-res ${vLast.ok ? 'ok' : 'bad'}"><small>«${vLast.said}»</small><b>${vLast.text}</b></div>` : ''}`;
  }
  function voiceSend(text) {
    text = String(text || '').trim(); if (!text) return;
    FC.act('voiceCmd', { text, from: me }); FC.play('pop');
  }
  function voiceListen(form) {
    const inp = $('[name=vtext]', form);
    if (!canListen) { inp.focus(); toast(window.isSecureContext ? 'Este navegador no deja usar el micro: usa el 🎤 del teclado' : 'Aquí el micro solo va desde la web segura (https). Usa el 🎤 del teclado', 'warn'); return; }
    if (vRec) { try { vRec.stop(); } catch (e) {} return; }
    const r = new SR(); vRec = r; r.lang = 'es-ES'; r.interimResults = true; r.maxAlternatives = 1;
    const mic = $('[data-vmic]', form); mic.classList.add('on'); inp.value = ''; inp.placeholder = 'Te escucho…';
    let final = '';
    r.onresult = e => { let t = ''; for (const x of e.results) { t += x[0].transcript; if (x.isFinal) final = t; } inp.value = t; };
    r.onerror = e => { if (e.error === 'not-allowed') toast('Deja usar el micrófono en los permisos del navegador', 'warn'); else if (e.error !== 'no-speech' && e.error !== 'aborted') toast('No te he oído bien 🙉', 'warn'); };
    r.onend = () => { vRec = null; mic.classList.remove('on'); inp.placeholder = 'Toca 🎤 y habla, o escribe aquí'; const t = (final || inp.value).trim(); if (t) { voiceSend(t); inp.value = ''; } };
    try { r.start(); } catch (e) { vRec = null; mic.classList.remove('on'); }
  }
  FC.on('voiceRes', m => { vLast = m; toast(m.ok ? m.text : '🤔 No lo he entendido: «' + m.said + '»', m.ok ? undefined : 'warn'); if (m.ok) FC.play('success'); $$('.vz-box').forEach(f => { const nx = f.nextElementSibling; if (nx && nx.classList.contains('vz-res')) nx.remove(); f.insertAdjacentHTML('afterend', html`<div class="vz-res ${m.ok ? 'ok' : 'bad'}"><small>«${m.said}»</small><b>${m.text}</b></div>`.s); }); });
  FC.on('voice', () => { if (tab === 'mas' && sub.mas === 'voz') schedule(true); });
  function voiceDiag(v) {
    const ev = v.events || [], v6 = v.ipv6 || [];
    return html`<div class="tv-diag"><b>🔎 Qué ha pasado</b>
      <div>📶 Se anuncia por: ${v.iface || '⚠️ no encuentro la red de casa'}</div>
      <div>${v6.length ? '🌐 IPv6 de la Raspberry: ' + v6.join(' · ') : '⚠️ La Raspberry tiene el IPv6 apagado y Google Home lo necesita (basta el «local», sin tocar el router).'}</div>
      ${ev.length ? ev.map(x => html`<div>${hm(new Date(x.ts))} · ${x.text}</div>`) : html`<div class="muted">Aún nada. Empieza a añadirlo en Google Home y mira aquí.</div>`}
      <small class="muted">Registro completo en la Raspberry: <code>tail -n 120 ~/family-calendar/data/matter/registro.txt</code></small></div>`;
  }
  function drawVoiceQr() {
    $$('[data-vqr]').forEach(el => { const code = el.dataset.vqr; if (!code || el.dataset.done === code) return; el.dataset.done = code;
      fetch('/api/voiceqr', { headers: { Authorization: 'Bearer ' + FC.token } }).then(r => r.ok ? r.text() : '').then(t => { const i = t.indexOf('<svg'); if (i >= 0) el.innerHTML = t.slice(i).replace(/width="256" height="256"/, 'viewBox="0 0 256 256"'); }).catch(() => {}); });
  }
  function voiceSheet(b) {
    const isNew = !b; b = b || { name: '', kind: 'announce', text: '', emoji: '📣' };
    const val = b.kind === 'announce' ? 'announce' : b.kind + ':' + b.arg;
    const opts = [['Enseñar en la pantalla', Object.entries(VZ_VIEWS).map(([k, l]) => ['view:' + k, l])], ['Pantalla', Object.entries(VZ_SCREENS).map(([k, l]) => ['screen:' + k, l])], ['Avisos', [['announce', '📣 Mandar un aviso']]], ['Estrellas', (S().members || []).flatMap(m => [['star:' + m.id, '⭐ Una estrella para ' + m.name], ['unstar:' + m.id, '➖ Quitar una estrella a ' + m.name]])], ['Tele', [['tv:on', 'Encender la tele'], ['tv:off', 'Apagar la tele']]]];
    sheet(html`<h2>${isNew ? 'Nueva orden' : 'Editar orden'}</h2><form class="col">
      <label class="field">Nombre (así sale en Google Home)<input name="name" type="text" value="${b.name}" placeholder="Ej: Llamar a cenar" required maxlength="32"></label>
      <label class="field">Qué hace<select name="what">${opts.map(([g, list]) => html`<optgroup label="${g}">${list.map(([k, l]) => html`<option value="${k}" ${val === k ? 'selected' : ''}>${l}</option>`)}</optgroup>`)}</select></label>
      <div class="vz-ann ${b.kind === 'announce' ? '' : 'hidden'}"><label class="field">Texto del aviso<input name="text" type="text" value="${b.text || ''}" placeholder="¡Bajad a cenar!" maxlength="120"></label>
        <label class="field">Emoji<input name="emoji" type="text" value="${b.emoji || '📣'}" maxlength="4"></label></div>
      <button class="btn glass press primary block">${isNew ? 'Añadir' : 'Guardar'}</button>
      ${isNew ? '' : html`<button type="button" class="btn glass press danger block" data-vdel="1">Eliminar orden</button>`}
      <button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    fd => {
      const what = fd.get('what'), item = { id: b.id || Math.random().toString(36).slice(2, 10), name: fd.get('name').trim().slice(0, 32) };
      if (what === 'announce') { item.kind = 'announce'; item.text = (fd.get('text') || '').trim() || item.name; item.emoji = (fd.get('emoji') || '').trim() || '📣'; }
      else { const [k, a] = what.split(':'); item.kind = k; item.arg = a; }
      const list = ((S().settings.voice || {}).buttons || []).slice(), i = list.findIndex(x => x.id === item.id);
      if (i >= 0) list[i] = item; else list.push(item);
      FC.merge('settings', { voice: { buttons: list } }); toast(isNew ? 'Orden añadida ✅' : 'Guardada ✅');
    },
    (host, close) => {
      const sel = $('[name=what]', host); sel.onchange = () => $('.vz-ann', host).classList.toggle('hidden', sel.value !== 'announce');
      const del = $('[data-vdel]', host); if (del) del.onclick = () => { if (!confirm(`¿Eliminar «${b.name}»?`)) return; FC.merge('settings', { voice: { buttons: ((S().settings.voice || {}).buttons || []).filter(x => x.id !== b.id) } }); close(); };
    });
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-vmic],[data-vtry],[data-vrun],[data-vedit],[data-vmatter],[data-vreset],[data-vgo]'); if (!t) return;
    const d = t.dataset;
    if (d.vgo) { tab = 'mas'; sub.mas = 'voz'; $('#page').scrollTop = 0; render(); return; }
    if (d.vmic) voiceListen(t.closest('form'));
    else if (d.vtry) voiceSend(d.vtry);
    else if (d.vrun) FC.act('voiceRun', { id: d.vrun, from: me });
    else if (d.vedit !== undefined) voiceSheet(d.vedit ? ((S().settings.voice || {}).buttons || []).find(x => x.id === d.vedit) : null);
    else if (d.vmatter) { FC.merge('settings', { voice: { matter: true } }); toast('Arrancando Google Home… ⏳'); }
    else if (d.vreset && confirm('Google Home dejará de ver la Raspberry y tendrás que volver a añadirla. ¿Seguro?')) FC.act('voiceReset');
  });
  // Google Home propio (Cloudflare)
  document.addEventListener('submit', e => {
    const f = e.target.closest('[data-vcloudform]'); if (!f) return; e.preventDefault();
    const u = String(new FormData(f).get('url') || '').trim().replace(/\/+$/, '');
    if (u && !/^https:\/\/[\w.-]+$/.test(u)) return toast('Pon solo la dirección, empezando por https://', 'warn');
    FC.merge('settings', { voice: { cloudUrl: u || null } }); toast(u ? 'Guardada. Conectando… ⏳' : 'Quitada');
  });
  document.addEventListener('click', e => { if (e.target.closest('[data-vcloudinfo]')) FC.act('cloudInfo'); });
  FC.on('cloudInfo', i => {
    const base = i.url || 'https://calendario-voz.TU-NOMBRE.workers.dev';
    const row = (k, v, note) => html`<div class="vz-kv"><span>${k}${note ? html`<small>${note}</small>` : ''}</span><button type="button" class="vz-copy" data-copy="${v}">${v}</button></div>`;
    sheet(html`<h3>🔑 Datos para Cloudflare y Google</h3>
      <p class="muted">Toca un dato para copiarlo. <b>No los compartas</b>: con la clave se puede controlar la pantalla.</p>
      <div class="tag">Cloudflare · npx wrangler secret put FC_SECRET</div>
      ${row('FC_SECRET', i.key)}
      <div class="tag">Google Home Developer Console · cloud-to-cloud</div>
      ${row('Device type', 'Switch')}
      ${row('OAuth Client ID', i.clientId)}
      ${row('Client secret', i.clientSecret)}
      ${row('Authorization URL', base + '/auth')}
      ${row('Token URL', base + '/token')}
      ${row('Cloud fulfillment URL', base + '/fulfillment')}
      ${row('Scopes', 'casa', 'puedes poner cualquier palabra')}
      <button type="button" class="btn glass press block" data-close>Cerrar</button>`, null, host => {
      host.addEventListener('click', ev => { const b = ev.target.closest('[data-copy]'); if (!b) return; const v = b.dataset.copy;
        (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast('Copiado 📋'), () => prompt('Copia:', v)); });
    });
  });
  document.addEventListener('change', e => { if (e.target.matches('[data-vmatteroff]') && !e.target.checked) { if (confirm('¿Desconectar Google Home? Las órdenes de voz dejarán de funcionar.')) FC.merge('settings', { voice: { matter: false } }); else e.target.checked = true; } });
  document.addEventListener('submit', e => { const f = e.target.closest('[data-vform]'); if (!f) return; e.preventDefault(); const i = $('[name=vtext]', f); voiceSend(i.value); i.value = ''; i.blur(); });

  // ↕️ Mover en la pantalla los recuadros que tienen más contenido por debajo
  function scrollBox() {
    const sc = FC.scrollables || {}, list = (sc.list || []).filter(x => x.id !== 'tips');
    if (!list.length) return '';
    const vname = VZ_VIEWS[sc.view] || '';
    return html`<section class="sec glass"><header><h2>↕️ Mover en la pantalla</h2>${vname ? html`<span class="chip">${vname}</span>` : ''}</header>
      ${list.map(x => html`<div class="sc-row"><span class="grow">${x.title}</span>
        <button class="btn glass press sm" data-sscroll="${x.id}" data-dir="-1" aria-label="Subir">▲</button>
        <button class="btn glass press sm" data-sscroll="${x.id}" data-dir="0" aria-label="Arriba del todo">⤒</button>
        <button class="btn glass press sm" data-sscroll="${x.id}" data-dir="1" aria-label="Bajar">▼</button></div>`)}
      <small class="muted">Los recuadros de la pantalla que tienen más cosas por debajo.</small></section>`;
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-sscroll]'); if (!b) return; FC.send({ t: 'scroll', target: b.dataset.sscroll, dir: +b.dataset.dir }); FC.play('pop'); });
  FC.on('scrollables', () => { if (tab === 'mando') schedule(true); });
  FC.on('connected', () => FC.act('scrollables'));
  document.addEventListener('click', e => { const b = e.target.closest('[data-tscroll]'); if (!b) return; FC.send({ t: 'scroll', target: 'tips', dir: +b.dataset.tscroll }); FC.play('pop'); });

  // Estado de la Raspberry (temperatura, memoria, corriente) en Ajustes
  function sysBox(i) {
    if (!i) return html`<div class="muted">⏳ Mirando cómo va la Raspberry…</div>`;
    const warn = [];
    if (i.underVoltNow) warn.push('⚡ <b>Le falta corriente ahora mismo</b>: el cargador o el cable no dan suficiente y la Raspberry se frena. Usa el cargador oficial (5,1 V · 2,5 A) y un cable corto.');
    else if (i.underVoltEver) warn.push('⚡ Desde que se encendió, alguna vez le ha faltado corriente: si va a tirones, prueba otro cargador o cable.');
    if (i.hot || (i.temp && i.temp >= 80)) warn.push('🔥 Está muy caliente y se frena para no quemarse. Ponle un disipador o ventilador, o déjala más ventilada.');
    else if (i.throttledEver && !i.underVoltEver) warn.push('🌡️ Alguna vez se ha frenado por calor.');
    const c = (k, v) => html`<div class="sys-c"><small>${k}</small><b>${v}</b></div>`;
    return html`<div class="sys-grid">
        ${c('🌡️ Temperatura', i.temp != null ? i.temp.toFixed(0) + ' °C' : '—')}
        ${c('⚙️ Procesador', (i.cpu != null ? i.cpu + ' %' : i.load) + (i.mhz ? ` · ${i.mhz} MHz` : ''))}
        ${c('🧠 Memoria libre', i.memFree + ' MB de ' + i.memTotal)}
        ${c('🚀 Modo del procesador', i.governor === 'performance' ? 'A tope' : i.governor ? 'Ahorro (' + i.governor + ')' : '—')}
      </div>${warn.map(w => html`<div class="pwarn">${raw(w)}</div>`)}`;
  }
  let sysT = 0;
  FC.on('sysInfo', i => { const b = $('[data-sysbox]'); if (b) b.innerHTML = sysBox(i).s; });
  setInterval(() => { if (tab === 'mas' && sub.mas === 'ajustes' && FC.connected && !document.hidden) FC.act('sysInfo'); }, 8000);
  const MAS = [
    { id: 'fotos', icon: '🖼️', label: 'Fotos' }, { id: 'votos', icon: '🗳️', label: 'Votaciones' },
    { id: 'cuentas', icon: '⏳', label: 'Cuentas atrás' }, { id: 'capsula', icon: '💌', label: 'Cápsula del tiempo' },
    { id: 'pizarras', icon: '🖼️', label: 'Pizarras guardadas' }, { id: 'seguridad', icon: '🔐', label: 'Móviles y accesos' },
    { id: 'avisos', icon: '🔔', label: 'Avisos al móvil' }, { id: 'presencia', icon: '📡', label: '¿Quién está en casa?' },
    { id: 'sonidos', icon: '🔊', label: 'Sonidos y altavoz' }, { id: 'tele', icon: '📺', label: 'Tele' },
    { id: 'voz', icon: '🎙️', label: 'Control por voz' },
    { id: 'buscar', icon: '🔍', label: 'Buscar en todo' }, { id: 'copia', icon: '💾', label: 'Copia de seguridad' },
    { id: 'ajustes', icon: '⚙️', label: 'Ajustes' }
  ];
  const MASP = {
    voz() {
      const st = S(), vc = Object.assign({ matter: false, buttons: [] }, st.settings.voice || {}), v = FC.voice || {};
      const btns = vc.buttons || [];
      let gh;
      if (!vc.matter) gh = html`<p class="muted" style="margin:0">La Raspberry aparece en la app <b>Google Home</b> como un grupo de «enchufes», uno por cada orden de abajo.
          Luego dices <b>«Ok Google, enciende Calendario»</b> o creas una rutina con la frase que quieras («Ok Google, enséñame el calendario»).</p>
        <button class="btn glass press primary block" data-vmatter="1">🏠 Conectar con Google Home</button>`;
      else if (v.missing) gh = html`<div class="pwarn">⚠️ Falta instalar la parte de Google Home en la Raspberry. Ejecuta allí:<br><code>bash scripts/calendario.sh actualizar</code></div>`;
      else if (!v.running) gh = html`<div class="${v.error ? 'pwarn' : 'muted'}">${v.error ? '⚠️ ' + v.error : '⏳ Arrancando… (tarda unos segundos)'}</div>`;
      else if (!v.commissioned) gh = html`<div class="vz-pair"><div class="vz-qr" data-vqr="${v.qr}"></div>
          <div><div class="tag">Código para emparejar</div><div class="vz-code">${String(v.manual || '').replace(/(\d{4})(\d{3})(\d{4})/, '$1-$2-$3')}</div></div></div>
        <ol class="vz-steps">
          <li><b>Solo la primera vez:</b> en el ordenador, entra en <b>console.home.google.com</b> con la cuenta de Google de tu Google Home → <i>Crear proyecto</i> → <i>Añadir integración de Matter</i>. Es gratis y no pide tarjeta. Rellena:
            <div class="vz-form"><span>Device type</span><b>Outlet (enchufe)</b><span>Test VID</span><b>Sí → 0xFFF1</b><span>Vendor ID (VID)</span><b>0xFFF1</b><span>Product ID (PID)</span><b>0x8000</b></div>
            El nombre, el logo y lo demás da igual. Guarda.</li>
          <li>En el móvil, abre <b>Google Home</b> → <b>＋</b> → <i>Dispositivo</i> → <i>Dispositivo Matter</i> (o «Nuevo dispositivo» → «Matter») y escanea este QR, o escribe el código.</li>
          <li>Te avisará de que es un dispositivo «no certificado»: es normal, pulsa <i>Continuar</i>. Ponlo en la habitación donde está la pantalla.</li>
        </ol><small class="muted">El móvil tiene que estar en la misma WiFi que la Raspberry.</small>${voiceDiag(v)}`;
      else gh = html`<div class="vz-ok">✅ Conectado a Google Home${(v.fabrics || []).length > 1 ? ` (${v.fabrics.length} cuentas)` : ''}</div>
        <p class="muted" style="margin:0">Ya puedes decir <b>«Ok Google, enciende ${(btns[0] || { name: 'Calendario' }).name}»</b>.</p>
        <div class="tag">Para decirlo con tus palabras: una rutina</div>
        <ol class="vz-steps"><li>Google Home → <b>Automatizaciones</b> → <b>＋</b> → <i>Familia</i> (o <i>Personal</i>).</li>
          <li><b>Activador:</b> «Cuando le digo algo al Asistente de Google» → escribe la frase, por ejemplo <i>«enséñame el calendario»</i>.</li>
          <li><b>Acción:</b> «Controlar dispositivos domésticos» → elige el enchufe <i>Calendario</i> → <i>Encender</i>. Guarda.</li></ol>
        <small class="muted">Para un aviso con tus palabras, crea abajo una orden de tipo «Aviso» con ese texto y haz una rutina para ella.</small>`;
      const tc = v.tc || {}, first = (btns[0] || { name: 'Calendario' }).name;
      const tcState = tc.n ? html`<div class="vz-ok">✅ ${tc.n} interruptores listos en TRIGGERcmd</div>`
        : tc.error ? html`<div class="pwarn">⚠️ ${tc.error}</div>`
        : html`<div class="muted">⏳ Todavía no veo el agente de TRIGGERcmd en la Raspberry.</div>`;
      const tch = html`<p class="muted" style="margin:0">Cada orden de abajo sale en Google Home como un <b>interruptor</b>. Dices <b>«Ok Google, enciende ${first}»</b> y la pantalla obedece. Va por Internet, así que no depende del router.</p>
        ${tcState}
        <ol class="vz-steps">
          <li>Crea una cuenta gratis en <b>triggercmd.com</b> (no pide tarjeta).</li>
          <li>En la Raspberry, instala el agente siguiendo <i>Instructions → Raspberry Pi</i> de su web, y pega allí el código que te dan para conectarlo con tu cuenta.</li>
          <li>Después, en la Raspberry: <code>bash scripts/calendario.sh triggercmd</code> (crea los interruptores; luego se actualizan solos cuando cambias las órdenes).</li>
          <li>En la app <b>Google Home</b> → <b>＋</b> → <i>Dispositivo</i> → <i>Funciona con Google</i> → busca <b>TRIGGERcmd</b> e inicia sesión con esa cuenta.</li>
          <li>Prueba: <b>«Ok Google, enciende ${first}»</b>. Si no sale, di «Ok Google, sincroniza mis dispositivos».</li>
        </ol>
        <small class="muted">Plan gratis: una orden por minuto. Para decirlo con tus palabras, crea una rutina en Google Home (Automatizaciones → «Cuando le digo algo al Asistente» → encender el interruptor).</small>`;
      const cl = v.cloud || {}, curl = vc.cloudUrl || '';
      const clState = !curl ? '' : cl.connected ? html`<div class="vz-ok">✅ La Raspberry está conectada a tu nube</div>`
        : html`<div class="${cl.error ? 'pwarn' : 'muted'}">${cl.error ? '⚠️ ' + cl.error : '⏳ Conectando con la nube…'}</div>`;
      const clh = html`<p class="muted" style="margin:0">Tu propio enlace con Google Home, en tu cuenta gratis de <b>Cloudflare</b>: sin límite de órdenes por minuto. La Raspberry se conecta hacia fuera; en casa no se abre nada.</p>
        ${clState}
        <form class="vz-cloud" data-vcloudform="1"><input name="url" type="url" inputmode="url" placeholder="https://calendario-voz.TU-NOMBRE.workers.dev" value="${curl}" autocomplete="off" spellcheck="false"><button class="btn glass press sm">Guardar</button></form>
        <button class="btn glass press block" data-vcloudinfo="1">🔑 Ver los datos para Cloudflare y Google</button>
        <ol class="vz-steps">
          <li><b>Cloudflare</b> (desde el ordenador): sube el programa de <code>cloud/google-home</code> con <code>npx wrangler deploy</code> y guarda la clave con <code>npx wrangler secret put FC_SECRET</code> (la clave está en «Ver los datos»).</li>
          <li>Copia aquí arriba la dirección <code>https://calendario-voz….workers.dev</code> que te da y pulsa <b>Guardar</b>. Debe salir ✅.</li>
          <li><b>Google</b>: en <b>console.home.google.com</b> → tu proyecto → <i>Añadir integración cloud-to-cloud</i>, y rellena con los datos de «Ver los datos».</li>
          <li>En la app <b>Google Home</b> → <b>＋</b> → <i>Dispositivo</i> → <i>Funciona con Google</i> → busca <b>[test] Calendario familiar</b> y escribe el PIN de la familia.</li>
        </ol>`;
      const vtips = ['enséñame el calendario', 'pon las fotos', 'manda un aviso: bajad a cenar', 'a dormir', 'enciende la tele'];
      return html`<section class="sec glass"><header><h2>🎤 Desde el móvil</h2></header>
          ${voiceBox()}
          <div class="mchips">${vtips.map(t => html`<button class="mchip" data-vtry="${t}"><span>«${t}»</span></button>`)}</div>
          <small class="muted">Aquí sí puedes mandar avisos con cualquier texto: «manda un aviso: …», «avisa de que …», «di que …».</small></section>
        <section class="sec glass"><header><h2>☁️ Google Home sin límites</h2><span class="chip">Cloudflare</span></header>${clh}</section>
        <section class="sec glass"><header><h2>🏠 Google Home</h2><span class="chip">TRIGGERcmd</span></header>${tch}</section>
        <details class="sec glass vz-alt"${vc.matter ? ' open' : ''}><summary>🧪 Otra forma: Matter (directo por la WiFi)</summary>
          <header><h2>Matter</h2>${vc.matter ? html`<label class="switch"><input type="checkbox" checked data-vmatteroff="1"><span></span></label>` : ''}</header>
          <small class="muted">Gasta unos 90 MB de memoria y depende del router. En una Pi 3 puede dejar la pantalla en blanco.</small>${gh}</details>
        <section class="sec glass"><header><h2>📋 Órdenes</h2><span class="chip">${btns.length}</span></header>
          <p class="muted" style="margin:0">Cada una sale en Google Home como un interruptor con ese nombre. También las entiende el micro del móvil.</p>
          ${btns.map(b => html`<div class="item"><span class="grow"><span class="t">${b.name}</span><br><small>${voiceDesc(b)}</small></span>
            <div class="acts"><button data-vrun="${b.id}" title="Probar">▶︎</button><button data-vedit="${b.id}" title="Editar">✎</button></div></div>`)}
          <button class="btn glass press" data-vedit="">＋ Nueva orden</button>
          ${vc.matter && v.commissioned ? html`<small class="muted">Si cambias los nombres, Google Home los actualiza en un minuto (a veces hay que decir «Ok Google, sincroniza mis dispositivos»).</small>` : ''}</section>
        ${vc.matter ? html`<section class="sec glass"><button class="btn glass press danger block" data-vreset="1">🔌 Olvidar Google Home y emparejar de nuevo</button></section>` : ''}`;
    },
    tele() {
      const tv = FC.tv || {}, busy = tv.busy === 'pairing' ? 'Mira la tele y pulsa «Permitir» con el mando 📺' : tv.busy === 'on' ? 'Encendiendo la tele…' : tv.busy === 'showing' ? 'Enseñando un aviso en la tele…' : '';
      if (!tv.configured) return html`<section class="sec glass"><header><h2>📺 Avisos en la tele</h2></header>
        <p class="muted" style="margin:0">Con una tele <b>Samsung</b> (de 2016 o más nueva), cuando mandes un aviso la Raspberry <b>enciende la tele</b>, lo pone en grande y, al terminar, la deja como estaba.</p>
        <ol class="gsteps">
          <li>En la tele: <b>Ajustes → General → Red → Ajustes de red experto</b> → activa <b>«Encender con el móvil»</b> (en algunas: <i>Encendido con dispositivo móvil</i> o <i>IP remota</i>).</li>
          <li>En la tele: <b>Ajustes → General → Administrador de dispositivos externos → Administrador de conexión de dispositivos</b> → Acceso: <b>«Primero preguntar»</b>.</li>
          <li>Con la tele <b>encendida</b> y en la misma WiFi, pulsa Buscar y luego <b>«Permitir»</b> en la tele.</li>
        </ol>
        <button class="btn glass press primary block" data-act="tv-scan" ${tv.scanning || tv.busy ? 'disabled' : ''}>${tv.scanning ? html`<span class="spin"></span> Buscando teles…` : '🔍 Buscar la tele'}</button>
        ${busy ? html`<div class="spk-busy"><span class="spin"></span> ${busy}</div>` : ''}
        ${(tv.found || []).length ? html`<div class="list">${tv.found.map(d => html`<button class="item press spk-dev" data-tvpair="${d.ip}|${d.name}" ${tv.busy ? 'disabled' : ''}><span class="dev-ic">📺</span><span class="grow"><span class="t">${d.name}</span><br><small class="muted">${d.model ? d.model + ' · ' : ''}${d.ip}</small></span><b>Conectar ›</b></button>`)}</div>` : ''}
        ${tv.error ? html`<div class="pwarn">⚠️ ${tv.error}</div>` : ''}
        <form class="row st-form" data-form="tvip"><input name="ip" type="text" inputmode="decimal" placeholder="¿No sale? Escribe su IP (ej: 192.168.1.40)" pattern="\d+\.\d+\.\d+\.\d+"><button class="btn glass press">Conectar</button></form>
        <small class="muted">La IP está en la tele: Ajustes → General → Red → Estado de red → Ajustes de IP.</small></section>`;
      const pw = tv.power === 'on' ? ['🟢', 'Encendida'] : tv.power === 'standby' ? ['🟡', 'En espera'] : ['⚪', 'Apagada'];
      return html`<section class="sec glass"><header><h2>📺 ${tv.name}</h2></header>
          <div class="spk-card ${tv.power === 'on' ? 'on' : ''}"><div class="spk-ic">📺</div><div class="grow"><b>${pw[0]} ${pw[1]}</b><br><small class="muted">${busy || (tv.model ? tv.model + ' · ' : '') + tv.ip}</small></div></div>
          ${tv.error ? html`<div class="pwarn">⚠️ ${tv.error}</div>` : ''}
          <button class="btn glass press primary block" data-act="tv-test" ${tv.busy ? 'disabled' : ''}>📣 Probar un aviso en la tele</button>
          <div class="grid2"><button class="btn glass press" data-act="tv-on">🔌 Encender</button><button class="btn glass press" data-act="tv-off">💤 Apagar</button></div>
        </section>
        ${(tv.diag || []).length ? html`<section class="sec glass"><header><h2>🔎 Qué ha pasado</h2></header>
          <div class="tv-diag">${tv.diag.map(d => html`<div class="${d.ok === true ? 'ok' : d.ok === false ? 'bad' : ''}"><b>${d.ok === true ? '✅' : d.ok === false ? '❌' : '•'}</b> ${d.txt}</div>`)}</div></section>` : ''}
        <section class="sec glass"><header><h2>🖐️ Abrir la página a mano</h2></header>
          <p class="muted" style="margin:0">Algunas teles (como las de 2021) abren el navegador pero no la dirección. Entonces, una sola vez, en la tele:</p>
          <ol class="gsteps"><li>Abre la app <b>Internet</b> y escribe esta dirección.</li>
          <li>Ponla como página de inicio: <b>menú ⋮ → Ajustes → Página de inicio → Página actual</b> (o guárdala en favoritos y déjala abierta).</li>
          <li>Sal con el botón de casa sin cerrar la pestaña.</li></ol>
          <p class="muted" style="margin:0">A partir de ahí, cuando llegue un aviso la Raspberry abre Internet, se carga esta página y sale el aviso.</p>
          <div class="tv-url">${tv.shortUrl}</div>
          <form class="row st-form" data-form="tvhost"><input name="host" type="text" inputmode="decimal" placeholder="IP de la Raspberry (si la de arriba no es la buena)" pattern="\d+\.\d+\.\d+\.\d+"><button class="btn glass press">Guardar</button></form>
        </section>
        <section class="sec glass"><header><h2>⚙️ Cómo funciona</h2></header>
          <div class="tag">¿Qué avisos salen en la tele?</div>
          <div class="mchips">${[['all', '📣 Todos'], ['ask', '☑️ Solo si marco «En la tele»'], ['off', '🚫 Ninguno']].map(([k, l]) => html`<label class="mchip"><input type="radio" name="tvmode" value="${k}" ${tv.mode === k ? 'checked' : ''} data-tvset="mode"><span>${l}</span></label>`)}</div>
          <div class="tag">¿Cómo saca el aviso?</div>
          <div class="mchips">${[['auto', '🤖 Abrir la página (lo que funcionó)'], ['open', '📌 Solo si la página ya está abierta']].map(([k, l]) => html`<label class="mchip"><input type="radio" name="tvopen" value="${k}" ${tv.openMode === k ? 'checked' : ''} data-tvset="openMode"><span>${l}</span></label>`)}</div>
          ${tv.openMode === 'auto' ? html`<small class="muted">${tv.launcher ? html`Usa directamente la forma que funcionó (${tv.launcher.startsWith('rest:') ? 'abrir Internet tal cual' : 'abrir Internet con la dirección'}). Si un día falla, vuelve a probar las demás. <button type="button" class="btn sm glass press" data-act="tv-relearn">Volver a buscar</button>` : 'Todavía no sabe qué funciona en tu tele: la primera vez prueba varias formas y recuerda la buena.'}</small>` : html`<small class="muted">No intenta abrir nada: el aviso sale al momento en la página abierta en la tele. Si la tele está apagada, la enciende y espera por si vuelve sola al navegador.</small>`}
          <label class="field">El aviso se queda en la tele<select data-tvset="showSec">${[[20, '20 segundos'], [30, '30 segundos'], [60, '1 minuto'], [120, '2 minutos'], [300, '5 minutos']].map(([n, l]) => html`<option value="${n}" ${+tv.showSec === n ? 'selected' : ''}>${l}</option>`)}</select></label>
          <div class="row"><span class="grow">Si estaba apagada, apagarla al terminar<br><small class="muted">Si estabais viendo algo, vuelve a lo que estabais viendo</small></span><label class="switch"><input type="checkbox" ${tv.autoOff ? 'checked' : ''} data-tvset="autoOff"><span></span></label></div>
          <small class="muted">Si cierras el aviso desde el móvil o la pantalla, también se quita de la tele.</small>
          <button class="btn sm glass press danger" data-act="tv-forget">Olvidar esta tele</button>
        </section>`;
    },
    sonidos() {
      const st = S(), c = FC.soundCfg(st), sp = FC.speaker || {}, on = st.settings.sound !== false;
      const busy = sp.busy === 'pairing' ? 'Emparejando… (hasta 1 minuto)' : sp.busy === 'connecting' ? 'Conectando…' : '';
      const spk = !sp.configured || spw.open ? html`
        <section class="sec glass spk-wiz"><header><h2>🔈 Conectar un altavoz</h2>${sp.configured ? html`<button class="btn sm glass press" data-act="spw-close">Cerrar</button>` : ''}</header>
          <p class="muted" style="margin:0">La Raspberry no tiene altavoz: usa uno Bluetooth, como tu <b>Google Home</b>. Los sonidos salen por él.</p>
          <ol class="gsteps">
            <li><b>Pon el Google Home en modo de vinculación:</b> dile <i>«Ok Google, activa el Bluetooth»</i> (o <i>«empareja el Bluetooth»</i>).
              También en la app Google Home → tu altavoz → ⚙️ → <i>Audio</i> → <i>Dispositivos Bluetooth vinculados</i> → <i>Activar el modo de vinculación</i>.</li>
            <li><b>Busca</b> y toca tu altavoz en la lista.</li>
          </ol>
          <button class="btn glass press primary block" data-act="spk-scan" ${sp.scanning || sp.busy ? 'disabled' : ''}>${sp.scanning ? html`<span class="spin"></span> Buscando altavoces (15 s)…` : '🔍 Buscar altavoces'}</button>
          ${busy ? html`<div class="spk-busy"><span class="spin"></span> ${busy}</div>` : ''}
          ${(sp.devices || []).length ? html`<div class="list">${sp.devices.map(d => html`<button class="item press spk-dev" data-spkpair="${d.mac}|${d.name}" ${sp.busy ? 'disabled' : ''}><span class="dev-ic">${d.google ? '🟢' : '🔈'}</span><span class="grow"><span class="t">${d.name}</span><br><small class="muted">${d.google ? 'Parece un altavoz de Google' : 'Altavoz Bluetooth'}</small></span><b>Conectar ›</b></button>`)}</div>` : ''}
          ${sp.error ? html`<div class="pwarn">⚠️ ${sp.error}</div>` : ''}
          ${sp.mock ? html`<small class="muted">(modo de prueba: altavoces simulados)</small>` : ''}
        </section>` : html`
        <section class="sec glass"><header><h2>🔈 Altavoz</h2></header>
          <div class="spk-card ${sp.connected ? 'on' : ''}"><div class="spk-ic">${sp.connected ? '🔊' : '🔇'}</div>
            <div class="grow"><b>${sp.name}</b><br><small class="muted">${busy || (sp.connected ? 'Conectado · los sonidos salen por aquí' : 'Desconectado' + (sp.auto ? ' · lo intento cada poco' : ''))}</small></div>
            <span class="dot" style="color:${sp.connected ? '#34c759' : '#ff9f0a'};background:currentColor"></span></div>
          ${sp.error ? html`<div class="pwarn">⚠️ ${sp.error}</div>` : ''}
          <div class="grid2">${sp.connected ? html`<button class="btn glass press" data-act="spk-off">Desconectar</button>` : html`<button class="btn glass press primary" data-act="spk-on" ${sp.busy ? 'disabled' : ''}>🔗 Conectar</button>`}
            <button class="btn glass press" data-snd="arrive">▶️ Probar</button></div>
          <div class="row"><span class="grow">Reconectar solo si se desconecta</span><label class="switch"><input type="checkbox" ${sp.auto ? 'checked' : ''} data-spkauto="1"><span></span></label></div>
          <div class="grid2"><button class="btn sm glass press" data-act="spw-open">Cambiar de altavoz</button><button class="btn sm glass press danger" data-act="spk-forget">Olvidar</button></div>
        </section>`;
      return html`${spk}
        <section class="sec glass"><header><h2>🎚️ Sonidos de la pantalla</h2><label class="switch"><input type="checkbox" ${on ? 'checked' : ''} data-setbool="sound"><span></span></label></header>
          ${on ? html`
          <label class="field">🔉 Volumen <b>${Math.round(c.volume * 100)} %</b><input type="range" min="0.05" max="1" step="0.05" value="${c.volume}" data-sndcfg="volume" data-num="1"></label>
          <div class="list">${FC.SOUND_EVENTS.map(e => html`<div class="item snd-row"><span class="dev-ic">${e.emoji}</span><span class="grow"><span class="t">${e.label}</span><br><small class="muted">${e.desc}${e.quiet ? '' : ' · suena también en horas de silencio'}</small></span>
            <button class="snd-play press" data-snd="${e.id === 'announce' ? 'chime' : e.id === 'timer' ? 'alarm' : e.id === 'points' ? 'tada' : e.id}" title="Probar en la pantalla">▶️</button>
            <label class="switch"><input type="checkbox" ${FC.soundOn(st, e.id) ? 'checked' : ''} data-sndev="${e.id}"><span></span></label></div>`)}</div>
          <div class="tag">📣 Avisos desde el móvil</div>
          <div class="grid2"><label class="field">Suena<select data-sndcfg="annSoundSec" data-num="1">${ANN_SND.map(([n, l]) => html`<option value="${n}" ${+c.annSoundSec === n ? 'selected' : ''}>${l}</option>`)}</select></label>
            <label class="field">Se queda en pantalla<select data-sndcfg="annShowSec" data-num="1">${ANN_SHOW.map(([n, l]) => html`<option value="${n}" ${+c.annShowSec === n ? 'selected' : ''}>${l}</option>`)}</select></label></div>
          <button class="btn sm glass press" data-act="ann-test">📣 Probar un aviso</button>
          <div class="tag">🏡 Cuando llega alguien</div>
          <div class="row"><span class="grow">Sonar hasta que se quite el saludo</span><label class="switch"><input type="checkbox" ${c.arriveLoop !== false ? 'checked' : ''} data-sndcfg="arriveLoop" data-bool="1"><span></span></label></div>
          <label class="field">El saludo se queda en pantalla<select data-pres="greetSec" data-num="1">${[[8, '8 segundos'], [15, '15 segundos'], [30, '30 segundos'], [60, '1 minuto'], [120, '2 minutos'], [300, '5 minutos']].map(([n, l]) => html`<option value="${n}" ${(+(st.settings.presence || {}).greetSec || 15) === n ? 'selected' : ''}>${l}</option>`)}</select></label>
          <button class="btn sm glass press" data-act="greet-test">👋 Probar la llegada</button>
          <div class="row"><span class="grow">🌙 Horas de silencio</span><label class="switch"><input type="checkbox" ${c.quiet ? 'checked' : ''} data-sndcfg="quiet" data-bool="1"><span></span></label></div>
          ${c.quiet ? html`<div class="grid2"><label class="field">Desde<input type="time" value="${c.quietFrom}" data-sndcfg="quietFrom"></label><label class="field">Hasta<input type="time" value="${c.quietTo}" data-sndcfg="quietTo"></label></div>
            <small class="muted">En esas horas solo suenan los avisos del móvil y los temporizadores.</small>` : ''}
          <div class="row"><span class="grow">Mantener el altavoz despierto<br><small class="muted">Un sonido inaudible para que el Bluetooth no se coma el principio de cada aviso</small></span><label class="switch"><input type="checkbox" ${c.keepAwake !== false ? 'checked' : ''} data-sndcfg="keepAwake" data-bool="1"><span></span></label></div>` : html`<p class="muted" style="margin:0">La pantalla no hará ningún sonido.</p>`}
          <small class="muted">Suenan en la pantalla del calendario (si está abierta en la Raspberry). El ▶️ los prueba allí.</small>
        </section>`;
    },
    presencia() {
      const st = S(), c = Object.assign({ enabled: false, devices: [], awayMode: 'saver', awayAfterMin: 10, greet: true }, st.settings.presence || {});
      const p = FC.presence || { members: {}, devices: [], lastScan: [] };
      const ms = st.members || [];
      const since = t => { const d = new Date(t), today = FC.ymd(d) === FC.ymd(new Date()); return (today ? '' : fmt(d, { weekday: 'short' }) + ' ') + hm(d); };
      const devOf = id => (c.devices || []).some(d => d.member === id);
      const bubbles = ms.concat((st.guests || []).filter(g => devOf(g.id))).map(m => {
        const x = (p.members || {})[m.id];
        const cls = !c.enabled || !x || !x.tracked ? 'none' : x.home ? 'home' : 'away';
        const txt = cls === 'none' ? 'Sin móvil vinculado' : cls === 'home' ? `En casa desde las ${since(x.since)}` : `Fuera desde las ${since(x.since)}`;
        const isG = !FC.member(m.id);
        return html`<div class="pbub ${cls}" style="--c:${safeColor(m.color)}">${avatar(m)}<b>${m.name}${isG ? ' 👋' : ''}</b><small>${isG ? 'Invitado · ' : ''}${cls === 'home' ? (x.via === 'wifi' ? '📶 ' : '🔵 ') : ''}${txt}</small></div>`;
      });
      const anyone = p.trackedAny ? (p.anyone ? '🏡 Hay alguien en casa' : '🌙 No hay nadie en casa') : '';
      let warn = '';
      if (c.enabled && p.available === false) warn = html`<div class="pwarn">⚠️ <b>La Raspberry no puede usar el Bluetooth.</b> ${p.error || ''}<br>En la Raspberry ejecuta una vez: <code>bash scripts/bluetooth.sh</code></div>`;
      const wiz = pw.step ? wizard(st, p) : '';
      const devs = c.devices.map(d => {
        const m = FC.person(d.member), l = (p.devices || []).find(x => x.id === d.id) || {};
        const state = l.seen ? (l.ok ? '🟢 Responde · visto ' + FC.ago(l.seen) : '⚪ No responde ahora · visto ' + FC.ago(l.seen)) : '⏳ Esperando la primera respuesta…';
        return html`<div class="item"><span class="dev-ic">📱</span><span class="grow"><span class="t">${m ? m.emoji + ' ' + m.name : 'Sin persona'} · ${d.label}</span><br><small>${state}</small><br><small class="muted">${d.mac}</small></span>
          <div class="acts"><button data-ptest="${d.mac}" title="Probar">📡</button><button data-pdel="${d.id}" title="Quitar">✕</button></div></div>`;
      });
      return html`<section class="sec glass presence-hero"><header><h2>📡 ¿Quién está en casa?</h2><span class="chip">${anyone}</span></header>
          <div class="pbubs">${bubbles}</div>
          ${c.enabled ? '' : html`<p class="muted" style="margin:0">La Raspberry busca por Bluetooth los móviles de la familia. Cuando no hay nadie, la pantalla pone las fotos de fondo y al volver os saluda. 👋</p>`}
          ${warn}
          ${pw.step ? '' : html`<button class="btn glass press primary block" data-act="pw-start">＋ Vincular un móvil</button>`}</section>
        ${wiz}
        ${c.devices.length ? html`<section class="sec glass"><header><h2>📱 Móviles vinculados</h2><span class="chip">${c.devices.length}</span></header>${devs}
          <small class="muted">También cuenta como «en casa» usar el mando conectado a la WiFi de casa.</small></section>` : ''}
        <section class="sec glass"><header><h2>⚙️ Cómo funciona</h2></header>
          <div class="row"><span class="grow">Detectar quién está en casa</span><label class="switch"><input type="checkbox" ${c.enabled ? 'checked' : ''} data-pres="enabled" data-bool="1"><span></span></label></div>
          <div class="tag">Cuando no haya nadie en casa</div>
          <div class="seg seg3">${[['saver', '🖼️ Fotos de fondo'], ['night', '🌙 Apagar'], ['none', '😐 Nada']].map(([k, l]) => html`<button class="${c.awayMode === k ? 'on' : ''}" data-presmode="${k}">${l}</button>`)}</div>
          <label class="field">Dar por ido a alguien tras<select data-pres="awayAfterMin" data-num="1">${[5, 10, 15, 30].map(n => html`<option value="${n}" ${+c.awayAfterMin === n ? 'selected' : ''}>${n} minutos sin verle</option>`)}</select></label>
          <div class="row"><span class="grow">Saludar en la pantalla al llegar 👋</span><label class="switch"><input type="checkbox" ${c.greet !== false ? 'checked' : ''} data-pres="greet" data-bool="1"><span></span></label></div>
          ${c.greet !== false ? html`<label class="field">El saludo se queda en pantalla<select data-pres="greetSec" data-num="1">${[[8, '8 segundos'], [15, '15 segundos'], [30, '30 segundos'], [60, '1 minuto'], [120, '2 minutos'], [300, '5 minutos']].map(([n, l]) => html`<option value="${n}" ${(+c.greetSec || 15) === n ? 'selected' : ''}>${l}</option>`)}</select></label>
          <button class="btn glass press" data-act="greet-test">👋 Probar el saludo en la pantalla</button>` : ''}
        </section>`;
    },
    avisos() {
      if (!pushSt.checked) checkPush();
      const st = S(), s = st.settings, p = pushSt.prefs || {}, types = FC.eventTypes(st);
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
      let hero;
      if (!isSecureContext) hero = html`<div class="bell-hero off"><div class="bell">🔕</div><h3>Ábrelo desde Internet</h3>
          <p>Los avisos solo funcionan con la dirección segura (https). ${onLan ? html`Pulsa <b>Ajustes → Usar fuera de casa → Activar en este móvil</b>, añade esa página a la pantalla de inicio y vuelve aquí desde la app.` : ''}</p></div>`;
      else if (ios && !standalone) hero = html`<div class="bell-hero off"><div class="bell">📲</div><h3>Primero, instálalo en el iPhone</h3>
          <ol class="steps"><li>En Safari pulsa <b>Compartir</b> <span class="ios-share">⬆︎</span></li><li><b>Añadir a pantalla de inicio</b></li><li>Abre el mando <b>desde el icono</b> y vuelve a esta página</li></ol></div>`;
      else if (!('serviceWorker' in navigator) || !('PushManager' in window)) hero = html`<div class="bell-hero off"><div class="bell">🔕</div><h3>Este navegador no admite avisos</h3><p>Prueba con Chrome en Android o con la app de la pantalla de inicio en iPhone (iOS 16.4 o más).</p></div>`;
      else if (pushSt.perm === 'denied') hero = html`<div class="bell-hero off"><div class="bell">🚫</div><h3>Avisos bloqueados</h3><p>Has dicho que no a las notificaciones. Actívalas en los <b>Ajustes del móvil → Notificaciones → ${ios ? 'Familia' : 'Chrome / Familia'}</b> y vuelve aquí.</p></div>`;
      else if (pushSt.on) hero = html`<div class="bell-hero on"><div class="bell ring">🔔</div><h3>Avisos activados</h3><p>Este móvil recibirá los avisos aunque la app esté cerrada.</p>
          <div class="row"><button class="btn glass press grow" data-act="push-test">📨 Enviar prueba</button><button class="btn glass press" data-act="push-off">Desactivar</button></div></div>`;
      else hero = html`<div class="bell-hero"><div class="bell wiggle">🔔</div><h3>Recibe los avisos de casa</h3><p>Lluvia, exámenes, tareas, cumpleaños… directamente en este móvil.</p>
          <button class="btn glass press primary block" data-act="push-on" ${pushSt.busy ? 'disabled' : ''}>${pushSt.busy ? 'Activando…' : '🔔 Activar avisos en este móvil'}</button></div>`;
      const tgl = (key, on, label, sub = '') => html`<div class="row"><span class="grow">${label}${sub ? html`<br><small class="muted">${sub}</small>` : ''}</span><label class="switch"><input type="checkbox" ${on ? 'checked' : ''} data-pushpref="${key}" ${pushSt.on ? '' : 'disabled'}><span></span></label></div>`;
      const DAYS_OPT = [[0, 'Ese día'], [1, '1 día antes'], [2, '2 días'], [3, '3 días'], [7, '1 semana']];
      const rules = types.map(t => {
        const r = FC.notifyRule(st, t.id);
        return html`<div class="rule ${r.on ? '' : 'muted-rule'}"><div class="rule-h"><b>${t.emoji} ${t.name}</b>${t.custom ? html`<button class="mini-x" data-deltype="${t.id}" title="Borrar tipo">✕</button>` : ''}<span class="grow"></span>
            <label class="switch"><input type="checkbox" ${r.on ? 'checked' : ''} data-rule="${t.id}|on"><span></span></label></div>
          ${r.on ? html`<div class="mchips">${DAYS_OPT.map(([d, l]) => html`<label class="mchip"><input type="checkbox" ${(r.days || []).includes(d) ? 'checked' : ''} data-rule="${t.id}|day|${d}"><span>${l}</span></label>`)}
            <label class="mchip"><input type="checkbox" ${r.hourBefore ? 'checked' : ''} data-rule="${t.id}|hourBefore"><span>⏰ 1 hora antes</span></label></div>
            ${(r.days || []).length ? html`<label class="field inline">Hora del aviso<input type="time" value="${r.time}" data-rule="${t.id}|time"></label>` : ''}` : ''}</div>`;
      });
      return html`<section class="sec glass">${hero}</section>
        <section class="sec glass"><header><h2>📱 Qué quiero recibir en este móvil</h2></header>
          ${pushSt.on ? '' : html`<small class="muted">Activa los avisos para elegir.</small>`}
          ${tgl('rain', p.rain !== false, '☔ Si va a llover o nevar', `Cada mañana a las ${s.rainTime || '07:30'}, solo si hace falta paraguas`)}
          ${tgl('announce', p.announce !== false, '📣 Avisos de casa', '«¡A cenar!», «Salimos en 5 min»…')}
          ${tgl('guests', p.guests !== false, '👋 Llegan invitados', '«Ha llegado la abuela Carmen»')}
          ${tgl('house', p.house !== false, '🧰 Cosas de casa', 'Lo que caduca o vence, medicinas, recordatorios, basura')}
          ${tgl('summary', p.summary !== false, '☀️ Resumen del día', 'Si está activado en Herramientas de casa')}
          ${tgl('arrive', p.arrive !== false, '🏡 Al llegar a casa', '«¡Bienvenida, Ana!» con un botón para parar el aviso de la pantalla')}
          ${types.map(t => tgl('type:' + t.id, !(p.types && p.types[t.id] === false), `${t.emoji} ${t.name}`))}
          ${tgl('others', !!p.others, '👀 También los eventos de los demás', meM() ? `Si está apagado, solo los de ${meM().name} y los de toda la familia` : 'Elige quién eres en el Mando para filtrar')}
        </section>
        <section class="sec glass"><header><h2>⏱️ Cuándo avisar <small class="muted">(para toda la familia)</small></h2></header>
          ${rules}
          <button class="btn glass press" data-newtype="rule">＋ Nuevo tipo personalizado</button>
          <div class="rule"><div class="rule-h"><b>☔ Aviso de lluvia</b><span class="grow"></span><label class="switch"><input type="checkbox" ${s.notifyRain !== false ? 'checked' : ''} data-setbool="notifyRain"><span></span></label></div>
            <label class="field inline">Hora del aviso<input type="time" value="${s.rainTime || '07:30'}" data-set="rainTime"></label></div>
        </section>`;
    },
    seguridad() {
      if (!secu.loading && Date.now() - secu.at > 10000) loadSecurity();
      if (!secu.data) return html`<section class="sec glass"><p class="muted" style="margin:0">Cargando…</p></section>`;
      const { devices, log } = secu.data;
      const out = log.filter(e => e.outside);
      const strange = log.filter(e => ['pin-fail', 'handoff-fail', 'locked'].includes(e.type) && Date.now() - e.ts < 7 * 864e5).length;
      return html`<section class="sec glass"><header><h2>📱 Móviles emparejados</h2><span class="chip">${devices.length}</span></header>
          <p class="muted" style="margin:0">Pulsa ✕ en uno que no reconozcas: dejará de funcionar al instante y tendrá que volver a emparejarse en casa.</p>
          ${devices.length ? devices.map(d => { const m = d.member && FC.member(d.member);
            return html`<div class="item"><span style="font-size:1.6rem">${deviceIcon(d.ua)}</span><div class="grow" style="min-width:0">
              <div class="t">${m ? m.emoji + ' ' + m.name : 'Sin nombre'} · ${deviceName(d.ua)}${d.current ? html` <span class="chip">este móvil</span>` : ''}</div>
              <small>${d.online ? '🟢 conectado ahora' : (d.lastSeen ? 'Última vez ' + ago(d.lastSeen) : 'Aún sin datos de uso')}${d.outside ? ' · 🌍 desde fuera' : d.lastSeen ? ' · 🏠 en casa' : ''}</small><br>
              <small class="faint">Emparejado ${fmtDate(d.created)}${d.lastIp ? ' · IP ' + d.lastIp : ''}</small></div>
              <div class="acts"><button data-revoke="${d.id}" title="Desconectar">✕</button></div></div>`; }) : html`<p class="muted" style="margin:0">Ningún móvil emparejado.</p>`}
        </section>
        <section class="sec glass"><header><h2>🧾 Registro de accesos</h2>${strange ? html`<span class="chip" style="color:var(--bad)">⚠️ ${strange} fallos esta semana</span>` : ''}</header>
          <div class="seg" style="align-self:flex-start"><button class="${secu.filter === 'all' ? 'on' : ''}" data-secfilter="all">Todo</button><button class="${secu.filter === 'out' ? 'on' : ''}" data-secfilter="out">Desde fuera (${out.length})</button></div>
          ${(secu.filter === 'out' ? out : log).slice(0, 80).map(e => { const t = LOGT[e.type] || ['•', e.type]; const m = e.member && FC.member(e.member);
            return html`<div class="item" style="align-items:flex-start"><span style="font-size:1.25rem">${t[0]}</span><div class="grow" style="min-width:0">
              <div class="t" style="font-size:.92rem">${t[1]}${m ? ' · ' + m.name : ''}${e.targetMember && FC.member(e.targetMember) ? ' (' + FC.member(e.targetMember).name + ')' : ''}</div>
              <small>${fmtDate(e.ts)} · ${e.outside ? '🌍 fuera' : '🏠 casa'}${e.ip ? ' · IP ' + e.ip : ''}</small><br><small class="faint">${deviceName(e.ua || e.targetUa)}</small></div></div>`; })}
          ${log.length ? '' : html`<p class="muted" style="margin:0">Aún no hay nada registrado.</p>`}
          <button class="btn glass press" data-act="sec-refresh">🔄 Actualizar</button>
        </section>`;
    },
    fotos() {
      const ph = (S().photos || []).slice().reverse();
      const folder = S().settings.photoFolder || '';
      if (!pf.loading && Date.now() - pf.at > 15000) loadPhotoFolder();
      const st = pf.status || {};
      const shown = ph.slice(0, photoLimit);
      return html`<section class="sec glass"><header><h2>Subir fotos</h2></header><p class="muted" style="margin:0">Salen en el álbum y en el salvapantallas de la pantalla.${folder && st.ok ? ' Se guardan en la carpeta del USB.' : ''}</p>
        <label class="btn glass press primary block">📷 Elegir fotos<input type="file" accept="image/*" multiple hidden data-upload="1"></label></section>
        <section class="sec glass"><header><h2>📁 Carpeta del USB</h2></header>
          <p class="muted" style="margin:0">Elige una carpeta del USB: se verán todas sus fotos (también las de sus subcarpetas) y las que subas se guardarán ahí.</p>
          ${folder ? html`<div class="item"><div class="grow"><div class="t" style="word-break:break-all">${folder}</div>
            <small>${pf.loading && !pf.status ? 'Comprobando…' : st.ok ? `✅ ${st.count} fotos` : '⚠️ ' + (st.error || 'No disponible')}</small></div>
            <div class="acts"><button data-pickfolder="" title="Quitar">✕</button></div></div>` : ''}
          ${(pf.candidates || []).filter(c => c !== folder).length ? html`<div class="tag">Carpetas encontradas</div>
            ${pf.candidates.filter(c => c !== folder).map(c => html`<button class="btn glass press block" style="justify-content:flex-start;text-align:left;word-break:break-all" data-pickfolder="${c}">💾 ${c}</button>`)}`
            : html`<p class="muted" style="margin:0">${pf.loading ? 'Buscando USB…' : 'No veo ningún USB. Conéctalo a la Raspberry y pulsa «Buscar».'}</p>`}
          <div class="row" style="gap:.5rem"><input type="text" placeholder="/media/pi/USB/Fotos" value="${folder}" data-set="photoFolder"><button class="btn glass press" data-act="pf-scan">🔄 Buscar</button></div>
        </section>
        <div class="thumbs">${shown.map(p => html`<div class="ph"><img loading="lazy" decoding="async" src="/photos/${p.file}?w=800" alt=""><button data-delphoto="${p.id}" data-usb="${p.usb && !p.by ? '1' : ''}">✕</button></div>`)}</div>
        ${ph.length > shown.length ? html`<button class="btn glass press block" data-act="pf-more">Ver más (${ph.length - shown.length})</button>` : ''}`;
    },
    votos() {
      const st = S();
      return html`<button class="btn glass press primary block" data-act="poll-new">＋ Nueva votación</button>
        ${(st.polls || []).slice().reverse().map(p => { const votes = Object.entries(p.votes || {}); const total = votes.length || 1;
          return html`<section class="sec glass"><header><h2>${p.question}</h2>${p.closed ? html`<span class="chip">Cerrada</span>` : ''}</header>
            ${p.options.map(o => { const n = votes.filter(v => v[1] === o.id).length;
              return html`<button class="poll-bar ${(p.votes || {})[me] === o.id ? 'mine' : ''}" data-vote="${p.id}|${o.id}" ${p.closed ? 'disabled' : ''}><i style="width:${(n / total * 100).toFixed(0)}%"></i><span>${o.text}</span><b>${n}</b></button>`; })}
            <div class="row"><button class="btn sm glass press" data-closepoll="${p.id}">${p.closed ? 'Reabrir' : 'Cerrar'}</button><button class="btn sm glass press" data-nav="extras">📺 Ver</button><span class="grow"></span><button class="btn sm glass press danger" data-del="polls|${p.id}">Borrar</button></div></section>`; })}`;
    },
    cuentas() {
      const st = S(), now = new Date();
      return html`<section class="sec glass"><form class="col" data-form="countdown">
          <input name="title" type="text" placeholder="¿Qué esperamos? (ej: Vacaciones)" required><div class="grid2"><input name="date" type="date" required><input name="emoji" type="text" placeholder="Emoji 🏖️" maxlength="4"></div>
          <button class="btn glass press primary">＋ Añadir cuenta atrás</button></form></section>
        <section class="sec glass">${(st.countdowns || []).slice().sort((a, b) => a.date < b.date ? -1 : 1).map(c => { const n = daysBetween(now, parseLocal(c.date));
          return html`<div class="item"><span class="big-emoji" style="font-size:1.6rem">${c.emoji || '🎉'}</span><span class="grow"><span class="t">${c.title}</span><br><small>${n > 0 ? `Faltan ${n} días` : n === 0 ? '¡Es hoy!' : 'Ya pasó'}</small></span><div class="acts"><button data-del="countdowns|${c.id}">✕</button></div></div>`; })}</section>`;
    },
    capsula() {
      const st = S();
      return html`<section class="sec glass"><header><h2>💌 Mensaje al futuro</h2></header><p class="muted" style="margin:0">Queda sellado en el servidor: nadie puede leerlo hasta la fecha elegida.</p>
        <form class="col" data-form="capsule"><textarea name="message" placeholder="Querida familia del futuro…" required></textarea>
          <label class="field">Se abrirá el día<input name="openDate" type="date" required value="${ymd(addDays(new Date(), 365))}"></label>
          <button class="btn glass press primary">🔒 Sellar cápsula</button></form></section>
        <section class="sec glass">${(st.capsules || []).map(c => { const a = mem(c.author);
          return html`<div class="item"><span class="big-emoji" style="font-size:1.6rem">${c.locked ? '🔒' : '💌'}</span><span class="grow">${c.locked ? html`<span class="t">Sellada hasta el ${fmt(parseLocal(c.openDate), { day: 'numeric', month: 'long', year: 'numeric' })}</span>` : html`<span class="t">${c.message}</span>`}<br><small>${a ? 'De ' + a.name : ''}</small></span></div>`; })}
          ${(st.capsules || []).length ? '' : html`<div class="empty">Aún no hay cápsulas</div>`}</section>`;
    },
    pizarras() {
      const st = S();
      return html`<section class="sec glass">${(st.boards || []).slice().reverse().map(b => html`<div class="item"><img src="${thumb(b)}" style="width:7rem;border-radius:.6rem;background:rgba(0,0,0,.3)"><span class="grow"><span class="t">${b.name}</span><br><small>${ago(b.created)}</small></span>
        <div class="acts"><button data-bload="${b.id}" title="Cargar en la pizarra">↺</button><button data-del="boards|${b.id}">✕</button></div></div>`)}
        ${(st.boards || []).length ? '' : html`<div class="empty">Guarda dibujos desde la pizarra con 💾</div>`}</section>`;
    },
    ajustes() {
      const st = S(), s = st.settings;
      const themes = [['auto', '🪄 Automático'], ['aurora', '🌌 Aurora'], ['atardecer', '🌅 Atardecer'], ['oceano', '🌊 Océano'], ['bosque', '🌲 Bosque'], ['noche', '🌙 Noche'], ['navidad', '🎄 Navidad'], ['caramelo', '🍬 Caramelo'], ['blanco', '🤍 Blanco'], ['nube', '☁️ Nube (blanco puro)'], ['photo', '🖼️ Foto familiar']];
      return html`<section class="sec glass"><header><h2>🏡 Familia</h2></header>
          <label class="field">Vuestro apellido (para el saludo)<input type="text" value="${s.familySurname || ''}" data-set="familySurname" placeholder="Ej: Beneton" maxlength="40" autocapitalize="words"></label>
          <small class="muted">La pantalla dirá «Buenas tardes, ${FC.familyTitle(st)} 👋».${s.familySurname ? '' : ' Si lo dejas vacío, usa el nombre de abajo.'}</small>
          ${s.familySurname ? '' : html`<label class="field">Nombre de la familia<input type="text" value="${s.familyName}" data-set="familyName"></label>`}
          ${(st.members || []).map(m => html`<div class="item">${avatar(m)}<span class="grow"><span class="t">${m.name}</span><br><small>${m.birthday ? '🎂 ' + fmt(parseLocal(m.birthday), { day: 'numeric', month: 'long' }) : 'Sin cumpleaños'}</small></span><div class="acts"><button data-editmember="${m.id}">✎</button></div></div>`)}
          <button class="btn glass press" data-act="member-new">＋ Añadir persona</button></section>
        <section class="sec glass"><header><h2>👋 Invitados</h2></header>
          <p class="muted" style="margin:0">Personas que vienen a menudo (abuelos, la canguro…). La Raspberry detecta su móvil y avisa cuando llegan, pero no salen en la familia ni pueden usar el mando.</p>
          ${(st.guests || []).map(g => { const pr = FC.presence && FC.presence.members && FC.presence.members[g.id]; const devs = ((st.settings.presence || {}).devices || []).filter(d => d.member === g.id).length;
            return html`<div class="item">${avatar(g)}<span class="grow"><span class="t">${g.name}</span>${pr && pr.home ? ' 🏠' : ''}<br><small>${g.note ? g.note + ' · ' : ''}${devs ? '📡 móvil detectado' : 'Sin móvil: añádelo en «¿Quién está en casa?»'}</small></span><div class="acts"><button data-editguest="${g.id}">✎</button></div></div>`; })}
          <button class="btn glass press" data-editguest="">＋ Añadir invitado</button></section>
        <section class="sec glass"><header><h2>⚡ Rendimiento</h2></header>
          <div class="row"><span class="grow"><b>Modo rendimiento</b><br><small class="muted">Para que la Raspberry vaya más fluida</small></span><label class="switch"><input type="checkbox" ${s.perf ? 'checked' : ''} data-setbool="perf"><span></span></label></div>
          <ul class="perf-list${s.perf ? ' on' : ''}">
            <li>🚀 El procesador va siempre a su velocidad máxima</li>
            <li>🎞️ Sin animaciones, sombras ni brillos en la pantalla; el reloj sin segundos</li>
            <li>🖼️ Pase de fotos sin fundidos y cada 20 s; menos fotos en el álbum</li>
            <li>🧠 Solo se pinta la pestaña que se ve y Chromium usa menos procesos</li>
            <li>🏠 Pausa Google Home por Matter (TRIGGERcmd y la nube siguen funcionando)</li>
          </ul>
          <small class="muted">Al activarlo o quitarlo, la pantalla se reabre sola en menos de un minuto.</small>
          <div data-sysbox="1">${sysBox(FC.sys)}</div></section>
        <section class="sec glass"><header><h2>🎨 Aspecto</h2></header>
          <label class="field">Fondo<select data-set="theme">${themes.map(([k, l]) => html`<option value="${k}" ${s.theme === k ? 'selected' : ''}>${l}</option>`)}</select></label>
          <label class="field">Calidad del vidrio en la pantalla<select data-set="quality">${[['auto', 'Automática'], ['lite', 'Ligera (Raspberry Pi 3)'], ['balanced', 'Equilibrada (desenfoque real)'], ['ultra', 'Ultra (refracción líquida)']].map(([k, l]) => html`<option value="${k}" ${s.quality === k ? 'selected' : ''}>${l}</option>`)}</select></label>
          <label class="field">Calidad en este móvil<select data-localq="1">${[['auto', 'Automática'], ['lite', 'Ligera'], ['balanced', 'Equilibrada'], ['ultra', 'Ultra']].map(([k, l]) => html`<option value="${k}" ${(localStorage.getItem('fc_q') || 'auto') === k ? 'selected' : ''}>${l}</option>`)}</select></label>
          <div class="row"><span class="grow">Sonidos</span><label class="switch"><input type="checkbox" ${s.sound !== false ? 'checked' : ''} data-setbool="sound"><span></span></label></div>
          <div class="row"><span class="grow">Volver a Inicio tras 3 min sin uso</span><label class="switch"><input type="checkbox" ${s.rotateHome ? 'checked' : ''} data-setbool="rotateHome"><span></span></label></div>
          <label class="field">La semana empieza en<select data-set="weekStart" data-num="1"><option value="1" ${s.weekStart === 1 ? 'selected' : ''}>Lunes</option><option value="0" ${s.weekStart === 0 ? 'selected' : ''}>Domingo</option></select></label></section>
        <section class="sec glass"><header><h2>🌙 Pantalla</h2></header>
          <div class="row"><span class="grow">Modo noche automático</span><label class="switch"><input type="checkbox" ${s.nightMode ? 'checked' : ''} data-setbool="nightMode"><span></span></label></div>
          <div class="grid2"><label class="field">Desde<input type="time" value="${s.nightStart}" data-set="nightStart"></label><label class="field">Hasta<input type="time" value="${s.nightEnd}" data-set="nightEnd"></label></div>
          <label class="field">Días que se ven en la agenda de Inicio<select data-set="homeDays" data-num="1">${[[1, 'Solo hoy'], [2, 'Hoy y mañana'], [3, '3 días'], [5, '5 días'], [7, 'Una semana'], [8, '8 días (por defecto)'], [10, '10 días'], [14, 'Dos semanas'], [21, 'Tres semanas'], [31, 'Un mes']].map(([n, l]) => html`<option value="${n}" ${(+s.homeDays || 8) === n ? 'selected' : ''}>${l}</option>`)}</select></label>
          <small class="muted">Si no caben todos, la pantalla enseña los primeros y «+N más».</small>
          <label class="field">Salvapantallas de fotos tras (minutos, 0 = nunca)<input type="number" min="0" max="240" value="${s.screensaverMin}" data-set="screensaverMin" data-num="1"></label>
          <button class="btn glass press" data-screen="reload">🔄 Recargar la pantalla</button></section>
        <section class="sec glass"><header><h2>📍 Ubicación del tiempo</h2></header><div class="muted">Ahora: ${s.location?.name || '—'}</div>
          <form class="quick-add" data-form="geo"><input name="q" type="search" placeholder="Busca tu ciudad"><button class="btn glass press">🔎</button></form><div id="geo-res" class="col"></div></section>
        <section class="sec glass"><header><h2>📥 Calendarios externos (ICS)</h2></header>
          <p class="muted" style="margin:0">Google Calendar: Configuración → tu calendario → «Dirección secreta en formato iCal». También iCloud y Outlook.</p>
          ${(s.icsFeeds || []).map(f => html`<div class="item"><button class="feed-ic press" data-feedicon="${f.id}" title="Cambiar el icono">${feedIcon(f)}</button><span class="grow"><span class="t">${f.name}</span><br><small class="ellipsis" style="display:block;max-width:14rem">${f.type === 'festivo' ? '🎉 Festivos · ' : ''}${f.url}</small>
            ${f.type === 'festivo' ? html`<label class="row" style="gap:.5rem;margin-top:.3rem"><small class="grow">Ocultar celebraciones (San Valentín, cambio de hora…)</small><span class="switch sm"><input type="checkbox" ${f.onlyHolidays !== false ? 'checked' : ''} data-feedholi="${f.id}"><span></span></span></label>` : ''}</span><div class="acts"><button data-delfeed="${f.id}">✕</button></div></div>`)}
          ${(s.icsFeeds || []).some(f => f.url === FEST_ES) ? '' : html`<button class="btn glass press" data-act="fest-es">🇪🇸 Añadir los festivos de España</button>
          <small class="muted">Los nacionales. Los de tu comunidad o tu pueblo puedes añadirlos como evento de tipo 🎉 Festivo, o con el ICS de tu ayuntamiento eligiendo el tipo Festivo.</small>`}
          <form class="col" data-form="feed"><input name="name" type="text" placeholder="Nombre (ej: Trabajo de Mamá)" required><input name="url" type="url" placeholder="https://… .ics" required>
            <select name="memberId"><option value="">Sin persona</option>${(st.members || []).map(m => html`<option value="${m.id}">${m.name}</option>`)}</select>
            <div class="tag">¿De qué tipo son sus eventos?</div>${typeChips('evento', 'ftype')}
            <button class="btn glass press">＋ Añadir calendario</button></form>
          <button class="btn glass press" data-act="ics-refresh">🔄 Actualizar ahora</button></section>
        ${gcalSection(st)}
        ${calSection(st)}
        ${demoSection()}
        <section class="sec glass"><header><h2>📶 WiFi de invitados</h2></header>
          <input type="text" placeholder="Nombre de la red" value="${s.wifi?.ssid || ''}" data-setwifi="ssid"><input type="text" placeholder="Contraseña" value="${s.wifi?.pass || ''}" data-setwifi="pass">
          <select data-setwifi="enc">${['WPA', 'WEP', 'nopass'].map(k => html`<option ${s.wifi?.enc === k ? 'selected' : ''}>${k}</option>`)}</select></section>
        <section class="sec glass"><header><h2>🌍 Usar fuera de casa</h2></header>
          <p class="muted" style="margin:0">Para usar el mando desde Internet, cada móvil se activa una vez <b>estando en la WiFi de casa</b>: pulsa el botón y se abrirá la dirección de Internet ya emparejada. Guárdala en la pantalla de inicio del móvil.</p>
          <label class="field">Dirección de Internet<input type="url" placeholder="https://tudominio.com" value="${s.publicUrl || ''}" data-set="publicUrl"></label>
          ${onLan ? html`<button class="btn glass press primary block" data-act="handoff">📲 Activar en este móvil</button>` : html`<small class="muted">✅ Este móvil ya está usando el mando desde fuera.</small>`}
        </section>
        <section class="sec glass"><header><h2>🔐 Seguridad</h2></header>
          <div class="row"><span class="grow">Pedir PIN a los móviles</span><label class="switch"><input type="checkbox" ${s.requirePin ? 'checked' : ''} data-setbool="requirePin"><span></span></label></div>
          <div class="row"><span class="grow">Emparejar móviles nuevos desde fuera de casa<br><small class="muted">Mejor apagado: así solo entran los móviles que se emparejaron en casa</small></span><label class="switch"><input type="checkbox" ${s.allowRemotePairing ? 'checked' : ''} data-setbool="allowRemotePairing"><span></span></label></div>
          <label class="field">PIN<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="8" value="${s.pin}" data-set="pin"></label>
          ${String(s.pin || '').length < 6 ? html`<small class="muted">Para usar el mando fuera de casa el PIN debe tener 6 cifras o más.</small>` : ''}
          <button class="btn glass press danger" data-act="revoke">Desconectar todos los móviles</button></section>
        <section class="sec glass"><header><h2>📲 Esta app</h2><span class="chip">v ${FC.version || '—'}</span></header>
          <p class="muted" style="margin:0">Se actualiza sola al abrirla cuando hay cambios. Si algo no aparece, recárgala.</p>
          <div class="row"><span class="grow">👋 Bienvenida al abrir la app</span><label class="switch"><input type="checkbox" ${welcomeOn() ? 'checked' : ''} data-welcomeopt="1"><span></span></label></div>
          <div class="grid2"><button class="btn glass press" data-act="welcome-show">👀 Ver la bienvenida</button><button class="btn glass press" data-act="app-reload">🔄 Recargar la app</button></div></section>
        <section class="sec glass"><header><h2>💾 Copia de seguridad</h2></header>
          <a class="btn glass press" href="/api/export?token=${encodeURIComponent(FC.token)}" download>⬇️ Descargar copia</a>
          <label class="btn glass press">⬆️ Restaurar copia<input type="file" accept="application/json" hidden data-import="1"></label></section>`;
    }
  };

  const thumbCache = new Map();
  const thumb = b => { if (!thumbCache.has(b.id)) thumbCache.set(b.id, Board.thumb(b.strokes, 220)); return thumbCache.get(b.id); };

  // ------------------------------------------------------------------ pizarra
  let board = null;
  const bstyle = { color: '#ffffff', size: 6, tool: 'pen' };
  const pending = new Map();
  let lastCursor = 0;
  function mountBoard(page) {
    if (board && page.contains(board.canvas)) { renderBoardTools(); return; }
    const st = S();
    page.innerHTML = `<section class="rboard glass"><div class="rboard-host bg-${FC.esc(st.board.bg || 'glass')}"><canvas></canvas></div></section><section class="sec glass" id="btools"></section>`;
    board = new Board($('canvas', page), {
      maxDpr: 2,
      onCursor: p => { const n = Date.now(); if (n - lastCursor > 70) { lastCursor = n; FC.send({ t: 'cursor', member: me, x: p[0], y: p[1] }); } }
    });
    board.setStrokes(st.board.strokes);
    for (const s of pending.values()) board.liveStart(s);
    board.enableDrawing(() => Object.assign({ member: me }, bstyle), m => FC.send(m));
    renderBoardTools();
  }
  function unmountBoard() { if (board) { board.destroy(); board = null; } }
  function renderBoardTools() {
    const host = $('#btools'); if (!host) return;
    const st = S();
    host.innerHTML = html`<div class="swrow">${Board.COLORS.map(c => html`<button class="sw ${c === 'rainbow' ? 'rainbow' : ''} ${bstyle.color === c ? 'on' : ''}" style="${c !== 'rainbow' ? 'background:' + c : ''}" data-bcolor="${c}"></button>`)}</div>
      <div class="row wrap"><div class="seg">${[3, 6, 12, 24].map(s => html`<button class="${bstyle.size === s ? 'on' : ''}" data-bsize="${s}">${s === 3 ? '·' : s === 6 ? '•' : s === 12 ? '●' : '⬤'}</button>`)}</div>
        <div class="seg">${Board.TOOLS.map(t => html`<button class="${bstyle.tool === t.id ? 'on' : ''}" data-btool="${t.id}">${t.icon}</button>`)}</div></div>
      <div class="row wrap"><span class="tag">Fondo</span><div class="seg">${[['glass', '🫧'], ['dark', '🌑'], ['white', '⬜'], ['grid', '#️⃣']].map(([k, i]) => html`<button class="${(st.board.bg || 'glass') === k ? 'on' : ''}" data-bbg="${k}">${i}</button>`)}</div></div>
      <div class="grid4"><button class="btn glass press" data-bact="undo">↶</button><button class="btn glass press" data-bact="save">💾</button><button class="btn glass press" data-nav="board">📺</button><button class="btn glass press danger" data-bact="clear">🗑️</button></div>
      <small class="faint center">Lo que dibujas aparece al instante en la pantalla. Gira el móvil para tener más espacio.</small>`.s;
  }
  FC.on('draw', m => {
    const st = S(); if (!st) return;
    if (m.phase === 'start') {
      const s = { id: m.id, color: m.color, size: m.size, tool: m.tool, member: m.member, pts: (m.pts || []).slice() };
      pending.set(m.id, s); if (board) board.liveStart(s);
    } else if (m.phase === 'move') {
      const s = pending.get(m.id); if (!s) return;
      if (board && board.live.has(m.id)) board.liveMove(m.id, m.pts || []); else s.pts.push(...(m.pts || []));
    } else if (m.phase === 'end') {
      const s = pending.get(m.id); if (!s) return; pending.delete(m.id);
      if (board && board.live.has(m.id)) board.liveEnd(m.id); else st.board.strokes.push(s);
    }
  });

  // ------------------------------------------------------------------ hojas (formularios)
  function sheet(content, onSubmit, onMount) {
    const host = document.createElement('div');
    host.className = 'sheet-scrim';
    host.innerHTML = `<div class="sheet glass"><div class="grab"></div>${content.s || content}</div>`;
    $('#sheets').appendChild(host);
    const close = () => host.remove();
    host.addEventListener('click', e => { if (e.target === host || e.target.closest('[data-close]')) close(); });
    const form = $('form', host);
    if (form && onSubmit) form.addEventListener('submit', e => { e.preventDefault(); if (onSubmit(new FormData(form), form, host) !== false) close(); });
    onMount && onMount(host, close);
    const first = $('input[type=text],textarea', host); if (first && !first.value) setTimeout(() => first.focus(), 350);
    return { host, close };
  }
  const memberChips = (name, selected = [], type = 'checkbox') => html`<div class="mchips">${(S().members || []).map(m => html`<label class="mchip" style="--c:${safeColor(m.color)}"><input type="${type}" name="${name}" value="${m.id}" ${selected.includes(m.id) ? 'checked' : ''}><span>${m.emoji} ${m.name}</span></label>`)}</div>`;

  const ANN_SND = [[0, 'Una vez'], [10, '10 segundos'], [30, '30 segundos'], [60, '1 minuto'], [-1, 'Hasta que se cierre']];
  const ANN_SHOW = [[30, '30 segundos'], [60, '1 minuto'], [120, '2 minutos'], [300, '5 minutos'], [600, '10 minutos'], [0, 'Hasta que se cierre']];
  const FEST_ES = 'https://calendar.google.com/calendar/ical/es.spain%23holiday%40group.v.calendar.google.com/public/basic.ics';
  // Icono de un calendario ICS: el que le hayas puesto o, si no, el de su tipo
  const feedIcon = f => f.emoji || FC.typeInfo(S(), f.type || 'evento').emoji;
  function changeFeedIcon(id) {
    const feeds = S().settings.icsFeeds || [], f = feeds.find(x => x.id === id); if (!f) return;
    const v = prompt(`Icono para «${f.name}» (un emoji, ej: 💼 🏫 ⚽). Déjalo vacío para usar el de su tipo.`, f.emoji || '');
    if (v === null) return;
    const emoji = [...v.trim()].slice(0, 4).join('');
    FC.merge('settings', { icsFeeds: feeds.map(x => x.id === id ? Object.assign({}, x, { emoji }) : x) });
    toast(emoji ? `Icono cambiado a ${emoji}` : 'Usando el icono de su tipo');
  }

  // Calendarios donde se puede guardar: la app («Familia») y los ICS de Google conectados
  const writableFeeds = () => { const w = new Set(((S().settings.gcalStatus || {}).writable) || []); return (S().settings.icsFeeds || []).filter(f => w.has(f.id)); };
  function calChips(sel) {
    const st = S(), g = st.settings.gcalStatus || {}, w = writableFeeds();
    const locked = (st.settings.icsFeeds || []).filter(f => (g.googleFeeds || []).includes(f.id) && !w.some(x => x.id === f.id));
    if (!w.length && !locked.length) return '';
    return html`<div class="tag">📒 ¿En qué calendario?</div><div class="mchips cal-chips">
      <label class="mchip"><input type="radio" name="calfeed" value="" ${sel ? '' : 'checked'}><span>🏠 Familia</span></label>
      ${w.map(f => html`<label class="mchip"><input type="radio" name="calfeed" value="${f.id}" ${sel === f.id ? 'checked' : ''}><span>${feedIcon(f)} ${f.name}</span></label>`)}
      ${locked.map(f => html`<span class="mchip locked" data-sub="mas|ajustes"><span>🔒 ${feedIcon(f)} ${f.name}</span></span>`)}</div>
      ${locked.length && !g.connected ? html`<small class="muted">Para guardar en tus calendarios de Google, conéctalos en <b>Ajustes → Escribir en Google Calendar</b>.</small>` : ''}`;
  }

  function eventSheet(ev, preset) {
    const isNew = !ev;
    const extFeed = ev && ev.feedId ? ev.feedId : '';
    const now = new Date(); now.setMinutes(0); now.setHours(now.getHours() + 1);
    if (!ev && preset === 'cumple') ev = { title: '', type: 'cumple', start: ymd(now), end: ymd(now), allDay: true, memberIds: [], repeat: { freq: 'yearly', interval: 1 }, reminderMin: -1, emoji: '' };
    ev = ev || { title: '', start: FC.localStr(now), end: FC.localStr(new Date(+now + 3600e3)), allDay: false, memberIds: [me], location: '', notes: '', repeat: { freq: 'none' }, reminderMin: 10, emoji: '' };
    const s = parseLocal(ev.start), e = parseLocal(ev.end) || s;
    const r = ev.repeat || { freq: 'none' };
    sheet(html`<h2>${isNew ? 'Nuevo evento' : 'Editar evento'}</h2><form class="col">
      <div class="row"><input name="emoji" type="text" value="${ev.emoji || ''}" placeholder="🙂" maxlength="4" style="width:4rem;text-align:center"><input name="title" type="text" value="${ev.title}" placeholder="Título" required></div>
      ${calChips(extFeed)}
      <div class="tag">¿De qué tipo es?</div>${typeChips(ev.type || 'evento')}
      <div class="bday-box ${ev.type === 'cumple' ? '' : 'hidden'}"><div class="bday-hint">🎂 Se repite cada año y es de todo el día. Pon el año en que nació para ver los años que cumple.</div>
        <label class="field">Año de nacimiento (opcional)<input name="birthYear" type="number" inputmode="numeric" min="1900" max="${new Date().getFullYear()}" value="${ev.birthYear || ''}" placeholder="Ej: 1958"></label></div>
      <div class="row bday-off"><span class="grow">Todo el día</span><label class="switch"><input type="checkbox" name="allDay" ${ev.allDay ? 'checked' : ''}><span></span></label></div>
      <div class="grid2"><label class="field">Fecha<input name="date" type="date" value="${ymd(s)}" required></label><label class="field bday-off">Hasta el día<input name="endDate" type="date" value="${ymd(e)}"></label></div>
      <div class="grid2 times"><label class="field">Empieza<input name="time" type="time" value="${hm(s)}"></label><label class="field">Termina<input name="endTime" type="time" value="${hm(e)}"></label></div>
      <div class="tag">¿Para quién?</div>${memberChips('m', ev.memberIds || [])}
      <input name="location" class="bday-off" type="text" value="${ev.location || ''}" placeholder="📍 Lugar">
      <div class="grid2 bday-off"><label class="field">Repetir<select name="freq">${[['none', 'No se repite'], ['daily', 'Cada día'], ['weekly', 'Cada semana'], ['monthly', 'Cada mes'], ['yearly', 'Cada año']].map(([k, l]) => html`<option value="${k}" ${r.freq === k ? 'selected' : ''}>${l}</option>`)}</select></label>
        <label class="field">Aviso<select name="reminder">${[[-1, 'Sin aviso'], [0, 'Al empezar'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes'], [60, '1 hora antes'], [1440, '1 día antes']].map(([k, l]) => html`<option value="${k}" ${(ev.reminderMin ?? 10) === k ? 'selected' : ''}>${l}</option>`)}</select></label></div>
      <div class="weekly ${r.freq === 'weekly' ? '' : 'hidden'}"><div class="mchips">${[1, 2, 3, 4, 5, 6, 0].map(d => html`<label class="mchip"><input type="checkbox" name="byday" value="${d}" ${(r.byday || [s.getDay()]).includes(d) ? 'checked' : ''}><span>${cap(DAYS_SHORT[d])}</span></label>`)}</div></div>
      <label class="field repeat-until ${r.freq === 'none' ? 'hidden' : ''}">Repetir hasta (opcional)<input name="until" type="date" value="${r.until || ''}"></label>
      <textarea name="notes" placeholder="Notas">${ev.notes || ''}</textarea>
      <button class="btn glass press primary block">${isNew ? 'Crear evento' : 'Guardar'}</button>
      ${isNew || extFeed ? '' : html`<a class="btn glass press block" data-addcal="${ev.id}" href="#">📲 Añadir a mi calendario</a>`}
      ${isNew ? '' : html`<button type="button" class="btn glass press danger block" data-delev="1">Eliminar</button>`}
      <button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    fd => {
      const allDay = fd.get('allDay') === 'on';
      const date = fd.get('date');
      let start = allDay ? date : `${date}T${fd.get('time') || '09:00'}`;
      let end;
      if (allDay) end = fd.get('endDate') && fd.get('endDate') >= date ? fd.get('endDate') : date;
      else {
        const ed = fd.get('endDate') && fd.get('endDate') >= date ? fd.get('endDate') : date;
        end = `${ed}T${fd.get('endTime') || fd.get('time')}`;
        if (end <= start) end = FC.localStr(new Date(+parseLocal(start) + 3600e3));
      }
      const isBday = fd.get('type') === 'cumple';
      const freq = isBday ? 'yearly' : fd.get('freq');
      const repeat = { freq, interval: 1 };
      if (freq === 'weekly') repeat.byday = fd.getAll('byday').map(Number);
      if (freq !== 'none' && fd.get('until')) repeat.until = fd.get('until');
      if (isBday) { start = date; end = date; }
      let title = fd.get('title').trim();
      if (isBday && !/^cumple/i.test(title)) title = 'Cumple de ' + title;
      const by = +fd.get('birthYear');
      const item = { title, emoji: fd.get('emoji').trim(), type: fd.get('type') || 'evento', birthYear: isBday && by > 1900 && by <= new Date().getFullYear() ? by : null, start, end, allDay: allDay || isBday, memberIds: fd.getAll('m'), location: fd.get('location').trim(), notes: fd.get('notes').trim(), repeat, reminderMin: +fd.get('reminder'), by: me };
      const target = fd.get('calfeed') || '';
      if (target || extFeed) {
        // Calendario de Google: se guarda allí (y si cambia de calendario, se quita del anterior)
        const evOut = Object.assign({}, item, { repeat });
        // En Google se guarda como «A-Dentista» para que la persona se mantenga al volver a leerlo
        const ini = FC.initialsOf(S(), item.memberIds);
        if (target && ini && ini.length < (S().members || []).length) { evOut.title = ini + '-' + (item.emoji ? item.emoji + ' ' : '') + item.title; evOut.emoji = ''; }
        if (target) FC.act('gcalSave', { feedId: target, ev: evOut, uid: extFeed === target ? ev.uid : '' });
        else FC.add('events', item);
        if (extFeed && extFeed !== target) FC.act('gcalDelete', { feedId: extFeed, uid: ev.uid, quiet: true });
        if (!isNew && !extFeed && target) FC.remove('events', ev.id);
        toast(target ? 'Guardando en Google Calendar…' : 'Evento guardado');
        return;
      }
      if (isNew) FC.add('events', item); else FC.update('events', ev.id, Object.assign(item, { repeat: null })) && FC.update('events', ev.id, { repeat });
      toast(isBday ? (isNew ? 'Cumpleaños guardado 🎂' : 'Cumpleaños guardado') : isNew ? 'Evento creado 📅' : 'Evento guardado');
    },
    (host, close) => {
      const f = $('form', host);
      const sync = () => {
        const bday = (f.querySelector('input[name="type"]:checked') || {}).value === 'cumple';
        if (bday) { f.allDay.checked = true; f.freq.value = 'yearly'; }
        const fest = (f.querySelector('input[name="type"]:checked') || {}).value === 'festivo';
        if (fest && sync.last !== 'festivo') f.allDay.checked = true;
        sync.last = (f.querySelector('input[name="type"]:checked') || {}).value;
        $('.bday-box', host).classList.toggle('hidden', !bday);
        f.title.placeholder = bday ? '¿De quién? (ej: la abuela Carmen)' : fest ? '¿Qué fiesta? (ej: Fiestas del pueblo)' : 'Título';
        $$('.bday-off', host).forEach(x => x.classList.toggle('hidden', bday));
        $('.times', host).classList.toggle('hidden', f.allDay.checked);
        $('.weekly', host).classList.toggle('hidden', f.freq.value !== 'weekly');
        $('.repeat-until', host).classList.toggle('hidden', f.freq.value === 'none' || bday);
        $('h2', host).textContent = bday ? (isNew ? '🎂 Nuevo cumpleaños' : '🎂 Editar cumpleaños') : (isNew ? 'Nuevo evento' : 'Editar evento');
        $('button.primary', host).textContent = isNew ? (bday ? 'Guardar cumpleaños' : 'Crear evento') : 'Guardar';
      };
      f.addEventListener('change', sync); sync();
      f.date.addEventListener('change', () => { if (!f.endDate.value || f.endDate.value < f.date.value) f.endDate.value = f.date.value; });
      const ac = $('[data-addcal]', host);
      if (ac) ac.onclick = async e => {
        e.preventDefault();
        if (!cal.token) await loadCal();
        if (!cal.token) return toast('No se pudo preparar el evento', 'warn');
        // Desde el propio servidor (sirve en casa y fuera): el móvil ofrece añadirlo a su calendario
        location.href = `${location.origin}/cal/${cal.token}/e/${ev.id}.ics`;
      };
      const del = $('[data-delev]', host);
      if (del) del.onclick = () => {
        if (!confirm(extFeed ? `¿Borrar este evento de «${ev.external}» (también en Google Calendar)?` : '¿Eliminar este evento?')) return;
        if (extFeed) FC.act('gcalDelete', { feedId: extFeed, uid: ev.uid }); else FC.remove('events', ev.id);
        close();
      };
    });
  }

  // ---------------------------------------------------------------- ver los eventos en el calendario del móvil
  const cal = { token: '', publicUrl: '', member: '', loaded: false, loading: false };
  function loadCal(rotate) {
    cal.loading = true;
    return api('/api/calfeed', rotate ? { method: 'POST' } : {}).then(r => { cal.token = r.token; cal.publicUrl = r.publicUrl; cal.loaded = true; })
      .catch(() => {}).finally(() => { cal.loading = false; if (tab === 'mas' && sub.mas === 'ajustes') render(); });
  }
  function calUrl() {
    const base = (cal.publicUrl || '').replace(/\/+$/, '');
    return base && cal.token ? `${base}/cal/${cal.token}${cal.member ? '/p/' + cal.member : ''}.ics` : '';
  }
  function calSection(st) {
    if (!cal.loaded && !cal.loading) loadCal();
    const u = calUrl(), webcal = u.replace(/^https?:/, 'webcal:');
    const gUrl = 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(webcal);
    return html`<section class="sec glass"><header><h2>📤 En el calendario del móvil</h2></header>
      <p class="muted" style="margin:0">Los eventos que creas aquí aparecen en el calendario de verdad del iPhone, Google Calendar u Outlook, y se actualizan solos.</p>
      <div class="tag">¿Qué eventos?</div>
      <div class="mchips"><label class="mchip"><input type="radio" name="calwho" value="" ${cal.member ? '' : 'checked'} data-calwho="1"><span>👨‍👩‍👧 Todos</span></label>
        ${(st.members || []).map(m => html`<label class="mchip"><input type="radio" name="calwho" value="${m.id}" ${cal.member === m.id ? 'checked' : ''} data-calwho="1"><span>${m.emoji} Los de ${m.name}</span></label>`)}</div>
      ${!cal.loaded ? html`<small class="muted">Cargando…</small>` : !u ? html`<div class="pwarn">🌍 Hace falta la <b>dirección de Internet</b> (sección «Usar fuera de casa»): el calendario del móvil y Google la consultan desde fuera de casa.</div>` : html`
        <a class="btn glass press primary block" href="${webcal}">🍎 Añadir al iPhone / Mac</a>
        <a class="btn glass press block" href="${gUrl}" target="_blank" rel="noopener">🟦 Añadir a Google Calendar (Android)</a>
        <button class="btn glass press block" data-copycal="${u}">📋 Copiar la dirección</button>
        <details class="wz-manual"><summary>¿Cada cuánto se actualiza?</summary>
          <p class="muted">iPhone: cada 15 min o según <b>Ajustes → Calendario → Cuentas → Obtener datos</b>. Google Calendar lo revisa varias veces al día (lo decide Google). Para tenerlo al instante, usa <b>«📲 Añadir a mi calendario»</b> al abrir un evento.</p>
          <p class="muted">Es una dirección secreta: quien la tenga puede ver los eventos. Si se ha compartido sin querer, cámbiala (habrá que volver a suscribirse).</p>
          <button class="btn sm glass press" data-act="cal-rotate">🔁 Cambiar la dirección secreta</button></details>`}
    </section>`;
  }

  // ---------------------------------------------------------------- escribir en Google Calendar
  const gc = { busy: false, err: '' };
  function gcalSection(st) {
    const feeds = st.settings.icsFeeds || [], g = st.settings.gcalStatus || {};
    const google = feeds.filter(f => (g.googleFeeds || []).includes(f.id));
    if (!google.length && !g.connected) return '';
    const w = new Set(g.writable || []);
    if (g.connected) return html`<section class="sec glass"><header><h2>✍️ Escribir en Google Calendar</h2><span class="chip">✅ Conectado</span></header>
      <p class="muted" style="margin:0">Al crear un evento, elige en <b>«¿En qué calendario?»</b> dónde guardarlo. También puedes cambiar y borrar sus eventos desde aquí.</p>
      ${google.map(f => html`<div class="item"><span class="dev-ic">${w.has(f.id) ? feedIcon(f) : '⚠️'}</span><span class="grow"><span class="t">${f.name}</span><br><small>${w.has(f.id) ? 'Se puede guardar aquí' : 'No está en la cuenta de Google conectada (¿es de otra persona?)'}</small></span></div>`)}
      <div class="row"><button class="btn glass press grow" data-act="gcal-refresh">🔄 Comprobar</button><button class="btn glass press" data-act="gcal-off">Desconectar</button></div>
      <small class="muted">Cada persona con su propia cuenta de Google puede conectar la suya repitiendo los pasos con su script.</small></section>`;
    return html`<section class="sec glass gsetup"><header><h2>✍️ Escribir en Google Calendar</h2></header>
      <p class="muted" style="margin:0">Las direcciones ICS solo dejan <b>leer</b>. Para crear eventos en ${google.map(f => '«' + f.name + '»').join(', ')} dale permiso una vez a la app (gratis, unos 5 minutos, <b>mejor desde un ordenador</b>):</p>
      <ol class="steps gsteps">
        <li><button class="btn sm glass press" data-act="gcal-script">📋 Copiar el script</button></li>
        <li>Abre <a href="https://script.google.com/create" target="_blank" rel="noopener"><b>script.google.com/create</b></a> con tu cuenta de Google, borra lo que haya y <b>pega</b> el script. Pulsa 💾 Guardar.</li>
        <li>Arriba a la derecha: <b>Implementar → Nueva implementación</b>. En el engranaje ⚙️ elige <b>Aplicación web</b>.</li>
        <li><b>Ejecutar como:</b> «Yo» · <b>Quién tiene acceso:</b> «Cualquier usuario». Pulsa <b>Implementar</b>.</li>
        <li>Google pedirá permiso: <b>Autorizar acceso</b> → tu cuenta → «Configuración avanzada» → «Ir a… (no seguro)» → <b>Permitir</b>. (Sale ese aviso porque el script es tuyo y no lo ha revisado Google.)</li>
        <li>Copia la <b>URL de la aplicación web</b> (acaba en <code>/exec</code>) y pégala aquí:</li>
      </ol>
      <form class="col" data-form="gcal"><input name="url" type="url" placeholder="https://script.google.com/macros/s/…/exec" required autocomplete="off">
        <button class="btn glass press primary block" ${gc.busy ? 'disabled' : ''}>${gc.busy ? 'Conectando…' : '🔗 Conectar'}</button></form>
      ${gc.err ? html`<div class="pwarn">⚠️ ${gc.err}</div>` : ''}
      <small class="muted">El script solo hace lo que pide tu Raspberry (tiene una clave secreta) y puedes borrarlo cuando quieras en script.google.com.</small></section>`;
  }

  // ---------------------------------------------------------------- datos de ejemplo
  const demo = { data: null, loading: false };
  function loadDemo() {
    demo.loading = true;
    api('/api/demo').then(r => { demo.data = r; }).catch(() => {}).finally(() => { demo.loading = false; if (tab === 'mas' && sub.mas === 'ajustes') render(); });
  }
  function demoSection() {
    if (!demo.data && !demo.loading) loadDemo();
    if (!demo.data) return '';
    const items = demo.data.items || {}, cols = Object.keys(items);
    if (!cols.length) return '';
    return html`<section class="sec glass"><header><h2>🧹 Ejemplos de la instalación</h2></header>
      <p class="muted" style="margin:0">Estas cosas venían de ejemplo al instalar el calendario:</p>
      ${cols.map(c => html`<div class="demo-row"><b>${cap(demo.data.names[c] || c)}:</b> ${items[c].map(x => x.label).join(', ')}</div>`)}
      <button class="btn glass press danger block" data-act="demo-remove">🧹 Quitar los ejemplos</button>
      <small class="muted">Las personas de la familia y todo lo que hayas cambiado o añadido tú se quedan.</small></section>`;
  }

  // Dirección ICS normalizada para detectar calendarios repetidos (webcal/https, mayúsculas, barra final…)
  function icsKey(u) {
    let t = String(u || '').trim().replace(/^webcals?:\/\//i, 'https://').replace(/^http:\/\//i, 'https://');
    try { const x = new URL(t); t = x.host.toLowerCase().replace(/^www\./, '') + decodeURIComponent(x.pathname).replace(/\/+$/, '') + x.search; } catch (e) { t = t.toLowerCase(); }
    return t;
  }

  // Chips de tipo de evento, con «＋ Personalizado» para crear uno nuevo al vuelo
  function typeChips(sel, name = 'type') {
    return html`<div class="mchips type-chips">${FC.eventTypes(S()).map(t => html`<label class="mchip"><input type="radio" name="${name}" value="${t.id}" ${t.id === sel ? 'checked' : ''}><span>${t.emoji} ${t.name}</span></label>`)}
      <button type="button" class="mchip-add" data-newtype="${name}">＋ Personalizado</button></div>`;
  }
  function newCustomType(btn) {
    const name = (prompt('Nombre del tipo (ej: Médico, Partido, Viaje…)') || '').trim().slice(0, 24);
    if (!name) return;
    const emoji = (prompt('Un emoji para «' + name + '» (opcional)', '⭐') || '⭐').trim().slice(0, 4) || '⭐';
    const t = { id: 'c-' + FC.uid().slice(0, 6), name, emoji };
    FC.merge('settings', { customTypes: (S().settings.customTypes || []).concat([t]) });
    if (btn.dataset.newtype === 'rule') return toast(`Tipo «${name}» creado ${emoji}`);
    const lab = document.createElement('label'); lab.className = 'mchip';
    lab.innerHTML = html`<input type="radio" name="${btn.dataset.newtype}" value="${t.id}" checked><span>${t.emoji} ${t.name}</span>`.s;
    btn.before(lab);
    toast(`Tipo «${name}» creado. Elige cuándo avisar en Ajustes → Notificaciones`);
  }

  function noteSheet(drawing) {
    const colors = Object.entries(FC.NOTE_COLORS);
    let ctx = null, dirty = false;
    sheet(html`<h2>${drawing ? '🖌️ Nota a mano' : '✍️ Nueva nota'}</h2><form class="col">
      ${drawing ? html`<canvas class="doodle" width="800" height="600"></canvas><div class="row"><button type="button" class="btn sm glass press" data-clear>Borrar</button><span class="grow"></span>
        ${['#1b1b2b', '#e63946', '#1d6fa3', '#2a9d8f', '#8e44ad'].map((c, i) => html`<button type="button" class="sw ${i ? '' : 'on'}" style="background:${c}" data-ink="${c}"></button>`)}</div>` : ''}
      <textarea name="text" placeholder="${drawing ? 'Texto (opcional)' : 'Escribe tu mensaje…'}" ${drawing ? '' : 'required'} maxlength="600"></textarea>
      <div class="tag">Color</div><div class="mchips">${colors.map(([k, c], i) => html`<label class="mchip" style="--c:${c}"><input type="radio" name="color" value="${k}" ${i ? '' : 'checked'}><span style="background:${c}55">●</span></label>`)}</div>
      <div class="tag">Para</div><div class="mchips"><label class="mchip"><input type="radio" name="to" value="" checked><span>👨‍👩‍👧 Todos</span></label>${(S().members || []).filter(m => m.id !== me).map(m => html`<label class="mchip" style="--c:${safeColor(m.color)}"><input type="radio" name="to" value="${m.id}"><span>${m.emoji} ${m.name}</span></label>`)}</div>
      ${drawing ? '' : html`<div class="row"><span class="grow">Letra manuscrita</span><label class="switch"><input type="checkbox" name="hand"><span></span></label></div>`}
      <div class="row"><span class="grow">Fijar arriba 📌</span><label class="switch"><input type="checkbox" name="pinned"><span></span></label></div>
      <label class="field">Desaparece después del (opcional)<input type="date" name="expires"></label>
      <button class="btn glass press primary block">Publicar en el muro</button><button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    fd => {
      const item = { text: (fd.get('text') || '').trim(), color: fd.get('color'), to: fd.get('to') || '', pinned: fd.get('pinned') === 'on', style: fd.get('hand') === 'on' ? 'hand' : '', expires: fd.get('expires') || '', author: me, reactions: {} };
      if (drawing) {
        if (!dirty && !item.text) { toast('Dibuja algo primero ✏️'); return false; }
        if (dirty) item.img = $('.doodle').toDataURL('image/png');
      }
      FC.add('notes', item);
      FC.send({ t: 'nav', view: 'notes' });
      toast('Nota publicada 📝');
    },
    host => {
      if (!drawing) return;
      const cv = $('.doodle', host); ctx = cv.getContext('2d');
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 7; ctx.strokeStyle = '#1b1b2b';
      let down = false, last = null;
      const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; };
      cv.addEventListener('pointerdown', e => { down = true; last = pos(e); cv.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.arc(last[0], last[1], 3, 0, 7); ctx.fillStyle = ctx.strokeStyle; ctx.fill(); dirty = true; });
      cv.addEventListener('pointermove', e => { if (!down) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; });
      cv.addEventListener('pointerup', () => { down = false; });
      host.addEventListener('click', e => {
        if (e.target.closest('[data-clear]')) { ctx.clearRect(0, 0, cv.width, cv.height); dirty = false; }
        const ink = e.target.closest('[data-ink]');
        if (ink) { ctx.strokeStyle = ink.dataset.ink; $$('[data-ink]', host).forEach(b => b.classList.toggle('on', b === ink)); }
      });
    });
  }

  // Mensaje propio en «Yo ahora»: se suma al estado elegido (o va solo, con 💬)
  function setMyText(text) {
    text = String(text || '').trim().slice(0, 60);
    const cur = (S().statuses || {})[me] || {};
    const status = cur.status && cur.status !== 'msg' ? cur.status : text ? 'msg' : '';
    FC.merge('statuses', { [me]: { status, text, ts: Date.now() } });
    FC.play('pop'); toast(text ? 'Puesto: «' + text + '» 💬' : 'Mensaje quitado');
  }

  const spw = { open: false };
  FC.on('tv', () => { if (tab === 'mas' && sub.mas === 'tele') schedule(true); });
  FC.on('speaker', () => { if (tab === 'mas' && sub.mas === 'sonidos') schedule(true); const sp = FC.speaker || {}; if (sp.connected && spw.waiting) { spw.waiting = false; spw.open = false; toast('¡Altavoz conectado! 🔊 Escucha…'); setTimeout(() => FC.act('soundTest', { name: 'arrive' }), 1200); } });

  // ---------------------------------------------------------------- foto de perfil: elegir, encuadrar y guardar pequeña
  function pickPhoto(id, after, col = 'members') {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => cropSheet(img, id, col, () => { URL.revokeObjectURL(url); if (after) { setTimeout(after, 150); setTimeout(after, 700); } });
      img.onerror = () => { URL.revokeObjectURL(url); toast('No se pudo abrir esa imagen 😕', 'bad'); };
      img.src = url;
    };
    inp.click();
  }
  function cropSheet(img, id, col, done) {
    const m = FC.person(id); if (!m) return;
    const N = 600, w = img.naturalWidth, h = img.naturalHeight, base = Math.max(N / w, N / h);
    let z = 1, ox = 0, oy = 0;
    sheet(html`<h2>Encuadra tu foto</h2><p class="muted" style="margin:0">Arrastra para moverla y usa el deslizador (o pellizca) para acercar.</p>
      <div class="crop" style="--c:${safeColor(m.color)}"><canvas width="${N}" height="${N}"></canvas></div>
      <label class="field">🔍 Zoom<input type="range" min="1" max="5" step="0.01" value="1" data-zoom></label>
      <button type="button" class="btn glass press primary block" data-crop="save">✅ Guardar foto</button>
      <button type="button" class="btn glass press block" data-close>Cancelar</button>`, null, (host, close) => {
      const cv = $('canvas', host), ctx = cv.getContext('2d'), zr = $('[data-zoom]', host);
      const clamp = () => { const s = base * z, mx = Math.max(0, (w * s - N) / 2), my = Math.max(0, (h * s - N) / 2); ox = Math.max(-mx, Math.min(mx, ox)); oy = Math.max(-my, Math.min(my, oy)); };
      const draw = () => { clamp(); const s = base * z; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, N, N); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, N / 2 - w * s / 2 + ox, N / 2 - h * s / 2 + oy, w * s, h * s); };
      draw();
      const pts = new Map(); let pinch = 0, pz = 1;
      cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); pz = z; } });
      cv.addEventListener('pointermove', e => {
        const p = pts.get(e.pointerId); if (!p) return;
        const k = N / cv.clientWidth;
        if (pts.size === 1) { ox += (e.clientX - p[0]) * k; oy += (e.clientY - p[1]) * k; }
        pts.set(e.pointerId, [e.clientX, e.clientY]);
        if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()]; z = Math.max(1, Math.min(5, pz * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch)); zr.value = z; }
        draw();
      });
      const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      cv.addEventListener('wheel', e => { e.preventDefault(); z = Math.max(1, Math.min(5, z * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); zr.value = z; draw(); }, { passive: false });
      zr.oninput = () => { z = +zr.value; draw(); };
      $('[data-crop]', host).onclick = () => {
        const out = document.createElement('canvas'); out.width = out.height = 192;
        const o = out.getContext('2d'); o.imageSmoothingQuality = 'high'; o.drawImage(cv, 0, 0, 192, 192);
        const photo = out.toDataURL('image/jpeg', 0.85);
        FC.update(col || 'members', id, { photo }); FC.play('success'); toast('¡Foto puesta! 📸');
        close(); done && done();
      };
    });
  }

  // ---------------------------------------------------------------- mi perfil (botón del avatar)
  const firstLetter = m => (m.name || '').normalize('NFD').replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase();
  function profileSheet() {
    const m = meM(); if (!m) return;
    const cur0 = () => mem(m.id) || m;
    const draw = host => {
      const st = S(), cur = mem(m.id) || m, map = FC.initialsMap(st);
      const mine = Object.keys(map).find(k => map[k] === cur.id) || '';
      const own = (cur.initial || firstLetter(cur)).toUpperCase();
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
      const owner = L => (st.members || []).find(x => x.id !== cur.id && ((x.initial || firstLetter(x)).toUpperCase() === L));
      $('.prof-body', host).innerHTML = html`
        <div class="prof-head"><button type="button" class="prof-av press" data-prof="photo" title="Cambiar la foto">${avatar(cur, 'lg')}<span class="prof-cam">📷</span></button><div class="grow"><h2 style="margin:0">${cur.name}</h2><small class="muted">Este móvil es de ${cur.name}</small>
          <div class="row" style="margin-top:.4rem;gap:.4rem"><button type="button" class="btn sm glass press" data-prof="photo">📷 ${okPhoto(cur.photo) ? 'Cambiar foto' : 'Poner foto'}</button>${okPhoto(cur.photo) ? html`<button type="button" class="btn sm glass press" data-prof="nophoto">Quitar</button>` : ''}</div></div></div>
        <div class="tag">👋 Cuando llego a casa me dice</div>
        <div class="mchips">${[['m', '👦 «Bienvenido»'], ['f', '👧 «Bienvenida»'], ['', '🙂 «Bienvenido/a»']].map(([k, l]) => html`<button type="button" class="mchip-b press ${(cur.gender || '') === k ? 'on' : ''}" data-gender="${k}">${l}</button>`)}</div>
        <div class="tag">🔤 Mi inicial en los calendarios</div>
        <div class="ini-now ${mine ? '' : 'bad'}"><b>${mine || own}</b><span>${mine ? html`Un evento «<b>${mine}-Dentista</b>» será tuyo y se verá como «Dentista»` : html`La «${own}» la comparte ${(owner(own) || {}).name || 'otra persona'}: elige otra para que funcione`}</span></div>
        <div class="ini-grid">${letters.map(L => { const o = owner(L), on = L === own; return html`<button type="button" class="ini ${on ? 'on' : ''} ${o ? 'taken' : ''}" data-ini="${L}" title="${o ? 'La usa ' + o.name : ''}">${L}${o ? html`<i>${o.emoji}</i>` : ''}</button>`; })}</div>
        ${cur.initial ? html`<button type="button" class="btn sm glass press" data-ini="">Volver a la primera letra de mi nombre (${firstLetter(cur)})</button>` : ''}
        <button type="button" class="btn glass press block" data-prof="pin">${cur.locked ? '🔒 PIN del perfil: activado (cambiar o quitar)' : '🔓 Poner PIN a mi perfil'}</button>
        <button type="button" class="btn glass press block" data-prof="edit">✏️ Editar mi perfil (nombre, emoji, color, cumpleaños)</button>
        <button type="button" class="btn glass press block" data-prof="switch">🔄 Cambiar de persona</button>
        <button type="button" class="btn glass press block" data-close>Cerrar</button>`.s;
    };
    sheet(html`<div class="prof-body col"></div>`, null, (host, close) => {
      draw(host);
      host.addEventListener('click', e => {
        const g = e.target.closest('[data-gender]');
        if (g) { FC.update('members', m.id, { gender: g.dataset.gender }); FC.play('pop'); setTimeout(() => draw(host), 120); toast(`Te dirá «¡${FC.welcomeWord([{ gender: g.dataset.gender }])}, ${cur0().name}!» 👋`); return; }
        const b = e.target.closest('[data-ini],[data-prof]'); if (!b) return;
        if (b.dataset.prof === 'edit') { close(); memberSheet(mem(m.id)); return; }
        if (b.dataset.prof === 'pin') { profilePinSheet(mem(m.id), () => draw(host)); return; }
        if (b.dataset.prof === 'photo') { pickPhoto(m.id, () => draw(host)); return; }
        if (b.dataset.prof === 'nophoto') { FC.update('members', m.id, { photo: '' }); toast('Foto quitada'); setTimeout(() => draw(host), 120); return; }
        if (b.dataset.prof === 'switch') { close(); me = ''; localStorage.removeItem('fc_me'); render(); return; }
        const L = b.dataset.ini;
        if (L && b.classList.contains('taken') && !confirm(`La «${L}» ya la usa ${b.title.replace('La usa ', '')}. Si la eliges, esa letra no asignará a nadie hasta que uno de los dos cambie. ¿Seguir?`)) return;
        FC.update('members', m.id, { initial: L && L !== firstLetter(mem(m.id)) ? L : '' });
        FC.play('pop');
        setTimeout(() => draw(host), 120);
        toast(L ? `Tu inicial ahora es «${L}» ✨` : 'Usando la primera letra de tu nombre');
      });
    });
  }

  // Aviso si la inicial de esta persona choca con la de otra
  function iniWarn(m) {
    if (!m || !m.id) return '';
    const map = FC.initialsMap(S());
    const mine = (m.initial || (m.name || '').normalize('NFD').replace(/[^A-Za-z]/g, '').charAt(0)).toUpperCase();
    if (!mine || map[mine] === m.id) return '';
    const others = (S().members || []).filter(x => x.id !== m.id && (x.initial || x.name.normalize('NFD').replace(/[^A-Za-z]/g, '').charAt(0)).toUpperCase() === mine).map(x => x.name);
    return html`<div class="pwarn">⚠️ La «${mine}» también es de ${others.join(' y ')}: ponle otra letra a alguno para que «${mine}-…» funcione.</div>`;
  }

  function guestSheet(g) {
    const isNew = !g;
    g = g || { name: '', emoji: '👵', color: '#c9a7ff', gender: '', note: '' };
    const EMO = ['👵', '👴', '🧓', '👩', '👨', '🧑‍🍼', '👩‍🦳', '👨‍🦳', '🧑', '🐶', '🙂', '⭐'];
    sheet(html`<h2>${isNew ? 'Nuevo invitado' : 'Editar ' + g.name}</h2><form class="col">
      ${isNew ? '' : html`<div class="row" style="gap:.6rem;align-items:center">${avatar(g, 'lg')}<button type="button" class="btn sm glass press" data-gphoto="1">📷 ${okPhoto(g.photo) ? 'Cambiar foto' : 'Poner foto de perfil'}</button>${okPhoto(g.photo) ? html`<button type="button" class="btn sm glass press" data-gnophoto="1">Quitar</button>` : ''}</div>`}
      <input name="name" type="text" value="${g.name}" placeholder="Nombre (ej: Abuela Carmen)" required maxlength="24">
      <div class="emojis">${EMO.map(e => html`<button type="button" class="${g.emoji === e ? 'on' : ''}" data-emo="${e}">${e}</button>`)}</div><input name="emoji" type="text" value="${g.emoji}" maxlength="4">
      <label class="field">Color<input name="color" type="color" value="${g.color}" style="height:3rem;padding:.3rem"></label>
      <div class="tag">Saludo</div><div class="mchips">${[['m', '«Bienvenido»'], ['f', '«Bienvenida»'], ['', '«Bienvenido/a»']].map(([k, l]) => html`<label class="mchip"><input type="radio" name="gender" value="${k}" ${(g.gender || '') === k ? 'checked' : ''}><span>${l}</span></label>`)}</div>
      <label class="field">Nota<input name="note" type="text" value="${g.note || ''}" placeholder="Viene los martes y jueves" maxlength="60"></label>
      <button class="btn glass press primary block">${isNew ? 'Añadir' : 'Guardar'}</button>
      ${isNew ? '' : html`<button type="button" class="btn glass press block" data-gdetect="1">📡 Detectar su móvil</button><button type="button" class="btn glass press danger block" data-gdel="1">Eliminar invitado</button>`}
      <button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    fd => {
      const item = { name: fd.get('name').trim(), emoji: fd.get('emoji').trim() || '🙂', color: fd.get('color'), gender: ['m', 'f'].includes(fd.get('gender')) ? fd.get('gender') : '', note: (fd.get('note') || '').trim() };
      if (isNew) { FC.add('guests', item); toast(`${item.emoji} ${item.name} añadido. Ahora detecta su móvil en «¿Quién está en casa?»`); }
      else FC.update('guests', g.id, item);
    },
    (host, close) => {
      host.addEventListener('click', e => {
        const b = e.target.closest('[data-emo]'); if (b) { $('[name=emoji]', host).value = b.dataset.emo; $$('[data-emo]', host).forEach(x => x.classList.toggle('on', x === b)); }
        if (e.target.closest('[data-gdel]') && confirm(`¿Eliminar a ${g.name}?`)) { const devs = ((S().settings.presence || {}).devices || []).filter(d => d.member === g.id); devs.forEach(d => FC.act('presenceRemove', { id: d.id })); FC.remove('guests', g.id); close(); }
        if (e.target.closest('[data-gphoto]')) { close(); pickPhoto(g.id, null, 'guests'); return; }
        if (e.target.closest('[data-gnophoto]')) { FC.update('guests', g.id, { photo: '' }); toast('Foto quitada'); close(); return; }
        if (e.target.closest('[data-gdetect]')) { close(); tab = 'mas'; sub.mas = 'presencia'; render(); }
      });
    });
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-editguest]'); if (!b) return; guestSheet(b.dataset.editguest ? FC.guest(b.dataset.editguest) : null); });

  function memberSheet(m) {
    const isNew = !m;
    m = m || { name: '', emoji: '🙂', color: ['#ff6b9a', '#4fc3f7', '#ffd166', '#5cf2a5', '#c9a7ff', '#ffa94d'][(S().members || []).length % 6], birthday: '' };
    const EMO = ['🙂', '😎', '🌸', '🚀', '🦖', '🦄', '🐱', '🐶', '⚽', '🎸', '🌈', '👑', '🦊', '🐼', '🍓', '⭐', '👵', '👴', '🧒', '👶'];
    sheet(html`<h2>${isNew ? 'Nueva persona' : 'Editar ' + m.name}</h2><form class="col">
      <input name="name" type="text" value="${m.name}" placeholder="Nombre" required maxlength="20">
      ${isNew ? '' : html`<div class="row" style="gap:.6rem;align-items:center">${avatar(m, 'lg')}<button type="button" class="btn sm glass press" data-mphoto="1">📷 ${okPhoto(m.photo) ? 'Cambiar foto' : 'Poner foto de perfil'}</button>${okPhoto(m.photo) ? html`<button type="button" class="btn sm glass press" data-mnophoto="1">Quitar</button>` : ''}</div>`}
      <div class="tag">Emoji${isNew ? '' : ' (se ve si no hay foto)'}</div><div class="emojis">${EMO.map(e => html`<button type="button" class="${m.emoji === e ? 'on' : ''}" data-emo="${e}">${e}</button>`)}</div><input name="emoji" type="text" value="${m.emoji}" maxlength="4">
      <label class="field">Color<input name="color" type="color" value="${m.color}" style="height:3rem;padding:.3rem"></label>
      <label class="field">Cumpleaños (fecha de nacimiento)<input name="birthday" type="date" value="${m.birthday || ''}"></label>
      <div class="tag">Saludo</div><div class="mchips">${[['m', '👦 Chico · «Bienvenido»'], ['f', '👧 Chica · «Bienvenida»'], ['', '🙂 Sin decir · «Bienvenido/a»']].map(([k, l]) => html`<label class="mchip"><input type="radio" name="gender" value="${k}" ${(m.gender || '') === k ? 'checked' : ''}><span>${l}</span></label>`)}</div>
      <label class="field">Inicial en los calendarios<input name="initial" type="text" value="${m.initial || ''}" placeholder="${(m.name || '?').charAt(0).toUpperCase()} (la primera letra del nombre)" maxlength="1" autocapitalize="characters" style="text-transform:uppercase"></label>
      <small class="muted">Un evento llamado «${(m.initial || m.name || 'A').charAt(0).toUpperCase()}-Dentista» se asigna a ${m.name || 'esta persona'} y se ve como «Dentista». Cambia la letra si dos personas empiezan igual.</small>
      ${iniWarn(m)}
      <button class="btn glass press primary block">${isNew ? 'Añadir' : 'Guardar'}</button>
      ${isNew ? '' : html`<button type="button" class="btn glass press danger block" data-delm="1">Eliminar persona</button>`}
      <button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    fd => {
      const ini = (fd.get('initial') || '').trim().toUpperCase().charAt(0);
      const item = { name: fd.get('name').trim(), emoji: fd.get('emoji').trim() || '🙂', color: fd.get('color'), birthday: fd.get('birthday'), initial: /[A-ZÁÉÍÓÚÑ]/.test(ini) ? ini : '', gender: ['m', 'f'].includes(fd.get('gender')) ? fd.get('gender') : '' };
      if (isNew) {
        const id = FC.uid(); FC.add('members', Object.assign({ id }, item));
        if (!me || !meM()) { me = id; localStorage.setItem('fc_me', id); }
      } else FC.update('members', m.id, item);
    },
    (host, close) => {
      host.addEventListener('click', e => { const b = e.target.closest('[data-emo]'); if (b) { $('[name=emoji]', host).value = b.dataset.emo; $$('[data-emo]', host).forEach(x => x.classList.toggle('on', x === b)); } });
      const ph = $('[data-mphoto]', host); if (ph) ph.onclick = () => { close(); pickPhoto(m.id); };
      const nph = $('[data-mnophoto]', host); if (nph) nph.onclick = () => { FC.update('members', m.id, { photo: '' }); toast('Foto quitada'); close(); };
      const d = $('[data-delm]', host);
      if (d) d.onclick = () => { if (confirm(`¿Eliminar a ${m.name}?`)) { FC.remove('members', m.id); close(); } };
    });
  }

  function choreSheet(c) {
    const isNew = !c;
    c = c || { title: '', emoji: '🧹', memberId: '', points: 5, freq: 'daily' };
    sheet(html`<h2>${isNew ? 'Nueva tarea' : 'Editar tarea'}</h2><form class="col">
      <div class="row"><input name="emoji" type="text" value="${c.emoji}" maxlength="4" style="width:4rem;text-align:center"><input name="title" type="text" value="${c.title}" placeholder="Ej: Regar las plantas" required></div>
      <div class="tag">¿Quién?</div><div class="mchips"><label class="mchip"><input type="radio" name="memberId" value="" ${c.memberId ? '' : 'checked'}><span>🙋 Cualquiera</span></label>${(S().members || []).map(m => html`<label class="mchip" style="--c:${safeColor(m.color)}"><input type="radio" name="memberId" value="${m.id}" ${c.memberId === m.id ? 'checked' : ''}><span>${m.emoji} ${m.name}</span></label>`)}</div>
      <div class="grid2"><label class="field">Estrellas<input name="points" type="number" min="0" max="100" value="${c.points}"></label>
      <label class="field">Frecuencia<select name="freq">${[['daily', 'Diaria'], ['weekly', 'Semanal'], ['once', 'Una vez']].map(([k, l]) => html`<option value="${k}" ${c.freq === k ? 'selected' : ''}>${l}</option>`)}</select></label></div>
      <button class="btn glass press primary block">Guardar</button><button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    fd => {
      const item = { title: fd.get('title').trim(), emoji: fd.get('emoji').trim(), memberId: fd.get('memberId'), points: +fd.get('points') || 0, freq: fd.get('freq') };
      if (isNew) FC.add('chores', Object.assign(item, { lastDone: '', doneBy: '' })); else FC.update('chores', c.id, item);
    });
  }

  function routineSheet(r) {
    const isNew = !r;
    r = r || { name: '', emoji: '☀️', memberId: me, steps: [] };
    sheet(html`<h2>${isNew ? 'Nueva rutina' : 'Editar rutina'}</h2><form class="col">
      <div class="row"><input name="emoji" type="text" value="${r.emoji}" maxlength="4" style="width:4rem;text-align:center"><input name="name" type="text" value="${r.name}" placeholder="Ej: Rutina de noche" required></div>
      <div class="tag">¿De quién?</div>${memberChips('memberId', [r.memberId], 'radio')}
      <label class="field">Pasos (uno por línea, puedes empezar con un emoji)<textarea name="steps" rows="6" placeholder="🪥 Lavarse los dientes&#10;📖 Leer un cuento">${r.steps.map(s => (s.emoji ? s.emoji + ' ' : '') + s.text).join('\n')}</textarea></label>
      <small class="muted">Al completar todos los pasos se ganan 10 ⭐</small>
      <button class="btn glass press primary block">Guardar</button>${isNew ? '' : html`<button type="button" class="btn glass press danger block" data-delr="1">Eliminar</button>`}<button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    fd => {
      const old = r.steps || [];
      const steps = fd.get('steps').split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => {
        const m = l.match(/^(\p{Extended_Pictographic}[\u{FE0F}\u{200D}\p{Extended_Pictographic}]*)\s*(.*)$/u);
        const emoji = m ? m[1] : '', text = m ? m[2] : l;
        const prev = old.find(s => s.text === text);
        return { id: prev ? prev.id : FC.uid(), emoji, text };
      });
      const item = { name: fd.get('name').trim(), emoji: fd.get('emoji').trim(), memberId: fd.get('memberId') || '', steps };
      if (isNew) FC.add('routines', Object.assign(item, { progress: {} })); else FC.update('routines', r.id, Object.assign(item, { steps: null })) && FC.update('routines', r.id, { steps });
    },
    (host, close) => { const d = $('[data-delr]', host); if (d) d.onclick = () => { if (confirm('¿Eliminar la rutina?')) { FC.remove('routines', r.id); close(); } }; });
  }

  // ------------------------------------------------------------------ eventos de la interfaz
  document.addEventListener('submit', e => {
    const f = e.target.closest('[data-form]'); if (!f) return;
    e.preventDefault();
    const fd = new FormData(f), kind = f.dataset.form;
    if (kind === 'shop') {
      let text = (fd.get('text') || '').trim(); if (!text) return;
      let qty = ''; const m = text.match(/^(\d+[.,]?\d*\s*(?:kg|g|l|ml|uds?|paquetes?|botes?|latas?)?)\s+(.+)$/i);
      if (m) { qty = m[1]; text = m[2]; }
      const cat = $('#shop-cat') ? $('#shop-cat').value : 'otros';
      localStorage.setItem('fc_cat', cat);
      FC.add('shopping', { text: cap(text), qty, cat, done: false, by: me });
      f.reset(); f.querySelector('input').focus();
    } else if (kind === 'grat') {
      const text = (fd.get('text') || '').trim(); if (!text) return;
      FC.add('gratitude', { text, author: me }); f.reset(); FC.play('pop');
    } else if (kind === 'countdown') {
      FC.add('countdowns', { title: fd.get('title').trim(), date: fd.get('date'), emoji: fd.get('emoji').trim() }); f.reset();
    } else if (kind === 'capsule') {
      if (fd.get('openDate') <= ymd(new Date())) return toast('Elige una fecha futura 🔮');
      FC.add('capsules', { message: fd.get('message').trim(), openDate: fd.get('openDate'), author: me }); f.reset(); toast('Cápsula sellada hasta el ' + fd.get('openDate') + ' 🔒');
    } else if (kind === 'tvhost') {
      FC.act('tvSet', { patch: { host: fd.get('host').trim() } }); toast('Guardado');
    } else if (kind === 'tvip') {
      FC.act('tvPair', { ip: fd.get('ip').trim() });
    } else if (kind === 'mystatus') {
      setMyText(fd.get('text')); if (document.activeElement) document.activeElement.blur();
    } else if (kind === 'gcal') {
      gc.busy = true; gc.err = ''; render();
      postJ('/api/gcal/connect', { url: fd.get('url').trim() }).then(r => { FC.play('success'); toast(`¡Conectado! ${r.calendars.length} calendarios de Google 🟦`); })
        .catch(async e => { gc.err = e.message; }).finally(() => { gc.busy = false; render(); });
      return;
    } else if (kind === 'pwmanual') {
      const mac = fd.get('mac').trim().toUpperCase().replace(/-/g, ':');
      if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) return toast('Escríbela así: A4:C3:F0:12:34:56', 'warn');
      pw.pick = { mac, name: '' }; pw.step = 3; render(); wzTop();
    } else if (kind === 'pwsave') {
      FC.act('presenceAdd', { mac: pw.pick.mac, label: (fd.get('label') || '').trim() || 'Móvil', member: pw.member });
      pw.step = 0; FC.play('success'); toast('Móvil vinculado. Comprobando si responde… 📡'); render();
    } else if (kind === 'feed') {
      const cur = S().settings.icsFeeds || [], name = fd.get('name').trim(), url = fd.get('url').trim();
      const same = cur.find(x => icsKey(x.url) === icsKey(url));
      if (same) { FC.play('pop'); return toast(`Ese calendario ya está añadido como «${same.name}» 📥`, 'warn'); }
      const sameName = cur.find(x => x.name.trim().toLowerCase() === name.toLowerCase());
      if (sameName && !confirm(`Ya hay un calendario llamado «${sameName.name}» con otra dirección. ¿Añadirlo igualmente?`)) return;
      const feeds = cur.concat([{ id: FC.uid(), name, url, memberId: fd.get('memberId'), type: fd.get('ftype') || 'evento' }]);
      FC.merge('settings', { icsFeeds: feeds }); f.reset(); toast('Calendario añadido, sincronizando…');
    } else if (kind === 'geo') {
      const q = (fd.get('q') || '').trim(); if (!q) return;
      api('/api/geocode?q=' + encodeURIComponent(q)).then(r => {
        const res = (r.results || []);
        $('#geo-res').innerHTML = res.length ? html`${res.map(x => html`<button type="button" class="btn glass press" data-geo="${JSON.stringify({ name: x.name, lat: x.latitude, lon: x.longitude })}">${x.name}, ${x.admin1 || ''} ${x.country_code || ''}</button>`)}`.s : '<div class="empty">Sin resultados</div>';
      }).catch(() => toast('No se pudo buscar (¿hay Internet en la Pi?)'));
    }
  });

  // Móviles emparejados y registro de accesos
  const secu = { at: 0, loading: false, data: null, filter: 'all' };
  const LOGT = {
    paired: ['🆕', 'Móvil nuevo emparejado con el PIN'], handoff: ['📲', 'Móvil activado para usarlo fuera'],
    'pin-fail': ['❌', 'PIN incorrecto'], 'handoff-fail': ['❌', 'Enlace de activación no válido'], locked: ['⛔', 'Bloqueado por demasiados intentos'],
    'outside-refused': ['🚫', 'Intento de emparejar desde fuera (rechazado)'], 'outside-connect': ['🌍', 'Mando usado desde fuera'],
    revoked: ['✂️', 'Móvil desconectado'], 'revoked-all': ['✂️', 'Todos los móviles desconectados']
  };
  function loadSecurity() {
    secu.loading = true; secu.at = Date.now();
    api('/api/devices').then(d => { secu.data = d; }).catch(() => {})
      .finally(() => { secu.loading = false; if (tab === 'mas' && sub.mas === 'seguridad') render(); });
  }
  function deviceName(ua) {
    ua = String(ua || ''); if (!ua) return 'Dispositivo desconocido';
    const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? ((ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/) || [])[1] || 'Android').trim()
      : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'Otro';
    const br = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /EdgA?\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : /curl|python|bot|spider|crawl/i.test(ua) ? 'robot' : 'navegador';
    return os + ' · ' + br;
  }
  const deviceIcon = ua => /iPhone|Android.*Mobile|Mobile/.test(ua || '') ? '📱' : /iPad|Tablet|Android/.test(ua || '') ? '📲' : '💻';
  const fmtDate = ts => ts ? new Date(ts).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  // El servidor apunta quién usa cada móvil para que la lista sea fácil de leer
  let reportedMe = '';
  function reportMe() { if (me && me !== reportedMe && meM()) { reportedMe = me; api('/api/devices/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member: me }) }).catch(e => { reportedMe = ''; if (/PIN/.test(e.message)) { const id = me; me = ''; localStorage.removeItem('fc_me'); render(); chooseMe(id); } }); } }
  // Elegir perfil: si tiene PIN, se pide
  function askPin(title, sub, cb) {
    sheet(html`<h2>${title}</h2>${sub ? html`<p class="muted" style="margin:0">${sub}</p>` : ''}<form class="col"><input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" placeholder="PIN" class="pin-in" required>
      <div class="pin-err pwarn hidden"></div><button class="btn glass press primary block">Aceptar</button><button type="button" class="btn glass press block" data-close>Cancelar</button></form>`,
    (fd, form, host) => { const err = $('.pin-err', host); cb(String(fd.get('pin') || '').trim(), msg => { err.textContent = '⚠️ ' + msg; err.classList.remove('hidden'); const i = $('[name=pin]', host); i.value = ''; i.focus(); }, () => host.remove()); return false; });
  }
  function chooseMe(id) {
    const m = mem(id); if (!m) return;
    const go = () => { me = id; reportedMe = ''; localStorage.setItem('fc_me', me); render(); };
    if (!m.locked || id === me) return go();
    askPin(`🔒 Perfil de ${m.name}`, 'Escribe el PIN de este perfil.', (pin, bad, close) => {
      api('/api/profile/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member: id, pin }) })
        .then(() => { close(); go(); toast(`Hola, ${m.name} 👋`); }).catch(e => bad(e.message));
    });
  }
  function profilePinSheet(m, after) {
    const has = !!m.locked;
    const set = (old) => askPin(has ? '🔒 PIN nuevo' : '🔒 Poner PIN a mi perfil', 'De 4 a 8 números. Se pedirá al elegir tu perfil en cualquier móvil.', (pin, bad, close) => {
      if (!/^\d{4,8}$/.test(pin)) return bad('Tienen que ser de 4 a 8 números');
      api('/api/profile/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member: m.id, pin, old }) })
        .then(() => { close(); toast('PIN guardado 🔒'); after && setTimeout(after, 200); }).catch(e => bad(e.message));
    });
    if (!has) return set('');
    sheet(html`<h2>🔒 PIN de tu perfil</h2><p class="muted" style="margin:0">Tu perfil tiene PIN. ¿Qué quieres hacer?</p>
      <button class="btn glass press block" data-pp="change">✏️ Cambiar el PIN</button><button class="btn glass press danger block" data-pp="remove">🔓 Quitar el PIN</button><button class="btn glass press block" data-close>Cancelar</button>`, null, (host, close) => {
      host.addEventListener('click', e => {
        const b = e.target.closest('[data-pp]'); if (!b) return; close();
        askPin('PIN actual', '¿Lo has olvidado? Sirve también el PIN de la familia (el de la pantalla).', (old, bad, close2) => {
          if (b.dataset.pp === 'change') { close2(); return set(old); }
          api('/api/profile/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member: m.id, old, remove: true }) })
            .then(() => { close2(); toast('PIN quitado 🔓'); after && setTimeout(after, 200); }).catch(e => bad(e.message));
        });
      });
    });
  }
  FC.on('revoked', () => { localStorage.removeItem('fc_token'); FC.token = ''; location.reload(); });

  // Carpeta de fotos del USB
  const pf = { at: 0, loading: false, status: null, candidates: [] };
  let photoLimit = 60;
  function loadPhotoFolder() {
    pf.loading = true; pf.at = Date.now();
    api('/api/photofolder').then(r => { pf.status = r.status; pf.candidates = r.candidates || []; })
      .catch(() => {}).finally(() => { pf.loading = false; if (tab === 'mas' && sub.mas === 'fotos') render(); });
  }
  FC.on('photofolder', m => { pf.status = m.status; pf.at = Date.now(); if (tab === 'mas' && sub.mas === 'fotos') render(); });

  // ---------------------------------------------------------------- asistente para vincular un móvil por Bluetooth
  const pw = { step: 0, member: '', os: /iPhone|iPad/.test(navigator.userAgent) ? 'ios' : 'android', pick: null, manual: false };
  function wizard(st, p) {
    const dots = html`<div class="wz-dots">${[1, 2, 3].map(i => html`<i class="${pw.step >= i ? 'on' : ''}"></i>`)}</div>`;
    const head = (t) => html`<header><h2>${t}</h2><button class="btn sm glass press" data-act="pw-cancel">Cancelar</button></header>${dots}`;
    if (pw.step === 1) return html`<section class="sec glass wz">${head('1 · ¿De quién es el móvil?')}
      <div class="wz-people">${(st.members || []).map(m => html`<button class="wz-person press" style="--c:${safeColor(m.color)}" data-pwmember="${m.id}">${avatar(m)}<b>${m.name}</b></button>`)}${(st.guests || []).map(m => html`<button class="wz-person press" style="--c:${safeColor(m.color)}" data-pwmember="${m.id}">${avatar(m)}<b>${m.name}</b><small>invitado</small></button>`)}</div></section>`;
    if (pw.step === 2) {
      const scanning = p.scanning, found = (p.lastScan || []).filter(d => !d.known);
      return html`<section class="sec glass wz">${head('2 · Busca el móvil de ' + (FC.person(pw.member) || {}).name)}
        <div class="seg"><button class="${pw.os === 'ios' ? 'on' : ''}" data-pwos="ios"> iPhone</button><button class="${pw.os === 'android' ? 'on' : ''}" data-pwos="android">🤖 Android</button></div>
        <ol class="steps">${pw.os === 'ios'
          ? html`<li>Abre <b>Ajustes → Bluetooth</b> y déjalo encendido</li><li><b>Quédate en esa pantalla</b> (así el iPhone se deja ver)</li><li>Pulsa «Buscar» aquí abajo</li>`
          : html`<li>Abre <b>Ajustes → Dispositivos conectados → Vincular nuevo dispositivo</b></li><li><b>Quédate en esa pantalla</b> (así el móvil se deja ver)</li><li>Pulsa «Buscar» aquí abajo</li>`}</ol>
        <div class="radar ${scanning ? 'on' : ''}"><i></i><i></i><i></i><span>${scanning ? '📡' : '📱'}</span>
          ${found.slice(0, 6).map((d, i) => html`<em class="blip" style="--a:${i * 61 + 20}deg;--r:${2.4 + (i % 3) * 1.3}rem"></em>`)}</div>
        <button class="btn glass press primary block" data-act="pw-scan" ${scanning ? 'disabled' : ''}>${scanning ? 'Buscando… (unos 20 segundos)' : found.length ? '🔄 Buscar otra vez' : '🔍 Buscar'}</button>
        ${found.length ? html`<div class="tag">Toca tu móvil</div>${found.map(d => html`<button class="item wz-found press ${d.phone ? 'phone' : ''}" data-pwpick="${d.mac}|${d.name}"><span class="dev-ic">${d.phone ? '📱' : '🔹'}</span><span class="grow"><span class="t">${d.name || 'Sin nombre'}</span><br><small class="muted">${d.mac}</small></span><span>›</span></button>`)}`
          : !scanning && p.lastScan && pw.searched ? html`<p class="muted" style="margin:0">No he encontrado ningún móvil. Comprueba que sigues en la pantalla de Bluetooth y vuelve a buscar.</p>` : ''}
        <details class="wz-manual"><summary>¿No aparece? Escribe su dirección Bluetooth</summary>
          <p class="muted">${pw.os === 'ios' ? html`En el iPhone: <b>Ajustes → General → Información → Bluetooth</b>.` : html`En Android: <b>Ajustes → Información del teléfono → Estado → Dirección Bluetooth</b>.`}</p>
          <form class="quick-add" data-form="pwmanual"><input name="mac" placeholder="A4:C3:F0:12:34:56" autocapitalize="characters" autocomplete="off" required><button class="btn glass press">OK</button></form></details></section>`;
    }
    if (pw.step === 3) return html`<section class="sec glass wz">${head('3 · ¡Casi listo!')}
      <div class="wz-done"><div class="wz-big">📱✨</div><p>Vas a vincular <b>${pw.pick.name || pw.pick.mac}</b> a <b>${(FC.person(pw.member) || {}).name}</b>.</p></div>
      <form class="col" data-form="pwsave"><label class="field">Nombre para reconocerlo<input name="label" value="${pw.pick.name || 'Móvil'}" maxlength="40"></label>
      <button class="btn glass press primary block">✅ Vincular</button></form>
      <small class="muted">Ya puedes salir de la pantalla de Bluetooth del móvil: basta con tener el Bluetooth encendido.</small></section>`;
    return '';
  }
  FC.on('presence', () => { if (tab === 'mas' && sub.mas === 'presencia') render(); });
  const wzTop = () => requestAnimationFrame(() => { const w = $('.wz'); if (w) w.scrollIntoView({ block: 'start', behavior: 'smooth' }); });

  // ---------------------------------------------------------------- avisos push
  const pushSt = { checked: false, on: false, perm: 'default', prefs: null, busy: false, key: null };
  const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  const swReady = () => navigator.serviceWorker.register('/remote/sw.js', { scope: '/remote/' }).then(() => navigator.serviceWorker.ready);
  async function currentSub() { const reg = await swReady(); return reg.pushManager.getSubscription(); }
  const postJ = (url, body) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  async function checkPush() {
    pushSt.checked = true;
    if (!isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
      pushSt.perm = Notification.permission;
      const ps = await currentSub();
      const r = await postJ('/api/push/status', { endpoint: ps ? ps.endpoint : '' });
      pushSt.key = r.key; pushSt.on = !!(ps && r.subscribed && pushSt.perm === 'granted'); pushSt.prefs = r.prefs;
      if (ps && !r.subscribed && pushSt.perm === 'granted') await saveSub(ps); // p. ej. tras «Desconectar todos»
    } catch (e) { console.warn(e); }
    if (tab === 'mas' && sub.mas === 'avisos') render();
  }
  async function saveSub(subn) {
    await postJ('/api/push/subscribe', { sub: subn.toJSON(), prefs: pushSt.prefs });
    pushSt.on = true;
  }
  async function pushOn() {
    pushSt.busy = true; render();
    try {
      const perm = await Notification.requestPermission();
      pushSt.perm = perm;
      if (perm !== 'granted') { toast('Sin permiso no se pueden enviar avisos', 'warn'); return; }
      const reg = await swReady();
      if (!pushSt.key) pushSt.key = (await postJ('/api/push/status', {})).key;
      let s = await reg.pushManager.getSubscription();
      if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(pushSt.key) });
      await saveSub(s);
      FC.play('success'); toast('¡Avisos activados! 🔔'); FC.confetti && FC.confetti();
      postJ('/api/push/test').catch(() => {});
    } catch (e) { toast('No se pudieron activar: ' + e.message, 'warn'); }
    finally { pushSt.busy = false; render(); }
  }
  async function pushOff() {
    try { const s = await currentSub(); if (s) { await postJ('/api/push/unsubscribe', { endpoint: s.endpoint }); await s.unsubscribe(); } } catch (e) {}
    pushSt.on = false; toast('Avisos desactivados en este móvil'); render();
  }
  async function setPushPref(key, val) {
    const p = Object.assign({ types: {} }, pushSt.prefs || {});
    p.types = Object.assign({}, p.types);
    if (key.startsWith('type:')) p.types[key.slice(5)] = val; else p[key] = val;
    pushSt.prefs = p;
    try { const s = await currentSub(); if (s) await postJ('/api/push/prefs', { endpoint: s.endpoint, prefs: p }); } catch (e) { toast('No se pudo guardar', 'warn'); }
  }
  function setRule(spec, t) {
    const [id, field, arg] = spec.split('|');
    const st = S(), r = FC.notifyRule(st, id);
    if (field === 'on' || field === 'hourBefore') r[field] = t.checked;
    else if (field === 'time') r.time = t.value || '09:00';
    else if (field === 'day') { const d = +arg; r.days = (r.days || []).filter(x => x !== d); if (t.checked) r.days.push(d); r.days.sort((a, b) => b - a); }
    FC.merge('settings', { notifyRules: Object.assign({}, st.settings.notifyRules || {}, { [id]: r }) });
  }

  function api(url, opts = {}) {
    opts.headers = Object.assign({ Authorization: 'Bearer ' + FC.token }, opts.headers || {});
    return fetch(url, opts).then(async r => {
      if (!r.ok) { let m = String(r.status); try { const j = await r.json(); if (j && j.error) m = j.error; } catch (e) {} throw new Error(m); }
      return r.json();
    });
  }

  // Tocar el estado que ya tienes lo desmarca (un radio normal no deja)
  let stWasOn = null;
  document.addEventListener('pointerdown', e => {
    const inp = e.target.closest('label.mchip') && e.target.closest('label.mchip').querySelector('input[data-status]');
    stWasOn = inp && inp.checked && inp.dataset.status !== 'none' ? inp : null;
  }, true);
  document.addEventListener('click', e => {
    const inp = stWasOn; stWasOn = null;
    if (!inp || !e.target.closest('label.mchip') || !e.target.closest('label.mchip').contains(inp)) return;
    e.preventDefault(); inp.checked = false;
    FC.merge('statuses', { [me]: { status: '', text: '', ts: Date.now() } }); FC.play('pop'); toast('Sin estado');
  }, true);

  document.addEventListener('change', async e => {
    const t = e.target, d = t.dataset;
    if (d.set) { let v = t.value; if (d.num) v = +v; if (d.set === 'pin' && !/^\d{4,8}$/.test(v)) return toast('El PIN debe tener de 4 a 8 cifras'); FC.merge('settings', { [d.set]: v }); }
    else if (d.setbool) FC.merge('settings', { [d.setbool]: t.checked });
    else if (d.setwifi) FC.merge('settings', { wifi: { [d.setwifi]: t.value } });
    else if (d.calwho) { cal.member = t.value; render(); }
    else if (d.pushpref) setPushPref(d.pushpref, t.checked);
    else if (d.sndcfg) FC.merge('settings', { sounds: { [d.sndcfg]: d.bool ? t.checked : d.num ? +t.value : t.value } });
    else if (d.feedholi) FC.merge('settings', { icsFeeds: (S().settings.icsFeeds || []).map(f => f.id === d.feedholi ? Object.assign({}, f, { onlyHolidays: t.checked }) : f) });
    else if (d.welcomeopt) { localStorage.setItem(WEL_KEY, t.checked ? 'on' : 'off'); toast(t.checked ? 'Te saludaré al abrir 👋' : 'Entrarás directo al mando'); }
    else if (d.tvset) FC.act('tvSet', { patch: { [d.tvset]: d.tvset === 'autoOff' ? t.checked : t.value } });
    else if (d.sndev) FC.merge('settings', { sounds: { events: { [d.sndev]: t.checked } } });
    else if (d.spkauto) FC.act('speakerAuto', { on: t.checked });
    else if (d.pres) FC.merge('settings', { presence: { [d.pres]: d.bool ? t.checked : d.num ? +t.value : t.value } });
    else if (d.rule) setRule(d.rule, t);
    else if (d.localq) { localStorage.setItem('fc_q', t.value); Glass.setQuality(t.value); }
    else if (d.status === 'none') { FC.merge('statuses', { [me]: { status: '', text: '', ts: Date.now() } }); FC.play('pop'); toast('Sin estado'); }
    else if (d.status) { const cur = (S().statuses || {})[me] || {}; FC.merge('statuses', { [me]: { status: d.status, text: cur.text || '', ts: Date.now() } }); FC.play('pop'); }
    else if (d.meal) {
      const [date, slot] = d.meal.split('|');
      const ex = (S().meals || []).find(m => m.date === date && m.slot === slot);
      const text = t.value.trim();
      if (ex) text ? FC.update('meals', ex.id, { text }) : FC.remove('meals', ex.id);
      else if (text) FC.add('meals', { date, slot, text });
    }
    else if (d.upload) {
      const files = [...t.files];
      for (const [i, f] of files.entries()) {
        toast(`Subiendo foto ${i + 1}/${files.length}…`);
        try { await uploadPhoto(f); } catch (err) { toast('Error al subir ' + f.name, 'warn'); }
      }
      t.value = '';
    }
    else if (d.import) {
      const f = t.files[0]; if (!f) return;
      if (!confirm('¿Reemplazar todos los datos por la copia?')) return;
      try { await api('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: await f.text() }); toast('Copia restaurada ✅'); } catch (err) { toast('Copia no válida', 'warn'); }
    }
  });

  async function uploadPhoto(file) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const max = 1920, s = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    const data = c.toDataURL('image/jpeg', 0.85);
    const caption = prompt('Pie de foto (opcional):', '') || '';
    await api('/api/photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, caption, by: me, w: c.width, h: c.height }) });
    toast('Foto subida 🖼️');
  }

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-tab],[data-me],[data-sttext],[data-tvpair],[data-snd],[data-spkpair],[data-nav],[data-cal],[data-calmode],[data-screen],[data-ann],[data-timer],[data-mood],[data-act],[data-del],[data-edit],[data-showday],[data-pin],[data-react],[data-sub],[data-shop],[data-chore],[data-editchore],[data-give],[data-redeem],[data-step],[data-editroutine],[data-vote],[data-closepoll],[data-delphoto],[data-pickfolder],[data-newtype],[data-deltype],[data-feedicon],[data-copycal],[data-ptest],[data-pdel],[data-presmode],[data-pwmember],[data-pwos],[data-pwpick],[data-revoke],[data-secfilter],[data-editmember],[data-delfeed],[data-geo],[data-bcolor],[data-bsize],[data-btool],[data-bbg],[data-bact],[data-bload]');
    if (!t) return;
    const d = t.dataset, st = S();
    if (d.tab) { tab = d.tab; localStorage.setItem('fc_tab', tab); if (tab === 'mas') sub.mas = ''; $('#page').scrollTop = 0; render(); }
    else if (d.me) chooseMe(d.me);
    else if (d.nav) { sendNav({ view: d.nav }); FC.play('pop'); }
    else if (d.cal !== undefined) sendNav({ view: 'calendar', dir: +d.cal });
    else if (d.calmode) sendNav({ calMode: d.calmode });
    else if (d.showday) sendNav({ view: 'calendar', day: d.showday });
    else if (d.screen) FC.send({ t: 'screen', mode: d.screen });
    else if (d.ann) { const [emoji, text] = d.ann.split('|'); FC.act('announce', { emoji, text, from: me, rsvp: true, sound: 'bell' }); toast('Aviso enviado 📣'); }
    else if (d.timer) { FC.act('timerAdd', { seconds: +d.timer * 60, label: `${d.timer} min`, by: me }); toast(`Temporizador de ${d.timer} min ⏲️`); }
    else if (d.sttext) setMyText(d.sttext);
    else if (d.tvpair) { const [ip, ...n] = d.tvpair.split('|'); FC.act('tvPair', { ip, name: n.join('|') }); }
    else if (d.snd) { FC.act('soundTest', { name: d.snd }); toast('▶️ Sonando en la pantalla'); }
    else if (d.spkpair) { const [mac, ...n] = d.spkpair.split('|'); spw.waiting = true; FC.act('speakerPair', { mac, name: n.join('|') }); }
    else if (d.mood) {
      const cur = ((S().moods || {})[ymd(new Date())] || {})[me];
      const off = cur === d.mood; // tocar la que ya tienes la quita
      FC.act('mood', { memberId: me, mood: off ? '' : d.mood }); FC.play('pop');
      if (off) toast('Ánimo quitado');
    }
    else if (d.del) { const [col, id] = d.del.split('|'); FC.remove(col, id); }
    else if (d.edit) {
      const ev = (st.events || []).find(x => x.id === d.edit);
      const ext = !ev && (st.extEvents || []).find(x => x.id === d.edit);
      if (ev) eventSheet(ev);
      else if (ext && ext.uid && !ext.override && writableFeeds().some(f => f.id === ext.feedId)) eventSheet(Object.assign({}, FC.withInitials(st, ext), { emoji: '' }));
      else if (ext && ext.override) toast('Es un cambio de un evento que se repite: edítalo en Google Calendar');
      else toast(String(d.edit).startsWith('bday-') ? 'Es el cumple de alguien de la familia: se cambia en Ajustes → Familia' : 'Este evento viene de un calendario externo o es automático'); }
    else if (d.pin) { const n = st.notes.find(x => x.id === d.pin); if (n) FC.update('notes', n.id, { pinned: !n.pinned }); }
    else if (d.react) FC.act('react', { id: d.react, emoji: '❤️' });
    else if (d.sub) { const [k, v] = d.sub.split('|'); sub[k] = v; $('#page').scrollTop = 0; render(); }
    else if (d.shop) { if (e.target.closest('.acts')) return; const it = st.shopping.find(x => x.id === d.shop); if (it) FC.update('shopping', it.id, { done: !it.done }); }
    else if (d.chore) { const c = st.chores.find(x => x.id === d.chore); if (c) FC.act('choreDone', FC.choreDone(c) ? { id: c.id, undo: true } : { id: c.id, memberId: c.memberId || me }); }
    else if (d.editchore) choreSheet(st.chores.find(x => x.id === d.editchore));
    else if (d.give) { const n = prompt('¿Cuántas estrellas? (negativo para quitar)', '5'); if (n) FC.act('points', { memberId: d.give, points: +n, reason: prompt('¿Por qué?', '¡Bien hecho!') || 'Puntos extra' }); }
    else if (d.redeem) { const r = st.rewards.find(x => x.id === d.redeem); if (r && confirm(`¿Canjear «${r.title}» por ${r.cost} ⭐?`)) FC.act('redeem', { rewardId: r.id, memberId: me }); }
    else if (d.step) { const [rid, sid] = d.step.split('|'); const r = st.routines.find(x => x.id === rid); if (r) FC.act('routineStep', { id: rid, stepId: sid, done: !((r.progress || {})[ymd(new Date())] || {})[sid] }); }
    else if (d.editroutine) routineSheet(st.routines.find(x => x.id === d.editroutine));
    else if (d.vote) { const [pollId, optionId] = d.vote.split('|'); FC.act('vote', { pollId, optionId, voter: me }); }
    else if (d.closepoll) { const p = st.polls.find(x => x.id === d.closepoll); if (p) FC.update('polls', p.id, { closed: !p.closed }); }
    else if (d.delphoto) { if (confirm(d.usb ? '¿Dejar de mostrar esta foto? (no se borra del USB)' : '¿Borrar esta foto?')) FC.act('photoDelete', { id: d.delphoto }); }
    else if (d.newtype) newCustomType(t);
    else if (d.feedicon) changeFeedIcon(d.feedicon);
    else if (d.copycal) { (navigator.clipboard ? navigator.clipboard.writeText(d.copycal) : Promise.reject()).then(() => toast('Dirección copiada 📋'), () => prompt('Copia la dirección:', d.copycal)); }
    else if (d.ptest) { FC.act('presenceTest', { mac: d.ptest }); toast('Llamando al móvil por Bluetooth… 📡'); }
    else if (d.pdel) { if (confirm('¿Quitar este móvil? Ya no se usará para saber si está en casa.')) FC.act('presenceRemove', { id: d.pdel }); }
    else if (d.presmode) FC.merge('settings', { presence: { awayMode: d.presmode } });
    else if (d.pwmember) { pw.member = d.pwmember; pw.step = 2; render(); wzTop(); }
    else if (d.pwos) { pw.os = d.pwos; render(); }
    else if (d.pwpick) { const i = d.pwpick.indexOf('|'); pw.pick = { mac: d.pwpick.slice(0, i), name: d.pwpick.slice(i + 1) }; pw.step = 3; render(); wzTop(); }
    else if (d.deltype) { if (confirm('¿Borrar este tipo? Sus eventos pasarán a ser «Evento».')) FC.merge('settings', { customTypes: (S().settings.customTypes || []).filter(x => x.id !== d.deltype) }); }
    else if (d.revoke) {
      const dev = secu.data && secu.data.devices.find(x => x.id === d.revoke);
      if (!confirm(dev && dev.current ? 'Es ESTE móvil: tendrás que volver a emparejarlo en casa. ¿Seguir?' : '¿Desconectar este móvil? Tendrá que volver a emparejarse en casa.')) return;
      api('/api/devices/revoke', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: d.revoke }) })
        .then(() => { toast('Móvil desconectado ✂️'); loadSecurity(); }).catch(() => toast('No se pudo', 'bad'));
    }
    else if (d.secfilter) { secu.filter = d.secfilter; render(); }
    else if (d.pickfolder !== undefined) { pf.status = null; pf.at = Date.now(); FC.merge('settings', { photoFolder: d.pickfolder }); toast(d.pickfolder ? 'Carpeta elegida 📁' : 'Carpeta quitada'); render(); }
    else if (d.editmember) memberSheet(st.members.find(x => x.id === d.editmember));
    else if (d.delfeed) FC.merge('settings', { icsFeeds: (st.settings.icsFeeds || []).filter(f => f.id !== d.delfeed) });
    else if (d.geo) { const loc = JSON.parse(d.geo); FC.merge('settings', { location: loc }); toast('Ubicación: ' + loc.name); }
    else if (d.bcolor) { bstyle.color = d.bcolor; if (bstyle.tool === 'eraser') bstyle.tool = 'pen'; renderBoardTools(); }
    else if (d.bsize) { bstyle.size = +d.bsize; renderBoardTools(); }
    else if (d.btool) { bstyle.tool = d.btool; renderBoardTools(); }
    else if (d.bbg) FC.merge('board', { bg: d.bbg });
    else if (d.bload) { FC.act('boardLoad', { id: d.bload }); toast('Pizarra cargada'); }
    else if (d.bact === 'undo') FC.act('boardUndo', { member: me });
    else if (d.bact === 'save') { const name = prompt('Nombre del dibujo:', 'Dibujo de ' + (meM() || {}).name); if (name !== null) FC.act('boardSave', { name, by: me }); }
    else if (d.bact === 'clear') { if (confirm('¿Borrar toda la pizarra? (para todos)')) FC.act('boardClear'); }
    else if (d.act) ACTIONS[d.act] && ACTIONS[d.act]();
  });

  const ACTIONS = {
    'member-new': () => memberSheet(),
    'event-new': () => eventSheet(),
    'bday-new': () => eventSheet(null, 'cumple'),
    'note-new': () => noteSheet(false),
    'note-draw': () => noteSheet(true),
    'chore-new': () => choreSheet(),
    'routine-new': () => routineSheet(),
    'shop-clear': () => FC.send({ t: 'op', col: 'shopping', op: 'clearDone' }),
    'ics-refresh': () => FC.act('icsRefresh'),
    'handoff': async () => {
      try {
        const r = await fetch('/api/handoff/new', { method: 'POST', headers: { Authorization: 'Bearer ' + FC.token } });
        const d = await r.json();
        if (!r.ok) return toast(d.error || 'No se pudo', 'bad');
        location.href = d.url + (me ? '&me=' + encodeURIComponent(me) : '');
      } catch (e) { toast('No se pudo', 'bad'); }
    },
    'revoke': () => { if (confirm('Todos los móviles (también este) tendrán que volver a meter el PIN. ¿Seguir?')) FC.act('revokeTokens'); },
    'reward-new': () => sheet(html`<h2>Nueva recompensa</h2><form class="col"><div class="row"><input name="emoji" type="text" value="🎁" maxlength="4" style="width:4rem;text-align:center"><input name="title" type="text" placeholder="Ej: Elegir la cena" required></div>
      <label class="field">Cuesta (estrellas)<input name="cost" type="number" min="1" value="30"></label><button class="btn glass press primary block">Añadir</button></form>`,
      fd => { FC.add('rewards', { title: fd.get('title').trim(), emoji: fd.get('emoji').trim(), cost: +fd.get('cost') || 10 }); }),
    'announce-custom': () => sheet(html`<h2>📣 Aviso en la pantalla</h2><form class="col"><div class="row"><input name="emoji" type="text" value="📣" maxlength="4" style="width:4rem;text-align:center"><input name="text" type="text" placeholder="¡Bajad que nos vamos!" required maxlength="120"></div>
      <div class="row"><span class="grow">Pedir respuesta («¡Voy!»)</span><label class="switch"><input type="checkbox" name="rsvp" checked><span></span></label></div>
      <label class="field">Sonido<select name="sound"><option value="bell">🔔 Campana</option><option value="chime">🎐 Suave</option></select></label>
      ${FC.tv && FC.tv.configured && FC.tv.mode !== 'off' ? html`<div class="row"><span class="grow">📺 También en la tele</span><label class="switch"><input type="checkbox" name="tv" ${FC.tv.mode === 'all' ? 'checked' : ''}><span></span></label></div>` : ''}
      <div class="grid2"><label class="field">Suena<select name="soundSec"><option value="">Como siempre</option>${ANN_SND.map(([n, l]) => html`<option value="${n}">${l}</option>`)}</select></label>
        <label class="field">En pantalla<select name="showSec"><option value="">Como siempre</option>${ANN_SHOW.map(([n, l]) => html`<option value="${n}">${l}</option>`)}</select></label></div>
      <small class="muted">«Como siempre» usa lo de Más → 🔊 Sonidos.</small>
      <button class="btn glass press primary block">Enviar</button></form>`,
      fd => { FC.act('announce', { emoji: fd.get('emoji'), text: fd.get('text'), rsvp: fd.get('rsvp') === 'on', from: me, sound: fd.get('sound'), soundSec: fd.get('soundSec'), showSec: fd.get('showSec'), tv: fd.get('tv') === 'on' }); toast('Aviso enviado 📣'); }),
    'timer-custom': () => sheet(html`<h2>⏲️ Temporizador</h2><form class="col"><input name="label" type="text" placeholder="¿Para qué? (ej: Pasta 🍝)" maxlength="30">
      <div class="grid2"><label class="field">Minutos<input name="min" type="number" min="0" max="600" value="10"></label><label class="field">Segundos<input name="sec" type="number" min="0" max="59" value="0"></label></div>
      <button class="btn glass press primary block">Empezar</button></form>`,
      fd => { const s = (+fd.get('min') || 0) * 60 + (+fd.get('sec') || 0); if (s < 5) return false; FC.act('timerAdd', { seconds: s, label: fd.get('label') || FC.mmss(s), by: me }); }),
    'spin-members': () => { const ms = (S().members || []).map(m => `${m.emoji} ${m.name}`); if (ms.length < 2) return toast('Hacen falta al menos 2 personas'); FC.act('spin', { title: '¿A quién le toca?', options: ms, from: me }); FC.send({ t: 'screen', mode: 'wake' }); },
    'spin-custom': () => sheet(html`<h2>🎡 Ruleta</h2><form class="col"><input name="title" type="text" placeholder="¿Qué decidimos?" value="¿Qué cenamos?">
      <label class="field">Opciones (una por línea)<textarea name="opts" rows="6">Pizza 🍕\nTortilla 🥚\nSushi 🍣\nHamburguesa 🍔</textarea></label><button class="btn glass press primary block">¡Girar en la pantalla!</button></form>`,
      fd => { const options = fd.get('opts').split('\n').map(s => s.trim()).filter(Boolean); if (options.length < 2) return false; FC.act('spin', { title: fd.get('title'), options, from: me }); }),
    'status-clear': () => { FC.merge('statuses', { [me]: { status: '', text: '', ts: Date.now() } }); toast('Estado quitado'); },
    'status-text': () => sheet(html`<h2>💬 Mi estado</h2><form class="col"><div class="mchips">${FC.STATUSES.map((s, i) => html`<label class="mchip" style="--c:${s.color}"><input type="radio" name="status" value="${s.id}" ${i === 3 ? 'checked' : ''}><span>${s.emoji} ${s.label}</span></label>`)}</div>
      <input name="text" type="text" placeholder="Ej: Llego en 10 minutos" maxlength="60"><button class="btn glass press primary block">Publicar</button></form>`,
      fd => { FC.merge('statuses', { [me]: { status: fd.get('status'), text: fd.get('text').trim(), ts: Date.now() } }); }),
    'sec-refresh': () => loadSecurity(),
    'push-on': () => pushOn(),
    'tv-scan': () => FC.act('tvScan'),
    'tv-test': () => { FC.act('tvTest'); toast('Mira la tele 📺 (si estaba apagada, tarda unos segundos)'); },
    'tv-relearn': () => { FC.act('tvSet', { patch: { forgetLauncher: true } }); toast('La próxima vez probará todas las formas'); },
    'tv-on': () => FC.act('tvOn'),
    'tv-off': () => FC.act('tvOff'),
    'tv-forget': () => { if (confirm('¿Olvidar esta tele?')) FC.act('tvForget'); },
    'ann-test': () => { FC.act('announce', { emoji: '📣', text: '¡Esto es una prueba!', from: me, rsvp: false, sound: 'bell' }); toast('Mira la pantalla 👀'); },
    'welcome-show': () => { const was = localStorage.getItem(WEL_KEY); localStorage.removeItem(WEL_KEY); showWelcome(); if (was) localStorage.setItem(WEL_KEY, was); },
    'fest-es': () => { const feeds = S().settings.icsFeeds || []; FC.merge('settings', { icsFeeds: feeds.concat([{ id: FC.uid(), name: 'Festivos de España', url: FEST_ES, type: 'festivo', onlyHolidays: true, memberId: '' }]) }); toast('Festivos añadidos 🎉 En un momento aparecen'); },
    'spk-scan': () => FC.act('speakerScan'),
    'spk-on': () => FC.act('speakerConnect'),
    'spk-off': () => FC.act('speakerDisconnect'),
    'spk-forget': () => { if (confirm('¿Olvidar este altavoz? Tendrás que volver a emparejarlo.')) FC.act('speakerForget'); },
    'spw-open': () => { spw.open = true; render(); },
    'spw-close': () => { spw.open = false; render(); },
    'greet-test': () => { const ms = (S().members || []).slice(0, 2).map(m => m.id); FC.act('greetTest', { members: me && meM() ? [me] : ms.slice(0, 1) }); toast('Mira la pantalla 👀'); },
    'gcal-script': () => postJ('/api/gcal/script').then(r => (navigator.clipboard ? navigator.clipboard.writeText(r.script) : Promise.reject()).then(() => toast('Script copiado 📋 Ahora pégalo en script.google.com'), () => { const w = window.open('', '_blank'); if (w) { w.document.body.innerText = r.script; } else prompt('Copia el script:', r.script); })).catch(() => toast('No se pudo', 'warn')),
    'gcal-refresh': () => postJ('/api/gcal/refresh').then(() => toast('Comprobado ✅')).catch(() => toast('No se pudo', 'warn')),
    'gcal-off': () => { if (confirm('La app dejará de poder guardar en Google Calendar (seguirá leyéndolo). ¿Desconectar?')) postJ('/api/gcal/disconnect').then(() => toast('Desconectado')); },
    'cal-rotate': () => { if (confirm('Los calendarios suscritos dejarán de actualizarse hasta que os volváis a suscribir. ¿Cambiarla?')) loadCal(true).then(() => toast('Dirección nueva lista 🔁')); },
    'demo-remove': () => {
      const items = (demo.data && demo.data.items) || {}, n = Object.values(items).reduce((a, l) => a + l.length, 0);
      if (!n || !confirm(`Se quitarán ${n} cosas de ejemplo. ¿Seguir?`)) return;
      postJ('/api/demo/remove').then(r => { toast(`Ejemplos quitados (${r.removed}) 🧹`); demo.data = null; render(); }).catch(() => toast('No se pudo', 'warn'));
    },
    'app-reload': () => { toast('Recargando…'); setTimeout(() => FC.reload(), 300); },
    'pw-start': () => { Object.assign(pw, { step: (S().members || []).length ? 1 : 0, member: '', pick: null, searched: false }); if (!pw.step) toast('Añade antes a la familia en Ajustes'); render(); wzTop(); },
    'pw-cancel': () => { pw.step = 0; render(); },
    'pw-scan': () => { pw.searched = true; FC.act('presenceScan'); },
    'push-off': () => pushOff(),
    'push-test': () => postJ('/api/push/test').then(r => toast(r.sent ? 'Aviso de prueba enviado 📨' : 'No llegó: prueba a desactivar y activar', r.sent ? '' : 'warn')).catch(() => toast('No se pudo enviar', 'warn')),
    'pf-scan': () => { pf.status = null; loadPhotoFolder(); render(); },
    'pf-more': () => { photoLimit += 60; render(); },
    'poll-new': () => sheet(html`<h2>🗳️ Nueva votación</h2><form class="col"><input name="q" type="text" placeholder="¿Qué hacemos el sábado?" required>
      <label class="field">Opciones (una por línea)<textarea name="opts" rows="5">Excursión 🥾\nCine 🍿\nJuegos de mesa 🎲</textarea></label><button class="btn glass press primary block">Crear y mostrar</button></form>`,
      fd => { const options = fd.get('opts').split('\n').map(s => s.trim()).filter(Boolean).map(text => ({ id: FC.uid(), text })); if (options.length < 2) return false;
        FC.add('polls', { question: fd.get('q').trim(), options, votes: {}, closed: false, by: me }); sendNav({ view: 'extras' }); }),
    'meal-shop': () => {
      const t = ymd(new Date());
      const meals = (S().meals || []).filter(m => m.date === t).map(m => m.text);
      if (!meals.length) return toast('No hay menú para hoy');
      sheet(html`<h2>🛒 Ingredientes</h2><p class="muted" style="margin:0">Menú de hoy: ${meals.join(' · ')}</p><form class="col"><textarea name="items" rows="5" placeholder="Un ingrediente por línea"></textarea><button class="btn glass press primary block">Añadir a la compra</button></form>`,
        fd => { fd.get('items').split('\n').map(s => s.trim()).filter(Boolean).forEach(text => FC.add('shopping', { text: cap(text), qty: '', cat: 'despensa', done: false, by: me })); toast('Añadido a la compra 🛒'); });
    }
  };

  $('#me-btn').addEventListener('click', () => { if (meM()) profileSheet(); else { me = ''; localStorage.removeItem('fc_me'); render(); } });

  // ------------------------------------------------------------------ eventos del servidor
  const myAnns = new Map();
  FC.on('announce', a => {
    if (a.from === me) return;
    FC.play('chime');
    if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
    const from = mem(a.from);
    const sh = sheet(html`<div class="center col" style="align-items:center"><div class="big-emoji" style="font-size:4rem">${a.emoji}</div><h2>${a.text}</h2><small class="muted">${from ? from.name : ''}</small></div>
      ${a.rsvp ? html`<div class="grid2">${['¡Voy! 🏃', '5 min ⏳', 'No puedo 🙅', 'Ya estoy 👋'].map(x => html`<button class="btn glass press" data-rsvp="${x}">${x}</button>`)}</div>` : ''}
      <button class="btn glass press" data-close>Cerrar</button>`, null, (host, close) => {
      host.addEventListener('click', e => { const b = e.target.closest('[data-rsvp]'); if (b) { FC.act('rsvp', { annId: a.id, memberId: me, answer: b.dataset.rsvp }); close(); toast('Respuesta enviada'); } });
    });
    myAnns.set(a.id, sh);
  });
  FC.on('rsvp', m => { const who = mem(m.memberId); if (who && m.memberId !== me) toast(`${who.emoji} ${who.name}: ${m.answer}`); });
  FC.on('confetti', m => { if (m.memberId === me) { FC.confetti(40); } if (m.text) toast(m.text); });
  FC.on('spin', m => toast(`🎡 La ruleta dice: ${m.options[m.result]}`));

  FC.on('change', col => {
    const st = S();
    if (col === '*' || col === 'settings') {
      const theme = st.settings.theme === 'auto' || st.settings.theme === 'photo' ? 'aurora' : st.settings.theme;
      if (theme !== Glass._theme) { Glass.setWallpaper(theme); thumbCache.clear(); if (board) board.redraw(); }
      Glass.setQuality(localStorage.getItem('fc_q') || 'auto');
    }
    if (tab === 'pizarra' && board && (col === 'board' || col === '*')) {
      board.setStrokes(st.board.strokes);
      const h = $('.rboard-host'); if (h) h.className = 'rboard-host bg-' + (st.board.bg || 'glass');
      renderBoardTools();
      return;
    }
    schedule();
  });
  FC.on('connected', m => { for (const s of m.live || []) pending.set(s.id, s); renderTop(); });
  FC.on('disconnected', renderTop);

  setInterval(() => {
    $$('[data-countdown]').forEach(el => { const left = (+el.dataset.countdown - FC.now()) / 1000; el.textContent = left > 0 ? mmss(left) : '¡Ya!'; });
  }, 1000);

  authFlow();
})();

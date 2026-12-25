'use strict';
// Notificaciones push para el mando instalado como app (iPhone 16.4+ desde la pantalla de inicio, Android).
// Avisa de: lluvia, eventos según su tipo (exámenes, tareas, cumpleaños, personalizados…) y avisos de casa.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const webpush = require('web-push');

// Se reutiliza la misma lógica de fechas y recurrencias que la pantalla y el mando
function loadCore() {
  const ctx = { console, setTimeout, clearTimeout, location: { host: '', protocol: 'http:' }, navigator: { userAgent: '' }, localStorage: { getItem() { return null; }, setItem() {} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'core.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'house.js'), 'utf8'), ctx);
  ctx.FC.H = ctx.FCH;
  return ctx.FC;
}
const FC = loadCore();

const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const whenWord = d => d === 0 ? 'hoy' : d === 1 ? 'mañana' : d === 2 ? 'pasado mañana' : `en ${d} días`;
const atTime = (day, hhmm) => { const [h, m] = String(hhmm || '09:00').split(':').map(Number); const d = new Date(day); d.setHours(h || 0, m || 0, 0, 0); return d; };

function createNotifier({ store, getWeather, log = () => {}, onAlert = () => {} }) {
  const sec = () => store.secrets;
  const S = () => store.state;

  function vapid() {
    if (!sec().vapid) { sec().vapid = webpush.generateVAPIDKeys(); store.saveNow(); }
    return sec().vapid;
  }
  const subs = () => (sec().push = sec().push || []);
  const sent = () => (sec().pushSent = sec().pushSent || {});

  function subject() {
    const u = String(S().settings.publicUrl || '');
    return /^https:\/\//.test(u) ? u : 'mailto:avisos@calendario-familiar.invalid';
  }

  const DEFAULT_PREFS = { rain: true, announce: true, arrive: true, guests: true, house: true, summary: true, others: false, types: {} };

  function subscribe(sub, { dev, member, ua, prefs }) {
    if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw new Error('Suscripción no válida');
    const list = subs();
    let s = list.find(x => x.endpoint === sub.endpoint);
    if (!s) { s = { endpoint: sub.endpoint, created: Date.now(), prefs: Object.assign({}, DEFAULT_PREFS) }; list.push(s); }
    s.keys = { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) };
    s.dev = dev; s.member = member || s.member; s.ua = ua;
    if (prefs) s.prefs = cleanPrefs(prefs);
    if (list.length > 60) list.splice(0, list.length - 60);
    store.save();
    return s;
  }
  function cleanPrefs(p) {
    const types = {};
    for (const [k, v] of Object.entries(p.types || {})) if (/^[\w-]{1,20}$/.test(k)) types[k] = !!v;
    return { rain: p.rain !== false, announce: p.announce !== false, arrive: p.arrive !== false, guests: p.guests !== false, house: p.house !== false, summary: p.summary !== false, others: !!p.others, types };
  }
  function findByDev(dev) { return subs().filter(s => s.dev === dev); }
  function unsubscribe(endpoint) {
    const list = subs(), i = list.findIndex(s => s.endpoint === endpoint);
    if (i >= 0) { list.splice(i, 1); store.save(); }
  }
  function removeDevice(dev) {
    const list = subs(), n = list.length;
    sec().push = list.filter(s => s.dev !== dev);
    if (sec().push.length !== n) store.save();
  }
  function setMember(dev, member) {
    let ch = false;
    for (const s of subs()) if (s.dev === dev && s.member !== member) { s.member = member; ch = true; }
    if (ch) store.save();
  }

  async function sendTo(list, payload) {
    if (!list.length) return 0;
    const v = vapid();
    const body = JSON.stringify(Object.assign({ url: '/remote/', ts: Date.now() }, payload));
    let ok = 0;
    await Promise.all(list.map(s => webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, {
      TTL: payload.ttl || 6 * 3600, urgency: payload.urgency || 'normal',
      vapidDetails: { subject: subject(), publicKey: v.publicKey, privateKey: v.privateKey }
    }).then(() => { ok++; s.lastOk = Date.now(); }).catch(err => {
      // 404/410: el móvil quitó el permiso o desinstaló la app
      if (err && (err.statusCode === 404 || err.statusCode === 410)) unsubscribe(s.endpoint);
      else console.warn('[avisos] No se pudo enviar:', err && (err.statusCode || err.message));
    })));
    return ok;
  }

  // ------------------------------------------------------------------ qué se avisa
  function recipientsForEvent(ev, typeId) {
    const who = ev.memberIds || [];
    return subs().filter(s => {
      if (s.prefs && s.prefs.types && s.prefs.types[typeId] === false) return false;
      if (!who.length || !s.member) return true;
      return who.includes(s.member) || (s.prefs && s.prefs.others);
    });
  }

  function eventMessage(o, d, hourBefore) {
    const st = S(), t = FC.typeInfo(st, FC.typeOf(o.ev));
    const title = FC.eventTitle(o);
    const people = (o.ev.memberIds || []).map(id => (st.members || []).find(m => m.id === id)).filter(Boolean).map(m => m.name);
    const time = o.allDay ? '' : FC.hm(o.start);
    if (hourBefore) return { title: `${o.ev.emoji || t.emoji} En 1 hora: ${title}`, body: [time && `A las ${time}`, o.ev.location && '📍 ' + o.ev.location, people.join(', ')].filter(Boolean).join(' · '), tag: o.key + '-1h' };
    const day = FC.cap(FC.fmt(o.start, { weekday: 'long', day: 'numeric', month: 'long' }));
    const head = t.id === 'evento' ? `${o.ev.emoji || t.emoji} ${FC.cap(whenWord(d))}: ${title}` : `${t.emoji} ${t.name} ${whenWord(d)}`;
    return { title: head, body: [t.id === 'evento' ? '' : title, d > 1 ? day : '', time && `a las ${time}`, people.join(', ')].filter(Boolean).join(' · '), tag: o.key + '-d' + d };
  }

  async function checkEvents(now) {
    const st = S(); if (!st || st.settings.notify === false) return;
    const from = FC.startOfDay(now), to = FC.addDays(from, 9);
    const occ = FC.occurrences(FC.allEvents(st), from, to);
    for (const o of occ) {
      const typeId = FC.typeOf(o.ev), rule = FC.notifyRule(st, typeId);
      if (!rule.on) continue;
      const due = [];
      for (const d of rule.days || []) {
        const t = atTime(FC.addDays(FC.startOfDay(o.start), -d), rule.time);
        if (d === 0 && !o.allDay && t >= o.start) continue; // ya habrá empezado
        due.push({ t, d, key: `${o.key}|d${d}` });
      }
      if (rule.hourBefore && !o.allDay) due.push({ t: new Date(+o.start - 3600e3), hour: true, key: `${o.key}|1h` });
      for (const x of due) {
        if (now < x.t || now - x.t > 20 * 60e3 || sent()[x.key]) continue;
        sent()[x.key] = Date.now();
        const to = recipientsForEvent(o.ev, typeId);
        const n = await sendTo(to, Object.assign(eventMessage(o, x.d, x.hour), { kind: typeId }));
        log('push', { what: x.key, n });
      }
    }
  }

  async function checkRain(now) {
    const st = S(), w = getWeather();
    if (!st || st.settings.notify === false || st.settings.notifyRain === false || !w || !w.hourly) return;
    const t = atTime(now, st.settings.rainTime || '07:30');
    const key = 'rain|' + FC.ymd(now);
    if (now < t || now - t > 30 * 60e3 || sent()[key]) return;
    sent()[key] = Date.now();
    const today = FC.ymd(now), h = w.hourly;
    let best = null, snow = false;
    for (let i = 0; i < (h.time || []).length; i++) {
      if (!String(h.time[i]).startsWith(today)) continue;
      const hour = +String(h.time[i]).slice(11, 13);
      if (hour < 7 || hour > 22) continue;
      const p = (h.precipitation_probability || [])[i] || 0, c = (h.weather_code || [])[i];
      if (SNOW_CODES.has(c) && p >= 40) snow = true;
      if ((p >= (st.settings.rainThreshold || 60) || RAIN_CODES.has(c) && p >= 40) && (!best || p > best.p)) best = { p, hour };
    }
    if (!best && !snow) return;
    const list = subs().filter(s => !s.prefs || s.prefs.rain !== false);
    const place = w.place ? ` en ${w.place}` : '';
    const msg = snow
      ? { title: '❄️ Hoy puede nevar' + place, body: 'Abrigaos bien y cuidado en la carretera.' }
      : { title: '☔ Hoy va a llover' + place, body: `Hasta un ${best.p} % de probabilidad sobre las ${String(best.hour).padStart(2, '0')}:00. ¡No olvidéis el paraguas!` };
    try { onAlert(Object.assign({ kind: snow ? 'snow' : 'rain' }, msg)); } catch (e) { /* la pantalla es opcional */ }
    await sendTo(list, Object.assign(msg, { tag: key, kind: 'rain' }));
  }

  // ------------------------------------------------------------------ herramientas de casa
  const H = FC.H;
  const hcfg = () => Object.assign({ hour: '09:00', binTime: '20:30', summary: '' }, S().settings.house || {});
  const forMember = (member, pref) => subs().filter(s => (!s.prefs || s.prefs[pref] !== false) && (!member || !s.member || s.member === member || (s.prefs && s.prefs.others)));
  const once = async (key, list, msg) => { if (sent()[key]) return 0; sent()[key] = Date.now(); const n = await sendTo(list, msg); log('push', { what: key, n }); return n; };
  const inWindow = (now, t, mins = 20) => now >= t && now - t < mins * 60e3;
  async function checkHouse(now) {
    const st = S(); if (!st || st.settings.notify === false) return;
    const c = hcfg(), day = FC.ymd(now);
    // Recordatorios: a su hora
    for (const r of st.reminders || []) {
      const at = FC.parseLocal(r.at); if (!at || !inWindow(now, at)) continue;
      await once(`rem|${r.id}|${r.at}`, forMember(r.member, 'house'), { title: '⏰ ' + r.text, body: 'Recordatorio · toca para verlo', tag: 'rem-' + r.id, urgency: 'high', kind: 'house' });
    }
    // Medicinas: a la hora de cada toma, si no está marcada
    for (const d of H.doses(st, FC.startOfDay(now))) {
      if (d.taken || !inWindow(now, d.at)) continue;
      const m = (st.members || []).find(x => x.id === d.med.member);
      await once(`dose|${d.med.id}|${day}|${d.time}`, forMember(d.med.member, 'house'), { title: `💊 ${d.time} · ${d.med.text}`, body: [m ? 'Para ' + m.name : '', d.med.dose].filter(Boolean).join(' · ') || 'Hora de la toma', tag: 'dose-' + d.med.id, urgency: 'high', kind: 'house' });
    }
    // Basura: la tarde que toca
    const bins = H.binsToday(st, FC.startOfDay(now));
    if (bins.length && inWindow(now, atTime(now, c.binTime), 30)) await once(`bins|${day}`, forMember('', 'house'), { title: '🗑️ Esta noche toca sacar la basura', body: bins.map(b => b.text).join(', '), tag: 'bins', kind: 'house' });
    // Lo que vence: una vez al día, al entrar en el margen de aviso y el mismo día
    if (inWindow(now, atTime(now, c.hour), 30)) {
      for (const x of H.dueList(st, { now })) {
        if (x.exact || !(x.days === x.warn || x.days === 0 || (x.days === 1 && x.warn > 1))) continue;
        const who = x.item.member || '';
        await once(`due|${x.tool.col}|${x.item.id}|${FC.ymd(x.date)}|${x.days}`, forMember(who, 'house'), { title: `${x.tool.icon} ${x.title}`, body: FC.cap(H.dueText(x)) + ' · ' + x.tool.label, tag: 'due-' + x.item.id, kind: 'house' });
      }
    }
    // Resumen del día
    if (c.summary && inWindow(now, atTime(now, c.summary), 30) && !sent()['sum|' + day]) {
      sent()['sum|' + day] = Date.now();
      const occ = FC.occurrences(FC.allEvents(st), FC.startOfDay(now), FC.addDays(FC.startOfDay(now), 1));
      const due = H.dueList(st, { now }).filter(x => x.days <= 0), doses = H.doses(st, FC.startOfDay(now)), school = H.schoolToday(st, FC.startOfDay(now));
      const bySub = new Map();
      for (const s of subs().filter(s => !s.prefs || s.prefs.summary !== false)) {
        const mine = o => !(o.ev.memberIds || []).length || !s.member || o.ev.memberIds.includes(s.member);
        const ev = occ.filter(mine).slice(0, 4).map(o => (o.allDay ? '' : FC.hm(o.start) + ' ') + FC.eventTitle(o));
        const parts = [ev.length ? '📅 ' + ev.join(', ') : '📅 Nada en la agenda'];
        const sc = school.filter(x => !s.member || x.member === s.member); if (sc.length) parts.push('🏫 ' + sc.map(x => x.text).join('; '));
        const md = doses.filter(d => !s.member || !d.med.member || d.med.member === s.member); if (md.length) parts.push(`💊 ${md.length} ${md.length === 1 ? 'toma' : 'tomas'}`);
        if (due.length) parts.push(`⏰ ${due.length} ${due.length === 1 ? 'cosa vence' : 'cosas vencen'} hoy`);
        if (bins.length) parts.push('🗑️ ' + bins.map(b => b.text).join(', '));
        const body = parts.join(' · ');
        if (!bySub.has(body)) bySub.set(body, []); bySub.get(body).push(s);
      }
      const w = getWeather(), t = w && w.daily ? ` · ${Math.round(w.daily.temperature_2m_max[0])}°/${Math.round(w.daily.temperature_2m_min[0])}°` : '';
      for (const [body, list] of bySub) await sendTo(list, { title: `☀️ Buenos días${t}`, body, tag: 'summary', kind: 'summary' });
    }
  }

  function prune() {
    const s = sent(), lim = Date.now() - 12 * 864e5;
    let ch = false;
    for (const [k, v] of Object.entries(s)) if (v < lim) { delete s[k]; ch = true; }
    if (ch) store.save();
  }

  let busy = false;
  async function tick() {
    if (busy || !subs().length) return;
    busy = true;
    try { const now = new Date(); await checkRain(now); await checkEvents(now); await checkHouse(now); store.save(); }
    catch (e) { console.warn('[avisos]', e.message); }
    finally { busy = false; }
  }
  setInterval(tick, 60e3);
  setInterval(prune, 6 * 3600e3);

  // Avisos de casa («¡A cenar!»): a todos menos a quien lo envía
  function announce(a, exceptDev) {
    const list = subs().filter(s => s.dev !== exceptDev && (!s.prefs || s.prefs.announce !== false));
    const fromM = (S().members || []).find(m => m.id === a.from);
    return sendTo(list, { title: `${a.emoji} ${a.text}`, body: fromM ? `${fromM.emoji} ${fromM.name} · toca para responder` : 'Aviso de casa', tag: 'ann-' + a.id, urgency: 'high', ttl: 1800, kind: 'announce' });
  }
  // Al llegar a casa: «¡Bienvenida, Ana!» en su móvil, con un botón para parar el saludo de la pantalla
  function arrived(ids, stopKey, { test = false } = {}) {
    const ms = S().members || [];
    return Promise.all(ids.map(id => {
      const m = ms.find(x => x.id === id); if (!m) return 0;
      const list = subs().filter(s => s.member === id && (!s.prefs || s.prefs.arrive !== false));
      return sendTo(list, { title: `🏡 ¡${FC.welcomeWord([m])}, ${m.name}!`, body: (test ? '(Prueba) ' : '') + 'Toca para parar el aviso de la pantalla', tag: 'arrive', urgency: 'high', ttl: 180, kind: 'arrive', stop: stopKey, actions: [{ action: 'stop', title: '🔕 Parar el aviso' }] });
    }));
  }
  // Ha llegado un invitado: aviso a la familia (a quien no lo haya quitado)
  function guestArrived(ids, stopKey) {
    const gs = (S().guests || []).filter(g => ids.includes(g.id)); if (!gs.length) return 0;
    const names = gs.map(g => `${g.emoji || '🙂'} ${g.name}`);
    const who = names.length > 1 ? names.slice(0, -1).join(', ') + ' y ' + names[names.length - 1] : names[0];
    const list = subs().filter(s => !s.prefs || s.prefs.guests !== false);
    return sendTo(list, { title: `🏡 ${gs.length > 1 ? 'Han llegado' : 'Ha llegado'} ${who}`, body: 'Está en casa' + (gs.length > 1 ? 'n' : '') + ' · toca para parar el aviso de la pantalla', tag: 'guest', urgency: 'high', ttl: 600, kind: 'arrive', stop: stopKey, actions: [{ action: 'stop', title: '🔕 Parar el aviso' }] });
  }
  function test(dev) {
    return sendTo(findByDev(dev), { title: '🔔 ¡Funciona!', body: 'Así te llegarán los avisos del calendario familiar.', tag: 'test' });
  }

  return { publicKey: () => vapid().publicKey, arrived, guestArrived, subscribe, unsubscribe, removeDevice, setMember, findByDev, announce, test, tick, cleanPrefs, DEFAULT_PREFS, FC, _checkEvents: checkEvents, _checkHouse: checkHouse, _checkRain: checkRain };
}

module.exports = { createNotifier };

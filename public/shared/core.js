/* Núcleo compartido: conexión en tiempo real, utilidades, fechas y recurrencias. */
(function () {
  // ------------------------------------------------------------ HTML seguro
  class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
  const raw = s => new Raw(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const val = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join('') : (v === null || v === undefined || v === false) ? '' : esc(v);
  function html(strings, ...vals) {
    let out = '';
    strings.forEach((s, i) => { out += s; if (i < vals.length) out += val(vals[i]); });
    return new Raw(out);
  }
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  // ------------------------------------------------------------ fechas
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const localStr = d => ymd(d) + 'T' + hm(d);
  function parseLocal(s) {
    if (!s) return null;
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  }
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
  const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 864e5);
  function startOfWeek(d, weekStart = 1) {
    const s = startOfDay(d);
    const diff = (s.getDay() - weekStart + 7) % 7;
    return addDays(s, -diff);
  }
  const LOCALE = 'es-ES';
  const fmt = (d, opts) => new Intl.DateTimeFormat(LOCALE, opts).format(d);
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  const DAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function relDay(d, now = new Date()) {
    const n = daysBetween(now, d);
    if (n === 0) return 'Hoy';
    if (n === 1) return 'Mañana';
    if (n === -1) return 'Ayer';
    if (n > 1 && n < 7) return cap(DAYS[d.getDay()]);
    return cap(fmt(d, { weekday: 'short', day: 'numeric', month: 'short' }));
  }
  function inWords(ms) {
    const m = Math.round(ms / 60000);
    if (m < 1) return 'ahora';
    if (m < 60) return `en ${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    if (h < 24) return `en ${h} h${r ? ' ' + r + ' min' : ''}`;
    const d = Math.round(h / 24);
    return `en ${d} día${d > 1 ? 's' : ''}`;
  }
  function ago(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return 'ahora mismo';
    if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
    if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
    const d = Math.floor(s / 86400);
    return d === 1 ? 'ayer' : `hace ${d} días`;
  }
  const mmss = s => { s = Math.max(0, Math.ceil(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + pad(m) : m) + ':' + pad(x); };

  // ------------------------------------------------------------ recurrencias
  /** Devuelve las apariciones de los eventos entre [from, to) ordenadas por fecha. */
  function occurrences(events, from, to) {
    const out = [];
    const MAX = 2000;
    for (const ev of events) {
      const s = parseLocal(ev.start);
      if (!s) continue;
      const allDay = !!ev.allDay;
      let e = parseLocal(ev.end);
      let durDays = 1, dur = 3600e3;
      if (allDay) durDays = e ? Math.max(1, daysBetween(s, e) + 1) : 1;
      else dur = e && e > s ? e - s : 3600e3;
      const ex = ev.exdates || [];
      const push = st => {
        const en = allDay ? addDays(startOfDay(st), durDays) : new Date(+st + dur);
        if (en > from && st < to && !ex.includes(ymd(st))) out.push({ ev, start: st, end: en, allDay, key: ev.id + '@' + ymd(st) });
      };
      const r = ev.repeat || { freq: 'none' };
      if (!r.freq || r.freq === 'none') { push(s); continue; }
      const interval = Math.max(1, r.interval || 1);
      const until = r.until ? addDays(parseLocal(r.until), 1) : null;
      const count = r.count || Infinity;
      const limit = until && until < to ? until : to;
      const span = allDay ? durDays * 864e5 : dur;
      let n = 0, guard = 0;
      if (r.freq === 'daily') {
        let k = 0;
        if (from - s > span) k = Math.max(0, Math.floor(daysBetween(s, from) / interval) - 1);
        n = k;
        for (let d = addDays(s, k * interval); d < limit && n < count && guard++ < MAX; d = addDays(s, (++k) * interval)) { n++; push(d); }
      } else if (r.freq === 'weekly') {
        const days = (r.byday && r.byday.length ? r.byday : [s.getDay()]).slice().sort();
        const wk0 = addDays(startOfDay(s), -s.getDay());
        let w = 0;
        if (from - s > span) w = Math.max(0, Math.floor(daysBetween(s, from) / (7 * interval)) - 1);
        n = w * days.length;
        outer: for (; guard++ < MAX; w++) {
          const base = addDays(wk0, w * 7 * interval);
          for (const wd of days) {
            const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + wd, s.getHours(), s.getMinutes());
            if (d < s) continue;
            if (d >= limit || n >= count) break outer;
            n++; push(d);
          }
        }
      } else if (r.freq === 'monthly') {
        let k = 0;
        if (from - s > span) k = Math.max(0, ((from.getFullYear() - s.getFullYear()) * 12 + from.getMonth() - s.getMonth()) - 1);
        k -= k % interval; n = k / interval;
        for (; guard++ < MAX; k += interval) {
          const d = new Date(s.getFullYear(), s.getMonth() + k, s.getDate(), s.getHours(), s.getMinutes());
          if (d >= limit || n >= count) break;
          n++;
          if (d.getDate() === s.getDate()) push(d);
        }
      } else if (r.freq === 'yearly') {
        let k = Math.max(0, from.getFullYear() - s.getFullYear() - 1);
        k -= k % interval; n = k / interval;
        for (; guard++ < MAX; k += interval) {
          const d = new Date(s.getFullYear() + k, s.getMonth(), s.getDate(), s.getHours(), s.getMinutes());
          if (d >= limit || n >= count) break;
          n++;
          if (d.getMonth() === s.getMonth()) push(d);
        }
      }
    }
    out.sort((a, b) => (startOfDay(a.start) - startOfDay(b.start)) || (b.allDay - a.allDay) || (a.start - b.start));
    return out;
  }

  /** Todos los eventos: propios + externos (ICS) + cumpleaños automáticos + cuentas atrás. */
  // ------------------------------------------------------------ tipos de evento
  // Sirven para saber de qué avisar y cuándo (Ajustes → Notificaciones). Los personalizados se guardan en settings.customTypes.
  const BASE_TYPES = [
    { id: 'evento', name: 'Evento', emoji: '📅' },
    { id: 'examen', name: 'Examen', emoji: '📝' },
    { id: 'tarea', name: 'Tarea', emoji: '✅' },
    { id: 'cumple', name: 'Cumpleaños', emoji: '🎂' },
    { id: 'festivo', name: 'Festivo', emoji: '🎉' }
  ];
  // Cuándo avisar de cada tipo: días antes (0 = el mismo día) a la hora «time», y/o una hora antes de empezar
  const NOTIFY_DEFAULTS = {
    evento: { on: true, days: [], hourBefore: true, time: '09:00' },
    examen: { on: true, days: [3, 1], hourBefore: false, time: '19:00' },
    tarea: { on: true, days: [1, 0], hourBefore: false, time: '08:30' },
    cumple: { on: true, days: [1, 0], hourBefore: false, time: '09:00' },
    festivo: { on: true, days: [1], hourBefore: false, time: '20:00' },
    custom: { on: true, days: [1], hourBefore: false, time: '19:00' }
  };
  function eventTypes(state) {
    const custom = ((state && state.settings && state.settings.customTypes) || []).filter(t => t && t.id && t.name);
    return BASE_TYPES.concat(custom.map(t => ({ id: t.id, name: t.name, emoji: t.emoji || '⭐', custom: true })));
  }
  const typeOf = ev => ev.type || (ev.kind === 'birthday' ? 'cumple' : 'evento');
  function typeInfo(state, id) { return eventTypes(state).find(t => t.id === id) || BASE_TYPES[0]; }
  function notifyRule(state, id) {
    const saved = ((state && state.settings && state.settings.notifyRules) || {})[id];
    const def = NOTIFY_DEFAULTS[id] || NOTIFY_DEFAULTS.custom;
    return Object.assign({}, def, saved || {});
  }

  // ------------------------------------------------------------ «A-Dentista»: inicial de la persona + guion
  // Letra → persona. Primero las iniciales elegidas a mano; luego la primera letra del nombre (si dos coinciden, ninguna).
  const normL = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  function initialsMap(state) {
    const map = {}, fixed = new Set();
    for (const m of state.members || []) { const k = normL(m.initial).charAt(0); if (/[A-Z]/.test(k)) { map[k] = k in map ? null : m.id; fixed.add(k); } }
    for (const m of state.members || []) {
      if (normL(m.initial).charAt(0)) continue;
      const k = normL(m.name).replace(/[^A-Z]/g, '').charAt(0); if (!k || fixed.has(k)) continue;
      map[k] = k in map ? null : m.id;
    }
    return map;
  }
  // «A-Dentista», «a - Dentista», «AM-Cine» (mayúsculas juntas) o «A/M-Cine»
  const INI_RE = /^\s*([A-Za-zÁÉÍÓÚÑáéíóúñ]|[A-ZÁÉÍÓÚÑ]{2,4}|[A-Za-zÁÉÍÓÚÑáéíóúñ](?:\s*[,/+&]\s*[A-Za-zÁÉÍÓÚÑáéíóúñ]){1,3})\s*[-–—]\s*(\S[\s\S]*)$/;
  function splitInitials(state, title, map) {
    const m = String(title || '').match(INI_RE);
    if (!m) return null;
    map = map || initialsMap(state);
    const ids = [];
    for (const ch of normL(m[1]).replace(/[^A-Z]/g, '')) { const id = map[ch]; if (!id) return null; if (!ids.includes(id)) ids.push(id); }
    return ids.length ? { ids, title: m[2].trim() } : null;
  }
  function withInitials(state, ev, map) {
    const r = splitInitials(state, ev.title, map);
    if (!r) return ev;
    return Object.assign({}, ev, { title: r.title, memberIds: r.ids, initials: true }); // la inicial manda sobre la persona del calendario
  }
  const initialsOf = (state, ids) => { const map = initialsMap(state); return (ids || []).map(id => Object.keys(map).find(k => map[k] === id)).filter(Boolean).join(''); };

  function allEvents(state) {
    const imap = initialsMap(state);
    const list = (state.events || []).concat(state.extEvents || []).map(ev => withInitials(state, ev, imap)).map(ev => {
      // Sin emoji propio, se muestra el del tipo (📝 examen, ✅ tarea…)
      if (ev.emoji) return ev;
      const t = typeInfo(state, typeOf(ev));
      return t.id === 'evento' ? ev : Object.assign({}, ev, { emoji: t.emoji });
    });
    for (const m of state.members || []) {
      if (m.birthday && /^\d{4}-\d{2}-\d{2}$/.test(m.birthday)) {
        list.push({ id: 'bday-' + m.id, title: `Cumple de ${m.name}`, emoji: '🎂', start: m.birthday, allDay: true, memberIds: [m.id], repeat: { freq: 'yearly', interval: 1 }, birthYear: +m.birthday.slice(0, 4), readonly: true, kind: 'birthday', type: 'cumple' });
      }
    }
    return list;
  }
  function eventTitle(o) {
    const ev = o.ev;
    if (ev.birthYear) {
      const age = o.start.getFullYear() - ev.birthYear;
      return `${ev.title}${age > 0 && age < 130 ? ` (${age})` : ''}`;
    }
    return ev.title;
  }

  // ------------------------------------------------------------ el tiempo (códigos WMO)
  const WMO = {
    0: ['☀️', 'Despejado', '🌙'], 1: ['🌤️', 'Casi despejado', '🌙'], 2: ['⛅', 'Parcialmente nublado', '☁️'], 3: ['☁️', 'Nublado'],
    45: ['🌫️', 'Niebla'], 48: ['🌫️', 'Niebla helada'], 51: ['🌦️', 'Llovizna débil'], 53: ['🌦️', 'Llovizna'], 55: ['🌧️', 'Llovizna intensa'],
    56: ['🌧️', 'Llovizna helada'], 57: ['🌧️', 'Llovizna helada'], 61: ['🌦️', 'Lluvia débil'], 63: ['🌧️', 'Lluvia'], 65: ['🌧️', 'Lluvia fuerte'],
    66: ['🌧️', 'Lluvia helada'], 67: ['🌧️', 'Lluvia helada'], 71: ['🌨️', 'Nieve débil'], 73: ['🌨️', 'Nieve'], 75: ['❄️', 'Nevada fuerte'],
    77: ['🌨️', 'Granizo fino'], 80: ['🌦️', 'Chubascos'], 81: ['🌧️', 'Chubascos'], 82: ['⛈️', 'Chubascos fuertes'], 85: ['🌨️', 'Chubascos de nieve'],
    86: ['❄️', 'Nieve fuerte'], 95: ['⛈️', 'Tormenta'], 96: ['⛈️', 'Tormenta con granizo'], 99: ['⛈️', 'Tormenta con granizo']
  };
  const wIcon = (code, isDay = 1) => { const w = WMO[code] || ['🌡️', '']; return !isDay && w[2] ? w[2] : w[0]; };
  const wText = code => (WMO[code] || ['', '—'])[1];

  // ------------------------------------------------------------ contenido del día
  const QUESTIONS = [
    '¿Qué ha sido lo mejor de tu día?', '¿Si pudieras tener un superpoder, cuál sería?', '¿Qué te ha hecho reír hoy?',
    '¿A qué lugar del mundo te gustaría viajar juntos?', '¿Qué animal serías y por qué?', '¿Qué has aprendido hoy?',
    '¿Cuál es tu recuerdo favorito de vacaciones?', '¿Qué harías con un día entero sin colegio ni trabajo?',
    '¿Qué comida inventarías?', '¿A quién has ayudado hoy?', '¿Qué te gustaría aprender este año?',
    '¿Cuál es la mejor película que hemos visto juntos?', '¿Qué te da miedo y cómo lo vencerías?', '¿Qué canción pondrías para bailar todos?',
    'Si fueras invisible un día, ¿qué harías?', '¿Qué es lo más bonito que te han dicho?', '¿Qué cambiarías de nuestra casa?',
    '¿Cuál es tu juego favorito y por qué?', '¿Qué profesión tendrías en otro planeta?', '¿Qué te hace sentir orgulloso/a?',
    'Si tuvieras una máquina del tiempo, ¿a qué año irías?', '¿Cuál sería el plan perfecto para el domingo?', '¿Qué tradición familiar te gusta más?',
    '¿Qué le dirías a tu yo de hace 5 años?', '¿Qué libro o cuento recomendarías?', '¿Cuál es tu lugar favorito de la casa?',
    '¿Qué pequeña cosa te ha hecho feliz hoy?', '¿Qué deporte inventarías?', '¿Qué superhéroe sería nuestra familia?',
    '¿Qué te gustaría que hiciéramos juntos este fin de semana?', '¿Cuál ha sido el momento más difícil del día?', '¿Qué agradeces hoy?'
  ];
  const QUOTES = [
    ['La familia no es algo importante. Lo es todo.', 'Michael J. Fox'], ['Lo que se hace con amor, se hace bien.', 'Vincent van Gogh'],
    ['Cada día es una nueva oportunidad para cambiar tu vida.', 'Anónimo'], ['La felicidad solo es real cuando se comparte.', 'Christopher McCandless'],
    ['El hogar es donde el corazón está.', 'Plinio el Viejo'], ['Sé el cambio que quieres ver en el mundo.', 'Gandhi'],
    ['No cuentes los días, haz que los días cuenten.', 'Muhammad Ali'], ['Juntos somos más.', 'Proverbio'],
    ['La alegría está en la lucha, en el esfuerzo.', 'Gandhi'], ['El que lee mucho y anda mucho, ve mucho y sabe mucho.', 'Cervantes'],
    ['Caminante, no hay camino, se hace camino al andar.', 'Antonio Machado'], ['Hoy es un buen día para tener un buen día.', 'Anónimo'],
    ['Las pequeñas cosas son las más importantes.', 'Anónimo'], ['La risa es el sol que ahuyenta el invierno.', 'Victor Hugo'],
    ['Si puedes soñarlo, puedes hacerlo.', 'Walt Disney'], ['Una sonrisa es la distancia más corta entre dos personas.', 'Victor Borge'],
    ['El mejor momento del día es ahora.', 'Anónimo'], ['Quien tiene un amigo tiene un tesoro.', 'Refrán'],
    ['Paso a paso se llega lejos.', 'Refrán'], ['Lo esencial es invisible a los ojos.', 'Antoine de Saint-Exupéry']
  ];
  const dayOfYear = (d = new Date()) => Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
  const questionOfDay = () => QUESTIONS[(dayOfYear() * 7) % QUESTIONS.length];
  const quoteOfDay = () => QUOTES[dayOfYear() % QUOTES.length];

  const MOODS = ['😄', '🙂', '😐', '😴', '😢', '😠', '🤒', '🥳'];
  const MOOD_LABEL = { '😄': 'Genial', '🙂': 'Bien', '😐': 'Normal', '😴': 'Cansado', '😢': 'Triste', '😠': 'Enfadado', '🤒': 'Malito', '🥳': '¡De fiesta!' };
  const STATUSES = [
    { id: 'home', label: 'En casa', emoji: '🏠', color: '#5cf2a5' },
    { id: 'work', label: 'Trabajando', emoji: '💼', color: '#7ee0ff' },
    { id: 'school', label: 'En el cole', emoji: '🎒', color: '#ffd166' },
    { id: 'coming', label: 'De camino', emoji: '🚗', color: '#ffa94d' },
    { id: 'out', label: 'Fuera', emoji: '🌍', color: '#c9a7ff' },
    { id: 'sport', label: 'Deporte', emoji: '⚽', color: '#69db7c' },
    { id: 'sleep', label: 'Durmiendo', emoji: '😴', color: '#748ffc' },
    { id: 'busy', label: 'No molestar', emoji: '⛔', color: '#ff6b81' },
    { id: 'msg', label: 'Mensaje', emoji: '💬', color: '#a5d8ff', hidden: true } // solo texto, sin estado fijo
  ];
  const NOTE_COLORS = { yellow: '#ffe066', pink: '#ff9ec7', blue: '#8fd3ff', green: '#9ff0b5', purple: '#cdb4ff', orange: '#ffc078' };

  /** Asistente: combina tiempo + agenda + listas para dar avisos útiles. */
  // Asistente: lo de casa que toca hoy primero y luego los consejos (pantalla y móvil usan la misma lista)
  function assistantTips(st, weather, now = new Date(), max = 12) {
    const H = typeof window !== 'undefined' && window.FCH, out = [];
    const mname = id => ((st.members || []).find(m => m.id === id) || {}).name || '';
    if (H) {
      const bins = H.binsToday(st); if (bins.length && now.getHours() >= 14) out.push({ icon: '🗑️', text: raw(html`Esta noche: <b>${bins.map(b => b.text).join(', ')}</b>`.s) });
      for (const d of H.doses(st).filter(d => !d.taken && d.at < new Date(+now + 3600e3)).slice(0, 3)) out.push({ icon: '💊', text: raw(html`<b>${d.time}</b> · ${d.med.text}${mname(d.med.member) ? ' · ' + mname(d.med.member) : ''}${d.at < now ? ' ⏰' : ''}`.s) });
      const later = now.getHours() >= 16, day = later ? addDays(startOfDay(now), 1) : now;
      const sc = H.schoolToday(st, day); if (sc.length) out.push({ icon: '🏫', text: raw(html`${later ? 'Mañana' : 'Hoy'} en el cole: ${sc.map(x => html`<b>${mname(x.member)}</b> ${x.text}`).reduce((a, b) => html`${a} · ${b}`)}`.s) });
      for (const x of H.dueList(st).slice(0, 5)) out.push({ icon: x.tool.icon, text: raw(html`<b>${x.title}</b> · ${H.dueText(x)}`.s) });
    }
    return out.concat(smartTips(st, weather)).slice(0, max);
  }
  function smartTips(state, weather) {
    const tips = [];
    const now = new Date();
    const d = weather && weather.daily;
    if (d && d.time) {
      const i = Math.max(0, d.time.indexOf(ymd(now)));
      const rain = d.precipitation_probability_max && d.precipitation_probability_max[i];
      const tmin = d.temperature_2m_min && d.temperature_2m_min[i], tmax = d.temperature_2m_max && d.temperature_2m_max[i];
      const uv = d.uv_index_max && d.uv_index_max[i];
      if (rain >= 50) tips.push({ icon: '☔', text: `Hoy hay un ${rain}% de lluvia: ¡paraguas en la mochila!` });
      if (tmin !== undefined && tmin <= 4) tips.push({ icon: '🧣', text: `Mínima de ${Math.round(tmin)}°: bufanda y abrigo.` });
      if (tmax >= 31) tips.push({ icon: '🥤', text: `Llegaremos a ${Math.round(tmax)}°: agua, gorra y sombra.` });
      if (uv >= 7) tips.push({ icon: '🧴', text: `Índice UV ${Math.round(uv)}: crema solar antes de salir.` });
      const j = d.time.indexOf(ymd(addDays(now, 1)));
      if (j > 0 && d.precipitation_probability_max[j] >= 60 && now.getHours() >= 17) tips.push({ icon: '🌧️', text: 'Mañana lloverá: dejad los chubasqueros preparados.' });
    }
    const tomorrow = startOfDay(addDays(now, 1));
    const occ = occurrences(allEvents(state), tomorrow, addDays(tomorrow, 1)).filter(o => !o.allDay);
    if (occ.length && occ[0].start.getHours() < 9 && now.getHours() >= 16) tips.push({ icon: '⏰', text: `Mañana se madruga: «${occ[0].ev.title}» a las ${hm(occ[0].start)}.` });
    for (const m of state.members || []) {
      if (!m.birthday) continue;
      const b = parseLocal(m.birthday);
      let next = new Date(now.getFullYear(), b.getMonth(), b.getDate());
      if (next < startOfDay(now)) next = new Date(now.getFullYear() + 1, b.getMonth(), b.getDate());
      const n = daysBetween(now, next);
      if (n === 0) tips.push({ icon: '🎉', text: `¡Hoy es el cumple de ${m.name}! Felicidades ${m.emoji || ''}` });
      else if (n > 0 && n <= 7) tips.push({ icon: '🎁', text: `El cumple de ${m.name} es en ${n} día${n > 1 ? 's' : ''}. ¿Regalo listo?` });
    }
    const pending = (state.shopping || []).filter(x => !x.done).length;
    if (pending >= 8) tips.push({ icon: '🛒', text: `La lista de la compra ya tiene ${pending} cosas.` });
    const t = ymd(now);
    if ((state.capsules || []).some(c => c.openDate === t)) tips.push({ icon: '💌', text: '¡Hoy se abre una cápsula del tiempo!' });
    const choresLeft = (state.chores || []).filter(c => !choreDone(c)).length;
    if (choresLeft && now.getHours() >= 18) tips.push({ icon: '🧹', text: `Quedan ${choresLeft} tareas por hacer hoy.` });
    if (!(state.meals || []).some(m => m.date === t) && now.getHours() >= 11 && now.getHours() < 21) tips.push({ icon: '🍲', text: '¿Qué cenamos hoy? El menú está vacío.' });
    return tips;
  }

  function choreDone(c, now = new Date()) {
    if (!c.lastDone) return false;
    const last = parseLocal(c.lastDone);
    if (c.freq === 'once') return true;
    if (c.freq === 'weekly') return +startOfWeek(last) === +startOfWeek(now);
    return c.lastDone === ymd(now);
  }
  function points(state, memberId) {
    return (state.pointsLog || []).filter(p => p.memberId === memberId).reduce((a, p) => a + p.points, 0);
  }
  /** Racha: días seguidos (hasta hoy o ayer) con puntos ganados. */
  function streak(state, memberId) {
    const days = new Set((state.pointsLog || []).filter(p => p.memberId === memberId && p.points > 0).map(p => p.date));
    let n = 0, d = new Date();
    if (!days.has(ymd(d))) d = addDays(d, -1);
    while (days.has(ymd(d))) { n++; d = addDays(d, -1); }
    return n;
  }

  // ------------------------------------------------------------ sonidos (sin ficheros: Web Audio)
  // Qué suena en la pantalla y cuándo. quiet: se calla en las horas de silencio.
  const SOUND_EVENTS = [
    { id: 'arrive', emoji: '🏡', label: 'Llega alguien', desc: 'ding · ding · DING', def: true, quiet: true },
    { id: 'leave', emoji: '👋', label: 'Se va alguien', desc: 'DING · ding · ding', def: false, quiet: true },
    { id: 'announce', emoji: '📣', label: 'Avisos desde el móvil', desc: '«¡A comer!», mensajes…', def: true, quiet: false },
    { id: 'reminder', emoji: '🔔', label: 'Recordatorio de un evento', desc: 'dos campanitas suaves', def: true, quiet: true },
    { id: 'timer', emoji: '⏲️', label: 'Fin del temporizador', desc: 'alarma', def: true, quiet: false },
    { id: 'note', emoji: '📝', label: 'Nota nueva en el muro', desc: 'plin', def: true, quiet: true },
    { id: 'rain', emoji: '☔', label: 'Hoy va a llover', desc: 'gotitas', def: true, quiet: true },
    { id: 'points', emoji: '⭐', label: 'Puntos, premios y ruleta', desc: '¡tachán!', def: true, quiet: true },
    { id: 'hour', emoji: '🕰️', label: 'Campanada cada hora', desc: 'dong · dong', def: false, quiet: true }
  ];
  // nombre del sonido → evento que lo controla
  const SOUND_OF = { arrive: 'arrive', leave: 'leave', chime: 'announce', bell: 'announce', reminder: 'reminder', alarm: 'timer', note: 'note', rain: 'rain', tada: 'points', tick: 'points', hour: 'hour' };
  // «familia Beneton» si hay apellido; si no, el nombre de la familia tal cual
  // «Bienvenido», «Bienvenida», «Bienvenidos» o «Bienvenidas» según el perfil (gender: 'm' | 'f')
  const welcomeWord = ms => {
    ms = (ms || []).filter(Boolean);
    const allF = ms.length && ms.every(m => m.gender === 'f'), anyUnknown = ms.some(m => m.gender !== 'f' && m.gender !== 'm');
    if (ms.length > 1) return allF ? 'Bienvenidas' : 'Bienvenidos';
    return allF ? 'Bienvenida' : anyUnknown ? 'Bienvenido/a' : 'Bienvenido';
  };
  const familyTitle = (st, capital) => { const s = ((st || FC.state || {}).settings) || {}, sur = String(s.familySurname || '').trim();
    return sur ? (capital ? 'Familia ' : 'familia ') + sur : (s.familyName || (capital ? 'Familia' : 'familia')); };
  const soundCfg = st => Object.assign({ volume: 0.8, quiet: true, quietFrom: '22:30', quietTo: '08:00', keepAwake: true, annSoundSec: 0, annShowSec: 120, arriveLoop: true, events: {} }, ((st || FC.state || {}).settings || {}).sounds || {});
  const soundOn = (st, id) => { const c = soundCfg(st), e = SOUND_EVENTS.find(x => x.id === id); return c.events[id] != null ? c.events[id] !== false : !e || e.def; };
  function inQuiet(st, d = new Date()) {
    const c = soundCfg(st); if (!c.quiet) return false;
    const m = d.getHours() * 60 + d.getMinutes(), p = t => { const [h, mi] = String(t).split(':').map(Number); return (h || 0) * 60 + (mi || 0); };
    const a = p(c.quietFrom), b = p(c.quietTo);
    return a <= b ? m >= a && m < b : m >= a || m < b;
  }

  let actx = null, master = null, keep = null;
  function ac() {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    if (!master) { master = actx.createGain(); master.connect(actx.destination); }
    const c = soundCfg();
    master.gain.value = FC.role === 'display' ? Math.max(0, Math.min(1, +c.volume)) * 1.2 : 0.7;
    return actx;
  }
  function tone(freqs, { dur = 0.35, gap = 0.12, type = 'sine', vol = 0.25 } = {}) {
    try {
      const a = ac(); let t = a.currentTime + 0.02;
      for (const f of freqs) {
        if (f) {
          const o = a.createOscillator(), g = a.createGain();
          o.type = type; o.frequency.value = f;
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
          o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
        }
        t += gap;
      }
    } catch (e) { /* sin audio */ }
  }
  // Campana: fundamental + armónicos que se apagan antes (suena a timbre, no a pitido)
  function bells(notes) {
    try {
      const a = ac(), t0 = a.currentTime + 0.03;
      for (const [f, at, vol, dur] of notes) {
        const t = t0 + at;
        for (const [mul, amp, d] of [[1, 1, 1], [2, 0.42, 0.55], [3, 0.2, 0.35], [4.16, 0.12, 0.22], [5.43, 0.06, 0.15]]) {
          const o = a.createOscillator(), g = a.createGain();
          o.type = 'sine'; o.frequency.value = f * mul;
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * amp, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0008, t + dur * d);
          o.connect(g).connect(master); o.start(t); o.stop(t + dur * d + 0.05);
        }
      }
    } catch (e) { /* sin audio */ }
  }
  function drops() {
    try {
      const a = ac(), t0 = a.currentTime + 0.03;
      for (let k = 0; k < 7; k++) {
        const t = t0 + k * 0.17 + Math.random() * 0.08, f = 1400 + Math.random() * 1600;
        const o = a.createOscillator(), g = a.createGain();
        o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.12);
        g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        o.connect(g).connect(master); o.start(t); o.stop(t + 0.16);
      }
    } catch (e) { /* sin audio */ }
  }
  const SOUNDS = {
    arrive: () => bells([[523.25, 0, 0.18, 1.4], [659.25, 0.42, 0.26, 1.6], [1046.5, 0.84, 0.42, 2.8]]),
    leave: () => bells([[1046.5, 0, 0.3, 1.4], [659.25, 0.42, 0.22, 1.4], [523.25, 0.84, 0.16, 2]]),
    reminder: () => bells([[880, 0, 0.26, 1.6], [659.25, 0.32, 0.22, 2]]),
    note: () => bells([[1318.5, 0, 0.18, 0.9], [1760, 0.09, 0.14, 1.1]]),
    hour: () => bells([[392, 0, 0.36, 3.2], [392, 1.3, 0.3, 3.2]]),
    rain: drops,
    chime: () => tone([880, 1108.7, 1318.5], { dur: 1.2, gap: 0.18, vol: 0.22 }),
    bell: () => tone([659.3, 523.3, 659.3, 523.3], { dur: 0.9, gap: 0.32, type: 'triangle', vol: 0.3 }),
    pop: () => tone([660, 990], { dur: 0.18, gap: 0.07, vol: 0.18 }),
    tick: () => tone([1200], { dur: 0.05, gap: 0, vol: 0.12 }),
    alarm: () => tone([988, 0, 988, 0, 988, 0, 1318], { dur: 0.2, gap: 0.22, type: 'square', vol: 0.12 }),
    tada: () => tone([523.3, 659.3, 784, 1046.5], { dur: 0.5, gap: 0.1, type: 'triangle', vol: 0.22 })
  };
  // En la pantalla mandan los ajustes de Sonidos; en el móvil solo el interruptor general
  const play = (name, opt = {}) => {
    const st = FC.state; if (st && st.settings && st.settings.sound === false && !opt.force) return;
    if (FC.role === 'display' && !opt.force) {
      const ev = SOUND_OF[name], e = SOUND_EVENTS.find(x => x.id === ev);
      if (ev && !soundOn(st, ev)) return;
      if ((!e || e.quiet) && inQuiet(st)) return;
    }
    (SOUNDS[name] || SOUNDS.pop)();
  };
  // Un murmullo inaudible mantiene despierto el altavoz Bluetooth (si no, se come el principio de cada sonido)
  function keepAwake(on) {
    try {
      if (on && !keep) { const a = ac(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 24; g.gain.value = 0.0012; o.connect(g).connect(a.destination); o.start(); keep = { o, g }; }
      else if (!on && keep) { keep.o.stop(); keep = null; }
    } catch (e) { /* sin audio */ }
  }

  // ------------------------------------------------------------ toasts y confeti
  function toast(text, kind = '') {
    let host = document.getElementById('toasts');
    if (!host) { host = document.createElement('div'); host.id = 'toasts'; document.body.appendChild(host); }
    const t = document.createElement('div');
    t.className = 'toast glass no-refract ' + kind;
    t.textContent = text;
    host.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, 3200);
  }
  function confetti(n = 60) {
    const cols = ['#ff6b9a', '#ffd166', '#5cf2a5', '#7ee0ff', '#c9a7ff', '#ffa94d'];
    const lite = document.documentElement.classList.contains('q-lite');
    n = lite ? Math.min(n, 35) : n;
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.className = 'confetti';
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = cols[i % cols.length];
      c.style.setProperty('--dx', (Math.random() * 200 - 100) + 'px');
      c.style.setProperty('--rot', (Math.random() * 1080 - 540) + 'deg');
      c.style.animationDuration = 2.2 + Math.random() * 2 + 's';
      c.style.animationDelay = Math.random() * 0.6 + 's';
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 5200);
    }
  }

  // ------------------------------------------------------------ conexión
  const listeners = {};
  const FC = {
    state: null, weather: null, role: null, offset: 0, connected: false, ws: null,
    token: localStorage.getItem('fc_token') || '',
    on(t, fn) { (listeners[t] = listeners[t] || []).push(fn); return fn; },
    emit(t, d) { (listeners[t] || []).forEach(fn => { try { fn(d); } catch (e) { console.error(e); } }); },
    now() { return Date.now() + this.offset; },
    send(msg) { if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(msg)); return true; } toast('Sin conexión con el calendario…', 'warn'); return false; },
    add(col, item) { return this.send({ t: 'op', col, op: 'add', item }); },
    update(col, id, patch) { return this.send({ t: 'op', col, op: 'update', id, patch }); },
    remove(col, id) { return this.send({ t: 'op', col, op: 'remove', id }); },
    merge(col, patch) { return this.send({ t: 'op', col, op: 'merge', patch }); },
    act(a, data = {}) { return this.send(Object.assign({ t: 'act', a }, data)); },
    member(id) { return (this.state && this.state.members || []).find(m => m.id === id); },
    guest(id) { return (this.state && this.state.guests || []).find(m => m.id === id); },
    person(id) { return this.member(id) || this.guest(id); }, // familia o invitado
    connect(role) {
      this.role = role;
      let delay = 800;
      const open = () => {
        const proto = location.protocol === 'https:' ? 'wss' : 'ws';
        const ws = new WebSocket(`${proto}://${location.host}/ws?role=${role}${this.token ? '&token=' + encodeURIComponent(this.token) : ''}`);
        this.ws = ws;
        ws.onopen = () => { delay = 800; };
        ws.onmessage = e => {
          let m; try { m = JSON.parse(e.data); } catch (_) { return; }
          if (m.t === 'hello') {
            if (checkVersion(m.v)) return;
            this.state = m.state; this.weather = m.weather; this.presence = m.presence || null; this.speaker = m.speaker || null; this.tv = m.tv || null; this.offset = m.serverTime - Date.now();
            this.connected = true; this.emit('connected', m); this.emit('change', '*');
          } else if (m.t === 'col') {
            if (this.state) { this.state[m.col] = m.value; this.emit('change', m.col); }
          } else if (m.t === 'weather') {
            this.weather = m.weather; this.emit('change', 'weather');
          } else if (m.t === 'tv') {
            this.tv = m.s; this.emit('tv', m.s);
          } else if (m.t === 'voice') {
            this.voice = m.s; this.emit('voice', m.s);
          } else if (m.t === 'scrollables') {
            this.scrollables = m; this.emit('scrollables', m);
          } else if (m.t === 'sysInfo') {
            this.sys = m.info; this.emit('sysInfo', m.info);
          } else if (m.t === 'cloudInfo') {
            this.emit('cloudInfo', m.info);
          } else if (m.t === 'voiceRes') {
            this.emit('voiceRes', m);
          } else if (m.t === 'speaker') {
            this.speaker = m.s; this.emit('speaker', m.s);
          } else if (m.t === 'presence') {
            this.presence = m.p; this.emit('presence', m.p);
          } else if (m.t === 'toast') {
            toast(m.text, m.kind);
          } else this.emit(m.t, m);
        };
        ws.onclose = ev => {
          const was = this.connected;
          this.connected = false;
          if (was) this.emit('disconnected');
          // Este móvil ha sido desconectado desde Ajustes (o su emparejamiento ya no vale)
          if (ev.code === 4001) return this.emit('revoked');
          if (role === 'remote' && delay > 3000) fetch('/api/session', { headers: this.token ? { Authorization: 'Bearer ' + this.token } : {} })
            .then(r => r.json()).then(r => { if (r && r.ok === false) this.emit('revoked'); }).catch(() => {});
          setTimeout(open, delay);
          delay = Math.min(delay * 1.7, 15000);
        };
      };
      open();
    }
  };

  // ------------------------------------------------------------ actualización automática
  // Si el servidor tiene una versión nueva de la app, la página se recarga sola (también al volver a abrir la app).
  const inBrowser = typeof document !== 'undefined' && !!document.querySelector;
  const MY_VERSION = inBrowser ? ((document.querySelector('meta[name="fc-version"]') || {}).content || '') : '';
  function checkVersion(v) {
    if (!v || !MY_VERSION || v === MY_VERSION) return false;
    // Evita bucles si algo intermedio sigue sirviendo la página vieja
    const k = 'fc_reload_' + v, n = +(sessionStorage.getItem(k) || 0);
    if (n >= 2) return false;
    sessionStorage.setItem(k, n + 1);
    try { toast('✨ Hay una versión nueva. Actualizando…'); } catch (e) {}
    setTimeout(() => FC.reload(), 600);
    return true;
  }
  FC.version = MY_VERSION;
  FC.reload = () => {
    const u = new URL(location.href);
    u.searchParams.set('_', Date.now().toString(36)); // dirección nueva: se salta cualquier caché
    location.replace(u.toString());
  };
  let lastCheck = 0;
  const checkRemote = () => {
    if (Date.now() - lastCheck < 15000) return;
    lastCheck = Date.now();
    fetch('/api/version', { cache: 'no-store' }).then(r => r.json()).then(r => checkVersion(r.v)).catch(() => {});
  };
  if (inBrowser) {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkRemote(); });
    window.addEventListener('pageshow', e => { if (e.persisted) checkRemote(); });
    // Limpia el «?_=» de la dirección tras recargar
    if (/[?&]_=/.test(location.search)) { const u = new URL(location.href); u.searchParams.delete('_'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
  }

  window.FC = FC;
  Object.assign(FC, {
    html, raw, esc, $, $$, uid, pad, ymd, hm, localStr, parseLocal, addDays, startOfDay, sameDay, daysBetween, startOfWeek, fmt, cap,
    initialsMap, splitInitials, withInitials, initialsOf,
    SOUND_EVENTS, soundCfg, soundOn, inQuiet, keepAwake, familyTitle, welcomeWord,
    BASE_TYPES, NOTIFY_DEFAULTS, eventTypes, typeOf, typeInfo, notifyRule,
    DAYS, DAYS_SHORT, MONTHS, relDay, inWords, ago, mmss, occurrences, allEvents, eventTitle, wIcon, wText,
    questionOfDay, quoteOfDay, MOODS, MOOD_LABEL, STATUSES, NOTE_COLORS, smartTips, assistantTips, choreDone, points, streak,
    play, toast, confetti, dayOfYear
  });
})();

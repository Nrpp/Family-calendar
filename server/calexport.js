'use strict';
// Exporta los eventos del calendario familiar en formato iCalendar (.ics) para suscribirse desde
// el calendario del iPhone, Google Calendar, Outlook… Solo lectura: los eventos se crean en la app.
// No incluye los eventos que vienen de calendarios externos (ya están en su calendario original).

const SYS_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } })();
// Zona horaria: la de la ubicación del tiempo (más fiable que la de la Raspberry); si es UTC, horas «flotantes»
let TZ = SYS_TZ;
const isUtc = z => !z || /^(Etc\/)?(UTC|GMT|Universal|Zulu)$/i.test(z);
const tzp = () => isUtc(TZ) ? '' : ';TZID=' + TZ;
const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Las líneas de más de 75 bytes se parten (RFC 5545), sin cortar caracteres UTF-8
function fold(line) {
  const out = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const dateOnly = s => String(s).slice(0, 10).replace(/-/g, '');
const localDT = s => { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/); return m ? `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}00` : null; };
const stamp = t => new Date(t || Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const addDay = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); const x = new Date(Date.UTC(y, m - 1, d + 1)); return x.toISOString().slice(0, 10).replace(/-/g, ''); };

function rrule(ev) {
  const r = ev.repeat || {};
  if (!r.freq || r.freq === 'none') return null;
  const parts = ['FREQ=' + r.freq.toUpperCase()];
  if (r.interval > 1) parts.push('INTERVAL=' + r.interval);
  if (r.freq === 'weekly' && Array.isArray(r.byday) && r.byday.length) parts.push('BYDAY=' + r.byday.map(d => WD[d]).filter(Boolean).join(','));
  if (r.count) parts.push('COUNT=' + r.count);
  else if (r.until) parts.push('UNTIL=' + (ev.allDay ? dateOnly(r.until) : dateOnly(r.until) + 'T235959Z'));
  return 'RRULE:' + parts.join(';');
}

function vevent(ev, state) {
  const L = [];
  const title = (ev.emoji ? ev.emoji + ' ' : '') + ev.title;
  L.push('BEGIN:VEVENT', 'UID:' + ev.id + '@calendario-familiar', 'DTSTAMP:' + stamp(ev.updated || ev.created));
  if (ev.allDay) {
    L.push('DTSTART;VALUE=DATE:' + dateOnly(ev.start));
    L.push('DTEND;VALUE=DATE:' + addDay(ev.end && ev.end >= ev.start ? ev.end : ev.start));
  } else {
    const s = localDT(ev.start); if (!s) return [];
    const e = localDT(ev.end) || s;
    L.push(`DTSTART${tzp()}:${s}`, `DTEND${tzp()}:${e > s ? e : s}`);
  }
  const rr = rrule(ev); if (rr) L.push(rr);
  for (const x of ev.exdates || []) L.push(ev.allDay ? 'EXDATE;VALUE=DATE:' + dateOnly(x) : `EXDATE${tzp()}:${dateOnly(x)}T${(localDT(ev.start) || 'T000000').slice(9)}`);
  L.push('SUMMARY:' + esc(title));
  if (ev.location) L.push('LOCATION:' + esc(ev.location));
  const who = (ev.memberIds || []).map(id => (state.members || []).find(m => m.id === id)).filter(Boolean).map(m => m.name);
  const desc = [ev.notes, who.length ? 'Para: ' + who.join(', ') : ''].filter(Boolean).join('\n');
  if (desc) L.push('DESCRIPTION:' + esc(desc));
  const types = { examen: 'Examen', tarea: 'Tarea', cumple: 'Cumpleaños' };
  const t = ev.type && (types[ev.type] || ((state.settings.customTypes || []).find(c => c.id === ev.type) || {}).name);
  if (t) L.push('CATEGORIES:' + esc(t));
  if (typeof ev.reminderMin === 'number' && ev.reminderMin >= 0) {
    L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(title), `TRIGGER:-PT${ev.reminderMin}M`, 'END:VALARM');
  }
  L.push('END:VEVENT');
  return L;
}

function birthdays(state) {
  return (state.members || []).filter(m => m.birthday && /^\d{4}-\d{2}-\d{2}$/.test(m.birthday))
    .map(m => ({ id: 'bday-' + m.id, title: 'Cumple de ' + m.name, emoji: '🎂', start: m.birthday, end: m.birthday, allDay: true, memberIds: [m.id], repeat: { freq: 'yearly', interval: 1 }, type: 'cumple' }));
}

// member: si se indica, solo sus eventos y los de toda la familia (sin persona)
function buildIcs(state, { member, single, tz } = {}) {
  TZ = !isUtc(tz) ? tz : SYS_TZ;
  let evs = single ? [single] : (state.events || []).concat(birthdays(state));
  if (member && !single) evs = evs.filter(e => !(e.memberIds || []).length || e.memberIds.includes(member) || e.type === 'cumple');
  const fam = state.settings.familyName || 'Familia';
  const who = member && (state.members || []).find(m => m.id === member);
  const name = who ? `${fam} · ${who.name}` : fam;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Calendario familiar//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (!single) L.push('X-WR-CALNAME:' + esc(name), ...(isUtc(TZ) ? [] : ['X-WR-TIMEZONE:' + TZ]), 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M');
  for (const ev of evs) L.push(...vevent(ev, state));
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

module.exports = { buildIcs };

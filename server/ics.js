'use strict';
// Importador ICS minimalista (Google Calendar, iCloud, Outlook "dirección secreta en formato iCal").
// Soporta: DTSTART/DTEND (fecha, UTC o TZID), SUMMARY, LOCATION, DESCRIPTION,
// RRULE (FREQ, INTERVAL, COUNT, UNTIL, BYDAY semanal) y EXDATE.

const pad = n => String(n).padStart(2, '0');
const localStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function unfold(text) {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

function unescape(v) {
  return v.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

/** Convierte un valor DATE/DATE-TIME de ICS a { date, allDay } en hora local del servidor. */
function parseDate(value, params) {
  const v = value.trim();
  if (/^\d{8}$/.test(v) || (params && /VALUE=DATE(?!-)/.test(params))) {
    return { str: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, allDay: true };
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  let d;
  if (m[7]) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
  else d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)); // TZID: se asume la zona local
  return { str: localStr(d), allDay: false };
}

const DAYMAP = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function parseRRule(rule) {
  const p = {};
  for (const part of rule.split(';')) {
    const [k, v] = part.split('=');
    if (k && v) p[k.toUpperCase()] = v;
  }
  const freq = (p.FREQ || '').toLowerCase();
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(freq)) return { freq: 'none' };
  const r = { freq, interval: Math.max(1, parseInt(p.INTERVAL || '1', 10)) };
  if (p.COUNT) r.count = parseInt(p.COUNT, 10);
  if (p.UNTIL) { const u = parseDate(p.UNTIL); if (u) r.until = u.str.slice(0, 10); }
  if (p.BYDAY && freq === 'weekly') {
    r.byday = p.BYDAY.split(',').map(x => DAYMAP[x.replace(/^[+-]?\d+/, '')]).filter(x => x !== undefined);
  }
  return r;
}

function parseICS(text, feed) {
  const out = [];
  let cur = null;
  for (const raw of unfold(text)) {
    const line = raw.trimEnd();
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.start && cur.status !== 'CANCELLED') {
        out.push({
          id: 'ics-' + (feed.id || '') + '-' + (cur.uid || out.length) + (cur.recurrenceId ? '-' + cur.recurrenceId : ''),
          title: cur.title || '(sin título)',
          start: cur.allDay ? cur.start.slice(0, 10) : cur.start,
          end: cur.end ? (cur.allDay ? cur.end.slice(0, 10) : cur.end) : '',
          allDay: !!cur.allDay,
          location: cur.location || '',
          notes: cur.notes || '',
          memberIds: feed.memberId ? [feed.memberId] : [],
          type: feed.type || undefined,
          repeat: cur.repeat || { freq: 'none' },
          exdates: cur.exdates,
          external: feed.name || 'ICS',
          feedId: feed.id || '',
          uid: cur.uid || '',
          override: !!cur.recurrenceId,
          readonly: true
        });
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const left = line.slice(0, idx);
    const value = line.slice(idx + 1);
    const [name, ...paramsArr] = left.split(';');
    const params = paramsArr.join(';');
    switch (name.toUpperCase()) {
      case 'UID': cur.uid = value; break;
      case 'SUMMARY': cur.title = unescape(value); break;
      case 'LOCATION': cur.location = unescape(value); break;
      case 'DESCRIPTION': cur.notes = unescape(value).slice(0, 500); break;
      case 'STATUS': cur.status = value.toUpperCase(); break;
      case 'RECURRENCE-ID': cur.recurrenceId = value; break;
      case 'DTSTART': { const d = parseDate(value, params); if (d) { cur.start = d.str; cur.allDay = d.allDay; } break; }
      case 'DTEND': { const d = parseDate(value, params); if (d) cur.end = d.str; break; }
      case 'RRULE': cur.repeat = parseRRule(value); break;
      case 'EXDATE': for (const v of value.split(',')) { const d = parseDate(v, params); if (d) cur.exdates.push(d.str.slice(0, 10)); } break;
    }
  }
  // En ICS el DTEND de un evento de día completo es exclusivo: lo pasamos a inclusivo.
  for (const e of out) {
    if (e.allDay && e.end) {
      const [y, m, d] = e.end.split('-').map(Number);
      const dt = new Date(y, m - 1, d - 1);
      e.end = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
      if (e.end < e.start) e.end = e.start;
    }
  }
  // Descartamos eventos puntuales muy antiguos para ahorrar memoria en la Pi.
  const cutoff = new Date(); cutoff.setMonth(cutoff.getMonth() - 3);
  const cut = localStr(cutoff);
  return out.filter(e => e.repeat.freq !== 'none' || (e.end || e.start) >= cut.slice(0, 10)).slice(0, 3000);
}

async function fetchFeeds(feeds) {
  const all = [];
  for (const feed of feeds || []) {
    if (!feed || !feed.url) continue;
    try {
      const url = feed.url.replace(/^webcal:\/\//i, 'https://');
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 20000);
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      all.push(...parseICS(await res.text(), feed));
    } catch (e) {
      console.warn('[ics] Error con', feed.name || feed.url, '-', e.message);
    }
  }
  return all;
}

module.exports = { parseICS, fetchFeeds };

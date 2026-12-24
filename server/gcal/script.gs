/**
 * Calendario familiar → Google Calendar
 * Este script deja que tu calendario familiar cree, cambie y borre eventos en TUS calendarios de Google.
 * Solo responde a quien conozca la CLAVE de abajo (la tiene tu Raspberry). No hace nada más.
 */
const CLAVE = '__CLAVE__';

function doGet() {
  return ContentService.createTextOutput('Calendario familiar: conectado ✔');
}

function doPost(e) {
  let r;
  try { r = run_(JSON.parse(e.postData.contents)); }
  catch (err) { r = { error: String((err && err.message) || err) }; }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

function run_(q) {
  if (!q || q.key !== CLAVE) return { error: 'clave' };
  if (q.a === 'list') {
    return {
      tz: Session.getScriptTimeZone(),
      calendars: CalendarApp.getAllCalendars().map(c => ({ id: c.getId(), name: c.getName(), owned: c.isOwnedByMe() }))
    };
  }
  const cal = CalendarApp.getCalendarById(q.cal);
  if (!cal) return { error: 'No encuentro ese calendario en tu cuenta de Google' };
  if (q.a === 'delete') { borrar_(cal, q.id); return { ok: true }; }
  if (q.a === 'save') {
    if (q.id) borrar_(cal, q.id);
    return { ok: true, id: crear_(cal, q.ev) };
  }
  return { error: 'Acción desconocida' };
}

function borrar_(cal, id) {
  try { const s = cal.getEventSeriesById(id); if (s) { s.deleteEventSeries(); return; } } catch (e) {}
  try { const ev = cal.getEventById(id); if (ev) ev.deleteEvent(); } catch (e) {}
}

function fecha_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) throw new Error('Fecha no válida: ' + s);
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
}

function crear_(cal, ev) {
  const opt = { location: ev.location || '', description: ev.notes || '' };
  const title = (ev.emoji ? ev.emoji + ' ' : '') + ev.title;
  const s = fecha_(ev.start), e = fecha_(ev.end || ev.start);
  const r = ev.repeat || {};
  let rec = null;
  if (r.freq && r.freq !== 'none') {
    rec = CalendarApp.newRecurrence();
    let rule = r.freq === 'daily' ? rec.addDailyRule() : r.freq === 'weekly' ? rec.addWeeklyRule() : r.freq === 'monthly' ? rec.addMonthlyRule() : rec.addYearlyRule();
    if (r.interval > 1) rule = rule.interval(r.interval);
    const W = CalendarApp.Weekday, days = [W.SUNDAY, W.MONDAY, W.TUESDAY, W.WEDNESDAY, W.THURSDAY, W.FRIDAY, W.SATURDAY];
    if (r.freq === 'weekly' && r.byday && r.byday.length) rule = rule.onlyOnWeekdays(r.byday.map(d => days[d]));
    if (r.until) rule = rule.until(fecha_(r.until + 'T23:59'));
  }
  let out;
  if (ev.allDay) {
    const end = new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1);
    if (rec) out = cal.createAllDayEventSeries(title, s, rec, opt);
    else if (end - s > 864e5) out = cal.createAllDayEvent(title, s, end, opt);
    else out = cal.createAllDayEvent(title, s, opt);
  } else {
    out = rec ? cal.createEventSeries(title, s, e > s ? e : new Date(+s + 3600e3), rec, opt) : cal.createEvent(title, s, e > s ? e : new Date(+s + 3600e3), opt);
  }
  if (typeof ev.reminderMin === 'number' && ev.reminderMin >= 0) {
    try { out.removeAllReminders(); out.addPopupReminder(ev.reminderMin); } catch (x) {}
  }
  return out.getId();
}

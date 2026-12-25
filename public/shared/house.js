/* Herramientas de casa: despensa, medicinas, recibos, plantas… Cada una es una lista con campos y,
   si tiene fechas, el motor calcula qué toca o qué vence. Lo usan el mando, la pantalla y los avisos. */
(function () {
  const FC = window.FC;
  const { ymd, parseLocal, addDays, startOfDay, daysBetween } = FC;
  const today = () => startOfDay(new Date());
  const addMonths = (d, n) => { const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate(); return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last)); };
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; };
  const euro = n => (Math.round(num(n) * 100) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const WD = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const lines = s => String(s || '').split(/\n|,(?![^(]*\))/).map(x => x.trim()).filter(Boolean);
  const times = s => String(s || '').split(/[\s,;y]+/).map(x => x.trim()).filter(x => /^\d{1,2}:\d{2}$/.test(x)).map(x => x.padStart(5, '0')).sort();
  const every = (last, days) => last && num(days) > 0 ? addDays(parseLocal(last), num(days)) : null;

  // Campos: text, area, date, datetime, num, money, member (vacío = todos), select (opts), days (días de la semana), url, tel
  const GROUPS = [['casa', '🏠 Casa'], ['salud', '🩺 Salud'], ['dinero', '💶 Dinero'], ['ocio', '🎬 Ocio y planes'], ['peques', '🧒 Peques y hábitos']];
  const TOOLS = [
    // ---------------------------------------------------------------- casa
    { id: 'despensa', col: 'pantry', icon: '🥫', label: 'Despensa', group: 'casa', hint: 'Lo que hay en casa y cuándo caduca. Te avisa 3 días antes.',
      fields: [{ k: 'text', t: 'text', l: 'Producto', req: 1, ph: 'Yogures' }, { k: 'qty', t: 'text', l: 'Cantidad', ph: '6' }, { k: 'where', t: 'select', l: 'Dónde', opts: ['nevera', 'congelador', 'despensa', 'otro'] }, { k: 'expiry', t: 'date', l: 'Caduca' }],
      sub: i => [i.qty, i.where].filter(Boolean).join(' · '),
      due: i => i.expiry ? { date: parseLocal(i.expiry), warn: 3, word: 'caduca' } : null,
      acts: [{ id: 'gone', l: '✔️ Gastado', run: (i, x) => { x.remove(); x.ask(`¿Añadir «${i.text}» a la compra?`) && x.shop(i.text); } }] },
    { id: 'habitual', col: 'staples', icon: '⭐', label: 'Compra habitual', group: 'casa', hint: 'Lo que compráis siempre: un toque y va a la lista de la compra.',
      fields: [{ k: 'text', t: 'text', l: 'Producto', req: 1, ph: 'Leche' }, { k: 'qty', t: 'text', l: 'Cantidad', ph: '2' }],
      sub: i => i.qty ? '× ' + i.qty : '',
      acts: [{ id: 'shop', l: '🛒 A la compra', run: (i, x) => { x.shop(i.text, i.qty); x.toast(`«${i.text}» en la compra`); } }],
      bulk: { l: '🛒 Añadir todo a la compra', run: (items, x) => { items.forEach(i => x.shop(i.text, i.qty)); x.toast(`${items.length} cosas en la compra`); } } },
    { id: 'plantas', col: 'plants', icon: '🪴', label: 'Plantas', group: 'casa', hint: 'Cada cuántos días se riega cada una. Avisa el día que toca.',
      fields: [{ k: 'text', t: 'text', l: 'Planta', req: 1, ph: 'Potus del salón' }, { k: 'every', t: 'num', l: 'Regar cada (días)', ph: '7' }, { k: 'last', t: 'date', l: 'Última vez regada', def: 'today' }],
      sub: i => i.every ? `Cada ${i.every} días` : '',
      due: i => { const d = every(i.last, i.every); return d ? { date: d, warn: 0, word: 'toca regar' } : null; },
      acts: [{ id: 'water', l: '💧 Regada', run: (i, x) => x.patch({ last: ymd(today()) }) }] },
    { id: 'mantenimiento', col: 'maint', icon: '🔧', label: 'Mantenimiento', group: 'casa', hint: 'Filtros, caldera, aire acondicionado, limpiar el horno…',
      fields: [{ k: 'text', t: 'text', l: 'Tarea', req: 1, ph: 'Revisar la caldera' }, { k: 'months', t: 'num', l: 'Cada (meses)', ph: '12' }, { k: 'last', t: 'date', l: 'Última vez', def: 'today' }, { k: 'notes', t: 'area', l: 'Notas', ph: 'Teléfono del técnico, modelo del filtro…' }],
      sub: i => i.months ? `Cada ${i.months} ${+i.months === 1 ? 'mes' : 'meses'}` : '',
      due: i => i.last && num(i.months) > 0 ? { date: addMonths(parseLocal(i.last), num(i.months)), warn: 7, word: 'toca' } : null,
      acts: [{ id: 'done', l: '✔️ Hecho', run: (i, x) => x.patch({ last: ymd(today()) }) }] },
    { id: 'mascotas', col: 'pets', icon: '🐾', label: 'Mascotas', group: 'casa', hint: 'Vacunas, pipetas, peluquería, comprar pienso…',
      fields: [{ k: 'pet', t: 'text', l: 'Mascota', req: 1, ph: 'Toby' }, { k: 'text', t: 'text', l: 'Qué', req: 1, ph: 'Pipeta antiparasitaria' }, { k: 'every', t: 'num', l: 'Cada (días)', ph: '30' }, { k: 'last', t: 'date', l: 'Última vez', def: 'today' }, { k: 'date', t: 'date', l: '…o en una fecha fija (vacuna, veterinario)' }],
      title: i => `${i.pet}: ${i.text}`, sub: i => i.every ? `Cada ${i.every} días` : '',
      due: i => { const d = i.date ? parseLocal(i.date) : every(i.last, i.every); return d ? { date: d, warn: 2, word: 'toca' } : null; },
      acts: [{ id: 'done', l: '✔️ Hecho', run: (i, x) => x.patch(i.date && !i.every ? { date: '' } : { last: ymd(today()) }) }] },
    { id: 'coche', col: 'car', icon: '🚗', label: 'Coche', group: 'casa', hint: 'ITV, seguro, revisión, impuesto… Avisa con un mes de margen.',
      fields: [{ k: 'text', t: 'select', l: 'Qué', opts: ['ITV', 'Seguro', 'Revisión', 'Impuesto de circulación', 'Ruedas', 'Otro'] }, { k: 'car', t: 'text', l: 'Coche', ph: 'El rojo' }, { k: 'date', t: 'date', l: 'Fecha límite', req: 1 }, { k: 'notes', t: 'area', l: 'Notas', ph: 'Taller, kilómetros, póliza…' }],
      title: i => i.text + (i.car ? ' · ' + i.car : ''),
      due: i => i.date ? { date: parseLocal(i.date), warn: 30, word: 'vence' } : null,
      acts: [{ id: 'renew', l: '🔁 Renovado (+1 año)', run: (i, x) => x.patch({ date: ymd(addMonths(parseLocal(i.date) || today(), 12)) }) }] },
    { id: 'donde', col: 'stash', icon: '📦', label: '¿Dónde está?', group: 'casa', hint: 'Dónde guardáis las cosas: la escalera, los adornos de Navidad, el libro de familia…',
      fields: [{ k: 'text', t: 'text', l: 'Cosa', req: 1, ph: 'Adornos de Navidad' }, { k: 'where', t: 'text', l: 'Dónde está', req: 1, ph: 'Trastero, caja azul de arriba' }],
      sub: i => '📍 ' + (i.where || '') },
    { id: 'contactos', col: 'contacts', icon: '☎️', label: 'Contactos útiles', group: 'casa', hint: 'Pediatra, colegio, fontanero, la canguro… Con botón de llamar.',
      fields: [{ k: 'text', t: 'text', l: 'Nombre', req: 1, ph: 'Pediatra · Dra. López' }, { k: 'tel', t: 'tel', l: 'Teléfono', ph: '600 000 000' }, { k: 'role', t: 'select', l: 'Tipo', opts: ['Salud', 'Colegio', 'Casa y reparaciones', 'Familia y amigos', 'Urgencias', 'Otro'] }, { k: 'notes', t: 'area', l: 'Notas', ph: 'Horario, dirección…' }],
      sub: i => [i.role, i.tel].filter(Boolean).join(' · '), sort: (a, b) => String(a.role).localeCompare(String(b.role)) || String(a.text).localeCompare(String(b.text)) },
    { id: 'prestamos', col: 'loans', icon: '🤝', label: 'Préstamos', group: 'casa', hint: 'Lo que habéis dejado (o os han dejado) y a quién.',
      fields: [{ k: 'text', t: 'text', l: 'Qué', req: 1, ph: 'Taladro' }, { k: 'who', t: 'text', l: '¿A quién? / ¿De quién?', req: 1, ph: 'Vecino del 2ºB' }, { k: 'dir', t: 'select', l: 'Sentido', opts: ['Lo hemos dejado', 'Nos lo han dejado'] }, { k: 'back', t: 'date', l: 'Devolver antes del' }],
      sub: i => `${i.dir === 'Nos lo han dejado' ? '⬅️ De' : '➡️ A'} ${i.who}`,
      due: i => i.back ? { date: parseLocal(i.back), warn: 1, word: 'devolver' } : null,
      acts: [{ id: 'back', l: '✔️ Devuelto', run: (i, x) => x.remove() }] },
    { id: 'basura', col: 'bins', icon: '🗑️', label: 'Basura y reciclaje', group: 'casa', hint: 'Qué contenedor se saca cada noche. Sale en la pantalla y avisa por la tarde.',
      fields: [{ k: 'text', t: 'select', l: 'Contenedor', opts: ['🟤 Orgánico', '🟡 Envases', '🔵 Papel', '🟢 Vidrio', '⚫ Resto', '♻️ Punto limpio'] }, { k: 'days', t: 'days', l: 'Qué días se saca' }],
      sub: i => (i.days || []).map(d => WD[d]).join(', ') },
    // ---------------------------------------------------------------- salud
    { id: 'medicinas', col: 'meds', icon: '💊', label: 'Medicinas', group: 'salud', hint: 'Tratamientos con sus horas: avisa a la hora de cada toma y marca las tomadas.',
      fields: [{ k: 'text', t: 'text', l: 'Medicina', req: 1, ph: 'Amoxicilina' }, { k: 'member', t: 'member', l: 'Para' }, { k: 'times', t: 'text', l: 'Horas de las tomas', ph: '08:00, 16:00, 00:00', req: 1 }, { k: 'dose', t: 'text', l: 'Dosis', ph: '5 ml' }, { k: 'until', t: 'date', l: 'Hasta el día' }],
      sub: i => [i.dose, times(i.times).join(' · '), i.until ? 'hasta el ' + parseLocal(i.until).getDate() + '/' + (parseLocal(i.until).getMonth() + 1) : ''].filter(Boolean).join(' · '),
      acts: [] },
    { id: 'botiquin', col: 'medkit', icon: '🩹', label: 'Botiquín', group: 'salud', hint: 'Lo que hay en el botiquín y cuándo caduca.',
      fields: [{ k: 'text', t: 'text', l: 'Medicamento', req: 1, ph: 'Paracetamol 1 g' }, { k: 'qty', t: 'text', l: 'Quedan', ph: '10 pastillas' }, { k: 'expiry', t: 'date', l: 'Caduca' }],
      sub: i => i.qty || '',
      due: i => i.expiry ? { date: parseLocal(i.expiry), warn: 30, word: 'caduca' } : null,
      acts: [{ id: 'gone', l: '✔️ Se acabó', run: (i, x) => { x.remove(); x.ask(`¿Añadir «${i.text}» a la compra?`) && x.shop(i.text); } }] },
    { id: 'citas', col: 'health', icon: '🩺', label: 'Citas médicas', group: 'salud', hint: 'Médico, dentista, vacunas… Avisa el día antes y guarda el historial.',
      fields: [{ k: 'text', t: 'text', l: 'Qué', req: 1, ph: 'Pediatra · vacuna de los 4 años' }, { k: 'member', t: 'member', l: 'Quién' }, { k: 'at', t: 'datetime', l: 'Cuándo', req: 1 }, { k: 'where', t: 'text', l: 'Dónde', ph: 'Centro de salud' }, { k: 'notes', t: 'area', l: 'Notas', ph: 'Llevar la cartilla…' }],
      sub: i => [i.at ? FC.cap(FC.fmt(parseLocal(i.at), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) : '', i.where].filter(Boolean).join(' · '),
      due: i => i.at && parseLocal(i.at) >= addDays(today(), -0) ? { date: parseLocal(i.at), warn: 1, word: 'cita' } : null,
      past: i => i.at && parseLocal(i.at) < today() },
    { id: 'documentos', col: 'docs', icon: '📄', label: 'Documentos', group: 'salud', hint: 'DNI, pasaporte, tarjeta sanitaria, seguros… Avisa un mes antes de que caduquen. No guardes aquí números.',
      fields: [{ k: 'text', t: 'select', l: 'Documento', opts: ['DNI', 'Pasaporte', 'Carné de conducir', 'Tarjeta sanitaria', 'Seguro de hogar', 'Seguro de vida', 'Otro'] }, { k: 'member', t: 'member', l: 'De' }, { k: 'expiry', t: 'date', l: 'Caduca', req: 1 }, { k: 'notes', t: 'text', l: 'Nota', ph: 'Pedir cita en la web' }],
      due: i => i.expiry ? { date: parseLocal(i.expiry), warn: 30, word: 'caduca' } : null },
    // ---------------------------------------------------------------- dinero
    { id: 'recibos', col: 'bills', icon: '🧾', label: 'Recibos', group: 'dinero', hint: 'Luz, agua, alquiler, colegio… Avisa 3 días antes de cada pago.',
      fields: [{ k: 'text', t: 'text', l: 'Concepto', req: 1, ph: 'Luz' }, { k: 'amount', t: 'money', l: 'Importe aproximado (€)' }, { k: 'day', t: 'num', l: 'Día del mes', req: 1, ph: '5' }, { k: 'months', t: 'select', l: 'Cada', opts: ['1 mes', '2 meses', '3 meses', '6 meses', '12 meses'] }],
      sub: i => [i.amount ? euro(i.amount) : '', `día ${i.day}`, i.months && i.months !== '1 mes' ? 'cada ' + i.months : 'cada mes'].filter(Boolean).join(' · '),
      due: i => { const d = billNext(i); return d ? { date: d, warn: 3, word: 'pago' } : null; },
      acts: [{ id: 'paid', l: '✔️ Pagado', run: (i, x) => { const d = billNext(i); x.patch({ paid: d ? ymd(d) : ymd(today()) }); } }] },
    { id: 'gastos', col: 'expenses', icon: '💶', label: 'Gastos compartidos', group: 'dinero', hint: 'Quién ha pagado qué; calcula cuánto debe cada uno.',
      fields: [{ k: 'text', t: 'text', l: 'Concepto', req: 1, ph: 'Cena del sábado' }, { k: 'amount', t: 'money', l: 'Importe (€)', req: 1 }, { k: 'payer', t: 'member', l: 'Pagó', req: 1, noAll: 1 }, { k: 'among', t: 'members', l: 'Entre (vacío = todos)' }],
      sub: i => `${euro(i.amount)} · pagó ${(FC.member(i.payer) || {}).name || '¿?'}`,
      extra: 'balances' },
    { id: 'hucha', col: 'piggy', icon: '🐷', label: 'Hucha de los peques', group: 'dinero', hint: 'La paga y lo que se gastan. Cada uno ve su saldo.',
      fields: [{ k: 'member', t: 'member', l: 'De', req: 1, noAll: 1 }, { k: 'amount', t: 'money', l: 'Cantidad (€, negativo si gasta)', req: 1, ph: '5' }, { k: 'text', t: 'text', l: 'Concepto', ph: 'Paga semanal' }],
      title: i => `${num(i.amount) >= 0 ? '➕' : '➖'} ${euro(Math.abs(num(i.amount)))} · ${i.text || (num(i.amount) >= 0 ? 'Paga' : 'Gasto')}`, sub: i => (FC.member(i.member) || {}).name || '',
      extra: 'piggy' },
    // ---------------------------------------------------------------- ocio
    { id: 'deseos', col: 'wishes', icon: '🎁', label: 'Deseos y regalos', group: 'ocio', hint: 'Lo que le gustaría a cada uno. Los demás pueden reservarlo sin que el dueño lo vea.',
      fields: [{ k: 'text', t: 'text', l: '¿Qué te gustaría?', req: 1, ph: 'Lego de la estación espacial' }, { k: 'member', t: 'member', l: 'Para', noAll: 1, def: 'me' }, { k: 'price', t: 'money', l: 'Precio aproximado (€)' }, { k: 'url', t: 'url', l: 'Enlace' }],
      sub: (i, me) => [(FC.member(i.member) || {}).name, i.price ? euro(i.price) : '', i.member !== me && i.by ? `🔒 Lo regala ${(FC.member(i.by) || {}).name || 'alguien'}` : ''].filter(Boolean).join(' · '),
      acts: [{ id: 'reserve', l: i => i.by ? '🔓 Quitar reserva' : '🔒 Lo regalo yo', show: (i, me) => i.member !== me, run: (i, x) => x.patch({ by: i.by ? '' : x.me }) }] },
    { id: 'recetas', col: 'recipes', icon: '🍳', label: 'Recetas', group: 'ocio', hint: 'Vuestras recetas. Un toque y los ingredientes van a la compra o al menú.',
      fields: [{ k: 'text', t: 'text', l: 'Receta', req: 1, ph: 'Lentejas de la abuela' }, { k: 'mins', t: 'num', l: 'Minutos', ph: '45' }, { k: 'ingredients', t: 'area', l: 'Ingredientes (uno por línea)', ph: 'Lentejas\nChorizo\nZanahoria' }, { k: 'steps', t: 'area', l: 'Cómo se hace' }],
      sub: i => [i.mins ? `⏱️ ${i.mins} min` : '', lines(i.ingredients).length ? `${lines(i.ingredients).length} ingredientes` : ''].filter(Boolean).join(' · '),
      acts: [{ id: 'shop', l: '🛒 Ingredientes a la compra', run: (i, x) => { const l = lines(i.ingredients); l.forEach(t => x.shop(t)); x.toast(`${l.length} ingredientes en la compra`); } },
        { id: 'menu', l: '🍽️ Para cenar hoy', run: (i, x) => { x.meal(ymd(today()), 'cena', i.text); x.toast('Puesta en el menú de hoy'); } }] },
    { id: 'pelis', col: 'movies', icon: '🎬', label: 'Pelis y series', group: 'ocio', hint: 'Lo que queréis ver. Votad y la más votada sale primero.',
      fields: [{ k: 'text', t: 'text', l: 'Título', req: 1 }, { k: 'kind', t: 'select', l: 'Tipo', opts: ['Peli', 'Serie', 'Documental'] }, { k: 'where', t: 'text', l: 'Dónde verla', ph: 'Netflix, Disney+…' }],
      sub: i => [i.kind, i.where, Object.keys(i.votes || {}).length ? '👍 ' + Object.keys(i.votes).length : ''].filter(Boolean).join(' · '),
      sort: (a, b) => (!!a.seen - !!b.seen) || Object.keys(b.votes || {}).length - Object.keys(a.votes || {}).length,
      done: i => !!i.seen,
      acts: [{ id: 'vote', l: (i, me) => (i.votes || {})[me] ? '👍 Votada' : '👍 Quiero verla', show: i => !i.seen, run: (i, x) => { const v = Object.assign({}, i.votes); if (v[x.me]) v[x.me] = null; else v[x.me] = 1; x.patch({ votes: v }); } },
        { id: 'seen', l: i => i.seen ? '↩️ No vista' : '✔️ Vista', run: (i, x) => x.patch({ seen: !i.seen }) }] },
    { id: 'planes', col: 'plans', icon: '📍', label: 'Planes y sitios', group: 'ocio', hint: 'Sitios que visitar, excursiones y planes para el finde.',
      fields: [{ k: 'text', t: 'text', l: 'Plan', req: 1, ph: 'Ir al planetario' }, { k: 'where', t: 'text', l: 'Dónde', ph: 'Madrid' }, { k: 'when', t: 'select', l: 'Mejor', opts: ['Cualquier día', 'Finde', 'Si llueve', 'Si hace bueno', 'Vacaciones'] }, { k: 'url', t: 'url', l: 'Enlace' }],
      sub: i => [i.where, i.when].filter(Boolean).join(' · '), done: i => !!i.done,
      acts: [{ id: 'done', l: i => i.done ? '↩️ Pendiente' : '✔️ ¡Hecho!', run: (i, x) => x.patch({ done: !i.done }) }] },
    { id: 'lecturas', col: 'books', icon: '📚', label: 'Lecturas', group: 'ocio', hint: 'Qué está leyendo cada uno y qué quiere leer.',
      fields: [{ k: 'text', t: 'text', l: 'Libro', req: 1 }, { k: 'member', t: 'member', l: 'Quién', def: 'me' }, { k: 'status', t: 'select', l: 'Estado', opts: ['Quiero leerlo', 'Leyendo', 'Leído'] }],
      sub: i => [(FC.member(i.member) || {}).name, i.status].filter(Boolean).join(' · '), done: i => i.status === 'Leído',
      acts: [{ id: 'next', l: i => i.status === 'Leído' ? '↩️ Quiero leerlo' : i.status === 'Leyendo' ? '✔️ Leído' : '📖 Empezar', run: (i, x) => x.patch({ status: i.status === 'Leído' ? 'Quiero leerlo' : i.status === 'Leyendo' ? 'Leído' : 'Leyendo' }) }] },
    { id: 'equipaje', col: 'packing', icon: '🧳', label: 'Listas de equipaje', group: 'ocio', hint: 'Listas para reutilizar: playa, esquí, campamento… Marcad y reiniciad.',
      fields: [{ k: 'text', t: 'text', l: 'Lista', req: 1, ph: 'Playa' }, { k: 'items', t: 'area', l: 'Cosas (una por línea)', ph: 'Bañadores\nCrema solar\nToallas', req: 1 }],
      sub: i => { const l = lines(i.items), c = l.filter(x => (i.checked || {})[x]).length; return `${c}/${l.length} preparado`; },
      extra: 'checklist' },
    // ---------------------------------------------------------------- peques y hábitos
    { id: 'cole', col: 'school', icon: '🏫', label: 'Horario del cole', group: 'peques', hint: 'Qué tiene cada uno cada día: sale en la pantalla (mochila, chándal, flauta…).',
      fields: [{ k: 'member', t: 'member', l: 'Quién', req: 1, noAll: 1 }, { k: 'day', t: 'select', l: 'Día', opts: ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'] }, { k: 'text', t: 'text', l: 'Qué hay', req: 1, ph: 'Educación física (chándal), flauta' }],
      title: i => `${FC.cap(i.day || '')}: ${i.text}`, sub: i => (FC.member(i.member) || {}).name || '',
      sort: (a, b) => ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'].indexOf(a.day) - ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'].indexOf(b.day) },
    { id: 'habitos', col: 'habits', icon: '🔥', label: 'Hábitos', group: 'peques', hint: 'Beber agua, leer 20 minutos, practicar piano… Márcalo cada día y mantén la racha.',
      fields: [{ k: 'text', t: 'text', l: 'Hábito', req: 1, ph: 'Leer 20 minutos' }, { k: 'member', t: 'member', l: 'Quién', def: 'me' }, { k: 'emoji', t: 'text', l: 'Emoji', ph: '📖' }],
      title: i => `${i.emoji || '🔥'} ${i.text}`, sub: i => [(FC.member(i.member) || {}).name, `🔥 ${habitStreak(i)} ${habitStreak(i) === 1 ? 'día' : 'días'} seguidos`].filter(Boolean).join(' · '),
      done: () => false,
      acts: [{ id: 'check', l: i => (i.checks || {})[ymd(today())] ? '✅ Hecho hoy' : '⬜ Hoy', run: (i, x) => { const k = ymd(today()); x.patch({ checks: { [k]: (i.checks || {})[k] ? null : 1 } }); } }] },
    { id: 'objetivos', col: 'goals', icon: '🎯', label: 'Objetivos', group: 'peques', hint: 'Metas de la familia con su progreso: ahorrar para el viaje, 20 libros este año…',
      fields: [{ k: 'text', t: 'text', l: 'Objetivo', req: 1, ph: 'Ahorrar para el viaje' }, { k: 'target', t: 'num', l: 'Meta', req: 1, ph: '1000' }, { k: 'cur', t: 'num', l: 'Llevamos', ph: '0' }, { k: 'unit', t: 'text', l: 'Unidad', ph: '€' }],
      sub: i => `${num(i.cur)} / ${num(i.target)} ${i.unit || ''} · ${Math.min(100, Math.round(num(i.cur) / (num(i.target) || 1) * 100))} %`,
      progress: i => Math.min(1, num(i.cur) / (num(i.target) || 1)),
      acts: [{ id: 'plus', l: '＋ Sumar', run: (i, x) => { const v = x.prompt(`¿Cuánto sumas a «${i.text}»?`, '1'); if (v != null && num(v)) x.patch({ cur: num(i.cur) + num(v) }); } }] },
    { id: 'recordatorios', col: 'reminders', icon: '⏰', label: 'Recordatorios', group: 'peques', hint: '«Recuérdame a las 18:00 llamar al dentista». Avisa al móvil a esa hora.',
      fields: [{ k: 'text', t: 'text', l: 'Recuérdame', req: 1, ph: 'Llamar al dentista' }, { k: 'at', t: 'datetime', l: 'Cuándo', req: 1, def: 'hour' }, { k: 'member', t: 'member', l: 'Para', def: 'me' }],
      sub: i => i.at ? FC.cap(FC.fmt(parseLocal(i.at), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + ((FC.member(i.member) || {}).name ? ' · ' + FC.member(i.member).name : '') : '',
      due: i => i.at ? { date: parseLocal(i.at), warn: 0, word: 'recordatorio', exact: true } : null,
      acts: [{ id: 'done', l: '✔️ Hecho', run: (i, x) => x.remove() }, { id: 'snooze', l: '😴 +1 hora', run: (i, x) => x.patch({ at: FC.localStr(new Date(Math.max(Date.now(), +parseLocal(i.at)) + 3600e3)) }) }] }
  ];
  const BY_ID = Object.fromEntries(TOOLS.map(t => [t.id, t]));
  const COLS = TOOLS.map(t => t.col);

  function billNext(i) {
    const day = Math.max(1, Math.min(28, num(i.day) || 1)), step = num(String(i.months || '1')) || 1;
    const t = today();
    const paid = i.paid ? parseLocal(i.paid) : null;
    let d = new Date(t.getFullYear(), t.getMonth(), day);
    if (paid) { d = new Date(paid.getFullYear(), paid.getMonth() + step, day); return d; }
    if (d < addDays(t, -3)) d = new Date(t.getFullYear(), t.getMonth() + 1, day);
    return d;
  }
  function habitStreak(i) {
    const c = i.checks || {}; let n = 0, d = today();
    if (!c[ymd(d)]) d = addDays(d, -1);
    while (c[ymd(d)]) { n++; d = addDays(d, -1); }
    return n;
  }

  // Lo que vence o toca: vencido o dentro del margen de aviso
  function dueList(st, { horizon = 0, now } = {}) {
    const out = [], t = now ? startOfDay(now) : today();
    for (const tool of TOOLS) {
      if (!tool.due) continue;
      for (const i of st[tool.col] || []) {
        const d = tool.due(i); if (!d || !d.date || isNaN(d.date)) continue;
        const days = daysBetween(t, d.date);
        if (days <= Math.max(d.warn, horizon)) out.push({ tool, item: i, date: d.date, days, word: d.word, warn: d.warn, exact: !!d.exact, title: titleOf(tool, i) });
      }
    }
    return out.sort((a, b) => a.date - b.date);
  }
  const titleOf = (tool, i, me) => tool.title ? tool.title(i, me) : (i.text || '');
  const dueText = x => x.exact ? (x.days === 0 ? 'hoy a las ' + FC.hm(x.date) : x.days < 0 ? 'pasado' : FC.relDay ? FC.relDay(x.date) : '') :
    x.days < 0 ? `${x.word === 'caduca' ? 'caducado' : x.word === 'toca regar' ? 'toca regar' : 'vencido'} hace ${-x.days} ${x.days === -1 ? 'día' : 'días'}` :
    x.days === 0 ? `${x.word} hoy` : x.days === 1 ? `${x.word} mañana` : `${x.word} en ${x.days} días`;

  // Tomas de medicinas de hoy
  function doses(st, day = today()) {
    const k = ymd(day), out = [];
    for (const m of st.meds || []) {
      if (m.until && parseLocal(m.until) < day) continue;
      if (m.created && startOfDay(new Date(m.created)) > day) continue;
      for (const tm of times(m.times)) out.push({ med: m, time: tm, at: FC.parseLocal(k + 'T' + tm), taken: ((m.taken || {})[k] || []).includes(tm) });
    }
    return out.sort((a, b) => a.at - b.at);
  }
  // Contenedores que se sacan hoy
  const binsToday = (st, day = today()) => (st.bins || []).filter(b => (b.days || []).map(Number).includes(day.getDay()));
  // Lo que hay hoy en el cole
  function schoolToday(st, day = today()) {
    const names = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    return (st.school || []).filter(s => s.day === names[day.getDay()]);
  }
  // Gastos: saldo de cada persona (positivo = le deben)
  function balances(st) {
    const ms = (st.members || []).map(m => m.id), bal = Object.fromEntries(ms.map(id => [id, 0]));
    for (const e of st.expenses || []) {
      const among = (e.among && e.among.length ? e.among : ms).filter(id => id in bal); if (!among.length || !(e.payer in bal)) continue;
      const a = num(e.amount); bal[e.payer] += a; among.forEach(id => { bal[id] -= a / among.length; });
    }
    return bal;
  }
  // Quién paga a quién para quedar a cero
  function settle(bal) {
    const pos = [], neg = [], out = [];
    for (const [id, v] of Object.entries(bal)) { const r = Math.round(v * 100) / 100; if (r > 0.004) pos.push([id, r]); else if (r < -0.004) neg.push([id, -r]); }
    pos.sort((a, b) => b[1] - a[1]); neg.sort((a, b) => b[1] - a[1]);
    let i = 0, j = 0;
    while (i < neg.length && j < pos.length) { const x = Math.min(neg[i][1], pos[j][1]); out.push({ from: neg[i][0], to: pos[j][0], amount: Math.round(x * 100) / 100 }); neg[i][1] -= x; pos[j][1] -= x; if (neg[i][1] < 0.005) i++; if (pos[j][1] < 0.005) j++; }
    return out;
  }
  const piggy = (st, id) => (st.piggy || []).filter(p => p.member === id).reduce((s, p) => s + num(p.amount), 0);

  // Buscar en todo
  function search(st, q) {
    const n = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    q = n(q).trim(); if (q.length < 2) return [];
    const out = [];
    const hit = (...xs) => xs.some(x => n(x).includes(q));
    for (const tool of TOOLS) for (const i of st[tool.col] || []) if (hit(...tool.fields.map(f => i[f.k]).filter(v => typeof v === 'string'))) out.push({ kind: 'tool', tool, item: i, title: titleOf(tool, i), sub: tool.icon + ' ' + tool.label });
    for (const e of [...(st.events || []), ...(st.extEvents || [])]) if (hit(e.title, e.location, e.notes)) out.push({ kind: 'event', item: e, title: e.title, sub: '📅 ' + (e.start ? FC.cap(FC.fmt(parseLocal(e.start), { day: 'numeric', month: 'short', year: 'numeric' })) : '') });
    for (const x of st.notes || []) if (hit(x.text)) out.push({ kind: 'note', item: x, title: x.text, sub: '📝 Nota' });
    for (const x of st.shopping || []) if (hit(x.text)) out.push({ kind: 'shop', item: x, title: x.text, sub: '🛒 Compra' + (x.done ? ' (tachado)' : '') });
    for (const x of st.chores || []) if (hit(x.title)) out.push({ kind: 'chore', item: x, title: x.title, sub: '🧹 Tarea' });
    for (const x of st.meals || []) if (hit(x.text)) out.push({ kind: 'meal', item: x, title: x.text, sub: '🍽️ Menú · ' + x.date });
    return out.slice(0, 60);
  }

  window.FCH = { TOOLS, GROUPS, BY_ID, COLS, dueList, dueText, doses, binsToday, schoolToday, balances, settle, piggy, habitStreak, billNext, search, titleOf, lines, times, num, euro, WD };
})();

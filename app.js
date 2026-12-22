/* Che' Brownies — control de ventas, clientes y gastos.
   Todo se guarda en el teléfono (IndexedDB) y se respalda en Google Sheets cuando hay internet. */
{
const TABLES = ['clientes', 'productos', 'ventas', 'gastos'];
const S = { clientes: [], productos: [], ventas: [], gastos: [] };
let db, cfg = {}, syncing = false, syncError = '', installEvt = null;
const st = { tab: 'inicio', per: { tipo: 'dia', ref: '' }, ventasFiltro: 'todas', q: '', lim: 40 };

const CATEGORIAS = ['Insumos', 'Empaque', 'Gas', 'Renta', 'Sueldos', 'Transporte', 'Equipo', 'Publicidad', 'Otros'];
const METODOS = ['Efectivo', 'Transferencia', 'Tarjeta'];
const TIPOS = ['Persona', 'Tienda', 'Escuela', 'Evento', 'Otro'];
const CONCEPTOS = ['Masa para brownie', 'Chocolate amargo', 'Chocolate semiamargo', 'Cacao en polvo', 'Aceite de coco', 'Aceite', 'Harina', 'Huevo', 'Leche en polvo', 'Leche líquida', 'Vainilla', 'Lecitina de soya', 'Splenda', 'Frascos 240 ml', 'Frascos 50 ml', 'Etiquetas', 'Aluminio', 'Guantes', 'Garrafón de agua', 'Gas', 'Renta', 'Sueldo'];
const CAT_DE = { 'Frascos 240 ml': 'Empaque', 'Frascos 50 ml': 'Empaque', 'Etiquetas': 'Empaque', 'Aluminio': 'Empaque', 'Gas': 'Gas', 'Renta': 'Renta', 'Sueldo': 'Sueldos' };
const PROVEEDORES = ['La concha', 'Costco', 'La alacena', 'Farmacia del ahorro', 'Envases mora', 'Sr postre'];
const SEED = [{ id: 'p-brownie', nombre: 'Brownie clásico', precio: 15, costo: 7.81, orden: 1 }];
const PER = { dia: 'Día', semana: 'Semana', mes: 'Mes', anio: 'Año' };
const PER_DE = { dia: 'del día', semana: 'de la semana', mes: 'del mes', anio: 'del año', rango: 'del periodo' };

/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = n => fmt.format(Number(n) || 0);
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; };
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseD = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const dayLabel = s => { if (s === today()) return 'Hoy'; if (s === addDays(today(), -1)) return 'Ayer'; return parseD(s).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }); };
const shortDate = s => parseD(s).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
const monthLabel = m => { const s = parseD(m + '-01').toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const days = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5) + 1;

/* ---------- periodo (día, semana, mes, año o rango) ---------- */
function rango() {
  const p = st.per, r = p.ref;
  if (p.tipo === 'dia') return [r, r];
  if (p.tipo === 'semana') { const a = addDays(r, -((parseD(r).getDay() + 6) % 7)); return [a, addDays(a, 6)]; }
  if (p.tipo === 'mes') { const d = parseD(r); return [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0))]; }
  if (p.tipo === 'anio') return [r.slice(0, 4) + '-01-01', r.slice(0, 4) + '-12-31'];
  return [p.desde, p.hasta];
}
function moverPeriodo(n) {
  const p = st.per;
  if (p.tipo === 'dia') p.ref = addDays(p.ref, n);
  else if (p.tipo === 'semana') p.ref = addDays(p.ref, 7 * n);
  else if (p.tipo === 'mes') { const d = parseD(p.ref); p.ref = ymd(new Date(d.getFullYear(), d.getMonth() + n, 1)); }
  else if (p.tipo === 'anio') p.ref = (Number(p.ref.slice(0, 4)) + n) + '-01-01';
  else { const l = days(p.desde, p.hasta); p.desde = addDays(p.desde, n * l); p.hasta = addDays(p.hasta, n * l); }
}
function etiquetaPeriodo() {
  const [a, b] = rango(), t = st.per.tipo, y = today().slice(0, 4);
  if (t === 'dia') { const l = dayLabel(a); return l === 'Hoy' || l === 'Ayer' ? `${l}, ${shortDate(a)}` : cap(parseD(a).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', year: a.slice(0, 4) === y ? undefined : 'numeric' })); }
  if (t === 'mes') return monthLabel(a.slice(0, 7));
  if (t === 'anio') return a.slice(0, 4);
  const f = s => parseD(s).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: s.slice(0, 4) === y ? undefined : 'numeric' });
  return a === b ? f(a) : `${f(a)} – ${f(b)}`;
}
const enPeriodo = arr => { const [a, b] = rango(); return arr.filter(x => x.fecha >= a && x.fecha <= b); };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const live = t => S[t].filter(r => !r.deleted);
const find = (t, id) => S[t].find(r => r.id === id);
const sum = (a, f) => a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const byOrden = (a, b) => (a.orden || 99) - (b.orden || 99) || String(a.nombre).localeCompare(b.nombre);
const clienteNombre = v => (v.clienteId && find('clientes', v.clienteId)?.nombre) || v.clienteNombre || 'Mostrador';
const pendiente = () => live('ventas').filter(v => !v.pagado);

/* ---------- IndexedDB ---------- */
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('chebrownies', 1);
    r.onupgradeneeded = () => { const d = r.result; TABLES.forEach(t => d.createObjectStore(t, { keyPath: 'id' })); d.createObjectStore('meta'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const req = q => new Promise((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
const getAll = t => req(db.transaction(t).objectStore(t).getAll());
function putMany(t, recs) {
  return new Promise((res, rej) => {
    const tx = db.transaction(t, 'readwrite'); const os = tx.objectStore(t);
    recs.forEach(r => os.put(r)); tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}
const saveCfg = () => { const tx = db.transaction('meta', 'readwrite'); tx.objectStore('meta').put(cfg, 'cfg'); };

async function save(t, rec) {
  rec.updatedAt = Date.now(); rec._dirty = 1;
  const i = S[t].findIndex(r => r.id === rec.id);
  if (i < 0) S[t].push(rec); else S[t][i] = rec;
  await putMany(t, [rec]);
  render(); queueSync();
  return rec;
}
async function remove(t, rec, what) {
  const before = { ...rec };
  await save(t, { ...rec, deleted: true });
  toast(`${what} eliminado`, 'Deshacer', () => save(t, { ...before, deleted: false }));
}

/* ---------- sincronización con Google Sheets ---------- */
let syncTimer;
function queueSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(false), 2500); }
const dirtyCount = () => TABLES.reduce((n, t) => n + S[t].filter(r => r._dirty).length, 0);

async function sync(manual) {
  if (!cfg.syncUrl) { if (manual) { st.tab = 'mas'; render(); toast('Primero conecta tu hoja de Google'); } return; }
  if (!navigator.onLine) { if (manual) toast('Sin internet. Se subirá al conectarte.'); pill(); return; }
  if (syncing) return;
  syncing = true; syncError = ''; pill();
  try {
    const changes = {};
    TABLES.forEach(t => { changes[t] = S[t].filter(r => r._dirty).map(({ _dirty, ...r }) => r); });
    const res = await fetch(cfg.syncUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: cfg.syncKey || '', since: cfg.since || 0, changes }) });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'La hoja respondió con un error');
    for (const t of TABLES) {
      const upd = [];
      for (const r of changes[t]) { const l = find(t, r.id); if (l && l.updatedAt === r.updatedAt) { l._dirty = 0; upd.push(l); } }
      for (const r of (data.changes?.[t] || [])) {
        const l = find(t, r.id);
        if (!l || Number(r.updatedAt) > Number(l.updatedAt)) {
          const rec = { ...r, _dirty: 0 };
          const i = S[t].findIndex(x => x.id === r.id);
          if (i < 0) S[t].push(rec); else S[t][i] = rec;
          upd.push(rec);
        }
      }
      if (upd.length) await putMany(t, upd);
    }
    cfg.since = data.now; cfg.lastSync = Date.now(); saveCfg();
    if (manual) toast('Todo respaldado en tu hoja');
  } catch (e) {
    syncError = !navigator.onLine ? '' : (e instanceof TypeError || /fetch|network|json/i.test(e.message || '')) ? 'Google no dejó conectar. Revisa que la implementación diga "Cualquier usuario" y que la dirección termine en /exec.' : (e.message || 'No se pudo conectar');
    if (manual) toast('No se pudo sincronizar: ' + syncError);
  } finally { syncing = false; render(); }
}

function pill() {
  const p = $('#pill'), n = dirtyCount();
  let cls = '', txt;
  if (syncing) { cls = 'busy'; txt = 'Sincronizando…'; }
  else if (!navigator.onLine) { cls = 'off'; txt = n ? `Sin internet · ${n} por subir` : 'Sin internet'; }
  else if (!cfg.syncUrl) { cls = 'off'; txt = 'Sin respaldo'; }
  else if (syncError) { cls = 'err'; txt = 'Error al respaldar'; }
  else txt = n ? `${n} por subir` : 'Respaldado';
  p.className = 'pill ' + cls; p.innerHTML = `<i></i>${esc(txt)}`;
}

/* ---------- vistas ---------- */
function render() {
  const navTab = st.tab === 'productos' ? 'mas' : st.tab;
  document.querySelectorAll('.tabs button').forEach(b => b.dataset.tab === navTab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const fab = $('#fab'), lbl = { ventas: 'Venta', clientes: 'Cliente', gastos: 'Gasto', productos: 'Producto' }[st.tab];
  fab.hidden = !lbl; $('#fabLabel').textContent = lbl || '';
  $('#dual').hidden = st.tab !== 'inicio';
  const v = $('#view');
  v.innerHTML = { inicio: vInicio, ventas: vVentas, clientes: vClientes, gastos: vGastos, mas: vMas, productos: vProductos }[st.tab]();
  if (st.tab === 'clientes') listClientes();
  pill();
}

const calIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
function periodNav() {
  const t = st.per.tipo, [, b] = rango();
  return `<div class="pertabs">${Object.keys(PER).map(k => `<button type="button" data-act="per" data-t="${k}" aria-pressed="${t === k}">${PER[k]}</button>`).join('')}
    <button type="button" data-act="rango" aria-pressed="${t === 'rango'}" aria-label="Elegir fechas">${calIcon}</button></div>
    <div class="monthnav"><button type="button" data-act="mover" data-n="-1" aria-label="Periodo anterior">‹</button><b>${esc(etiquetaPeriodo())}</b><button type="button" data-act="mover" data-n="1" aria-label="Periodo siguiente" ${b >= today() ? 'disabled' : ''}>›</button></div>`;
}

const icV = '<span class="ic v" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.4"/></svg></span>';
const icG = '<span class="ic g" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M17 7 7 17M7 9v8h8"/></svg></span>';

function ventaItem(v) {
  const vencida = !v.pagado && v.vence && v.vence < today();
  const det = (v.items || []).map(i => `${i.qty} ${i.nombre}`).join(', ');
  return `<button class="item" data-act="venta" data-id="${esc(v.id)}">${icV}
    <span class="grow"><span class="t">${esc(det || 'Venta')}</span><span class="s">${esc(clienteNombre(v))}${v.pagado && v.metodo ? ' · ' + esc(v.metodo) : ''}</span></span>
    <span class="amt">${money(v.total)}<small class="${v.pagado ? 'okt' : 'redt'}">${v.pagado ? 'Pagada' : (vencida ? 'Vencida' : 'Debe') + (v.vence ? ' · ' + esc(shortDate(v.vence)) : '')}</small></span></button>`;
}
function gastoItem(g) {
  return `<button class="item" data-act="gasto" data-id="${esc(g.id)}">${icG}
    <span class="grow"><span class="t">${esc(g.concepto)}</span><span class="s">${esc([g.categoria, g.proveedor].filter(Boolean).join(' · '))}</span></span>
    <span class="amt redt">−${money(g.monto)}<small>${esc(g.metodo || '')}</small></span></button>`;
}
const movItem = r => r.concepto !== undefined ? gastoItem(r) : ventaItem(r);
const neto = r => r.concepto !== undefined ? -num(r.monto) : num(r.total);

// lista agrupada por día; muestra hasta `lim` registros
function grouped(arr, lim = Infinity) {
  const g = {}, list = arr.slice().sort((a, b) => String(b.fecha).localeCompare(a.fecha) || b.updatedAt - a.updatedAt).slice(0, lim);
  list.forEach(x => { (g[x.fecha] = g[x.fecha] || []).push(x); });
  const all = {}; arr.forEach(x => { all[x.fecha] = (all[x.fecha] || 0) + neto(x); });
  return Object.keys(g).sort().reverse().map(d => `<div class="day spread"><span>${esc(dayLabel(d))}</span><span>${money(all[d])}</span></div><div class="list">${g[d].map(movItem).join('')}</div>`).join('')
    + (arr.length > lim ? `<button class="btn ghost wide" style="margin-top:14px" data-act="mas-items">Ver más (${arr.length - lim})</button>` : '');
}

// gráfica de ventas: por día, o por mes si el periodo es largo
function chartVentas(vs) {
  const [a, b] = rango(), n = days(a, b);
  if (n < 2) return '';
  let cols;
  if (n <= 62) cols = Array.from({ length: n }, (_, i) => { const d = addDays(a, i); return { k: d, l: String(parseD(d).getDate()), t: sum(vs.filter(v => v.fecha === d), v => v.total), hoy: d === today() }; });
  else {
    cols = []; for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = ymd(new Date(parseD(m + '-01').getFullYear(), parseD(m + '-01').getMonth() + 1, 1)).slice(0, 7))
      cols.push({ k: m, l: cap(parseD(m + '-01').toLocaleDateString('es-MX', { month: 'short' }).replace('.', '')), t: sum(vs.filter(v => v.fecha.startsWith(m)), v => v.total), hoy: m === today().slice(0, 7) });
  }
  const max = Math.max(1, ...cols.map(c => c.t)), mid = cols[Math.floor((cols.length - 1) / 2)];
  return `<h2>Ventas ${n <= 62 ? 'por día' : 'por mes'}</h2><div class="card"><div class="days">${cols.map(c => `<div class="${c.t ? '' : 'z'} ${c.hoy ? 'today' : ''}" style="height:${c.t ? Math.max(4, c.t / max * 100) : 2}%" title="${esc(c.l)}: ${esc(money(c.t))}"></div>`).join('')}</div>
    <div class="daysx"><span>${esc(cols[0].l)}</span><span>${esc(mid.l)}</span><span>${esc(cols[cols.length - 1].l)}</span></div></div>`;
}

function vInicio() {
  const vs = enPeriodo(live('ventas')), gs = enPeriodo(live('gastos'));
  const ingresos = sum(vs, v => v.total), gastos = sum(gs, g => g.monto), porCobrar = sum(pendiente(), v => v.total);
  const balance = ingresos - gastos, movs = [...vs, ...gs];
  const porProd = {};
  vs.forEach(v => (v.items || []).forEach(i => { const k = i.nombre; porProd[k] = porProd[k] || { q: 0, t: 0 }; porProd[k].q += num(i.qty); porProd[k].t += num(i.qty) * num(i.precio); }));
  const prods = Object.entries(porProd).sort((a, b) => b[1].t - a[1].t), maxP = Math.max(1, ...prods.map(p => p[1].t));
  const deben = pendiente().sort((a, b) => String(a.vence || '').localeCompare(String(b.vence || '')));
  const sinPrecio = live('productos').some(p => p.activo !== false && !num(p.precio));

  return `<section class="hero">${periodNav()}
    <div class="lbl">Balance ${PER_DE[st.per.tipo]}</div>
    <div class="big ${balance < 0 ? 'neg' : ''}">${money(balance)}</div>
    <div class="kpis">
      <button class="kpi" data-act="tab" data-tab="ventas"><span>↗ Ingresos</span><b>${money(ingresos)}</b></button>
      <button class="kpi" data-act="tab" data-tab="gastos"><span>↙ Egresos</span><b>${money(gastos)}</b></button>
      <button class="kpi ${porCobrar ? 'warn' : ''}" data-act="cobrar-lista"><span>Por cobrar</span><b>${money(porCobrar)}</b></button>
    </div></section>
    ${sinPrecio ? `<div class="notice"><span>Ponle precio a tus productos para que las ventas se llenen solas.</span><button class="btn sm" data-act="tab" data-tab="productos">Poner precios</button></div>` : ''}
    ${installEvt ? `<div class="notice" style="background:var(--card)"><span>Instala la app en tu celular para usarla sin internet.</span><button class="btn sm" data-act="install">Instalar</button></div>` : ''}
    <h2>Movimientos ${PER_DE[st.per.tipo]} <span class="muted" style="font:500 15px Inter,sans-serif">· ${movs.length}</span></h2>
    ${movs.length ? grouped(movs, st.lim) : `<div class="card empty"><b>Sin movimientos</b>Registra una venta o un gasto con los botones de abajo.</div>`}
    ${prods.length ? `<h2>Lo que más vendes</h2><div class="card bars">${prods.map(([n, p]) => `<div class="bar"><div class="lab"><span>${esc(n)} · ${p.q} pz</span><b>${money(p.t)}</b></div><div class="tr"><i style="width:${p.t / maxP * 100}%"></i></div></div>`).join('')}</div>` : ''}
    ${vs.length ? chartVentas(vs) : ''}
    ${deben.length ? `<h2>Quién te debe</h2><div class="list">${deben.map(ventaItem).join('')}</div>` : ''}`;
}

function vVentas() {
  const f = st.ventasFiltro;
  const vs = f === 'cobrar' ? pendiente() : enPeriodo(live('ventas'));
  return `<section class="hero">${f === 'cobrar' ? '<div class="monthnav" style="padding-top:10px"><b>Todas las fechas</b></div>' : periodNav()}
    <div class="lbl">${f === 'cobrar' ? 'Te deben' : 'Vendiste'}</div><div class="big">${money(sum(vs, v => v.total))}</div>
    <div class="lbl">${vs.length} ${vs.length === 1 ? 'venta' : 'ventas'}</div></section>
    <div class="chips"><button class="chip" data-act="vf" data-f="todas" aria-pressed="${f === 'todas'}">Todas</button><button class="chip" data-act="vf" data-f="cobrar" aria-pressed="${f === 'cobrar'}">Por cobrar (${pendiente().length})</button></div>
    ${vs.length ? grouped(vs, st.lim) : `<div class="empty"><b>${f === 'cobrar' ? 'Nadie te debe' : 'Sin ventas en este periodo'}</b>${f === 'cobrar' ? '¡Todo cobrado!' : 'Toca “Venta” para agregar una.'}</div>`}`;
}

function statsCliente(id) {
  const vs = live('ventas').filter(v => v.clienteId === id);
  return { vs, n: vs.length, total: sum(vs, v => v.total), debe: sum(vs.filter(v => !v.pagado), v => v.total), ultima: vs.map(v => v.fecha).sort().pop() };
}
function vClientes() {
  const n = live('clientes').length;
  return `<section class="hero"><div class="lbl" style="padding-top:10px">Clientes</div><div class="big">${n}</div>
    <div class="lbl">${money(sum(pendiente().filter(v => v.clienteId), v => v.total))} por cobrar</div></section>
    <input class="search" id="q" type="search" placeholder="Buscar por nombre o teléfono" value="${esc(st.q)}" autocomplete="off">
    <div id="clist" class="list" style="margin-top:12px"></div>`;
}
function listClientes() {
  const q = st.q.trim().toLowerCase();
  const cs = live('clientes').filter(c => !q || (c.nombre + ' ' + (c.telefono || '')).toLowerCase().includes(q))
    .map(c => ({ c, s: statsCliente(c.id) })).sort((a, b) => b.s.debe - a.s.debe || String(b.s.ultima || '').localeCompare(String(a.s.ultima || '')) || a.c.nombre.localeCompare(b.c.nombre));
  $('#clist').innerHTML = cs.length ? cs.map(({ c, s }) => `<button class="item" data-act="cliente" data-id="${esc(c.id)}">
    <span class="grow"><span class="t">${esc(c.nombre)}</span><span class="s">${esc([c.tipo, c.telefono].filter(Boolean).join(' · '))}</span>
    <span class="s">${s.n} ${s.n === 1 ? 'compra' : 'compras'}${s.ultima ? ' · última ' + esc(shortDate(s.ultima)) : ''}</span></span>
    <span class="amt">${money(s.total)}${s.debe ? `<small><span class="badge">Debe ${money(s.debe)}</span></small>` : ''}</span></button>`).join('')
    : `<div class="empty"><b>${q ? 'Sin resultados' : 'Todavía no hay clientes'}</b>${q ? 'Prueba con otro nombre.' : 'Toca “Cliente” para agregar el primero.'}</div>`;
}

function vGastos() {
  const gs = enPeriodo(live('gastos')), total = sum(gs, g => g.monto);
  const cat = {}; gs.forEach(g => { cat[g.categoria || 'Otros'] = (cat[g.categoria || 'Otros'] || 0) + num(g.monto); });
  const cats = Object.entries(cat).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...cats.map(c => c[1]));
  return `<section class="hero">${periodNav()}<div class="lbl">Gastaste</div><div class="big">${money(total)}</div>
    <div class="lbl">${gs.length} ${gs.length === 1 ? 'gasto' : 'gastos'}</div></section>
    ${cats.length ? `<h2>Por categoría</h2><div class="card bars">${cats.map(([n, t]) => `<div class="bar"><div class="lab"><span>${esc(n)}</span><b>${money(t)}</b></div><div class="tr"><i style="width:${t / max * 100}%"></i></div></div>`).join('')}</div>` : ''}
    ${gs.length ? `<h2>Movimientos</h2>` + grouped(gs, st.lim)
      : `<div class="empty"><b>Sin gastos en este periodo</b>Toca “Gasto” para registrar insumos, gas, renta…</div>`}`;
}

function vProductos() {
  const ps = live('productos').sort(byOrden);
  return `<div class="row" style="padding-top:16px"><button class="link" data-act="tab" data-tab="mas">‹ Más</button></div>
    <h2 style="margin-top:4px">Productos y precios</h2><p class="muted" style="margin:0 0 12px">El precio aparece solo al registrar una venta (lo puedes cambiar ahí mismo). El costo sirve para ver tu margen.</p>
    <div class="list">${ps.map(p => { const m = num(p.precio) - num(p.costo); return `<button class="item" data-act="producto" data-id="${esc(p.id)}">
      <span class="grow"><span class="t">${esc(p.nombre)}${p.activo === false ? ' <span class="badge">Oculto</span>' : ''}</span><span class="s">Costo ${money(p.costo)}${num(p.precio) ? ` · ganas ${money(m)} por pieza` : ''}</span></span>
      <span class="amt">${num(p.precio) ? money(p.precio) : '<span class="badge">Sin precio</span>'}</span></button>`; }).join('')}</div>`;
}

function vMas() {
  const last = cfg.lastSync ? new Date(cfg.lastSync).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : 'nunca';
  return `<h2>Productos</h2><button class="item" data-act="tab" data-tab="productos"><span class="grow"><span class="t">Productos y precios</span><span class="s">${live('productos').length} productos</span></span><span>›</span></button>
    <h2>Respaldo en Google Sheets</h2>
    <div class="card"><p style="margin-top:0">${cfg.syncUrl ? `Conectado. Último respaldo: <b>${esc(last)}</b>.${dirtyCount() ? ` Faltan ${dirtyCount()} cambios por subir.` : ''}` : 'Todavía no está conectado. Tus datos solo viven en este teléfono: conéctalo para no perderlos si cambias de celular.'}</p>
    ${syncError ? `<p class="badge" style="display:block;border-radius:10px;padding:8px">${esc(syncError)}</p>` : ''}
    <form id="fsync"><label class="f">Dirección de tu hoja (la que termina en /exec)<input id="syncUrl" type="url" inputmode="url" value="${esc(cfg.syncUrl || '')}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
    <label class="f">Clave<input id="syncKey" type="password" value="${esc(cfg.syncKey || '')}" autocomplete="off"></label>
    <div class="actions"><button class="btn ghost" type="submit">Guardar</button><button class="btn" type="button" data-act="sync">Sincronizar ahora</button></div></form></div>
    <h2>Copia de seguridad</h2>
    <div class="card"><p style="margin-top:0">Descarga un archivo con todos tus datos, o recupéralos desde uno.</p>
    <div class="actions"><button class="btn ghost" data-act="export">Descargar copia</button><label class="btn ghost" style="display:grid;place-items:center">Restaurar copia<input id="imp" type="file" accept=".json,application/json" hidden></label></div></div>
    ${installEvt ? `<h2>App</h2><button class="btn wide" data-act="install">Instalar en este celular</button>` : ''}
    <p class="muted" style="margin-top:28px;font-size:13px">Che' Brownies · tus datos se guardan en este dispositivo y funcionan sin internet.</p>`;
}

/* ---------- hoja inferior (formularios) ---------- */
function openSheet(title, html, mount) {
  $('#sheetBody').innerHTML = `<div class="sh"><h3>${esc(title)}</h3><button class="x" type="button" data-act="close" aria-label="Cerrar">×</button></div>${html}`;
  const d = $('#sheet'); if (!d.open) d.showModal();
  d.scrollTop = 0; mount && mount($('#sheetBody'));
}
const closeSheet = () => $('#sheet').close();
const seg = (name, opts, val) => `<div class="seg" data-seg="${name}">${opts.map(o => `<button type="button" data-v="${esc(o)}" aria-pressed="${o === val}">${esc(o)}</button>`).join('')}</div>`;
function bindSeg(root, name, cb) {
  root.querySelector(`[data-seg="${name}"]`).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    cb(b.dataset.v);
  });
}
function ask(text, yes = 'Eliminar') {
  return new Promise(res => {
    const d = $('#ask'); $('#askText').textContent = text; $('#askYes').textContent = yes;
    const done = v => { d.close(); res(v); };
    $('#askYes').onclick = () => done(true); $('#askNo').onclick = () => done(false); d.oncancel = () => res(false);
    d.showModal();
  });
}

const penIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>';

// draft: estado del formulario guardado al ir a crear/editar un producto y volver
function saleForm(v = {}, preCliente = '', draft = null) {
  const edit = !!v.id;
  const d = draft?.d || { fecha: v.fecha || today(), clienteId: v.clienteId || preCliente || '', nuevoNombre: '', metodo: v.metodo || 'Efectivo', pagado: v.pagado ?? true, vence: v.vence || addDays(today(), 7), notas: v.notas || '' };
  const keep = new Map((draft?.rows || (v.items || []).map(i => ({ ...i, qty: num(i.qty), precio: num(i.precio) }))).map(r => [r.productoId, r]));
  const rows = live('productos').filter(p => p.activo !== false).sort(byOrden).map(p => {
    const k = keep.get(p.id);
    return { productoId: p.id, nombre: p.nombre, precio: k && k.precio !== undefined ? k.precio : num(p.precio), qty: k ? num(k.qty) : 0 };
  });
  keep.forEach((r, id) => { if (!rows.find(x => x.productoId === id) && r.qty > 0) rows.push({ ...r, ext: true }); });
  const cs = live('clientes').sort((a, b) => a.nombre.localeCompare(b.nombre));

  openSheet(edit ? 'Editar venta' : 'Nueva venta', `<form id="f">
    <label class="f">Cliente<select id="vc"><option value="">Mostrador / sin nombre</option><option value="__new" ${d.clienteId === '__new' ? 'selected' : ''}>+ Cliente nuevo…</option>${cs.map(c => `<option value="${esc(c.id)}" ${c.id === d.clienteId ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
    <label class="f" id="vcnL" ${d.clienteId === '__new' ? '' : 'hidden'}>Nombre del cliente nuevo<input id="vcn" autocomplete="off" value="${esc(d.nuevoNombre)}"></label>
    <div class="spread" style="margin-top:16px"><b style="font-size:14px">Productos</b><button type="button" class="link" id="addp" style="padding:4px 0">+ Nuevo producto</button></div>
    <div class="lines" id="lines">${rows.length ? rows.map((r, i) => `<div class="line ${r.qty ? 'on' : ''}" data-i="${i}"><div style="flex:1">
      <span class="nm">${esc(r.nombre)}${r.ext ? '' : ` <button type="button" class="ed" data-edit="${esc(r.productoId)}" aria-label="Editar ${esc(r.nombre)}">${penIcon}</button>`}</span>
      <label class="pr">$<input type="number" inputmode="decimal" min="0" step="any" data-k="precio" value="${r.precio || ''}" placeholder="precio"> c/u</label></div>
      <div class="step"><button type="button" data-d="-1" aria-label="Quitar uno">−</button><input class="qty" type="number" inputmode="numeric" min="0" step="1" data-k="qty" value="${r.qty || ''}" placeholder="0" aria-label="Cantidad de ${esc(r.nombre)}"><button type="button" data-d="1" aria-label="Agregar uno">+</button></div></div>`).join('')
      : '<p class="muted" style="margin:4px 0">No tienes productos. Toca “+ Nuevo producto”.</p>'}</div>
    <div class="total"><span>Total</span><b id="tot">$0</b></div>
    <label class="f">¿Ya te pagó?</label>${seg('pag', ['Pagado', 'Pendiente'], d.pagado ? 'Pagado' : 'Pendiente')}
    <div id="metL"><label class="f">Forma de pago</label>${seg('met', METODOS, d.metodo)}</div>
    <label class="f" id="venL">Te paga el<input id="vven" type="date" value="${esc(d.vence)}"></label>
    <div class="two"><label class="f">Fecha de venta<input id="vf" type="date" value="${esc(d.fecha)}" required></label><span></span></div>
    <label class="f">Notas<textarea id="vn" placeholder="Ej. entregar el viernes">${esc(d.notas)}</textarea></label>
    <div class="actions">${edit ? '<button type="button" class="btn ghost" id="del">Eliminar</button>' : ''}<button class="btn" type="submit">${edit ? 'Guardar cambios' : 'Guardar venta'}</button></div></form>`, root => {
    const q = s => root.querySelector(s);
    const tot = () => { q('#tot').textContent = money(sum(rows, r => r.qty * r.precio)); };
    const showPag = () => { q('#venL').hidden = d.pagado; q('#metL').hidden = !d.pagado; };
    const snapshot = () => ({ d: { ...d, clienteId: q('#vc').value, nuevoNombre: q('#vcn').value, fecha: q('#vf').value, vence: q('#vven').value, notas: q('#vn').value }, rows: rows.map(r => ({ ...r })) });
    showPag(); tot();
    q('#lines').addEventListener('click', e => {
      const ed = e.target.closest('[data-edit]');
      if (ed) {
        const s = snapshot();
        return productForm(find('productos', ed.dataset.edit), p => {
          if (p) s.rows = s.rows.map(r => r.productoId === p.id ? { ...r, precio: undefined } : r);
          saleForm(v, preCliente, s);
        });
      }
      const b = e.target.closest('[data-d]'); if (!b) return;
      const el = b.closest('.line'), r = rows[el.dataset.i];
      r.qty = Math.max(0, r.qty + Number(b.dataset.d));
      el.querySelector('.qty').value = r.qty || ''; el.classList.toggle('on', r.qty > 0); tot();
    });
    q('#lines').addEventListener('input', e => {
      const k = e.target.dataset.k; if (!k) return;
      const el = e.target.closest('.line'), r = rows[el.dataset.i];
      if (k === 'qty') { r.qty = Math.max(0, Math.floor(num(e.target.value))); el.classList.toggle('on', r.qty > 0); }
      else r.precio = num(e.target.value);
      tot();
    });
    q('#lines').addEventListener('focusin', e => { if (e.target.classList.contains('qty')) e.target.select(); });
    q('#addp').addEventListener('click', () => {
      const s = snapshot();
      productForm({}, p => { if (p) s.rows.push({ productoId: p.id, nombre: p.nombre, qty: 1 }); saleForm(v, preCliente, s); });
    });
    q('#vc').addEventListener('change', e => { q('#vcnL').hidden = e.target.value !== '__new'; if (e.target.value === '__new') q('#vcn').focus(); });
    bindSeg(root, 'pag', x => { d.pagado = x === 'Pagado'; showPag(); });
    bindSeg(root, 'met', x => { d.metodo = x; });
    q('#del')?.addEventListener('click', async () => { if (await ask('¿Eliminar esta venta?')) { closeSheet(); remove('ventas', v, 'Venta'); } });
    q('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const items = rows.filter(r => r.qty > 0).map(r => ({ productoId: r.productoId, nombre: r.nombre, qty: r.qty, precio: r.precio }));
      if (!items.length) return toast('Pon cuántos se vendieron');
      let clienteId = q('#vc').value, clienteNom = '';
      if (!d.pagado && !clienteId) return toast('Para dejarla pendiente elige quién te debe');
      if (clienteId === '__new') {
        const nombre = q('#vcn').value.trim();
        if (!nombre) return toast('Escribe el nombre del cliente');
        const c = await save('clientes', { id: uid(), nombre, telefono: '', tipo: 'Persona', direccion: '', notas: '' });
        clienteId = c.id;
      }
      if (clienteId) clienteNom = find('clientes', clienteId)?.nombre || '';
      const total = sum(items, i => i.qty * i.precio);
      const fecha = q('#vf').value || today();
      await save('ventas', { ...v, id: v.id || uid(), fecha, clienteId, clienteNombre: clienteNom, items, detalle: items.map(i => `${i.qty}x ${i.nombre}`).join(', '), total,
        metodo: d.pagado ? d.metodo : '', pagado: d.pagado, pagadoFecha: d.pagado ? (v.pagado ? v.pagadoFecha || fecha : today()) : '', vence: d.pagado ? '' : q('#vven').value, notas: q('#vn').value.trim() });
      closeSheet(); toast(edit ? 'Venta actualizada' : `Venta guardada · ${money(total)}`);
    });
  });
}

function cobrar(v) {
  let metodo = 'Efectivo';
  openSheet('Registrar pago', `<p style="margin-top:0"><b>${esc(clienteNombre(v))}</b> te paga <b>${money(v.total)}</b>.</p>
    <label class="f">¿Cómo te pagó?</label>${seg('met', METODOS, metodo)}
    <div class="actions"><button class="btn ghost" type="button" data-act="venta-edit" data-id="${esc(v.id)}">Ver venta</button><button class="btn" type="button" id="ok">Marcar como pagada</button></div>`, root => {
    bindSeg(root, 'met', x => { metodo = x; });
    root.querySelector('#ok').addEventListener('click', async () => {
      await save('ventas', { ...v, pagado: true, metodo, pagadoFecha: today(), vence: '' });
      closeSheet(); toast(`Cobrado ${money(v.total)}`);
    });
  });
}

function clientForm(c = {}) {
  const edit = !!c.id;
  openSheet(edit ? 'Editar cliente' : 'Nuevo cliente', `<form id="f">
    <label class="f">Nombre<input id="cn" required value="${esc(c.nombre)}" autocomplete="off"></label>
    <label class="f">Teléfono / WhatsApp<input id="ct" type="tel" inputmode="tel" value="${esc(c.telefono)}" placeholder="33 1234 5678"></label>
    <label class="f">Tipo</label>${seg('tipo', TIPOS, c.tipo || 'Persona')}
    <label class="f">Dirección o lugar de entrega<input id="cd" value="${esc(c.direccion)}"></label>
    <label class="f">Notas<textarea id="cno" placeholder="Ej. le gustan sin nuez">${esc(c.notas)}</textarea></label>
    <div class="actions">${edit ? '<button type="button" class="btn ghost" id="del">Eliminar</button>' : ''}<button class="btn" type="submit">Guardar</button></div></form>`, root => {
    let tipo = c.tipo || 'Persona';
    bindSeg(root, 'tipo', x => { tipo = x; });
    root.querySelector('#del')?.addEventListener('click', async () => {
      const s = statsCliente(c.id);
      if (await ask(s.n ? `¿Eliminar a ${c.nombre}? Sus ${s.n} ventas se conservan.` : `¿Eliminar a ${c.nombre}?`)) { closeSheet(); remove('clientes', c, 'Cliente'); }
    });
    root.querySelector('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const rec = await save('clientes', { ...c, id: c.id || uid(), nombre: root.querySelector('#cn').value.trim(), telefono: root.querySelector('#ct').value.trim(), tipo, direccion: root.querySelector('#cd').value.trim(), notas: root.querySelector('#cno').value.trim() });
      toast(edit ? 'Cliente actualizado' : 'Cliente agregado'); clientDetail(rec);
    });
    if (!edit) setTimeout(() => root.querySelector('#cn').focus(), 50);
  });
}

function waLink(tel, text) {
  let d = String(tel || '').replace(/\D/g, '');
  if (d.length === 10) d = '52' + d;
  return d.length >= 11 ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : '';
}
function clientDetail(c) {
  const s = statsCliente(c.id);
  const msg = `¡Hola ${c.nombre}! Te escribo de Che' Brownies 🍫 para recordarte el pago pendiente de ${money(s.debe)}. ¡Gracias!`;
  const wa = waLink(c.telefono, s.debe ? msg : `¡Hola ${c.nombre}! Te escribo de Che' Brownies 🍫`);
  openSheet(c.nombre, `${c.tipo || c.telefono ? `<p class="muted" style="margin:-6px 0 0">${esc([c.tipo, c.telefono].filter(Boolean).join(' · '))}</p>` : ''}
    ${c.direccion ? `<p style="margin:6px 0 0">${esc(c.direccion)}</p>` : ''}${c.notas ? `<p class="muted" style="margin:6px 0 0">${esc(c.notas)}</p>` : ''}
    <div class="stats"><div><span>Compras</span><b>${s.n}</b></div><div><span>Total</span><b>${money(s.total)}</b></div><div><span>Debe</span><b style="color:${s.debe ? 'var(--red)' : 'inherit'}">${money(s.debe)}</b></div></div>
    <div class="actions" style="margin-top:0"><button class="btn" type="button" data-act="venta-para" data-id="${esc(c.id)}">Nueva venta</button>
    ${wa ? `<a class="btn ghost" style="display:grid;place-items:center;text-decoration:none" href="${esc(wa)}" target="_blank" rel="noopener">${s.debe ? 'Recordar pago' : 'WhatsApp'}</a>` : ''}
    <button class="btn ghost" type="button" data-act="cliente-edit" data-id="${esc(c.id)}">Editar</button></div>
    <h2>Historial</h2>${s.vs.length ? `<div class="list">${s.vs.sort((a, b) => String(b.fecha).localeCompare(a.fecha)).map(ventaItem).join('')}</div>` : '<p class="muted">Aún no tiene compras.</p>'}`);
}

function gastoForm(g = {}) {
  const edit = !!g.id;
  const recientes = [];
  live('gastos').sort((a, b) => b.updatedAt - a.updatedAt).forEach(x => { if (recientes.length < 8 && !recientes.find(r => r.concepto === x.concepto)) recientes.push(x); });
  const provs = [...new Set([...live('gastos').map(x => x.proveedor).filter(Boolean), ...PROVEEDORES])];
  openSheet(edit ? 'Editar gasto' : 'Nuevo gasto', `<form id="f">
    ${!edit && recientes.length ? `<label class="f">Repetir uno reciente</label><div class="chips" style="margin-top:6px">${recientes.map((r, i) => `<button type="button" class="chip" data-r="${i}">${esc(r.concepto)}</button>`).join('')}</div>` : ''}
    <label class="f">¿Qué compraste o pagaste?<input id="gc" list="dlc" required value="${esc(g.concepto)}" autocomplete="off"></label>
    <datalist id="dlc">${CONCEPTOS.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <div class="two"><label class="f">Monto<input id="gm" type="number" inputmode="decimal" min="0" step="any" required value="${g.monto ?? ''}" placeholder="$"></label>
    <label class="f">Fecha<input id="gf" type="date" value="${esc(g.fecha || today())}"></label></div>
    <label class="f">Categoría<select id="gcat">${CATEGORIAS.map(c => `<option ${c === (g.categoria || 'Insumos') ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
    <label class="f">Proveedor<input id="gp" list="dlp" value="${esc(g.proveedor)}" autocomplete="off" placeholder="Opcional"></label>
    <datalist id="dlp">${provs.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <label class="f">Pagaste con</label>${seg('met', METODOS, g.metodo || 'Efectivo')}
    <label class="f">Notas<textarea id="gn">${esc(g.notas)}</textarea></label>
    <div class="actions">${edit ? '<button type="button" class="btn ghost" id="del">Eliminar</button>' : ''}<button class="btn" type="submit">Guardar gasto</button></div></form>`, root => {
    let metodo = g.metodo || 'Efectivo';
    bindSeg(root, 'met', x => { metodo = x; });
    const q = s => root.querySelector(s);
    q('#gc').addEventListener('change', e => { const c = CAT_DE[e.target.value]; if (c) q('#gcat').value = c; });
    root.querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => {
      const r = recientes[b.dataset.r];
      q('#gc').value = r.concepto; q('#gm').value = r.monto; q('#gcat').value = r.categoria || 'Insumos'; q('#gp').value = r.proveedor || '';
      q('#gm').focus(); q('#gm').select();
    }));
    q('#del')?.addEventListener('click', async () => { if (await ask('¿Eliminar este gasto?')) { closeSheet(); remove('gastos', g, 'Gasto'); } });
    q('#f').addEventListener('submit', async e => {
      e.preventDefault();
      await save('gastos', { ...g, id: g.id || uid(), concepto: q('#gc').value.trim(), monto: num(q('#gm').value), fecha: q('#gf').value || today(), categoria: q('#gcat').value, proveedor: q('#gp').value.trim(), metodo, notas: q('#gn').value.trim() });
      closeSheet(); toast(edit ? 'Gasto actualizado' : 'Gasto guardado');
    });
  });
}

// onDone(producto | null): si viene de una venta, regresa a ella en vez de cerrar
function productForm(p = {}, onDone = null) {
  const edit = !!p.id;
  openSheet(edit ? 'Editar producto' : 'Nuevo producto', `<form id="f">
    ${onDone ? '<button type="button" class="link" id="back" style="margin:-8px 0 0">‹ Volver a la venta</button>' : ''}
    <label class="f">Nombre<input id="pn" required value="${esc(p.nombre)}" autocomplete="off" placeholder="Ej. Brownie con nuez"></label>
    <div class="two"><label class="f">Precio de venta<input id="pp" type="number" inputmode="decimal" min="0" step="any" value="${num(p.precio) || ''}" placeholder="$"></label>
    <label class="f">Costo por pieza<input id="pc" type="number" inputmode="decimal" min="0" step="any" value="${num(p.costo) || ''}" placeholder="Opcional"></label></div>
    <p class="muted" id="pm" style="margin:8px 0 0"></p>
    <label class="f">¿Mostrar al vender?</label>${seg('act', ['Sí', 'No'], p.activo === false ? 'No' : 'Sí')}
    <div class="actions">${edit ? '<button type="button" class="btn ghost" id="del">Eliminar</button>' : ''}<button class="btn" type="submit">Guardar</button></div></form>`, root => {
    const q = s => root.querySelector(s);
    const done = r => onDone ? onDone(r) : closeSheet();
    let activo = p.activo !== false;
    bindSeg(root, 'act', x => { activo = x === 'Sí'; });
    const mg = () => { const pr = num(q('#pp').value), co = num(q('#pc').value); q('#pm').textContent = pr && co ? `Ganas ${money(pr - co)} por pieza (${Math.round((pr - co) / pr * 100)}%)` : ''; };
    q('#pp').addEventListener('input', mg); q('#pc').addEventListener('input', mg); mg();
    q('#back')?.addEventListener('click', () => done(null));
    q('#del')?.addEventListener('click', async () => { if (await ask(`¿Eliminar ${p.nombre}? Las ventas pasadas se conservan.`)) { await remove('productos', p, 'Producto'); done(null); } });
    q('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const orden = p.orden || Math.max(0, ...live('productos').map(x => x.orden || 0)) + 1;
      const r = await save('productos', { ...p, id: p.id || uid(), nombre: q('#pn').value.trim(), precio: num(q('#pp').value), costo: num(q('#pc').value), activo, orden });
      toast('Producto guardado'); done(r);
    });
    if (!edit) setTimeout(() => q('#pn').focus(), 50);
  });
}

/* ---------- respaldo en archivo ---------- */
function exportar() {
  const data = { app: 'che-brownies', version: 1, exportado: new Date().toISOString() };
  TABLES.forEach(t => { data[t] = S[t].map(({ _dirty, ...r }) => r); });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = `che-brownies-${today()}.json`; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importar(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'che-brownies') throw new Error();
    let n = 0;
    for (const t of TABLES) {
      const upd = [];
      for (const r of data[t] || []) { const l = find(t, r.id); if (!l || Number(r.updatedAt) > Number(l.updatedAt)) { const rec = { ...r, _dirty: 1 }; const i = S[t].findIndex(x => x.id === r.id); if (i < 0) S[t].push(rec); else S[t][i] = rec; upd.push(rec); n++; } }
      if (upd.length) await putMany(t, upd);
    }
    render(); queueSync(); toast(`Copia restaurada · ${n} registros`);
  } catch { toast('Ese archivo no es una copia de Che\' Brownies'); }
}

/* ---------- avisos ---------- */
let toastT;
function toast(msg, btn, fn) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${btn ? `<button type="button">${esc(btn)}</button>` : ''}`;
  if (btn) t.querySelector('button').onclick = () => { t.classList.remove('show'); fn(); };
  t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), btn ? 6000 : 2600);
}

function rangoForm() {
  const [a, b] = rango();
  openSheet('Elegir fechas', `<form id="f"><div class="two"><label class="f">Desde<input id="rd" type="date" value="${a}" required></label><label class="f">Hasta<input id="rh" type="date" value="${b > today() ? today() : b}" required></label></div>
    <div class="chips">${[['Últimos 7 días', 6], ['Últimos 30 días', 29], ['Últimos 90 días', 89]].map(([l, n]) => `<button type="button" class="chip" data-n="${n}">${l}</button>`).join('')}</div>
    <div class="actions"><button class="btn" type="submit">Ver este periodo</button></div></form>`, root => {
    const q = s => root.querySelector(s);
    root.querySelectorAll('[data-n]').forEach(c => c.addEventListener('click', () => { q('#rh').value = today(); q('#rd').value = addDays(today(), -Number(c.dataset.n)); }));
    q('#f').addEventListener('submit', e => {
      e.preventDefault();
      let d = q('#rd').value, h = q('#rh').value; if (d > h) [d, h] = [h, d];
      st.per = { tipo: 'rango', ref: h, desde: d, hasta: h }; st.lim = 40; closeSheet(); render();
    });
  });
}

/* ---------- eventos ---------- */
const ACT = {
  tab: b => { st.tab = b.dataset.tab; st.lim = 40; render(); scrollTo(0, 0); },
  per: b => { st.per = { tipo: b.dataset.t, ref: st.per.tipo === 'rango' ? st.per.hasta : st.per.ref }; if (st.per.ref > today()) st.per.ref = today(); cfg.per = b.dataset.t; saveCfg(); st.lim = 40; render(); },
  mover: b => { moverPeriodo(Number(b.dataset.n)); st.lim = 40; render(); },
  rango: rangoForm,
  'mas-items': () => { st.lim += 40; render(); },
  'cobrar-lista': () => { st.tab = 'ventas'; st.ventasFiltro = 'cobrar'; st.lim = 40; render(); scrollTo(0, 0); },
  'nueva-venta': () => saleForm(),
  'nuevo-gasto': () => gastoForm(),
  vf: b => { st.ventasFiltro = b.dataset.f; st.lim = 40; render(); },
  venta: b => { const v = find('ventas', b.dataset.id); if (v) v.pagado ? saleForm(v) : cobrar(v); },
  'venta-edit': b => saleForm(find('ventas', b.dataset.id)),
  'venta-para': b => saleForm({}, b.dataset.id),
  cliente: b => clientDetail(find('clientes', b.dataset.id)),
  'cliente-edit': b => clientForm(find('clientes', b.dataset.id)),
  gasto: b => gastoForm(find('gastos', b.dataset.id)),
  producto: b => productForm(find('productos', b.dataset.id)),
  sync: () => sync(true),
  export: exportar,
  install: async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; render(); },
  close: closeSheet,
};
document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab]:not([data-act])');
  if (t && t.closest('.tabs')) { st.tab = t.dataset.tab; st.lim = 40; render(); scrollTo(0, 0); return; }
  const b = e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b, e);
});
$('#fab').addEventListener('click', () => ({ ventas: saleForm, clientes: clientForm, gastos: gastoForm, productos: productForm }[st.tab]?.()));
$('#sheet').addEventListener('click', e => { if (e.target === e.currentTarget) closeSheet(); });
document.addEventListener('input', e => { if (e.target.id === 'q') { st.q = e.target.value; listClientes(); } });
document.addEventListener('change', e => { if (e.target.id === 'imp' && e.target.files[0]) importar(e.target.files[0]); });
document.addEventListener('submit', e => {
  if (e.target.id !== 'fsync') return;
  e.preventDefault();
  const url = $('#syncUrl').value.trim();
  if (url && !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) return toast('La dirección debe empezar con https://script.google.com/');
  if (url !== cfg.syncUrl) cfg.since = 0;
  cfg.syncUrl = url; cfg.syncKey = $('#syncKey').value; saveCfg();
  toast('Guardado'); sync(true);
});
addEventListener('online', () => { pill(); sync(false); });
addEventListener('offline', pill);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; render(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && dirtyCount()) sync(false); });

/* ---------- arranque ---------- */
(async () => {
  st.per.ref = today();
  try {
    db = await openDB();
    for (const t of TABLES) S[t] = await getAll(t);
    cfg = (await req(db.transaction('meta').objectStore('meta').get('cfg'))) || {};
    if (!cfg.seeded) {
      const seed = SEED.filter(p => !find('productos', p.id)).map(p => ({ ...p, activo: true, updatedAt: 1, _dirty: 1 }));
      S.productos.push(...seed); await putMany('productos', seed);
      cfg.seeded = cfg.seed2 = true; saveCfg();
    }
    if (!cfg.seed2) { // v1 traía productos de ejemplo: se quitan y queda Brownie clásico a $15
      const upd = [];
      ['p-untable', 'p-vaso', 'p-snackbar'].forEach(id => { const p = find('productos', id); if (p && !p.deleted) upd.push(Object.assign(p, { deleted: true, updatedAt: Date.now(), _dirty: 1 })); });
      const b = find('productos', 'p-brownie');
      if (b && !b.deleted) upd.push(Object.assign(b, { nombre: 'Brownie clásico', precio: 15, updatedAt: Date.now(), _dirty: 1 }));
      if (upd.length) await putMany('productos', upd);
      cfg.seed2 = true; saveCfg();
    }
    if (PER[cfg.per]) st.per.tipo = cfg.per;
    navigator.storage?.persist?.();
  } catch (e) {
    $('#view').innerHTML = `<div class="empty"><b>No se pudo abrir la base de datos</b>${esc(e.message || e)}</div>`; return;
  }
  render();
  sync(false);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const habia = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (habia) toast('Hay una versión nueva de la app', 'Actualizar', () => location.reload()); });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
}

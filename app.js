/* Che' Brownies — control de ventas, clientes y gastos.
   Todo se guarda en el teléfono (IndexedDB) y se respalda en Google Sheets cuando hay internet. */
{
const TABLES = ['clientes', 'productos', 'ventas', 'gastos'];
const S = { clientes: [], productos: [], ventas: [], gastos: [] };
let db, cfg = {}, syncing = false, syncError = '', installEvt = null;
const st = { tab: 'inicio', month: '', ventasFiltro: 'todas', q: '' };

const CATEGORIAS = ['Insumos', 'Empaque', 'Gas', 'Renta', 'Sueldos', 'Transporte', 'Equipo', 'Publicidad', 'Otros'];
const METODOS = ['Efectivo', 'Transferencia', 'Tarjeta'];
const TIPOS = ['Persona', 'Tienda', 'Escuela', 'Evento', 'Otro'];
const CONCEPTOS = ['Masa para brownie', 'Chocolate amargo', 'Chocolate semiamargo', 'Cacao en polvo', 'Aceite de coco', 'Aceite', 'Harina', 'Huevo', 'Leche en polvo', 'Leche líquida', 'Vainilla', 'Lecitina de soya', 'Splenda', 'Frascos 240 ml', 'Frascos 50 ml', 'Etiquetas', 'Aluminio', 'Guantes', 'Garrafón de agua', 'Gas', 'Renta', 'Sueldo'];
const CAT_DE = { 'Frascos 240 ml': 'Empaque', 'Frascos 50 ml': 'Empaque', 'Etiquetas': 'Empaque', 'Aluminio': 'Empaque', 'Gas': 'Gas', 'Renta': 'Renta', 'Sueldo': 'Sueldos' };
const PROVEEDORES = ['La concha', 'Costco', 'La alacena', 'Farmacia del ahorro', 'Envases mora', 'Sr postre'];
const SEED = [
  { id: 'p-brownie', nombre: 'Brownie clásico triple chocolate', precio: 0, costo: 7.81, orden: 1 },
  { id: 'p-untable', nombre: 'Untable de chocolate 240 ml', precio: 0, costo: 47.95, orden: 2 },
  { id: 'p-vaso', nombre: 'Vaso preparado fresa y bubulubu', precio: 0, costo: 0, orden: 3 },
  { id: 'p-snackbar', nombre: 'Brownie Snack Bar (evento)', precio: 0, costo: 0, orden: 4 },
];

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
const shiftMonth = (m, n) => { const d = parseD(m + '-01'); d.setMonth(d.getMonth() + n); return ymd(d).slice(0, 7); };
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
    syncError = navigator.onLine ? (e.message || 'No se pudo conectar') : '';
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
  const fab = $('#fab'), lbl = { inicio: 'Venta', ventas: 'Venta', clientes: 'Cliente', gastos: 'Gasto', productos: 'Producto' }[st.tab];
  fab.hidden = !lbl; $('#fabLabel').textContent = lbl || '';
  const v = $('#view');
  v.innerHTML = { inicio: vInicio, ventas: vVentas, clientes: vClientes, gastos: vGastos, mas: vMas, productos: vProductos }[st.tab]();
  if (st.tab === 'clientes') listClientes();
  pill();
}

const monthNav = () => `<div class="monthnav"><button data-act="mes" data-n="-1" aria-label="Mes anterior">‹</button><b>${esc(monthLabel(st.month))}</b><button data-act="mes" data-n="1" aria-label="Mes siguiente">›</button></div>`;
const ventasMes = () => live('ventas').filter(v => String(v.fecha).startsWith(st.month));
const gastosMes = () => live('gastos').filter(g => String(g.fecha).startsWith(st.month));

function vInicio() {
  const vs = ventasMes(), gs = gastosMes();
  const ingresos = sum(vs, v => v.total), gastos = sum(gs, g => g.monto), porCobrar = sum(pendiente(), v => v.total);
  const ganancia = ingresos - gastos;
  // ventas por producto
  const porProd = {};
  vs.forEach(v => (v.items || []).forEach(i => { const k = i.nombre; porProd[k] = porProd[k] || { q: 0, t: 0 }; porProd[k].q += num(i.qty); porProd[k].t += num(i.qty) * num(i.precio); }));
  const prods = Object.entries(porProd).sort((a, b) => b[1].t - a[1].t);
  const maxP = Math.max(1, ...prods.map(p => p[1].t));
  // por día
  const d0 = parseD(st.month + '-01'), nd = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate();
  const perDay = Array.from({ length: nd }, (_, i) => sum(vs.filter(v => v.fecha === `${st.month}-${pad(i + 1)}`), v => v.total));
  const maxD = Math.max(1, ...perDay), hoy = today();
  const deben = pendiente().sort((a, b) => String(a.vence || '').localeCompare(String(b.vence || '')));
  const sinPrecio = live('productos').some(p => p.activo !== false && !num(p.precio));
  const hoyTotal = sum(live('ventas').filter(v => v.fecha === hoy), v => v.total);

  return `<section class="hero">${monthNav()}
    <div class="lbl">Ganancia del mes</div>
    <div class="big">${money(ganancia)}</div>
    <div class="lbl">Hoy llevas ${money(hoyTotal)} en ventas</div>
    <div class="kpis">
      <div class="kpi"><span>Ventas</span><b>${money(ingresos)}</b></div>
      <div class="kpi"><span>Gastos</span><b>${money(gastos)}</b></div>
      <div class="kpi ${porCobrar ? 'warn' : ''}"><span>Por cobrar</span><b>${money(porCobrar)}</b></div>
    </div></section>
    ${sinPrecio ? `<div class="notice"><span>Ponle precio a tus productos para que las ventas se llenen solas.</span><button class="btn sm" data-act="tab" data-tab="productos">Poner precios</button></div>` : ''}
    ${installEvt ? `<div class="notice" style="background:var(--card)"><span>Instala la app en tu celular para usarla sin internet.</span><button class="btn sm" data-act="install">Instalar</button></div>` : ''}
    <h2>Ventas por día</h2>
    <div class="card"><div class="days">${perDay.map((t, i) => `<div class="${t ? '' : 'z'} ${`${st.month}-${pad(i + 1)}` === hoy ? 'today' : ''}" style="height:${t ? Math.max(4, t / maxD * 100) : 2}%" title="${i + 1}: ${esc(money(t))}"></div>`).join('')}</div>
    <div class="daysx"><span>1</span><span>${Math.ceil(nd / 2)}</span><span>${nd}</span></div></div>
    <h2>Lo que más vendes</h2>
    ${prods.length ? `<div class="card bars">${prods.map(([n, p]) => `<div class="bar"><div class="lab"><span>${esc(n)} · ${p.q} pz</span><b>${money(p.t)}</b></div><div class="tr"><i style="width:${p.t / maxP * 100}%"></i></div></div>`).join('')}</div>`
      : `<div class="card empty"><b>Aún no hay ventas este mes</b>Toca “Venta” para registrar la primera.</div>`}
    <h2>Quién te debe</h2>
    ${deben.length ? `<div class="list">${deben.map(ventaItem).join('')}</div>` : `<div class="card empty"><b>Nadie te debe</b>Las ventas que marques como pendientes aparecerán aquí.</div>`}`;
}

function ventaItem(v) {
  const vencida = !v.pagado && v.vence && v.vence < today();
  const det = (v.items || []).map(i => `${i.qty}× ${i.nombre}`).join(', ');
  return `<button class="item" data-act="venta" data-id="${esc(v.id)}">
    <span class="grow"><span class="t">${esc(clienteNombre(v))}</span><span class="s">${esc(det)}</span>
    ${v.pagado ? '' : `<span class="s"><span class="badge">${vencida ? 'Vencida' : 'Debe'}</span> ${v.vence ? 'paga el ' + esc(shortDate(v.vence)) : ''}</span>`}</span>
    <span class="amt">${money(v.total)}<small>${esc(v.pagado ? v.metodo || '' : shortDate(v.fecha))}</small></span></button>`;
}

function grouped(arr, itemFn) {
  const g = {};
  arr.forEach(x => { (g[x.fecha] = g[x.fecha] || []).push(x); });
  return Object.keys(g).sort().reverse().map(d => `<div class="day spread"><span>${esc(dayLabel(d))}</span><span>${money(sum(g[d], x => x.total ?? x.monto))}</span></div><div class="list">${g[d].sort((a, b) => b.updatedAt - a.updatedAt).map(itemFn).join('')}</div>`).join('');
}

function vVentas() {
  const f = st.ventasFiltro;
  let vs = f === 'cobrar' ? pendiente() : ventasMes();
  return `<section class="hero">${f === 'cobrar' ? '<div class="monthnav"><b>Todas las fechas</b></div>' : monthNav()}
    <div class="lbl">${f === 'cobrar' ? 'Te deben' : 'Vendiste'}</div><div class="big">${money(sum(vs, v => v.total))}</div>
    <div class="lbl">${vs.length} ${vs.length === 1 ? 'venta' : 'ventas'}</div></section>
    <div class="chips"><button class="chip" data-act="vf" data-f="todas" aria-pressed="${f === 'todas'}">Del mes</button><button class="chip" data-act="vf" data-f="cobrar" aria-pressed="${f === 'cobrar'}">Por cobrar (${pendiente().length})</button></div>
    ${vs.length ? grouped(vs, ventaItem) : `<div class="empty"><b>${f === 'cobrar' ? 'Nadie te debe' : 'Sin ventas este mes'}</b>${f === 'cobrar' ? '¡Todo cobrado!' : 'Toca “Venta” para agregar una.'}</div>`}`;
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
  const gs = gastosMes(), total = sum(gs, g => g.monto);
  const cat = {}; gs.forEach(g => { cat[g.categoria || 'Otros'] = (cat[g.categoria || 'Otros'] || 0) + num(g.monto); });
  const cats = Object.entries(cat).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...cats.map(c => c[1]));
  return `<section class="hero">${monthNav()}<div class="lbl">Gastaste</div><div class="big">${money(total)}</div>
    <div class="lbl">${gs.length} ${gs.length === 1 ? 'gasto' : 'gastos'}</div></section>
    ${cats.length ? `<h2>Por categoría</h2><div class="card bars">${cats.map(([n, t]) => `<div class="bar"><div class="lab"><span>${esc(n)}</span><b>${money(t)}</b></div><div class="tr"><i style="width:${t / max * 100}%"></i></div></div>`).join('')}</div>` : ''}
    ${gs.length ? `<h2>Movimientos</h2>` + grouped(gs, g => `<button class="item" data-act="gasto" data-id="${esc(g.id)}"><span class="grow"><span class="t">${esc(g.concepto)}</span><span class="s">${esc([g.categoria, g.proveedor].filter(Boolean).join(' · '))}</span></span><span class="amt">${money(g.monto)}</span></button>`)
      : `<div class="empty"><b>Sin gastos este mes</b>Toca “Gasto” para registrar insumos, gas, renta…</div>`}`;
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

function saleForm(v = {}, preCliente = '') {
  const edit = !!v.id;
  const d = { fecha: v.fecha || today(), clienteId: v.clienteId || preCliente || '', metodo: v.metodo || 'Efectivo', pagado: v.pagado ?? true, vence: v.vence || addDays(today(), 7), notas: v.notas || '' };
  const prev = new Map((v.items || []).map(i => [i.productoId, i]));
  const rows = live('productos').filter(p => p.activo !== false).sort(byOrden).map(p => ({ productoId: p.id, nombre: p.nombre, precio: prev.get(p.id)?.precio ?? num(p.precio), qty: num(prev.get(p.id)?.qty) }));
  prev.forEach((i, id) => { if (!rows.find(r => r.productoId === id)) rows.push({ ...i, qty: num(i.qty), precio: num(i.precio), free: id.startsWith('otro') }); });
  if (!rows.some(r => r.free)) rows.push({ productoId: 'otro-' + uid().slice(0, 8), nombre: '', precio: 0, qty: 0, free: true });
  const cs = live('clientes').sort((a, b) => a.nombre.localeCompare(b.nombre));

  openSheet(edit ? 'Editar venta' : 'Nueva venta', `<form id="f">
    <label class="f">Cliente<select id="vc"><option value="">Mostrador / sin nombre</option><option value="__new">+ Cliente nuevo…</option>${cs.map(c => `<option value="${esc(c.id)}" ${c.id === d.clienteId ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
    <label class="f" id="vcnL" hidden>Nombre del cliente nuevo<input id="vcn" autocomplete="off"></label>
    <div class="lines" id="lines">${rows.map((r, i) => `<div class="line ${r.qty ? 'on' : ''}" data-i="${i}"><div style="flex:1">
      ${r.free ? `<input class="free" data-k="nombre" placeholder="Otro producto" value="${esc(r.nombre)}">` : `<span class="nm">${esc(r.nombre)}</span>`}
      <label class="pr">$<input type="number" inputmode="decimal" min="0" step="any" data-k="precio" value="${r.precio || ''}" placeholder="precio"> c/u</label></div>
      <div class="step"><button type="button" data-d="-1" aria-label="Quitar uno">−</button><output>${r.qty}</output><button type="button" data-d="1" aria-label="Agregar uno">+</button></div></div>`).join('')}</div>
    <div class="total"><span>Total</span><b id="tot">$0</b></div>
    <label class="f">¿Ya te pagó?</label>${seg('pag', ['Pagado', 'Pendiente'], d.pagado ? 'Pagado' : 'Pendiente')}
    <div id="metL"><label class="f">Forma de pago</label>${seg('met', METODOS, d.metodo)}</div>
    <label class="f" id="venL">Te paga el<input id="vven" type="date" value="${esc(d.vence)}"></label>
    <div class="two"><label class="f">Fecha de venta<input id="vf" type="date" value="${esc(d.fecha)}" required></label><span></span></div>
    <label class="f">Notas<textarea id="vn" placeholder="Ej. entregar el viernes">${esc(d.notas)}</textarea></label>
    <div class="actions">${edit ? '<button type="button" class="btn ghost" id="del">Eliminar</button>' : ''}<button class="btn" type="submit">${edit ? 'Guardar cambios' : 'Guardar venta'}</button></div></form>`, root => {
    const tot = () => { root.querySelector('#tot').textContent = money(sum(rows, r => r.qty * r.precio)); };
    const showPag = () => { root.querySelector('#venL').hidden = d.pagado; root.querySelector('#metL').hidden = !d.pagado; };
    showPag(); tot();
    root.querySelector('#lines').addEventListener('click', e => {
      const b = e.target.closest('[data-d]'); if (!b) return;
      const el = b.closest('.line'), r = rows[el.dataset.i];
      r.qty = Math.max(0, r.qty + Number(b.dataset.d));
      el.querySelector('output').textContent = r.qty; el.classList.toggle('on', r.qty > 0); tot();
    });
    root.querySelector('#lines').addEventListener('input', e => {
      const k = e.target.dataset.k; if (!k) return;
      const r = rows[e.target.closest('.line').dataset.i];
      r[k] = k === 'precio' ? num(e.target.value) : e.target.value; tot();
    });
    root.querySelector('#vc').addEventListener('change', e => { root.querySelector('#vcnL').hidden = e.target.value !== '__new'; if (e.target.value === '__new') root.querySelector('#vcn').focus(); });
    bindSeg(root, 'pag', x => { d.pagado = x === 'Pagado'; showPag(); });
    bindSeg(root, 'met', x => { d.metodo = x; });
    root.querySelector('#del')?.addEventListener('click', async () => { if (await ask('¿Eliminar esta venta?')) { closeSheet(); remove('ventas', v, 'Venta'); } });
    root.querySelector('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const items = rows.filter(r => r.qty > 0).map(r => ({ productoId: r.productoId, nombre: r.free ? (r.nombre.trim() || 'Otro') : r.nombre, qty: r.qty, precio: r.precio }));
      if (!items.length) return toast('Agrega al menos un producto con +');
      let clienteId = root.querySelector('#vc').value, clienteNom = '';
      if (clienteId === '__new') {
        const nombre = root.querySelector('#vcn').value.trim();
        if (!nombre) return toast('Escribe el nombre del cliente');
        const c = await save('clientes', { id: uid(), nombre, telefono: '', tipo: 'Persona', direccion: '', notas: '' });
        clienteId = c.id;
      }
      if (clienteId) clienteNom = find('clientes', clienteId)?.nombre || '';
      const total = sum(items, i => i.qty * i.precio);
      if (!d.pagado && !clienteId) return toast('Para dejarla pendiente elige quién te debe');
      const fecha = root.querySelector('#vf').value || today();
      await save('ventas', { ...v, id: v.id || uid(), fecha, clienteId, clienteNombre: clienteNom, items, detalle: items.map(i => `${i.qty}x ${i.nombre}`).join(', '), total,
        metodo: d.pagado ? d.metodo : '', pagado: d.pagado, pagadoFecha: d.pagado ? (v.pagado ? v.pagadoFecha || fecha : today()) : '', vence: d.pagado ? '' : root.querySelector('#vven').value, notas: root.querySelector('#vn').value.trim() });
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

function productForm(p = {}) {
  const edit = !!p.id;
  openSheet(edit ? 'Editar producto' : 'Nuevo producto', `<form id="f">
    <label class="f">Nombre<input id="pn" required value="${esc(p.nombre)}"></label>
    <div class="two"><label class="f">Precio de venta<input id="pp" type="number" inputmode="decimal" min="0" step="any" value="${num(p.precio) || ''}" placeholder="$"></label>
    <label class="f">Costo por pieza<input id="pc" type="number" inputmode="decimal" min="0" step="any" value="${num(p.costo) || ''}" placeholder="$"></label></div>
    <p class="muted" id="pm" style="margin:8px 0 0"></p>
    <label class="f">¿Mostrar al vender?</label>${seg('act', ['Sí', 'No'], p.activo === false ? 'No' : 'Sí')}
    <div class="actions">${edit ? '<button type="button" class="btn ghost" id="del">Eliminar</button>' : ''}<button class="btn" type="submit">Guardar</button></div></form>`, root => {
    const q = s => root.querySelector(s);
    let activo = p.activo !== false;
    bindSeg(root, 'act', x => { activo = x === 'Sí'; });
    const mg = () => { const pr = num(q('#pp').value), co = num(q('#pc').value); q('#pm').textContent = pr ? `Ganas ${money(pr - co)} por pieza (${Math.round((pr - co) / pr * 100)}%)` : ''; };
    q('#pp').addEventListener('input', mg); q('#pc').addEventListener('input', mg); mg();
    q('#del')?.addEventListener('click', async () => { if (await ask(`¿Eliminar ${p.nombre}? Las ventas pasadas se conservan.`)) { closeSheet(); remove('productos', p, 'Producto'); } });
    q('#f').addEventListener('submit', async e => {
      e.preventDefault();
      await save('productos', { ...p, id: p.id || uid(), nombre: q('#pn').value.trim(), precio: num(q('#pp').value), costo: num(q('#pc').value), activo, orden: p.orden || 50 });
      closeSheet(); toast('Producto guardado');
    });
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

/* ---------- eventos ---------- */
const ACT = {
  tab: b => { st.tab = b.dataset.tab; render(); scrollTo(0, 0); },
  mes: b => { st.month = shiftMonth(st.month, Number(b.dataset.n)); render(); },
  vf: b => { st.ventasFiltro = b.dataset.f; render(); },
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
  if (t && t.closest('.tabs')) { st.tab = t.dataset.tab; render(); scrollTo(0, 0); return; }
  const b = e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b, e);
});
$('#fab').addEventListener('click', () => ({ inicio: saleForm, ventas: saleForm, clientes: clientForm, gastos: gastoForm, productos: productForm }[st.tab]?.()));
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
  st.month = today().slice(0, 7);
  try {
    db = await openDB();
    for (const t of TABLES) S[t] = await getAll(t);
    cfg = (await req(db.transaction('meta').objectStore('meta').get('cfg'))) || {};
    if (!cfg.seeded) {
      const seed = SEED.filter(p => !find('productos', p.id)).map(p => ({ ...p, activo: true, updatedAt: 1, _dirty: 1 }));
      S.productos.push(...seed); await putMany('productos', seed);
      cfg.seeded = true; saveCfg();
    }
    navigator.storage?.persist?.();
  } catch (e) {
    $('#view').innerHTML = `<div class="empty"><b>No se pudo abrir la base de datos</b>${esc(e.message || e)}</div>`; return;
  }
  render();
  sync(false);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}

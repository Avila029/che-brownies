/**
 * Che' Brownies — respaldo en Google Sheets.
 * Pega este código en Extensiones > Apps Script de una hoja nueva (instrucciones en LEEME.md).
 * Cambia CLAVE por una palabra secreta tuya y escríbela igual en la app (Más > Respaldo).
 */
const CLAVE = 'cambia-esta-clave';

const TABLAS = {
  clientes:  ['nombre', 'telefono', 'tipo', 'direccion', 'notas'],
  productos: ['nombre', 'precio', 'costo', 'activo', 'orden'],
  ventas:    ['fecha', 'clienteNombre', 'detalle', 'total', 'pagado', 'metodo', 'vence', 'pagadoFecha', 'notas', 'clienteId', 'items'],
  gastos:    ['fecha', 'concepto', 'categoria', 'proveedor', 'monto', 'metodo', 'notas'],
};
const BASE = ['id', 'updatedAt', 'deleted', 'syncedAt'];
const NUMEROS = ['updatedAt', 'syncedAt', 'precio', 'costo', 'orden', 'total', 'monto'];
const SIONO = ['deleted', 'activo', 'pagado'];
const JSONS = ['items'];

function doGet() {
  return ContentService.createTextOutput("Che' Brownies: respaldo activo.");
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.key !== CLAVE) return salida({ ok: false, error: 'Clave incorrecta' });
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tz = ss.getSpreadsheetTimeZone();
    const ahora = Date.now();
    const desde = Number(body.since) || 0;
    const cambios = {};

    Object.keys(TABLAS).forEach(t => {
      const cols = BASE.concat(TABLAS[t]);
      const sh = hoja(ss, t, cols);
      const n = sh.getLastRow() - 1;
      const datos = n > 0 ? sh.getRange(2, 1, n, cols.length).getValues() : [];
      const pos = {};
      datos.forEach((r, i) => { pos[r[0]] = i; });

      ((body.changes && body.changes[t]) || []).forEach(rec => {
        const i = pos[rec.id];
        if (i !== undefined && Number(datos[i][1]) > Number(rec.updatedAt)) return; // la hoja tiene algo más nuevo
        const fila = cols.map(c => c === 'syncedAt' ? ahora : aCelda(c, rec[c]));
        if (i === undefined) { pos[rec.id] = datos.length; datos.push(fila); } else datos[i] = fila;
      });
      if (datos.length) sh.getRange(2, 1, datos.length, cols.length).setValues(datos);

      cambios[t] = datos.filter(r => Number(r[3]) > desde).map(r => {
        const o = {};
        cols.forEach((c, j) => { if (c !== 'syncedAt') o[c] = deCelda(c, r[j], tz); });
        return o;
      });
    });
    return salida({ ok: true, now: ahora, changes: cambios });
  } catch (err) {
    return salida({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function hoja(ss, nombre, cols) {
  let sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    cols.forEach((c, j) => { if (NUMEROS.indexOf(c) < 0 && SIONO.indexOf(c) < 0) sh.getRange(2, j + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@'); });
    sh.hideColumns(1, 4); // id, updatedAt, deleted, syncedAt son para la app
  }
  return sh;
}
function aCelda(c, v) {
  if (v === undefined || v === null) return '';
  if (JSONS.indexOf(c) >= 0) return JSON.stringify(v);
  if (SIONO.indexOf(c) >= 0) return v === true;
  return v;
}
function deCelda(c, v, tz) {
  if (JSONS.indexOf(c) >= 0) { try { return v ? JSON.parse(v) : []; } catch (e) { return []; } }
  if (NUMEROS.indexOf(c) >= 0) return Number(v) || 0;
  if (SIONO.indexOf(c) >= 0) return v === true || v === 'TRUE' || v === 'true';
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  return String(v);
}
function salida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

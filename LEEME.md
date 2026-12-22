# App Che' Brownies

App para el celular con clientes, ventas, cobros pendientes, gastos y resumen del mes.
**Funciona sin internet**: todo se guarda en el teléfono. Cuando hay conexión, se respalda sola en una hoja de Google Sheets tuya.

## Archivos

| Archivo | Para qué |
|---|---|
| `index.html`, `app.css`, `app.js` | La app |
| `sw.js` | Hace que abra sin internet. **Cambia `VERSION`** (`che-v2`, `che-v3`…) cada vez que publiques cambios |
| `manifest.webmanifest`, `icons/` | Nombre e ícono al instalarla |
| `google-sheets/Code.gs` | Script que va en tu hoja de Google (respaldo) |
| `serve.mjs` | Para probarla en la compu: `node serve.mjs` → http://127.0.0.1:5173 |

## 1. Conectar el respaldo en Google Sheets (una sola vez)

1. Crea una hoja nueva en Google Sheets, por ejemplo "Che Brownies – Datos".
2. Menú **Extensiones → Apps Script**. Borra lo que trae y pega todo `google-sheets/Code.gs`.
3. En la línea `const CLAVE = 'cambia-esta-clave';` pon una palabra secreta tuya. Guarda.
4. **Implementar → Nueva implementación → tipo: Aplicación web**.
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario**
   - Autoriza los permisos que te pida (es tu propia cuenta).
5. Copia la **URL de la aplicación web** (termina en `/exec`).
6. En la app: **Más → Respaldo en Google Sheets** → pega la URL y tu clave → **Guardar**.

Se crearán solas las pestañas `clientes`, `productos`, `ventas` y `gastos`.
No borres ni reordenes sus columnas. Sí puedes crear pestañas nuevas con tablas dinámicas o gráficas.

> Si cambias el código del script: **Implementar → Administrar implementaciones → editar → Nueva versión**, para que la URL siga siendo la misma.

## 2. Cambiar de celular o recuperar datos

Instala la app en el celular nuevo y pon la misma URL y clave: se descargan todos tus datos.
También puedes usar **Más → Descargar copia** y **Restaurar copia** (archivo `.json`).

## Cómo funciona la sincronización

- Cada cambio se guarda primero en el teléfono y queda marcado como "por subir".
- Al haber internet (al abrir la app, al reconectarte o 2 segundos después de un cambio) se mandan los pendientes a la hoja y se baja lo nuevo.
- El botón de arriba a la derecha muestra el estado: *Sin internet · 3 por subir*, *Respaldado*, etc. Tócalo para sincronizar a mano.
- Si un mismo registro cambia en dos lados, gana el cambio más reciente.

// Cliente REST: errores uniformes, cabecera X-Sesion-Practica en peticiones mutantes y toasts de error de red.
import { sesionId } from './estado.js';
import { toast } from './util.js';

export class ApiError extends Error {
  constructor(msg, status, data) { super(msg); this.status = status; this.data = data; }
}

function qs(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || v === null || v === '' || Number.isNaN(v)) continue;
    p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

function mensajeDetalle(data, status) {
  const d = data && data.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map((x) => `${(x.loc || []).slice(1).join('.')}: ${x.msg}`).join('; ');
  if (data && data.mensaje) return data.mensaje;
  return `Error ${status} del servidor`;
}

// Transporte intercambiable: en la versión web (Pyodide) lo sustituye window.FLEET_TRANSPORTE; en escritorio es fetch().
const transporte = (url, opts) => (window.FLEET_TRANSPORTE || window.fetch.bind(window))(url, opts);

let avisoRed = 0;
export async function peticion(metodo, ruta, { query, cuerpo, silencioso = false, aceptar = [] } = {}) {
  const headers = { Accept: 'application/json' };
  const opts = { method: metodo, headers };
  if (metodo !== 'GET' && metodo !== 'HEAD') {
    const sid = sesionId();
    if (sid) headers['X-Sesion-Practica'] = String(sid);
    if (cuerpo !== undefined) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(cuerpo); }
  }
  let r;
  try {
    r = await transporte(ruta + qs(query), opts);
  } catch (e) {
    const err = new ApiError('No se puede contactar con el servidor. Compruebe que la aplicación sigue en marcha.', 0, null);
    if (!silencioso && Date.now() - avisoRed > 4000) { avisoRed = Date.now(); toast(err.message, 'error'); }
    throw err;
  }
  const ct = r.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('json')) { try { data = await r.json(); } catch { data = null; } }
  else if (r.status !== 204) { try { data = await r.text(); } catch { data = null; } }
  if (!r.ok && !aceptar.includes(r.status)) {
    const err = new ApiError(mensajeDetalle(data, r.status), r.status, data);
    if (!silencioso) toast(err.message, 'error');
    throw err;
  }
  if (aceptar.includes(r.status) && !r.ok) { return { __status: r.status, ...(typeof data === 'object' && data ? data : { detail: data }) }; }
  return data;
}
export const get = (ruta, query, op) => peticion('GET', ruta, { query, ...op });
export const post = (ruta, cuerpo, op) => peticion('POST', ruta, { cuerpo: cuerpo ?? {}, ...op });

// ---- endpoints
export const api = {
  estado: () => get('/api/estado', null, { silencioso: true }),
  kpis: (q) => get('/api/kpis', q),
  kpisSeries: (q) => get('/api/kpis/series', q),
  kpisVivo: (q) => get('/api/kpis/vivo', q, { silencioso: true }),
  velocidad: (v) => post('/api/sim/velocidad', { velocidad: v }),
  avanzarDia: () => post('/api/sim/avanzar_dia', {}),
  evento: (tipo, cuerpo) => post(`/api/sim/evento/${tipo}`, cuerpo),
  traslado: (vehiculo_id, isla_destino) => post('/api/sim/traslado', { vehiculo_id, isla_destino }),
  vehiculos: (q) => get('/api/vehiculos', q),
  vehiculo: (id, op) => get(`/api/vehiculos/${id}`, null, op),
  urlCsv: (q) => `/api/vehiculos/export.csv${qs(sesionId() ? { ...(q || {}), sesion_id: sesionId() } : q)}`,
  csvTexto: () => get('/api/vehiculos/export.csv', null, { silencioso: true }),
  alertas: (q) => get('/api/alertas', q),
  atenderAlerta: (id, nota) => post(`/api/alertas/${id}/atender`, { nota }),
  kanban: (q) => get('/api/ots/kanban', q),
  ots: (q) => get('/api/ots', q),
  ot: (id) => get(`/api/ots/${id}`),
  crearOT: (b) => post('/api/ots', b),
  estadoOT: (id, estado, horas_reales) => post(`/api/ots/${id}/estado`, { estado, horas_reales }),
  recambiosOT: (id, recambios) => post(`/api/ots/${id}/recambios`, { recambios }),
  residuoOT: (id, b) => post(`/api/ots/${id}/residuos`, b),
  sustitutoOT: (id) => post(`/api/ots/${id}/sustituto`, {}),
  cerrarOT: (id, horas_reales) => post(`/api/ots/${id}/cerrar`, { horas_reales }),
  urlInforme: (id) => `/api/ots/${id}/informe`,
  // Abre el informe imprimible en otra pestaña (en la versión web se genera en el navegador y se abre como Blob).
  abrirInforme: (id) => {
    if (window.FLEET_WEB) return window.FLEET_WEB.abrirUrl(`/api/ots/${id}/informe`);
    window.open(`/api/ots/${id}/informe`, '_blank', 'noopener');
  },
  semaforo: (q) => get('/api/preventivo/semaforo', q),
  planificar: (b) => post('/api/preventivo/planificar', b),
  ocupacion: (q) => get('/api/ocupacion', q),
  sedes: (q) => get('/api/sedes', q),
  catalogoMant: (q) => get('/api/catalogo/mantenimiento', q),
  gantt: (q) => get('/api/gantt', q),
  reprogramar: (b) => post('/api/gantt/reprogramar', b, { aceptar: [409] }),
  stock: (q) => get('/api/recambios/stock', q),
  comparar: (q) => get('/api/recambios/comparar', q),
  traspaso: (b) => post('/api/recambios/traspaso', b),
  pedido: (b) => post('/api/recambios/pedido', b),
  movimientos: (q) => get('/api/recambios/movimientos', q),
  ferry: () => get('/api/ferry/rutas'),
  predictivoFlota: (q) => get('/api/predictivo/flota', q),
  geoRutas: () => get('/api/geo/rutas'),
  geoCostas: () => get('/api/geo/costas'),
  geoMunicipios: () => peticion('GET', '/api/geo/municipios', { silencioso: true }),
  geoIslas: () => get('/api/geo/islas'),
  restaurar: (pin) => post('/api/admin/restaurar', { pin }),
  config: () => get('/api/admin/config'),
  guardarConfig: (b) => post('/api/admin/config', b),
  // Centro de prácticas (endpoints de la Tanda 5: degradan correctamente ante 404/405/501)
  practicas: {
    escenarios: () => opcional(() => get('/api/practicas/escenarios', null, { silencioso: true })),
    escenario: (id) => opcional(() => get(`/api/practicas/escenarios/${id}`, null, { silencioso: true })),
    sesion: () => opcional(() => get('/api/practicas/sesion', null, { silencioso: true })),
    datosEntrada: () => opcional(() => get('/api/practicas/datos_entrada', null, { silencioso: true })),
    respuesta: (clave, valor) => opcional(() => post('/api/practicas/respuesta', { clave, valor }, { silencioso: true })),
    iniciar: (b) => opcional(() => post('/api/practicas/iniciar', b, { silencioso: true })),
    entregar: (b) => opcional(() => post('/api/practicas/entregar', b || {}, { silencioso: true })),
    finalizar: (b) => opcional(() => post('/api/practicas/finalizar', b || {}, { silencioso: true })),
    pasos: () => opcional(() => get('/api/practicas/pasos', { sesion_id: sesionId() }, { silencioso: true })),
    evento: (evento) => opcional(() => post('/api/practicas/evento', { evento }, { silencioso: true })),
  },
};

// Devuelve { disponible:false } si el endpoint aún no existe en el servidor.
async function opcional(fn) {
  try {
    return { disponible: true, datos: await fn() };
  } catch (e) {
    if (e instanceof ApiError && [404, 405, 501].includes(e.status)) return { disponible: false, datos: null };
    if (e instanceof ApiError && e.status !== 0) toast(e.message, 'error');
    throw e;
  }
}

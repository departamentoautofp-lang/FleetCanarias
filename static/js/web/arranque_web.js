/* Arranque de la versión web de FleetCanarias: pantalla de carga, Web Worker con Pyodide, puente de peticiones
   (sustituye a fetch/WebSocket), descargas en el navegador, persistencia y service worker. Todo con rutas relativas. */
import { cargarConfig, crearCliente, pedirLogin, avisarPreparacion, sesionGuardada, guardarSesion, olvidarSesion, modoSinUsuario, fijarSinUsuario,
  tomarIgnorarLocal, Nube, montarBotonEntrar, prerellenarPractica, ErrorNube } from './nube_web.js';
const RAIZ = new URL('../../../', import.meta.url).href;
const $ = (s) => document.querySelector(s);
const enIframe = (() => { try { return window.self !== window.top; } catch { return true; } })();

const ui = {
  barra: $('#carga-barra'), texto: $('#carga-texto'), pct: $('#carga-pct'), mb: $('#carga-mb'), cuadro: $('#carga'),
  error: $('#carga-error'), tiempo: $('#carga-tiempo'),
};
function pintar(f, texto, cargadoMB, totalMB) {
  if (!ui.barra) return;
  const p = Math.round(f * 100);
  ui.barra.style.width = `${p}%`; ui.barra.setAttribute('aria-valuenow', String(p));
  ui.pct.textContent = `${p} %`; if (texto) ui.texto.textContent = texto;
  avisarPreparacion(`La aplicación se está preparando en segundo plano (${p} %).`);
  if (cargadoMB !== undefined) ui.mb.textContent = `${cargadoMB.toFixed(1)} / ${totalMB.toFixed(1)} MB descargados`;
}
function fallo(msg) {
  if (ui.error) { ui.error.hidden = false; ui.error.querySelector('p').textContent = msg; }
  if (ui.texto) ui.texto.textContent = 'No se ha podido iniciar la aplicación';
}
const nuevaPestana = $('#carga-pestana');
if (nuevaPestana) { nuevaPestana.href = location.href; nuevaPestana.hidden = !enIframe; }

// ------------------------------------------------------------------------------------------ service worker
function montarAvisoDemo() {
  if (document.getElementById('aviso-demo')) return;
  const caja = document.createElement('div');
  caja.id = 'aviso-demo'; caja.setAttribute('role', 'status');
  caja.style.cssText = 'position:fixed;left:1rem;bottom:1rem;z-index:99998;background:#7a1f1f;color:#fff;'
    + 'padding:.6rem 1rem;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.25);font:14px system-ui,sans-serif;display:flex;gap:.8rem;align-items:center;max-width:min(560px,60vw)';
  caja.textContent = 'Modo demostración: puede mirar, pero no hacer prácticas ni cambios. Inicie sesión con su usuario para usarla.';
  const btn = document.createElement('button');
  btn.textContent = 'Iniciar sesión';
  btn.style.cssText = 'background:#fff;color:#7a1f1f;border:0;border-radius:8px;padding:.4rem .8rem;font-weight:600;cursor:pointer;white-space:nowrap';
  btn.addEventListener('click', () => { olvidarSesion(); try { sessionStorage.removeItem('fleet_sin_usuario'); } catch (e) { /* ignorar */ } location.reload(); });
  caja.appendChild(btn); document.body.appendChild(caja);
}

function avisarVersionNueva() {
  if (document.getElementById('aviso-version')) return;
  const caja = document.createElement('div');
  caja.id = 'aviso-version'; caja.setAttribute('role', 'alert');
  caja.style.cssText = 'position:fixed;left:50%;bottom:1rem;transform:translateX(-50%);z-index:99999;background:#0b2a4a;color:#fff;'
    + 'padding:.7rem 1rem;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.25);font:14px system-ui,sans-serif;display:flex;gap:.8rem;align-items:center';
  caja.textContent = 'Hay una versión nueva de FleetCanarias. Su avance está guardado.';
  const btn = document.createElement('button');
  btn.textContent = 'Recargar ahora';
  btn.style.cssText = 'background:#f5a300;color:#1b1b1b;border:0;border-radius:8px;padding:.4rem .8rem;font-weight:600;cursor:pointer';
  btn.addEventListener('click', () => location.reload());
  caja.appendChild(btn); document.body.appendChild(caja);
}
async function registrarSW() {
  if (!('serviceWorker' in navigator)) return false;
  try {
    // Si ya había una versión guardada y llega otra nueva, se avisa para recargar: así la interfaz y el
    // simulador siempre son de la misma versión.
    if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', avisarVersionNueva, { once: true });
    const reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
    reg.update().catch(() => {});
    await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 4000))]);
    if (!navigator.serviceWorker.controller && reg.active) {
      await new Promise((r) => { navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 1500); });
    }
    return true;
  } catch (e) { console.info('Service worker no disponible:', e && e.message); return false; }
}

// ------------------------------------------------------------------------------------------ puente con el worker
let worker = null; let seq = 0;
const pendientes = new Map();
let cbTelemetria = null;
let ultimaMutacion = 0; let ultimoInicioGuardado = 0;
const estadoWeb = { pendiente: false, listo: false, persistencia: false, ultimoGuardado: null, sinPersistenciaMotivo: null, mb: null, usoMB: null, cuotaMB: null };

function llamar(msg, transfer) {
  return new Promise((res, rej) => { const id = ++seq; pendientes.set(id, { res, rej }); worker.postMessage({ ...msg, id }, transfer || []); });
}
const ES_MUTANTE = (m) => m !== 'GET' && m !== 'HEAD';
// En modo demostración (sin usuario) solo se permite mover el reloj simulado para ver la flota en marcha.
const RUTAS_DEMO = ['/api/sim/velocidad'];

function nombreDe(cabeceras, defecto) {
  const cd = (cabeceras.find(([k]) => k.toLowerCase() === 'content-disposition') || [])[1] || '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  return m ? decodeURIComponent(m[1]) : defecto;
}
function guardarBlob(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = nombre; a.style.display = 'none';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function transporte(ruta, opts = {}) {
  const metodo = String(opts.method || 'GET').toUpperCase();
  const cabeceras = Object.entries(opts.headers || {}).map(([k, v]) => [k, String(v)]);
  if (ES_MUTANTE(metodo) && ruta.split('?')[0] !== '/api/sim/velocidad') { ultimaMutacion = Date.now(); estadoWeb.pendiente = true; }
  if (estadoWeb.demo && ES_MUTANTE(metodo) && !RUTAS_DEMO.includes(ruta.split('?')[0])) {
    const cuerpo = JSON.stringify({ detail: 'Modo demostración: puede mirar todo, pero para usar la aplicación inicie sesión con su usuario.' });
    return new Response(cuerpo, { status: 403, headers: { 'content-type': 'application/json' } });
  }
  const r = await llamar({ tipo: 'peticion', metodo, ruta, cabeceras, cuerpo: opts.body });
  const sinCuerpo = [101, 204, 205, 304].includes(r.estado);
  if (metodo === 'POST' && ruta.split('?')[0] === '/api/practicas/entregar' && r.estado === 200) {
    await descargarEntrega(r.cuerpo);
    if (window.FLEET_NUBE) window.FLEET_NUBE.guardarYa('entrega');
  }
  return new Response(sinCuerpo ? null : r.cuerpo, { status: r.estado === 101 ? 200 : r.estado, headers: r.cabeceras });
}

// POST /api/practicas/entregar: el backend escribe HTML+JSON en una carpeta virtual y aquí se descargan en el navegador.
async function descargarEntrega(cuerpo) {
  let datos; try { datos = JSON.parse(new TextDecoder().decode(cuerpo)); } catch { return; }
  for (const clave of ['archivo_html', 'archivo_json']) {
    const ruta = datos[clave]; if (!ruta) continue;
    const r = await llamar({ tipo: 'leer_entrega', ruta });
    const nombre = String(ruta).split('/').pop();
    guardarBlob(new Blob([r.cuerpo], { type: nombre.endsWith('.json') ? 'application/json' : 'text/html;charset=utf-8' }), nombre);
    await new Promise((res) => setTimeout(res, 350));   // separa las dos descargas para que el navegador no bloquee la segunda
  }
}

async function obtener(url) {
  const r = await transporte(url, { headers: { Accept: '*/*' } });
  if (!r.ok) throw new Error(`Error ${r.status} al generar ${url}`);
  return r;
}
const FLEET_WEB = {
  modo: 'pyodide',
  enIframe,
  async descargar(url) {
    const r = await obtener(url);
    const nombre = nombreDe([...r.headers.entries()], url.split('?')[0].split('/').pop() || 'descarga');
    guardarBlob(await r.blob(), nombre);
  },
  async abrirUrl(url) {
    const w = window.open('', '_blank');
    try {
      const r = await obtener(url);
      const tipo = (r.headers.get('content-type') || 'text/html').split(';')[0];
      const blob = new Blob([await r.arrayBuffer()], { type: `${tipo};charset=utf-8` });
      if (w) { w.location.href = URL.createObjectURL(blob); } else guardarBlob(blob, nombreDe([...r.headers.entries()], 'informe.html'));
    } catch (e) { if (w) w.close(); throw e; }
  },
  abrirTelemetria(cb) { cbTelemetria = cb; return llamar({ tipo: 'ws_abrir' }); },
  enviarTelemetria(texto) { worker.postMessage({ tipo: 'ws_enviar', texto }); },
  cerrarTelemetria() { worker.postMessage({ tipo: 'ws_cerrar' }); },
  guardar: () => llamar({ tipo: 'guardar', motivo: 'manual' }),
  borrarGuardado: () => llamar({ tipo: 'borrar_guardado' }),
  estado: estadoWeb,
};
window.FLEET_WEB = FLEET_WEB;
window.FLEET_TRANSPORTE = transporte;

// ------------------------------------------------------------------------------------------ indicador de guardado
function pintarGuardado() {
  const el = $('#web-guardado'); if (!el) return;
  const t = $('#web-guardado-texto');
  if (!estadoWeb.persistencia) { t.textContent = 'Sin guardado'; el.title = 'Este navegador no permite guardar el trabajo (IndexedDB bloqueada). Pulse para ver opciones.'; el.dataset.estado = 'off'; return; }
  const h = estadoWeb.ultimoGuardado ? new Date(estadoWeb.ultimoGuardado).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : null;
  t.textContent = h ? `Guardado ${h}` : 'Guardado automático';
  const esp = estadoWeb.usoMB !== null ? ` Espacio usado en el navegador: ${estadoWeb.usoMB.toFixed(0)} MB de ${estadoWeb.cuotaMB.toFixed(0)} MB.` : '';
  el.title = `Su trabajo se guarda en este navegador (IndexedDB).${esp} Pulse para guardar ahora.`; el.dataset.estado = 'ok';
}
function montarIndicador() {
  const cab = $('.cabecera'); if (!cab || $('#web-guardado')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'web-guardado'; b.className = 'btn btn-peq web-guardado';
  b.innerHTML = '<span class="punto"></span><span id="web-guardado-texto">—</span>';
  b.addEventListener('click', async () => {
    const { toast } = await import('../util.js');
    if (!estadoWeb.persistencia) {
      toast(enIframe ? 'No se puede guardar dentro de esta página incrustada. Abra la aplicación en una pestaña nueva.' : 'El navegador no permite guardar datos locales (modo privado o bloqueo de almacenamiento).', 'aviso', 9000);
      if (enIframe) window.open(location.href, '_blank');
      return;
    }
    toast('Guardando…', 'ok', 1500); await FLEET_WEB.guardar();
    const e = estadoWeb;
    toast(`Guardado en el navegador (${e.mb ? e.mb.toFixed(0) : '?'} MB${e.usoMB !== null ? `; ${e.usoMB.toFixed(0)} de ${e.cuotaMB.toFixed(0)} MB usados` : ''}).`, 'ok', 5000);
  });
  cab.insertBefore(b, $('#cab-ws'));
  pintarGuardado();
}

// ------------------------------------------------------------------------------------------ arranque
function alMensaje(ev) {
  const m = ev.data;
  if (m.tipo === 'respuesta') { const p = pendientes.get(m.id); if (p) { pendientes.delete(m.id); p.res(m); } }
  else if (m.tipo === 'trama') { if (cbTelemetria) cbTelemetria(m.texto); }
  else if (m.tipo === 'progreso') pintar(m.fraccion, m.texto, m.cargadoMB, m.totalMB);
  else if (m.tipo === 'guardado') {
    if (m.ok) { ultimoInicioGuardado = m.inicio; estadoWeb.pendiente = ultimaMutacion > m.inicio; estadoWeb.ultimoGuardado = m.hora; estadoWeb.mb = m.mb; estadoWeb.usoMB = m.usoMB ?? estadoWeb.usoMB; estadoWeb.cuotaMB = m.cuotaMB ?? estadoWeb.cuotaMB; }
    pintarGuardado();
  } else if (m.tipo === 'aviso') { estadoWeb.sinPersistenciaMotivo = m.mensaje; }
}

function crearWorker() {
  worker = new Worker(new URL('./worker_pyodide.js', import.meta.url));
  worker.onmessage = alMensaje;
  worker.onerror = (e) => fallo(`Error en el motor de la aplicación: ${e.message || e}`);
  return new Promise((res, rej) => {
    const prev = worker.onmessage;
    worker.onmessage = (ev) => { prev(ev); if (ev.data.tipo === 'listo') res(ev.data); else if (ev.data.tipo === 'error') rej(new Error(ev.data.mensaje)); };
  });
}

/** Con nube configurada: devuelve {sesion, progreso} (sesión iniciada y progreso descargado) o {sesion:null} si se usa sin usuario. */
async function iniciarSesionNube(cfg, cliente) {
  let aviso = '';
  for (;;) {
    let sesion = null;
    const guardada = sesionGuardada();
    if (guardada) sesion = guardada;
    else if (modoSinUsuario() || (!cfg.requerir_login)) return { sesion: null };
    else {
      const r = await pedirLogin({ cliente, permitirSinUsuario: cfg.permitir_sin_usuario && (cfg.demo_sin_usuario !== false ? 'demo' : true), aviso });
      if (r === 'local') { fijarSinUsuario(); return { sesion: null }; }
      sesion = r; guardarSesion(sesion);
    }
    if (ui.cuadro) ui.cuadro.hidden = false;
    pintar(0.01, 'Descargando su avance de la nube…');
    try {
      const prog = await cliente.post({ accion: 'cargar', token: sesion.token }, { reintentos: 2 });
      sesion.usuario = prog.usuario || sesion.usuario;
      return { sesion, progreso: { datos: prog.datos, revision: prog.revision, version_base: prog.version_base } };
    } catch (e) {
      if (e.codigo === 'token' || e.codigo === 'caducado') { olvidarSesion(); aviso = 'La sesión había caducado. Vuelva a iniciar sesión.'; continue; }
      if (e.codigo === 'red') return { sesion, progreso: null, sinRed: true };     // sin conexión: se usa la copia de este equipo
      olvidarSesion(); aviso = e.message; continue;
    }
  }
}

async function main() {
  const t0 = performance.now();
  if (typeof WebAssembly !== 'object' || typeof Worker === 'undefined') { fallo('Este navegador no admite WebAssembly o Web Workers. Use una versión reciente de Chrome, Edge, Firefox o Safari.'); return; }
  pintar(0.005, 'Preparando la memoria del navegador…');
  const cfg = await cargarConfig(RAIZ);
  const cliente = cfg.url_nube ? crearCliente(cfg.url_nube) : null;
  const sw = await registrarSW();
  const listo = crearWorker();
  let sesion = null; let ignorarLocal = false; let progresoNube = null; let sinRed = false;
  if (cliente) {
    worker.postMessage({ tipo: 'precargar' });                    // la descarga avanza mientras la persona escribe su contraseña
    if (ui.cuadro) ui.cuadro.hidden = !!(!sesionGuardada() && !modoSinUsuario() && cfg.requerir_login);
    ({ sesion, progreso: progresoNube, sinRed } = await iniciarSesionNube(cfg, cliente));
    ignorarLocal = tomarIgnorarLocal();
    if (!sesion && cfg.demo_sin_usuario !== false) { estadoWeb.demo = true; ignorarLocal = true; }
    if (ui.cuadro) ui.cuadro.hidden = false;
    worker.postMessage({ tipo: 'arrancar', persistir: !estadoWeb.demo, usuario: sesion ? sesion.usuario.usuario : null, progreso: progresoNube, ignorarLocal });
  } else {
    worker.postMessage({ tipo: 'iniciar', persistir: true });
  }
  let info;
  try { info = await listo; } catch (e) { fallo(e.message); console.error(e); return; }
  Object.assign(estadoWeb, { listo: true, persistencia: info.persistencia, usoMB: info.usoMB, cuotaMB: info.cuotaMB, persistente: info.persistente, segundosCarga: info.segundos, restaurado: info.restaurado, origen: info.origen });
  if (info.persistencia && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  estadoWeb.segundosTotal = (performance.now() - t0) / 1000;
  window.__fleetWeb = estadoWeb;
  await import('../app.js');
  montarIndicador();
  if (ui.cuadro) ui.cuadro.hidden = true;
  document.body.classList.add('web-lista');
  if (cliente) await montarNube(cfg, cliente, sesion, info, sinRed);
  if (!info.persistencia && !sesion && !estadoWeb.demo) {
    const { toast } = await import('../util.js');
    toast(enIframe ? 'Está usando FleetCanarias dentro de otra página: no se guardará su trabajo al recargar. Abra la aplicación en una pestaña nueva para conservarlo.' : 'Este navegador no permite guardar datos: su trabajo no se conservará al recargar.', 'aviso', 15000);
  }
  // Aviso si se cierra o recarga la pestaña con cambios aún sin guardar (el guardado tarda ~1 s tras cada acción).
  window.addEventListener('beforeunload', (ev) => { if (estadoWeb.persistencia && estadoWeb.pendiente) { ev.preventDefault(); ev.returnValue = ''; } });
  const guardarOculta = () => { if (document.visibilityState === 'hidden') worker.postMessage({ tipo: 'guardar', motivo: 'oculta', soloSiCambio: true }); };
  document.addEventListener('visibilitychange', guardarOculta);
  window.addEventListener('pagehide', () => worker.postMessage({ tipo: 'guardar', motivo: 'cierre', soloSiCambio: true }));
  void sw;
}

async function montarNube(cfg, cliente, sesion, info, sinRed) {
  const { toast } = await import('../util.js');
  if (!sesion) {                                  // sin usuario: si la nube es opcional se ofrece iniciar sesión
    if (estadoWeb.demo) { montarAvisoDemo(); document.body.classList.add('modo-demo'); }
    if (!cfg.requerir_login || modoSinUsuario() || estadoWeb.demo) montarBotonEntrar(() => { olvidarSesion(); try { sessionStorage.removeItem('fleet_sin_usuario'); } catch (e) { /* ignorar */ } location.reload(); });
    return;
  }
  const nube = new Nube({
    cliente, sesion, revision: info.rev_nube,
    ganchos: {
      async exportar(soloSiCambio) {
        const r = await llamar({ tipo: 'exportar_nube', soloSiCambio });
        return JSON.parse(new TextDecoder().decode(r.cuerpo));
      },
      confirmar(m) { worker.postMessage({ tipo: 'nube_ok', ...m }); },
    },
  });
  window.FLEET_NUBE = nube;
  nube.iniciar();
  prerellenarPractica(sesion.usuario);
  if (sinRed) { nube.fallos = 1; nube.pintar('sin_conexion'); toast('No hay conexión con la nube: se usa la copia de este equipo y se subirá en cuanto vuelva la conexión.', 'aviso', 9000); nube.temporizadorReintento = setTimeout(() => nube.guardar('reintento', { soloSiCambio: false }), 5000); }
  if (info.aviso === 'local_reemplazado') toast('Había cambios sin subir en este equipo, pero la nube tiene un avance más reciente: se ha cargado el de la nube.', 'aviso', 12000);
  else if (info.aviso && info.aviso.startsWith('nube_incompatible')) toast('El avance guardado en la nube es de una versión anterior de la aplicación y no se ha podido cargar. Empieza con los datos de este equipo.', 'aviso', 12000);
  else if (info.origen === 'nube') toast(`Avance cargado desde la nube (${sesion.usuario.nombre || sesion.usuario.usuario}).`, 'ok', 5000);
}
main();

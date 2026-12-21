/* Web Worker de FleetCanarias (versión web): ejecuta el MISMO backend Python con Pyodide.
   Mensajes entrantes: {tipo:'iniciar', persistir} (= 'precargar' + 'arrancar') | {tipo:'peticion', id, metodo, ruta, cabeceras, cuerpo}
                       {tipo:'precargar'} {tipo:'arrancar', persistir, usuario, progreso:{datos,revision}|null, ignorarLocal}
                       {tipo:'exportar_nube', id, soloSiCambio} {tipo:'nube_ok', revision, seq, fecha_sim}
                       {tipo:'ws_abrir'} {tipo:'ws_enviar', texto} {tipo:'ws_cerrar'} {tipo:'guardar', id}
                       {tipo:'leer_entrega', id, ruta} {tipo:'almacen', id}
   Mensajes salientes: progreso, listo, error, respuesta, trama, guardado, aviso. Todas las URL son relativas. */
'use strict';

const RAIZ = new URL('../../../', self.location.href).href;      // carpeta web_dist/
const BD_RUTA = '/app/data/fleet_canarias.db';
const BD_BASE_RUTA = '/app/data/fleet_canarias_base.db';
const CFG_RUTA = '/app/data/config.json';
const IDB_NOMBRE = 'fleetcanarias-web';

let manifiesto = null;
let pyodide = null;
let puente = null;
let persistencia = false;
let guardando = null;
let sucio = false;
let ultimaFechaGuardada = null;
let cbTrama = null;
let precargado = null;          // promesa de la fase 'precargar' (Pyodide + paquetes + código + BD base)
let claveTrabajo = 'trabajo';   // clave en IndexedDB: 'trabajo' (sin usuario) o 'trabajo:<usuario>' (sesión en la nube)
let claveMeta = null;           // 'meta:<usuario>': {rev_nube, sin_subir} (solo con usuario)
let usuarioNube = null;
let revNube = 0;                // última revisión de la nube con la que está sincronizado este equipo
let mutSeq = 0;                 // contador de acciones que modifican la BD (para saber si hay cambios sin subir a la nube)
let seqSubido = 0;
let fechaSubida = null;

const progreso = { total: 1, cargado: 0, base: 0, peso: 0.86, texto: 'Preparando…' };
function avisarProgreso(texto) {
  if (texto) progreso.texto = texto;
  const f = Math.min(1, progreso.cargado / progreso.total) * progreso.peso + progreso.base;
  postMessage({ tipo: 'progreso', fraccion: Math.min(0.995, f), texto: progreso.texto,
    cargadoMB: progreso.cargado / 1048576, totalMB: progreso.total / 1048576 });
}

// Cuenta los bytes de TODAS las descargas (Pyodide, paquetes, backend, BD) para una barra de progreso real.
const fetchOriginal = self.fetch.bind(self);
self.fetch = async function (entrada, init) {
  const r = await fetchOriginal(entrada, init);
  if (!r.body || !r.ok) return r;
  const lector = r.body.getReader();
  const flujo = new ReadableStream({
    async pull(c) {
      const { done, value } = await lector.read();
      if (done) { c.close(); return; }
      progreso.cargado += value.byteLength; avisarProgreso(); c.enqueue(value);
    },
    cancel(m) { return lector.cancel(m); },
  });
  return new Response(flujo, { status: r.status, statusText: r.statusText, headers: r.headers });
};

async function descargarBuffer(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo descargar ${url} (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

// ------------------------------------------------------------------------------------------ IndexedDB
function abrirIDB() {
  return new Promise((res, rej) => {
    let q;
    try { q = indexedDB.open(IDB_NOMBRE, 1); } catch (e) { rej(e); return; }
    q.onupgradeneeded = () => q.result.createObjectStore('kv');
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error || new Error('IndexedDB no disponible'));
    q.onblocked = () => rej(new Error('IndexedDB bloqueada'));
  });
}
async function idb(modo, fn) {
  const bd = await abrirIDB();
  try {
    return await new Promise((res, rej) => {
      const tx = bd.transaction('kv', modo);
      const r = fn(tx.objectStore('kv'));
      tx.oncomplete = () => res(r && 'result' in r ? r.result : undefined);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('transacción abortada'));
    });
  } finally { bd.close(); }
}
const idbLeer = (k) => idb('readonly', (s) => s.get(k));
const idbEscribir = (k, v) => idb('readwrite', (s) => s.put(v, k));
const idbBorrar = (k) => idb('readwrite', (s) => s.delete(k));

async function descomprimir(bytes) {
  const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(ds).arrayBuffer());
}

// ------------------------------------------------------------------------------------------ persistencia
async function guardarAhora(motivo) {
  if (!persistencia || !puente) return { ok: false, motivo: 'sin persistencia' };
  if (guardando) return guardando;
  guardando = (async () => {
    try {
      const inicio = Date.now();
      const fecha = puente.guardar_estado();
      const bytes = pyodide.FS.readFile(BD_RUTA);       // sin comprimir: así el guardado es rápido (< 1 s) y sobrevive a un cierre de pestaña
      let cfg = null;
      try { cfg = pyodide.FS.readFile(CFG_RUTA, { encoding: 'utf8' }); } catch (e) { /* aún no existe */ }
      await idbEscribir(claveTrabajo, { version_bd: manifiesto.version_bd, fecha_sim: fecha, guardado: Date.now(), bd: bytes, config: cfg });
      ultimaFechaGuardada = fecha; sucio = false;
      if (claveMeta) await idbEscribir(claveMeta, { rev_nube: revNube, sin_subir: mutSeq !== seqSubido || fecha !== fechaSubida });
      const est = await estadoAlmacen();
      postMessage({ tipo: 'guardado', ok: true, hora: Date.now(), fecha_sim: fecha, mb: bytes.byteLength / 1048576, inicio, motivo, ...est });
      return { ok: true };
    } catch (e) {
      postMessage({ tipo: 'guardado', ok: false, error: String(e && e.message || e), motivo });
      return { ok: false, error: String(e) };
    } finally { guardando = null; }
  })();
  return guardando;
}

async function estadoAlmacen() {
  const r = { usoMB: null, cuotaMB: null, persistente: null };
  try {
    const e = await navigator.storage.estimate();
    r.usoMB = e.usage / 1048576; r.cuotaMB = e.quota / 1048576;
    r.persistente = navigator.storage.persisted ? await navigator.storage.persisted() : null;
  } catch (e) { /* no disponible */ }
  return r;
}

// ------------------------------------------------------------------------------------------ arranque
async function iniciar(opciones) {
  await precargar();
  await arrancar(opciones);
}

// Fase 1: todo lo que no depende del usuario (se puede hacer mientras la persona inicia sesión).
function precargar() {
  if (precargado) return precargado;
  precargado = (async () => {
    t0Carga = performance.now();
    manifiesto = await (await fetchOriginal(RAIZ + 'manifiesto.json', { cache: 'no-cache' })).json();
    progreso.total = manifiesto.descarga_bytes;
    avisarProgreso('Descargando el intérprete de Python (Pyodide)…');

    importScripts(RAIZ + 'pyodide/pyodide.js');
    pyodide = await self.loadPyodide({ indexURL: RAIZ + 'pyodide/' });

    avisarProgreso('Instalando numpy, SQLite y pydantic…');
    await pyodide.loadPackage(manifiesto.paquetes_pyodide);
    avisarProgreso('Instalando FastAPI…');
    await pyodide.loadPackage(manifiesto.wheels.map((w) => RAIZ + 'wheels/' + w));

    avisarProgreso('Descargando el código de la aplicación…');
    const zip = await descargarBuffer(RAIZ + 'app/' + manifiesto.app_zip);
    pyodide.FS.mkdirTree('/app');
    pyodide.unpackArchive(zip.buffer, 'zip', { extractDir: '/app' });
    pyodide.FS.mkdirTree('/app/data');

    avisarProgreso('Descargando la base de datos de 5.000 vehículos…');
    const partes = [];
    for (const p of manifiesto.bd_partes) partes.push(await descargarBuffer(RAIZ + 'datos/' + p));
    let gz;
    if (partes.length === 1) gz = partes[0];
    else { gz = new Uint8Array(partes.reduce((a, p) => a + p.byteLength, 0)); let o = 0; for (const p of partes) { gz.set(p, o); o += p.byteLength; } }
    progreso.base = progreso.peso; progreso.peso = 0; avisarProgreso('Descomprimiendo la base de datos…');
    const base = await descomprimir(gz);
    pyodide.FS.writeFile(BD_BASE_RUTA, base);
    pyodide.runPython("import sys\nif '/app' not in sys.path:\n    sys.path.insert(0, '/app')");
    postMessage({ tipo: 'precargado', version_bd: manifiesto.version_bd });
  })();
  return precargado;
}
let t0Carga = 0;

// Fase 2: restaura el trabajo (nube > caché local > base) y arranca el motor.
async function arrancar(opciones) {
  await precargar();
  const t0 = t0Carga;
  usuarioNube = opciones.usuario || null;
  claveTrabajo = usuarioNube ? 'trabajo:' + usuarioNube : 'trabajo';
  claveMeta = usuarioNube ? 'meta:' + usuarioNube : null;
  const copiarBase = () => pyodide.runPython(`import shutil\nshutil.copyfile('${BD_BASE_RUTA}', '${BD_RUTA}')`);

  // Trabajo guardado en el navegador (IndexedDB), progreso de la nube o copia nueva de la base.
  let restaurado = false; let origen = 'base'; let aviso = null;
  persistencia = false;
  let local = null; let meta = null;
  if (opciones.persistir) {
    try {
      local = await idbLeer(claveTrabajo);
      if (claveMeta) meta = await idbLeer(claveMeta);
      persistencia = true;
    } catch (e) {
      persistencia = false;
      postMessage({ tipo: 'aviso', codigo: 'sin_persistencia', mensaje: String(e && e.message || e) });
    }
  }
  const localValido = !!(local && local.version_bd === manifiesto.version_bd && local.bd);
  const nube = opciones.progreso || null;
  let usarNube = false;
  if (usuarioNube && nube) {
    if (opciones.ignorarLocal) usarNube = true;
    else if (!localValido) usarNube = true;
    else usarNube = Number(nube.revision || 0) > Number((meta && meta.rev_nube) ?? -1);
    if (usarNube && localValido && meta && meta.sin_subir && !opciones.ignorarLocal) aviso = 'local_reemplazado';
  }
  if (usarNube) {
    // Con ignorarLocal o con nube sin datos (reinicio por la profesora) la base limpia es el punto de partida.
    copiarBase();
    if (nube.datos) {
      try {
        pyodide.pyimport('puente_web').importar_nube(nube.datos, manifiesto.version_bd);
        restaurado = true; origen = 'nube';
      } catch (e) {
        copiarBase();
        aviso = 'nube_incompatible:' + String(e && e.message || e).split('\n').filter(Boolean).pop();
        usarNube = false;
      }
    } else { origen = 'base_nube'; }
  }
  if (!usarNube && localValido) {
    pyodide.FS.writeFile(BD_RUTA, local.bd);
    if (local.config) pyodide.FS.writeFile(CFG_RUTA, local.config);
    restaurado = true; ultimaFechaGuardada = local.fecha_sim; origen = 'local';
  } else if (!restaurado) {
    copiarBase();
  }
  if (usuarioNube) { revNube = nube ? Number(nube.revision || 0) : Number((meta && meta.rev_nube) || 0); if (origen === 'local' && meta) revNube = Number(meta.rev_nube || 0); }
  if (origen === 'local' && meta && meta.sin_subir) mutSeq = 1;     // el trabajo local aún no está en la nube: hay que subirlo

  progreso.base = 0.9; avisarProgreso('Arrancando el motor de simulación…');
  pyodide.FS.mkdirTree('/entregas');
  pyodide.runPython(`
import sys
sys.path.insert(0, '/app')
import puente_web
`);
  puente = pyodide.pyimport('puente_web');
  await puente.iniciar(true);   // devuelve None (no deja proxies)
  fechaSubida = (origen === 'nube' || origen === 'base_nube' || (origen === 'local' && meta && !meta.sin_subir)) ? puente.fecha_simulada() : null;
  // Telemetría: la trama del motor se reenvía al hilo principal (la app abre /ws/telemetria por ASGI).
  progreso.base = 1; avisarProgreso('Listo');
  const est = await estadoAlmacen();
  postMessage({ tipo: 'listo', segundos: (performance.now() - t0) / 1000, restaurado, persistencia, version_bd: manifiesto.version_bd, origen, aviso, rev_nube: revNube, ...est });
  setInterval(() => { if (persistencia && (sucio || velocidadActiva())) { const f = puente.fecha_simulada(); if (sucio || f !== ultimaFechaGuardada) guardarAhora('periodico'); } }, 30000);
}
let _vel = 'pausa';
function velocidadActiva() { return _vel !== 'pausa'; }

// ------------------------------------------------------------------------------------------ peticiones
const MUTANTES_SIN_GUARDADO = /^\/api\/sim\/velocidad$/;
async function peticion(m) {
  const t = await puente.peticion(m.metodo, m.ruta, JSON.stringify(m.cabeceras || []), m.cuerpo === undefined || m.cuerpo === null ? '' : m.cuerpo);
  const resp = { estado: t.estado, cabeceras: t.cabeceras, cuerpo: t.cuerpo };
  const ruta = m.ruta.split('?')[0];
  if (m.metodo !== 'GET' && m.metodo !== 'HEAD') {
    if (ruta === '/api/sim/velocidad') { try { _vel = JSON.parse(m.cuerpo).velocidad || _vel; } catch (e) { /* ignora */ } }
    if (!MUTANTES_SIN_GUARDADO.test(ruta)) { sucio = true; mutSeq++; }
    if (resp.estado < 400 && (ruta === '/api/admin/restaurar' || ruta === '/api/practicas/iniciar' || ruta === '/api/practicas/finalizar')) {
      _vel = 'pausa';
      await guardarAhora(ruta);       // la interfaz recarga justo después: el estado guardado debe ser ya el nuevo
    } else if (sucio) {
      clearTimeout(peticion.t); peticion.t = setTimeout(() => guardarAhora('accion'), 1000);
    }
  }
  postMessage({ tipo: 'respuesta', id: m.id, ...resp }, resp.cuerpo && resp.cuerpo.buffer ? [resp.cuerpo.buffer] : []);
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.tipo === 'iniciar') { await iniciar(m); }
    else if (m.tipo === 'precargar') { await precargar(); }
    else if (m.tipo === 'arrancar') { await arrancar(m); }
    else if (m.tipo === 'exportar_nube') {
      let r;
      if (!puente) r = { error: 'no_listo' };
      else {
        puente.guardar_estado();
        const f = puente.fecha_simulada();
        if (m.soloSiCambio && mutSeq === seqSubido && f === fechaSubida) r = { sin_cambios: true };
        else r = { ...JSON.parse(puente.exportar_nube(manifiesto.version_bd)), seq: mutSeq, fecha_sim: f };
      }
      postMessage({ tipo: 'respuesta', id: m.id, estado: 200, cabeceras: [], cuerpo: new TextEncoder().encode(JSON.stringify(r)) });
    }
    else if (m.tipo === 'nube_ok') {
      if (m.seq === mutSeq) seqSubido = m.seq;
      fechaSubida = m.fecha_sim; revNube = Number(m.revision || 0);
      if (claveMeta && persistencia) { try { await idbEscribir(claveMeta, { rev_nube: revNube, sin_subir: mutSeq !== seqSubido }); } catch (e) { /* sin persistencia */ } }
    }
    else if (m.tipo === 'peticion') { await peticion(m); }
    else if (m.tipo === 'ws_abrir') {
      cbTrama = (texto) => postMessage({ tipo: 'trama', texto });
      await puente.ws_abrir(cbTrama);
      postMessage({ tipo: 'respuesta', id: m.id, estado: 101, cabeceras: [], cuerpo: new Uint8Array(0) });
    }
    else if (m.tipo === 'ws_enviar') { puente.ws_enviar(m.texto); }
    else if (m.tipo === 'ws_cerrar') { await puente.ws_cerrar(); }
    else if (m.tipo === 'guardar') {
      if (m.soloSiCambio && persistencia && puente && !sucio && puente.fecha_simulada() === ultimaFechaGuardada) return;
      const r = await guardarAhora(m.motivo || 'manual'); if (m.id) postMessage({ tipo: 'respuesta', id: m.id, estado: 200, cabeceras: [], cuerpo: new TextEncoder().encode(JSON.stringify(r)) }); }
    else if (m.tipo === 'leer_entrega') {
      const b = puente.leer_entrega(m.ruta);
      postMessage({ tipo: 'respuesta', id: m.id, estado: 200, cabeceras: [], cuerpo: b }, b.buffer ? [b.buffer] : []);
    }
    else if (m.tipo === 'almacen') {
      const r = await estadoAlmacen();
      postMessage({ tipo: 'respuesta', id: m.id, estado: 200, cabeceras: [], cuerpo: new TextEncoder().encode(JSON.stringify({ persistencia, ultimaFechaGuardada, ...r })) });
    }
    else if (m.tipo === 'borrar_guardado') { await idbBorrar('trabajo'); postMessage({ tipo: 'respuesta', id: m.id, estado: 200, cabeceras: [], cuerpo: new Uint8Array(0) }); }
  } catch (e) {
    const msg = String(e && e.message || e);
    if (m.tipo === 'iniciar' || m.tipo === 'precargar' || m.tipo === 'arrancar') postMessage({ tipo: 'error', mensaje: msg });
    else if (m.id) postMessage({ tipo: 'respuesta', id: m.id, estado: 500, cabeceras: [['content-type', 'application/json']], cuerpo: new TextEncoder().encode(JSON.stringify({ detail: msg })) });
    else console.error(e);
  }
};

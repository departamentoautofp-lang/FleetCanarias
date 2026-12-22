// Estado global de la interfaz: tema, sesión de práctica, reloj simulado y telemetría en vivo (arrays tipados).
import { ISLAS } from './util.js';

const oyentes = new Map();
export function on(evento, fn) {
  if (!oyentes.has(evento)) oyentes.set(evento, new Set());
  oyentes.get(evento).add(fn);
  return () => oyentes.get(evento)?.delete(fn);
}
export function emit(evento, dato) {
  for (const fn of [...(oyentes.get(evento) || [])]) {
    try { fn(dato); } catch (e) { console.warn(`Error en oyente de "${evento}":`, e); }
  }
}

const LS = {
  leer(k, def = null) { try { const v = localStorage.getItem(k); return v === null ? def : v; } catch { return def; } },
  escribir(k, v) { try { localStorage.setItem(k, v); } catch { /* almacenamiento no disponible */ } },
  borrar(k) { try { localStorage.removeItem(k); } catch { /* idem */ } },
};
export { LS };

// ---------------------------------------------------------------- tema
export function tema() { return document.documentElement.dataset.tema || 'claro'; }
export function fijarTema(t) {
  document.documentElement.dataset.tema = t;
  LS.escribir('fleet.tema', t);
  emit('tema', t);
}
export function alternarTema() { fijarTema(tema() === 'oscuro' ? 'claro' : 'oscuro'); }

// ---------------------------------------------------------------- sesión de práctica
// {id (servidor, puede ser null si es local), alumno, grupo, practica, inicio (ms), duracion_min, local}
export function sesion() {
  const t = LS.leer('fleet.sesion');
  if (!t) return null;
  try { return JSON.parse(t); } catch { return null; }
}
export function sesionId() { const s = sesion(); return s && s.id ? s.id : null; }
export function fijarSesion(s) {
  if (s) LS.escribir('fleet.sesion', JSON.stringify(s)); else LS.borrar('fleet.sesion');
  emit('sesion', s);
}
export function duracionPorDefecto() { return Number(LS.leer('fleet.duracion_min', '120')) || 120; }
export function fijarDuracionPorDefecto(min) { LS.escribir('fleet.duracion_min', String(min)); }

// ---------------------------------------------------------------- simulación y flota viva
export const sim = { fecha: '—', velocidad: 'pausa', k: null, ws: 'conectando' };

export const flota = {
  n: 0, ids: new Int32Array(0), lat: new Float64Array(0), lon: new Float64Array(0),
  est: new Uint8Array(0), hl: new Uint8Array(0), indice: new Map(), version: 0, completas: 0, deltas: 0,
  islas: ISLAS.map(([c]) => c),   // islas con flota en la sesión (las 7 salvo en las prácticas)
};

export function aplicarTrama(t) {
  if (!t || typeof t !== 'object') return;
  if (t.t) sim.fecha = t.t;
  if (t.v) sim.velocidad = t.v;
  if (t.k) sim.k = t.k;
  if (t.tipo === 'completa') {
    flota.n = t.n;
    flota.ids = Int32Array.from(t.ids);
    flota.lat = Float64Array.from(t.lat);
    flota.lon = Float64Array.from(t.lon);
    flota.est = Uint8Array.from(t.est);
    flota.hl = Uint8Array.from(t.hl);
    flota.indice = new Map();
    for (let i = 0; i < flota.ids.length; i++) flota.indice.set(flota.ids[i], i);
    flota.version++; flota.completas++;
    if (t.islas && t.islas.join() !== flota.islas.join()) { flota.islas = [...t.islas]; emit('islas', flota.islas); }
    emit('trama', { tipo: 'completa', cambios: null });
  } else if (t.tipo === 'delta') {
    if (!flota.n) return false; // delta sin base: el cliente WS pedirá la completa
    const idx = t.i;
    for (let j = 0; j < idx.length; j++) {
      const i = idx[j];
      flota.lat[i] = t.lat[j]; flota.lon[i] = t.lon[j]; flota.est[i] = t.est[j]; flota.hl[i] = t.hl[j];
    }
    flota.version++; flota.deltas++;
    emit('trama', { tipo: 'delta', cambios: idx });
  } else {
    return true;
  }
  emit('sim', sim);
  return true;
}
export function fijarWs(estado) { sim.ws = estado; emit('ws', estado); }

// Depuración y pruebas automáticas.
window.__fleet = window.__fleet || {};
Object.defineProperties(window.__fleet, {
  tramasCompletas: { get: () => flota.completas, configurable: true },
  tramasDelta: { get: () => flota.deltas, configurable: true },
});
Object.assign(window.__fleet, { nMarcadores: 0, nVisibles: 0, flota, sim, vistaActiva: null, errores: [] });

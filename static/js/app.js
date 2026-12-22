// Arranque de la consola: navegación, cabecera (reloj, velocidad, WS, tema, sesión y cronómetro) y vistas.
import * as E from './estado.js';
import { api, ApiError } from './api.js';
import { conectarWS } from './ws.js';
import { $, $$, h, icono, toast, fmtDur, fmtFecha, vaciar, ISLAS, NOMBRE_ISLA } from './util.js';
import { initFicha } from './componentes/ficha.js';
import { marcar } from './tutorial.js';

const VISTAS = [
  { id: 'panel', titulo: 'Inicio', corto: 'Inicio', icono: 'panel', modulo: './vistas/panel.js' },
  { id: 'mapa', titulo: 'Mapa', corto: 'Mapa', icono: 'mapa', modulo: './vistas/mapa.js' },
  { id: 'vehiculos', titulo: 'Vehículos', corto: 'Vehículos', icono: 'coche', modulo: './vistas/vehiculos.js' },
  { id: 'ots', titulo: 'Órdenes de trabajo', corto: 'Órdenes', icono: 'ot', modulo: './vistas/ots.js' },
  { id: 'planificacion', titulo: 'Planificación', corto: 'Plan', icono: 'gantt', modulo: './vistas/planificacion.js' },
  { id: 'practicas', titulo: 'Prácticas', corto: 'Prácticas', icono: 'practica', modulo: './vistas/practicas.js' },
];
const montadas = new Map(); // id -> {el, vista}
let activa = null;

window.addEventListener('error', (ev) => window.__fleet.errores.push(String(ev.message)));
window.addEventListener('unhandledrejection', (ev) => {
  window.__fleet.errores.push(String(ev.reason?.message || ev.reason));
  if (!(ev.reason instanceof ApiError)) console.error('Promesa rechazada:', ev.reason);
});

// ---------------------------------------------------------------- navegación
function construirMenu() {
  const ul = $('#menu');
  for (const v of VISTAS) {
    const a = h('a', { href: `#/${v.id}`, dataset: { vista: v.id }, title: v.titulo }, icono(v.icono), h('span', { class: 'texto' }, v.titulo), h('span', { class: 'texto-corto', 'aria-hidden': 'true' }, v.corto));
    ul.append(h('li', {}, a));
  }
}
function idDesdeHash() {
  const id = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  return VISTAS.some((v) => v.id === id) ? id : 'panel';
}
async function navegar() {
  const id = idDesdeHash();
  const def = VISTAS.find((v) => v.id === id);
  $$('#menu a').forEach((a) => { if (a.dataset.vista === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.title = `${def.titulo} · FleetCanarias`;
  if (activa && activa !== id) {
    const prev = montadas.get(activa);
    if (prev) { prev.el.hidden = true; prev.vista?.desactivar?.(); }
  }
  activa = id;
  window.__fleet.vistaActiva = id;
  let m = montadas.get(id);
  if (!m) {
    const el = h('section', { class: 'vista', id: `vista-${id}`, 'aria-label': def.titulo, 'aria-busy': 'true' });
    $('#contenido').append(el);
    m = { el, vista: null };
    montadas.set(id, m);
    m.listo = (async () => {
      try {
        const mod = await import(def.modulo);
        m.vista = await mod.montar(el, { navegar: (v) => { location.hash = `#/${v}`; } });
      } catch (e) {
        console.error(`Error al montar la vista ${id}:`, e);
        vaciar(el, h('div', { class: 'error-caja' }, `No se pudo cargar la vista «${def.titulo}»: ${e.message}`));
        m.vista = {};
      } finally { el.removeAttribute('aria-busy'); }
    })();
  }
  await m.listo;
  if (activa !== id) return;
  m.el.hidden = false;
  m.vista?.activar?.();
  if (['panel', 'mapa', 'vehiculos'].includes(id)) marcar(id);
  window.__fleet.vistasMontadas = [...montadas.keys()];
}

// ---------------------------------------------------------------- islas de la práctica
// Oculta en toda la interfaz (selectores, botones de zoom y casillas) las islas que no tienen flota.
function aplicarIslas() {
  const fuera = ISLAS.map(([c]) => c).filter((c) => !E.flota.islas.includes(c));
  let hoja = $('#estilo-islas');
  if (!hoja) { hoja = h('style', { id: 'estilo-islas' }); document.head.append(hoja); }
  hoja.textContent = fuera.map((c) => `option[value="${c}"], .chip-isla[data-isla="${c}"], label[for="pl-${c}"] { display: none !important; }`).join('\n');
  for (const s of $$('select')) {
    if (!fuera.includes(s.value)) continue;
    const libre = [...s.options].find((o) => !fuera.includes(o.value));
    if (libre) { s.value = libre.value; s.dispatchEvent(new Event('change')); }
  }
}

// ---------------------------------------------------------------- cabecera
function pintarVelocidad() {
  $$('#cab-velocidad [data-vel]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vel === E.sim.velocidad)));
}
function pintarReloj() { $('#cab-fecha').textContent = fmtFecha(E.sim.fecha); }
function pintarWs(estado) {
  const el = $('#cab-ws');
  el.dataset.estado = estado;
  $('#ws-texto').textContent = estado === 'conectado' ? 'En directo' : estado === 'conectando' ? 'Conectando…' : 'Sin conexión · reintentando';
  window.__fleet.ws = estado;
}
function iniciarCabecera() {
  $$('#cab-velocidad [data-vel]').forEach((b) => b.addEventListener('click', async () => {
    try { const r = await api.velocidad(b.dataset.vel); E.sim.velocidad = r.velocidad; E.sim.fecha = r.fecha_simulacion || E.sim.fecha; pintarVelocidad(); pintarReloj(); }
    catch { /* toast ya mostrado */ }
  }));
  $('#btn-dia').addEventListener('click', async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { const r = await api.avanzarDia(); toast(`Avanzado a ${r.fecha || ''}`, 'ok', 2500); } catch { /* toast */ } finally { b.disabled = false; }
  });
  E.on('sim', () => { pintarReloj(); pintarVelocidad(); });
  E.on('ws', pintarWs);
  pintarWs(E.sim.ws);
  $('#btn-tema').addEventListener('click', E.alternarTema);
  const pintarTema = () => {
    const osc = E.tema() === 'oscuro';
    $('#btn-tema-icono').replaceChildren(icono(osc ? 'sol' : 'luna'));
    $('#btn-tema-texto').textContent = osc ? 'Modo claro' : 'Modo oscuro';
    $('#btn-tema').title = osc ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  };
  E.on('tema', pintarTema); pintarTema();
  // menú de sesión (práctica en curso o acceso al Centro de prácticas)
  $('#btn-sesion-icono').replaceChildren(icono('usuario'));
  const popS = $('#pop-sesion'), btnS = $('#btn-sesion');
  const cerrarPop = () => { popS.hidden = true; btnS.setAttribute('aria-expanded', 'false'); };
  const pintarPop = () => {
    const s = E.sesion();
    vaciar(popS, s
      ? [h('strong', {}, 'Práctica en curso'), h('p', {}, `${s.practica || ''} · ${s.alumno || ''}`), h('p', { class: 'muted' }, `Grupo: ${s.grupo || '—'} · ${s.duracion_min} min`),
        h('button', { type: 'button', class: 'btn btn-taller', onclick: () => { cerrarPop(); $('#btn-entregar-barra').click(); } }, 'Entregar')]
      : [h('strong', {}, 'Sin práctica en curso'), h('p', { class: 'muted' }, 'Inicie una práctica para registrar sus acciones y activar el cronómetro.'),
        h('button', { type: 'button', class: 'btn btn-primario', onclick: () => { cerrarPop(); location.hash = '#/practicas'; } }, 'Ir a Prácticas')]);
  };
  btnS.addEventListener('click', () => { const abrir = popS.hidden; if (abrir) pintarPop(); popS.hidden = !abrir; btnS.setAttribute('aria-expanded', String(abrir)); });
  document.addEventListener('pointerdown', (ev) => { if (!popS.hidden && !popS.contains(ev.target) && !btnS.contains(ev.target)) cerrarPop(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !popS.hidden) { cerrarPop(); btnS.focus(); } });
  E.on('sesion', () => { btnS.classList.toggle('activo', !!E.sesion()); if (!popS.hidden) pintarPop(); });
  btnS.classList.toggle('activo', !!E.sesion());
  // barra lateral
  const app = $('#app');
  $('#btn-colapsar').addEventListener('click', () => {
    if (window.matchMedia('(max-width: 1199px)').matches) { app.classList.toggle('expandido'); }
    else { app.classList.toggle('colapsado'); E.LS.escribir('fleet.colapsado', app.classList.contains('colapsado') ? '1' : '0'); }
    setTimeout(() => window.dispatchEvent(new Event('resize')), 200);
  });
  if (E.LS.leer('fleet.colapsado') === '1') app.classList.add('colapsado');
}

// ---------------------------------------------------------------- cronómetro de práctica
let finAvisado = false;
function tickCrono() {
  const s = E.sesion();
  const caja = $('#cab-sesion');
  if (!s) { caja.hidden = true; finAvisado = false; document.body.classList.remove('con-practica'); return; }
  caja.hidden = false;
  $('#cab-sesion-texto').textContent = `${s.practica || 'P?'} · ${s.alumno || ''}${s.local ? ' (local)' : ''}`;
  document.body.classList.add('con-practica');
  const resto = (s.inicio + s.duracion_min * 60000 - Date.now()) / 1000;
  const c = $('#cab-crono');
  c.textContent = resto >= 0 ? fmtDur(resto) : `-${fmtDur(-resto)}`;
  c.classList.toggle('fin', resto <= 0);
  c.classList.toggle('aviso', resto > 0 && resto <= 600);
  if (resto <= 0 && !finAvisado) { finAvisado = true; toast('Se ha agotado el tiempo de la práctica. Genere el informe de entrega.', 'aviso', 12000); E.emit('crono-fin', s); }
  if (resto > 0) finAvisado = false;
}

// ---------------------------------------------------------------- arranque
async function iniciar() {
  construirMenu();
  iniciarCabecera();
  initFicha();
  E.on('sesion', tickCrono);
  $('#btn-entregar-barra').addEventListener('click', () => {
    if (idDesdeHash() !== 'practicas') location.hash = '#/practicas';
    const t0 = Date.now();
    const intento = () => { const b = $('#btn-entregar'); if (b && b.offsetParent !== null) b.click(); else if (Date.now() - t0 < 4000) setTimeout(intento, 120); };
    setTimeout(intento, 120);
  });
  setInterval(tickCrono, 1000); tickCrono();
  const pintarFlota = () => {
    const c = $('#cab-flota');
    c.hidden = !E.flota.n;
    const islas = E.flota.islas.length === ISLAS.length ? 'las 7' : E.flota.islas.map((i) => NOMBRE_ISLA[i]).join(', ');
    c.textContent = `Flota: ${E.flota.n.toLocaleString('es-ES', { useGrouping: 'always' })} vehículos · Islas: ${islas}`;
    c.title = c.textContent;
  };
  E.on('islas', aplicarIslas);
  E.on('trama', (t) => { if (t.tipo === 'completa') pintarFlota(); });
  conectarWS();
  api.estado().then((s) => {
    if (s) { E.sim.fecha = s.fecha_simulacion; E.sim.velocidad = s.velocidad; pintarReloj(); pintarVelocidad(); }
  }).catch(() => {});
  window.addEventListener('hashchange', navegar);
  await navegar();
}
iniciar();

// Utilidades compartidas: DOM, formato, colores, toasts y modales.

export const ESTADOS = ['Disponible', 'Alquilado', 'En traslado', 'En taller', 'Inmovilizado/Avería', 'En espera de recambio', 'Baja temporal'];
export const COLOR_ESTADO = {
  'Disponible': '#2e9e5b', 'Alquilado': '#2f7fd1', 'En traslado': '#0f9aa8', 'En taller': '#e8821a',
  'Inmovilizado/Avería': '#d6362f', 'En espera de recambio': '#d9a400', 'Baja temporal': '#7b8794',
};
export const ISLAS = [
  ['TF', 'Tenerife'], ['GC', 'Gran Canaria'], ['LZ', 'Lanzarote'], ['FV', 'Fuerteventura'],
  ['LP', 'La Palma'], ['LG', 'La Gomera'], ['EH', 'El Hierro'],
];
export const NOMBRE_ISLA = Object.fromEntries(ISLAS);
export const MOTORIZACIONES = ['Gasolina', 'Diésel', 'HEV', 'PHEV', 'EV'];
export const SEGMENTOS = ['A-Mini', 'B-Utilitario', 'C-Compacto', 'SUV', 'Monovolumen', 'Furgoneta'];
export const PRIORIDADES = ['Crítica/AOG', 'Alta', 'Media', 'Baja'];
export const COLOR_PRIORIDAD = { 'Crítica/AOG': '#d6362f', 'Alta': '#e8821a', 'Media': '#d9a400', 'Baja': '#6f8fa8' };
export const TIPOS_OT = ['Preventivo', 'Predictivo', 'Correctivo'];
export const COLOR_TIPO = { 'Preventivo': '#2e8b57', 'Predictivo': '#1f8fb0', 'Correctivo': '#c4572b' };
export const ESTADOS_OT = ['Abierta', 'Diagnóstico', 'En espera de recambio', 'En reparación', 'Control calidad', 'Cerrada'];
export const TIPOS_RESIDUO = {
  'Aceite usado': ['13 02 05*', 'L', true], 'Filtros': ['16 01 07*', 'ud', true], 'Baterías': ['16 06 01*', 'kg', true],
  'Pastillas de freno': ['16 01 12', 'kg', false], 'Neumáticos': ['16 01 03', 'ud', false],
  'Refrigerante': ['16 01 14*', 'L', true], 'Otros': ['16 01 17', 'kg', false],
};

// ---------------------------------------------------------------- DOM
export function h(tag, attrs, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [p, x] of Object.entries(v)) { if (p.startsWith('--')) el.style.setProperty(p, x); else el.style[p] = x; } }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list' && k !== 'form') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  anadir(el, hijos);
  return el;
}
function anadir(el, hijos) {
  for (const c of hijos.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export function vaciar(el, ...hijos) { el.replaceChildren(); anadir(el, hijos); return el; }
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function opciones(select, lista, { vacio = null, valor = null } = {}) {
  select.replaceChildren();
  if (vacio !== null) select.append(h('option', { value: '' }, vacio));
  for (const it of lista) {
    const [v, t] = Array.isArray(it) ? it : [it, it];
    select.append(h('option', { value: v }, t));
  }
  if (valor !== null) select.value = valor;
  return select;
}
export function selector(id, etiqueta, lista, { vacio = 'Todos', valor = '', onchange } = {}) {
  const sel = h('select', { id }, );
  opciones(sel, lista, { vacio, valor });
  if (onchange) sel.addEventListener('change', onchange);
  return h('div', { class: 'campo' }, h('label', { for: id }, etiqueta), sel);
}

// ---------------------------------------------------------------- formato
const nf = (d) => new Intl.NumberFormat('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const cacheNf = {};
export function fmtNum(n, dec = 0) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return (cacheNf[dec] ||= nf(dec)).format(Number(n));
}
export const fmtEur = (n, dec = 0) => (n === null || n === undefined ? '—' : `${fmtNum(n, dec)} €`);
export const fmtPct = (n, dec = 1) => (n === null || n === undefined ? '—' : `${fmtNum(n, dec)} %`);
export function fmtFecha(s) { return s ? String(s).replace('T', ' ').slice(0, 16) : '—'; }
export function fmtDur(seg) {
  const s = Math.max(0, Math.floor(seg));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}
export function colorHealth(v) { return v >= 75 ? 'var(--verde)' : v >= 50 ? 'var(--ambar)' : 'var(--rojo)'; }
export function barraHealth(v) {
  const x = Math.max(0, Math.min(100, Number(v) || 0));
  return h('span', { class: 'health-celda' }, h('span', { class: 'barra-health', role: 'img', 'aria-label': `Health Score ${fmtNum(x, 0)}` }, h('i', { style: { width: `${x}%`, background: colorHealth(x) } })), h('span', { class: 'health-num' }, fmtNum(v, 1)));
}
export function chipSemaforo(s) { return h('span', { class: `chip sem-${s}` }, s); }
export function chipEstado(e) { return h('span', { class: 'chip chip-dot chip-tinte', style: { '--c': COLOR_ESTADO[e] || '#888' } }, e); }
export function chipPrioridad(p) { return h('span', { class: 'chip chip-dot chip-tinte', style: { '--c': COLOR_PRIORIDAD[p] || '#666' } }, p); }
export function chipTipo(t) { return h('span', { class: 'chip chip-tinte', style: { '--c': COLOR_TIPO[t] || '#666' } }, t); }
// Matrícula con aspecto de placa española (banda azul europea a la izquierda).
export function placa(matricula, { grande = false } = {}) {
  return h('span', { class: `placa${grande ? ' placa-grande' : ''}`, 'aria-label': `Matrícula ${matricula}` }, h('i', { 'aria-hidden': 'true' }, 'E'), h('b', {}, matricula));
}
// Medidor circular 0-100 (SVG) para el Health Score.
export function medidor(valor, { etiqueta = 'Health', tam = 84 } = {}) {
  const v = Math.max(0, Math.min(100, Number(valor) || 0));
  const r = 15.9155, c = 2 * Math.PI * r;
  const col = colorHealth(v);
  const el = h('div', { class: 'medidor', role: 'img', 'aria-label': `${etiqueta} ${fmtNum(v, 0)} de 100`, style: { width: `${tam / 16}rem`, height: `${tam / 16}rem` } });
  el.innerHTML = `<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="${r}" class="m-fondo"/><circle cx="18" cy="18" r="${r}" class="m-valor" style="stroke:${col};stroke-dasharray:${(c * v / 100).toFixed(2)} ${c.toFixed(2)}"/></svg>`;
  el.append(h('span', { class: 'm-num' }, h('strong', {}, fmtNum(v, 0)), h('small', {}, etiqueta)));
  return el;
}
// Estados vacíos y esqueletos de carga.
export function estadoVacio(titulo, sub = '', ico = 'info') {
  return h('div', { class: 'vacio-caja' }, icono(ico), h('strong', {}, titulo), sub ? h('span', {}, sub) : null);
}
export function esqueleto(ancho = '100%', alto = '1rem', clase = '') {
  return h('span', { class: `esqueleto ${clase}`, style: { width: ancho, height: alto }, 'aria-hidden': 'true' });
}
export function filasEsqueleto(tbody, columnas, n = 8) {
  vaciar(tbody);
  for (let i = 0; i < n; i++) tbody.append(h('tr', { class: 'esq-fila', 'aria-hidden': 'true' }, Array.from({ length: columnas }, (_, k) => h('td', {}, esqueleto(k % 3 === 0 ? '4.5rem' : '70%')))));
}
// Cabecera de vista: título, botón de ayuda (?) con 2-3 frases y acciones a la derecha.
export function cabeceraVista(titulo, ayudaTexto, ...acciones) {
  const idp = `ay${Math.random().toString(36).slice(2, 7)}`;
  const pop = h('div', { class: 'ayuda-pop', id: idp, role: 'note', hidden: true }, h('strong', {}, `Qué hacer en «${titulo}»`), h('p', {}, ayudaTexto));
  const btn = h('button', { type: 'button', class: 'btn-ayuda', 'aria-label': `Ayuda sobre ${titulo}`, 'aria-expanded': 'false', 'aria-controls': idp, title: 'Ayuda' }, '?');
  const cerrar = (ev) => { if (ev && (pop.contains(ev.target) || btn.contains(ev.target))) return; pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', cerrar, true); };
  btn.addEventListener('click', () => {
    const abrir = pop.hidden; pop.hidden = !abrir; btn.setAttribute('aria-expanded', String(abrir));
    if (abrir) document.addEventListener('pointerdown', cerrar, true); else cerrar();
  });
  pop.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { cerrar(); btn.focus(); } });
  btn.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') cerrar(); });
  return h('div', { class: 'barra vista-cab' }, h('h1', {}, titulo), h('div', { class: 'ayuda' }, btn, pop), h('div', { class: 'barra-sep' }), ...acciones);
}
export const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

// ---------------------------------------------------------------- tiempo y rendimiento
export function debounce(fn, ms = 300) {
  let t;
  const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  f.cancelar = () => clearTimeout(t);
  return f;
}
export function enFrame(fn) {
  let pendiente = false;
  return (...a) => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => { pendiente = false; fn(...a); });
  };
}
export function fechaISO(d) { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
export function sumarDias(fecha, n) { const d = new Date(`${fecha.slice(0, 10)}T12:00:00`); d.setDate(d.getDate() + n); return fechaISO(d); }

// ---------------------------------------------------------------- toasts
let ultimoToast = { msg: '', t: 0 };
export function toast(msg, tipo = 'info', ms = 5000) {
  const cont = document.getElementById('toasts');
  if (!cont) return;
  const ahora = Date.now();
  if (ultimoToast.msg === msg && ahora - ultimoToast.t < 2500) return;
  ultimoToast = { msg, t: ahora };
  const cerrar = h('button', { type: 'button', 'aria-label': 'Cerrar notificación' }, icono('cerrar'));
  const el = h('div', { class: `toast ${tipo}`, role: tipo === 'error' ? 'alert' : 'status' }, h('span', {}, msg), cerrar);
  const quitar = () => el.remove();
  cerrar.addEventListener('click', quitar);
  cont.append(el);
  while (cont.children.length > 5) cont.firstChild.remove();
  if (ms) setTimeout(quitar, tipo === 'error' ? ms * 1.6 : ms);
}

// ---------------------------------------------------------------- modales
export function modal({ titulo, cuerpo, botones = [], ancho = '44rem', alCerrar } = {}) {
  const raiz = document.getElementById('modales');
  const previo = document.activeElement;
  const velo = h('div', { class: 'velo' });
  const cerrarBtn = h('button', { type: 'button', class: 'btn btn-peq btn-cerrar', 'aria-label': 'Cerrar' }, icono('cerrar'));
  const idT = `mt${Math.random().toString(36).slice(2, 8)}`;
  const pie = h('div', { class: 'modal-pie' });
  const cuerpoEl = h('div', { class: 'modal-cuerpo' });
  const caja = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': idT, style: { '--ancho': ancho } },
    h('div', { class: 'modal-cab' }, h('h2', { id: idT }, titulo), cerrarBtn), cuerpoEl, pie);
  velo.append(caja);
  const api = {
    el: caja, cuerpo: cuerpoEl, pie,
    cerrar() { document.removeEventListener('keydown', tecla, true); velo.remove(); previo?.focus?.(); alCerrar?.(); },
    setTitulo(t) { caja.querySelector('h2').textContent = t; },
    setCuerpo(...c) { vaciar(cuerpoEl, ...c); },
    setBotones(bs) {
      vaciar(pie);
      for (const b of bs) {
        const el = h('button', { type: 'button', class: `btn ${b.clase || ''}` }, b.texto);
        el.addEventListener('click', async () => {
          el.disabled = true;
          try { const r = await b.accion?.(api); if (b.cierra !== false && r !== false) api.cerrar(); } finally { el.disabled = false; }
        });
        pie.append(el);
      }
    },
  };
  function tecla(ev) {
    if (ev.key === 'Escape') { ev.stopPropagation(); api.cerrar(); }
    else if (ev.key === 'Tab') {
      const f = [...caja.querySelectorAll('button,[href],input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === a) { ev.preventDefault(); z.focus(); }
      else if (!ev.shiftKey && document.activeElement === z) { ev.preventDefault(); a.focus(); }
    }
  }
  cerrarBtn.addEventListener('click', () => api.cerrar());
  velo.addEventListener('mousedown', (ev) => { if (ev.target === velo) api.cerrar(); });
  document.addEventListener('keydown', tecla, true);
  if (cuerpo) api.setCuerpo(cuerpo);
  api.setBotones(botones);
  raiz.append(velo);
  (caja.querySelector('input,select,textarea') || cerrarBtn).focus();
  return api;
}
export function confirmar(titulo, mensaje, { textoOk = 'Confirmar', peligro = false } = {}) {
  return new Promise((res) => {
    let hecho = false;
    const fin = (v) => { if (!hecho) { hecho = true; res(v); } };
    modal({
      titulo, cuerpo: h('p', {}, mensaje), ancho: '28rem', alCerrar: () => fin(false),
      botones: [{ texto: 'Cancelar', cierra: true, accion: () => fin(false) },
        { texto: textoOk, clase: peligro ? 'btn-peligro' : 'btn-primario', accion: () => fin(true) }],
    });
  });
}
export function descargar(url) {
  if (window.FLEET_WEB) { window.FLEET_WEB.descargar(url); return; }
  const a = h('a', { href: url, download: '' });
  document.body.append(a); a.click(); a.remove();
}

// ---------------------------------------------------------------- iconos (SVG en línea)
const ICONOS = {
  usuario: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.8-4 3.7-6 7.5-6s6.7 2 7.5 6"/>',
  jugar: '<path d="M7 4.5v15l12-7.5z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  pausa: '<path d="M9 5v14M15 5v14"/>',
  mas_dia: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v4M10 15h4"/>',
  luna: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
  chevron: '<path d="m15 6-6 6 6 6"/>',
  cerrar: '<path d="M6 6l12 12M18 6 6 18"/>',
  buscar: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  filtro: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  alerta: '<path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2h.01"/>',
  rayo: '<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>',
  termometro: '<path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/>',
  bateria: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 10.5v3M7 12h4"/>',
  velocidad: '<path d="M4.5 18a8.5 8.5 0 1 1 15 0"/><path d="m12 13 4-4"/>',
  rueda: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3.5v6M12 14.5v6M3.5 12h6M14.5 12h6"/>',
  freno: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 9a5 5 0 0 0 0 6M15.5 9a5 5 0 0 1 0 6"/>',
  gota: '<path d="M12 3.5s6 6.2 6 10.5a6 6 0 0 1-12 0c0-4.3 6-10.5 6-10.5z"/>',
  motor: '<path d="M7 8h8l2 2h3v6h-3l-2 2H7l-2-2H3v-5h2z"/>',
  pin: '<path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 0 0-13 0c0 5.4 6.5 11 6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  llave: '<path d="M14.5 6.5a4 4 0 0 0-5.4 5L3.5 17l3.5 3.5 5.5-5.6a4 4 0 0 0 5-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  euro: '<path d="M17 6.5A6.5 6.5 0 0 0 7.2 9.5H5M17 17.5A6.5 6.5 0 0 1 7.2 14.5H5M5 9.5h8M5 14.5h8"/>',
  reloj: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  entregar: '<path d="M5 12.5 10 17.5 19 7"/>',
  barco: '<path d="M3 17.5c1.5 1.2 3 1.2 4.5 0s3-1.2 4.5 0 3 1.2 4.5 0 3-1.2 4.5 0M5 14l-1-5h16l-1 5M12 9V4h4"/>',
  panel: '<rect x="3" y="3" width="7" height="9"/><rect x="14" y="3" width="7" height="5"/><rect x="14" y="12" width="7" height="9"/><rect x="3" y="16" width="7" height="5"/>',
  mapa: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  coche: '<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="16" r="1"/><circle cx="16.5" cy="16" r="1"/>',
  ot: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  gantt: '<path d="M3 5h10M7 10h12M5 15h8M10 20h10"/>',
  practica: '<path d="M12 3 2 8l10 5 10-5z"/><path d="M6 10.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-5.5"/>',
};
export function icono(nombre) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'ico'); s.innerHTML = ICONOS[nombre] || '';
  return s;
}

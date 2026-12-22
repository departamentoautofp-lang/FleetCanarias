// Vista 2: Mapa SAE en vivo (Leaflet con renderer Canvas, miles de circleMarkers actualizados con las deltas del WebSocket).
import { api } from '../api.js';
import { marcar } from '../tutorial.js';
import * as E from '../estado.js';
import {
  h, vaciar, $, fmtNum, selector, opciones, toast, enFrame, debounce, ESTADOS, COLOR_ESTADO, ISLAS, NOMBRE_ISLA, MOTORIZACIONES, SEGMENTOS, icono, cabeceraVista,
} from '../util.js';
import { crearCapaMiniaturas, dibujarMuestra, SEGMENTOS_MINI, NOMBRES_TIPO, VARIANTE_MOTOR, ZOOM_MINIATURAS } from '../miniaturas.js';
import { abrirFicha } from '../componentes/ficha.js';

const L = window.L;
const BOUNDS_CANARIAS = [[27.55, -18.4], [29.45, -13.3]];

function parseCsv(texto) {
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  const filas = []; let fila = [], campo = '', q = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (q) { if (c === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else q = false; } else campo += c; }
    else if (c === '"') q = true;
    else if (c === ';') { fila.push(campo); campo = ''; }
    else if (c === '\n') { fila.push(campo.replace(/\r$/, '')); filas.push(fila); fila = []; campo = ''; }
    else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

export async function montar(el) {
  el.classList.add('sin-padding');
    const f = { isla: '', estado: '', motor: '', healthMax: 100, alertas: false, texto: '' };
  let activo = false, sucio = true;
  let mapa = null, canvas = null, canvasPuntos = null, capaMini = null, modoMini = false, grupo = null, capas = {}, boundsIsla = {}, tile = null;
  let marcadores = [];            // por índice de la flota
  let visible = null, estPintado = null; // Uint8Array
  let estaticos = null;           // {motor:Uint8Array, isla:Uint8Array, matr:[], alertas:Uint16Array}
  let seleccion = null, selId = null;
  let rumbo = new Uint8Array(0), lonPrev = null;   // rumbo: 1 = el vehículo se mueve hacia el oeste (miniatura espejada)
  let islasInfo = null;
  let encuadrando = false, porEncuadrar = true;   // encuadre automático en las islas con flota
  const motorIdx = Object.fromEntries(MOTORIZACIONES.map((m, i) => [m, i]));
  const islaIdx = Object.fromEntries(ISLAS.map(([c], i) => [c, i]));

  // ---------------------------------------------------------------- interfaz
  const contenedor = h('div', { class: 'mapa-leaflet', id: 'mapa-leaflet', role: 'application', 'aria-label': 'Mapa de la flota en las islas Canarias' });
  const resumen = h('div', { class: 'mapa-resumen', role: 'status' }, 'Esperando la trama del SAE…');
  // Leyenda = chips de estado clicables que filtran el mapa
  const items = {};
  const chipsEstado = {};
  const barraEstados = h('div', { class: 'mapa-estados', role: 'group', 'aria-label': 'Leyenda de estados: pulse un estado para filtrar el mapa' });
  for (const e of ESTADOS) {
    const n = h('span', { class: 'n' }, '0'); items[e] = n;
    chipsEstado[e] = h('button', { type: 'button', class: 'chip-estado', style: { '--c': COLOR_ESTADO[e] }, 'aria-pressed': 'false', title: `Mostrar solo «${e}» (pulse otra vez para quitar el filtro)`, dataset: { estado: e },
      onclick: () => { f.estado = f.estado === e ? '' : e; sincronizarEstado(); aplicarFiltros(); } }, h('span', { class: 'leyenda-color' }), e, n);
    barraEstados.append(chipsEstado[e]);
  }
  barraEstados.append(resumen);
  const capasDef = [['vias', 'Carreteras', true], ['municipios', 'Límites y nombres de municipios', true], ['pueblos', 'Poblaciones', true], ['ferris', 'Rutas de ferry', true], ['sedes', 'Sedes, talleres y aeropuertos', true], ['puertos', 'Puertos', true], ['osm', 'Fondo OSM (requiere Internet)', false]];
  const chkCapas = {};
  const panelCapas = h('details', { class: 'mapa-panel mapa-capas', open: false }, h('summary', {}, 'Capas del mapa'),
    capasDef.map(([k, t, on]) => h('label', {}, chkCapas[k] = h('input', { type: 'checkbox', checked: on, onchange: () => conmutarCapa(k) }), t)));
  const segIdx = Object.fromEntries(SEGMENTOS.map((sg, i) => [sg, i]));
  const panelTipos = h('details', { class: 'mapa-panel mapa-tipos', id: 'mapa-tipos', open: true, hidden: true }, h('summary', {}, 'Tipos'),
    h('div', { class: 'tipos-lista' }, SEGMENTOS_MINI.map((sg) => { const c = h('canvas', { 'aria-hidden': 'true' }); dibujarMuestra(c, sg, '#5d7692', { ancho: 38 }); return h('span', { class: 'tipo-item', dataset: { segmento: sg } }, c, NOMBRES_TIPO[sg]); })),
    h('div', { class: 'tipos-nota' }, h('span', { class: 'ins-demo' }, '3'), ' alertas y DTC activos · ', h('span', { class: 'tipos-ev' }, '⚡'), ' EV · H híbrido'));
  const panelEventos = h('aside', { class: 'panel-lateral-mapa', id: 'panel-eventos', 'aria-label': 'Eventos de escenario', hidden: true });

  const selIsla = selector('mf-isla', 'Isla', ISLAS, { vacio: 'Todas', onchange: (ev) => { f.isla = ev.target.value; aplicarFiltros(); } });
  const selEstado = selector('mf-estado', 'Estado', ESTADOS, { vacio: 'Todos', onchange: (ev) => { f.estado = ev.target.value; sincronizarEstado(); aplicarFiltros(); } });
  const selMotor = selector('mf-motor', 'Motorización', MOTORIZACIONES, { vacio: 'Todas', onchange: (ev) => { f.motor = ev.target.value; aplicarFiltros(); } });
  const lblHealth = h('label', { for: 'mf-health' }, 'Health < 100');
  const rango = h('input', { type: 'range', id: 'mf-health', min: '5', max: '100', step: '5', value: '100', style: { width: '100%' }, 'aria-label': 'Semáforo de salud: mostrar solo vehículos con Health Score por debajo de' });
  rango.addEventListener('input', () => { f.healthMax = Number(rango.value); lblHealth.textContent = f.healthMax >= 100 ? 'Health < 100 (sin filtro)' : `Health < ${f.healthMax}`; aplicarFiltros(); });
  const chkAlert = h('input', { type: 'checkbox', id: 'mf-alert', onchange: (ev) => { f.alertas = ev.target.checked; aplicarFiltros(); } });
  const buscar = h('input', { type: 'search', id: 'mf-buscar', placeholder: 'Buscar matrícula…', size: 10, 'aria-label': 'Buscar matrícula' });
  buscar.addEventListener('input', debounce(() => { f.texto = buscar.value.trim().toLowerCase(); aplicarFiltros(); }, 250));
  buscar.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') buscarYAbrir(); });
  const btnLimpiar = h('button', { type: 'button', class: 'btn btn-peq', onclick: limpiarFiltros }, 'Limpiar filtros');
  const panelFiltros = h('div', { class: 'mapa-panel mapa-filtros', id: 'barra-filtros', hidden: true, role: 'group', 'aria-label': 'Filtros del mapa' },
    h('h2', {}, 'Filtros'), selIsla, selEstado, selMotor,
    h('div', { class: 'campo' }, lblHealth, rango),
    h('div', { class: 'campo-linea' }, chkAlert, h('label', { for: 'mf-alert' }, 'Solo vehículos con alertas')), btnLimpiar);
  const btnFiltros = h('button', { type: 'button', class: 'btn btn-peq', id: 'btn-filtros', 'aria-expanded': 'false', 'aria-controls': 'barra-filtros', onclick: () => {
    panelFiltros.hidden = !panelFiltros.hidden; btnFiltros.setAttribute('aria-expanded', String(!panelFiltros.hidden));
  } }, icono('filtro'), 'Filtros');
  const btnEv = h('button', { type: 'button', class: 'btn btn-peq', id: 'btn-eventos', 'aria-expanded': 'false', 'aria-controls': 'panel-eventos', onclick: alternarEventos, title: 'Eventos de escenario' }, icono('rayo'), h('span', { class: 'txt-btn' }, 'Eventos de escenario'));
  // tutorial: cualquier filtro que use el alumno
  const hayFiltro = () => f.isla || f.estado || f.motor || f.healthMax < 100 || f.alertas || f.texto;
  const avisarFiltro = () => setTimeout(() => { if (hayFiltro()) marcar('mapa_filtro'); }, 400);
  for (const caja of [panelFiltros, barraEstados]) for (const tipo of ['click', 'change', 'input']) caja.addEventListener(tipo, avisarFiltro);
  function sincronizarEstado() {
    selEstado.querySelector('select').value = f.estado;
    for (const e of ESTADOS) chipsEstado[e].setAttribute('aria-pressed', String(f.estado === e));
    barraEstados.classList.toggle('con-filtro', !!f.estado);
  }
  const zoomBtns = h('div', { class: 'chips-isla', role: 'group', 'aria-label': 'Zoom a islas' },
    h('button', { type: 'button', class: 'chip-isla todo', onclick: () => encuadrar() }, 'Todo Canarias'),
    ISLAS.map(([c, n]) => h('button', { type: 'button', class: 'chip-isla', title: `Zoom a ${n}`, 'aria-label': `Zoom a ${n}`, dataset: { isla: c }, onclick: () => zoomIsla(c) }, n)));
  const ayudaMapa = cabeceraVista('Mapa', 'Cada punto es un vehículo, con el color de su estado. Pulse un estado de la franja de colores para ver solo esos vehículos, pulse una isla para acercarse y haga clic en un punto para abrir su ficha con acciones.');
  const ayudaEl = ayudaMapa.querySelector('.ayuda'); ayudaMapa.querySelector('h1').remove(); ayudaMapa.querySelector('.barra-sep').remove();

  el.append(h('div', { class: 'mapa-vista' },
    h('div', { class: 'mapa-barra' }, zoomBtns, ayudaEl, h('div', { class: 'barra-sep' }),
      h('div', { class: 'buscador' }, icono('buscar'), buscar), btnFiltros, btnEv),
    barraEstados,
    h('div', { class: 'mapa-cuerpo' }, contenedor, panelFiltros, panelCapas, panelTipos, panelEventos)));

  // ---------------------------------------------------------------- mapa y capas
  function crearMapa() {
    mapa = L.map(contenedor, { preferCanvas: true, zoomSnap: 0.25, zoomDelta: 0.5, minZoom: 6, maxZoom: 17, attributionControl: true, worldCopyJump: false });
    mapa.attributionControl.setPrefix('FleetCanarias · datos locales');
    L.control.scale({ metric: true, imperial: false, position: 'bottomright', maxWidth: 140 }).addTo(mapa);
    canvas = L.canvas({ padding: 0.5, tolerance: 4 });
    for (const [nombre, z] of [['halo', 392], ['sombra', 394], ['puntos', 450]]) { const p = mapa.createPane(nombre); p.style.zIndex = z; p.classList.add(`pane-${nombre}`); if (nombre !== 'puntos') p.style.pointerEvents = 'none'; }
    canvasPuntos = L.canvas({ pane: 'puntos', padding: 0.5, tolerance: 4 });
    capaMini = crearCapaMiniaturas(L, {
      flota: E.flota, colores: ESTADOS.map((e) => COLOR_ESTADO[e]),
      datos: () => estaticos?.mini || null, visible: () => visible, dir: () => rumbo,
      seleccionado: () => (selId === null ? -1 : (E.flota.indice.get(selId) ?? -1)),
      tooltip: (i) => `${estaticos?.matr[i] || `#${E.flota.ids[i]}`} · ${estaticos?.modelo[i] || ''} · ${ESTADOS[E.flota.est[i]]}`,
      onClick: (i) => seleccionar(i, true), onModo: cambiarModoMini,
    }).addTo(mapa);
    mapa.fitBounds(BOUNDS_CANARIAS);
    porEncuadrar = true;
    window.__fleet.mapa = mapa; window.__fleet.zoomMiniaturas = ZOOM_MINIATURAS;
    window.__fleet.puntoMiniatura = () => {
      const r = contenedor.getBoundingClientRect(); const w = r.width, hh = r.height;
      for (let j = 0; j < capaMini.n; j++) {
        const p = { x: capaMini.px[j], y: capaMini.py[j] };
        if (p.x < 80 || p.y < 80 || p.x > w - 260 || p.y > hh - 120) continue;
        if (capaMini.golpe(p) === capaMini.idx[j]) return { x: r.left + p.x, y: r.top + p.y, idx: capaMini.idx[j] };
      }
      return null;
    };
    mapa.on('zoomend', () => { const r = radioPorZoom(); for (let i = 0; i < marcadores.length; i++) if (visible[i]) marcadores[i].setRadius(r); restilar(); actualizarEtiquetas(); if (!encuadrando && mapa.getZoom() >= 9) marcar('mapa_zoom'); });
    mapa.on('moveend', () => { if (seleccion) seleccion.redraw?.(); actualizarEtiquetas(); });
    cargarGeo();
  }
  // A zoom >= 11 los puntos se sustituyen por miniaturas (capa canvas propia); por debajo siguen los circleMarkers.
  function cambiarModoMini(activa) {
    modoMini = activa;
    if (activa) marcar('mapa_miniaturas');
    mapa.getPane('puntos').style.display = activa ? 'none' : '';
    panelTipos.hidden = !activa;
    seleccion?.setStyle({ opacity: activa ? 0 : 1 });
    if (!activa && marcadores.length) aplicarFiltros();
  }
  const radioPorZoom = () => { const z = mapa.getZoom(); return z < 8 ? 1.5 : z < 9.5 ? 2 : z < 11 ? 2.8 : z < 12.5 ? 4.2 : 6; };

  // ---- cartografía: estilos dependientes del zoom y del tema (variables CSS)
  const SVG = {
    avion: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg>',
    ancla: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a3 3 0 0 0-1 5.82V9H8v2h3v8.9A7 7 0 0 1 5 13H3a9 9 0 0 0 18 0h-2a7 7 0 0 1-6 6.9V11h3V9h-3V7.82A3 3 0 0 0 12 2zm0 2a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/></svg>',
    llave: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/></svg>',
    edificio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21V8l9-5 9 5v13h-6v-6H9v6H3z"/></svg>',
  };
  const NOMBRE_A_COD = Object.fromEntries(ISLAS.map(([c, n]) => [n, c]));
  const iconoMarca = (clase, svg, tam) => L.divIcon({ className: '', html: `<div class="${clase}">${svg}</div>`, iconSize: [tam, tam], iconAnchor: [tam / 2, tam / 2] });
  const zoomAct = () => (mapa ? mapa.getZoom() : 6);
  // anchos por categoria de vía: [casing, interior] según zoom (0 = oculta)
  function anchoVia(cat, z) {
    const t = { autopista: z < 8 ? [5.4, 3.4] : z < 10 ? [7, 4.4] : z < 12 ? [8.5, 5.4] : [11, 7],
      principal: z < 8 ? [4, 2.4] : z < 10 ? [5, 3] : z < 12 ? [6.2, 3.8] : [8.5, 5.2],
      secundaria: z < 9 ? [0, 0] : z < 11 ? [3, 1.6] : z < 12 ? [3.6, 2] : [5, 2.8] };
    return t[cat];
  }
  const estiloVia = (cat, casing) => () => {
    const [wc, wi] = anchoVia(cat, zoomAct());
    const w = casing ? wc : wi;
    return { color: cssV(casing ? `--via-${cat}-c` : `--via-${cat}`), weight: w, opacity: w ? 1 : 0, lineCap: 'round', lineJoin: 'round' };
  };
  const estiloCosta = () => ({ color: cssV('--tierra-borde'), weight: 1.1, fillColor: cssV('--tierra'), fillOpacity: chkCapas.osm?.checked ? 0 : 1 });
  function restilar() {
    if (!capas.costas) return;
    capas.costas.setStyle(estiloCosta());
    capas.halo?.setStyle({ color: cssV('--mar-halo') });
    capas.sombra?.setStyle({ color: cssV('--isla-sombra'), fillColor: cssV('--isla-sombra') });
    for (const g of capas.capasVia || []) g.capa.setStyle(estiloVia(g.cat, g.casing));
    capas.limites?.setStyle({ color: cssV('--limite'), weight: zoomAct() < 11 ? 0.9 : 1.3, dashArray: '5 4', opacity: 0.9 });
    capas.ferris?.setStyle({ color: cssV('--ferry'), weight: zoomAct() < 9 ? 1.6 : 2.6, dashArray: '8 6', opacity: 0.95 });
  }
  function reordenar() {
    for (const k of ['costas', 'limites', 'ferris', 'vias']) { if (capas[k] && mapa.hasLayer(capas[k])) capas[k].bringToFront?.(); }
    grupo?.bringToFront?.();
  }

  // ---- etiquetas (DOM ligeras, solo las visibles por zoom y encuadre)
  let etiquetas = [];
  const grupoEtq = L.layerGroup();
  function nuevaEtiqueta(tipo, lat, lon, texto, clase, min, max) {
    const m = L.marker([lat, lon], { icon: L.divIcon({ className: '', html: `<span class="etq ${clase}">${texto}</span>`, iconSize: [0, 0] }), interactive: false, keyboard: false, zIndexOffset: clase.includes('capital') ? 300 : 0 });
    etiquetas.push({ tipo, m, ll: L.latLng(lat, lon), min, max, on: false });
  }
  function actualizarEtiquetas() {
    if (!mapa || !etiquetas.length) return;
    const z = mapa.getZoom(); const b = mapa.getBounds().pad(0.25);
    const activa = { isla: true, muni: !!chkCapas.municipios?.checked, pueblo: !!chkCapas.pueblos?.checked };
    for (const e of etiquetas) {
      const quiere = activa[e.tipo] && z >= e.min && z < e.max && b.contains(e.ll);
      if (quiere && !e.on) { grupoEtq.addLayer(e.m); e.on = true; } else if (!quiere && e.on) { grupoEtq.removeLayer(e.m); e.on = false; }
    }
    if (capas.limites) {
      const mostrar = chkCapas.municipios?.checked && z >= 9;
      if (mostrar && !mapa.hasLayer(capas.limites)) { capas.limites.addTo(mapa); reordenar(); } else if (!mostrar && mapa.hasLayer(capas.limites)) mapa.removeLayer(capas.limites);
    }
  }

  const capaSedes = (sedes) => L.layerGroup(sedes.map((s) => {
    const aero = s.tipo === 'Aeropuerto';
    const ic = aero ? iconoMarca('marca-aero', SVG.avion, 26) : iconoMarca(`marca-sede${s.es_taller ? ' taller' : ''}`, s.es_taller ? SVG.llave : SVG.edificio, 24);
    const det = aero ? 'Aeropuerto' : (s.es_taller ? `Taller: ${s.bahias} bahías` : 'Sede sin taller');
    return L.marker([s.lat, s.lon], { icon: ic, keyboard: false, title: s.nombre }).bindTooltip(`${s.codigo} · ${s.nombre}<br>${det}`);
  }));
  // Encuadra el mapa en las islas con flota (todo Canarias cuando están las 7).
  function encuadrar() {
    if (!mapa) return;
    let limites = null;
    if (E.flota.islas.length < ISLAS.length) {
      for (const c of E.flota.islas) {
        const b = boundsIsla[c];
        if (b) limites = limites ? limites.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast());
      }
      if (!limites) return;          // la cartografía aún no está cargada: cargarGeo vuelve a llamar
    }
    porEncuadrar = false;
    encuadrando = true;
    // sin llegar al zoom de las miniaturas: acercarse hasta ellas queda en manos del alumno
    mapa.fitBounds(limites || BOUNDS_CANARIAS, { padding: [24, 24], maxZoom: ZOOM_MINIATURAS - 0.25, animate: false });
    encuadrando = false;
  }
  E.on('islas', async () => {
    porEncuadrar = true;
    if (!mapa) return;
    if (activo) encuadrar();
    if (!capas.sedes) return;
    try {
      islasInfo = await api.geoIslas();
      const visible = mapa.hasLayer(capas.sedes);
      if (visible) mapa.removeLayer(capas.sedes);
      capas.sedes = capaSedes(islasInfo.sedes || []);
      if (visible) capas.sedes.addTo(mapa);
    } catch { /* toast de api */ }
  });

  async function cargarGeo() {
    try {
      const [costas, rutas, islas, munis] = await Promise.all([api.geoCostas(), api.geoRutas(), api.geoIslas(), api.geoMunicipios().catch(() => null)]);
      islasInfo = islas;
      const atrib = costas.attribution || 'Costas © GSHHG · Límites © IGN (CC BY 4.0)';
      mapa.attributionControl.addAttribution(atrib);
      capas.halo = L.geoJSON(costas, { renderer: L.canvas({ pane: 'halo', padding: 0.5 }), interactive: false, pane: 'halo', style: () => ({ color: cssV('--mar-halo'), weight: 18, fill: false, opacity: 1, lineJoin: 'round' }) }).addTo(mapa);
      capas.sombra = L.geoJSON(costas, { renderer: L.canvas({ pane: 'sombra', padding: 0.5 }), interactive: false, pane: 'sombra', style: () => ({ color: cssV('--isla-sombra'), weight: 6, fillColor: cssV('--isla-sombra'), fillOpacity: 1, lineJoin: 'round' }) }).addTo(mapa);
      capas.costas = L.geoJSON(costas, { renderer: canvas, interactive: false, style: estiloCosta() }).addTo(mapa);
      capas.costas.eachLayer((l) => {
        const p = l.feature?.properties || {}; const c = NOMBRE_A_COD[p.isla] || (p.isla === 'La Graciosa' ? 'LZ' : null);
        if (!c || p.principal === false) return;
        const b = l.getBounds(); boundsIsla[c] = boundsIsla[c] ? boundsIsla[c].extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast());
        if (p.principal !== false && p.isla === NOMBRE_ISLA[c]) { const ct = b.getCenter(); nuevaEtiqueta('isla', ct.lat, ct.lng, p.isla, 'etq-isla', 0, 9.5); }
      });
      const feats = rutas.features || [];
      const tipo = (t) => feats.filter((x) => x.properties?.tipo === t);
      const vias = tipo('via');
      capas.capasVia = [];
      capas.vias = L.featureGroup();
      for (const casing of [true, false]) for (const cat of ['secundaria', 'principal', 'autopista']) {
        const capa = L.geoJSON({ type: 'FeatureCollection', features: vias.filter((v) => (v.properties.categoria || 'principal') === cat) }, { renderer: canvas, interactive: false, style: estiloVia(cat, casing) });
        capas.capasVia.push({ capa, cat, casing }); capas.vias.addLayer(capa);
      }
      capas.ferris = L.geoJSON({ type: 'FeatureCollection', features: [...tipo('ferry'), ...tipo('ferry_peninsula')] }, {
        renderer: canvas, interactive: true, style: () => ({ color: cssV('--ferry'), weight: 2.4, dashArray: '8 6', opacity: 0.95 }),
        onEachFeature: (ft, l) => { const p = ft.properties; l.bindTooltip(`<strong>Ferry ${p.origen} → ${p.destino}</strong><br>${p.naviera} · ${p.duracion_h} h · ${p.distancia_km} km · ${p.coste_traslado_eur} €`, { sticky: true }); },
      });
      capas.puertos = L.geoJSON({ type: 'FeatureCollection', features: tipo('puerto').filter((x) => x.properties.isla !== 'ES') }, {
        pointToLayer: (ft, ll) => L.marker(ll, { icon: iconoMarca('marca-puerto', SVG.ancla, 24), keyboard: false, title: ft.properties.nombre }),
        onEachFeature: (ft, l) => l.bindTooltip(`Puerto: ${ft.properties.nombre || ''}`),
      });
      capas.sedes = capaSedes(islas.sedes || []);
      if (munis) {
        const mf = munis.features || [];
        capas.limites = L.geoJSON({ type: 'FeatureCollection', features: mf.filter((x) => x.properties.tipo === 'limite') }, { renderer: canvas, interactive: false, style: () => ({ color: cssV('--limite'), weight: 1, dashArray: '5 4', opacity: 0.9 }) });
        for (const m of mf.filter((x) => x.properties.tipo === 'municipio')) nuevaEtiqueta('muni', m.geometry.coordinates[1], m.geometry.coordinates[0], m.properties.nombre, 'etq-muni', 10, 12);
        if (munis.attribution) mapa.attributionControl.addAttribution(munis.attribution);
      }
      for (const p of tipo('poblacion')) {
        const cap = p.properties.categoria === 'capital';
        nuevaEtiqueta('pueblo', p.geometry.coordinates[1], p.geometry.coordinates[0], p.properties.nombre, `etq-pueblo ${p.properties.categoria}`, cap ? 10 : 11, 99);
      }
      for (const [k, , on] of capasDef) if (on && capas[k]) capas[k].addTo(mapa);
      for (const e of etiquetas) e.m.options.pane = 'markerPane';
      grupoEtq.addTo(mapa);
      restilar(); actualizarEtiquetas(); reordenar();
      window.__fleet.capasMapa = Object.keys(capas);
      if (porEncuadrar && activo) encuadrar();
    } catch (e) { toast(`No se pudo cargar la cartografía local: ${e.message}`, 'error'); }
  }
  const cssV = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function conmutarCapa(k) {
    if (!mapa) return;
    const on = chkCapas[k].checked;
    if (k === 'osm') {
      if (on) {
        tile = tile || L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
        let avisado = false;
        tile.on('tileerror', () => { if (!avisado) { avisado = true; toast('No se pueden descargar los mosaicos de OpenStreetMap: sin conexión a Internet.', 'aviso'); } });
        tile.addTo(mapa); tile.bringToBack();
        capas.halo && mapa.removeLayer(capas.halo); capas.sombra && mapa.removeLayer(capas.sombra);
      } else {
        if (tile) mapa.removeLayer(tile);
        capas.halo?.addTo(mapa); capas.sombra?.addTo(mapa);
      }
      capas.costas?.setStyle(estiloCosta());
      return;
    }
    if (k === 'municipios' || k === 'pueblos') { actualizarEtiquetas(); return; }
    if (!capas[k]) return;
    if (on) capas[k].addTo(mapa); else mapa.removeLayer(capas[k]);
    reordenar();
  }
  function zoomIsla(c) {
    marcar('mapa_zoom');
    const b = boundsIsla[c];
    const tope = E.sesion()?.practica === 'P0' ? { maxZoom: ZOOM_MINIATURAS - 0.25 } : {};   // en el tutorial las miniaturas son un paso aparte
    if (b) mapa.fitBounds(b, { padding: [24, 24], ...tope });
    else { const i = islasInfo?.islas.find((x) => x.codigo === c); if (i) mapa.setView([i.lat, i.lon], i.zoom); }
  }

  // ---------------------------------------------------------------- datos estáticos (motorización, isla, matrícula, alertas)
  async function cargarEstaticos() {
    try {
      const texto = await api.csvTexto();
      const filas = parseCsv(texto);
      const cab = filas[0]; const ix = (n) => cab.indexOf(n);
      const iId = ix('id'), iMat = ix('matricula'), iMo = ix('motorizacion'), iIs = ix('isla'), iAl = ix('alertas_activas'), iDt = ix('dtc_activos'), iSg = ix('segmento'), iMd = ix('modelo');
      const n = E.flota.n;
      const est = { motor: new Uint8Array(n), isla: new Uint8Array(n), matr: new Array(n).fill(''), alertas: new Uint16Array(n), dtc: new Uint16Array(n), seg: new Uint8Array(n), mv: new Uint8Array(n), modelo: new Array(n).fill('') };
      est.mini = { seg: est.seg, motor: est.mv, alertas: est.alertas, dtc: est.dtc };
      for (let r = 1; r < filas.length; r++) {
        const fr = filas[r]; if (fr.length < cab.length) continue;
        const i = E.flota.indice.get(Number(fr[iId])); if (i === undefined) continue;
        est.motor[i] = motorIdx[fr[iMo]] ?? 0; est.isla[i] = islaIdx[fr[iIs]] ?? 0; est.matr[i] = fr[iMat]; est.alertas[i] = Number(fr[iAl]) || 0;
        est.dtc[i] = Number(fr[iDt]) || 0; est.seg[i] = segIdx[fr[iSg]] ?? 1; est.mv[i] = VARIANTE_MOTOR[fr[iMo]] ?? 0; est.modelo[i] = fr[iMd] || '';
      }
      estaticos = est;
      aplicarFiltros(); capaMini?.pedir();
    } catch { /* toast de api */ }
  }

  // ---------------------------------------------------------------- marcadores
  let construyendo = false, generacion = 0, firmaFlota = '';
  const firmar = () => { const ids = E.flota.ids; let suma = 0; for (let i = 0; i < ids.length; i++) suma += ids[i]; return `${ids.length}:${suma}`; };
  function reiniciarMarcadores() {
    generacion++; construyendo = false;
    grupo?.remove(); grupo = null; marcadores = []; estaticos = null; visible = null; lonPrev = null;
    if (seleccion) seleccion.remove();
    selId = null; pendientes.clear();
  }
  async function construirMarcadores() {
    if (construyendo || marcadores.length || !E.flota.n || !mapa) return;
    construyendo = true;
    const fl = E.flota, n = fl.n, gen = generacion;
    firmaFlota = firmar();
    grupo = L.featureGroup();
    visible = new Uint8Array(n).fill(1); estPintado = new Uint8Array(n);
    const r = radioPorZoom();
    const tip = L.tooltip({ direction: 'top', offset: [0, -4], opacity: 0.95 });
    grupo.on('click', (ev) => { const i = ev.layer._idx; if (i !== undefined) seleccionar(i, true); });
    grupo.on('mouseover', (ev) => {
      const i = ev.layer._idx; if (i === undefined) return;
      tip.setLatLng(ev.latlng).setContent(`${estaticos?.matr[i] || `#${fl.ids[i]}`} · ${ESTADOS[fl.est[i]]} · Health ${fl.hl[i]}`); mapa.openTooltip(tip);
    });
    grupo.on('mouseout', () => mapa.closeTooltip(tip));
    grupo.addTo(mapa);
    const lote = 1000;
    for (let a = 0; a < n; a += lote) {
      const fin = Math.min(n, a + lote);
      for (let i = a; i < fin; i++) {
        const m = L.circleMarker([fl.lat[i], fl.lon[i]], { renderer: canvasPuntos, radius: r, weight: 0.5, color: '#ffffff', opacity: 0.55, fillColor: COLOR_ESTADO[ESTADOS[fl.est[i]]], fillOpacity: 0.8 });
        m._idx = i; estPintado[i] = fl.est[i];
        marcadores.push(m); grupo.addLayer(m);
      }
      window.__fleet.nMarcadores = marcadores.length;
      await new Promise((res) => requestAnimationFrame(res));
      if (gen !== generacion) return;   // cambió la flota mientras se construían
    }
    window.__fleet.nMarcadores = marcadores.length;
    construyendo = false; sucio = false;
    actualizarRumbo(null); capaMini.actualizarPosiciones(null); capaMini.pedir();
    // utilidades de depuración/pruebas: posición en pantalla de un marcador
    window.__fleet.puntoMarcador = (i) => {
      const p = mapa.latLngToContainerPoint(marcadores[i]._latlng); const r = contenedor.getBoundingClientRect();
      return { x: r.left + p.x, y: r.top + p.y, visible: !!visible[i], dentro: p.x >= 0 && p.y >= 0 && p.x <= r.width && p.y <= r.height };
    };
    cargarEstaticos();
    aplicarFiltros();
  }

  function pasa(i, ignorarEstado = false) {
    const fl = E.flota;
    if (!ignorarEstado && f.estado && ESTADOS[fl.est[i]] !== f.estado) return false;
    if (f.healthMax < 100 && !(fl.hl[i] < f.healthMax)) return false;
    if (estaticos) {
      if (f.isla && estaticos.isla[i] !== islaIdx[f.isla]) return false;
      if (f.motor && estaticos.motor[i] !== motorIdx[f.motor]) return false;
      if (f.alertas && !estaticos.alertas[i]) return false;
      if (f.texto && !estaticos.matr[i].toLowerCase().includes(f.texto)) return false;
    }
    return true;
  }
  function pintarUno(i) {
    const fl = E.flota, m = marcadores[i];
    const ok = pasa(i) ? 1 : 0;
    if (ok !== visible[i]) { visible[i] = ok; if (ok) { grupo.addLayer(m); m.setRadius(radioPorZoom()); } else grupo.removeLayer(m); }
    if (!ok) return;
    if (estPintado[i] !== fl.est[i]) { estPintado[i] = fl.est[i]; m.setStyle({ fillColor: COLOR_ESTADO[ESTADOS[fl.est[i]]] }); }
    const ll = m._latlng;
    if (ll.lat !== fl.lat[i] || ll.lng !== fl.lon[i]) m.setLatLng([fl.lat[i], fl.lon[i]]);
  }
  function aplicarFiltros() {
    if (!marcadores.length) return;
    const fl = E.flota;
    for (let i = 0; i < marcadores.length; i++) {
      const ok = pasa(i) ? 1 : 0;
      const m = marcadores[i];
      if (ok !== visible[i]) { visible[i] = ok; if (ok) grupo.addLayer(m); else grupo.removeLayer(m); }
      if (ok) {
        if (estPintado[i] !== fl.est[i]) { estPintado[i] = fl.est[i]; m.setStyle({ fillColor: COLOR_ESTADO[ESTADOS[fl.est[i]]] }); }
        const ll = m._latlng; if (ll.lat !== fl.lat[i] || ll.lng !== fl.lon[i]) m.setLatLng([fl.lat[i], fl.lon[i]]);
      }
    }
    pintarResumen(true);
    capaMini?.pedir();
  }
  function limpiarFiltros() {
    Object.assign(f, { isla: '', estado: '', motor: '', healthMax: 100, alertas: false, texto: '' });
    selIsla.querySelector('select').value = ''; selEstado.querySelector('select').value = ''; selMotor.querySelector('select').value = ''; sincronizarEstado();
    rango.value = '100'; lblHealth.textContent = 'Health < 100'; chkAlert.checked = false; buscar.value = '';
    aplicarFiltros();
  }

  let ultimaLeyenda = 0;
  function pintarResumen(forzar = false) {
    const ahora = performance.now();
    if (!forzar && ahora - ultimaLeyenda < 600) return;
    ultimaLeyenda = ahora;
    const cuenta = new Array(7).fill(0); let vis = 0;
    for (let i = 0; i < visible.length; i++) { if (visible[i]) vis++; if (pasa(i, true)) cuenta[E.flota.est[i]]++; }
    ESTADOS.forEach((e, k) => { items[e].textContent = fmtNum(cuenta[k]); });
    window.__fleet.nVisibles = vis;
    resumen.textContent = `${fmtNum(vis)} de ${fmtNum(marcadores.length)} vehículos visibles`;
  }

  // ---------------------------------------------------------------- repintado por deltas (rAF)
  let pendientes = new Set(); let completo = false;
  const repintar = enFrame(() => {
    if (!activo || !marcadores.length) return;
    if (completo) { completo = false; pendientes.clear(); aplicarFiltros(); }
    else { for (const i of pendientes) pintarUno(i); pendientes.clear(); pintarResumen(); }
    moverSeleccion(); capaMini?.pedir();
  });
  function actualizarRumbo(indices) {
    const fl = E.flota;
    if (!lonPrev || lonPrev.length !== fl.n) { lonPrev = Float64Array.from(fl.lon); rumbo = new Uint8Array(fl.n); return; }
    const uno = (i) => { const dx = fl.lon[i] - lonPrev[i]; if (Math.abs(dx) > 1e-6) rumbo[i] = dx < 0 ? 1 : 0; lonPrev[i] = fl.lon[i]; };
    if (indices) for (let j = 0; j < indices.length; j++) uno(indices[j]); else for (let i = 0; i < fl.n; i++) uno(i);
  }
  E.on('trama', (t) => {
    if (!mapa) return;
    if (t.tipo === 'completa' && marcadores.length && firmar() !== firmaFlota) reiniciarMarcadores();
    if (capaMini && marcadores.length) { actualizarRumbo(t.cambios); capaMini.actualizarPosiciones(t.cambios); }
    if (t.tipo === 'completa') {
      if (!marcadores.length) { if (activo) construirMarcadores(); } else { completo = true; sucio = true; if (activo) repintar(); }
      return;
    }
    if (!marcadores.length) return;
    if (!activo) { sucio = true; return; }
    for (const i of t.cambios) pendientes.add(i);
    repintar();
  });

  // ---------------------------------------------------------------- selección y ficha
  function seleccionar(i, abrir) {
    selId = E.flota.ids[i];
    if (!seleccion) seleccion = L.circleMarker([0, 0], { renderer: canvasPuntos, radius: 12, weight: 3, color: '#ffcc00', fill: false, interactive: false });
    seleccion.setLatLng([E.flota.lat[i], E.flota.lon[i]]);
    if (!mapa.hasLayer(seleccion)) seleccion.addTo(mapa);
    seleccion.bringToFront(); seleccion.setStyle({ opacity: modoMini ? 0 : 1 });
    capaMini?.pedir();
    if (abrir) abrirFicha(selId);
  }
  function moverSeleccion() {
    if (selId === null || !seleccion) return;
    const i = E.flota.indice.get(selId); if (i === undefined) return;
    seleccion.setLatLng([E.flota.lat[i], E.flota.lon[i]]);
  }
  E.on('ficha', (id) => { if (id === null && seleccion && mapa) { mapa.removeLayer(seleccion); selId = null; capaMini?.pedir(); } else if (id !== null) { const i = E.flota.indice.get(id); if (i !== undefined && mapa) seleccionar(i, false); } });
  function buscarYAbrir() {
    const t = buscar.value.trim().toLowerCase(); if (!t || !estaticos) return;
    const i = estaticos.matr.findIndex((m) => m.toLowerCase() === t || m.toLowerCase().includes(t));
    if (i < 0) { toast('No se encontró ninguna matrícula con ese texto', 'aviso'); return; }
    mapa.setView([E.flota.lat[i], E.flota.lon[i]], Math.max(mapa.getZoom(), 13));
    seleccionar(i, true);
  }

  // ---------------------------------------------------------------- eventos de escenario
  function alternarEventos() {
    const abrir = panelEventos.hidden;
    panelEventos.hidden = !abrir; btnEv.setAttribute('aria-expanded', String(abrir));
    if (abrir) { construirPanelEventos(); }
  }
  async function construirPanelEventos() {
    const num = (id, etq, val, min = '0', step = '1') => h('div', { class: 'campo' }, h('label', { for: id }, etq), h('input', { type: 'number', id, value: val, min, step }));
    const form = (titulo, desc, campos, btn, accion) => h('section', { class: 'tarjeta' }, h('h3', {}, titulo), h('p', { class: 'muted' }, desc),
      h('div', { class: 'rejilla-form' }, campos), h('button', { type: 'button', class: 'btn btn-primario btn-peq', style: { marginTop: '0.5rem' }, onclick: async (ev) => {
        ev.currentTarget.disabled = true; try { await accion(); await refrescarActivos(); } catch { /* toast */ } finally { ev.currentTarget.disabled = false; }
      } }, btn));
    const activos = h('ul', { class: 'lista-ev', id: 'ev-activos' });
    panelEventos.replaceChildren(
      h('div', { class: 'barra' }, h('h2', {}, 'Eventos de escenario'), h('div', { class: 'barra-sep' }), h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Cerrar panel de eventos', onclick: alternarEventos }, '✕')),
      form('Ola de calor', 'Eleva la temperatura ambiente: más sobrecalentamientos y baterías de 12 V degradadas.', [num('ev-oc-d', 'Incremento (ºC)', '10', '1', '0.5'), num('ev-oc-n', 'Duración (días)', '3', '0.5', '0.5')], 'Activar ola de calor',
        async () => { await api.evento('ola_calor', { delta: Number($('#ev-oc-d').value), dias: Number($('#ev-oc-n').value) }); toast('Ola de calor activada', 'ok'); }),
      form('Pico de demanda turística', 'Más alquileres simultáneos: baja la disponibilidad.', [num('ev-pd-p', 'Incremento (%)', '25', '1'), num('ev-pd-n', 'Duración (días)', '5', '0.5', '0.5')], 'Activar pico de demanda',
        async () => { await api.evento('pico_demanda', { pct: Number($('#ev-pd-p').value), dias: Number($('#ev-pd-n').value) }); toast('Pico de demanda activado', 'ok'); }),
      form('Retraso de ferry y recambios', 'Suma días a los plazos de traspasos y pedidos.', [num('ev-rs-d', 'Retraso (días)', '5', '1'), num('ev-rs-n', 'Duración (días)', '15', '1')], 'Activar retraso',
        async () => { await api.evento('retraso_suministro', { dias: Number($('#ev-rs-d').value), duracion_dias: Number($('#ev-rs-n').value) }); toast('Retraso de suministro activado', 'ok'); }),
      form('Lote defectuoso', 'Un lote de recambio defectuoso provoca DTC y averías en varios vehículos de un mismo modelo.', [num('ev-ld-n', 'Vehículos afectados', '40', '1'), num('ev-ld-d', 'Duración (días)', '10', '1')], 'Activar lote defectuoso',
        async () => { const r = await api.evento('lote_defectuoso', { n: Number($('#ev-ld-n').value), dias: Number($('#ev-ld-d').value) }); toast(`Lote defectuoso: ${r.vehiculos?.length ?? '?'} vehículos afectados`, 'ok'); }),
      h('section', { class: 'tarjeta' }, h('h3', {}, 'Eventos activos'), activos));
    await refrescarActivos();
  }
  async function refrescarActivos() {
    const ul = $('#ev-activos'); if (!ul) return;
    try {
      const s = await api.estado();
      vaciar(ul, ...(s.eventos_activos.length ? s.eventos_activos.map((e) => h('li', {}, h('strong', {}, e.tipo.replace(/_/g, ' ')), ` hasta ${e.fin}`)) : [h('li', { class: 'muted' }, 'Sin eventos activos.')]));
    } catch { /* silencioso */ }
  }

  // ---------------------------------------------------------------- ciclo de vida
  const temporizador = setInterval(() => { if (activo && marcadores.length) cargarEstaticos(); }, 60000);
  E.on('tema', () => restilar());
  E.on('sim', () => { if (activo && !panelEventos.hidden && E.sim.k && E.sim.k.ev !== window.__fleet._evPrev) { window.__fleet._evPrev = E.sim.k.ev; refrescarActivos(); } });
  return {
    activar() {
      activo = true;
      if (!mapa) crearMapa();
      requestAnimationFrame(() => {
        mapa.invalidateSize();
        if (porEncuadrar) encuadrar();
        if (!marcadores.length) construirMarcadores();
        else if (sucio) { sucio = false; aplicarFiltros(); }
      });
    },
    desactivar() { activo = false; },
    destruir() { clearInterval(temporizador); mapa?.remove(); },
  };
}

// Vista 5: Calendario Gantt (bahías), Recambios/Traslados (ferry vs península) y Preventivo (semáforo de flota).
import { api } from '../api.js';
import { marcar } from '../tutorial.js';
import * as E from '../estado.js';
import {
  h, vaciar, fmtNum, fmtEur, fmtFecha, fmtPct, selector, opciones, toast, modal, confirmar, debounce, sumarDias, fechaISO,
  ISLAS, NOMBRE_ISLA, COLOR_TIPO, COLOR_PRIORIDAD, TIPOS_OT, PRIORIDADES, chipEstado, chipSemaforo, cabeceraVista, icono, estadoVacio,
} from '../util.js';
import { abrirOT } from '../componentes/otmodal.js';
import { abrirFicha } from '../componentes/ficha.js';

const parseF = (s) => new Date(s.replace(' ', 'T'));
const pad = (n) => String(n).padStart(2, '0');
const fmtF = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

export async function montar(el) {
  let pestana = 'gantt';
  const paneles = {};
  const tabs = h('div', { class: 'pestanas', role: 'tablist', 'aria-label': 'Secciones de planificación' });
  const defs = [['gantt', 'Calendario Gantt'], ['recambios', 'Recambios y traslados'], ['preventivo', 'Preventivo']];
  const cargadores = {};
  for (const [k, t] of defs) {
    const b = h('button', { type: 'button', role: 'tab', class: 'pestana', id: `tab-${k}`, 'aria-selected': String(k === pestana), 'aria-controls': `panel-${k}`, onclick: () => ir(k) }, t);
    tabs.append(b);
    paneles[k] = h('div', { id: `panel-${k}`, role: 'tabpanel', 'aria-labelledby': `tab-${k}`, style: { display: k === pestana ? 'flex' : 'none', flexDirection: 'column', flex: '1', minHeight: 0, gap: '0.5rem' } });
  }
  const AYUDA = 'Use las pestañas para cambiar de herramienta. En «Calendario Gantt» cada barra es una OT en su bahía: arrástrela para reprogramarla (se avisa si hay solape u overbooking). «Recambios y traslados» compara traer la pieza en ferry o pedirla a la península, y «Preventivo» muestra qué vehículos tienen revisión o ITV próxima.';
  el.append(cabeceraVista('Planificación', AYUDA), tabs, ...Object.values(paneles));
  function ir(k) {
    pestana = k;
    tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.id === `tab-${k}`)));
    for (const [id, p] of Object.entries(paneles)) p.style.display = id === k ? 'flex' : 'none';
    cargadores[k]?.();
    if (location.hash.startsWith('#/planificacion')) marcar(k);
  }
  // «#/planificacion/recambios» abre directamente esa pestaña
  const pestanaDelHash = () => { const k = location.hash.split('/')[2]; return paneles[k] ? k : null; };

  // ================================================================ GANTT
  const g = { isla: E.flota.islas.includes('TF') ? 'TF' : E.flota.islas[0], sedeId: '', auto: true, vista: 'semana', desde: E.sim.fecha && E.sim.fecha !== '—' ? E.sim.fecha.slice(0, 10) : '2026-12-15', colorPor: 'tipo', datos: null, sedes: [] };
  const caja = h('div', { class: 'gantt-caja', tabindex: 0, role: 'region', 'aria-label': 'Calendario Gantt de bahías' });
  const infoG = h('span', { role: 'status', class: 'muted' });
  const leyG = h('div', { class: 'leyenda-linea' });
  const selSede = h('select', { id: 'g-sede' });
  const inpDesde = h('input', { type: 'date', id: 'g-desde', value: g.desde });
  const selVista = h('select', { id: 'g-vista' }, [['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']].map(([v, t]) => h('option', { value: v, selected: v === g.vista }, t)));
  const selColor = h('select', { id: 'g-color' }, [['tipo', 'Tipo de OT'], ['prioridad', 'Prioridad']].map(([v, t]) => h('option', { value: v }, t)));
  const selIslaG = selector('g-isla', 'Isla', ISLAS, { vacio: null, valor: g.isla, onchange: async (ev) => { g.isla = ev.target.value; g.sedeId = ''; g.auto = true; await cargarSedes(); cargarGantt(); } });
  const sh = (de) => { const d = g.vista === 'dia' ? 1 : g.vista === 'semana' ? 7 : 30; g.desde = sumarDias(g.desde, de * d); inpDesde.value = g.desde; cargarGantt(); };
  paneles.gantt.append(
    h('div', { class: 'barra' }, selIslaG,
      h('div', { class: 'campo' }, h('label', { for: 'g-sede' }, 'Sede / taller'), selSede),
      h('div', { class: 'campo' }, h('label', { for: 'g-vista' }, 'Vista'), selVista),
      h('div', { class: 'campo' }, h('label', { for: 'g-desde' }, 'Desde'), inpDesde),
      h('div', { class: 'campo' }, h('label', { for: 'g-color' }, 'Color por'), selColor),
      h('div', { class: 'campo-linea' }, h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Periodo anterior', onclick: () => sh(-1) }, '‹'),
        h('button', { type: 'button', class: 'btn btn-peq', onclick: () => { g.desde = E.sim.fecha.slice(0, 10); inpDesde.value = g.desde; cargarGantt(); } }, 'Hoy'),
        h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': 'Periodo siguiente', onclick: () => sh(1) }, '›')),
      h('div', { class: 'barra-sep' }),
      h('button', { type: 'button', class: 'btn btn-primario', id: 'btn-planificar', onclick: dialogoPlanificar }, 'Planificar preventivas'),
      h('button', { type: 'button', class: 'btn', onclick: () => cargarGantt() }, 'Actualizar')),
    leyG, infoG, caja);
  selVista.addEventListener('change', () => { g.vista = selVista.value; cargarGantt(); });
  selColor.addEventListener('change', () => { g.colorPor = selColor.value; pintarGantt(); });
  selSede.addEventListener('change', () => { g.sedeId = selSede.value; cargarGantt(); });
  inpDesde.addEventListener('change', () => { if (inpDesde.value) { g.desde = inpDesde.value; cargarGantt(); } });

  async function cargarSedes() {
    try { g.sedes = (await api.sedes({ isla: g.isla })).filter((s) => s.es_taller); } catch { g.sedes = []; }
    opciones(selSede, g.sedes.map((s) => [s.id, `${s.codigo} · ${s.nombre} (${s.bahias} bahías)`]), { vacio: 'Todas las sedes de la isla', valor: g.sedeId });
  }
  let ganttId = 0;
  async function cargarGantt() {
    const id = ++ganttId;
    try {
      const d = await api.gantt({ isla: g.isla, sede_id: g.sedeId, desde: g.desde, vista: g.vista });
      if (id !== ganttId) return;
      if (g.auto && !g.sedeId && d.sedes.length > 1) {
        g.auto = false;
        const mejor = [...d.sedes].sort((a, b) => (b.bahias.reduce((n, x) => n + x.barras.length, 0) + b.sin_bahia.length) - (a.bahias.reduce((n, x) => n + x.barras.length, 0) + a.sin_bahia.length))[0];
        g.sedeId = String(mejor.sede_id); selSede.value = g.sedeId;
        return cargarGantt();
      }
      g.auto = false;
      g.datos = d; pintarGantt();
    } catch { /* toast */ }
  }
  function colorBarra(b) { return g.colorPor === 'tipo' ? COLOR_TIPO[b.tipo] : COLOR_PRIORIDAD[b.prioridad]; }
  function pintarLeyenda() {
    const l = g.colorPor === 'tipo' ? COLOR_TIPO : COLOR_PRIORIDAD;
    vaciar(leyG, ...Object.entries(l).map(([k, c]) => h('span', {}, h('i', { style: { background: c } }), k)),
      h('span', {}, h('i', { style: { background: 'color-mix(in srgb, var(--rojo) 40%, transparent)' } }), 'Día con ocupación > 90 %'),
      h('span', {}, h('i', { style: { background: 'transparent', boxShadow: '0 0 0 2px var(--rojo)' } }), 'OT con solape'),
      h('span', { class: 'muted' }, 'Arrastre las barras para reprogramar (hora y bahía).'));
  }
  function pintarGantt() {
    const d = g.datos; if (!d) return;
    pintarLeyenda();
    const t0 = parseF(d.desde), t1 = parseF(d.hasta), span = t1 - t0;
    const dias = Math.max(1, Math.round(span / 86400000));
    const porHoras = g.vista === 'dia';
    const nCols = porHoras ? 24 : dias;
    // ocupación por fecha (máximo entre sedes mostradas)
    const ocup = {};
    for (const o of d.ocupacion || []) ocup[o.fecha] = Math.max(ocup[o.fecha] || 0, o.ocupacion_pct);
    const hoy = E.sim.fecha.slice(0, 10);
    const cabDias = h('div', { class: 'g-dias' });
    const fondo = [];
    for (let c = 0; c < nCols; c++) {
      const fecha = porHoras ? fechaISO(t0) : fechaISO(new Date(t0.getTime() + c * 86400000 + 43200000));
      const o = ocup[fecha] || 0;
      const clase = !porHoras && o > 90 ? 'alta' : !porHoras && o > 75 ? 'media' : '';
      const dt = new Date(t0.getTime() + c * 86400000 + 43200000);
      const etq = porHoras ? `${pad(c)}h` : (g.vista === 'mes' ? `${dt.getDate()}` : `${['D', 'L', 'M', 'X', 'J', 'V', 'S'][dt.getDay()]} ${dt.getDate()}`);
      cabDias.append(h('div', { class: `g-dia ${clase}`, title: porHoras ? '' : `${fecha}: ocupación máx. ${fmtNum(o, 1)} %` }, etq, !porHoras && g.vista !== 'mes' ? h('div', { class: 'muted', style: { fontSize: '0.68rem' } }, `${fmtNum(o, 0)}%`) : null));
      fondo.push({ clase: `${clase} ${fecha === hoy && !porHoras ? 'hoy' : ''}`, left: (c / nCols) * 100, width: 100 / nCols });
    }
    const raiz = h('div', { class: 'gantt' }, h('div', { class: 'g-cab' }, h('div', { class: 'g-etiq' }, porHoras ? d.desde.slice(0, 10) : 'Bahía'), cabDias));
    const nPistas = [];
    const crearPista = (sedeId, bahia, barras) => {
      const pista = h('div', { class: 'g-pista', dataset: { sede: sedeId, bahia: bahia || '' } }, fondo.map((f) => h('div', { class: `g-fondo ${f.clase}`, style: { left: `${f.left}%`, width: `${f.width}%` } })));
      for (const b of barras) {
        const i = Math.max(parseF(b.inicio), t0), f = Math.min(parseF(b.fin), t1);
        if (f <= t0 || i >= t1) continue;
        const left = ((i - t0) / span) * 100, width = Math.max(0.5, ((f - i) / span) * 100);
        const bar = h('div', { class: `g-barra${b.solape ? ' solape' : ''}`, draggable: true, tabindex: 0, style: { left: `${left}%`, width: `${width}%`, '--c': colorBarra(b) },
          title: `${b.codigo} · ${b.matricula}\n${b.tipo} · ${b.prioridad} · ${b.estado}\n${b.inicio} → ${b.fin} (${b.horas} h)\n${b.descripcion || ''}`, dataset: { ot: b.ot_id },
          'aria-label': `${b.codigo} ${b.matricula} ${b.tipo} ${b.prioridad}` }, `${b.matricula} · ${b.descripcion || b.codigo}`);
        bar.addEventListener('dragstart', (ev) => {
          const r = bar.getBoundingClientRect();
          window.__fleet.gantDrag = { ot: b, offsetX: ev.clientX - r.left, ancho: r.width };
          ev.dataTransfer.setData('text/plain', String(b.ot_id)); ev.dataTransfer.effectAllowed = 'move';
        });
        bar.addEventListener('click', () => abrirOT(b.ot_id, { alCambiar: cargarGantt }));
        bar.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') abrirOT(b.ot_id, { alCambiar: cargarGantt }); });
        pista.append(bar);
      }
      pista.addEventListener('dragover', (ev) => { ev.preventDefault(); pista.classList.add('sobre'); });
      pista.addEventListener('dragleave', () => pista.classList.remove('sobre'));
      pista.addEventListener('drop', (ev) => { ev.preventDefault(); pista.classList.remove('sobre'); soltar(ev, pista, t0, span, bahia); });
      return pista;
    };
    let totalBarras = 0;
    for (const s of d.sedes) {
      raiz.append(h('div', { class: 'g-fila', style: { background: 'var(--panel-2)', fontWeight: 600 } }, h('div', { class: 'g-etiq', style: { flexBasis: 'auto', minWidth: '5.5rem' } }, s.codigo), h('div', { style: { padding: '0.3rem 0.5rem', fontSize: '0.8rem' } }, `${s.nombre} · ${s.apertura}–${s.cierre} · ${s.bahias.length} bahías`)));
      // OTs sin bahía asignada: carriles compactos (empaquetado de intervalos) justo bajo la cabecera de la sede
      const sin = (s.sin_bahia || []).filter((b) => parseF(b.fin) > t0 && parseF(b.inicio) < t1).sort((a, b) => parseF(a.inicio) - parseF(b.inicio));
      const carriles = [];
      for (const b of sin) {
        const fin = parseF(b.fin), ini = parseF(b.inicio);
        let c = carriles.find((x) => x.fin <= ini);
        if (!c) { c = { fin, barras: [] }; carriles.push(c); }
        c.fin = fin; c.barras.push(b); totalBarras++;
      }
      carriles.slice(0, 12).forEach((c) => raiz.append(h('div', { class: 'g-fila' }, h('div', { class: 'g-etiq', title: 'OT sin bahía asignada: arrástrela a una bahía' }, 'Sin bahía'), crearPista(s.sede_id, null, c.barras))));
      for (const b of s.bahias) { totalBarras += b.barras.length; raiz.append(h('div', { class: 'g-fila' }, h('div', { class: 'g-etiq' }, b.bahia), crearPista(s.sede_id, b.bahia, b.barras))); }
    }
    vaciar(caja, raiz);
    const conf = d.conflictos?.length || 0;
    infoG.textContent = `${d.desde.slice(0, 10)} → ${d.hasta.slice(0, 10)} · ${fmtNum(d.n_ots)} OTs · ${totalBarras} barras visibles${conf ? ` · ${conf} conflictos de overbooking/solape` : ' · sin conflictos'}`;
  }
  async function soltar(ev, pista, t0, span, bahiaDestino) {
    const dr = window.__fleet.gantDrag; window.__fleet.gantDrag = null;
    if (!dr) return;
    const r = pista.getBoundingClientRect();
    let x = ev.clientX - dr.offsetX - r.left; x = Math.max(0, Math.min(r.width, x));
    let ini = new Date(t0.getTime() + (x / r.width) * span);
    const paso = g.vista === 'dia' ? 15 : 30;
    ini = new Date(Math.round(ini.getTime() / (paso * 60000)) * paso * 60000);
    const dur = parseF(dr.ot.fin) - parseF(dr.ot.inicio);
    const cuerpo = { ot_id: dr.ot.ot_id, nuevo_inicio: fmtF(ini), nuevo_fin: fmtF(new Date(ini.getTime() + dur)), sede_id: Number(pista.dataset.sede) || undefined };
    if (bahiaDestino) cuerpo.nueva_bahia = bahiaDestino;
    await reprogramar(cuerpo);
  }
  async function reprogramar(cuerpo) {
    try {
      const r = await api.reprogramar(cuerpo);
      if (r.__status === 409) { dialogoConflictos(cuerpo, r); return; }
      toast(r.mensaje || 'OT reprogramada', r.conflictos?.length ? 'aviso' : 'ok');
    } catch { /* toast */ }
    cargarGantt();
  }
  function dialogoConflictos(cuerpo, r) {
    modal({
      titulo: 'Conflictos de overbooking o solape', ancho: '40rem',
      cuerpo: [h('p', {}, r.mensaje || 'El cambio genera conflictos.'),
        h('ul', { class: 'lista-simple' }, (r.conflictos || []).map((c) => h('li', {}, h('strong', {}, c.tipo === 'ocupacion' ? 'Ocupación: ' : 'Solape: '), c.mensaje))),
        h('p', { class: 'muted' }, 'Puede cancelar el movimiento o forzarlo asumiendo el overbooking.')],
      botones: [{ texto: 'Cancelar' }, { texto: 'Forzar reprogramación', clase: 'btn-peligro', accion: async () => {
        try { const r2 = await api.reprogramar({ ...cuerpo, forzar: true }); toast(r2.mensaje || 'OT reprogramada (forzado)', 'aviso'); cargarGantt(); } catch { return false; }
      } }],
    });
  }
  function dialogoPlanificar() {
    const hoy = E.sim.fecha.slice(0, 10);
    const chk = Object.fromEntries(ISLAS.map(([c]) => [c, h('input', { type: 'checkbox', id: `pl-${c}`, checked: E.flota.islas.includes(c) && (c === 'TF' || c === 'GC' || !E.flota.islas.some((x) => x === 'TF' || x === 'GC')) })]));
    const d0 = h('input', { type: 'date', id: 'pl-d0', value: sumarDias(hoy, 1) });
    const d1 = h('input', { type: 'date', id: 'pl-d1', value: sumarDias(hoy, 30) });
    const ocu = h('input', { type: 'number', id: 'pl-ocu', min: '10', max: '100', step: '5', value: '90' });
    const lim = h('input', { type: 'number', id: 'pl-lim', min: '1', max: '5000', value: '60' });
    const res = h('div', { id: 'pl-res' });
    modal({
      titulo: 'Planificar preventivas', ancho: '40rem',
      cuerpo: [h('p', { class: 'muted' }, 'Genera OTs preventivas / pre-ITV para los vehículos Ámbar y Rojo sin superar la ocupación diaria máxima de las bahías.'),
        h('fieldset', { style: { border: '1px solid var(--borde)', borderRadius: 'var(--radio-s)' } }, h('legend', {}, 'Islas'),
          h('div', { class: 'barra' }, ISLAS.map(([c, n]) => h('label', { class: 'campo-linea', for: `pl-${c}` }, chk[c], n)))),
        h('div', { class: 'rejilla-form' }, h('div', { class: 'campo' }, h('label', { for: 'pl-d0' }, 'Fecha desde'), d0), h('div', { class: 'campo' }, h('label', { for: 'pl-d1' }, 'Fecha hasta'), d1),
          h('div', { class: 'campo' }, h('label', { for: 'pl-ocu' }, 'Ocupación máxima diaria (%)'), ocu), h('div', { class: 'campo' }, h('label', { for: 'pl-lim' }, 'Máximo de OTs a generar'), lim)), res],
      botones: [{ texto: 'Cerrar' }, { texto: 'Planificar', clase: 'btn-primario', cierra: false, accion: async (m) => {
        const islas = E.flota.islas.filter((c) => chk[c].checked);
        if (!islas.length) { toast('Seleccione al menos una isla', 'aviso'); return false; }
        try {
          const r = await api.planificar({ isla: islas.join(','), fecha_desde: `${d0.value} 08:00`, fecha_hasta: `${d1.value} 20:00`, max_ocupacion: Number(ocu.value) / 100, limite: Number(lim.value) || undefined });
          vaciar(res, h('div', { class: 'aviso-caja', role: 'status' }, `Se han creado ${r.n_creadas} OTs preventivas · ${r.no_asignadas.length} sin hueco · ocupación máxima alcanzada ${fmtNum(r.ocupacion_maxima_alcanzada_pct, 1)} %.`));
          toast(`${r.n_creadas} OTs preventivas planificadas`, 'ok'); cargarGantt();
        } catch { /* toast */ }
        return false;
      } }],
    });
  }
  cargadores.gantt = async () => { if (!g.sedes.length) await cargarSedes(); cargarGantt(); };

  // ================================================================ RECAMBIOS
  const r = { isla: '', estado: '', criticos: false, texto: '' };
  const tbStock = h('tbody'), tbMov = h('tbody'), tbFerry = h('tbody');
  const resIsla = h('div', { class: 'barra', 'aria-live': 'polite' });
  const compar = h('div', { id: 'comparador' });
  const recarga = debounce(() => cargarRecambios(), 300);
  const txt = h('input', { type: 'search', id: 'r-texto', placeholder: 'Referencia o descripción…', 'aria-label': 'Buscar recambio' });
  txt.addEventListener('input', () => { r.texto = txt.value.trim(); recarga(); });
  const tabla = (cab, cuerpo, aria) => h('div', { class: 'tabla-scroll', style: { maxHeight: '18rem' }, tabindex: 0, role: 'region', 'aria-label': aria }, h('table', {}, h('thead', {}, h('tr', {}, cab.map((c) => h('th', { scope: 'col' }, c)))), cuerpo));
  paneles.recambios.style.overflow = 'auto';
  paneles.recambios.append(
    h('div', { class: 'barra' }, selector('r-isla', 'Isla', ISLAS, { vacio: 'Todas', onchange: (ev) => { r.isla = ev.target.value; cargarRecambios(); } }),
      selector('r-estado', 'Estado de stock', ['OK', 'Bajo mínimo', 'Rotura'], { vacio: 'Todos', onchange: (ev) => { r.estado = ev.target.value; cargarRecambios(); } }),
      h('div', { class: 'campo-linea', style: { paddingBottom: '0.3rem' } }, h('input', { type: 'checkbox', id: 'r-crit', onchange: (ev) => { r.criticos = ev.target.checked; cargarRecambios(); } }), h('label', { for: 'r-crit' }, 'Solo referencias críticas')),
      h('div', { class: 'campo' }, h('label', { for: 'r-texto' }, 'Buscar'), txt)),
    resIsla,
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Stock por isla'), tabla(['Referencia', 'Descripción', 'Isla', 'Stock', 'Mínimo', 'Estado', 'En tránsito', 'OTs esperando', 'Acción'], tbStock, 'Tabla de stock')),
    compar,
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Movimientos en curso y recientes'), tabla(['Fecha', 'Tipo', 'Referencia', 'Origen', 'Destino', 'Cant.', 'Estado', 'Llegada prevista', 'Coste'], tbMov, 'Movimientos de stock')),
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Rutas de ferry'), tabla(['Tipo', 'Origen', 'Destino', 'Naviera', 'Duración', 'Coste', 'Plazo'], tbFerry, 'Rutas de ferry')));
  const chipStock = (e) => h('span', { class: `chip sem-${e === 'OK' ? 'Verde' : e === 'Rotura' ? 'Rojo' : 'Ámbar'}` }, e);
  const orden = { Rotura: 0, 'Bajo mínimo': 1, OK: 2 };
  async function cargarRecambios() {
    try {
      const [s, m] = await Promise.all([api.stock({ isla: r.isla, estado: r.estado, solo_criticos: r.criticos || undefined, texto: r.texto }), api.movimientos({ isla: r.isla })]);
      vaciar(resIsla, ...Object.entries(s.resumen_isla || {}).map(([i, v]) => h('div', { class: 'kpi', style: { minWidth: '9rem' } },
        h('span', { class: 'kpi-t' }, NOMBRE_ISLA[i]), h('span', { class: 'kpi-v', style: { fontSize: '1.1rem' } }, `${v.roturas} roturas`), h('span', { class: 'kpi-s' }, `${v.bajo_minimo} bajo mínimo · ${fmtEur(v.valor_existencias)}`))));
      const filas = [...s.stock].sort((a, b) => orden[a.estado_stock] - orden[b.estado_stock] || a.isla.localeCompare(b.isla)).slice(0, 400);
      vaciar(tbStock);
      if (!filas.length) tbStock.append(h('tr', {}, h('td', { colspan: 9, class: 'vacio' }, 'Sin referencias con esos filtros.')));
      for (const x of filas) {
        tbStock.append(h('tr', {}, h('td', { class: 'mono' }, x.referencia), h('td', {}, x.descripcion, x.critico ? h('small', {}, ' · crítica') : null), h('td', {}, x.isla), h('td', { class: 'num' }, x.stock), h('td', { class: 'num' }, x.stock_minimo),
          h('td', {}, chipStock(x.estado_stock)), h('td', { class: 'num' }, x.en_transito), h('td', { class: 'num' }, x.demanda_ots_pendientes),
          h('td', {}, h('button', { type: 'button', class: 'btn btn-peq', onclick: () => comparar(x) }, 'Comparar suministro'))));
      }
      vaciar(tbMov);
      if (!m.length) tbMov.append(h('tr', {}, h('td', { colspan: 9, class: 'vacio' }, 'Sin movimientos. Ejecute un traspaso o un pedido desde el comparador.')));
      for (const x of m.slice(0, 80)) tbMov.append(h('tr', {}, h('td', {}, fmtFecha(x.fecha)), h('td', {}, x.tipo), h('td', { class: 'mono' }, x.referencia), h('td', {}, x.isla_origen || 'Península'), h('td', {}, x.isla_destino), h('td', { class: 'num' }, x.cantidad),
        h('td', {}, h('span', { class: `chip sem-${x.estado === 'En tránsito' ? 'Ámbar' : 'Verde'}` }, x.estado)), h('td', {}, fmtFecha(x.fecha_llegada_prevista)), h('td', { class: 'num' }, fmtEur(x.coste, 2))));
    } catch { /* toast */ }
    if (!tbFerry.children.length) {
      try {
        const f = await api.ferry();
        for (const x of [...f.interinsulares, ...f.peninsula]) tbFerry.append(h('tr', {}, h('td', {}, x.tipo === 'ferry' ? 'Interinsular' : 'Península'), h('td', {}, `${x.origen} (${x.origen_isla})`), h('td', {}, `${x.destino} (${x.destino_isla})`),
          h('td', {}, x.naviera), h('td', { class: 'num' }, `${fmtNum(x.duracion_h, 1)} h`), h('td', { class: 'num' }, fmtEur(x.coste_traslado_eur)), h('td', { class: 'num' }, x.plazo_dias ? `${x.plazo_dias} d` : '—')));
      } catch { /* toast */ }
    }
  }
  async function comparar(x) {
    const cant = h('input', { type: 'number', id: 'cmp-cant', min: '1', value: String(Math.max(1, (x.stock_minimo || 1) - x.stock || 1)), style: { width: '5rem' } });
    const cuerpo = h('div', { id: 'cmp-res' });
    const recalcular = async () => {
      let c; try { c = await api.comparar({ referencia: x.referencia, isla: x.isla, cantidad: Number(cant.value) || 1 }); } catch { return; }
      const rec = c.recomendacion;
      vaciar(cuerpo,
        h('p', {}, `Stock en destino: ${c.stock_destino} · OTs detenidas: ${c.ots_detenidas?.n ?? 0} (coste de parada ${fmtEur(c.ots_detenidas?.coste_parada_dia, 0)}/día)`),
        c.retraso_activo_dias ? h('p', { class: 'aviso-caja' }, `Retraso de suministro activo: +${c.retraso_activo_dias} días en los plazos.`) : null,
        rec ? h('p', { class: 'aviso-caja', role: 'status' }, h('strong', {}, `Recomendación: ${rec.tipo} (${rec.origen}). `), rec.motivo) : null,
        h('div', { class: 'tabla-scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Opción', 'Viable', 'Plazo', 'Llegada', 'Ferry', 'Suministro', 'Downtime', 'Total', 'Acción'].map((t) => h('th', {}, t)))),
          h('tbody', {}, c.opciones.map((o) => h('tr', { style: rec && rec.tipo === o.tipo && rec.origen === o.origen ? { background: 'var(--acento-suave)' } : null },
            h('td', {}, o.tipo === 'Traspaso' ? `Traspaso desde ${o.origen}` : 'Pedido a la península'),
            h('td', { title: o.motivo_no_viable || '' }, o.viable ? h('span', { class: 'chip sem-Verde' }, 'Sí') : h('span', { class: 'chip sem-Rojo' }, 'No')),
            h('td', { class: 'num' }, `${fmtNum(o.plazo_dias, 1)} d`), h('td', {}, fmtFecha(o.fecha_llegada)), h('td', { class: 'num' }, o.duracion_ferry_h ? `${fmtNum(o.duracion_ferry_h, 1)} h` : '—'),
            h('td', { class: 'num' }, fmtEur(o.coste_suministro, 0)), h('td', { class: 'num' }, fmtEur(o.coste_downtime, 0)), h('td', { class: 'num' }, h('strong', {}, fmtEur(o.coste_total, 0))),
            h('td', {}, o.viable ? h('button', { type: 'button', class: 'btn btn-primario btn-peq', onclick: () => ejecutar(o, x, Number(cant.value) || 1) }, o.tipo === 'Traspaso' ? 'Ejecutar traspaso' : 'Ejecutar pedido')
              : h('small', {}, o.motivo_no_viable || 'No viable'))))))));
    };
    vaciar(compar, h('section', { class: 'tarjeta' }, h('div', { class: 'barra' }, h('h2', {}, `Comparador de suministro: ${x.referencia} en ${NOMBRE_ISLA[x.isla]}`), h('div', { class: 'barra-sep' }),
      h('div', { class: 'campo' }, h('label', { for: 'cmp-cant' }, 'Cantidad'), cant), h('button', { type: 'button', class: 'btn btn-peq', onclick: recalcular }, 'Recalcular'),
      h('button', { type: 'button', class: 'btn btn-peq', onclick: () => vaciar(compar) }, 'Cerrar')), cuerpo));
    await recalcular();
    compar.scrollIntoView({ block: 'nearest' });
  }
  async function ejecutar(o, x, cant) {
    const ok = await confirmar('Confirmar suministro', o.tipo === 'Traspaso'
      ? `Traspasar ${cant} ud. de ${x.referencia} desde ${NOMBRE_ISLA[o.origen]} a ${NOMBRE_ISLA[x.isla]} en ferry (coste ${fmtEur(o.coste_suministro, 0)}, llegada ${fmtFecha(o.fecha_llegada)}).`
      : `Pedir ${cant} ud. de ${x.referencia} a la península para ${NOMBRE_ISLA[x.isla]} (coste ${fmtEur(o.coste_suministro, 0)}, llegada ${fmtFecha(o.fecha_llegada)}).`, { textoOk: o.tipo === 'Traspaso' ? 'Ejecutar traspaso' : 'Ejecutar pedido' });
    if (!ok) return;
    try {
      if (o.tipo === 'Traspaso') await api.traspaso({ referencia: x.referencia, isla_origen: o.origen, isla_destino: x.isla, cantidad: cant });
      else await api.pedido({ referencia: x.referencia, isla_destino: x.isla, cantidad: cant });
      toast('Movimiento registrado y en tránsito', 'ok'); vaciar(compar); cargarRecambios();
    } catch { /* toast */ }
  }
  cargadores.recambios = cargarRecambios;

  // ================================================================ PREVENTIVO
  const p = { isla: '', estado: '', semaforo: '', pagina: 1 };
  const tbPrev = h('tbody'), resPrev = h('div', { class: 'barra', 'aria-live': 'polite' }), infoP = h('span', { role: 'status' }), pagP = h('div', { class: 'paginacion' });
  paneles.preventivo.append(
    h('div', { class: 'barra' }, selector('p-isla', 'Isla', ISLAS, { vacio: 'Todas', onchange: (ev) => { p.isla = ev.target.value; p.pagina = 1; cargarPrev(); } }),
      selector('p-sem', 'Semáforo', ['Verde', 'Ámbar', 'Rojo'], { vacio: 'Todos', onchange: (ev) => { p.semaforo = ev.target.value; p.pagina = 1; cargarPrev(); } }),
      selector('p-est', 'Estado del vehículo', ['Disponible', 'Alquilado', 'En traslado', 'En taller', 'Inmovilizado/Avería', 'En espera de recambio', 'Baja temporal'], { vacio: 'Todos', onchange: (ev) => { p.estado = ev.target.value; p.pagina = 1; cargarPrev(); } }),
      resPrev),
    h('div', { class: 'tabla-scroll', style: { flex: '1' }, tabindex: 0, role: 'region', 'aria-label': 'Semáforo preventivo de la flota' }, h('table', {}, h('thead', {}, h('tr', {}, ['Matrícula', 'Vehículo', 'Isla', 'Estado', 'Km', 'Semáforo', 'Motivos', 'Km restantes', 'Días prev.', 'Días ITV'].map((t) => h('th', { scope: 'col' }, t)))), tbPrev)),
    h('div', { class: 'barra' }, infoP, h('div', { class: 'barra-sep' }), pagP));
  async function cargarPrev() {
    try {
      const d = await api.semaforo({ isla: p.isla, estado: p.estado, semaforo: p.semaforo, pagina: p.pagina, por_pagina: 100 });
      vaciar(resPrev, ...['Verde', 'Ámbar', 'Rojo'].map((s) => h('span', { class: `chip sem-${s}` }, `${s}: ${fmtNum(d.resumen[s])}`)));
      vaciar(tbPrev);
      if (!d.items.length) tbPrev.append(h('tr', {}, h('td', { colspan: 10, class: 'vacio' }, 'Sin vehículos con esos filtros.')));
      for (const v of d.items) tbPrev.append(h('tr', { class: 'clicable', tabindex: 0, onclick: () => abrirFicha(v.vehiculo_id), onkeydown: (ev) => { if (ev.key === 'Enter') abrirFicha(v.vehiculo_id); } },
        h('td', { class: 'mono' }, v.matricula), h('td', {}, `${v.marca} ${v.modelo}`), h('td', {}, v.isla), h('td', {}, chipEstado(v.estado)), h('td', { class: 'num' }, fmtNum(v.km)), h('td', {}, chipSemaforo(v.semaforo)),
        h('td', { class: 'trunc' }, (v.motivos || []).map((m) => m.detalle).join(' · ')), h('td', { class: 'num' }, fmtNum(v.km_restantes_preventivo)), h('td', { class: 'num' }, v.dias_restantes_preventivo ?? '—'), h('td', { class: 'num' }, v.dias_restantes_itv ?? '—')));
      const total = d.total_filtrado, pags = Math.max(1, Math.ceil(total / 100));
      infoP.textContent = `${fmtNum(total)} vehículos · fecha de evaluación ${d.fecha}`;
      vaciar(pagP, h('button', { type: 'button', class: 'btn btn-peq', disabled: p.pagina <= 1, onclick: () => { p.pagina--; cargarPrev(); } }, 'Anterior'), h('span', {}, `Página ${p.pagina} de ${pags}`),
        h('button', { type: 'button', class: 'btn btn-peq', disabled: p.pagina >= pags, onclick: () => { p.pagina++; cargarPrev(); } }, 'Siguiente'));
    } catch { /* toast */ }
  }
  cargadores.preventivo = cargarPrev;

  await cargarSedes();
  await cargarGantt();
  return { activar() { ir(pestanaDelHash() || pestana); }, desactivar() {} };
}

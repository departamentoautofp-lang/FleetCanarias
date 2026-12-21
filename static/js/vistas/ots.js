// Vista 4: Órdenes de trabajo (Kanban con arrastrar y soltar, lista con filtros y modales).
import { api, ApiError } from '../api.js';
import * as E from '../estado.js';
import {
  h, vaciar, fmtNum, fmtFecha, selector, debounce, toast, modal, ISLAS, TIPOS_OT, PRIORIDADES, ESTADOS_OT, COLOR_PRIORIDAD,
  chipTipo, chipPrioridad, chipEstado, icono, cabeceraVista, placa, estadoVacio, esqueleto, filasEsqueleto,
} from '../util.js';
import { abrirOT, nuevaOT } from '../componentes/otmodal.js';

const COLUMNAS = ['Abierta', 'Diagnóstico', 'En espera de recambio', 'En reparación', 'Control calidad', 'Cerrada'];
const TITULO_COL = { Cerrada: 'Cerradas recientes' };
const COLOR_COL = { 'Abierta': 'var(--acento)', 'Diagnóstico': '#0f9aa8', 'En espera de recambio': 'var(--ambar)', 'En reparación': '#e8821a', 'Control calidad': '#7a5cc0', 'Cerrada': 'var(--verde)' };
const AYUDA = 'Cada tarjeta es una orden de trabajo: el color de su borde indica la prioridad. Arrástrela a otra columna para avanzar su estado (el sistema avisa si el paso no es válido) o púlsela para ver el detalle, repuestos e informe. Use «Lista con filtros» para buscar con más detalle.';
// «Hace 3 d» / «Hace 5 h» respecto al reloj simulado.
function abiertaHace(fecha) {
  const ref = E.sim.fecha && E.sim.fecha !== '—' ? new Date(E.sim.fecha.replace(' ', 'T')) : new Date();
  const t = (ref - new Date(String(fecha).replace(' ', 'T'))) / 3600000;
  if (!(t >= 0)) return '';
  return t < 24 ? `hace ${Math.max(1, Math.round(t))} h` : `hace ${Math.round(t / 24)} d`;
}

export async function montar(el) {
  const f = { isla: '', tipo: '', prioridad: '', texto: '' };
  let modo = 'kanban', activo = false, cargaId = 0;
  let pagina = 1, porPagina = 50, orden = '-fecha_apertura', estadoLista = '';
  const kanban = h('div', { class: 'kanban', id: 'kanban', role: 'group', 'aria-label': 'Tablero Kanban de órdenes de trabajo' });
  const lista = h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: 0, gap: '0.5rem' }, hidden: true });
  const tbody = h('tbody'); const info = h('span', { role: 'status' }); const pag = h('div', { class: 'paginacion' });
  const tabKan = h('button', { type: 'button', role: 'tab', class: 'pestana', id: 'tab-kanban', 'aria-selected': 'true', onclick: () => cambiarModo('kanban') }, 'Tablero Kanban');
  const tabLis = h('button', { type: 'button', role: 'tab', class: 'pestana', id: 'tab-lista', 'aria-selected': 'false', onclick: () => cambiarModo('lista') }, 'Lista con filtros');
  const recarga = debounce(() => { pagina = 1; cargar(); }, 300);
  const texto = h('input', { type: 'search', id: 'ot-texto', placeholder: 'Código, matrícula o descripción…', size: 24, 'aria-label': 'Buscar OT' });
  texto.addEventListener('input', () => { f.texto = texto.value.trim(); recarga(); });
  const sel = (id, etq, lst, k, vacio = 'Todos') => selector(id, etq, lst, { vacio, onchange: (ev) => { f[k] = ev.target.value; pagina = 1; cargar(); } });
  const selEstadoLista = selector('ot-estado', 'Estado', ESTADOS_OT, { vacio: 'Todos', onchange: (ev) => { estadoLista = ev.target.value; pagina = 1; cargar(); } });
  selEstadoLista.hidden = true;

  const COLS_LISTA = [['codigo', 'Código'], ['matricula', 'Matrícula'], ['tipo', 'Tipo'], ['prioridad', 'Prioridad'], ['estado', 'Estado'], ['isla', 'Isla'], ['descripcion', 'Descripción'], ['fecha_apertura', 'Apertura'], ['coste', 'Coste €'], ['downtime', 'Downtime h']];
  const ORDENABLES = new Set(['codigo', 'prioridad', 'estado', 'fecha_apertura', 'coste', 'downtime']);
  const thead = h('thead', {}, h('tr', {}, COLS_LISTA.map(([k, t]) => {
    const th = h('th', { scope: 'col', dataset: { col: k } }, t);
    if (ORDENABLES.has(k)) {
      th.setAttribute('aria-sort', 'none'); th.tabIndex = 0;
      const alt = () => { orden = orden === k ? `-${k}` : k; pagina = 1; cargar(); };
      th.addEventListener('click', alt); th.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); alt(); } });
    }
    return th;
  })));

  lista.append(h('div', { class: 'tabla-scroll', style: { flex: '1' }, tabindex: 0, role: 'region', 'aria-label': 'Lista de OTs' }, h('table', {}, h('caption', { class: 'sr-only' }, 'Órdenes de trabajo'), thead, tbody)),
    h('div', { class: 'barra' }, info, h('div', { class: 'barra-sep' }), pag));

  el.append(
    cabeceraVista('Órdenes de trabajo', AYUDA,
      h('button', { type: 'button', class: 'btn btn-primario', id: 'btn-nueva-ot', onclick: () => nuevaOT({ alCrear: () => cargar() }) }, icono('mas_dia'), 'Nueva OT'),
      h('button', { type: 'button', class: 'btn', onclick: () => cargar() }, 'Actualizar')),
    h('div', { class: 'filtros-linea' }, h('div', { class: 'campo' }, h('label', { for: 'ot-texto' }, 'Buscar'), texto),
      sel('ot-isla', 'Isla', ISLAS, 'isla'), sel('ot-tipo', 'Tipo', TIPOS_OT, 'tipo'), sel('ot-prio', 'Prioridad', PRIORIDADES, 'prioridad'), selEstadoLista),
    h('div', { class: 'pestanas', role: 'tablist', 'aria-label': 'Modo de visualización' }, tabKan, tabLis),
    kanban, lista);
  vaciar(kanban, ...COLUMNAS.slice(0, 4).map(() => h('div', { class: 'columna esq-col', 'aria-hidden': 'true' }, esqueleto('50%', '1rem'), esqueleto('100%', '5rem'), esqueleto('100%', '5rem'), esqueleto('100%', '5rem'))));
  filasEsqueleto(tbody, COLS_LISTA.length, 8);

  function cambiarModo(m) {
    modo = m;
    tabKan.setAttribute('aria-selected', String(m === 'kanban')); tabLis.setAttribute('aria-selected', String(m === 'lista'));
    kanban.hidden = m !== 'kanban'; lista.hidden = m !== 'lista'; selEstadoLista.hidden = m !== 'lista';
    cargar();
  }

  function tarjeta(ot) {
    const card = h('article', { class: 'ot-card', draggable: true, tabindex: 0, dataset: { id: ot.id, estado: ot.estado }, style: { '--c': COLOR_PRIORIDAD[ot.prioridad] || '#888' },
      'aria-label': `${ot.codigo}, ${ot.prioridad}, ${ot.estado}` },
      h('div', { class: 'l1' }, placa(ot.matricula), h('span', { class: 'tiempo', title: `Abierta el ${fmtFecha(ot.fecha_apertura)}` }, abiertaHace(ot.fecha_apertura))),
      h('div', { class: 'l2' }, ot.descripcion || `${ot.marca} ${ot.modelo}`),
      ot.sistema ? h('div', { class: 'sistema' }, `${ot.sistema} · ${ot.marca} ${ot.modelo}`) : null,
      h('div', { class: 'l3' }, chipTipo(ot.tipo), chipPrioridad(ot.prioridad), h('span', { class: 'chip', title: 'Isla' }, ot.isla), h('span', { class: 'cod' }, ot.codigo.replace('OT-', ''))));
    card.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('text/plain', String(ot.id)); ev.dataTransfer.effectAllowed = 'move'; card.classList.add('arrastrando'); window.__fleet.arrastrandoOT = ot.id; });
    card.addEventListener('dragend', () => card.classList.remove('arrastrando'));
    card.addEventListener('click', () => abrirOT(ot.id, { alCambiar: () => cargar() }));
    card.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') abrirOT(ot.id, { alCambiar: () => cargar() }); });
    return card;
  }

  async function mover(otId, destino, origen) {
    if (destino === origen) return;
    let horas = null;
    if (destino === 'Cerrada') {
      horas = await pedirHoras(otId);
      if (horas === undefined) return;
    }
    try {
      const r = await api.estadoOT(otId, destino, horas || undefined);
      toast(r.mensaje || `OT movida a «${r.estado}»`, r.forzado ? 'aviso' : 'ok');
    } catch { /* api.js ya muestra el motivo del rechazo (p. ej. transición no válida) */ }
    cargar();
  }
  function pedirHoras(otId) {
    return new Promise((res) => {
      const inp = h('input', { type: 'number', id: 'cierre-horas', min: '0.1', step: '0.1', placeholder: 'Opcional' });
      let hecho = false; const fin = (v) => { if (!hecho) { hecho = true; res(v); } };
      modal({ titulo: 'Cerrar OT', ancho: '26rem', alCerrar: () => fin(undefined),
        cuerpo: h('div', { class: 'campo' }, h('label', { for: 'cierre-horas' }, 'Horas reales de trabajo (vacío = baremo)'), inp),
        botones: [{ texto: 'Cancelar', accion: () => fin(undefined) }, { texto: 'Cerrar OT', clase: 'btn-primario', accion: () => fin(Number(inp.value) || null) }] });
    });
  }

  function pintarKanban(k) {
    vaciar(kanban);
    for (const col of COLUMNAS) {
      const datos = k.columnas[col] || { total: 0, ots: [] };
      const cuerpo = h('div', { class: 'columna-lista', dataset: { estado: col } }, datos.ots.map(tarjeta));
      if (!datos.ots.length) cuerpo.append(estadoVacio('Sin OTs', 'Suelte aquí una tarjeta.', 'ot'));
      const c = h('section', { class: 'columna', dataset: { estado: col }, style: { '--c': COLOR_COL[col] }, 'aria-label': `Columna ${TITULO_COL[col] || col}` },
        h('h3', {}, h('span', {}, TITULO_COL[col] || col), h('span', { class: 'chip contador' }, fmtNum(datos.total))), cuerpo);
      c.addEventListener('dragover', (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; c.classList.add('sobre'); });
      c.addEventListener('dragleave', (ev) => { if (!c.contains(ev.relatedTarget)) c.classList.remove('sobre'); });
      c.addEventListener('drop', (ev) => {
        ev.preventDefault(); c.classList.remove('sobre');
        const id = Number(ev.dataTransfer.getData('text/plain')); if (!id) return;
        const origen = kanban.querySelector(`.ot-card[data-id="${id}"]`)?.dataset.estado;
        mover(id, col, origen);
      });
      kanban.append(c);
    }
  }

  async function cargar() {
    const id = ++cargaId;
    try {
      if (modo === 'kanban') {
        const k = await api.kanban({ isla: f.isla, por_columna: 60 });
        if (id !== cargaId) return;
        // filtros en cliente (el servidor solo filtra por isla)
        const t = f.texto.toLowerCase();
        for (const col of COLUMNAS) {
          const d = k.columnas[col]; if (!d) continue;
          d.ots = d.ots.filter((o) => (!f.tipo || o.tipo === f.tipo) && (!f.prioridad || o.prioridad === f.prioridad)
            && (!t || `${o.codigo} ${o.matricula} ${o.descripcion || ''}`.toLowerCase().includes(t)));
        }
        pintarKanban(k);
      } else {
        const r = await api.ots({ ...f, estado: estadoLista, orden, pagina, por_pagina: porPagina });
        if (id !== cargaId) return;
        vaciar(tbody);
        if (!r.items.length) tbody.append(h('tr', {}, h('td', { colspan: COLS_LISTA.length }, estadoVacio('Ninguna OT coincide', 'Pruebe a cambiar los filtros.', 'buscar'))));
        for (const o of r.items) {
          tbody.append(h('tr', { class: 'clicable', tabindex: 0, onclick: () => abrirOT(o.id, { alCambiar: () => cargar() }), onkeydown: (ev) => { if (ev.key === 'Enter') abrirOT(o.id, { alCambiar: () => cargar() }); } },
            h('td', { class: 'mono' }, o.codigo), h('td', {}, placa(o.matricula)), h('td', {}, chipTipo(o.tipo)), h('td', {}, chipPrioridad(o.prioridad)), h('td', {}, o.estado), h('td', {}, o.isla),
            h('td', { class: 'trunc', title: o.descripcion || '' }, o.descripcion || ''), h('td', {}, fmtFecha(o.fecha_apertura)), h('td', { class: 'num' }, fmtNum(o.coste_total, 2)), h('td', { class: 'num' }, fmtNum(o.downtime_horas, 1))));
        }
        thead.querySelectorAll('th[data-col]').forEach((th) => { if (th.hasAttribute('aria-sort')) { const k = th.dataset.col; th.setAttribute('aria-sort', orden === k ? 'ascending' : orden === `-${k}` ? 'descending' : 'none'); } });
        const desde = r.total ? (r.pagina - 1) * r.por_pagina + 1 : 0, hasta = Math.min(r.total, r.pagina * r.por_pagina);
        info.textContent = `${fmtNum(desde)}–${fmtNum(hasta)} de ${fmtNum(r.total)} OTs`;
        vaciar(pag,
          h('button', { type: 'button', class: 'btn btn-peq', disabled: r.pagina <= 1, onclick: () => { pagina--; cargar(); } }, 'Anterior'),
          h('span', {}, `Página ${fmtNum(r.pagina)} de ${fmtNum(r.paginas)}`),
          h('button', { type: 'button', class: 'btn btn-peq', disabled: r.pagina >= r.paginas, onclick: () => { pagina++; cargar(); } }, 'Siguiente'));
      }
    } catch { /* toast */ }
  }
  await cargar();
  return { activar() { activo = true; cargar(); }, desactivar() { activo = false; } };
}

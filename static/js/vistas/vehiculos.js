// Vista 3: Explorador de vehículos (paginación y ordenación en servidor, filtros combinables, CSV).
import { api } from '../api.js';
import * as E from '../estado.js';
import {
  h, vaciar, fmtNum, selector, debounce, descargar, toast, ISLAS, ESTADOS, MOTORIZACIONES, SEGMENTOS,
  chipEstado, chipSemaforo, barraHealth, NOMBRE_ISLA, icono, cabeceraVista, placa, estadoVacio, filasEsqueleto,
} from '../util.js';
import { abrirFicha } from '../componentes/ficha.js';

const COLUMNAS = [
  ['matricula', 'Matrícula'], ['marca', 'Marca / modelo'], ['segmento', 'Segmento'], ['motorizacion', 'Motorización'], ['isla', 'Isla'],
  ['estado', 'Estado'], ['km', 'Km'], ['health_score', 'Health'], ['semaforo', 'Semáforo'], ['tension_12v', '12 V'], ['desgaste_frenos_pct', 'Frenos %'],
];

export async function montar(el) {
  const f = { texto: '', isla: '', estado: '', motorizacion: '', segmento: '', semaforo: '', health_max: '' };
  let pagina = 1, porPagina = 50, orden = 'matricula', cargaId = 0, activo = false;
  const tbody = h('tbody');
  const info = h('span', { role: 'status' });
  const pag = h('div', { class: 'paginacion' });

  const buscar = h('input', { type: 'search', id: 've-texto', placeholder: 'Buscar por matrícula o VIN…', size: 18, 'aria-label': 'Buscar por matrícula o VIN' });
  const recarga = debounce(() => { pagina = 1; cargar(); }, 300);
  buscar.addEventListener('input', () => { f.texto = buscar.value.trim(); recarga(); });
  const sel = (id, etq, lista, k, vacio = 'Todos') => selector(id, etq, lista, { vacio, onchange: (ev) => { f[k] = ev.target.value; pagina = 1; cargar(); } });
  const health = h('input', { type: 'number', id: 've-health', min: '0', max: '100', step: '5', placeholder: '≤ 100', style: { width: '5.5rem' } });
  health.addEventListener('input', () => { f.health_max = health.value; recarga(); });
  const selPor = h('select', { id: 've-por', 'aria-label': 'Filas por página' }, [25, 50, 100, 200].map((n) => h('option', { value: n, selected: n === porPagina }, `${n} por página`)));
  selPor.addEventListener('change', () => { porPagina = Number(selPor.value); pagina = 1; cargar(); });

  const thead = h('thead', {}, h('tr', {}, COLUMNAS.map(([k, t]) => h('th', { scope: 'col', 'aria-sort': 'none', tabindex: 0, dataset: { col: k }, title: `Ordenar por ${t}` }, t)), h('th', { scope: 'col' }, 'Ficha')));
  const ordenable = (th) => {
    const k = th.dataset.col;
    const alt = () => { orden = orden === k ? `-${k}` : k; pagina = 1; cargar(); };
    th.addEventListener('click', alt);
    th.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); alt(); } });
  };
  thead.querySelectorAll('th[data-col]').forEach(ordenable);
  const pintarOrden = () => thead.querySelectorAll('th[data-col]').forEach((th) => {
    const k = th.dataset.col;
    th.setAttribute('aria-sort', orden === k ? 'ascending' : orden === `-${k}` ? 'descending' : 'none');
  });

  const AYUDA = 'Escriba una matrícula o un VIN para localizar un vehículo; los filtros de la línea de abajo se combinan entre sí. Pulse una fila para abrir la ficha del vehículo y haga clic en el título de una columna para ordenar. «Exportar CSV» descarga lo que está viendo.';
  el.append(
    cabeceraVista('Vehículos', AYUDA, h('button', { type: 'button', class: 'btn btn-primario', id: 've-csv', onclick: exportar }, icono('entregar'), 'Exportar CSV')),
    h('div', { class: 'buscador buscador-grande' }, icono('buscar'), buscar),
    h('div', { class: 'filtros-linea' },
      sel('ve-isla', 'Isla', ISLAS, 'isla'), sel('ve-estado', 'Estado', ESTADOS, 'estado'), sel('ve-motor', 'Motor', MOTORIZACIONES, 'motorizacion'),
      sel('ve-seg', 'Segmento', SEGMENTOS, 'segmento'), sel('ve-sem', 'Semáforo', ['Verde', 'Ámbar', 'Rojo'], 'semaforo'),
      h('div', { class: 'campo' }, h('label', { for: 've-health' }, 'Health máx.'), health),
      h('button', { type: 'button', class: 'btn btn-peq', onclick: limpiar }, 'Limpiar filtros')),
    h('div', { class: 'tabla-scroll tabla-vehiculos', style: { flex: '1' }, tabindex: 0, role: 'region', 'aria-label': 'Tabla de vehículos' }, h('table', {}, h('caption', { class: 'sr-only' }, 'Vehículos de la flota'), thead, tbody)),
    h('div', { class: 'barra' }, info, h('div', { class: 'barra-sep' }), selPor, pag));
  filasEsqueleto(tbody, COLUMNAS.length + 1, 10);

  function consulta(extra = {}) {
    const q = { ...f, orden };
    return { ...q, ...extra };
  }
  async function cargar() {
    const id = ++cargaId;
    pintarOrden();
    let r;
    try { r = await api.vehiculos(consulta({ pagina, por_pagina: porPagina })); } catch { return; }
    if (id !== cargaId) return;
    vaciar(tbody);
    if (!r.items.length) tbody.append(h('tr', {}, h('td', { colspan: COLUMNAS.length + 1 }, estadoVacio('Ningún vehículo coincide', 'Pruebe a quitar algún filtro o pulse «Limpiar filtros».', 'buscar'))));
    for (const v of r.items) {
      tbody.append(h('tr', { class: 'clicable', tabindex: 0, onclick: () => abrirFicha(v.id), onkeydown: (ev) => { if (ev.key === 'Enter') abrirFicha(v.id); } },
        h('td', {}, placa(v.matricula)), h('td', {}, `${v.marca} ${v.modelo}`), h('td', {}, v.segmento), h('td', {}, v.motorizacion), h('td', { title: NOMBRE_ISLA[v.isla] }, v.isla),
        h('td', {}, chipEstado(v.estado)), h('td', { class: 'num' }, fmtNum(v.km)), h('td', {}, barraHealth(v.health_score)), h('td', { title: (v.semaforo_motivos || []).join('\n') }, chipSemaforo(v.semaforo)),
        h('td', { class: 'num' }, fmtNum(v.tension_12v, 2)), h('td', { class: 'num' }, fmtNum(v.desgaste_frenos_pct, 1)),
        h('td', {}, h('button', { type: 'button', class: 'btn btn-peq', 'aria-label': `Abrir ficha de ${v.matricula}`, onclick: (ev) => { ev.stopPropagation(); abrirFicha(v.id); } }, 'Abrir'))));
    }
    const desde = r.total ? (r.pagina - 1) * r.por_pagina + 1 : 0, hasta = Math.min(r.total, r.pagina * r.por_pagina);
    info.textContent = `${fmtNum(desde)}–${fmtNum(hasta)} de ${fmtNum(r.total)} vehículos`;
    vaciar(pag,
      h('button', { type: 'button', class: 'btn btn-peq', disabled: r.pagina <= 1, onclick: () => { pagina = 1; cargar(); }, 'aria-label': 'Primera página' }, '«'),
      h('button', { type: 'button', class: 'btn btn-peq', disabled: r.pagina <= 1, onclick: () => { pagina--; cargar(); } }, 'Anterior'),
      h('span', {}, `Página ${fmtNum(r.pagina)} de ${fmtNum(r.paginas)}`),
      h('button', { type: 'button', class: 'btn btn-peq', disabled: r.pagina >= r.paginas, onclick: () => { pagina++; cargar(); } }, 'Siguiente'),
      h('button', { type: 'button', class: 'btn btn-peq', disabled: r.pagina >= r.paginas, onclick: () => { pagina = r.paginas; cargar(); }, 'aria-label': 'Última página' }, '»'));
  }
  function limpiar() {
    for (const k of Object.keys(f)) f[k] = '';
    el.querySelectorAll('select:not(#ve-por)').forEach((s) => { s.value = ''; });
    buscar.value = ''; health.value = ''; pagina = 1; cargar();
  }
  function exportar() {
    descargar(api.urlCsv(consulta()));
    toast('Descargando CSV con los filtros y la ordenación actuales…', 'ok', 3000);
  }
  await cargar();
  return { activar() { activo = true; cargar(); }, desactivar() { activo = false; } };
}

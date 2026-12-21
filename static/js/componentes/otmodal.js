// Modal de detalle y de creación de órdenes de trabajo (con recambios, residuos RA5, sustituto y cierre).
import { api } from '../api.js';
import {
  h, vaciar, fmtNum, fmtEur, fmtFecha, chipEstado, chipPrioridad, chipTipo, modal, toast, debounce, opciones,
  TIPOS_OT, PRIORIDADES, TIPOS_RESIDUO, ESTADOS_OT, NOMBRE_ISLA,
} from '../util.js';

// ------------------------------------------------------------------ bloque de residuos reutilizable
function filaResidualFormulario(onQuitar) {
  const tipo = h('select', { 'aria-label': 'Tipo de residuo' });
  opciones(tipo, Object.keys(TIPOS_RESIDUO));
  const ler = h('input', { type: 'text', 'aria-label': 'Código LER', size: 10 });
  const cant = h('input', { type: 'number', min: '0.01', step: '0.01', value: '1', 'aria-label': 'Cantidad', style: { width: '5.5rem' } });
  const uni = h('input', { type: 'text', 'aria-label': 'Unidad', size: 4 });
  const gestor = h('input', { type: 'text', 'aria-label': 'Gestor autorizado', placeholder: 'Gestor autorizado (opcional)' });
  const pel = h('input', { type: 'checkbox', 'aria-label': 'Residuo peligroso' });
  const aplicar = () => { const [l, u, p] = TIPOS_RESIDUO[tipo.value]; ler.value = l; uni.value = u; pel.checked = p; };
  tipo.addEventListener('change', aplicar); aplicar();
  const fila = h('div', { class: 'barra', style: { alignItems: 'center' } }, tipo, ler, cant, uni, gestor,
    h('label', { class: 'campo-linea' }, pel, 'Peligroso'),
    onQuitar ? h('button', { type: 'button', class: 'btn btn-peq', onclick: () => onQuitar(fila) }, 'Quitar') : null);
  fila.leer = () => ({
    tipo_residuo: tipo.value, codigo_ler: ler.value.trim() || null, cantidad: Number(cant.value), unidad: uni.value.trim() || null,
    gestor_autorizado: gestor.value.trim() || null, peligroso: pel.checked,
  });
  return fila;
}

// ------------------------------------------------------------------ selector de recambios con stock de la isla
async function cargarStock(isla) {
  try { return (await api.stock({ isla })).stock || []; } catch { return []; }
}
function selectorRecambio(stock) {
  const sel = h('select', { 'aria-label': 'Recambio del catálogo' });
  sel.append(h('option', { value: '' }, '— Seleccione un recambio —'));
  for (const s of stock) sel.append(h('option', { value: s.referencia }, `${s.referencia} · ${s.descripcion} (stock ${s.stock} · ${s.estado_stock})`));
  return sel;
}

// ------------------------------------------------------------------ creación
export async function nuevaOT({ vehiculo = null, alCrear } = {}) {
  let veh = vehiculo;
  const estadoForm = { recambios: [] };
  const resultadosVeh = h('select', { id: 'not-veh', size: 1, 'aria-label': 'Vehículo' });
  const buscar = h('input', { type: 'search', id: 'not-buscar', placeholder: 'Matrícula o VIN…', 'aria-label': 'Buscar vehículo por matrícula o VIN' });
  const tipo = h('select', { id: 'not-tipo' }); opciones(tipo, TIPOS_OT, { valor: 'Correctivo' });
  const prio = h('select', { id: 'not-prio' }); opciones(prio, PRIORIDADES, { valor: 'Media' });
  const cat = h('select', { id: 'not-cat' });
  const sistema = h('input', { id: 'not-sis', type: 'text' });
  const dtc = h('input', { id: 'not-dtc', type: 'text', placeholder: 'P0300…' });
  const desc = h('textarea', { id: 'not-desc', rows: 2 });
  const sust = h('input', { id: 'not-sust', type: 'checkbox' });
  const selRec = h('select', { 'aria-label': 'Recambio del catálogo' });
  const cantRec = h('input', { type: 'number', min: '1', value: '1', 'aria-label': 'Cantidad de recambio', style: { width: '4.5rem' } });
  const listaRec = h('ul', { class: 'lista-simple' });
  const filasRes = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.4rem' } });
  let catalogo = [];

  const cargarCat = async () => {
    try { catalogo = await api.catalogoMant({ tipo: tipo.value }); } catch { catalogo = []; }
    cat.replaceChildren(h('option', { value: '' }, '— Sin catálogo (baremo libre) —'),
      ...catalogo.map((c) => h('option', { value: c.codigo }, `${c.codigo} · ${c.descripcion} (${c.baremo_horas} h)`)));
  };
  tipo.addEventListener('change', cargarCat);
  cat.addEventListener('change', () => {
    const c = catalogo.find((x) => x.codigo === cat.value);
    if (c) { sistema.value = c.sistema || sistema.value; if (!desc.value.trim()) desc.value = c.descripcion; }
  });
  const pintarRec = () => {
    vaciar(listaRec, ...estadoForm.recambios.map((r, i) => h('li', {}, `${r.referencia} × ${r.cantidad} `,
      h('button', { type: 'button', class: 'btn btn-peq', onclick: () => { estadoForm.recambios.splice(i, 1); pintarRec(); } }, 'Quitar'))));
    if (!estadoForm.recambios.length) listaRec.append(h('li', { class: 'muted' }, 'Sin recambios seleccionados.'));
  };
  pintarRec();
  const alElegirVeh = async () => {
    const id = Number(resultadosVeh.value);
    const v = resultadosVeh._lista?.find((x) => x.id === id);
    if (v) { veh = v; await cargarStockVeh(); }
  };
  async function cargarStockVeh() {
    if (!veh) return;
    const st = await cargarStock(veh.isla);
    selRec.replaceChildren(...selectorRecambio(st).children);
  }
  const buscarVeh = debounce(async () => {
    if (buscar.value.trim().length < 2) return;
    try {
      const r = await api.vehiculos({ texto: buscar.value.trim(), por_pagina: 25 });
      resultadosVeh._lista = r.items;
      resultadosVeh.replaceChildren(...r.items.map((v) => h('option', { value: v.id }, `${v.matricula} · ${v.marca} ${v.modelo} (${v.isla}, ${v.estado})`)));
      if (r.items.length) { resultadosVeh.value = r.items[0].id; await alElegirVeh(); }
    } catch { /* toast */ }
  }, 350);
  buscar.addEventListener('input', buscarVeh);
  resultadosVeh.addEventListener('change', alElegirVeh);

  const bloqueVeh = veh
    ? h('p', {}, h('strong', {}, `${veh.matricula}`), ` · ${veh.marca} ${veh.modelo} · ${NOMBRE_ISLA[veh.isla] || veh.isla}`)
    : h('div', { class: 'rejilla-form' }, h('div', { class: 'campo' }, h('label', { for: 'not-buscar' }, 'Buscar vehículo'), buscar),
      h('div', { class: 'campo' }, h('label', { for: 'not-veh' }, 'Vehículo'), resultadosVeh));

  const cuerpo = h('div', { class: 'modal-cuerpo', style: { padding: 0, overflow: 'visible' } },
    bloqueVeh,
    h('div', { class: 'rejilla-form' },
      h('div', { class: 'campo' }, h('label', { for: 'not-tipo' }, 'Tipo'), tipo),
      h('div', { class: 'campo' }, h('label', { for: 'not-prio' }, 'Prioridad'), prio),
      h('div', { class: 'campo ancho' }, h('label', { for: 'not-cat' }, 'Catálogo de mantenimiento (baremo)'), cat),
      h('div', { class: 'campo' }, h('label', { for: 'not-sis' }, 'Sistema'), sistema),
      h('div', { class: 'campo' }, h('label', { for: 'not-dtc' }, 'Código DTC'), dtc),
      h('div', { class: 'campo ancho' }, h('label', { for: 'not-desc' }, 'Descripción'), desc)),
    h('details', {}, h('summary', {}, 'Recambios (catálogo con stock de la isla)'),
      h('div', { class: 'barra', style: { marginTop: '0.5rem' } }, selRec, cantRec,
        h('button', { type: 'button', class: 'btn btn-peq', onclick: () => {
          if (!selRec.value) return toast('Seleccione un recambio', 'aviso', 2500);
          estadoForm.recambios.push({ referencia: selRec.value, cantidad: Math.max(1, Number(cantRec.value) || 1) }); pintarRec();
        } }, 'Añadir')), listaRec),
    h('details', {}, h('summary', {}, 'Residuos generados (RA5, opcional)'),
      h('div', { style: { marginTop: '0.5rem' } }, filasRes,
        h('button', { type: 'button', class: 'btn btn-peq', style: { marginTop: '0.4rem' }, onclick: () => filasRes.append(filaResidualFormulario((f) => f.remove())) }, 'Añadir residuo'))),
    h('div', { class: 'campo-linea' }, sust, h('label', { for: 'not-sust' }, 'Asignar vehículo sustituto de la misma isla')));

  modal({
    titulo: 'Nueva orden de trabajo', cuerpo, ancho: '48rem',
    botones: [{ texto: 'Cancelar' }, {
      texto: 'Crear OT', clase: 'btn-primario',
      accion: async () => {
        if (!veh) { toast('Seleccione un vehículo', 'aviso'); return false; }
        const residuos = [...filasRes.children].map((f) => f.leer());
        const cuerpoReq = {
          vehiculo_id: veh.id, tipo: tipo.value, prioridad: prio.value, descripcion: desc.value.trim() || null,
          sistema: sistema.value.trim() || null, dtc: dtc.value.trim() || null, codigo_catalogo: cat.value || null,
          recambios: estadoForm.recambios.length ? estadoForm.recambios : null, residuos: residuos.length ? residuos : null,
          sustituto: sust.checked,
        };
        try {
          const ot = await api.crearOT(cuerpoReq);
          toast(`OT ${ot.codigo} creada${ot.aviso_sustituto ? ` (aviso: ${ot.aviso_sustituto})` : ''}`, ot.aviso_sustituto ? 'aviso' : 'ok');
          alCrear?.(ot);
        } catch { return false; }
      },
    }],
  });
  await cargarCat();
  if (veh) await cargarStockVeh();
}

// ------------------------------------------------------------------ detalle
export async function abrirOT(id, { alCambiar } = {}) {
  const m = modal({ titulo: 'Orden de trabajo', cuerpo: h('p', {}, 'Cargando…'), ancho: '54rem' });
  let stockIsla = null;

  async function recargar() {
    let ot;
    try { ot = await api.ot(id); } catch { m.cerrar(); return; }
    m.setTitulo(`${ot.codigo} · ${ot.vehiculo?.matricula || ''}`);
    if (stockIsla === null) stockIsla = await cargarStock(ot.isla);
    pintar(ot);
  }
  const cambio = async (fn, ok) => {
    try { const r = await fn(); if (r && r.mensaje) toast(r.mensaje, r.forzado ? 'aviso' : 'ok'); else if (ok) toast(ok, 'ok', 2500); alCambiar?.(r); await recargar(); } catch { /* toast */ }
  };

  function pintar(ot) {
    const v = ot.vehiculo || {};
    const horas = h('input', { type: 'number', id: 'ot-horas', min: '0.1', step: '0.1', value: ot.horas_reales ?? ot.baremo_horas ?? '', 'aria-label': 'Horas reales' });
    const transiciones = (ot.transiciones_permitidas || []);
    const botonesEstado = transiciones.filter((t) => t !== 'Cerrada').map((t) => h('button', { type: 'button', class: 'btn btn-peq', onclick: () => cambio(() => api.estadoOT(id, t)) }, `Pasar a «${t}»`));
    const cerrada = ot.estado === 'Cerrada';
    const selRec = selectorRecambio(stockIsla || []);
    const cant = h('input', { type: 'number', min: '1', value: '1', 'aria-label': 'Cantidad', style: { width: '4.5rem' } });
    const filasRes = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.4rem' } });
    const cuerpo = [
      h('div', { class: 'barra' }, chipEstado(v.estado || ''), chipTipo(ot.tipo), chipPrioridad(ot.prioridad), h('span', { class: 'chip' }, ot.estado),
        h('span', { class: 'muted' }, `${NOMBRE_ISLA[ot.isla] || ot.isla} · sede ${ot.sede?.codigo || '—'}`)),
      h('dl', { class: 'pares' },
        pr('Vehículo', `${v.matricula} · ${v.marca} ${v.modelo}`), pr('Apertura', fmtFecha(ot.fecha_apertura)), pr('Cierre', fmtFecha(ot.fecha_cierre)),
        pr('Sistema', ot.sistema), pr('DTC', ot.dtc), pr('Bahía', ot.bahia), pr('Mecánico', ot.mecanico),
        pr('Programada', `${fmtFecha(ot.fecha_inicio_programada)} → ${fmtFecha(ot.fecha_fin_programada)}`),
        pr('Baremo / reales', `${fmtNum(ot.baremo_horas, 2)} h / ${ot.horas_reales === null ? '—' : fmtNum(ot.horas_reales, 2) + ' h'}`),
        pr('Downtime', `${fmtNum(ot.downtime_horas, 1)} h`), pr('Coste total', fmtEur(ot.coste_total, 2)),
        pr('Mano de obra / recambios', `${fmtEur(ot.coste_mano_obra, 2)} / ${fmtEur(ot.coste_recambios, 2)}`),
        pr('Grúa / sustitución', `${fmtEur(ot.coste_grua, 2)} / ${fmtEur(ot.coste_sustitucion, 2)}`), pr('Causa raíz', ot.causa_raiz)),
      h('p', {}, h('strong', {}, 'Descripción: '), ot.descripcion || '—'),
      ot.sustituto ? h('p', { class: 'aviso-caja' }, `Vehículo sustituto: ${ot.sustituto.matricula} · ${ot.sustituto.marca} ${ot.sustituto.modelo} (${ot.sustituto.estado})`) : null,
      !cerrada ? h('section', { class: 'bloque' }, h('h3', {}, 'Flujo de la OT'), h('div', { class: 'ficha-acciones' }, ...botonesEstado,
        !ot.sustituto ? h('button', { type: 'button', class: 'btn btn-peq', onclick: () => cambio(() => api.sustitutoOT(id), 'Sustituto asignado') }, 'Asignar sustituto') : null),
        h('p', { class: 'muted' }, `Flujo: ${ESTADOS_OT.join(' → ')}`),
        (transiciones.includes('Cerrada')) ? h('div', { class: 'barra', style: { marginTop: '0.4rem' } },
          h('div', { class: 'campo' }, h('label', { for: 'ot-horas' }, 'Horas reales para el cierre'), horas),
          h('button', { type: 'button', class: 'btn btn-primario', onclick: () => cambio(() => api.cerrarOT(id, Number(horas.value) || null), 'OT cerrada') }, 'Cerrar OT')) : null) : null,
      h('section', { class: 'bloque' }, h('h3', {}, `Recambios (${(ot.recambios || []).length})`),
        (ot.recambios || []).length ? h('ul', { class: 'lista-simple' }, ot.recambios.map((r) => h('li', {}, `${r.referencia} · ${r.descripcion} × ${r.cantidad} · ${fmtEur(r.coste, 2)}`, r.pendiente_consumo ? h('small', {}, ' · pendiente de consumo') : null)))
          : h('p', { class: 'muted' }, 'Sin recambios.'),
        !cerrada ? h('div', { class: 'barra', style: { marginTop: '0.4rem' } }, selRec, cant,
          h('button', { type: 'button', class: 'btn btn-peq', onclick: () => {
            if (!selRec.value) return toast('Seleccione un recambio', 'aviso', 2500);
            cambio(() => api.recambiosOT(id, [{ referencia: selRec.value, cantidad: Math.max(1, Number(cant.value) || 1) }]), 'Recambio añadido');
          } }, 'Añadir recambio')) : null),
      h('section', { class: 'bloque' }, h('h3', {}, `Residuos generados · RA5 (${(ot.residuos || []).length})`),
        (ot.residuos || []).length ? h('div', { class: 'tabla-scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ...['Tipo', 'LER', 'Cantidad', 'Peligroso', 'Gestor autorizado'].map((t) => h('th', {}, t)))),
          h('tbody', {}, ot.residuos.map((r) => h('tr', {}, h('td', {}, r.tipo_residuo), h('td', { class: 'mono' }, r.codigo_ler), h('td', { class: 'num' }, `${fmtNum(r.cantidad, 2)} ${r.unidad || ''}`),
            h('td', {}, r.peligroso ? 'Sí' : 'No'), h('td', {}, r.gestor_autorizado || '—')))))) : h('p', { class: 'muted' }, 'Sin residuos registrados.'),
        h('details', {}, h('summary', {}, 'Registrar residuo'), h('div', { style: { marginTop: '0.4rem' } }, filasRes,
          h('button', { type: 'button', class: 'btn btn-peq', onclick: () => { if (!filasRes.children.length) filasRes.append(filaResidualFormulario()); } }, 'Nuevo residuo'),
          h('button', { type: 'button', class: 'btn btn-primario btn-peq', style: { marginLeft: '0.4rem' }, onclick: async () => {
            const f = filasRes.firstElementChild; if (!f) return toast('Pulse «Nuevo residuo» primero', 'aviso', 2500);
            cambio(() => api.residuoOT(id, f.leer()), 'Residuo registrado');
          } }, 'Guardar residuo')))),
    ];
    m.setCuerpo(...cuerpo);
    m.setBotones([
      { texto: 'Informe imprimible', accion: () => { api.abrirInforme(id); return false; }, cierra: false },
      { texto: 'Cerrar ventana', clase: 'btn-primario' },
    ]);
  }
  await recargar();
}
function pr(t, v) { return h('div', {}, h('dt', {}, t), h('dd', {}, v === null || v === undefined || v === '' ? '—' : v)); }

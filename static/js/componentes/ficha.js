// Ficha lateral de vehículo (global): datos, telemetría viva, DTC, alertas, predictivo, OTs y acciones directas.
import { api } from '../api.js';
import * as E from '../estado.js';
import {
  h, $, vaciar, fmtNum, fmtFecha, fmtPct, chipEstado, chipSemaforo, chipPrioridad, chipTipo, barraHealth, toast, modal, confirmar,
  ISLAS, NOMBRE_ISLA, opciones, selector, placa, medidor, icono, esqueleto,
} from '../util.js';
import { abrirOT, nuevaOT } from './otmodal.js';
import { marcar, marcarAlVer } from '../tutorial.js';

let actual = null;       // id de vehículo abierto
let datos = null;
let refresco = null;
let previoFoco = null;

export function initFicha() {
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && actual && !$('#modales').children.length) cerrarFicha(); });
  E.on('trama', () => {});
}
export function cerrarFicha() {
  actual = null; datos = null; clearInterval(refresco);
  const el = $('#ficha'); el.hidden = true; vaciar(el);
  previoFoco?.focus?.();
  E.emit('ficha', null);
}
export async function abrirFicha(id) {
  const el = $('#ficha');
  if (actual === null) previoFoco = document.activeElement;
  actual = id;
  el.hidden = false;
  vaciar(el, h('div', { class: 'ficha-cab' }, h('div', { class: 'ficha-id' }, h('h2', {}, 'Cargando ficha…'), esqueleto('9rem', '2.2rem'))),
    h('div', { class: 'ficha-esqueleto', 'aria-hidden': 'true' }, esqueleto('100%', '6rem'), esqueleto('100%', '3rem'), esqueleto('100%', '9rem'), esqueleto('100%', '6rem')));
  E.emit('ficha', id);
  await cargar();
  if (datos && actual === id) marcar('ficha');
  clearInterval(refresco);
  refresco = setInterval(() => { if (!document.hidden && E.sim.velocidad !== 'pausa') cargar(true); }, 3000);
}

async function cargar(silencioso = false) {
  const id = actual;
  if (id === null) return;
  try {
    const d = await api.vehiculo(id, { silencioso });
    if (id !== actual) return;
    datos = d;
    pintar();
  } catch (e) {
    if (!silencioso && id === actual) {
      vaciar($('#ficha'), h('div', { class: 'ficha-cab' }, h('div', { class: 'ficha-id' }, h('h2', {}, `Vehículo ${id}`)), h('button', { class: 'btn btn-peq', type: 'button', onclick: cerrarFicha }, 'Cerrar')),
        h('div', { class: 'ficha-cuerpo' }, h('div', { class: 'error-caja' }, e.message)));
    }
  }
}

const par = (t, v) => h('div', {}, h('dt', {}, t), h('dd', {}, v ?? '—'));
const n1 = (v, u = '') => (v === null || v === undefined ? '—' : `${fmtNum(v, 1)}${u}`);

const tele = (ico, etq, val, alerta = false) => h('div', { class: `tele${alerta ? ' alerta' : ''}` }, icono(ico), h('div', {}, h('small', {}, etq), h('strong', {}, val)));

function pintar() {
  const el = $('#ficha');
  const { vehiculo: v, telemetria_viva: t, semaforo: sem, dtc, alertas, ots, alquileres, predictivo: p } = datos;
  const enfoque = el.contains(document.activeElement) ? document.activeElement.id : null;
  const estado = (t && t.estado) || v.estado;
  const cab = h('div', { class: 'ficha-cab' },
    h('div', { class: 'ficha-id' },
      h('h2', { id: 'ficha-titulo', class: 'sr-only' }, `${v.matricula} · ${v.marca} ${v.modelo}`),
      placa(v.matricula, { grande: true }),
      h('div', { class: 'ficha-sub' }, `${v.marca} ${v.modelo} · ${v.anio} · ${v.motorizacion}`),
      h('div', { class: 'etiquetas' }, chipEstado(estado), chipSemaforo(sem.semaforo), h('span', { class: 'chip' }, NOMBRE_ISLA[v.isla] || v.isla),
        t && t.en_ferry ? h('span', { class: 'chip sem-Ámbar' }, 'En ferry') : null)),
    h('button', { class: 'btn btn-peq btn-cerrar', type: 'button', id: 'ficha-cerrar', 'aria-label': 'Cerrar ficha', onclick: cerrarFicha }, icono('cerrar')));
  const cuerpo = h('div', { class: 'ficha-cuerpo' });
  // resumen: medidor de salud + datos clave
  cuerpo.append(h('div', { class: 'ficha-resumen' }, medidor(v.health_score, { etiqueta: 'Health', tam: 88 }),
    h('dl', { class: 'datos' },
      h('div', {}, h('dt', {}, 'Odómetro'), h('dd', {}, `${fmtNum(v.km)} km`)),
      h('div', {}, h('dt', {}, 'Próxima ITV'), h('dd', {}, `${v.fecha_proxima_itv || '—'}${sem.dias_restantes_itv != null ? ` (${sem.dias_restantes_itv} d)` : ''}`)),
      h('div', {}, h('dt', {}, 'Preventivo en'), h('dd', {}, `${fmtNum(sem.km_restantes_preventivo)} km / ${sem.dias_restantes_preventivo ?? '—'} d`)),
      h('div', {}, h('dt', {}, 'Sede'), h('dd', {}, v.sede ? `${v.sede.codigo} · ${v.sede.nombre}` : '—')))));
  // acciones
  const ultOT = (ots || [])[0];
  cuerpo.append(h('div', { class: 'ficha-acciones' },
    h('button', { class: 'btn btn-primario', type: 'button', onclick: () => nuevaOT({ vehiculo: v, alCrear: () => cargar() }) }, icono('ot'), 'Crear OT'),
    h('button', { class: 'btn', type: 'button', onclick: () => accionAveria(v) }, icono('alerta'), 'Inyectar avería'),
    h('button', { class: 'btn', type: 'button', onclick: () => accionTraslado(v) }, icono('barco'), 'Asignar traslado'),
    h('button', { class: 'btn', type: 'button', disabled: !ultOT, title: ultOT ? `Informe de ${ultOT.codigo}` : 'El vehículo no tiene OTs', style: { gridColumn: '1 / -1' }, onclick: () => api.abrirInforme(ultOT.id) }, 'Ver informe')));
  if (sem.motivos?.length) cuerpo.append(h('ul', { class: 'lista-simple' }, sem.motivos.map((m) => h('li', {}, chipSemaforo(m.nivel), ' ', m.detalle))));
  // telemetría viva
  if (t) {
    const caliente = t.temp_refrigerante > 105, bat = t.tension_12v !== null && t.tension_12v < 11.8, tpms = t.presion_tpms !== null && t.presion_tpms < 1.8;
    cuerpo.append(h('section', { class: 'bloque' }, h('h3', {}, 'Telemetría OBD-II / J1939 en vivo'), h('div', { class: 'telemetria' },
      tele('velocidad', 'Velocidad', n1(t.velocidad_kmh, ' km/h')), tele('motor', 'Régimen', `${fmtNum(t.rpm)} rpm`),
      tele('termometro', 'Refrigerante', n1(t.temp_refrigerante, ' ºC'), caliente), tele('bateria', 'Batería 12 V', n1(t.tension_12v, ' V'), bat),
      t.soc === null ? null : tele('rayo', 'SoC', n1(t.soc, ' %')), t.soh === null ? null : tele('rayo', 'SoH', n1(t.soh, ' %')),
      tele('rueda', 'Presión TPMS', n1(t.presion_tpms, ' bar'), tpms), tele('freno', 'Desgaste frenos', n1(t.desgaste_frenos_pct, ' %'), t.desgaste_frenos_pct > 80),
      t.desgaste_embrague_pct === null ? null : tele('llave', 'Desgaste embrague', n1(t.desgaste_embrague_pct, ' %')),
      tele('gota', 'Consumo', n1(t.consumo)), tele('termometro', 'Temp. ambiente', n1(t.temp_ambiente, ' ºC')), tele('pin', 'Posición', `${t.lat}, ${t.lon}`)),
      h('p', { class: 'muted', style: { marginTop: '0.5rem', marginBottom: 0 } }, `VIN `, h('span', { class: 'mono' }, v.vin), ` · ${v.segmento} · ${v.transmision}`)));
  }
  // DTC
  const tituloDtc = h('h3', {}, `Códigos DTC (${dtc.length})`);
  if (dtc.length) marcarAlVer(tituloDtc, 'ficha_dtc');
  cuerpo.append(h('section', { class: 'bloque' }, tituloDtc,
    dtc.length ? h('div', { class: 'etiquetas' }, dtc.slice(0, 12).map((d) => h('span', { class: 'chip dtc', title: `${d.descripcion} · ${d.estado} · ${d.ocurrencias} oc. · ${fmtFecha(d.fecha)}` }, d.codigo))) : h('p', { class: 'muted', style: { margin: 0 } }, 'Sin códigos de avería registrados.'),
    dtc.length ? h('ul', { class: 'lista-simple', style: { marginTop: '0.6rem' } }, dtc.slice(0, 4).map((d) => h('li', {}, h('strong', { class: 'mono' }, d.codigo), ` · ${d.descripcion} `, h('small', {}, `${d.estado} · ${d.ocurrencias} oc.`)))) : null));
  // alertas
  const activas = alertas.filter((a) => !a.atendida);
  cuerpo.append(h('section', { class: 'bloque' }, h('h3', {}, `Alertas SAE (${activas.length} activas)`),
    alertas.length ? h('ul', { class: 'lista-simple' }, alertas.slice(0, 8).map((a) => h('li', {},
      h('span', { class: `chip sem-${a.severidad}` }, a.severidad), ` ${a.tipo}: ${a.mensaje} `, h('small', {}, fmtFecha(a.fecha)),
      a.atendida ? h('small', {}, ' · atendida') : h('button', { class: 'btn btn-peq', type: 'button', style: { marginLeft: '0.4rem' }, onclick: () => atender(a.id) }, 'Atender'))))
      : h('p', { class: 'muted', style: { margin: 0 } }, 'Sin alertas.')));
  // predictivo
  if (p) { const bp = bloquePredictivo(p); cuerpo.append(bp); marcarAlVer(bp.querySelector('h3'), 'predictivo'); }
  // OTs
  cuerpo.append(h('section', { class: 'bloque' }, h('h3', {}, `Órdenes de trabajo (${ots.length})`),
    ots.length ? h('ul', { class: 'lista-simple' }, ots.slice(0, 8).map((o) => h('li', {},
      h('button', { class: 'btn btn-peq', type: 'button', onclick: () => abrirOT(o.id, { alCambiar: () => cargar() }) }, o.codigo), ' ',
      chipTipo(o.tipo), ' ', chipPrioridad(o.prioridad), ' ', h('small', {}, o.estado), h('div', { class: 'muted' }, o.descripcion || ''))))
      : h('p', { class: 'muted', style: { margin: 0 } }, 'Sin OTs.')));
  if (alquileres?.length) cuerpo.append(h('section', { class: 'bloque' }, h('h3', {}, 'Últimos alquileres'),
    h('ul', { class: 'lista-simple' }, alquileres.map((a) => h('li', {}, `${a.fecha_inicio} → ${a.fecha_fin} · ${fmtNum(a.km_recorridos)} km · ${fmtNum(a.importe, 2)} €`)))));
  vaciar(el, cab, cuerpo);
  el.setAttribute('aria-labelledby', 'ficha-titulo');
  const idEl = enfoque && document.getElementById(enfoque);
  if (idEl) idEl.focus(); else if (!el.contains(document.activeElement)) $('#ficha-cerrar')?.focus();
}

function bloquePredictivo(p) {
  const sec = h('section', { class: 'bloque' }, h('h3', {}, 'Mantenimiento predictivo'));
  sec.append(h('dl', { class: 'pares' },
    par('Health Score predictivo', barraHealth(p.health_score)), par('Health Score SAE', n1(p.health_score_sae)),
    par('Prob. fallo a 30 días', fmtPct((p.prob_fallo_30d ?? 0) * 100, 1)), par('Prob. fallo a 3.000 km', fmtPct((p.prob_fallo_3000km ?? 0) * 100, 1))));
  const fs = (p.factores_explicativos || []).slice(0, 5);
  if (fs.length) {
    sec.append(h('h4', { style: { margin: '0.5rem 0 0.3rem' } }, 'Factores explicativos'));
    for (const f of fs) {
      sec.append(h('div', { class: 'factor', title: f.explicacion || '' }, h('span', {}, f.factor), h('strong', {}, fmtPct(f.peso_relativo_pct, 0)),
        h('div', { class: 'barra-f' }, h('i', { style: { width: `${Math.min(100, f.peso_relativo_pct || 0)}%` } }))));
    }
  }
  const c = p.clasificacion_sugerida;
  if (c) {
    const cr = c.coste_riesgo || {};
    sec.append(h('p', { class: 'aviso-caja' }, h('strong', {}, `Clasificación sugerida: ${c.clasificacion}. `), c.justificacion || '',
      cr.coste_actuar_ahora !== undefined ? ` Actuar ahora: ${fmtNum(cr.coste_actuar_ahora, 0)} € · si falla: ${fmtNum(cr.coste_si_falla, 0)} € · ahorro esperado: ${fmtNum(cr.ahorro_esperado, 0)} €.` : ''));
  }
  return sec;
}

async function atender(id) {
  try { await api.atenderAlerta(id); toast('Alerta marcada como atendida', 'ok', 2500); await cargar(); } catch { /* toast */ }
}

async function accionAveria(v) {
  const ok = await confirmar('Inyectar avería', `Se inyectará una avería con DTC en ${v.matricula} y quedará inmovilizado. ¿Continuar?`, { textoOk: 'Inyectar avería', peligro: true });
  if (!ok) return;
  try {
    const r = await api.evento('averia', { vehiculo_id: v.id });
    toast(`Avería inyectada${r.dtc ? ` (${r.dtc})` : ''} en ${v.matricula}`, 'ok');
    await cargar();
  } catch { /* toast */ }
}

function accionTraslado(v) {
  const destinos = ISLAS.filter(([c]) => c !== v.isla && E.flota.islas.includes(c));
  if (!destinos.length) { toast('En esta práctica toda la flota está en una sola isla: no hay traslados.', 'info'); return; }
  const sel = h('select', { id: 'tr-isla' });
  opciones(sel, destinos);
  modal({
    titulo: `Asignar traslado de ${v.matricula}`, ancho: '26rem',
    cuerpo: h('div', { class: 'campo' }, h('label', { for: 'tr-isla' }, `Isla de destino (origen: ${NOMBRE_ISLA[v.isla]})`), sel,
      h('p', { class: 'muted' }, 'El vehículo viajará por carretera hasta el puerto y cruzará en ferry; al llegar quedará disponible en la isla de destino.')),
    botones: [{ texto: 'Cancelar' }, {
      texto: 'Asignar traslado', clase: 'btn-primario',
      accion: async () => {
        try { const r = await api.traslado(v.id, sel.value); toast(`Traslado iniciado hacia ${NOMBRE_ISLA[r.destino] || sel.value}`, 'ok'); await cargar(); } catch { return false; }
      },
    }],
  });
}

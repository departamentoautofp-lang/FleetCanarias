// Vista 1 · Inicio: 4 KPIs grandes con tendencia, indicadores secundarios plegables, "qué requiere atención" y gráficos con conclusión.
import { api } from '../api.js';
import * as E from '../estado.js';
import {
  h, vaciar, fmtNum, fmtEur, fmtPct, selector, ISLAS, ESTADOS, COLOR_ESTADO, COLOR_PRIORIDAD, PRIORIDADES, cssVar, toast,
  icono, esqueleto, estadoVacio, cabeceraVista, placa, chipEstado, NOMBRE_ISLA,
} from '../util.js';
import { abrirFicha } from '../componentes/ficha.js';
import { abrirOT } from '../componentes/otmodal.js';

const NOMBRE_EVENTO = {
  ola_calor: 'Ola de calor', pico_demanda: 'Pico de demanda turística', retraso_suministro: 'Retraso de ferry y recambios',
  lote_defectuoso: 'Lote defectuoso', averia: 'Avería inyectada',
};
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const AYUDA = 'Aquí ve de un vistazo cómo está la flota. Empiece por «Qué requiere atención ahora»: cada fila tiene un botón para abrir directamente el vehículo o la orden de trabajo. Cambie la isla arriba para ver solo una parte de la flota.';

export async function montar(el) {
  let isla = '';
  let kpis = null, series = null;
  let graficos = {};
  let activo = false;
  let basePardos = null;
  const cont = {
    grandes: h('div', { class: 'rejilla-kpi-grandes', 'aria-live': 'polite' }),
    kpi: h('div', { class: 'rejilla-kpi' }),
    ev: h('ul', { class: 'lista-ev' }),
    aten: h('div', { class: 'atencion', id: 'atencion' }),
  };
  vaciar(cont.grandes, ...Array.from({ length: 4 }, () => h('div', { class: 'esq-kpi', 'aria-hidden': 'true' }, esqueleto('45%', '0.8rem'), esqueleto('60%', '2.2rem'), esqueleto('80%', '0.8rem'))));
  vaciar(cont.aten, h('div', { class: 'esq-card' }, esqueleto('50%', '0.9rem'), esqueleto('90%', '0.9rem'), esqueleto('70%', '0.9rem')));
  const canv = Object.fromEntries(['serie', 'estados', 'backlog', 'mix'].map((k) => [k, h('canvas', { role: 'img' })]));
  canv.serie.setAttribute('aria-label', 'Serie mensual de disponibilidad y coste');
  canv.estados.setAttribute('aria-label', 'Distribución de estados de la flota en vivo');
  canv.backlog.setAttribute('aria-label', 'Backlog de OTs por prioridad');
  canv.mix.setAttribute('aria-label', 'Mix de mantenimiento preventivo, predictivo y correctivo');
  const tit = {}, sub = {};
  const caja = (k, t, s) => h('section', { class: 'tarjeta' }, tit[k] = h('h2', { class: 'tarjeta-titulo' }, t), sub[k] = h('small', { class: 'tarjeta-sub' }, s), h('div', { class: 'graf-caja' }, canv[k]));

  const selIsla = selector('panel-isla', 'Isla', ISLAS, { vacio: 'Toda la flota', onchange: (ev) => { isla = ev.target.value; basePardos = null; cargar(); } });
  const rotularTodas = () => { const n = E.flota.islas.length; selIsla.querySelector('option').textContent = `Toda la flota (${n} ${n === 1 ? 'isla' : 'islas'})`; };
  rotularTodas(); E.on('islas', () => { basePardos = null; rotularTodas(); });
  const fechaPeriodo = h('small', { class: 'muted' });
  el.append(
    cabeceraVista('Inicio', AYUDA, selIsla, h('button', { type: 'button', class: 'btn', onclick: () => cargar(true) }, icono('rayo'), 'Actualizar')),
    fechaPeriodo, cont.grandes,
    h('details', { class: 'mas-kpi', id: 'mas-kpi' }, h('summary', {}, 'Ver más indicadores (MTBF, MTTR, stock, baremo…)'), cont.kpi),
    h('div', { class: 'inicio-cuerpo' },
      h('div', { class: 'inicio-aten' },
        h('section', { class: 'tarjeta' }, h('h2', { class: 'tarjeta-titulo' }, 'Qué requiere atención ahora'), h('small', { class: 'tarjeta-sub' }, 'Alertas críticas y órdenes Crítica/AOG sin cerrar'), cont.aten),
        h('section', { class: 'tarjeta', style: { marginTop: '1rem' } }, h('h2', { class: 'tarjeta-titulo' }, 'Eventos de escenario activos'), h('small', { class: 'tarjeta-sub' }, 'Olas de calor, picos de demanda, retrasos…'), cont.ev)),
      h('div', { class: 'inicio-graf rejilla-graf' },
        caja('serie', 'Disponibilidad y coste mensual', 'Últimos 12 meses'), caja('estados', 'Estados de la flota', 'En vivo'),
        caja('backlog', 'OTs pendientes por prioridad', ''), caja('mix', 'Mix de mantenimiento', 'Últimos 30 días'))));

  const kpiG = (titulo, ico, valor, subt, clase, tend) =>
    h('div', { class: `kpi kpi-grande ${clase}` }, h('div', { class: 'kpi-cab' }, h('span', { class: 'kpi-ico' }, icono(ico)), h('span', { class: 'kpi-t' }, titulo)),
      h('span', { class: 'kpi-v' }, valor), tend || null, h('span', { class: 'kpi-s' }, subt));
  const kpi = (titulo, valor, subt, clase = '', extra = null) =>
    h('div', { class: `kpi ${clase}` }, h('span', { class: 'kpi-t' }, titulo), h('span', { class: 'kpi-v' }, valor), subt ? h('span', { class: 'kpi-s' }, subt) : null, extra);
  // tendencia: delta numérico y si subir es bueno o malo
  function tendencia(delta, unidad, subeEsBueno, dec = 1, texto = 'vs mes anterior') {
    if (delta === null || delta === undefined || Number.isNaN(delta)) return null;
    const plano = Math.abs(delta) < Math.pow(10, -dec) / 2;
    const bien = plano ? null : (delta > 0) === subeEsBueno;
    const flecha = plano ? '▬' : delta > 0 ? '▲' : '▼';
    return h('span', { class: `tendencia ${bien === null ? '' : bien ? 'bien' : 'mal'}` }, `${flecha} ${delta > 0 ? '+' : ''}${fmtNum(delta, dec)}${unidad}`, h('span', { style: { fontWeight: 500 } }, texto));
  }
  const mesPrevio = () => { const m = series?.meses || []; return m.length >= 2 ? m[m.length - 2] : null; };

  function pintarKpis() {
    if (!kpis) return;
    const k = kpis, vivo = E.sim.k || k.en_vivo?.total || {};
    const prev = mesPrevio();
    const disp = k.disponibilidad_pct;
    const est = contadoresEstados();
    const total = est.reduce((a, b) => a + b, 0) || 1;
    const parados = (est[3] || 0) + (est[4] || 0) + (est[5] || 0);
    if (basePardos === null) basePardos = parados;
    const pctPar = (parados / total) * 100;
    const escala = (E.flota.n || 5000) / 5000;   // los umbrales de color son proporcionales al tamaño de la flota
    const crit = k.backlog_por_prioridad?.['Crítica/AOG'] || 0, alta = k.backlog_por_prioridad?.Alta || 0;
    vaciar(cont.grandes,
      kpiG('Disponibilidad (30 días)', 'velocidad', fmtPct(disp, 2), `Ahora mismo: ${fmtPct(k.disponibilidad_actual_pct ?? vivo.disp, 2)} · objetivo ≥ 97 %`, disp >= 97 ? 'ok' : disp >= 94 ? 'aviso' : 'error',
        tendencia(prev ? disp - prev.disponibilidad_pct : null, ' pts', true, 2)),
      kpiG('Vehículos parados', 'llave', fmtNum(parados), `${fmtPct(pctPar, 1)} de la flota · ${fmtNum(est[4])} averiados · ${fmtNum(est[5])} esperando recambio · ${fmtNum(est[3])} en taller`, pctPar > 6 ? 'error' : pctPar > 4 ? 'aviso' : 'ok',
        tendencia(parados - basePardos, '', false, 0, 'desde que abrió el panel')),
      kpiG('OTs pendientes', 'ot', fmtNum(k.backlog_total), `${fmtNum(crit)} críticas/AOG · ${fmtNum(alta)} de prioridad alta`, crit >= 50 * escala ? 'error' : crit >= 20 * escala ? 'aviso' : 'ok',
        tendencia(prev ? k.backlog_total - prev.backlog : null, '', false, 0)),
      kpiG('Coste por km', 'euro', `${fmtNum(k.coste_por_km, 4)} €`, `Coste total del periodo: ${fmtEur(k.coste_total)}`, '',
        tendencia(prev ? k.coste_por_km - prev.coste_por_km : null, ' €', false, 4)));
    const chips = (obj, col) => h('div', { class: 'chips' }, Object.entries(obj).map(([n, v]) => h('span', { class: 'chip chip-tinte', style: { '--c': col?.[n] || 'var(--acento)' } }, `${n}: ${fmtNum(v, typeof v === 'number' && v % 1 ? 1 : 0)}${col ? '' : ' %'}`)));
    const inm = k.inmovilizacion_falta_recambio || {};
    vaciar(cont.kpi,
      kpi('MTBF', `${fmtNum(k.mtbf_horas, 0)} h`, `${fmtNum(k.fallos_correctivos)} fallos correctivos`),
      kpi('MTTR', `${fmtNum(k.mttr_horas, 1)} h`, 'Tiempo medio de reparación', k.mttr_horas > 72 ? 'aviso' : ''),
      kpi('Backlog por prioridad', fmtNum(k.backlog_total), 'OTs abiertas', k.backlog_total > 600 * escala ? 'aviso' : '', chips(k.backlog_por_prioridad || {}, COLOR_PRIORIDAD)),
      kpi('Mix de mantenimiento', `${fmtNum(k.mix_mantenimiento_pct?.Preventivo, 1)} % Prev.`, 'Preventivo / Predictivo / Correctivo', '',
        h('div', { class: 'chips' }, ['Preventivo', 'Predictivo', 'Correctivo'].map((t) => h('span', { class: 'chip' }, `${t.slice(0, 4)}. ${fmtNum(k.mix_mantenimiento_pct?.[t], 1)} %`)))),
      kpi('Cumplimiento de baremo', fmtPct(k.cumplimiento_baremo_pct, 1), `${fmtNum(k.ots_cerradas)} OTs cerradas en el periodo`, k.cumplimiento_baremo_pct >= 90 ? 'ok' : 'aviso'),
      kpi('Roturas de stock', fmtNum(k.roturas_stock), `${fmtNum(k.referencias_bajo_minimo)} referencias bajo mínimo · rotación ${fmtNum(k.rotacion_stock_anual, 1)}/año`, k.roturas_stock > 0 ? 'error' : 'ok'),
      kpi('Inmovilización por falta de recambio', `${fmtNum(inm.vehiculos)} veh.`, `${fmtNum(inm.horas, 0)} h acumuladas`, inm.vehiculos > 0 ? 'aviso' : 'ok'),
      kpi('Alertas activas', fmtNum(vivo.alertas), `${fmtNum(vivo.alq)} alquilados · ${fmtNum(vivo.ev)} eventos activos`, vivo.alertas > 1200 * escala ? 'error' : 'aviso'));
    fechaPeriodo.textContent = `Periodo de los KPIs: ${k.periodo.desde.slice(0, 10)} a ${k.periodo.hasta.slice(0, 10)} · ${isla ? NOMBRE_ISLA[isla] : 'toda la flota'} · ${fmtNum(k.vehiculos)} vehículos`;
  }

  // ---- qué requiere atención
  async function cargarAtencion() {
    try {
      const [al, ots] = await Promise.all([
        api.alertas({ activas: true, severidad: 'Crítica', isla, por_pagina: 5 }),
        api.ots({ prioridad: 'Crítica/AOG', isla, orden: '-fecha_apertura', por_pagina: 60 }),
      ]);
      const abiertas = (ots.items || []).filter((o) => o.estado !== 'Cerrada');
      const fila = (color, ttl, txt, btn) => h('div', { class: 'atencion-item', style: { '--c': color } }, h('div', { class: 'a-texto' }, h('strong', {}, ttl), h('span', {}, txt)), btn);
      vaciar(cont.aten,
        h('div', {}, h('h3', {}, `Alertas críticas (${fmtNum(al.total)} activas)`),
          h('div', { class: 'atencion-lista' }, (al.items || []).length ? al.items.map((a) => fila('var(--rojo)', h('span', {}, placa(a.matricula), ` ${a.tipo}`), a.mensaje,
            h('button', { type: 'button', class: 'btn btn-peq btn-primario', onclick: () => abrirFicha(a.vehiculo_id) }, 'Ver ficha')))
            : [estadoVacio('Sin alertas críticas', 'Todo en orden por ahora.', 'entregar')])),
        h('div', {}, h('h3', {}, 'Órdenes Crítica/AOG abiertas'),
          h('div', { class: 'atencion-lista' }, abiertas.length ? abiertas.slice(0, 5).map((o) => fila('var(--rojo)', h('span', {}, placa(o.matricula), ` ${o.codigo.replace('OT-', '')}`), `${o.descripcion || ''} · ${o.estado}`,
            h('button', { type: 'button', class: 'btn btn-peq btn-primario', onclick: () => abrirOT(o.id, { alCambiar: () => cargarAtencion() }) }, 'Abrir OT')))
            : [estadoVacio('Ninguna OT crítica abierta', 'No hay órdenes urgentes pendientes.', 'entregar')])));
    } catch { vaciar(cont.aten, estadoVacio('No se pudo cargar', 'Pulse «Actualizar» para reintentarlo.', 'alerta')); }
  }

  // ---- gráficos
  function opcionesBase() {
    return { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: cssVar('--texto'), boxWidth: 12, font: { family: cssVar('--fuente') } } } } };
  }
  function ejes(extra = {}) {
    const c = cssVar('--texto-2'), g = cssVar('--borde');
    return { x: { ticks: { color: c }, grid: { color: g } }, y: { ticks: { color: c }, grid: { color: g }, beginAtZero: true, ...extra } };
  }
  function destruir() { Object.values(graficos).forEach((g) => g.destroy()); graficos = {}; }
  function titulosConclusion() {
    const m = (series?.meses || []).slice(-12);
    if (m.length >= 2) {
      const a = m[m.length - 1].disponibilidad_pct, b = m[m.length - 2].disponibilidad_pct, d = a - b;
      tit.serie.textContent = Math.abs(d) < 0.05 ? `La disponibilidad se mantiene en el ${fmtNum(a, 1)} %` : `La disponibilidad ${d > 0 ? 'sube' : 'baja'} ${fmtNum(Math.abs(d), 2)} puntos y está en el ${fmtNum(a, 1)} %`;
      sub.serie.textContent = 'Línea: disponibilidad (%) · Barras: coste mensual (€) · últimos 12 meses';
    }
    const est = contadoresEstados(); const total = est.reduce((x, y) => x + y, 0) || 1;
    const par = (est[3] || 0) + (est[4] || 0) + (est[5] || 0);
    tit.estados.textContent = `${fmtNum(((total - par) / total) * 100, 1)} % de la flota está operativa; ${fmtNum(par)} vehículos parados`;
    const bl = kpis?.backlog_por_prioridad || {};
    tit.backlog.textContent = `${fmtNum(bl['Crítica/AOG'] || 0)} OTs críticas y ${fmtNum(bl.Alta || 0)} altas esperan atención`;
    sub.backlog.textContent = `${fmtNum(kpis?.backlog_total || 0)} órdenes abiertas en total`;
    const mx = kpis?.mix_mantenimiento_pct || {};
    tit.mix.textContent = `El correctivo supone el ${fmtNum(mx.Correctivo || 0, 0)} % del trabajo del taller`;
    sub.mix.textContent = `Preventivo ${fmtNum(mx.Preventivo || 0, 0)} % · Predictivo ${fmtNum(mx.Predictivo || 0, 0)} % · cuanto más preventivo, menos averías`;
    sub.estados.textContent = 'Vehículos por estado, en vivo';
  }
  function crearGraficos() {
    if (!window.Chart) { toast('Chart.js no está disponible', 'error'); return; }
    destruir();
    titulosConclusion();
    const nom = (m) => { const [a, mm] = m.split('-'); return `${MESES[Number(mm) - 1]} ${a.slice(2)}`; };
    const meses = (series?.meses || []).slice(-12);
    const c = cssVar('--texto-2'), g = cssVar('--borde');
    graficos.serie = new Chart(canv.serie, {
      data: {
        labels: meses.map((m) => nom(m.mes)),
        datasets: [
          { type: 'line', label: 'Disponibilidad %', data: meses.map((m) => m.disponibilidad_pct), borderColor: '#1d8a4a', backgroundColor: '#1d8a4a', yAxisID: 'y', tension: 0.25, pointRadius: 3, order: 0 },
          { type: 'bar', label: 'Coste total (€)', data: meses.map((m) => m.coste_total), backgroundColor: 'rgba(31,111,196,0.45)', borderRadius: 4, yAxisID: 'y1', order: 1 },
        ],
      },
      options: { ...opcionesBase(), scales: {
        x: { ticks: { color: c }, grid: { color: g } },
        y: { position: 'left', ticks: { color: c }, grid: { color: g }, title: { display: true, text: 'Disponibilidad %', color: c }, suggestedMin: 95, suggestedMax: 100 },
        y1: { position: 'right', ticks: { color: c }, grid: { drawOnChartArea: false }, beginAtZero: true, title: { display: true, text: '€', color: c } },
      } },
    });
    graficos.estados = new Chart(canv.estados, {
      type: 'bar',
      data: { labels: ESTADOS, datasets: [{ label: 'Vehículos', data: contadoresEstados(), backgroundColor: ESTADOS.map((e) => COLOR_ESTADO[e]), borderRadius: 4 }] },
      options: { ...opcionesBase(), indexAxis: 'y', animation: false, plugins: { legend: { display: false } }, scales: ejes() },
    });
    const bl = kpis?.backlog_por_prioridad || {};
    graficos.backlog = new Chart(canv.backlog, {
      type: 'bar',
      data: { labels: PRIORIDADES, datasets: [{ label: 'OTs abiertas', data: PRIORIDADES.map((p) => bl[p] || 0), backgroundColor: PRIORIDADES.map((p) => COLOR_PRIORIDAD[p]), borderRadius: 4 }] },
      options: { ...opcionesBase(), plugins: { legend: { display: false } }, scales: ejes() },
    });
    const mx = kpis?.mix_mantenimiento_pct || {};
    graficos.mix = new Chart(canv.mix, {
      type: 'doughnut',
      data: { labels: ['Preventivo', 'Predictivo', 'Correctivo'], datasets: [{ data: [mx.Preventivo || 0, mx.Predictivo || 0, mx.Correctivo || 0], backgroundColor: ['#2e8b57', '#1f8fb0', '#c4572b'], borderColor: cssVar('--panel'), borderWidth: 2 }] },
      options: { ...opcionesBase(), cutout: '62%', plugins: { legend: { position: 'right', labels: { color: cssVar('--texto'), boxWidth: 12 } }, tooltip: { callbacks: { label: (it) => `${it.label}: ${fmtNum(it.parsed, 1)} %` } } } },
    });
  }
  function contadoresEstados() {
    if (!isla) { const k = E.sim.k; if (k?.est) return k.est; }
    const pi = kpis?.en_vivo?.por_isla;
    if (isla && pi?.[isla]) return pi[isla].estados;
    return kpis?.en_vivo?.total?.est || [0, 0, 0, 0, 0, 0, 0];
  }
  function refrescarEstados() {
    if (!graficos.estados) return;
    graficos.estados.data.datasets[0].data = contadoresEstados();
    graficos.estados.update('none');
    tit.estados.textContent = (() => { const est = contadoresEstados(); const total = est.reduce((x, y) => x + y, 0) || 1; const par = (est[3] || 0) + (est[4] || 0) + (est[5] || 0); return `${fmtNum(((total - par) / total) * 100, 1)} % de la flota está operativa; ${fmtNum(par)} vehículos parados`; })();
  }
  function pintarEventos(lista) {
    vaciar(cont.ev);
    if (!lista?.length) { cont.ev.append(h('li', { class: 'muted', style: { borderLeftColor: 'var(--borde)' } }, 'No hay eventos de escenario activos.')); return; }
    for (const ev of lista) {
      const p = ev.params || {};
      const det = Object.entries(p).map(([k, v]) => `${k}: ${v}`).join(' · ');
      cont.ev.append(h('li', {}, h('strong', {}, NOMBRE_EVENTO[ev.tipo] || ev.tipo), ` desde ${ev.inicio} hasta ${ev.fin}`, det ? ` · ${det}` : ''));
    }
  }

  let cargando = false;
  async function cargar(manual = false) {
    if (cargando) return;
    cargando = true;
    try {
      const q = isla ? { isla } : {};
      const [k, s, st] = await Promise.all([api.kpis(q), api.kpisSeries(q), api.estado()]);
      kpis = k; series = s;
      pintarKpis(); crearGraficos(); pintarEventos(st.eventos_activos);
      await cargarAtencion();
      if (manual) toast('Inicio actualizado', 'ok', 1800);
    } catch { /* toast de api */ } finally { cargando = false; }
  }
  await cargar();

  let ultimoEv = -1, ultimaAct = 0, ultimoPar = 0;
  E.on('sim', () => {
    if (!activo) return;
    refrescarEstados();
    const ahora = Date.now();
    if (kpis && ahora - ultimoPar > 2500) { ultimoPar = ahora; pintarKpis(); }
    const k = E.sim.k;
    if (k && k.ev !== ultimoEv) { ultimoEv = k.ev; api.estado().then((s) => pintarEventos(s.eventos_activos)).catch(() => {}); }
  });
  E.on('tema', () => { if (kpis) crearGraficos(); });
  const temporizador = setInterval(() => { if (activo && Date.now() - ultimaAct > 9000) { ultimaAct = Date.now(); cargar(); } }, 10000);
  return {
    activar() { activo = true; ultimaAct = Date.now(); refrescarEstados(); cargar(); },
    desactivar() { activo = false; },
    destruir() { clearInterval(temporizador); destruir(); },
  };
}

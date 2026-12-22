// Vista 6: Centro de prácticas (escenarios, sesión del alumno, cronómetro, entrega y administración).
import { api } from '../api.js';
import * as E from '../estado.js';
import { h, vaciar, fmtDur, fmtFecha, toast, confirmar, opciones, icono, cabeceraVista, estadoVacio, esqueleto } from '../util.js';

const AYUDA = 'Si es su primera vez, empiece por el tutorial P0. Elija el tutorial o una de las cuatro prácticas con «Empezar», escriba su nombre y grupo y pulse «Iniciar sesión de práctica»: arranca el cronómetro y sus acciones quedan registradas. Cuando termine, use «Entregar» en la barra superior para generar el informe.';
const PRACTICAS = [['P0', 'P0 · Tutorial guiado: primeros pasos'], ['P1', 'P1 · Auditoría SAE y planificación preventiva/ITV'], ['P2', 'P2 · Mantenimiento predictivo y decisión coste-riesgo'],
  ['P3', 'P3 · Logística interinsular de recambios'], ['P4', 'P4 · Reto integrador: crisis operativa']];

function listaDe(d) {
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') for (const k of ['escenarios', 'items', 'lista']) if (Array.isArray(d[k])) return d[k];
  return [];
}
// Versión web: enlaces al pack didáctico HTML incluido en la propia web (rutas relativas).
function packDidactico() {
  const docs = [['Cuaderno_Practicas_Alumno/Cuaderno_Practicas_Alumno.html', 'Cuaderno de prácticas del alumno'],
    ['Guia_Profesor_Solucionario/Guia_Profesor_Solucionario.html', 'Guía del profesor y solucionario'],
    ['Rubrica_RA_CE_0297/Rubrica_RA_CE_0297.html', 'Rúbrica analítica RA/CE (Módulo 0297)'],
    ['Matriz_Trazabilidad_RA_CE/Matriz_Trazabilidad_RA_CE.html', 'Matriz de trazabilidad RA/CE']];
  return h('section', { class: 'tarjeta', id: 'pack-didactico' }, h('h2', {}, 'Pack didáctico'),
    h('p', { class: 'muted' }, 'Documentos del módulo 0297 (se abren en una pestaña nueva y se pueden imprimir o guardar como PDF).'),
    h('ul', { class: 'lista-simple' }, docs.map(([r, t]) => h('li', {}, h('a', { href: `practicas/${r}`, target: '_blank', rel: 'noopener' }, t)))));
}

function rutasDe(obj, prefijo = '') {
  const out = [];
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && v.length < 400 && /ruta|carpeta|archivo|fichero|directorio|pdf|html|json|path/i.test(k)) out.push([prefijo + k, v]);
    else if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...rutasDe(v, `${k}.`));
  }
  return out;
}

export async function montar(el) {
  const cajaEsc = h('div', { id: 'escenarios', class: 'rejilla-practicas', 'aria-live': 'polite' }, ...Array.from({ length: 5 }, () => h('div', { class: 'esq-card', 'aria-hidden': 'true' }, esqueleto('30%', '2rem'), esqueleto('90%', '1rem'), esqueleto('100%', '4rem'), esqueleto('40%', '2.4rem'))));
  const estadoSesion = h('div', { id: 'estado-sesion' });
  const cajaEntrega = h('div', { id: 'caja-entrega', 'aria-live': 'polite' });
  const cajaHoja = h('div', { id: 'hoja-entrega', style: { marginTop: '1rem' } });
  const cajaDatos = h('div', { id: 'datos-variante', style: { marginTop: '1rem' } });
  const cajaTutorial = h('section', { class: 'tarjeta', id: 'tutorial-pasos', hidden: true, 'aria-label': 'Pasos del tutorial' });
  let escenarios = [];

  // ---- formulario de inicio
  const nombre = h('input', { id: 'pr-nombre', type: 'text', required: true, autocomplete: 'off' });
  const apellidos = h('input', { id: 'pr-apellidos', type: 'text', required: true, autocomplete: 'off' });
  const grupo = h('input', { id: 'pr-grupo', type: 'text', required: true, placeholder: 'p. ej. 2.º CFGS Automoción A', autocomplete: 'off' });
  const practica = h('select', { id: 'pr-practica' }); opciones(practica, PRACTICAS);
  const duracion = h('select', { id: 'pr-duracion' }, [['60', '60 minutos (tutorial)'], ['90', '90 minutos'], ['120', '120 minutos'], ['personalizada', 'Personalizada…']].map(([v, t]) => h('option', { value: v }, t)));
  const durCustom = h('input', { id: 'pr-dur-custom', type: 'number', min: '10', max: '600', step: '5', value: '100', hidden: true, 'aria-label': 'Duración en minutos' });
  const def = E.duracionPorDefecto();
  if (def === 90 || def === 120) duracion.value = String(def); else { duracion.value = 'personalizada'; durCustom.value = String(def); durCustom.hidden = false; }
  duracion.addEventListener('change', () => { durCustom.hidden = duracion.value !== 'personalizada'; });
  // el tutorial propone 60 minutos; al volver a otra práctica se recupera la duración anterior
  let duracionAntes = duracion.value === '60' ? '120' : duracion.value;
  const ajustarDuracion = () => {
    if (practica.value === 'P0') { if (duracion.value !== '60') { duracionAntes = duracion.value; duracion.value = '60'; } }
    else if (duracion.value === '60') duracion.value = duracionAntes;
    durCustom.hidden = duracion.value !== 'personalizada';
  };
  const minutos = () => (duracion.value === 'personalizada' ? Math.max(10, Number(durCustom.value) || 120) : Number(duracion.value));
  const btnIniciar = h('button', { type: 'submit', class: 'btn btn-primario', id: 'btn-iniciar-practica' }, 'Iniciar sesión de práctica');
  const form = h('form', { id: 'form-practica' },
    h('div', { class: 'rejilla-form' },
      h('div', { class: 'campo' }, h('label', { for: 'pr-nombre' }, 'Nombre'), nombre),
      h('div', { class: 'campo' }, h('label', { for: 'pr-apellidos' }, 'Apellidos'), apellidos),
      h('div', { class: 'campo' }, h('label', { for: 'pr-grupo' }, 'Grupo'), grupo),
      h('div', { class: 'campo' }, h('label', { for: 'pr-practica' }, 'Práctica'), practica),
      h('div', { class: 'campo' }, h('label', { for: 'pr-duracion' }, 'Duración del cronómetro'), h('div', { class: 'campo-linea' }, duracion, durCustom))),
    h('div', { class: 'barra', style: { marginTop: '0.6rem' } }, btnIniciar));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (E.sesion()) { toast('Ya hay una sesión de práctica activa. Finalícela antes de iniciar otra.', 'aviso'); return; }
    if (!nombre.value.trim() || !apellidos.value.trim() || !grupo.value.trim()) { toast('Rellene nombre, apellidos y grupo.', 'aviso'); return; }
    btnIniciar.disabled = true;
    const alumno = `${apellidos.value.trim()}, ${nombre.value.trim()}`;
    try {
      const usuario = (window.__fleetNube && window.__fleetNube.usuario) || undefined;   // con login en la nube, la variante depende del usuario
      const r = await api.practicas.iniciar({ alumno, nombre: nombre.value.trim(), apellidos: apellidos.value.trim(), grupo: grupo.value.trim(), practica: practica.value, duracion_min: minutos(), usuario });
      let id = null;
      if (r.disponible) { const d = r.datos || {}; id = d.sesion_id ?? d.id ?? d.sesion?.id ?? null; }
      if (practica.value !== 'P0') E.fijarDuracionPorDefecto(minutos());
      hojaDe = null;
      E.fijarSesion({ id, alumno, grupo: grupo.value.trim(), practica: practica.value, inicio: Date.now(), duracion_min: minutos(), local: !r.disponible, variante: r.disponible ? (r.datos || {}).codigo_variante || null : null });
      toast(r.disponible ? 'Sesión de práctica iniciada. Sus acciones quedan registradas.' : 'Sesión iniciada solo en este equipo (el servidor aún no registra prácticas).', r.disponible ? 'ok' : 'aviso');
      pintarSesion();
    } catch { /* toast */ } finally { btnIniciar.disabled = false; }
  });

  // ---- sesión activa
  function pintarSesion() {
    const s = E.sesion();
    cargarPasos();
    btnIniciar.disabled = !!s;
    if (!s) { vaciar(estadoSesion, h('p', { class: 'muted' }, 'No hay ninguna sesión de práctica activa. Complete el formulario para comenzar.')); return; }
    const resto = (s.inicio + s.duracion_min * 60000 - Date.now()) / 1000;
    vaciar(estadoSesion,
      h('div', { class: `crono-grande${resto <= 0 ? ' fin' : ''}`, id: 'crono-grande', role: 'timer', 'aria-label': 'Tiempo restante' }, resto >= 0 ? fmtDur(resto) : `-${fmtDur(-resto)}`),
      resto <= 0 ? h('p', { class: 'error-caja', role: 'alert' }, 'Se ha agotado el tiempo de la práctica. Genere el informe de entrega y finalice la sesión.') : null,
      s.local ? h('p', { class: 'aviso-caja' }, 'Sesión local: el servidor no ha confirmado el registro de acciones (endpoint de prácticas no disponible).') : null,
      h('dl', { class: 'pares', style: { marginTop: '0.5rem' } },
        h('div', {}, h('dt', {}, 'Alumno'), h('dd', {}, s.alumno)), h('div', {}, h('dt', {}, 'Grupo'), h('dd', {}, s.grupo)), h('div', {}, h('dt', {}, 'Práctica'), h('dd', {}, s.practica)),
        h('div', {}, h('dt', {}, 'Inicio'), h('dd', {}, fmtFecha(new Date(s.inicio - new Date(s.inicio).getTimezoneOffset() * 60000).toISOString()))), h('div', {}, h('dt', {}, 'Duración'), h('dd', {}, `${s.duracion_min} min`)),
        h('div', {}, h('dt', {}, 'Id de sesión'), h('dd', {}, s.id ?? '—')),
        s.variante ? h('div', {}, h('dt', {}, 'Variante personal'), h('dd', { id: 'variante-personal', class: 'muted', title: 'Código de su variante de la práctica; indíquelo si pregunta una duda a la profesora' }, s.variante)) : null),
      h('div', { class: 'barra', style: { marginTop: '0.6rem' } },
        h('button', { type: 'button', class: 'btn btn-primario', id: 'btn-entregar', onclick: entregar }, 'Generar Informe de Entrega'),
        h('button', { type: 'button', class: 'btn', id: 'btn-finalizar', onclick: finalizar }, 'Finalizar sesión'),
        h('button', { type: 'button', class: 'btn btn-peq', onclick: ajustarTiempo }, 'Ajustar duración')));
    cargarHoja();
  }
  // Lista de comprobación del tutorial P0: cada paso con su estado y un botón para ir a su pantalla.
  let pidiendoPasos = false;
  async function cargarPasos() {
    const s = E.sesion();
    if (!s || !s.id || s.practica !== 'P0') { cajaTutorial.hidden = true; vaciar(cajaTutorial); return; }
    if (pidiendoPasos) return;
    pidiendoPasos = true;
    try {
      const r = await api.practicas.pasos();
      if (!r.disponible || !r.datos) return;
      const { pasos, hechos, total } = r.datos;
      const actual = pasos.findIndex((p) => !p.hecho);
      cajaTutorial.hidden = false;
      vaciar(cajaTutorial,
        h('h2', { class: 'tarjeta-titulo' }, 'Tutorial guiado'),
        h('p', { class: 'muted', id: 'tutorial-progreso', role: 'status' }, hechos === total ? `¡Tutorial completado! ${total} de ${total} pasos.` : `${hechos} de ${total} pasos hechos. Cada paso se marca solo al hacerlo.`),
        h('progress', { max: total, value: hechos, 'aria-label': 'Pasos completados' }),
        h('ol', { class: 'tutorial-lista' }, pasos.map((p, i) => h('li', { class: `tutorial-paso${p.hecho ? ' hecho' : ''}${i === actual ? ' actual' : ''}`, dataset: { paso: p.clave } },
          h('div', { class: 'tp-cab' }, h('strong', {}, `${i + 1}. ${p.titulo}`), h('span', { class: `chip ${p.hecho ? 'sem-Verde' : ''}` }, p.hecho ? 'Hecho' : 'Pendiente')),
          h('p', {}, p.instruccion), h('p', { class: 'muted' }, h('strong', {}, 'Qué debe ver: '), p.veras),
          p.vista && p.vista !== 'practicas' ? h('button', { type: 'button', class: 'btn btn-peq', onclick: () => { location.hash = `#/${p.vista}`; } }, 'Ir a esta pantalla') : null))));
    } catch { /* silencioso */ } finally { pidiendoPasos = false; }
  }
  // Hoja de entrega: formulario de respuestas generado a partir de los entregables del escenario.
  let hojaDe = null;
  async function cargarHoja() {
    const s = E.sesion();
    if (!s || !s.id) { vaciar(cajaHoja); vaciar(cajaDatos); hojaDe = null; return; }
    if (hojaDe === s.id) return;
    hojaDe = s.id;
    cargarDatos();
    try {
      const r = await api.practicas.sesion();
      if (!r.disponible || !r.datos) return;
      const { entregables = [], respuestas = {} } = r.datos;
      if (!entregables.length) { vaciar(cajaHoja); return; }
      vaciar(cajaHoja, h('h3', {}, 'Hoja de entrega'), h('p', { class: 'muted', style: { fontSize: '0.85em' } }, 'Sus respuestas se guardan al salir de cada campo y se incluyen en el informe de entrega.'),
        ...entregables.map((x) => {
          const id = `resp-${x.clave}`;
          const ini = respuestas[x.clave];
          const txt = ini && typeof ini === 'object' ? Object.entries(ini).map(([k, v]) => `${k}: ${v}`).join('\n') : (ini ?? '');
          const campo = x.tipo === 'numero'
            ? h('input', { id, type: 'text', inputmode: 'decimal', value: String(txt), 'data-clave': x.clave })
            : h('textarea', { id, rows: x.tipo === 'texto' ? 5 : 8, 'data-clave': x.clave, placeholder: x.tipo === 'clasificacion' ? `Una línea por vehículo: 1234-BCD: ${(x.opciones || [])[0] || ''}` : '' }, String(txt));
          const estado = h('span', { class: 'muted', id: `${id}-estado` }, ini ? 'Guardado' : '');
          const guardar = async () => {
            try { const g = await api.practicas.respuesta(x.clave, campo.value); estado.textContent = g.disponible ? 'Guardado' : 'No guardado'; cargarPasos(); } catch { estado.textContent = 'Error al guardar'; }
          };
          campo.addEventListener('change', guardar);
          return h('div', { class: 'campo', style: { marginBottom: '0.6rem' } }, h('label', { for: id }, x.etiqueta), h('small', { class: 'muted' }, x.descripcion || ''), campo, estado);
        }));
    } catch { /* silencioso */ }
  }
  // Datos de partida de la variante personal (lista de vehículos de P2, demanda y OTs de P3, KPIs de P4).
  async function cargarDatos() {
    try {
      const r = await api.practicas.datosEntrada();
      if (!r.disponible || !r.datos) return;
      const d = r.datos.datos || {};
      const tabla = (cab, filas) => h('div', { class: 'tabla-scroll', style: { maxHeight: '18rem' }, tabindex: 0, role: 'region', 'aria-label': 'Datos de partida' }, h('table', {},
        h('thead', {}, h('tr', {}, ...cab.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, ...filas.map((f) => h('tr', {}, ...f.map((v) => h('td', {}, String(v ?? ''))))))));
      const partes = [];
      if (Array.isArray(d.vehiculos) && d.vehiculos.length) partes.push(h('h4', {}, `Vehículos en observación (${d.vehiculos.length})`), tabla(['Matrícula', 'Marca', 'Modelo', 'Isla'], d.vehiculos.map((v) => [v.matricula, v.marca, v.modelo, v.isla])));
      if (Array.isArray(d.demanda) && d.demanda.length) partes.push(h('h4', {}, 'Demanda por referencia e isla'), tabla(['Referencia', 'Isla', 'OTs detenidas', 'Unidades'], d.demanda.map((x) => [x.referencia, x.isla, x.n_ots, x.cantidad])));
      if (Array.isArray(d.ots_detenidas) && d.ots_detenidas.length) partes.push(h('h4', {}, `OTs detenidas (${d.ots_detenidas.length})`), tabla(['OT', 'Isla', 'Prioridad', 'Referencia', 'Matrícula'], d.ots_detenidas.map((o) => [o.codigo, o.isla, o.prioridad, o.referencia, o.matricula])));
      if (d.kpi_inicial) partes.push(h('h4', {}, 'Situación inicial de la flota'), tabla(['Indicador', 'Valor'], [['Fecha simulada', d.kpi_inicial.fecha_sim], ['Disponibilidad (%)', d.kpi_inicial.disponibilidad_pct], ['OTs abiertas', d.kpi_inicial.ots_abiertas], ['OTs críticas/AOG abiertas', d.kpi_inicial.ots_criticas_abiertas], ['OTs en espera de recambio', d.kpi_inicial.ots_en_espera_recambio], ['Alertas SAE activas', d.kpi_inicial.alertas_activas]]));
      if (!partes.length) { vaciar(cajaDatos); return; }
      vaciar(cajaDatos, h('details', {}, h('summary', {}, 'Datos de partida de su variante'), h('p', { class: 'muted', style: { fontSize: '0.85em' } }, 'Su variante de la práctica es personal: las listas del cuaderno son de ejemplo y estas son las suyas.'), ...partes));
    } catch { /* silencioso */ }
  }
  async function entregar() {
    try {
      const r = await api.practicas.entregar({ sesion_id: E.sesionId() });
      if (!r.disponible) { toast('El servidor aún no dispone de la exportación de entregas (se añadirá con el pack docente).', 'aviso', 8000); return; }
      cargarPasos();
      toast(`Informe de entrega generado (autoevaluación ${r.datos.puntuacion_automatica} / ${r.datos.puntuacion_maxima})`, 'ok');
      const rutas = rutasDe(r.datos).filter(([k]) => k !== 'nombre_base' && k !== 'sha256');
      if (window.FLEET_WEB) { // versión web: los archivos ya se han descargado en el navegador
        const nombres = [r.datos.archivo_html, r.datos.archivo_json].filter(Boolean).map((v) => String(v).split(/[\\/]/).pop());
        vaciar(cajaEntrega, h('div', { class: 'aviso-caja' }, h('strong', {}, 'Entrega generada. '), 'Se han descargado en la carpeta de descargas de su navegador:',
          h('ul', { class: 'lista-simple', style: { marginTop: '0.3rem' } }, nombres.map((n) => h('li', {}, h('span', { class: 'mono' }, n)))),
          h('p', { class: 'muted', style: { fontSize: '0.85em' } }, 'Entregue ambos archivos (HTML imprimible y JSON) a su profesor. Si el navegador bloqueó la segunda descarga, vuelva a pulsar el botón y permita las descargas múltiples.')));
        return;
      }
      vaciar(cajaEntrega, h('div', { class: 'aviso-caja' }, h('strong', {}, 'Entrega generada. '), rutas.length ? 'Archivos y carpeta de entregas:' : 'El servidor no ha devuelto rutas.',
        h('ul', { class: 'lista-simple', style: { marginTop: '0.3rem' } }, rutas.map(([k, v]) => h('li', {}, h('span', { class: 'muted' }, `${k}: `), h('a', { href: encodeURI(`file:///${v.replace(/\\/g, '/')}`), class: 'mono', target: '_blank', rel: 'noopener', title: 'Abrir ubicación (según el navegador)' }, v),
          ' ', h('button', { type: 'button', class: 'btn btn-peq', onclick: () => navigator.clipboard?.writeText(v).then(() => toast('Ruta copiada', 'ok', 1800)) }, 'Copiar'))))));
    } catch { /* toast */ }
  }
  async function finalizar() {
    if (!(await confirmar('Finalizar sesión', '¿Finalizar la sesión de práctica? Se detendrá el cronómetro y las acciones dejarán de registrarse.', { textoOk: 'Finalizar' }))) return;
    try { await api.practicas.finalizar({ sesion_id: E.sesionId() }); } catch { /* toast */ }
    E.fijarSesion(null); hojaDe = null; pintarSesion(); toast('Sesión finalizada', 'ok');
  }
  function ajustarTiempo() {
    const s = E.sesion(); if (!s) return;
    const v = Number(window.prompt('Nueva duración total en minutos (10 a 600):', String(s.duracion_min)));
    if (v >= 10 && v <= 600) { E.fijarSesion({ ...s, duracion_min: v }); pintarSesion(); }
  }

  // ---- administración
  const pin = h('input', { id: 'adm-pin', type: 'password', autocomplete: 'off', inputmode: 'numeric', 'aria-describedby': 'adm-ayuda' });
  const pinAct = h('input', { id: 'adm-pin-act', type: 'password', autocomplete: 'off' });
  const pinNuevo = h('input', { id: 'adm-pin-nuevo', type: 'password', autocomplete: 'off', minLength: 4, maxLength: 16 });
  const pinNuevo2 = h('input', { id: 'adm-pin-nuevo2', type: 'password', autocomplete: 'off', minLength: 4, maxLength: 16 });
  const admin = h('div', { class: 'dos-col' },
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Restaurar la base de datos'),
      h('p', { class: 'muted', id: 'adm-ayuda' }, 'Devuelve la simulación al estado inicial (copia base). Requiere el PIN del profesor. Se perderán OTs, movimientos y eventos de la sesión actual.'),
      h('div', { class: 'campo' }, h('label', { for: 'adm-pin' }, 'PIN del profesor'), pin),
      h('div', { class: 'barra', style: { marginTop: '0.5rem' } }, h('button', { type: 'button', class: 'btn btn-peligro', id: 'btn-restaurar', onclick: restaurar }, 'Restaurar BD'))),
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Cambiar el PIN del profesor'),
      h('div', { class: 'rejilla-form' }, h('div', { class: 'campo' }, h('label', { for: 'adm-pin-act' }, 'PIN actual'), pinAct),
        h('div', { class: 'campo' }, h('label', { for: 'adm-pin-nuevo' }, 'Nuevo PIN (4 a 16 caracteres)'), pinNuevo), h('div', { class: 'campo' }, h('label', { for: 'adm-pin-nuevo2' }, 'Repetir nuevo PIN'), pinNuevo2)),
      h('div', { class: 'barra', style: { marginTop: '0.5rem' } }, h('button', { type: 'button', class: 'btn', id: 'btn-cambiar-pin', onclick: cambiarPin }, 'Cambiar PIN'))));
  async function restaurar() {
    if (!pin.value) { toast('Introduzca el PIN del profesor', 'aviso'); return; }
    if (!(await confirmar('Restaurar base de datos', 'Se sustituirá la base de datos de trabajo por la copia base. Esta acción no se puede deshacer.', { textoOk: 'Restaurar', peligro: true }))) return;
    try {
      const r = await api.restaurar(pin.value); pin.value = '';
      toast(r.mensaje || 'Base de datos restaurada. Recargando la interfaz…', 'ok', 4000);
      setTimeout(() => location.reload(), 1500);
    } catch { pin.value = ''; }
  }
  async function cambiarPin() {
    if (pinNuevo.value !== pinNuevo2.value) { toast('El nuevo PIN y su repetición no coinciden', 'aviso'); return; }
    if (pinNuevo.value.length < 4 || pinNuevo.value.length > 16) { toast('El PIN debe tener entre 4 y 16 caracteres', 'aviso'); return; }
    try {
      await api.guardarConfig({ pin_actual: pinAct.value, pin_profesor: pinNuevo.value });
      toast('PIN del profesor actualizado', 'ok'); pinAct.value = pinNuevo.value = pinNuevo2.value = '';
    } catch { /* toast */ }
  }

  const zonaProf = h('details', { class: 'zona-profesor', id: 'zona-profesor' }, h('summary', {}, icono('llave'), 'Zona del profesor: restaurar la base de datos y cambiar el PIN'), admin);
  const tarjetaForm = h('section', { class: 'tarjeta', id: 'tarjeta-form' }, h('h2', { class: 'tarjeta-titulo' }, 'Sus datos'), h('small', { class: 'tarjeta-sub' }, 'Rellénelos una vez; la práctica se elige arriba con «Empezar».'), form);
  el.append(
    cabeceraVista('Prácticas', AYUDA),
    cajaEsc,
    cajaTutorial,
    h('div', { class: 'dos-col' },
      tarjetaForm,
      h('section', { class: 'tarjeta' }, h('h2', { class: 'tarjeta-titulo' }, 'Sesión activa y cronómetro'), estadoSesion, cajaDatos, cajaHoja, cajaEntrega)),
    window.FLEET_WEB ? packDidactico() : null,
    zonaProf);

  function marcarElegida() {
    const s = E.sesion();
    cajaEsc.querySelectorAll('.escenario').forEach((a) => {
      a.classList.toggle('elegida', a.dataset.practica === (s ? s.practica : practica.value));
      a.classList.toggle('en-curso', !!s && a.dataset.practica === s.practica);
    });
  }
  practica.addEventListener('change', () => { marcarElegida(); ajustarDuracion(); });
  function empezar(cod) {
    if (E.sesion()) { toast('Ya hay una práctica en curso. Finalícela antes de empezar otra.', 'aviso'); return; }
    practica.value = cod; marcarElegida(); ajustarDuracion();
    if (nombre.value.trim() && apellidos.value.trim() && grupo.value.trim()) { form.requestSubmit(); return; }
    tarjetaForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    (nombre.value.trim() ? (apellidos.value.trim() ? grupo : apellidos) : nombre).focus({ preventScroll: true });
    toast(`${cod} seleccionada: complete sus datos para empezar.`, 'ok', 2600);
  }

  async function cargarEscenarios() {
    try {
      const r = await api.practicas.escenarios();
      if (!r.disponible) { vaciar(cajaEsc, estadoVacio('Sin escenarios cargados', 'El servidor todavía no ofrece el catálogo de escenarios de práctica.', 'practica')); return; }
      escenarios = listaDe(r.datos);
      if (!escenarios.length) { vaciar(cajaEsc, estadoVacio('Sin escenarios cargados', '', 'practica')); return; }
      vaciar(cajaEsc, ...escenarios.map((e) => {
        const cod = String(e.practica || e.codigo || e.id || '').toUpperCase();
        const objetivo = (Array.isArray(e.objetivos) && e.objetivos[0]) || e.descripcion || e.resumen || '';
        const valida = /^P\d+$/.test(cod);
        if (valida && ![...practica.options].some((o) => o.value === cod)) practica.append(h('option', { value: cod }, `${cod} · ${e.titulo || cod}`));
        return h('article', { class: 'escenario', dataset: { practica: cod } },
          h('div', { class: 'e-cab' }, h('span', { class: 'e-cod' }, cod), h('span', { class: 'e-en-curso' }, 'En curso')),
          h('h3', {}, e.titulo || e.nombre || cod),
          h('div', { class: 'e-datos' },
            e.duracion_min ? h('span', { class: 'chip chip-etq' }, icono('reloj'), `${e.duracion_min} min`) : null,
            e.peso_nota ? h('span', { class: 'chip chip-etq' }, icono('entregar'), `${e.peso_nota} % de la nota`)
              : h('span', { class: 'chip chip-etq' }, icono('entregar'), 'Formativa, sin nota')),
          objetivo ? h('p', { class: 'e-obj' }, h('strong', {}, 'Objetivo: '), objetivo) : null,
          valida ? h('button', { type: 'button', class: 'btn btn-taller btn-grande', id: `emp-${cod}`, onclick: () => empezar(cod) }, icono('jugar'), 'Empezar') : null);
      }));
      marcarElegida();
    } catch { vaciar(cajaEsc, estadoVacio('No se pudieron cargar los escenarios', 'Vuelva a abrir esta pantalla para reintentarlo.', 'alerta')); }
  }
  async function sincronizar() {
    try {
      const r = await api.practicas.sesion();
      if (r.disponible && r.datos && !E.sesion()) {
        const d = r.datos.sesion || r.datos;
        const id = d.sesion_id ?? d.id;
        if (id && d.alumno && !d.fin) E.fijarSesion({ id, alumno: d.alumno, grupo: d.grupo || '', practica: d.practica || 'P1', inicio: Date.parse(String(d.inicio).replace(' ', 'T')) || Date.now(), duracion_min: d.duracion_min || E.duracionPorDefecto() });
      }
    } catch { /* silencioso */ }
  }
  E.on('sesion', () => { pintarSesion(); marcarElegida(); });
  E.on('tutorial', () => cargarPasos());
  setInterval(() => { if (!el.hidden && E.sesion()) { const c = el.querySelector('#crono-grande'); if (c) { const s = E.sesion(); const resto = (s.inicio + s.duracion_min * 60000 - Date.now()) / 1000; c.textContent = resto >= 0 ? fmtDur(resto) : `-${fmtDur(-resto)}`; c.classList.toggle('fin', resto <= 0); } } }, 1000);
  pintarSesion();
  await Promise.all([cargarEscenarios(), sincronizar()]);
  pintarSesion();
  ajustarDuracion();
  return { activar() { cargarEscenarios(); cargarPasos(); } };
}

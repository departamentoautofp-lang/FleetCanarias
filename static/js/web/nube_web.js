/* Nube de FleetCanarias (versión web): inicio de sesión, guardado del progreso en Google Apps Script, indicador y panel de la profesora.
   Protocolo: POST con JSON en text/plain (sin preflight CORS). Ver nube/Codigo.gs. Todo con rutas relativas y sin dependencias. */
const $ = (s, r = document) => r.querySelector(s);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const hora = (ms) => new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

export const CONFIG_DEFECTO = { url_nube: '', requerir_login: true, permitir_sin_usuario: true, demo_sin_usuario: true };
const CLAVE_SESION = 'fleet_sesion';
const CLAVE_ULTIMO = 'fleet_ultimo_usuario';
const CLAVE_SIN_USUARIO = 'fleet_sin_usuario';
const CLAVE_IGNORAR = 'fleet_ignorar_local';

// ------------------------------------------------------------------------------------------------ configuración
export async function cargarConfig(raiz) {
  try {
    const r = await fetch(raiz + 'config_web.json', { cache: 'no-store' });
    if (!r.ok) return { ...CONFIG_DEFECTO };
    const c = { ...CONFIG_DEFECTO, ...(await r.json()) };
    c.url_nube = String(c.url_nube || '').trim();
    // Solo https (Apps Script) o un servidor local de pruebas.
    if (!/^https:\/\//i.test(c.url_nube) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/)/i.test(c.url_nube)) c.url_nube = '';
    return c;
  } catch (e) { return { ...CONFIG_DEFECTO }; }
}

// ------------------------------------------------------------------------------------------------ almacenamiento de la sesión
function leer(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
function escribir(k, v) { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* almacenamiento bloqueado */ } }
export function sesionGuardada() {
  try { const s = JSON.parse(leer(CLAVE_SESION) || 'null'); return s && s.token && s.expira > Date.now() + 60000 ? s : null; } catch (e) { return null; }
}
export const guardarSesion = (s) => escribir(CLAVE_SESION, JSON.stringify(s));
export const olvidarSesion = () => { escribir(CLAVE_SESION, null); escribir(CLAVE_SIN_USUARIO, null); };
export const modoSinUsuario = () => leer(CLAVE_SIN_USUARIO) === '1';
export const fijarSinUsuario = () => escribir(CLAVE_SIN_USUARIO, '1');
export function tomarIgnorarLocal() { const v = leer(CLAVE_IGNORAR) === '1'; escribir(CLAVE_IGNORAR, null); return v; }
export const pedirIgnorarLocal = () => escribir(CLAVE_IGNORAR, '1');

// ------------------------------------------------------------------------------------------------ cliente HTTP
export class ErrorNube extends Error {
  constructor(codigo, mensaje, extra) { super(mensaje); this.codigo = codigo; this.extra = extra || {}; }
}

export function crearCliente(url) {
  /** Envía una acción. Reintenta con espera creciente solo los fallos de red/ocupado; los errores del servicio se devuelven tal cual. */
  async function post(cuerpo, { reintentos = 2, keepalive = false } = {}) {
    const texto = JSON.stringify(cuerpo);
    let ultimo = null;
    for (let i = 0; i <= reintentos; i++) {
      try {
        const r = await fetch(url, {
          method: 'POST', body: texto, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow',
          keepalive: keepalive && texto.length < 60000,       // los navegadores limitan keepalive a 64 KB
        });
        if (!r.ok) throw new ErrorNube('red', `El servidor respondió ${r.status}`);
        let j; try { j = await r.json(); } catch (e) { throw new ErrorNube('red', 'Respuesta no válida del servidor'); }
        if (!j.ok) throw new ErrorNube(j.error || 'interno', j.mensaje || 'Error del servicio', j);
        return j;
      } catch (e) {
        const err = e instanceof ErrorNube ? e : new ErrorNube('red', 'No hay conexión con el servidor de la nube.');
        if (err.codigo !== 'red' && err.codigo !== 'ocupado') throw err;
        ultimo = err;
        if (i < reintentos) await esperar(800 * 2 ** i + Math.random() * 300);
      }
    }
    throw ultimo;
  }
  return { url, post };
}

// ------------------------------------------------------------------------------------------------ pantalla de inicio de sesión
let textoPrep = '';
export function avisarPreparacion(texto) {
  textoPrep = texto;
  const el = $('#login-prep'); if (el) el.textContent = texto;
}

/** Muestra el formulario y resuelve con {token, expira, usuario:{...}} o con 'local' (usar sin usuario). */
export function pedirLogin({ cliente, permitirSinUsuario, usuarioFijo = null, aviso = '' }) {
  return new Promise((resolver) => {
    const ultimo = usuarioFijo || (() => { try { return localStorage.getItem(CLAVE_ULTIMO) || ''; } catch (e) { return ''; } })();
    const capa = document.createElement('div');
    capa.id = 'login-nube'; capa.setAttribute('role', 'dialog'); capa.setAttribute('aria-modal', 'true'); capa.setAttribute('aria-labelledby', 'login-titulo');
    capa.innerHTML = `
      <form class="login-caja" autocomplete="on" novalidate>
        <div class="login-marca" aria-hidden="true">FC</div>
        <h1 id="login-titulo">FleetCanarias</h1>
        <p class="login-sub">Inicie sesión para guardar su avance en la nube y continuar desde cualquier equipo.</p>
        <p class="login-aviso" id="login-aviso" ${aviso ? '' : 'hidden'}></p>
        <label for="login-usuario">Usuario</label>
        <input id="login-usuario" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" ${usuarioFijo ? 'readonly' : ''} required>
        <label for="login-password">Contraseña</label>
        <div class="login-pw">
          <input id="login-password" name="password" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required>
          <button type="button" id="login-ver" aria-pressed="false">Mostrar</button>
        </div>
        <p class="login-error" id="login-error" role="alert" hidden></p>
        <button type="submit" id="login-entrar" class="login-btn">Entrar</button>
        ${permitirSinUsuario ? '<a href="#" id="login-local" class="login-enlace">' + (permitirSinUsuario === 'demo' ? 'Ver la demostración sin usuario (solo mirar)' : 'Usar sin usuario (solo este navegador)') + '</a>' : ''}
        <p class="login-prep" id="login-prep" aria-live="polite"></p>
      </form>`;
    document.body.append(capa);
    const f = $('form', capa); const u = $('#login-usuario', capa); const p = $('#login-password', capa);
    const err = $('#login-error', capa); const btn = $('#login-entrar', capa);
    $('#login-aviso', capa).textContent = aviso;
    $('#login-prep', capa).textContent = textoPrep;
    u.value = ultimo;
    (ultimo ? p : u).focus();
    $('#login-ver', capa).addEventListener('click', (ev) => {
      const ver = p.type === 'password'; p.type = ver ? 'text' : 'password';
      ev.currentTarget.textContent = ver ? 'Ocultar' : 'Mostrar'; ev.currentTarget.setAttribute('aria-pressed', String(ver));
    });
    const mostrarError = (m) => { err.textContent = m; err.hidden = !m; };
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const usuario = u.value.trim().toLowerCase();
      if (!usuario || !p.value) { mostrarError('Escriba su usuario y su contraseña.'); (usuario ? p : u).focus(); return; }
      mostrarError(''); btn.disabled = true; btn.textContent = 'Comprobando…';
      try {
        const r = await cliente.post({ accion: 'login', usuario, password: p.value }, { reintentos: 2 });
        try { localStorage.setItem(CLAVE_ULTIMO, r.usuario.usuario); } catch (e) { /* ignorar */ }
        capa.remove();
        resolver({ token: r.token, expira: r.expira, usuario: r.usuario });
      } catch (e) {
        mostrarError(e.codigo === 'red'
          ? 'No se puede conectar con la nube. Compruebe la conexión a Internet e inténtelo de nuevo.'
          : e.message);
        btn.disabled = false; btn.textContent = 'Entrar';
        if (e.codigo === 'credenciales') { p.value = ''; p.focus(); }
      }
    });
    const local = $('#login-local', capa);
    if (local) local.addEventListener('click', (ev) => { ev.preventDefault(); capa.remove(); resolver('local'); });
  });
}

// ------------------------------------------------------------------------------------------------ sesión en la nube (guardado automático)
const RETARDOS_S = [5, 15, 30, 60, 120];
const INTERVALO_AUTO_MS = 120000;

export class Nube {
  /** ganchos: {exportar(soloSiCambio) -> paquete|{sin_cambios}, confirmar({revision, seq, fecha_sim})} */
  constructor({ cliente, sesion, revision, ganchos }) {
    this.cliente = cliente; this.sesion = sesion; this.revision = Number(revision) || 0; this.ganchos = ganchos;
    this.estado = 'inicio'; this.ultimoGuardado = null; this.ocupado = null; this.fallos = 0; this.mensaje = '';
    this.temporizadorReintento = null; this.ultimoIntento = 0;
    this.usuario = sesion.usuario;
  }

  iniciar() {
    this.montar();
    this.pintar('guardado');
    this.intervalo = setInterval(() => this.guardar('auto'), INTERVALO_AUTO_MS);
    window.addEventListener('hashchange', () => { if (Date.now() - this.ultimoIntento > 15000) this.guardar('vista'); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.guardar('oculta', { keepalive: true }); });
    window.addEventListener('pagehide', () => this.guardar('cierre', { keepalive: true }));
    window.addEventListener('online', () => this.guardar('conexion'));
  }

  // ---------------------------------------------------------------- guardado
  guardarYa(motivo) { return this.guardar(motivo, { soloSiCambio: false }); }

  guardar(motivo = 'manual', { forzar = false, soloSiCambio = true, keepalive = false } = {}) {
    if (this.ocupado) return this.ocupado;
    this.ocupado = this._guardar(motivo, { forzar, soloSiCambio, keepalive }).finally(() => { this.ocupado = null; });
    return this.ocupado;
  }

  async _guardar(motivo, { forzar, soloSiCambio, keepalive }) {
    if (this.estado === 'sesion' && !forzar) return { ok: false };
    this.ultimoIntento = Date.now();
    try {
      const p = await this.ganchos.exportar(soloSiCambio);
      if (p.error) throw new ErrorNube('interno', 'La aplicación aún no está lista.');
      if (p.sin_cambios) { if (this.estado === 'sin_conexion' || this.estado === 'inicio') this.pintar('guardado'); return { ok: true, sinCambios: true }; }
      this.pintar('guardando');
      const r = await this.cliente.post({ accion: 'guardar', token: this.sesion.token, version_base: p.version_base, revision: this.revision,
        datos: p.datos, resumen: p.resumen, forzar: forzar || undefined }, { reintentos: keepalive ? 0 : 1, keepalive });
      this.revision = r.revision; this.fallos = 0; this.ultimoGuardado = Date.now(); this.mensaje = '';
      clearTimeout(this.temporizadorReintento);
      this.ganchos.confirmar({ revision: r.revision, seq: p.seq, fecha_sim: p.fecha_sim });
      this.ocultarConflicto();
      this.pintar('guardado');
      return { ok: true, bytes: r.bytes };
    } catch (e) {
      if (e.codigo === 'conflicto') { this.mensaje = e.message; this.pintar('conflicto'); this.mostrarConflicto(e.extra && e.extra.revision); return { ok: false, conflicto: true }; }
      if (e.codigo === 'token' || e.codigo === 'caducado') { this.pintar('sesion'); this.reautenticar(); return { ok: false }; }
      if (e.codigo === 'demasiado_grande') { this.mensaje = e.message; this.pintar('error'); return { ok: false }; }
      this.fallos++; this.mensaje = e.message || '';
      this.pintar('sin_conexion');
      clearTimeout(this.temporizadorReintento);
      this.temporizadorReintento = setTimeout(() => this.guardar('reintento'), RETARDOS_S[Math.min(this.fallos - 1, RETARDOS_S.length - 1)] * 1000);
      return { ok: false, red: true };
    }
  }

  async reautenticar() {
    if (this._reaut) return;
    this._reaut = true;
    try {
      const s = await pedirLogin({ cliente: this.cliente, permitirSinUsuario: false, usuarioFijo: this.usuario.usuario, aviso: 'Su sesión ha caducado. Vuelva a introducir la contraseña: no se pierde nada de lo que ha hecho.' });
      this.sesion = s; guardarSesion(s); this.estado = 'inicio'; this.guardar('reautenticado', { soloSiCambio: false });
    } finally { this._reaut = false; }
  }

  // ---------------------------------------------------------------- interfaz
  montar() {
    document.body.classList.add('modo-nube');
    const barra = document.createElement('div');
    barra.id = 'nube-barra'; barra.className = 'nube-barra';
    const prof = this.usuario.rol === 'profesor';
    const nombre = this.usuario.nombre || this.usuario.usuario;
    barra.innerHTML = `
      <button type="button" id="nube-estado" class="btn btn-peq nube-estado" data-estado="inicio" title="Pulse para guardar ahora en la nube"><span class="punto"></span><span id="nube-texto">☁ …</span></button>
      <span class="nube-usuario" id="nube-usuario" title="${esc(this.usuario.usuario)}${this.usuario.grupo ? ' · ' + esc(this.usuario.grupo) : ''}">${esc(nombre)}</span>
      ${prof ? '<button type="button" id="nube-panel" class="btn btn-peq">Panel de la profesora</button>' : ''}
      <button type="button" id="nube-salir" class="btn btn-peq">Cerrar sesión</button>`;
    const cab = $('.cabecera'); const ancla = $('#cab-ws');
    if (cab && ancla && ancla.parentNode === cab) cab.insertBefore(barra, ancla);
    else if (cab) cab.append(barra);
    else { barra.classList.add('nube-flotante'); document.body.append(barra); }
    $('#nube-estado', barra).addEventListener('click', () => this.guardarYa('manual'));
    $('#nube-salir', barra).addEventListener('click', () => this.cerrarSesion());
    const bp = $('#nube-panel', barra); if (bp) bp.addEventListener('click', () => this.abrirPanel());
  }

  pintar(estado) {
    this.estado = estado;
    const b = $('#nube-estado'); const t = $('#nube-texto');
    window.__fleetNube = { estado, usuario: this.usuario.usuario, rol: this.usuario.rol, revision: this.revision, ultimoGuardado: this.ultimoGuardado, fallos: this.fallos };
    if (!b || !t) return;
    b.dataset.estado = estado;
    const txt = {
      guardado: this.ultimoGuardado ? `☁ Guardado ${hora(this.ultimoGuardado)}` : '☁ Sesión iniciada',
      guardando: '☁ Guardando…',
      sin_conexion: '☁ Sin conexión (se reintentará)',
      conflicto: '☁ Avance más reciente en la nube',
      sesion: '☁ Sesión caducada',
      error: '☁ No se pudo guardar',
      inicio: '☁ …',
    }[estado];
    t.textContent = txt;
    b.title = (estado === 'sin_conexion' ? `No se pudo guardar (${this.mensaje}). Sus cambios están a salvo en este equipo y se reintentará automáticamente. ` : '') +
      (estado === 'error' ? this.mensaje + ' ' : '') + 'Pulse para guardar ahora en la nube.';
  }

  mostrarConflicto() {
    if ($('#nube-conflicto')) return;
    const d = document.createElement('div');
    d.id = 'nube-conflicto'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-labelledby', 'nube-conflicto-t');
    d.innerHTML = `<div class="caja"><strong id="nube-conflicto-t">Hay un avance más reciente guardado desde otro equipo.</strong>
      <p>Puede continuar con esa versión o conservar la de este equipo (se sobrescribirá la de la nube).</p>
      <div class="acciones"><button type="button" class="btn btn-primario" id="nube-usar-nube">Usar la versión más reciente de la nube</button>
      <button type="button" class="btn" id="nube-mantener">Mantener la de este equipo y sobrescribir</button></div></div>`;
    document.body.append(d);
    $('#nube-usar-nube', d).addEventListener('click', () => { pedirIgnorarLocal(); location.reload(); });
    $('#nube-mantener', d).addEventListener('click', () => { this.guardar('forzado', { forzar: true, soloSiCambio: false }); });
  }
  ocultarConflicto() { const d = $('#nube-conflicto'); if (d) d.remove(); }

  async cerrarSesion() {
    const b = $('#nube-salir'); if (b) { b.disabled = true; b.textContent = 'Guardando…'; }
    const r = await this.guardarYa('salida');
    if (!r.ok && !r.sinCambios) {
      if (!window.confirm('No se ha podido guardar en la nube. Si sale ahora, el trabajo seguirá en este equipo y se subirá la próxima vez que inicie sesión aquí. ¿Salir de todos modos?')) { if (b) { b.disabled = false; b.textContent = 'Cerrar sesión'; } return; }
    }
    olvidarSesion();
    location.reload();
  }

  // ---------------------------------------------------------------- panel de la profesora
  async abrirPanel() {
    let capa = $('#panel-profesora');
    if (capa) capa.remove();
    capa = document.createElement('div');
    capa.id = 'panel-profesora'; capa.setAttribute('role', 'dialog'); capa.setAttribute('aria-modal', 'true'); capa.setAttribute('aria-labelledby', 'panel-prof-t');
    capa.innerHTML = `<div class="caja"><div class="cab"><h2 id="panel-prof-t">Panel de la profesora: avance del alumnado</h2>
      <div><button type="button" class="btn btn-peq" id="panel-actualizar">Actualizar</button> <button type="button" class="btn btn-peq" id="panel-cerrar">Cerrar</button></div></div>
      <p class="muted" id="panel-msg" role="status">Cargando…</p><div class="tabla-caja"><table><thead><tr><th>Usuario</th><th>Nombre</th><th>Grupo</th><th>Último guardado</th><th>Fecha simulada</th><th>Práctica</th><th>Tamaño</th><th></th></tr></thead><tbody id="panel-filas"></tbody></table></div></div>`;
    document.body.append(capa);
    $('#panel-cerrar', capa).addEventListener('click', () => capa.remove());
    capa.addEventListener('click', (ev) => { if (ev.target === capa) capa.remove(); });
    $('#panel-actualizar', capa).addEventListener('click', () => this.refrescarPanel());
    await this.refrescarPanel();
  }

  async refrescarPanel() {
    const msg = $('#panel-msg'); const tb = $('#panel-filas'); if (!msg || !tb) return;
    msg.textContent = 'Cargando…';
    try {
      const r = await this.cliente.post({ accion: 'listar', token: this.sesion.token });
      const fmt = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : '—');
      const kb = (b) => (b ? (b / 1024 < 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`) : '—');
      tb.innerHTML = r.alumnos.map((a) => `<tr data-usuario="${esc(a.usuario)}"><td>${esc(a.usuario)}</td><td>${esc(a.nombre) || '—'}</td><td>${esc(a.grupo) || '—'}</td>
        <td>${fmt(a.fecha)}</td><td>${esc(a.fecha_sim) || '—'}</td><td>${esc(a.practica) || '—'}</td><td>${kb(a.tamano)}</td>
        <td><button type="button" class="btn btn-peq btn-reiniciar" ${a.tamano ? '' : 'disabled'}>Reiniciar</button></td></tr>`).join('');
      const con = r.alumnos.filter((a) => a.fecha).length;
      msg.textContent = `${con} de ${r.alumnos.length} alumnos han guardado avance.`;
      tb.querySelectorAll('.btn-reiniciar').forEach((b) => b.addEventListener('click', () => this.reiniciar(b)));
    } catch (e) { msg.textContent = `No se pudo cargar la lista: ${e.message}`; }
  }

  async reiniciar(boton) {
    const usuario = boton.closest('tr').dataset.usuario;
    if (boton.dataset.confirmar !== '1') {          // doble pulsación para confirmar (sin diálogos del navegador)
      boton.dataset.confirmar = '1'; boton.textContent = '¿Seguro? Confirmar'; boton.classList.add('peligro');
      setTimeout(() => { if (boton.isConnected) { boton.dataset.confirmar = ''; boton.textContent = 'Reiniciar'; boton.classList.remove('peligro'); } }, 5000);
      return;
    }
    boton.disabled = true;
    try {
      await this.cliente.post({ accion: 'reiniciar_alumno', token: this.sesion.token, usuario });
      await this.refrescarPanel();
      const m = $('#panel-msg'); if (m) m.textContent = `Progreso de ${usuario} reiniciado. Se guardó una copia en Drive (${usuario}.reiniciado.fcp).`;
    } catch (e) { const m = $('#panel-msg'); if (m) m.textContent = `No se pudo reiniciar: ${e.message}`; boton.disabled = false; }
  }
}

function esc(t) { return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ------------------------------------------------------------------------------------------------ botón "Iniciar sesión" (nube opcional)
export function montarBotonEntrar(alPulsar) {
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'nube-entrar'; b.className = 'btn btn-peq nube-entrar'; b.textContent = '☁ Iniciar sesión';
  b.title = 'Inicie sesión para guardar su avance en la nube';
  b.addEventListener('click', alPulsar);
  const cab = $('.cabecera'); const ancla = $('#cab-ws');
  if (cab && ancla && ancla.parentNode === cab) cab.insertBefore(b, ancla);
  else if (cab) cab.append(b);
  else { b.classList.add('nube-flotante'); document.body.append(b); }
}

// ------------------------------------------------------------------------------------------------ nombre y grupo de la práctica desde el login
/** Rellena (si están vacíos) nombre, apellidos y grupo del formulario "Iniciar sesión de práctica" cuando aparece. */
export function prerellenarPractica(usuario) {
  let nombre = (usuario.nombre || '').trim(); let apellidos = '';
  if (nombre.includes(',')) { const [a, n] = nombre.split(','); apellidos = a.trim(); nombre = n.trim(); }
  else if (nombre.includes(' ')) { const i = nombre.indexOf(' '); apellidos = nombre.slice(i + 1).trim(); nombre = nombre.slice(0, i); }
  const poner = (id, v) => {
    const el = document.getElementById(id);
    if (el && v && !el.value && !el.dataset.nubeRelleno) { el.value = v; el.dataset.nubeRelleno = '1'; el.dispatchEvent(new Event('input', { bubbles: true })); }
  };
  const aplicar = () => { poner('pr-nombre', nombre); poner('pr-apellidos', apellidos); poner('pr-grupo', usuario.grupo); };
  aplicar();
  new MutationObserver(aplicar).observe(document.body, { childList: true, subtree: true });
}

// Miniaturas de vehículos para el mapa (estilo «silueta lateral con insignia de aviso»).
// - Siluetas laterales detalladas por segmento, dibujadas con Path2D sobre canvas y prerrenderizadas en sprites (caché).
// - Capa Leaflet propia sobre un <canvas> que, a zoom >= ZOOM_MINIATURAS, pinta solo los vehículos del viewport.
// Espacio de dibujo de cada silueta: 100 x 56 unidades, vehículo mirando a la derecha, suelo en y = 46.

export const ZOOM_MINIATURAS = 11;
export const SEGMENTOS_MINI = ['A-Mini', 'B-Utilitario', 'C-Compacto', 'SUV', 'Monovolumen', 'Furgoneta'];
export const NOMBRES_TIPO = { 'A-Mini': 'Mini', 'B-Utilitario': 'Utilitario', 'C-Compacto': 'Compacto', 'SUV': 'SUV', 'Monovolumen': 'Monovolumen', 'Furgoneta': 'Furgoneta' };
// Variante de motorización dibujada: 0 = térmico (sin marca), 1 = HEV («H»), 2 = PHEV (hoja), 3 = EV (rayo)
export const VARIANTE_MOTOR = { Gasolina: 0, 'Diésel': 0, HEV: 1, PHEV: 2, EV: 3 };
const PROPORCION = 0.56;

// ---------------------------------------------------------------- especificaciones por segmento
// sil: contorno cerrado; ven: cristales; pue: [x, y0, y1] líneas de puerta; tir: tiradores; rue: [x trasera, x delantera, radio, y]
// faro/piloto: [x, y, w, h]; marca: centro del símbolo de motorización; esp: espejo [x, y]
const SPEC = {
  'A-Mini': {
    sil: 'M17 38 L17 31 Q17 27 21 26 L27 25 Q31 12 44 10.5 L58 10.5 Q68 11.5 73 24 L80 26 Q84 28 84 32 L84 38 Q84 41 81 41 L20 41 Q17 41 17 38 Z',
    ven: ['M32.5 24 Q35.5 14.5 44.5 13.5 L50 13.5 L50 24 Z', 'M53.5 13.5 L58 13.5 Q65 14.5 69 24 L53.5 24 Z'],
    pue: [[51.7, 13.5, 40], [26, 28, 38]], tir: [[45.5, 29], [58, 29]], rue: [32, 69, 8, 38],
    faro: [79.5, 28.5, 4.2, 4], piloto: [17, 28, 2.6, 4.4], marca: [46.5, 32.5], esp: [70.5, 24.5],
  },
  'B-Utilitario': {
    sil: 'M12 38 L12 29 Q12 26.5 15 26 L24 14.5 Q26 11.5 30 11.5 L60 11.5 Q67 12 72 19 L78 24.5 L85 26 Q88 27.5 88 31 L88 38 Q88 41 85 41 L15 41 Q12 41 12 38 Z',
    ven: ['M24.8 14.8 L15.5 26 L26 24.6 L26 14.4 Q25.4 14.2 24.8 14.8 Z', 'M30 14 L46.5 14 L46.5 24.6 L28 24.6 Z', 'M50.5 14 L60 14 Q65.5 14.5 69.5 20.5 L72.5 24.6 L50.5 24.6 Z'],
    pue: [[48.4, 13.5, 40], [28, 25, 40], [70, 25, 40]], tir: [[41, 29], [55, 29]], rue: [29, 71, 8.2, 38],
    faro: [83, 28, 4.2, 4], piloto: [12, 28, 2.6, 4.4], marca: [43, 33.5], esp: [74, 24.6],
  },
  'C-Compacto': {
    sil: 'M8 38 L8 28 Q8 25.5 11 25 L30 24 L37 14.5 Q39 12 43 12 L62 12 Q68 12.5 72 18 L78 24 L88 26 Q92 27.5 92 32 L92 38 Q92 41 89 41 L11 41 Q8 41 8 38 Z',
    ven: ['M33.4 23.4 L39.4 15.4 L47.2 15.4 L47.2 23.4 Z', 'M51 15.4 L61.5 15.4 Q66 15.8 69.4 20.2 L73 23.4 L51 23.4 Z'],
    pue: [[49.1, 14.5, 40], [31, 24.5, 40], [70, 24, 40]], tir: [[42, 29], [57, 29]], rue: [26, 74, 8.5, 38],
    faro: [86.5, 28, 4.2, 4], piloto: [8, 27.5, 2.8, 4.4], marca: [44, 33.5], esp: [74.5, 24],
  },
  SUV: {
    sil: 'M8 36 L8 24 Q8 21 11 21 L14 20 L19 9.5 Q20 8 22.5 8 L64 8 Q70 8 73 13 L80 22 L88 24 Q92 25.5 92 29 L92 36 Q92 39 89 39 L11 39 Q8 39 8 36 Z',
    ven: ['M24.6 11.4 L46.4 11.4 L46.4 21.6 L19.4 21.6 L21.6 13.4 Q22.2 11.4 24.6 11.4 Z', 'M50 11.4 L63 11.4 Q67 11.4 69.2 15 L74.4 21.6 L50 21.6 Z'],
    pue: [[48.2, 10.5, 38], [27, 22, 38], [72, 22, 38]], tir: [[41, 28], [56, 28]], rue: [26, 74, 9.6, 36.5],
    faro: [86.5, 25.6, 4.4, 4], piloto: [8, 25, 2.8, 4.6], marca: [45, 30], esp: [75, 21.6],
  },
  Monovolumen: {
    sil: 'M8 38 L8 20 Q8 12 13 9.5 Q15 8 19 8 L58 8 Q64 8 68 12 L81 24 L88 26 Q92 27.5 92 32 L92 38 Q92 41 89 41 L11 41 Q8 41 8 38 Z',
    ven: ['M14.4 13 Q15.4 11.6 17.4 11.6 L30.6 11.6 L30.6 23 L11.4 23 L11.4 18 Q11.4 14.4 14.4 13 Z', 'M34 11.6 L48 11.6 L48 23 L34 23 Z', 'M51.4 11.6 L60.4 11.6 Q63.2 11.6 65.2 13.8 L72.4 23 L51.4 23 Z'],
    pue: [[32.3, 10.5, 40], [49.7, 10.5, 40], [74, 24, 40]], tir: [[36, 28], [53, 28]], rue: [27, 73, 8.4, 38],
    faro: [86.5, 28.5, 4.4, 4], piloto: [8, 27, 2.6, 5], marca: [42, 32], esp: [73, 23.4],
  },
  Furgoneta: {
    sil: 'M6 38 L6 7 Q6 5 8.5 5 L68 5 Q74 5 77 9 L84 21 Q85 22.5 87 23 L91 25 Q94 26.5 94 31 L94 38 Q94 41 91 41 L9 41 Q6 41 6 38 Z',
    ven: ['M66.4 8.6 L72 8.6 Q74 8.6 75.4 11 L80.6 20.6 L66.4 20.6 Z'],
    pue: [[64.5, 6, 40], [30, 6, 40], [52, 6, 40], [11, 6, 40]], tir: [[60, 27], [47, 27]], rue: [24, 76, 8.6, 38],
    faro: [88.8, 28, 4.4, 4.2], piloto: [6, 8, 2.6, 6], marca: [41, 22], esp: [76.8, 20.6],
  },
};
const PATHS = {};
for (const k of Object.keys(SPEC)) { const s = SPEC[k]; PATHS[k] = { sil: new Path2D(s.sil), ven: s.ven.map((v) => new Path2D(v)) }; }
const BOLT = new Path2D('M1.6 -5 L-3 1 L-0.4 1 L-1.8 5.4 L3 -1.4 L0.4 -1.4 Z');
const HOJA = new Path2D('M-3.6 3.6 C-4.6 -1.6 -1.2 -4.8 3.8 -4.6 C4.4 0.6 1.6 4 -3.6 3.6 Z');

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function dibujarCoche(ctx, seg, color, motor) {
  const s = SPEC[seg], P = PATHS[seg];
  const [xt, xd, r, yr] = s.rue;
  // sombra en el suelo
  ctx.fillStyle = 'rgba(0,0,0,0.24)'; ctx.beginPath(); ctx.ellipse(50, 46.4, 41, 2.7, 0, 0, 7); ctx.fill();
  // contorno blanco + carrocería
  ctx.lineJoin = 'round'; ctx.lineWidth = 3.4; ctx.strokeStyle = 'rgba(255,255,255,0.96)'; ctx.stroke(P.sil);
  ctx.fillStyle = color; ctx.fill(P.sil);
  // volumen: luz superior y sombreado inferior
  ctx.save(); ctx.clip(P.sil);
  const g = ctx.createLinearGradient(0, 4, 0, 42);
  g.addColorStop(0, 'rgba(255,255,255,0.30)'); g.addColorStop(0.28, 'rgba(255,255,255,0.05)'); g.addColorStop(0.62, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 100, 46);
  ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(0, 36.6, 100, 6);               // faldón
  if (seg === 'SUV') { ctx.fillStyle = 'rgba(14,18,24,0.62)'; ctx.fillRect(0, 31.6, 100, 9); }   // plásticos de protección
  if (seg === 'Furgoneta') { ctx.fillStyle = 'rgba(255,255,255,0.20)'; ctx.fillRect(0, 25, 100, 1.6); ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(0, 27.6, 100, 0.9); }
  // pasos de rueda
  ctx.fillStyle = '#10151b';
  for (const x of [xt, xd]) { ctx.beginPath(); ctx.arc(x, yr, r + (seg === 'SUV' ? 3.4 : 2.2), 0, 7); ctx.fill(); }
  ctx.restore();
  // cristales con montantes
  const gv = ctx.createLinearGradient(0, 8, 0, 26); gv.addColorStop(0, 'rgba(30,64,104,0.92)'); gv.addColorStop(1, 'rgba(12,28,52,0.88)');
  ctx.fillStyle = gv; for (const v of P.ven) ctx.fill(v);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 0.7;
  for (const v of P.ven) { ctx.save(); ctx.clip(v); ctx.beginPath(); ctx.moveTo(30, 30); ctx.lineTo(48, 8); ctx.moveTo(40, 30); ctx.lineTo(58, 8); ctx.stroke(); ctx.restore(); }
  // líneas de puerta y tiradores
  ctx.strokeStyle = 'rgba(0,0,0,0.38)'; ctx.lineWidth = 0.9; ctx.lineCap = 'round';
  ctx.beginPath(); for (const [x, y0, y1] of s.pue) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); } ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.62)'; for (const [x, y] of s.tir) { rr(ctx, x - 2, y - 0.7, 4, 1.5, 0.7); ctx.fill(); }
  // espejo retrovisor
  ctx.fillStyle = 'rgba(8,12,18,0.82)'; ctx.beginPath(); ctx.ellipse(s.esp[0], s.esp[1], 2.4, 1.6, 0, 0, 7); ctx.fill();
  // extras por tipo
  if (seg === 'SUV') {
    ctx.strokeStyle = '#2c333c'; ctx.lineWidth = 1.7; ctx.beginPath(); ctx.moveTo(25, 5.4); ctx.lineTo(65, 5.4); ctx.stroke();
    ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(28, 5.6); ctx.lineTo(28, 8.4); ctx.moveTo(62, 5.6); ctx.lineTo(62, 8.4); ctx.stroke();
  } else if (seg === 'Furgoneta') {
    ctx.strokeStyle = 'rgba(0,0,0,0.32)'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(30, 27.6); ctx.lineTo(52, 27.6); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.10)'; ctx.fillRect(30.6, 7, 21, 31);
  } else if (seg === 'Monovolumen') {
    ctx.strokeStyle = 'rgba(0,0,0,0.30)'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(33, 25.4); ctx.lineTo(49, 25.4); ctx.stroke();
  } else if (seg === 'C-Compacto') {
    ctx.strokeStyle = 'rgba(0,0,0,0.30)'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(11, 25.4); ctx.lineTo(30.5, 24.4); ctx.stroke();
  }
  // luces
  ctx.fillStyle = '#fff6c9'; rr(ctx, ...s.faro, 1.3); ctx.fill();
  ctx.fillStyle = '#ff3a2e'; rr(ctx, ...s.piloto, 1); ctx.fill();
  // ruedas: arco claro, neumático oscuro, llanta clara y buje
  for (const x of [xt, xd]) {
    ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.beginPath(); ctx.arc(x, yr, r + 1.1, 0, 7); ctx.fill();
    ctx.fillStyle = '#161b21'; ctx.beginPath(); ctx.arc(x, yr, r, 0, 7); ctx.fill();
    ctx.fillStyle = '#d7dde4'; ctx.beginPath(); ctx.arc(x, yr, r * 0.58, 0, 7); ctx.fill();
    ctx.strokeStyle = '#8f99a5'; ctx.lineWidth = 0.9; ctx.beginPath();
    for (let a = 0; a < 5; a++) { const t = a * 1.2566 + 0.3; ctx.moveTo(x + Math.cos(t) * r * 0.2, yr + Math.sin(t) * r * 0.2); ctx.lineTo(x + Math.cos(t) * r * 0.55, yr + Math.sin(t) * r * 0.55); }
    ctx.stroke();
    ctx.fillStyle = '#6d7782'; ctx.beginPath(); ctx.arc(x, yr, r * 0.2, 0, 7); ctx.fill();
  }
  // motorización
  if (motor) {
    ctx.save(); ctx.translate(s.marca[0], s.marca[1]); const k = seg === 'Furgoneta' ? 1.55 : 1.15; ctx.scale(k, k);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (motor === 3) { ctx.fillStyle = '#ffffff'; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.7; ctx.stroke(BOLT); ctx.fill(BOLT); }
    else if (motor === 1) {
      ctx.strokeStyle = 'rgba(0,0,0,0.30)'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(-2.6, -3.2); ctx.lineTo(-2.6, 3.2); ctx.moveTo(2.6, -3.2); ctx.lineTo(2.6, 3.2); ctx.moveTo(-2.6, 0); ctx.lineTo(2.6, 0); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke();
    } else { ctx.fillStyle = '#ffffff'; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.7; ctx.stroke(HOJA); ctx.fill(HOJA); ctx.strokeStyle = color; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(-3, 3.2); ctx.lineTo(2.2, -2.8); ctx.stroke(); }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- sprites (caché)
export function crearSprite(seg, color, motor, izquierda, ancho, dpr = 1) {
  const w = Math.max(8, Math.round(ancho * dpr)), h = Math.max(5, Math.round(ancho * PROPORCION * dpr));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.scale(w / 100, h / 56);
  if (izquierda) { ctx.translate(100, 0); ctx.scale(-1, 1); }
  dibujarCoche(ctx, seg, color, motor);
  return c;
}
export function crearInsignia(texto, radio, dpr = 1) {
  const d = Math.ceil((radio * 2 + 4) * dpr);
  const c = document.createElement('canvas'); c.width = d; c.height = d;
  const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
  const m = radio + 2;
  ctx.fillStyle = '#d6362f'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.4, radio * 0.2);
  ctx.beginPath(); ctx.arc(m, m, radio, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = `700 ${Math.round(radio * (texto.length > 1 ? 1.05 : 1.3))}px "Segoe UI", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(texto, m, m + radio * 0.06);
  return c;
}
/** Dibuja en un canvas de muestra (leyenda, capturas). */
export function dibujarMuestra(canvas, seg, color, { motor = 0, izquierda = false, alertas = 0, ancho = 40, dpr = window.devicePixelRatio || 1 } = {}) {
  const m = Math.ceil(ancho * 0.14);
  canvas.width = Math.round((ancho + m) * dpr); canvas.height = Math.round((ancho * PROPORCION + m) * dpr);
  canvas.style.width = `${ancho + m}px`; canvas.style.height = `${ancho * PROPORCION + m}px`;
  const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, canvas.width, canvas.height);
  const s = crearSprite(seg, color, motor, izquierda, ancho, dpr);
  ctx.drawImage(s, 0, Math.round(m * dpr), s.width, s.height);
  if (alertas > 0) { const r = Math.max(6, ancho * 0.2); const b = crearInsignia(alertas > 9 ? '9+' : String(alertas), r, dpr); ctx.drawImage(b, Math.round((ancho + m - 2 * r - 4) * dpr), 0, b.width, b.height); }
}

// ---------------------------------------------------------------- capa Leaflet
const R2D = Math.PI / 180;
export function tamanoPorZoom(z) { const t = Math.min(1, Math.max(0, (z - ZOOM_MINIATURAS) / 3)); return 2 * Math.round((22 + 18 * t) / 2); }

/**
 * cfg: { flota (objeto con n, lat, lon, est), colores: string[7], datos: () => ({seg, motor, alertas, dtc}) | null, visible: () => Uint8Array|null,
 *        dir: () => Uint8Array (1 = hacia el oeste), seleccionado: () => índice|-1, tooltip: (i) => html, onClick: (i), onModo: (activa) }
 */
export function crearCapaMiniaturas(L, cfg) {
  const Capa = L.Layer.extend({
    initialize() {
      this.activa = false; this.sprites = new Map(); this.insignias = new Map(); this.dpr = window.devicePixelRatio || 1;
      this.mx = new Float64Array(0); this.my = new Float64Array(0);
      this.px = new Float32Array(0); this.py = new Float32Array(0); this.idx = new Int32Array(0); this.n = 0; this.tam = 22;
      this.tiempos = []; this.pendiente = false; this.hover = -1; this.oculta = false;
      this.tip = L.tooltip({ direction: 'top', offset: [0, -6], opacity: 0.95 });
    },
    onAdd(mapa) {
      this._mapa = mapa;
      const pane = mapa.getPane('miniaturas') || mapa.createPane('miniaturas');
      pane.style.zIndex = 500; pane.style.pointerEvents = 'none';
      this.canvas = L.DomUtil.create('canvas', 'capa-miniaturas', pane);
      this.canvas.setAttribute('aria-hidden', 'true');
      this.ctx = this.canvas.getContext('2d');
      this._modo(); this.pedir();
    },
    onRemove() { L.DomUtil.remove(this.canvas); this._mapa.closeTooltip(this.tip); },
    getEvents() {
      return { move: this.pedir, zoom: this._alZoom, zoomstart: this._alZoomIni, zoomend: this._alZoomFin, resize: this.pedir, click: this._alClic, mousemove: this._alRaton, mouseout: this._alSalir };
    },
    _alZoomIni() { this.canvas.style.opacity = '0'; },
    _alZoom() { this._modo(); },
    _alZoomFin() { this.canvas.style.opacity = ''; this._modo(); this.pedir(); },
    _modo() {
      const a = this._mapa.getZoom() >= ZOOM_MINIATURAS;
      if (a !== this.activa) { this.activa = a; if (!a) { this.n = 0; this.hover = -1; this._mapa.closeTooltip(this.tip); } cfg.onModo?.(a); }
      this.tam = tamanoPorZoom(this._mapa.getZoom());
    },
    /** Recalcula la proyección Mercator normalizada (todos o los índices dados). */
    actualizarPosiciones(indices) {
      const f = cfg.flota;
      if (!indices || this.mx.length !== f.n) { this.mx = new Float64Array(f.n); this.my = new Float64Array(f.n); indices = null; }
      const un = (i) => { const s = Math.sin(f.lat[i] * R2D); this.mx[i] = (f.lon[i] + 180) / 360; this.my[i] = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
      if (indices) for (let j = 0; j < indices.length; j++) un(indices[j]); else for (let i = 0; i < f.n; i++) un(i);
    },
    pedir() {
      if (this.pendiente || !this._mapa) return;
      this.pendiente = true;
      requestAnimationFrame(() => { this.pendiente = false; this.pintar(); });
    },
    _sprite(seg, est, motor, izq) {
      let tabla = this.sprites.get(this.tam);
      if (!tabla) { if (this.sprites.size > 6) this.sprites.clear(); tabla = new Array(6 * 7 * 4 * 2); this.sprites.set(this.tam, tabla); }
      const k = (((seg * 7 + est) * 4 + motor) * 2) + izq;
      return tabla[k] || (tabla[k] = crearSprite(SEGMENTOS_MINI[seg], cfg.colores[est], motor, !!izq, this.tam, this.dpr));
    },
    _insignia(txt) {
      const r = Math.max(6, Math.round(this.tam * 0.2)); const k = `${txt}|${r}`;
      let b = this.insignias.get(k); if (!b) { if (this.insignias.size > 200) this.insignias.clear(); b = crearInsignia(txt, r, this.dpr); this.insignias.set(k, b); }
      return { b, r };
    },
    pintar() {
      const mapa = this._mapa; if (!mapa || !this.canvas) return;
      const t0 = performance.now();
      const tam = mapa.getSize(); const dpr = window.devicePixelRatio || 1;
      if (dpr !== this.dpr) { this.dpr = dpr; this.sprites.clear(); this.insignias.clear(); }
      const W = Math.round(tam.x * dpr), H = Math.round(tam.y * dpr);
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; this.canvas.style.width = `${tam.x}px`; this.canvas.style.height = `${tam.y}px`; }
      L.DomUtil.setPosition(this.canvas, mapa._getMapPanePos().multiplyBy(-1));
      const ctx = this.ctx; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
      this._modo();
      const f = cfg.flota, d = cfg.datos(), vis = cfg.visible();
      if (!this.activa || !d || !vis || !tam.x || !f.n) { this.n = 0; window.__fleet.nMiniaturas = 0; return; }
      if (this.mx.length !== f.n) this.actualizarPosiciones(null);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const z = mapa.getZoom(), esc = 256 * Math.pow(2, z), o = mapa.getPixelBounds().min;
      const ox = o.x, oy = o.y, w = this.tam, h = w * PROPORCION, mw = w * 0.6, mh = h;
      if (this.px.length < f.n) { this.px = new Float32Array(f.n); this.py = new Float32Array(f.n); this.idx = new Int32Array(f.n); }
      const dir = cfg.dir(), sel = cfg.seleccionado(), px = this.px, py = this.py, idx = this.idx;
      let n = 0, nIns = 0;
      for (let i = 0; i < f.n; i++) {
        if (!vis[i]) continue;
        const x = this.mx[i] * esc - ox, y = this.my[i] * esc - oy;
        if (x < -mw || y < -mh || x > tam.x + mw || y > tam.y + mh) continue;
        px[n] = x; py[n] = y; idx[n] = i; n++;
        const s = this._sprite(d.seg[i], f.est[i], d.motor[i], dir[i] ? 1 : 0);
        ctx.drawImage(s, Math.round(x - w / 2), Math.round(y - h / 2), w, s.height / dpr);
      }
      this.n = n;
      // insignias aparte (por encima de todos los coches) y selección
      for (let j = 0; j < n; j++) {
        const i = idx[j]; const c = d.alertas[i] + d.dtc[i];
        if (c > 0) { const { b, r } = this._insignia(c > 9 ? '9+' : String(c)); ctx.drawImage(b, Math.round(px[j] + w / 2 - r - 2 - r * 0.2), Math.round(py[j] - h / 2 - r - 2 + r * 0.55), b.width / dpr, b.height / dpr); nIns++; }
        if (i === sel) { ctx.strokeStyle = '#ffcc00'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.roundRect(Math.round(px[j] - w / 2) - 3, Math.round(py[j] - h / 2) - 3, w + 6, h + 6, 6); ctx.stroke(); }
      }
      window.__fleet.nMiniaturas = n; window.__fleet.nInsignias = nIns;
      const dt = performance.now() - t0;
      this.tiempos.push(dt); if (this.tiempos.length > 120) this.tiempos.shift();
      let s = 0; for (const v of this.tiempos) s += v;
      window.__fleet.msMiniaturas = s / this.tiempos.length; window.__fleet.msMiniaturasUltimo = dt; window.__fleet.nPintadosMiniaturas = (window.__fleet.nPintadosMiniaturas || 0) + 1;
    },
    /** Índice del vehículo bajo un punto del contenedor (el último dibujado = el de encima), o -1. */
    golpe(p) {
      if (!this.activa) return -1;
      const w = this.tam, h = w * PROPORCION;
      for (let j = this.n - 1; j >= 0; j--) { if (Math.abs(p.x - this.px[j]) <= w / 2 && Math.abs(p.y - this.py[j]) <= h / 2) return this.idx[j]; }
      return -1;
    },
    posicion(i) { for (let j = 0; j < this.n; j++) if (this.idx[j] === i) return { x: this.px[j], y: this.py[j] }; return null; },
    _alClic(ev) { const i = this.golpe(ev.containerPoint); if (i >= 0) cfg.onClick(i); },
    _alRaton(ev) {
      const i = this.golpe(ev.containerPoint); const c = this._mapa.getContainer();
      c.classList.toggle('sobre-miniatura', i >= 0);
      if (i === this.hover) return;
      this.hover = i;
      if (i < 0) { this._mapa.closeTooltip(this.tip); return; }
      const j = this.idx.subarray(0, this.n).indexOf(i);
      const ll = this._mapa.containerPointToLatLng(L.point(this.px[j], this.py[j] - this.tam * PROPORCION / 2));
      this.tip.setLatLng(ll).setContent(cfg.tooltip(i)); this._mapa.openTooltip(this.tip);
    },
    _alSalir() { this.hover = -1; this._mapa.closeTooltip(this.tip); this._mapa.getContainer().classList.remove('sobre-miniatura'); },
  });
  return new Capa();
}

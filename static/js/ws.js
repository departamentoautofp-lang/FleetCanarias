// Cliente WebSocket de telemetría con reconexión automática y retroceso exponencial.
import { aplicarTrama, fijarWs } from './estado.js';

let socket = null;
let intento = 0;
let temporizador = null;
let detenido = false;

// Versión web (sin servidor): la telemetría llega por mensajes del Web Worker en lugar de un WebSocket.
function alRecibir(datos) {
  let t;
  try { t = JSON.parse(datos); } catch { return; }
  if (t.tipo === 'completa' || t.tipo === 'delta') {
    if (aplicarTrama(t) === false) enviarWS({ accion: 'completa' });
  }
}

export function conectarWS() {
  detenido = false;
  if (window.FLEET_WEB) {
    fijarWs('conectando');
    window.FLEET_WEB.abrirTelemetria(alRecibir).then(() => fijarWs('conectado'), () => fijarWs('desconectado'));
    return;
  }
  abrir();
}
export function enviarWS(obj) {
  if (window.FLEET_WEB) { window.FLEET_WEB.enviarTelemetria(JSON.stringify(obj)); return true; }
  if (socket && socket.readyState === WebSocket.OPEN) { socket.send(JSON.stringify(obj)); return true; }
  return false;
}
export function cerrarWS() {
  detenido = true;
  clearTimeout(temporizador);
  if (window.FLEET_WEB) { window.FLEET_WEB.cerrarTelemetria(); return; }
  if (socket) socket.close();
}

function abrir() {
  clearTimeout(temporizador);
  fijarWs('conectando');
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  try {
    socket = new WebSocket(`${proto}://${location.host}/ws/telemetria`);
  } catch {
    reintentar();
    return;
  }
  socket.onopen = () => { intento = 0; fijarWs('conectado'); };
  socket.onmessage = (ev) => {
    let t;
    try { t = JSON.parse(ev.data); } catch { return; }
    if (t.tipo === 'completa' || t.tipo === 'delta') {
      if (aplicarTrama(t) === false) enviarWS({ accion: 'completa' });
    }
  };
  socket.onerror = () => { /* el cierre dispara la reconexión */ };
  socket.onclose = () => {
    fijarWs('desconectado');
    if (!detenido) reintentar();
  };
}

function reintentar() {
  intento += 1;
  const espera = Math.min(15000, 500 * 2 ** Math.min(intento, 6)) * (0.8 + Math.random() * 0.4);
  temporizador = setTimeout(abrir, espera);
}

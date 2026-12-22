// Tutorial P0: avisa al servidor de las pantallas y funciones que usa el alumno para marcar sus pasos.
import { api } from './api.js';
import * as E from './estado.js';

const enviados = new Set();

export function marcar(evento) {
  const s = E.sesion();
  if (!s || !s.id || s.practica !== 'P0') return;
  const clave = `${s.id}|${s.inicio}|${evento}`;
  if (enviados.has(clave)) return;
  enviados.add(clave);
  api.practicas.evento(evento).then((r) => {
    if (!r.disponible) enviados.delete(clave);
    else E.emit('tutorial', evento);
  }).catch(() => enviados.delete(clave));
}

// Marca el evento cuando el elemento llega a verse en pantalla (p. ej. un apartado de la ficha).
export function marcarAlVer(elemento, evento) {
  if (E.sesion()?.practica !== 'P0' || !window.IntersectionObserver) return;
  const obs = new IntersectionObserver((entradas) => {
    if (entradas.some((x) => x.isIntersecting)) { marcar(evento); obs.disconnect(); }
  }, { threshold: 0.4 });
  obs.observe(elemento);
}

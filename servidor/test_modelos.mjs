// Ejecutar: node test_modelos.mjs
import assert from 'node:assert/strict';
import { potenciaVuelo, reynolds, sustentacion, pulsoServo, softmax, decidir, valorPredictivo, frecuenciaAparente, bytesImagen, recorridoLoop } from './static/modelos.js';

const cerca = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// Potencia inducida: T = m g, S = pi b^2 / 4, v = T / (2 rho V S), P = k T v.
const h = potenciaVuelo({ masa_g: 60, b_m: 0.36, V: 10, rho: 1.225 });
cerca(h.peso, 0.5886, 1e-4);
cerca(h.disco, 0.10179, 1e-4);
cerca(h.velocidadInducida, 0.23602, 1e-3);
cerca(h.potencia, 0.16671, 1e-3);
cerca(h.especifica, h.potencia / 0.06);
assert.ok(potenciaVuelo({ masa_g: 60, b_m: 0.36, V: 10, rho: 0.82 }).potencia > h.potencia);
assert.ok(potenciaVuelo({ masa_g: 60, b_m: 0.36, V: 15, rho: 1.225 }).potencia < h.potencia);
cerca(reynolds(10, 0.06), 40000, 1);

// La sustentacion promedio de un ciclo iguala al peso y ocurre en la bajada.
let bajada = 0, subida = 0;
const N = 200000;
for (let i = 0; i < N; i++) {
  const fase = 2 * Math.PI * (i + 0.5) / N;
  const L = sustentacion(fase) / N;
  if (Math.cos(fase) >= 0) bajada += L; else subida += L;
}
cerca(bajada + subida, 1);
cerca(subida, 0);

// Coincide con el firmware.
assert.deepEqual(pulsoServo(0), { us: 500, duty: 409, porcentaje: 2.5 });
assert.equal(pulsoServo(90).us, 1450);
assert.equal(pulsoServo(90).duty, 1187);
assert.equal(pulsoServo(180).us, 2400);
assert.equal(pulsoServo(300).us, 2400);

cerca(softmax([1, 1, 1, 1])[0], 0.25);
cerca(softmax([2, 0, -1, 0.5]).reduce((a, b) => a + b), 1);

const esAve = [true, true, true, false];
assert.deepEqual(decidir([0.8, 0.1, 0.05, 0.05], esAve, 0.75), { clase: 0, piso: 1 });
assert.deepEqual(decidir([0.1, 0.1, 0.78, 0.02], esAve, 0.75), { clase: 2, piso: 3 });
assert.deepEqual(decidir([0.7, 0.1, 0.1, 0.1], esAve, 0.75), { clase: -1, piso: 0 });
assert.deepEqual(decidir([0.01, 0.01, 0.01, 0.97], esAve, 0.75), { clase: -1, piso: 0 });
// Una clase sin ave intermedia no consume piso, como pisoDeClase().
assert.deepEqual(decidir([0.01, 0.01, 0.97, 0.01], [true, false, true, false], 0.75), { clase: 2, piso: 2 });

const v = valorPredictivo({ prevalencia: 0.01, sensibilidad: 0.9, especificidad: 0.95 });
cerca(v.vp, 90);
cerca(v.fp, 495);
cerca(v.fn, 10);
cerca(v.vpp, 90 / 585);

assert.equal(frecuenciaAparente(40, 40), 0);
assert.equal(frecuenciaAparente(40, 38), 2);
assert.equal(frecuenciaAparente(10, 30), 10);
assert.equal(bytesImagen(320, 240, 3, 1), 230400);

// El recorrido de la guia sigue las mismas ramas del firmware.
const funciones = o => recorridoLoop(o).map(p => p.funcion);
assert.ok(funciones({ etiqueta: 'Rusty Blackbird', confianza: 0.9, ordenWeb: false }).includes('moverServo(0, 90)'));
assert.ok(funciones({ etiqueta: 'Red-cockaded Woodpecker', confianza: 0.9, ordenWeb: false }).includes('moverServo(2, 90)'));
assert.ok(!funciones({ etiqueta: 'Rusty Blackbird', confianza: 0.75, ordenWeb: false }).includes('moverServo(0, 90)'));
assert.ok(!funciones({ etiqueta: 'fondo', confianza: 0.99, ordenWeb: false }).some(f => f.startsWith('moverServo')));
assert.ok(!funciones({ etiqueta: 'Otra ave sin nivel', confianza: 0.9, ordenWeb: false }).some(f => f.startsWith('moverServo')));
assert.ok(funciones({ etiqueta: 'fondo', confianza: 0.99, ordenWeb: true }).includes('moverServo(1, 90)'));

console.log('OK: modelos');

// Modo prueba: mismas respuestas que el servidor, sin tocar datos reales.
import { crearPrueba } from './static/prueba.js';
{
  let reloj = Date.UTC(2026, 10, 8, 17, 0, 0);
  const especies = [{ nombre: 'A' }, { nombre: 'B' }, { nombre: 'C' }];
  const p = crearPrueba({ especies, imagen: () => 'data:', ahora: () => reloj, azar: () => 0.5, semilla: 0 });
  assert.equal(p.api('/api/estado').datos.control, true);
  assert.equal(p.api('/api/abrir/2').ok, true);
  assert.equal(p.api('/api/estado').datos.abierta, 2);
  assert.equal(p.api('/api/abrir/1').codigo, 409);
  reloj += 3100;
  assert.equal(p.api('/api/estado').datos.abierta, 0);
  assert.equal(p.api('/api/estadisticas').datos.manuales, 1);
  assert.equal(p.api('/api/estadisticas').datos.visitas_total, 0);
  assert.equal(p.api('/api/eventos').datos[0].fecha, '2026-11-08 12:00:00');
  assert.equal(p.detectar(0), true);
  assert.equal(p.detectar(1), false);
  const s = p.api('/api/estadisticas').datos;
  assert.equal(s.hoy, '2026-11-08');
  assert.equal(s.visitas_hoy, 1);
  assert.deepEqual(s.por_ave, [['A', 1]]);
  assert.deepEqual(s.aves_por_piso, [[1, 'A']]);
  assert.deepEqual(s.por_piso, { 1: 1, 2: 1 });
  assert.equal(p.api('/api/otra').codigo, 404);
  reloj += 5100 + 20000;
  assert.equal(p.api('/api/estado').datos.ultimo_id, 3, 'llega un ave sola');
  assert.equal(p.pisoAbierto() > 0, true);
  console.log('OK: modo prueba');
}

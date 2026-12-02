// Guia interna: escenas 3D, diagrama de pines y lista de tareas.
import * as THREE from 'three';
import { Visor, crearEdificio, crearServo } from '/static/lab3d.js';
import { pulsoServo, recorridoLoop } from '/static/modelos.js';
import { ESPECIES } from '/static/especies.js';

const $ = id => document.getElementById(id);

/* ---------- Tareas ---------- */
const GUARDADO = 'guia-mecatronica-tareas';
const marcadas = new Set(JSON.parse(localStorage.getItem(GUARDADO) || '[]'));
const tareas = [...document.querySelectorAll('input.tarea')];
function pintarProgreso() {
  const hechas = tareas.filter(t => t.checked).length;
  $('progresoTexto').textContent = `${hechas} de ${tareas.length} tareas`;
  $('progresoBarra').style.width = `${hechas / tareas.length * 100}%`;
}
tareas.forEach((t, i) => {
  t.checked = marcadas.has(i);
  t.onchange = () => {
    t.checked ? marcadas.add(i) : marcadas.delete(i);
    localStorage.setItem(GUARDADO, JSON.stringify([...marcadas]));
    pintarProgreso();
  };
});
pintarProgreso();

/* ---------- Recorrido de una vuelta de loop() ---------- */
function pintarTraza() {
  const confianza = Number($('trzConf').value);
  $('trzConfV').textContent = `${Math.round(confianza * 100)} %`;
  $('traza').replaceChildren(...recorridoLoop({ etiqueta: $('trzClase').value, confianza, ordenWeb: $('trzWeb').checked }).map(({ funcion, texto, clave }) => {
    const li = document.createElement('li');
    if (clave) li.className = 'clave';
    const code = document.createElement('code');
    code.textContent = funcion;
    li.append(code, ` · ${texto}`);
    return li;
  }));
}
['trzClase', 'trzConf', 'trzWeb'].forEach(id => { $(id).oninput = pintarTraza; });
pintarTraza();

/* ---------- Diagrama de pines: vista desde el lado de la camara ---------- */
const FRENTE = [['5V', 'Energía +5 V', 'r'], ['GND', 'Tierra', 'n'], ['IO12', 'No usar', 'g'], ['IO13', 'Servo piso 1', 'o'], ['IO15', 'Servo piso 3', 'o'], ['IO14', 'Servo piso 2', 'o'], ['IO2', 'No usar', 'g'], ['IO4', 'No usar', 'g']];
const ATRAS = [['3V3', 'No conectar', 'g'], ['IO16', 'No usar', 'g'], ['IO0', 'Modo carga', 'a'], ['GND', 'Tierra', 'n'], ['VCC', 'No conectar', 'g'], ['U0R', 'Va a TX del programador', 'c'], ['U0T', 'Va a RX del programador', 'c'], ['GND', 'Tierra', 'n']];
const COLOR = { r: '#d4352b', n: '#14130f', g: '#6a665f', o: '#f06b30', a: '#e2ac3c', c: '#6fa3d9' };
const TINTA = { r: '#fff', n: '#ece5d7', g: '#fff', o: '#1d1b18', a: '#1d1b18', c: '#1d1b18' };
function texto(x, y, valor, extra = '') { return `<text x="${x}" y="${y}" ${extra}>${valor}</text>`; }
let svg = '<rect x="250" y="16" width="180" height="340" fill="#14130f" stroke="#ece5d7"/>';
svg += '<rect x="295" y="26" width="90" height="90" fill="#8b8b85"/><circle cx="340" cy="71" r="26" fill="#14130f" stroke="#555"/><circle cx="340" cy="71" r="11" fill="#2a2a2a"/>';
svg += '<rect x="315" y="120" width="50" height="60" fill="#e2ac3c"/><rect x="280" y="190" width="120" height="34" fill="#ece5d7"/>';
svg += texto(340, 300, 'ESP32-CAM', 'text-anchor="middle" fill="#ece5d7" font-size="17" font-weight="700"');
svg += texto(340, 320, 'cámara hacia ti', 'text-anchor="middle" fill="#a69d8b" font-size="12"');
FRENTE.forEach(([pin, papel, c], i) => {
  const y = 66 + i * 36;
  svg += `<circle cx="266" cy="${y}" r="6" fill="#e2ac3c"/><rect x="176" y="${y - 13}" width="66" height="26" fill="${COLOR[c]}" stroke="#ece5d7" stroke-width=".5"/>`;
  svg += texto(209, y + 5, pin, `text-anchor="middle" fill="${TINTA[c]}" font-size="14" font-weight="600"`);
  svg += texto(168, y + 5, papel, 'text-anchor="end" fill="#ece5d7" font-size="13"');
});
ATRAS.forEach(([pin, papel, c], i) => {
  const y = 66 + i * 36;
  svg += `<circle cx="414" cy="${y}" r="6" fill="#e2ac3c"/><rect x="438" y="${y - 13}" width="66" height="26" fill="${COLOR[c]}" stroke="#ece5d7" stroke-width=".5"/>`;
  svg += texto(471, y + 5, pin, `text-anchor="middle" fill="${TINTA[c]}" font-size="14" font-weight="600"`);
  svg += texto(512, y + 5, papel, 'fill="#ece5d7" font-size="13"');
});
$('pinout').innerHTML = svg;

/* ---------- Edificio ---------- */
const escenas = [];
function iniciar(caja, crear) {
  try {
    const escena = crear();
    escenas.push(escena);
    new IntersectionObserver(([e]) => escena.visor.activar(e.isIntersecting), { rootMargin: '120px' }).observe(caja);
    return escena;
  } catch (error) {
    console.error(error);
    caja.textContent = 'Tu navegador no pudo iniciar el 3D. El texto de la guía sigue siendo válido.';
    return null;
  }
}
const edificio = iniciar($('escenaEdificio'), () => crearEdificio($('escenaEdificio'), ESPECIES, { alSimular() {} }));
let cierre;
document.querySelectorAll('[data-piso]').forEach(b => {
  b.onclick = () => {
    clearTimeout(cierre);
    edificio?.setAbierta(0);
    setTimeout(() => edificio?.setAbierta(Number(b.dataset.piso)), 60);
    cierre = setTimeout(() => edificio?.setAbierta(0), 3500);
  };
});

/* ---------- Servo y PWM ---------- */
const servo = iniciar($('escenaServo'), () => crearServo($('escenaServo')));
function pintarServo() {
  const angulo = Number($('srvA').value), s = pulsoServo(angulo);
  $('srvAv').textContent = `${angulo}°`;
  $('srvUs').textContent = `${s.us} µs`;
  servo?.setAngulo(angulo);
}
$('srvA').oninput = pintarServo;
pintarServo();

/* ---------- Circuito paso a paso (proporciones exageradas para ver los pines) ---------- */
const X = col => -7.25 + col * 0.5;
const FILAS = { a: 2.75, b: 2.25, c: 1.75, d: 1.25, e: 0.75, f: -0.75, g: -1.25, h: -1.75, i: -2.25, j: -2.75 };
const hueco = (col, fila) => new THREE.Vector3(X(col), 0.62, FILAS[fila]);
const riel = (signo, col) => new THREE.Vector3(X(col), 0.62, signo === '+' ? 4.0 : 4.5);
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.65, ...extra });
function caja(ancho, alto, fondo, color, x, y, z, extra) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(ancho, alto, fondo), mat(color, extra));
  m.position.set(x, y, z);
  return m;
}
const CABLE = { rojo: 0xd4352b, negro: 0x14130f, cafe: 0x7a4a26, naranja: 0xf06b30, azul: 0x4f8fd9, amarillo: 0xe2ac3c };
function cable(a, b, color, alto = 1.3) {
  const puntos = [a, a.clone().setY(a.y + alto), a.clone().lerp(b, 0.5).setY(Math.max(a.y, b.y) + alto * 1.15), b.clone().setY(b.y + alto), b];
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(puntos), 40, 0.075, 7), mat(CABLE[color]));
}

const PASOS = [
  { t: 'Conoce el protoboard', d: 'Dentro del protoboard hay tiras de metal. Los 5 huecos de una misma columna (a–e o f–j) están unidos entre sí. Las dos líneas largas de los costados, + y −, también: son las “rieles” de energía.', v: [0, 3.3, 0], z: 1, e: [] },
  { t: 'Coloca la placa', d: 'Sin nada conectado a la energía, inserta la ESP32-CAM cruzando el canal central, con los pines 5V y 3V3 hacia la izquierda de la imagen. Empuja parejo por ambos lados para no doblar los pines.', v: [-2.5, 1, 0], z: 1.7, e: [['5V', [X(6), 1.8, FILAS.c + 0.2]], ['3V3', [X(6), 1.8, FILAS.h - 0.2]]] },
  { t: 'Etapa de carga: une las tierras', d: 'Conecta GND del programador FTDI al pin GND de la placa. Siempre empieza por la tierra. Deja el USB del programador desconectado.', v: [-3.5, 1, -2.5], z: 1.3, e: [['GND FTDI', [-7.1, 1.3, -8.1]], ['GND placa', [X(13), 1.8, FILAS.h - 0.2]]] },
  { t: 'Etapa de carga: energía', d: 'Pon el jumper del programador en 5V. Une su VCC con el pin 5V de la placa. Solo el programador alimenta la placa durante la carga: no conectes la fuente externa ni los servos.', v: [-3.5, 1, -1.5], z: 1.3, e: [['VCC FTDI', [-8.1, 1.3, -8.1]], ['5V placa', [X(6), 1.8, FILAS.c + 0.2]]] },
  { t: 'Etapa de carga: datos', d: 'Los datos se cruzan: TX del programador va a U0R de la placa, y RX va a U0T. Lo que uno transmite, el otro lo recibe.', v: [-3.5, 1, -2.5], z: 1.3, e: [['TX → U0R', [X(11), 1.8, FILAS.h - 0.2]], ['RX → U0T', [X(12) + 0.6, 2.4, FILAS.h - 0.2]]] },
  { t: 'Etapa de carga: puente IO0', d: 'Con un cable corto une IO0 con el GND que está a su lado. Esto le dice a la placa “prepárate para recibir un programa”. Sin este puente la carga falla.', v: [-2.5, 1, -2], z: 1.9, e: [['IO0', [X(8), 1.8, FILAS.h - 0.2]], ['GND', [X(9) + 0.25, 1.8, FILAS.h - 0.2]]] },
  { t: 'Carga el programa', d: 'Conecta el USB a la laptop, presiona RST en la placa y luego Upload en Arduino IDE. Cuando termine: desconecta el USB, quita el puente IO0 y vuelve a conectar para comprobar que arranca.', v: [-3.5, 1, -2.5], z: 1.1, e: [['USB a la laptop', [-7.4, 1.5, -9.4]]] },
  { t: 'Retira el programador', d: 'Desconecta el USB y quita los 4 cables del programador y el puente IO0. Desde aquí empieza el circuito final. Nunca conectes a la vez la fuente externa y el 5V del programador.', v: [0, 3.3, 0], z: 1, e: [] },
  { t: 'Conecta la fuente a las rieles', d: 'Con la fuente APAGADA, lleva su positivo a la riel + y su negativo a la riel −. Revisa dos veces la polaridad.', v: [5, 1, 4], z: 1.2, e: [['+ 5 V', [X(28), 1.5, 4.0]], ['−', [X(29) + 0.6, 1.5, 4.5]]] },
  { t: 'Alimenta la placa', d: 'Rojo: del pin 5V a la riel +. Negro: del pin GND a la riel −. Así placa y servos comparten la misma tierra, que es indispensable para que la señal funcione.', v: [-3.5, 1, 2.5], z: 1.7, e: [['5V → +', [X(6) - 0.4, 1.8, 3]], ['GND → −', [X(7) + 0.4, 1.8, 3]]] },
  { t: 'Servo del piso 1', d: 'Naranja (señal) a la columna de IO13. Rojo a la riel +. Café a la riel −. Los colores del cable pueden variar: comprueba con la hoja de tu servo.', v: [-3, 1, 5.5], z: 1.15, e: [['IO13', [X(9), 1.8, FILAS.c + 0.2]], ['Piso 1', [-5, 2, 9]]] },
  { t: 'Servo del piso 2', d: 'Igual que el anterior, pero la señal va a la columna de IO14. Rojo y café van a las mismas rieles.', v: [-1.5, 1, 5.5], z: 1.15, e: [['IO14', [X(11), 1.8, FILAS.c + 0.2]], ['Piso 2', [0, 2, 9]]] },
  { t: 'Servo del piso 3', d: 'Señal a la columna de IO15. No inviertas IO14 e IO15: en la placa IO15 está antes que IO14.', v: [0, 1, 5.5], z: 1.15, e: [['IO15', [X(10), 1.8, FILAS.c + 0.2]], ['Piso 3', [5, 2, 9]]] },
  { t: 'Capacitor de respaldo', d: 'Recomendado: un electrolítico de 470 a 1000 µF, 10 V o más, entre las rieles. La patita larga va a +; la franja marcada va a −. Absorbe los picos de corriente al mover un servo.', v: [6, 1, 4], z: 1.5, e: [['Capacitor', [X(26), 2.2, 4.25]]] },
  { t: 'Revisa y enciende', d: 'Compara cada cable con la tabla de conexiones. No debe haber nada en 3V3 ni VCC. Enciende la fuente: los servos pueden dar un pequeño tirón y deben quedar cerrados.', v: [0, 3, 2], z: 0.9, e: [] },
];

function crearCircuito(caja3d) {
  const visor = new Visor(caja3d, { ortografica: true, posicion: [12, 18, 18], objetivo: [0, 3.3, 0], tamano: 9.5 });
  visor.controls.maxPolarAngle = Math.PI / 2 - 0.1;
  const OFFSET = new THREE.Vector3(12, 16, 18);
  const piezas = [];
  const poner = (obj, desde, hasta = 99) => { visor.scene.add(obj); piezas.push({ obj, desde, hasta }); return obj; };

  poner(caja(32, 0.3, 28, 0x3a352c, 0, -0.15, 1.5), 0);
  poner(caja(15.6, 0.6, 10.2, 0xece5d7, 0, 0.3, 0), 0);
  poner(caja(15.2, 0.02, 0.6, 0xb8ae99, 0, 0.61, 0), 0);
  for (const [z, c] of [[3.7, 0xd4352b], [4.8, 0x2a78d6], [-3.7, 0xd4352b], [-4.8, 0x2a78d6]]) poner(caja(15, 0.02, 0.05, c, 0, 0.61, z), 0);

  const zonas = [...Object.values(FILAS).map(z => [z, 30]), [4, 30], [4.5, 30], [-4, 30], [-4.5, 30]];
  const totalHuecos = zonas.reduce((n, [, c]) => n + c, 0);
  const huecos = new THREE.InstancedMesh(new THREE.BoxGeometry(0.17, 0.02, 0.17), new THREE.MeshBasicMaterial({ color: 0x3a352c }), totalHuecos);
  const m4 = new THREE.Matrix4();
  let n = 0;
  for (const [z, columnas] of zonas) for (let c = 0; c < columnas; c++) huecos.setMatrixAt(n++, m4.setPosition(X(c), 0.62, z));
  poner(huecos, 0);

  poner(caja(0.34, 0.05, 2.35, 0xf06b30, X(2), 0.64, 1.75, { transparent: true, opacity: 0.75 }), 0, 0);
  poner(caja(15, 0.05, 0.3, 0xf06b30, 0, 0.64, 4.0, { transparent: true, opacity: 0.75 }), 0, 0);

  const placa = new THREE.Group();
  placa.add(caja(4.15, 0.16, 4.25, 0x14130f, X(9.5), 1.25, 0));
  placa.add(caja(1.8, 0.4, 1.8, 0x8b8b85, X(7.2), 1.53, 0));
  const lente = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.55, 0.5, 18), mat(0x1b1b1b));
  lente.position.set(X(7.2), 1.95, 0);
  placa.add(lente, caja(0.7, 0.05, 1.2, 0xe2ac3c, X(9.6), 1.36, 0), caja(0.5, 0.12, 2.4, 0xece5d7, X(10.8), 1.39, 0), caja(0.28, 0.1, 0.28, 0xffffff, X(12.5), 1.37, 1.0));
  for (let c = 6; c <= 13; c++) for (const z of [FILAS.c, FILAS.h]) placa.add(caja(0.12, 0.72, 0.12, 0xe2ac3c, X(c), 0.95, z));
  poner(placa, 1);

  const ftdi = new THREE.Group();
  ftdi.add(caja(3.2, 0.14, 2, 0xc4372c, -7.5, 0.7, -7.6), caja(1, 0.45, 0.8, 0xc9c7c0, -7.5, 0.95, -8.7));
  ftdi.add(caja(0.42, 0.28, 0.42, 0xe2ac3c, -8.8, 0.9, -7.2));
  poner(ftdi, 2, 6);
  const pinFtdi = x => new THREE.Vector3(x, 0.8, -6.75);
  const wf = (a, b, c, ini, alto = 1.4) => poner(cable(a, b, c, alto), ini, 6);
  wf(pinFtdi(-7.0), hueco(13, 'j'), 'negro', 2, 1.1);
  wf(pinFtdi(-8.0), hueco(6, 'a'), 'rojo', 3, 2.4);
  wf(pinFtdi(-7.6), hueco(11, 'j'), 'azul', 4, 1.2);
  wf(pinFtdi(-7.3), hueco(12, 'j'), 'amarillo', 4, 1.6);
  poner(cable(hueco(8, 'j'), hueco(9, 'j'), 'naranja', 0.4), 5, 6);

  const fuente = new THREE.Group();
  fuente.add(caja(3, 1.6, 2.2, 0x6a665f, 11, 0.8, 5), caja(0.5, 0.12, 0.5, 0xe2ac3c, 11, 1.65, 5));
  poner(fuente, 8);
  poner(cable(new THREE.Vector3(10, 1.4, 4.5), riel('+', 28), 'rojo', 1.0), 8);
  poner(cable(new THREE.Vector3(10.4, 1.4, 5.2), riel('-', 29), 'negro', 1.2), 8);

  poner(cable(hueco(6, 'a'), riel('+', 6), 'rojo', 0.9), 9);
  poner(cable(hueco(7, 'a'), riel('-', 7), 'negro', 1.0), 9);

  const brazos = [];
  [[-5, 9, 10], [0, 11, 11], [5, 10, 12]].forEach(([x, col, paso], i) => {
    const s = new THREE.Group();
    s.add(caja(2, 1.2, 1, 0x2a78d6, x, 0.6, 9.1), caja(2.8, 0.1, 1, 0x2a78d6, x, 0.95, 9.1), caja(0.4, 0.3, 0.4, 0xece5d7, x - 0.45, 1.35, 9.1));
    const brazo = new THREE.Group();
    brazo.position.set(x - 0.45, 1.5, 9.1);
    brazo.add(caja(1.5, 0.08, 0.3, 0xece5d7, 0.65, 0, 0));
    s.add(brazo);
    brazos.push(brazo);
    poner(s, paso);
    const salida = dz => new THREE.Vector3(x + dz, 0.5, 8.55);
    poner(cable(salida(-0.3), hueco(col, 'a'), 'naranja', 1.5 + i * 0.3), paso);
    poner(cable(salida(0), riel('+', 14 + i * 3), 'rojo', 1.1), paso);
    poner(cable(salida(0.3), riel('-', 15 + i * 3), 'cafe', 1.3), paso);
  });

  const cap = new THREE.Group();
  const cuerpo = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.2, 16), mat(0x2b2b5a));
  cuerpo.position.set(X(26), 1.5, 4.25);
  cap.add(cuerpo, caja(0.06, 0.9, 0.06, 0xc9c7c0, X(26), 0.95, 4.0), caja(0.06, 0.9, 0.06, 0xc9c7c0, X(26), 0.95, 4.5));
  poner(cap, 13);

  const capaPines = $('pinesCircuito');
  let paso = 0, destino = null, tiempo = 0;
  function aplicar(nuevo) {
    paso = nuevo;
    const datos = PASOS[paso];
    piezas.forEach(p => { p.obj.visible = paso >= p.desde && paso <= p.hasta; });
    capaPines.replaceChildren();
    visor.pines = datos.e.map(([txt, pos]) => {
      const el = Object.assign(document.createElement('span'), { className: 'pin', textContent: txt });
      capaPines.append(el);
      const objeto = new THREE.Object3D();
      objeto.position.set(...pos);
      return { el, objeto };
    });
    const objetivo = new THREE.Vector3(...datos.v);
    destino = { objetivo, posicion: objetivo.clone().add(OFFSET), zoom: datos.z, hasta: tiempo + 0.9 };
    $('pasoNum').textContent = `Paso ${paso + 1} de ${PASOS.length}`;
    $('pasoTitulo').textContent = datos.t;
    $('pasoTexto').textContent = datos.d;
    $('pasoAnt').disabled = paso === 0;
    $('pasoSig').disabled = paso === PASOS.length - 1;
    $('pasoEtapa').textContent = paso >= 2 && paso <= 6 ? 'Etapa A · cargar el programa' : (paso >= 7 ? 'Etapa B · circuito final' : 'Preparación');
  }
  visor.tick = (dt, t) => {
    tiempo = t;
    if (destino && t < destino.hasta) {
      const k = 1 - Math.exp(-dt * 7);
      visor.controls.target.lerp(destino.objetivo, k);
      visor.camera.position.lerp(destino.posicion, k);
      visor.camera.zoom += (destino.zoom - visor.camera.zoom) * k;
      visor.camera.updateProjectionMatrix();
    }
    const giro = paso === PASOS.length - 1 ? Math.sin(t * 1.4) * 0.8 : 0;
    brazos.forEach(b => { b.rotation.y = giro; });
  };
  aplicar(0);
  return { visor, ir: delta => aplicar(Math.max(0, Math.min(PASOS.length - 1, paso + delta))) };
}

const circuito = iniciar($('escenaCircuito'), () => crearCircuito($('escenaCircuito')));
$('pasoAnt').onclick = () => circuito?.ir(-1);
$('pasoSig').onclick = () => circuito?.ir(1);

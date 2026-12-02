// Escenas 3D del panel. Todos los modelos son geometria propia y son ilustrativos.
import * as THREE from 'three';
import { OrbitControls } from '/static/vendor/OrbitControls.js';
import { sustentacion } from '/static/modelos.js';

const POSTURA = 0.22;     // Inclinacion del cuerpo en vuelo, en radianes.
const COLORES_TEMA = {
  oscuro: { linea: 0xece5d7, suelo: 0x25221e, rejilla: 0x4b453b },
  claro: { linea: 0x1d1b18, suelo: 0xe0d8c6, rejilla: 0xb8ae99 },
};
const matLinea = new THREE.LineBasicMaterial({ color: COLORES_TEMA.oscuro.linea, transparent: true, opacity: 0.85 });
const matSuelo = new THREE.MeshLambertMaterial({ color: COLORES_TEMA.oscuro.suelo });
const matRejilla = new THREE.LineBasicMaterial({ color: COLORES_TEMA.oscuro.rejilla });

export function aplicarTema(tema) {
  const c = COLORES_TEMA[tema];
  matLinea.color.setHex(c.linea);
  matSuelo.color.setHex(c.suelo);
  matRejilla.color.setHex(c.rejilla);
}

const material = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.72, metalness: 0.05, ...extra });
function malla(geometria, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometria, mat);
  m.position.set(x, y, z);
  return m;
}
const esfera = new THREE.SphereGeometry(1, 14, 10);

export class Visor {
  constructor(caja, { ortografica = false, posicion, objetivo, tamano = 10 }) {
    this.caja = caja;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    caja.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x3a342b, 1.5));
    const sol = new THREE.DirectionalLight(0xffffff, 2);
    sol.position.set(6, 12, 8);
    this.scene.add(sol);
    this.tamano = tamano;
    this.camera = ortografica ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200) : new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    this.posicionInicial = new THREE.Vector3(...posicion);
    this.objetivoInicial = new THREE.Vector3(...objetivo);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 60;
    this.vistaInicial();

    this.arrastrables = [];
    this.pines = [];
    this.tick = () => {};
    this.alSoltar = () => {};
    this.ray = new THREE.Raycaster();
    this.reloj = new THREE.Timer();
    // Captura en el contenedor: debe ocurrir antes que OrbitControls.
    caja.addEventListener('pointerdown', ev => this.agarrar(ev), true);
    caja.addEventListener('pointermove', ev => this.mover(ev));
    caja.addEventListener('pointerup', ev => this.soltar(ev));
    caja.addEventListener('pointercancel', ev => this.soltar(ev));
    new ResizeObserver(() => this.ajustar()).observe(caja);
    this.ajustar();
  }

  vistaInicial() {
    this.camera.position.copy(this.posicionInicial);
    this.controls.target.copy(this.objetivoInicial);
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }
  vistaSuperior() {
    this.controls.target.copy(this.objetivoInicial);
    this.camera.position.set(this.objetivoInicial.x, this.objetivoInicial.y + 26, this.objetivoInicial.z + 0.01);
    this.controls.update();
  }
  acercar(factor) {
    if (this.camera.isOrthographicCamera) {
      this.camera.zoom = Math.min(5, Math.max(0.4, this.camera.zoom * factor));
      this.camera.updateProjectionMatrix();
    } else {
      this.camera.position.sub(this.controls.target).multiplyScalar(1 / factor).add(this.controls.target);
    }
  }
  ajustar() {
    const { clientWidth: ancho, clientHeight: alto } = this.caja;
    if (!ancho || !alto) return;
    this.renderer.setSize(ancho, alto);
    const aspecto = ancho / alto;
    if (this.camera.isOrthographicCamera) {
      const mitad = this.tamano;
      const escala = aspecto < 1 ? 1 / aspecto : 1;
      Object.assign(this.camera, { left: -mitad * aspecto * escala, right: mitad * aspecto * escala, top: mitad * escala, bottom: -mitad * escala });
    } else {
      this.camera.aspect = aspecto;
    }
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);  // setSize borra el lienzo.
  }
  activar(si) {
    if (si) this.ajustar();
    this.renderer.setAnimationLoop(si ? t => this.cuadro(t) : null);
  }
  cuadro(t) {
    this.reloj.update(t);
    this.tick(Math.min(this.reloj.getDelta(), 0.1), this.reloj.getElapsed());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.colocarPines();
  }
  colocarPines() {
    const v = new THREE.Vector3();
    const { clientWidth: ancho, clientHeight: alto } = this.caja;
    for (const { el, objeto } of this.pines) {
      objeto.getWorldPosition(v).project(this.camera);
      el.style.transform = `translate(${(v.x + 1) / 2 * ancho}px, ${(1 - v.y) / 2 * alto}px) translate(-50%, -50%)`;
    }
  }
  fijarRayo(ev) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1), this.camera);
  }
  buscar() {
    const hit = this.ray.intersectObjects(this.arrastrables, true).find(h => h.object.visible && !h.object.isLine);
    if (!hit) return null;
    let o = hit.object;
    while (o && !this.arrastrables.includes(o)) o = o.parent;
    return o && { objeto: o, punto: hit.point };
  }
  agarrar(ev) {
    if (ev.target !== this.renderer.domElement) return;
    this.fijarRayo(ev);
    const hit = this.buscar();
    if (!hit) return;
    const normal = this.camera.getWorldDirection(new THREE.Vector3());
    const centro = hit.objeto.getWorldPosition(new THREE.Vector3());
    this.agarre = { objeto: hit.objeto, plano: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, centro), desfase: centro.sub(hit.punto), id: ev.pointerId };
    hit.objeto.userData.agarrado = true;
    this.controls.enabled = false;
    this.renderer.domElement.setPointerCapture(ev.pointerId);
    this.caja.style.cursor = 'grabbing';
  }
  mover(ev) {
    this.fijarRayo(ev);
    if (!this.agarre) {
      if (ev.pointerType === 'mouse' && ev.target === this.renderer.domElement) this.caja.style.cursor = this.buscar() ? 'grab' : '';
      return;
    }
    const punto = this.ray.ray.intersectPlane(this.agarre.plano, new THREE.Vector3());
    if (!punto) return;
    const { objeto, desfase } = this.agarre;
    objeto.position.copy(objeto.parent.worldToLocal(punto.add(desfase)));
    objeto.userData.meta?.copy(objeto.position);
  }
  soltar(ev) {
    if (!this.agarre || ev.pointerId !== this.agarre.id) return;
    const { objeto } = this.agarre;
    this.agarre = null;
    objeto.userData.agarrado = false;
    this.controls.enabled = true;
    this.caja.style.cursor = '';
    this.alSoltar(objeto);
  }
}

/* ---------- Ave ---------- */
export function crearAve({ dorso, vientre, cabeza: colorCabeza, ala, cola, pico, iris = 0x14130f, parche, ceja, barras, mejilla, cocarda, organos = true }) {
  const raiz = new THREE.Group();
  const postura = new THREE.Group();
  postura.rotation.z = POSTURA;
  raiz.add(postura);

  const partes = {};
  const parte = (nombre, x, y, z) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.userData.base = g.position.clone();
    g.userData.meta = g.position.clone();
    postura.add(g);
    partes[nombre] = g;
    return g;
  };
  const elipse = (mat, x, y, z, sx, sy, sz) => {
    const m = malla(esfera, mat, x, y, z);
    m.scale.set(sx, sy, sz);
    return m;
  };

  const mTronco = material(dorso, { transparent: true });
  const mPecho = material(vientre, { transparent: true });
  const mAla = material(ala, { side: THREE.DoubleSide });
  const mNegro = material(0x14130f);
  const mPata = material(0x6a665f);

  const cuerpo = parte('cuerpo', 0, 0, 0);
  cuerpo.add(elipse(mTronco, 0, 0, 0, 1.25, 0.62, 0.6), elipse(mPecho, 0.15, -0.14, 0, 1, 0.49, 0.5));
  for (const z of [0.2, -0.2]) {
    cuerpo.add(malla(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 6), mPata, 0.05, -0.8, z));
    cuerpo.add(malla(new THREE.BoxGeometry(0.34, 0.03, 0.08), mPata, 0.1, -1.15, z));
  }

  const cabeza = parte('cabeza', 1.2, 0.28, 0);
  cabeza.add(elipse(material(colorCabeza), 0, 0, 0, 0.46, 0.46, 0.46));
  for (const s of [1, -1]) {
    cabeza.add(elipse(material(iris), 0.2, 0.1, s * 0.4, 0.085, 0.085, 0.05), elipse(mNegro, 0.23, 0.1, s * 0.44, 0.04, 0.04, 0.02));
    if (ceja) cabeza.add(elipse(material(ceja), 0.18, 0.25, s * 0.33, 0.24, 0.07, 0.1));
    if (mejilla) cabeza.add(elipse(material(mejilla), 0.03, -0.06, s * 0.36, 0.26, 0.2, 0.12));
    if (cocarda) cabeza.add(elipse(material(cocarda), -0.18, 0.12, s * 0.38, 0.06, 0.05, 0.05));
  }

  const mPico = material(pico.color, { transparent: true });
  const bPico = parte('pico', 1.56, 0.26, 0);
  const vaina = malla(new THREE.ConeGeometry(pico.radio, pico.largo, 8), mPico, pico.largo / 2, 0, 0);
  vaina.rotation.z = -Math.PI / 2;
  bPico.add(vaina);

  const bCola = parte('cola', -1.15, -0.03, 0);
  const mCola = material(cola.color);
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.07;
    const m = malla(new THREE.BoxGeometry(cola.largo, 0.03, cola.ancho), mCola, -cola.largo / 2 * Math.cos(a), 0, i * 0.08 + cola.largo / 2 * Math.sin(a));
    m.rotation.y = a;
    bCola.add(m);
  }

  const contorno = new THREE.Shape();
  contorno.moveTo(0.42, 0);
  contorno.bezierCurveTo(0.62, 0.8, 0.55, 1.75, 0.1, 2.4);
  contorno.bezierCurveTo(-0.25, 2.05, -0.75, 1.1, -0.6, 0);
  contorno.closePath();
  const geoAla = new THREE.ShapeGeometry(contorno, 16).rotateX(Math.PI / 2);

  const crearAla = (nombre, lado) => {
    const soporte = parte(nombre, 0.35, 0.44, lado * 0.34);
    const articulacion = new THREE.Group();
    articulacion.rotation.order = 'YXZ';
    const hoja = malla(geoAla, mAla);
    hoja.scale.z = lado;
    if (parche) hoja.add(malla(new THREE.BoxGeometry(0.72, 0.02, 0.55), material(parche), -0.08, 0.02, 0.95));
    if (barras) for (const z of [0.5, 0.95, 1.4, 1.85]) hoja.add(malla(new THREE.BoxGeometry(0.72 - z * 0.14, 0.02, 0.12), material(barras), -0.08, 0.02, z));
    const punta = new THREE.Object3D();
    punta.position.set(0.1, 0, 2.4);
    hoja.add(punta);
    articulacion.add(hoja);
    soporte.add(articulacion);
    return { articulacion, punta, lado, soporte, hoja };
  };
  const alas = [crearAla('alaI', 1), crearAla('alaD', -1)];

  const internos = [];
  if (organos) {
    const organo = (nombre, x, y, z, color, sx, sy, sz, extras = []) => {
      const g = parte(nombre, x, y, z);
      g.add(elipse(material(color), 0, 0, 0, sx, sy, sz), ...extras);
      g.visible = false;
      internos.push(g);
    };
    organo('pectoral', 0.3, -0.22, 0.22, 0x9c3b3b, 0.5, 0.3, 0.2, [elipse(material(0x9c3b3b), 0, 0, -0.44, 0.5, 0.3, 0.2)]);
    organo('corazon', 0.62, -0.05, 0, 0xe23d3d, 0.2, 0.22, 0.18);
    organo('molleja', -0.2, -0.16, 0, 0x9a6a3a, 0.27, 0.22, 0.22);
  }

  // Aleteo vertical: el ala baja extendida y sube recogida.
  function volar(fase, amplitud) {
    const alzado = 0.1 - amplitud / 2 * Math.sin(fase);
    const coseno = Math.cos(fase);
    const extension = coseno < 0 ? 1 + 0.42 * coseno : 1;
    for (const { articulacion, lado, soporte, hoja } of alas) {
      soporte.rotation.z = -postura.rotation.z;
      articulacion.rotation.y = 0;
      articulacion.rotation.x = -lado * alzado;
      articulacion.rotation.z = 0.28 * coseno;
      hoja.scale.z = lado * extension;
    }
  }
  // Alas recogidas junto al cuerpo: el ave esta posada.
  function plegar() {
    for (const { articulacion, lado, soporte, hoja } of alas) {
      soporte.rotation.z = 0;
      articulacion.rotation.y = -lado * 1.38;
      articulacion.rotation.x = lado * 0.22;
      articulacion.rotation.z = 0;
      hoja.scale.z = lado * 0.66;
    }
  }
  function fijarPostura(angulo) { postura.rotation.z = angulo; }
  function verInternos(si, translucido = si) {
    internos.forEach(g => { g.visible = si; });
    for (const m of [mTronco, mPecho]) { m.opacity = translucido ? 0.2 : 1; m.depthWrite = !translucido; }
    mPico.opacity = translucido ? 0.45 : 1;
  }
  return { raiz, partes, alas, volar, plegar, verInternos, fijarPostura };
}

/* ---------- Laboratorio ---------- */
export function crearLaboratorio(caja, { alInformar }) {
  const visor = new Visor(caja, { posicion: [4.2, 2.6, 9.5], objetivo: [0, 0.2, 0] });
  const rejilla = new THREE.GridHelper(16, 16);
  rejilla.material = matRejilla;
  rejilla.position.y = -3.6;
  visor.scene.add(rejilla);

  const estado = { f: 13, amplitud: 2.1, lenta: 0.02, vectores: true, traza: true, organos: false, camara: false, fs: 24, modo: 'ave', separado: false };
  let ave = null, tiempo = 0, tiempoReal = 0, ultimoInforme = 0;
  const contenedor = new THREE.Group();
  visor.scene.add(contenedor);

  const flechaL = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0.5, 0), 1, 0xf06b30, 0.25, 0.16);
  const flechaP = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -0.5, 0), 1, 0x6fa3d9, 0.25, 0.16);
  const trazas = [0, 1].map(i => {
    const geometria = new THREE.BufferGeometry();
    geometria.setAttribute('position', new THREE.BufferAttribute(new Float32Array(1200), 3));
    geometria.setDrawRange(0, 0);
    const linea = new THREE.Line(geometria, new THREE.LineBasicMaterial({ color: i ? 0xe2ac3c : 0x5db8a3 }));
    linea.frustumCulled = false;
    return linea;
  });

  const SEPARACION = {
    cabeza: [0.9, 1.1, 0], pico: [1.7, 1.3, 0], cola: [-1.9, -0.5, 0],
    alaI: [-0.5, 0.9, 2.4], alaD: [-0.5, 0.9, -2.4], pectoral: [1.5, -1.3, 1.0], corazon: [2.2, -0.9, -0.4], molleja: [2.5, -0.1, -0.9],
  };

  function aplicarModo() {
    if (!ave) return;
    visor.arrastrables = estado.modo === 'ave' ? [ave.raiz] : Object.values(ave.partes);
    const piezas = estado.modo === 'piezas';
    ave.verInternos(estado.organos || piezas, !estado.separado && (estado.organos || piezas));
    if (piezas) ave.volar(Math.PI / 2, 0);
  }
  function setEspecie(e) {
    if (ave) contenedor.remove(ave.raiz);
    ave = crearAve(e.modelo);
    ave.raiz.add(flechaL, flechaP, ...trazas);
    contenedor.add(ave.raiz);
    trazas.forEach(t => t.geometry.setDrawRange(0, 0));
    aplicarModo();
  }

  const EJE_Z = new THREE.Vector3(0, 0, 1);
  const P = new THREE.Vector3();
  function actualizarTraza() {
    ave.alas.forEach(({ punta }, i) => {
      const atributo = trazas[i].geometry.attributes.position;
      atributo.array.copyWithin(3, 0, 1197);
      ave.raiz.worldToLocal(punta.getWorldPosition(P));
      atributo.array.set([P.x, P.y, P.z], 0);
      atributo.needsUpdate = true;
      trazas[i].geometry.setDrawRange(0, Math.min(400, trazas[i].geometry.drawRange.count + 1));
    });
  }

  visor.tick = dt => {
    if (!ave) return;
    tiempoReal += dt;
    tiempo += dt * (estado.camara ? 1 : estado.lenta);
    const t = estado.camara ? Math.floor(tiempoReal * estado.fs) / estado.fs : tiempo;
    const fase = 2 * Math.PI * estado.f * t;
    const vuela = estado.modo === 'ave';
    if (vuela) ave.volar(fase, estado.amplitud);
    const L = sustentacion(fase);
    flechaL.visible = flechaP.visible = estado.vectores && vuela;
    flechaL.setLength(Math.max(0.05, L * 1.1), 0.25, 0.16);
    flechaP.setLength(1.1, 0.25, 0.16);
    trazas.forEach(x => { x.visible = estado.traza && vuela; });
    if (estado.traza && vuela) actualizarTraza();
    for (const g of Object.values(ave.partes)) if (!g.userData.agarrado) g.position.lerp(g.userData.meta, 0.14);
    if (tiempoReal - ultimoInforme > 0.08) {
      ultimoInforme = tiempoReal;
      alInformar({ fase: Math.cos(fase) >= 0 ? 'Bajada' : 'Subida', sustentacion: L });
    }
  };

  function colocarPartes() {
    for (const [nombre, g] of Object.entries(ave.partes)) {
      const d = SEPARACION[nombre];
      g.userData.meta.copy(g.userData.base);
      if (estado.separado && d) g.userData.meta.add(new THREE.Vector3(...d).applyAxisAngle(EJE_Z, -POSTURA));
    }
  }

  let resaltadas = [];
  function resaltar(nombres) {
    resaltadas.forEach(m => m.material.emissive.setHex(0));
    resaltadas = [];
    for (const n of nombres) {
      ave.partes[n]?.traverse(o => { if (o.isMesh) { o.material.emissive.setHex(0xf06b30); o.material.emissiveIntensity = 0.45; resaltadas.push(o); } });
    }
  }

  return {
    visor, setEspecie,
    fijar(cambios) {
      Object.assign(estado, cambios);
      if ('organos' in cambios) aplicarModo();
    },
    modo(m) {
      estado.modo = m;
      aplicarModo();
      if (m === 'ave') { estado.separado = false; colocarPartes(); }
    },
    separar(si) { estado.separado = si; colocarPartes(); aplicarModo(); },
    centrar() { ave.raiz.position.set(0, 0, 0); visor.vistaInicial(); },
    resaltar,
    // Puntos sobre cada parte donde se colocan las etiquetas anatomicas.
    anclas(largoPico) {
      const puntos = { pico: [largoPico * 0.55, 0.3, 0], alaI: [0, 0.35, 1.3], cola: [-0.9, 0, 0], pectoral: [0, -0.1, 0.2], corazon: [0, 0, 0.2], molleja: [0, 0, 0.2] };
      return Object.fromEntries(Object.entries(puntos).map(([nombre, [x, y, z]]) => {
        const ancla = new THREE.Object3D();
        ancla.position.set(x, y, z);
        ave.partes[nombre].add(ancla);
        return [nombre, ancla];
      }));
    },
  };
}

/* ---------- Edificio de tres pisos ---------- */
const ANCHO = 4.4, FONDO = 3.2, ALTO = 2.1, BASE = 0.3;
const COMIDA_Y = 0.62, COMIDA_Z = 1.0, POSTURA_COMER = -0.35, ESCALA_AVE = 0.6;
const SEMILLAS = [{ r: 0.1, color: 0x8a6a3a }, { r: 0.07, color: 0xc9a45a }, { r: 0.045, color: 0xd8cfa0 }];

export function crearEdificio(caja, especiesPorPiso, { alSimular }) {
  const visor = new Visor(caja, { ortografica: true, posicion: [14, 12, 16], objetivo: [0, 3.2, 1], tamano: 7.4 });
  visor.controls.maxPolarAngle = Math.PI / 2 - 0.08;
  const piso = malla(new THREE.BoxGeometry(17, 0.3, 15), matSuelo, 0, 0, 1.5);
  const rejilla = new THREE.GridHelper(15, 15);
  rejilla.material = matRejilla;
  rejilla.position.set(0, 0.16, 1.5);
  visor.scene.add(piso, rejilla);

  const colores = [0x5db8a3, 0xe2ac3c, 0xa790d6];
  const compuertas = [];
  const alturaPiso = i => BASE + i * ALTO;
  colores.forEach((color, i) => {
    const y = alturaPiso(i);
    const g = new THREE.Group();
    g.position.y = y;
    const losa = malla(new THREE.BoxGeometry(ANCHO, 0.12, FONDO), material(0x4b453b), 0, 0.06, 0);
    const fondo = malla(new THREE.BoxGeometry(ANCHO, ALTO - 0.12, 0.08), material(color), 0, ALTO / 2, -FONDO / 2 + 0.04);

    const frente = new THREE.Shape();
    frente.moveTo(-ANCHO / 2, 0); frente.lineTo(ANCHO / 2, 0); frente.lineTo(ANCHO / 2, ALTO - 0.12); frente.lineTo(-ANCHO / 2, ALTO - 0.12); frente.closePath();
    const hueco = new THREE.Path();
    hueco.moveTo(-1.1, 0.35); hueco.lineTo(1.1, 0.35); hueco.lineTo(1.1, 1.6); hueco.lineTo(-1.1, 1.6); hueco.closePath();
    frente.holes.push(hueco);
    const pared = malla(new THREE.ExtrudeGeometry(frente, { depth: 0.08, bevelEnabled: false }), material(color), 0, 0.12, FONDO / 2 - 0.08);

    const caja3 = new THREE.BoxGeometry(ANCHO, ALTO, FONDO);
    const aristas = new THREE.LineSegments(new THREE.EdgesGeometry(caja3), matLinea);
    aristas.position.y = ALTO / 2;

    // Plato con semillas del tamano de este nivel, tolva y repisa exterior.
    const plato = malla(new THREE.CylinderGeometry(0.66, 0.5, 0.18, 14), material(0x6a665f), 0, COMIDA_Y - 0.1, COMIDA_Z);
    const tolva = malla(new THREE.CylinderGeometry(0.34, 0.2, 1.1, 10), material(0xe2ac3c), 0, COMIDA_Y + 0.62, -0.35);
    const semillas = new THREE.Group();
    const mSemilla = material(SEMILLAS[i].color);
    for (let k = 1; k <= 22; k++) {
      const radio = 0.54 * Math.sqrt(k / 22), giro = k * 2.4;
      const s = malla(esfera, mSemilla, Math.cos(giro) * radio, COMIDA_Y + SEMILLAS[i].r * 0.3, COMIDA_Z + Math.sin(giro) * radio);
      s.scale.set(SEMILLAS[i].r * 1.25, SEMILLAS[i].r * 0.85, SEMILLAS[i].r);
      semillas.add(s);
    }
    const repisa = malla(new THREE.BoxGeometry(2.4, 0.08, 1.1), material(0x6a665f), 0, 0.3, FONDO / 2 + 0.55);

    const bisagra = new THREE.Group();
    bisagra.position.set(0, 1.72, FONDO / 2 + 0.03);
    const hoja = malla(new THREE.BoxGeometry(2.3, 1.32, 0.08), material(0xece5d7), 0, -0.66, 0);
    bisagra.add(hoja);
    const servo = malla(new THREE.BoxGeometry(0.42, 0.3, 0.3), material(0x2a78d6), 1.55, 1.75, FONDO / 2 + 0.08);

    g.add(losa, fondo, pared, aristas, plato, tolva, semillas, repisa, bisagra, servo);
    visor.scene.add(g);
    const pin = new THREE.Object3D();
    pin.position.set(-ANCHO / 2 - 0.9, y + 1, FONDO / 2);
    visor.scene.add(pin);
    compuertas.push({ bisagra, angulo: 0, real: false, simHasta: 0, y, pin });
  });

  const techo = malla(new THREE.BoxGeometry(ANCHO + 0.4, 0.18, FONDO + 0.4), material(0x4b453b), 0, BASE + 3 * ALTO + 0.09, 0);
  const placa = malla(new THREE.BoxGeometry(1.3, 0.1, 1.7), material(0x1f6b45), 0, BASE + 3 * ALTO + 0.26, 0.5);
  const lente = malla(new THREE.CylinderGeometry(0.2, 0.26, 0.3, 14), material(0x14130f), 0, BASE + 3 * ALTO + 0.45, 1.1);
  lente.rotation.x = Math.PI / 2;
  visor.scene.add(techo, placa, lente);

  const aves = especiesPorPiso.map((e, i) => {
    const ave = crearAve({ ...e.modelo, organos: false });
    ave.raiz.scale.setScalar(ESCALA_AVE);
    ave.raiz.rotation.y = Math.PI / 2;
    const casa = new THREE.Vector3(-4.6 + i * 4.6, 2.5, 6);
    ave.raiz.position.copy(casa);
    visor.scene.add(malla(new THREE.CylinderGeometry(0.08, 0.1, 1.75, 8), material(0x6a665f), casa.x, 0.95, casa.z));
    const barra = malla(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 8), material(0x6a665f), casa.x, 1.82, casa.z);
    barra.rotation.z = Math.PI / 2;
    visor.scene.add(barra);
    ave.plegar();
    ave.raiz.userData = { casa, meta: casa.clone(), plan: [], postura: POSTURA, largoPico: e.modelo.pico.largo, piso: i + 1, nombre: e.nombre, fase: i * 2 };
    // Zona de agarre amplia e invisible para arrastrarla facilmente.
    ave.raiz.add(new THREE.Mesh(esfera.clone().scale(3, 3, 3), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })));
    visor.scene.add(ave.raiz);
    return ave;
  });
  visor.arrastrables = aves.map(a => a.raiz);

  const frentePiso = i => new THREE.Vector3(0, compuertas[i].y + 1, FONDO / 2 + 1.3);
  let ahora = 0;

  // Posicion del cuerpo para que la punta del pico llegue a las semillas.
  function puntoComer(i, largoPico) {
    const x = 1.56 + largoPico, y = 0.26;
    const adelante = (x * Math.cos(POSTURA_COMER) - y * Math.sin(POSTURA_COMER)) * ESCALA_AVE;
    const arriba = (x * Math.sin(POSTURA_COMER) + y * Math.cos(POSTURA_COMER)) * ESCALA_AVE;
    return new THREE.Vector3(0, compuertas[i].y + COMIDA_Y - arriba, COMIDA_Z + adelante);
  }
  // Vuela hacia la compuerta y luego picotea las semillas.
  function atender(raiz, i, segundos) {
    const u = raiz.userData, comer = puntoComer(i, u.largoPico);
    u.plan = [
      { punto: comer.clone().add(new THREE.Vector3(0, 0.2, 1.1)), hasta: ahora + 0.8, comiendo: false },
      { punto: comer, hasta: ahora + segundos, comiendo: true },
    ];
  }
  visor.alSoltar = raiz => {
    // Distancia a la linea de vision: lo que cuenta es donde se ve el ave en pantalla.
    const vista = new THREE.Ray(raiz.position, visor.camera.getWorldDirection(new THREE.Vector3()));
    let mejor = -1, distancia = 2.2;
    compuertas.forEach((c, i) => {
      const d = Math.min(vista.distanceToPoint(frentePiso(i)), new THREE.Ray(raiz.position, vista.direction.clone().negate()).distanceToPoint(frentePiso(i)));
      if (d < distancia) { distancia = d; mejor = i; }
    });
    if (mejor < 0) {
      alSimular('Suelta el ave frente a una compuerta.', true);
      return;
    }
    const correcto = mejor + 1 === raiz.userData.piso;
    if (correcto) {
      compuertas[mejor].simHasta = ahora + 2.4;
      atender(raiz, mejor, 2.4);
      alSimular(`${raiz.userData.nombre}: clase asignada al piso ${mejor + 1}. Compuerta abierta en la simulación.`, true, mejor + 1);
    } else {
      alSimular(`${raiz.userData.nombre} no corresponde al piso ${mejor + 1}: su clase abre el piso ${raiz.userData.piso}.`, false);
    }
  };

  visor.tick = (dt, t) => {
    ahora = t;
    for (const c of compuertas) {
      const abierta = c.real || t < c.simHasta;
      c.angulo += ((abierta ? -1.25 : 0) - c.angulo) * (1 - Math.exp(-dt * 8));
      c.bisagra.rotation.x = c.angulo;
    }
    for (const a of aves) {
      const u = a.raiz.userData;
      if (u.agarrado) {
        u.plan = [];
        a.fijarPostura(POSTURA);
        a.volar(t * 26 + u.fase, 1.9);
        continue;
      }
      if (u.plan.length && t > u.plan[0].hasta) u.plan.shift();
      const paso = u.plan[0];
      u.meta.copy(paso ? paso.punto : u.casa);
      const enCamino = a.raiz.position.distanceTo(u.meta) > 0.18;
      u.postura += ((paso?.comiendo ? POSTURA_COMER : POSTURA) - u.postura) * (1 - Math.exp(-dt * 6));
      a.fijarPostura(u.postura + (paso?.comiendo && !enCamino ? Math.sin(t * 9 + u.fase) * 0.16 : 0));
      if (enCamino) a.volar(t * 26 + u.fase, 1.9); else a.plegar();
      a.raiz.position.lerp(u.meta, 1 - Math.exp(-dt * 4));
    }
  };

  return {
    visor,
    // El ave de ese nivel va a comer mientras la compuerta siga abierta.
    setAbierta(pisoAbierto) {
      compuertas.forEach((c, i) => {
        const abre = pisoAbierto === i + 1;
        if (abre && !c.real) atender(aves[i].raiz, i, Infinity);
        if (!abre && c.real) aves[i].raiz.userData.plan = [];
        c.real = abre;
      });
    },
    pinDe: i => compuertas[i].pin,
  };
}

/* ---------- Servo y compuerta ---------- */
export function crearServo(caja) {
  const visor = new Visor(caja, { ortografica: true, posicion: [6, 5.4, 7], objetivo: [0, 0.9, 0], tamano: 3.1 });
  visor.controls.maxPolarAngle = Math.PI / 2 - 0.08;
  const rejilla = new THREE.GridHelper(10, 10);
  rejilla.material = matRejilla;
  visor.scene.add(rejilla);
  const cuerpo = malla(new THREE.BoxGeometry(2.3, 1.2, 1.1), material(0x2a78d6), 0, 0.6, 0);
  const oreja = malla(new THREE.BoxGeometry(3.1, 0.1, 1.1), material(0x2a78d6), 0, 0.92, 0);
  const eje = malla(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 14), material(0xece5d7), -0.6, 1.3, 0);
  const brazo = new THREE.Group();
  brazo.position.set(-0.6, 1.5, 0);
  brazo.add(malla(new THREE.BoxGeometry(2.0, 0.09, 0.32), material(0xece5d7), 0.9, 0, 0));
  brazo.add(malla(new THREE.BoxGeometry(1.8, 1.4, 0.06), material(0xf06b30), 1.9, 0.72, 0));
  visor.scene.add(cuerpo, oreja, eje, brazo);
  let meta = 0;
  visor.tick = () => { brazo.rotation.y += (meta - brazo.rotation.y) * 0.16; };
  return { visor, setAngulo(grados) { meta = THREE.MathUtils.degToRad(grados); } };
}

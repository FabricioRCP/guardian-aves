import { aplicarTema, crearEdificio, crearLaboratorio, crearServo } from '/static/lab3d.js';
import { crearPrueba } from '/static/prueba.js';
import { ESPECIES } from '/static/especies.js';
import { potenciaVuelo, reynolds, pulsoServo, softmax, decidir, valorPredictivo, frecuenciaAparente, bytesImagen } from '/static/modelos.js';

const $ = id => document.getElementById(id);
function el(etiqueta, propiedades = {}, ...hijos) {
  const nodo = Object.assign(document.createElement(etiqueta), propiedades);
  nodo.append(...hijos);
  return nodo;
}
const fechaCorta = f => `${f.slice(8, 10)}/${f.slice(5, 7)} ${f.slice(11)}`;
const veces = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const porcentaje = c => `${Math.round(c * 100)} %`;
const num = (v, d = 1) => v.toLocaleString('es-PE', { minimumFractionDigits: d, maximumFractionDigits: d });

// Respuestas de una publicacion estatica, sin servidor: igual que una placa desconectada.
const SIN_SERVIDOR = {
  '/api/estado': { en_linea: false, abierta: 0, pendiente: 0, ultimo_id: 0, control: false },
  '/api/eventos': [],
  '/api/estadisticas': { hoy: new Date().toISOString().slice(0, 10), visitas_hoy: 0, visitas_total: 0, manuales: 0, por_dia: [], por_ave: [], por_hora: [], por_piso: {}, aves_por_piso: [] },
};
let prueba = null;
async function api(ruta, opciones) {
  if (prueba) return prueba.api(ruta);
  const respuesta = await fetch(ruta, opciones).catch(() => null);
  if (!respuesta) return { ok: false, codigo: 0, datos: { error: 'Sin conexión con el servidor.' } };
  if (respuesta.status === 404 && SIN_SERVIDOR[ruta]) return { ok: true, codigo: 200, datos: SIN_SERVIDOR[ruta] };
  const datos = await respuesta.json().catch(() => ({}));
  return { ok: respuesta.ok, codigo: respuesta.status, datos };
}
const enviarJson = cuerpo => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });

const ANATOMIA = {
  pico: { n: 1, titulo: 'Pico', partes: ['pico'], texto: 'Su forma se relaciona con la alimentación: cónico y fuerte en el Evening Grosbeak, delgado en el Rusty Blackbird y en forma de cincel en el carpintero.' },
  alaI: { n: 2, titulo: 'Ala', partes: ['alaI', 'alaD'], texto: 'En este modelo el ala baja extendida y sube recogida. Algunas especies intercalan aleteo con planeo o rebote, lo que puede reducir el costo de vuelo [1].' },
  cola: { n: 3, titulo: 'Cola', partes: ['cola'], texto: 'Las plumas de la cola ayudan a maniobrar y frenar. En los carpinteros, son rígidas y sirven de apoyo sobre los troncos.' },
  pectoral: { n: 4, titulo: 'Músculo pectoral', partes: ['pectoral'], texto: 'Es el principal motor de la bajada del ala. Representación esquemática: no es una disección anatómica.' },
  corazon: { n: 5, titulo: 'Corazón', partes: ['corazon'], texto: 'El vuelo exige una entrega sostenida de oxígeno y energía a los músculos. Representación esquemática.' },
  molleja: { n: 6, titulo: 'Molleja', partes: ['molleja'], texto: 'Estómago muscular que tritura el alimento, algo clave en aves que comen semillas. Representación esquemática.' },
};

/* ---------- Tema y diálogos ---------- */
function ponerTema(tema) {
  document.documentElement.dataset.tema = tema;
  $('btnTema').textContent = tema === 'oscuro' ? 'Tema claro' : 'Tema oscuro';
  aplicarTema(tema);
  localStorage.setItem('tema', tema);
}
ponerTema(localStorage.getItem('tema') || 'oscuro');
$('btnTema').onclick = () => ponerTema(document.documentElement.dataset.tema === 'oscuro' ? 'claro' : 'oscuro');
$('btnGuia').onclick = () => $('dlgGuia').showModal();
$('btnCerrarGuia').onclick = () => $('dlgGuia').close();

/* ---------- Vistas ---------- */
const NOMBRES = { comedero: 'Mi comedero', laboratorio: 'Laboratorio 3D', bioingenieria: 'Bioingeniería', informatica: 'Informática', datos: 'Datos' };
const escenas = {};
const creadores = { comedero: iniciarEdificio, laboratorio: iniciarLaboratorio, bioingenieria: iniciarServo };

function falloWebGL(caja, error) {
  console.error(error);
  caja.replaceChildren(el('p', { className: 'vacio', textContent: 'Tu navegador no pudo iniciar WebGL. El resto del panel sigue disponible.' }));
}
function mostrarVista() {
  const vista = NOMBRES[location.hash.slice(1)] ? location.hash.slice(1) : 'comedero';
  for (const nombre of Object.keys(NOMBRES)) $(`v-${nombre}`).hidden = nombre !== vista;
  document.querySelectorAll('.tab').forEach(t => {
    if (t.getAttribute('href') === `#${vista}`) t.setAttribute('aria-current', 'page');
    else t.removeAttribute('aria-current');
  });
  $('referencias').hidden = !['laboratorio', 'bioingenieria', 'informatica'].includes(vista);
  if (creadores[vista] && !escenas[vista]) creadores[vista]();
  for (const [nombre, escena] of Object.entries(escenas)) escena.visor.activar(nombre === vista);
  scrollTo(0, 0);
}
addEventListener('hashchange', mostrarVista);

function pantallaCompleta(caja) { document.fullscreenElement ? document.exitFullscreen() : caja.requestFullscreen(); }

/* ---------- Edificio 3D ---------- */
const pinesPiso = [];
function iniciarEdificio() {
  const caja = $('escenaEdificio');
  try {
    const edificio = crearEdificio(caja, ESPECIES, {
      alSimular(texto, bien, piso) {
        $('simMsg').textContent = texto;
        $('simMsg').dataset.tipo = bien ? 'bien' : 'mal';
        if (prueba && piso && prueba.detectar(piso - 1)) refrescarEstado();
      },
    });
    escenas.comedero = edificio;
    for (const i of [0, 1, 2]) {
      const pin = el('span', { className: 'pin', textContent: `Piso ${i + 1}` });
      $('pinesEdificio').append(pin);
      pinesPiso[i] = pin;
      edificio.visor.pines.push({ el: pin, objeto: edificio.pinDe(i) });
    }
    $('edIso').onclick = () => edificio.visor.vistaInicial();
    $('edTop').onclick = () => edificio.visor.vistaSuperior();
    $('edMas').onclick = () => edificio.visor.acercar(1.2);
    $('edMenos').onclick = () => edificio.visor.acercar(1 / 1.2);
    $('edFull').onclick = () => pantallaCompleta(caja);
    if (ultimoEstado) edificio.setAbierta(ultimoEstado.abierta);
    if (resumen) pintarPines();
  } catch (error) { falloWebGL(caja, error); }
}
function pintarPines() {
  pinesPiso.forEach((pin, i) => {
    const n = resumen.por_piso[i + 1] || 0;
    pin.textContent = `Piso ${i + 1} · ${n}`;
  });
}

/* ---------- Laboratorio ---------- */
const VELOCIDADES = [[0.005, '1/200×'], [0.02, '1/50×'], [0.1, '1/10×'], [1, '1×']];
let laboratorio = null, parteActiva = 'pico', botonesAnatomia = {};

function mostrarParte(clave) {
  parteActiva = clave;
  const a = ANATOMIA[clave];
  $('infoParte').replaceChildren(
    el('p', { className: 'ceja', textContent: `Anatomía · ${a.n} de 6` }),
    el('h2', { textContent: a.titulo }),
    el('p', { textContent: a.texto }));
  laboratorio?.resaltar(a.partes);
  Object.entries(botonesAnatomia).forEach(([k, b]) => b.setAttribute('aria-pressed', String(k === clave)));
}

function aplicarEspecie(e) {
  laboratorio.setEspecie(e);
  $('labF').value = e.f;
  $('labAmp').value = e.amp;
  $('fichaEspecie').replaceChildren(el('strong', { textContent: `${e.nombre} · ${e.cientifico}. ` }), e.ficha, el('br'), `Comedero: ${e.alimento}.`);
  sincronizarLab();
  const anclas = laboratorio.anclas(e.modelo.pico.largo);
  laboratorio.visor.pines = Object.entries(anclas).map(([clave, objeto]) => ({ el: botonesAnatomia[clave], objeto }));
  mostrarParte(parteActiva);
}

function sincronizarLab() {
  const f = Number($('labF').value), amp = Number($('labAmp').value), [lenta, texto] = VELOCIDADES[Number($('labLenta').value)];
  const fs = Number($('labFs').value), camara = $('chkCamara').checked;
  $('labFv').textContent = `${f} Hz`;
  $('labAmpv').textContent = `${amp}°`;
  $('labLentav').textContent = camara ? 'tiempo real' : texto;
  $('labFsv').textContent = `${fs} fps · aparente ${num(frecuenciaAparente(f, fs))} Hz`;
  $('ctlFs').hidden = !camara;
  laboratorio.fijar({ f, amplitud: amp * Math.PI / 180, lenta, fs, camara, vectores: $('chkVectores').checked, traza: $('chkTraza').checked, organos: $('chkOrganos').checked });
}

function iniciarLaboratorio() {
  const caja = $('escenaLab');
  try {
    laboratorio = crearLaboratorio(caja, {
      alInformar({ fase, sustentacion }) {
        $('leeFase').textContent = fase;
        $('leeL').textContent = num(sustentacion, 2);
      },
    });
    escenas.laboratorio = laboratorio;
    for (const [clave, a] of Object.entries(ANATOMIA)) {
      const b = el('button', { className: 'pin-n', type: 'button', textContent: a.n });
      b.setAttribute('aria-label', `Estudiar: ${a.titulo}`);
      b.setAttribute('aria-pressed', 'false');
      b.onclick = () => {
        if (['pectoral', 'corazon', 'molleja'].includes(clave) && !$('chkOrganos').checked) { $('chkOrganos').checked = true; sincronizarLab(); }
        mostrarParte(clave);
      };
      $('pinesLab').append(b);
      botonesAnatomia[clave] = b;
    }
    $('selEspecie').replaceChildren(...ESPECIES.map(e => el('option', { value: e.id, textContent: e.nombre })));
    $('selEspecie').onchange = () => aplicarEspecie(ESPECIES.find(e => e.id === $('selEspecie').value));
    for (const id of ['labF', 'labAmp', 'labLenta', 'labFs', 'chkVectores', 'chkTraza', 'chkOrganos', 'chkCamara']) $(id).oninput = sincronizarLab;

    let separado = false;
    const fijarModo = modo => {
      laboratorio.modo(modo);
      $('modoAve').setAttribute('aria-pressed', String(modo === 'ave'));
      $('modoPiezas').setAttribute('aria-pressed', String(modo === 'piezas'));
      $('btnSeparar').hidden = modo === 'ave';
      separado = false;
      $('btnSeparar').textContent = 'Separar piezas';
    };
    $('modoAve').onclick = () => fijarModo('ave');
    $('modoPiezas').onclick = () => { fijarModo('piezas'); $('btnSeparar').click(); };
    $('btnSeparar').onclick = () => {
      separado = !separado;
      laboratorio.separar(separado);
      $('btnSeparar').textContent = separado ? 'Reensamblar' : 'Separar piezas';
    };
    $('btnCentrar').onclick = () => { fijarModo('ave'); laboratorio.centrar(); };
    $('labMas').onclick = () => laboratorio.visor.acercar(1.15);
    $('labMenos').onclick = () => laboratorio.visor.acercar(1 / 1.15);
    $('labFull').onclick = () => pantallaCompleta(caja);
    aplicarEspecie(ESPECIES[0]);
  } catch (error) { falloWebGL(caja, error); }
}

/* ---------- Servo ---------- */
function iniciarServo() {
  const caja = $('escenaServo');
  try {
    escenas.bioingenieria = crearServo(caja);
    pintarServo();
  } catch (error) { falloWebGL(caja, error); }
}
function trazoPwm(us) {
  const periodo = 180, ancho = Math.max(2, us / 20000 * periodo), alto = 18, bajo = 70;
  let d = `M0 ${bajo}`;
  for (let i = 0; i < 2; i++) {
    const x = 20 + i * periodo;
    d += ` H${x} V${alto} H${x + ancho} V${bajo}`;
  }
  return `${d} H400`;
}
function pintarServo() {
  const angulo = Number($('srvA').value), s = pulsoServo(angulo);
  $('srvAv').textContent = `${angulo}°`;
  $('srvUs').textContent = s.us;
  $('srvPct').textContent = num(s.porcentaje, 2);
  $('srvDuty').textContent = s.duty;
  $('srvOnda').innerHTML = `<path d="${trazoPwm(s.us)}" fill="none" stroke="#f06b30" stroke-width="2"/><text x="20" y="84" font-size="11" fill="#a69d8b">20 ms por periodo</text>`;
  escenas.bioingenieria?.setAngulo(angulo);
}
$('srvA').oninput = pintarServo;
pintarServo();

/* ---------- Bioingeniería: vuelo ---------- */
function pintarHover() {
  const masa_g = Number($('bioM').value), bmm = Number($('bioR').value), V = Number($('bioV').value), rho = Number($('bioRho').value);
  $('bioMv').textContent = `${masa_g} g`;
  $('bioRv').textContent = `${bmm} mm`;
  $('bioVv').textContent = `${V} m/s`;
  $('bioRhov').textContent = `${num(rho, 3)} kg/m³`;
  const b_m = bmm / 1000;
  const h = potenciaVuelo({ masa_g, b_m, V, rho });
  $('bioT').textContent = num(h.peso * 1000);
  $('bioA').textContent = num(h.disco * 1e4, 0);
  $('bioVi').textContent = num(h.velocidadInducida, 2);
  $('bioP').textContent = num(h.potencia * 1000, 0);
  $('bioPe').textContent = num(h.especifica);
  $('bioRe').textContent = Math.round(reynolds(V, b_m / 6)).toLocaleString('es-PE');
}
function cargarBio(e) {
  $('bioM').value = e.masa;
  $('bioR').value = e.b;
  pintarHover();
}
$('bioEspecie').replaceChildren(...ESPECIES.map(e => el('option', { value: e.id, textContent: e.nombre })));
$('bioEspecie').onchange = () => cargarBio(ESPECIES.find(e => e.id === $('bioEspecie').value));
for (const id of ['bioM', 'bioR', 'bioV', 'bioRho']) $(id).oninput = pintarHover;
cargarBio(ESPECIES[0]);

/* ---------- Informática ---------- */
const CLASES = ['Rusty Blackbird', 'Evening Grosbeak', 'Red-cockaded', 'Fondo'], ES_AVE = [true, true, true, false];
function pintarSoftmax() {
  const logits = [0, 1, 2, 3].map(i => Number($(`ia${i}`).value));
  const umbral = Number($('iaU').value);
  logits.forEach((v, i) => { $(`ia${i}v`).textContent = num(v); });
  $('iaUv').textContent = num(umbral, 2);
  const p = softmax(logits);
  $('iaBarras').replaceChildren(...p.map((v, i) => {
    const relleno = el('div', { className: 'relleno' });
    relleno.style.width = `${v * 100}%`;
    const linea = el('div', { className: 'umbral-linea' });
    linea.style.left = `${umbral * 100}%`;
    return el('div', { className: 'barra-p' }, el('span', { textContent: CLASES[i] }), el('div', { className: 'pista-p' }, relleno, linea), el('b', { textContent: porcentaje(v) }));
  }));
  const d = decidir(p, ES_AVE, umbral);
  $('iaDecision').textContent = d.clase < 0 ? 'Sin apertura: ninguna clase de ave supera el umbral' : `${CLASES[d.clase]}: abre el piso ${d.piso}`;
}
for (const id of ['ia0', 'ia1', 'ia2', 'ia3', 'iaU']) $(id).oninput = pintarSoftmax;
pintarSoftmax();

function pintarVpp() {
  const P = Number($('vpP').value), S = Number($('vpS').value), E = Number($('vpE').value);
  $('vpPv').textContent = `${num(P)} %`;
  $('vpSv').textContent = `${num(S)} %`;
  $('vpEv').textContent = `${num(E)} %`;
  const v = valorPredictivo({ prevalencia: P / 100, sensibilidad: S / 100, especificidad: E / 100 });
  $('vpVpp').textContent = `${num(v.vpp * 100)} %`;
  $('vpVp').textContent = Math.round(v.vp).toLocaleString('es-PE');
  $('vpFp').textContent = Math.round(v.fp).toLocaleString('es-PE');
  $('vpFn').textContent = Math.round(v.fn).toLocaleString('es-PE');
}
for (const id of ['vpP', 'vpS', 'vpE']) $(id).oninput = pintarVpp;
pintarVpp();

function pintarNyquist() {
  const f = Number($('nyF').value), fs = Number($('nyS').value), ventana = 0.5, alto = 30, centro = 40;
  $('nyFv').textContent = `${f} Hz`;
  $('nySv').textContent = `${fs} fps`;
  const aparente = frecuenciaAparente(f, fs);
  $('nyApar').textContent = num(aparente);
  $('nyMin').textContent = `> ${2 * f}`;
  const X = t => t / ventana * 400;
  let real = '', falsa = '', puntos = '';
  for (let i = 0; i <= 800; i++) {
    const t = i / 800 * ventana;
    real += `${i ? 'L' : 'M'}${X(t).toFixed(1)} ${(centro - alto * Math.sin(2 * Math.PI * f * t)).toFixed(1)}`;
    falsa += `${i ? 'L' : 'M'}${X(t).toFixed(1)} ${(centro - alto * Math.sin(2 * Math.PI * aparente * t)).toFixed(1)}`;
  }
  for (let n = 0; n / fs <= ventana; n++) {
    const t = n / fs;
    puntos += `<rect x="${(X(t) - 2.5).toFixed(1)}" y="${(centro - alto * Math.sin(2 * Math.PI * f * t) - 2.5).toFixed(1)}" width="5" height="5" fill="#ece5d7" stroke="#1d1b18"/>`;
  }
  $('nyOnda').innerHTML = `<path d="${real}" fill="none" stroke="#a69d8b" stroke-opacity=".35" stroke-width="1"/><path d="${falsa}" fill="none" stroke="#f06b30" stroke-width="2"/>${puntos}`;
}
for (const id of ['nyF', 'nyS']) $(id).oninput = pintarNyquist;
pintarNyquist();

function pintarMemoria() {
  const lado = Number($('memL').value);
  $('memLv').textContent = `${lado}×${lado}`;
  $('memB').textContent = num(bytesImagen(lado, lado, Number($('memC').value), Number($('memT').value)) / 1024);
}
for (const id of ['memL', 'memC', 'memT']) $(id).oninput = pintarMemoria;
pintarMemoria();

/* ---------- Compuertas y acceso ---------- */
const filasPiso = {};
let ultimoEstado = null, pisoEnEspera = 0, avisoError = '', avisoHasta = 0;

for (const piso of [3, 2, 1]) {
  const estadoTxt = el('span', { className: 'estado-piso', textContent: 'Cerrada' });
  const detalle = el('div', { className: 'detalle-piso', textContent: 'Sin aperturas' });
  const boton = el('button', { className: 'btn naranja', type: 'button', textContent: 'Abrir', disabled: true });
  boton.setAttribute('aria-label', `Abrir compuerta del piso ${piso}`);
  boton.onclick = () => pedirApertura(piso);
  const numero = el('div', { className: 'numero', textContent: `P${piso}` });
  numero.setAttribute('aria-hidden', 'true');
  const fila = el('li', { className: 'piso' }, numero,
    el('div', {}, el('div', {}, el('span', { className: 'nombre-piso', textContent: `Piso ${piso}` }), estadoTxt), detalle), boton);
  $('pisos').append(fila);
  filasPiso[piso] = { fila, estadoTxt, detalle, boton };
}
function pedirApertura(piso) {
  if (ultimoEstado && ultimoEstado.control) { abrir(piso); return; }
  pisoEnEspera = piso;
  $('dlgAcceso').showModal();
}
function avisar(texto) { avisoError = texto; avisoHasta = Date.now() + 4000; pintarMensaje(); }
async function abrir(piso) {
  const { ok, codigo, datos } = await api(`/api/abrir/${piso}`, { method: 'POST' });
  if (!ok) avisar(codigo === 401 ? 'Tu sesión terminó. Vuelve a entrar.' : (datos.error || 'No se pudo enviar la orden.'));
  refrescarEstado();
}
function pintarMensaje() {
  const e = ultimoEstado;
  if (!e) return;
  let texto = '';
  if (Date.now() < avisoHasta) texto = avisoError;
  else if (e.abierta) texto = `Piso ${e.abierta} abierto. Se cierra automáticamente.`;
  else if (e.pendiente) texto = `Orden enviada al piso ${e.pendiente}.`;
  else if (!e.en_linea) texto = 'Placa sin conexión. Para probar sin ella, activa Modo prueba.';
  if ($('mensaje').textContent !== texto) $('mensaje').textContent = texto;
}
function pintarEstado(e) {
  ultimoEstado = e;
  $('placa').dataset.tipo = e.en_linea ? 'bien' : 'critico';
  $('placaTexto').textContent = prueba ? 'Modo prueba' : (e.en_linea ? 'Placa en línea' : 'Placa desconectada');
  $('btnSesion').textContent = e.control ? 'Salir' : 'Entrar';
  $('btnSesion').hidden = Boolean(prueba);
  const ocupada = e.abierta || e.pendiente;
  for (const [piso, p] of Object.entries(filasPiso)) {
    const abierta = e.abierta === Number(piso);
    p.fila.classList.toggle('abierta', abierta);
    p.estadoTxt.textContent = abierta ? 'Abierta' : (e.pendiente === Number(piso) ? 'Enviando…' : 'Cerrada');
    p.boton.disabled = !e.en_linea || Boolean(ocupada);
  }
  escenas.comedero?.setAbierta(e.abierta);
  pintarMensaje();
}

let idMostrado = -1;
async function refrescarEstado() {
  try {
    const { ok, datos } = await api('/api/estado');
    if (!ok) throw new Error();
    pintarEstado(datos);
    if (datos.ultimo_id !== idMostrado) {
      idMostrado = datos.ultimo_id;
      await Promise.all([refrescarEventos(), refrescarEstadisticas()]);
    }
  } catch {
    $('placa').dataset.tipo = 'critico';
    $('placaTexto').textContent = 'Sin conexión';
  }
}
$('btnSesion').onclick = async () => {
  if (ultimoEstado && ultimoEstado.control) {
    await api('/api/logout', { method: 'POST' });
    refrescarEstado();
  } else {
    pisoEnEspera = 0;
    $('dlgAcceso').showModal();
  }
};
$('btnCancelar').onclick = () => $('dlgAcceso').close();
$('dlgAcceso').onclose = () => { $('errorAcceso').textContent = ''; $('clave').value = ''; };
$('formAcceso').onsubmit = async ev => {
  ev.preventDefault();
  const { ok, datos } = await api('/api/login', enviarJson({ clave: $('clave').value }));
  if (!ok) { $('errorAcceso').textContent = datos.error || 'Esta versión publicada no tiene servidor. Usa Modo prueba.'; $('clave').value = ''; $('clave').focus(); return; }
  $('dlgAcceso').close();
  await refrescarEstado();
  if (pisoEnEspera) abrir(pisoEnEspera);
  pisoEnEspera = 0;
};

/* ---------- Imagen en vivo: una a la vez, cada segundo ---------- */
let vivoActivo = true;
const imagen = $('vivoImg');
function pedirImagen() {
  const visible = !$('v-comedero').hidden;
  if (vivoActivo && visible && !document.hidden) imagen.src = prueba ? dibujarPrueba('Vista en vivo', prueba.pisoAbierto()) : `/api/vivo.jpg?t=${Date.now()}`;
  else setTimeout(pedirImagen, 1000);
}
function mostrarVivo(hay) {
  imagen.hidden = !hay;
  $('marcaVivo').hidden = !hay || !vivoActivo;
  $('sinSenal').hidden = hay;
}
imagen.onload = () => { mostrarVivo(true); setTimeout(pedirImagen, 1000); };
imagen.onerror = () => {
  mostrarVivo(false);
  $('sinSenal').textContent = 'Sin señal. La imagen aparece cuando la placa está conectada.';
  setTimeout(pedirImagen, 2000);
};
$('btnVivo').onclick = () => {
  vivoActivo = !vivoActivo;
  $('btnVivo').textContent = vivoActivo ? 'Pausar' : 'Reanudar';
  $('marcaVivo').hidden = !vivoActivo || imagen.hidden;
};

/* ---------- Historial ---------- */
const textoCompuerta = p => p ? `Piso ${p}` : 'Sin compuerta';
const nombreOrigen = { auto: 'Automático', manual: 'Manual' };
function fotoEnlace(e) {
  const foto = el('img', { src: e.foto || `/foto/${e.id}`, alt: `Foto del registro de ${fechaCorta(e.fecha)}`, loading: 'lazy' });
  if (e.foto) return foto;
  return el('a', { href: `/foto/${e.id}`, target: '_blank', rel: 'noopener' }, foto);
}
async function refrescarEventos() {
  const { datos: eventos } = await api('/api/eventos');
  $('historialVacio').hidden = eventos.length > 0;
  $('historialFilas').replaceChildren(...eventos.map(e => {
    const manual = e.origen === 'manual';
    const origen = el('span', { className: `chip ${manual ? 'manual' : ''}`, textContent: nombreOrigen[e.origen] });
    const celdas = [fotoEnlace(e), fechaCorta(e.fecha), manual ? '—' : e.ave, manual ? '—' : porcentaje(e.confianza), textoCompuerta(e.piso), origen];
    return el('tr', {}, ...celdas.map(c => el('td', {}, c)));
  }));
  const u = eventos.find(e => e.origen === 'auto');
  if (!u) {
    $('ultima').replaceChildren(el('p', { className: 'ceja', textContent: 'Última detección' }), el('h2', { textContent: 'Sin visitas todavía' }), el('p', { textContent: 'Cuando la cámara reconozca un ave, su foto aparecerá aquí.' }));
    return;
  }
  $('ultima').replaceChildren(fotoEnlace(u), el('p', { className: 'ceja', textContent: 'Última detección' }), el('h2', { textContent: u.ave }),
    el('dl', {},
      el('dt', { textContent: 'Confianza' }), el('dd', { textContent: porcentaje(u.confianza) }),
      el('dt', { textContent: 'Compuerta' }), el('dd', { textContent: textoCompuerta(u.piso) }),
      el('dt', { textContent: 'Fecha' }), el('dd', { textContent: fechaCorta(u.fecha) })));
}

/* ---------- Estadísticas ---------- */
const tip = $('tip');
function conTooltip(nodo, texto) {
  nodo.onpointerenter = ev => { tip.textContent = texto; tip.hidden = false; moverTip(ev); };
  nodo.onpointermove = moverTip;
  nodo.onpointerleave = () => { tip.hidden = true; };
}
function moverTip(ev) { tip.style.left = `${ev.clientX}px`; tip.style.top = `${ev.clientY}px`; }

function pintarBarras(contenedor, filas) {
  if (!filas.length) { contenedor.replaceChildren(el('p', { className: 'vacio', textContent: 'Sin visitas registradas.' })); return; }
  const maximo = Math.max(...filas.map(f => f[1]));
  contenedor.replaceChildren(...filas.map(([nombre, n]) => {
    const barra = el('div', { className: 'barra-h' });
    barra.style.width = `${n / maximo * 82}%`;
    const fila = el('div', { className: 'fila-barra' }, el('div', { className: 'nombre', textContent: nombre }), el('div', { className: 'riel' }, barra, el('b', { textContent: n })));
    conTooltip(fila, `${nombre}: ${veces(n, 'visita', 'visitas')}`);
    return fila;
  }));
}
function pintarColumnas(contenedor, tablaDatos, filas, encabezado) {
  // filas: [clave completa para tooltip y tabla, n, marca del eje o '']
  const maximo = Math.max(1, ...filas.map(f => f[1]));
  const hayDatos = filas.some(f => f[1] > 0);
  const indiceMaximo = filas.findIndex(f => f[1] === maximo);
  const columnas = el('div', { className: 'columnas' });
  columnas.setAttribute('aria-hidden', 'true');
  filas.forEach(([clave, n], i) => {
    const pct = n / maximo * 100;
    const barra = el('div', { className: 'barra-v' });
    barra.style.height = `${pct}%`;
    const col = el('div', { className: 'col' }, barra);
    if (hayDatos && i === indiceMaximo) {
      const tapa = el('span', { className: 'tapa', textContent: n });
      tapa.style.bottom = `calc(${pct}% + 2px)`;
      col.append(tapa);
    }
    conTooltip(col, `${clave}: ${veces(n, 'visita', 'visitas')}`);
    columnas.append(col);
  });
  const eje = el('div', { className: 'eje' }, ...filas.map(f => el('span', { textContent: f[2] })));
  eje.setAttribute('aria-hidden', 'true');
  contenedor.replaceChildren(columnas, eje);
  tablaDatos.replaceChildren(el('table', {},
    el('thead', {}, el('tr', {}, el('th', { textContent: encabezado }), el('th', { textContent: 'Visitas' }))),
    el('tbody', {}, ...filas.filter(f => f[1] > 0).map(f => el('tr', {}, el('td', { textContent: f[0] }), el('td', { textContent: f[1] }))))));
}

let resumen = null;
async function refrescarEstadisticas() {
  const { datos: s } = await api('/api/estadisticas');
  resumen = s;
  $('iHoy').textContent = s.visitas_hoy;
  $('iTotal').textContent = s.visitas_total;
  $('iManual').textContent = s.manuales;
  $('iAves').textContent = s.por_ave.length;
  pintarBarras($('gAve'), s.por_ave);
  pintarPines();
  for (const piso of [1, 2, 3]) {
    const aperturas = veces(s.por_piso[piso] || 0, 'apertura', 'aperturas');
    const especie = ESPECIES[piso - 1];
    filasPiso[piso].detalle.textContent = `${especie.nombre} · ${especie.alimento} · ${aperturas}`;
  }
  const porDia = Object.fromEntries(s.por_dia);
  const base = Date.parse(`${s.hoy}T00:00:00Z`);
  const dias = Array.from({ length: 14 }, (_, i) => new Date(base - (13 - i) * 864e5).toISOString().slice(0, 10));
  pintarColumnas($('gDia'), $('tDia'), dias.map((d, i) => {
    const corto = `${d.slice(8)}/${d.slice(5, 7)}`;
    return [corto, porDia[d] || 0, (13 - i) % 4 === 0 ? corto : ''];
  }), 'Día');
  const porHora = Object.fromEntries(s.por_hora);
  pintarColumnas($('gHora'), $('tHora'), Array.from({ length: 24 }, (_, h) => {
    const hh = String(h).padStart(2, '0');
    return [`${hh}:00`, porHora[hh] || 0, h % 6 === 0 ? `${hh}h` : ''];
  }), 'Hora');
}

/* ---------- Modo prueba ---------- */
const lienzoPrueba = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
function dibujarPrueba(texto, piso) {
  const c = lienzoPrueba.getContext('2d');
  c.fillStyle = '#20463a';
  c.fillRect(0, 0, 320, 240);
  c.fillStyle = '#e23d3d';
  c.fillRect(150, 120, 20, 80);
  c.fillStyle = '#f06b30';
  c.fillRect(132, 108, 56, 14);
  if (piso) {
    c.fillStyle = '#3f9a5a';
    c.beginPath();
    c.ellipse(232, 96, 34, 15, -0.2, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#ece5d7';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(200, 102);
    c.lineTo(160, 112);
    c.stroke();
  }
  c.fillStyle = '#ece5d7';
  c.font = '13px monospace';
  c.fillText(`MODO PRUEBA ${new Date().toLocaleTimeString('es-PE')}`, 12, 62);
  c.fillText(piso ? `${texto} · piso ${piso}` : texto, 12, 226);
  return lienzoPrueba.toDataURL('image/jpeg', 0.7);
}
function activarPrueba(si) {
  prueba = si ? crearPrueba({ especies: ESPECIES, imagen: (ave, piso) => dibujarPrueba(ave === 'manual' ? 'Apertura manual' : ave, piso) }) : null;
  si ? sessionStorage.setItem('prueba', '1') : sessionStorage.removeItem('prueba');
  $('avisoPrueba').hidden = !si;
  $('btnPrueba').textContent = si ? 'Salir de prueba' : 'Modo prueba';
  $('btnPrueba').classList.toggle('naranja', si);
  idMostrado = -1;
  refrescarEstado();
}
$('btnPrueba').onclick = () => activarPrueba(!prueba);
$('btnSalirPrueba').onclick = () => activarPrueba(false);

mostrarVista();
if (sessionStorage.getItem('prueba')) activarPrueba(true);
refrescarEstado();
setInterval(refrescarEstado, 1500);
pedirImagen();

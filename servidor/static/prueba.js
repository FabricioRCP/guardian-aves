// Modo prueba: imita al servidor y a la placa dentro del navegador.
// No escribe en la base de datos real ni envia ordenes a la maqueta.
const SEGUNDOS_ABIERTA = { auto: 5, manual: 3 };
const LIMA_MS = 5 * 3600 * 1000;
const DIA_MS = 24 * 3600 * 1000;
const fechaLima = ms => new Date(ms - LIMA_MS).toISOString().slice(0, 19).replace('T', ' ');

function agrupar(lista, clave) {
  const cuenta = new Map();
  for (const e of lista) cuenta.set(clave(e), (cuenta.get(clave(e)) || 0) + 1);
  return [...cuenta.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
}

export function crearPrueba({ especies, imagen, ahora = () => Date.now(), azar = Math.random, semilla = 40 }) {
  let id = 0, abierta = [0, 0], proximaAve = ahora() + 6000;
  const eventos = [];

  function registrar({ ave, confianza, piso, origen, ms = ahora() }) {
    eventos.push({ id: ++id, fecha: fechaLima(ms), ave, confianza, piso, origen, foto: imagen(ave, piso) });
  }

  const piso_abierto = () => (ahora() < abierta[1] ? abierta[0] : 0);

  function abrir(piso, origen, ave, confianza) {
    abierta = [piso, ahora() + SEGUNDOS_ABIERTA[origen] * 1000];
    registrar({ ave, confianza, piso, origen });
  }

  function detectar(indice) {
    if (piso_abierto()) return false;
    abrir(indice + 1, 'auto', especies[indice].nombre, 0.76 + azar() * 0.23);
    proximaAve = ahora() + 12000 + azar() * 10000;
    return true;
  }

  for (let i = 0; i < semilla; i++) {
    const indice = Math.floor(azar() * especies.length);
    const ms = ahora() - (1 + Math.floor(azar() * 13)) * DIA_MS - azar() * DIA_MS;
    registrar({ ave: especies[indice].nombre, confianza: 0.76 + azar() * 0.23, piso: indice + 1, origen: 'auto', ms });
  }

  function estado() {
    if (ahora() >= proximaAve && !detectar(Math.floor(azar() * especies.length))) proximaAve = ahora() + 2000;
    return { en_linea: true, abierta: piso_abierto(), pendiente: 0, ultimo_id: id, control: true };
  }

  function estadisticas() {
    const hoy = fechaLima(ahora()).slice(0, 10);
    const visitas = eventos.filter(e => e.origen === 'auto');
    const por_dia = agrupar(visitas, e => e.fecha.slice(0, 10));
    const pares = new Set(visitas.map(e => `${e.piso}|${e.ave}`));
    return {
      hoy,
      visitas_hoy: visitas.filter(e => e.fecha.startsWith(hoy)).length,
      visitas_total: visitas.length,
      manuales: eventos.length - visitas.length,
      por_dia,
      por_ave: agrupar(visitas, e => e.ave).sort((a, b) => b[1] - a[1]),
      por_hora: agrupar(visitas, e => e.fecha.slice(11, 13)),
      por_piso: Object.fromEntries(agrupar(eventos.filter(e => e.piso), e => e.piso)),
      aves_por_piso: [...pares].map(p => { const [piso, ave] = p.split('|'); return [Number(piso), ave]; }),
    };
  }

  function api(ruta) {
    const orden = ruta.match(/^\/api\/abrir\/(\d)$/);
    let datos;
    if (orden) {
      if (piso_abierto()) return { ok: false, codigo: 409, datos: { error: 'Hay una compuerta en uso. Intenta en unos segundos.' } };
      abrir(Number(orden[1]), 'manual', 'manual', 1);
      datos = { ok: true };
    } else if (ruta === '/api/estado') datos = estado();
    else if (ruta === '/api/eventos') datos = [...eventos].sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.id - a.id)).slice(0, 50);
    else if (ruta === '/api/estadisticas') datos = estadisticas();
    else return { ok: false, codigo: 404, datos: {} };
    return { ok: true, codigo: 200, datos };
  }

  return { api, detectar, pisoAbierto: piso_abierto };
}

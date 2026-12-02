// Calculos de las secciones educativas. Sin dependencias, para poder probarlos con Node.
export const G = 9.81;

// Potencia inducida en vuelo nivelado: disco de area pi*b^2/4 y factor k del modelo clasico.
export function potenciaVuelo({ masa_g, b_m, V, rho, k = 1.2 }) {
  const masa = masa_g / 1000;
  const peso = masa * G;
  const disco = Math.PI * b_m ** 2 / 4;
  const velocidadInducida = peso / (2 * rho * V * disco);
  const potencia = k * peso * velocidadInducida;
  return { peso, disco, velocidadInducida, potencia, especifica: potencia / masa };
}

export const reynolds = (V, cuerda_m, nu = 1.5e-5) => V * cuerda_m / nu;

// Modelo didactico del aleteo, en multiplos del peso: todo el soporte se genera en la bajada.
export function sustentacion(fase) {
  return Math.PI * Math.max(0, Math.cos(fase));
}

// Misma aritmetica entera que dutyParaAngulo() en el firmware.
export function pulsoServo(angulo, usMin = 500, usMax = 2400) {
  const grados = Math.min(180, Math.max(0, Math.round(angulo)));
  const us = usMin + Math.floor((usMax - usMin) * grados / 180);
  const duty = Math.floor(us * 16384 / 20000);
  return { us, duty, porcentaje: us / 200 };
}

export function softmax(logits) {
  const exp = logits.map(Math.exp);
  const suma = exp.reduce((a, b) => a + b, 0);
  return exp.map(v => v / suma);
}

// Igual que loop() en el firmware: primera clase de ave que supera el umbral.
export function decidir(probabilidades, esAve, umbral) {
  let posicion = 0;
  for (let i = 0; i < probabilidades.length; i++) {
    if (!esAve[i]) continue;
    if (probabilidades[i] > umbral) return { clase: i, piso: posicion < 3 ? posicion + 1 : 0 };
    posicion++;
  }
  return { clase: -1, piso: 0 };
}

export function valorPredictivo({ prevalencia, sensibilidad, especificidad, poblacion = 10000 }) {
  const reales = poblacion * prevalencia;
  const vp = reales * sensibilidad;
  const fp = (poblacion - reales) * (1 - especificidad);
  return { vp, fp, fn: reales - vp, vpp: vp + fp ? vp / (vp + fp) : 0 };
}

export const frecuenciaAparente = (f, fs) => Math.abs(f - Math.round(f / fs) * fs);

export const bytesImagen = (ancho, alto, canales, bytesPorValor) => ancho * alto * canales * bytesPorValor;

// Que ejecuta una vuelta de loop() en el firmware. Solo para la guia.
export function recorridoLoop({ etiqueta, confianza, ordenWeb, umbral = 0.75 }) {
  const NIVELES = { 'Rusty Blackbird': [1, 'Semillas grandes'], 'Evening Grosbeak': [2, 'Mezcla media'], 'Red-cockaded Woodpecker': [3, 'Alpiste'] };
  const paso = (funcion, texto, clave = false) => ({ funcion, texto, clave });
  const pasos = [
    paso('ei_camera_capture()', 'toma la foto.'),
    paso('run_classifier()', `el modelo da ${Math.round(confianza * 100)} % a “${etiqueta}”.`),
  ];
  if (etiqueta !== 'fondo' && confianza > umbral) {
    const nivel = NIVELES[etiqueta];
    if (nivel) {
      pasos.push(
        paso('buscarAve()', `encuentra la ficha: nivel ${nivel[0]}, ${nivel[1]}.`),
        paso(`moverServo(${nivel[0] - 1}, 90)`, 'abre la compuerta.', true),
        paso('enviarRegistro()', 'envía la foto al servidor.'),
        paso('delay()', 'completa 5 s con la compuerta abierta.'),
        paso(`moverServo(${nivel[0] - 1}, 0)`, 'cierra la compuerta.', true),
      );
    } else {
      pasos.push(paso('buscarAve()', 'no la encuentra: devuelve nullptr.', true), paso('enviarRegistro()', 'registra la visita con nivel 0, sin abrir nada.'));
    }
    pasos.push(paso('delay(MS_PAUSA_ESCANEO)', 'espera 2 s para no repetir la visita.'));
    if (ordenWeb) pasos.push(paso('sincronizar()', 'no se ejecuta en esta vuelta: la orden se atenderá en la siguiente.'));
  } else {
    pasos.push(paso('claseAve == -1', 'ninguna clase de ave superó el 75 %.'));
    if (ordenWeb) {
      pasos.push(
        paso('sincronizar()', 'el servidor responde que hay que abrir el nivel 2.'),
        paso('moverServo(1, 90)', 'abre la compuerta.', true),
        paso('enviarRegistro()', 'registra la apertura manual.'),
        paso('delay()', 'completa 3 s con la compuerta abierta.'),
        paso('moverServo(1, 0)', 'cierra la compuerta.', true),
      );
    } else {
      pasos.push(paso('sincronizar()', 'el servidor responde que no hay órdenes.'));
    }
  }
  pasos.push(paso('free(snapshot_buf)', 'devuelve la memoria y la foto.'), paso('delay(MS_DESCANSO_ESCANEO)', 'descansa 1 s y empieza otra vuelta.'));
  return pasos;
}

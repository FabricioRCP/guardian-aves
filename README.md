# Guardián de Aves en Peligro de Extinción

**Comedero inteligente con machine learning y analítica en tiempo real.**
Proyecto de Proyectos Interdisciplinarios II (PI6002), UTEC, ciclo 2026-2. Reconocido como el mejor proyecto de su sección.

Comedero de tres niveles, uno por especie amenazada, cada uno con su alimento y una compuerta movida por un servo. Una ESP32-CAM con un modelo de TinyML (Edge Impulse) reconoce al ave y abre solo su nivel; un servidor Flask registra cada visita y una web muestra la cámara en vivo, permite abrir compuertas y explica el sistema con modelos 3D.

| Nivel | Especie | Alimento | Pin |
|---|---|---|---|
| 1 | Rusty Blackbird | Semillas grandes | GPIO 13 |
| 2 | Evening Grosbeak | Mezcla media | GPIO 14 |
| 3 | Red-cockaded Woodpecker | Alpiste | GPIO 15 |

Póster: [poster/Poster_PI2_Guardian_de_Aves.pdf](poster/Poster_PI2_Guardian_de_Aves.pdf)

## Cómo funciona

```
ESP32-CAM (cámara + TinyML + 3 servos + PIR) ──Wi-Fi──► Servidor Flask ──► Base de datos
                                                               │
                                                      Panel web (laptop y celular)
```

- La placa decide sola y abre la compuerta aunque se caiga la red.
- Cada segundo consulta al servidor si alguien pulsó "Abrir" y, si alguien mira la cámara, sube la imagen.
- Busca el servidor sola en la red: no hace falta escribir la IP de la laptop.
- `DETECCION_AUTOMATICA` en el firmware: `true` abre por PIR + modelo; `false` solo con el botón de la web (modo demostración).

## Carpetas

| Carpeta | Qué hay |
|---|---|
| `firmware/` | Código de la ESP32-CAM (Arduino). |
| `servidor/` | Servidor Flask, panel web (`index.html`, `static/`) y pruebas. |
| `guia_mecatronica/` | Guía interactiva de conexiones para el equipo de mecatrónica. |
| `poster/` | Póster académico. |

## Poner en marcha

### Servidor (laptop)

```bash
cd servidor
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
copy .env.example .env        # y cambiar los valores
.venv\Scripts\python app.py
```

- Panel: `http://localhost:5000` · desde el celular: `http://IP-DE-LA-LAPTOP:5000`
- Página simple de botones para el celular: `/static/simple.html`
- En Windows, abrir el puerto 5000 en el firewall (como administrador):
  `netsh advfirewall firewall add rule name="Comedero 5000" dir=in action=allow protocol=TCP localport=5000`
- Pruebas: `.venv\Scripts\python test_app.py`

### Firmware (ESP32-CAM)

1. Arduino IDE con el núcleo ESP32 3.x. Placa **AI Thinker ESP32-CAM**, partición **Huge APP**.
2. Instalar la librería del modelo exportada desde Edge Impulse (`Detector_aves_inferencing`, no incluida aquí) con *Sketch > Include Library > Add .ZIP Library*.
3. En `firmware/comedero_esp32cam/comedero_esp32cam.ino` completar `WIFI_SSID`, `WIFI_PASS` y `CLAVE_PLACA` (igual a `DEVICE_KEY` del `.env`).
4. Para cargar con un adaptador FTDI: unir GPIO 0 con GND, desconectar el PIR de GPIO 2 y presionar RST. Al terminar, quitar el puente y presionar RST.

Notas de hardware aprendidas en las pruebas:
- **No usar la librería ESP32Servo**: le quita a la cámara su reloj y deja de entregar fotos. El firmware genera el PWM de los servos directamente con LEDC en el temporizador 1.
- Servos con fuente externa de 5 V y **tierra común** con la placa.
- Sin tarjeta microSD: GPIO 13, 14 y 15 son del lector.

## Equipo

Equipo interdisciplinario de Sistemas de la Información, Mecatrónica, Mecánica y Ciberseguridad (UTEC).

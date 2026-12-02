/* Guardian de Aves, firmware de la ESP32-CAM: version de Fallido1 con estos arreglos (todo lo demas se conserva):
 *  1. La camara vuelve a JPEG y la memoria de imagen va siempre en PSRAM. En Fallido1
 *     se pedia RGB565 (dos fotos de 150 KB) y la PSRAM se consultaba antes de activarse,
 *     asi que la camara podia no iniciar: sin foto no hay imagen en la web ni deteccion.
 *  2. A la web se envia el JPEG tal como sale de la camara, sin volver a comprimirlo.
 *  3. Una sola peticion por sincronizacion (Fallido1 hacia POST y luego GET: hasta 8 s
 *     bloqueado si el servidor no responde).
 *  4. Cada error HTTP se explica en el Monitor Serie.
 *  5. Sensor PIR HC-SR501 en GPIO 2: solo se buscan aves cuando detecta movimiento.
 */
#include <Detector_aves_inferencing.h>
#include "edge-impulse-sdk/dsp/image/image.hpp"

#include "esp_camera.h"
#include "driver/ledc.h"   // PWM de los servos (sin libreria externa).
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>  // Recuerda la ultima IP del servidor aunque se apague la placa.

/* ========================= AJUSTAR ANTES DE CARGAR ========================= */
const char *WIFI_SSID = "xxx";  // Red de 2.4 GHz; mayusculas y simbolos exactos.
const char *WIFI_PASS = "xxx";

// La IP de la laptop ya no se escribe: la placa la busca sola en la red al conectarse
// (y otra vez si el servidor deja de responder). Solo deben estar en la misma red.
const uint16_t PUERTO_SERVIDOR = 5000;
String servidor = "";  // Se completa al encontrarlo, p. ej. "http://192.168.21.175:5000".
const char *CLAVE_PLACA = "PEGAR_DEVICE_KEY";  // Igual a DEVICE_KEY de servidor/.env.

/* ============================ AVES Y NIVELES ============================== */
struct AveNivel {
    const char *etiqueta;
    int nivel;
    const char *alimento;
};

const AveNivel AVES[] = {
    {"Rusty Blackbird",         1, "Semillas grandes"},
    {"Evening Grosbeak",        2, "Mezcla media"},
    {"Red-cockaded Woodpecker", 3, "Alpiste"},
    {"Red-cockaed Woodpecker",  3, "Alpiste"},  // Asi esta escrita en el modelo actual.
};

const char *CLASES_SIN_AVE[] = {"Fondo", "fondo", "ruido"};  // "Fondo" es la clase del modelo actual.

/* =============================== CALIBRACION ============================== */
const float UMBRAL_CONFIANZA = 0.50;

// false = modo demostracion: las compuertas SOLO se abren con el boton de la web
// (panel o pagina del celular). La camara sigue enviando la imagen en vivo.
// true = el PIR y el modelo abren la compuerta del ave reconocida.
const bool DETECCION_AUTOMATICA = false;

// Verifica que estos pines no choquen con tu placa ESP32-CAM (evita pines de flash/SD si usas SD)
const uint8_t PIN_SERVO[3]        = {13, 14, 15};

// Sensor de movimiento PIR HC-SR501: VCC a 5 V, GND a GND comun, OUT a GPIO 2.
// Su salida es de 3.3 V, segura para la placa. Tras encenderlo necesita ~1 min
// para estabilizarse. GPIO 2 es pin de arranque: si al subir el programa falla
// la conexion, desconecta OUT del PIR mientras cargas.
const uint8_t PIN_PIR = 2;
const int     ANGULO_CERRADO[3]   = {120, 25, 90};
const int     ANGULO_ABIERTO[3]   = {0, 120, 0};

// Rango seguro para la mayoria de servos hobby (ajustable si tu servo lo requiere)
const int PULSO_MIN_US = 500;
const int PULSO_MAX_US = 2400;

const unsigned long MS_ABIERTA_AUTO     = 5000;
const unsigned long MS_ABIERTA_MANUAL   = 3000;
const unsigned long MS_PAUSA_ESCANEO    = 2000;
const unsigned long MS_DESCANSO_ESCANEO = 1000;
const unsigned long MS_ENTRE_SYNC       = 1000;

/* ============================ PINES DE LA CAMARA ============================ */
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

#define EI_CAMERA_RAW_FRAME_BUFFER_COLS 320
#define EI_CAMERA_RAW_FRAME_BUFFER_ROWS 240
#define EI_CAMERA_FRAME_BYTE_SIZE       3

#if EI_CLASSIFIER_OBJECT_DETECTION == 1
#error "Este firmware espera un modelo de clasificacion de imagen, no de deteccion de objetos (FOMO)."
#endif
#if !defined(EI_CLASSIFIER_SENSOR) || EI_CLASSIFIER_SENSOR != EI_CLASSIFIER_SENSOR_CAMERA
#error "Invalid model for current sensor"
#endif

static bool debug_nn = false;
static bool is_initialised = false;

uint8_t *raw_rgb_buf = nullptr;     // Buffer QVGA RGB888 para enviar JPEG
uint8_t *model_rgb_buf = nullptr;   // Buffer redimensionado para Edge Impulse
camera_fb_t *fb_actual = nullptr;

WiFiClient clientePlano;
WiFiClientSecure clienteSeguro;
unsigned long ultimaSync = 0;
bool vivoActivo = true;

static camera_config_t camera_config = {
    .pin_pwdn = PWDN_GPIO_NUM,
    .pin_reset = RESET_GPIO_NUM,
    .pin_xclk = XCLK_GPIO_NUM,
    .pin_sscb_sda = SIOD_GPIO_NUM,
    .pin_sscb_scl = SIOC_GPIO_NUM,

    .pin_d7 = Y9_GPIO_NUM,
    .pin_d6 = Y8_GPIO_NUM,
    .pin_d5 = Y7_GPIO_NUM,
    .pin_d4 = Y6_GPIO_NUM,
    .pin_d3 = Y5_GPIO_NUM,
    .pin_d2 = Y4_GPIO_NUM,
    .pin_d1 = Y3_GPIO_NUM,
    .pin_d0 = Y2_GPIO_NUM,
    .pin_vsync = VSYNC_GPIO_NUM,
    .pin_href = HREF_GPIO_NUM,
    .pin_pclk = PCLK_GPIO_NUM,

    .xclk_freq_hz = 10000000,       // La OV5640 de esta placa no es estable a 20 MHz.
    .ledc_timer = LEDC_TIMER_0,      // La camara usa el temporizador 0; los servos, 1 a 3.
    .ledc_channel = LEDC_CHANNEL_0,

    // JPEG: se envia tal cual a la web y se descomprime para el modelo.
    .pixel_format = PIXFORMAT_JPEG,
    .frame_size = FRAMESIZE_QVGA,    // 320 x 240.

    .jpeg_quality = 12,
    .fb_count = 1,
    .fb_location = CAMERA_FB_IN_PSRAM,
    .grab_mode = CAMERA_GRAB_WHEN_EMPTY,
};

bool ei_camera_init(void);
bool ei_camera_capture(uint32_t img_width, uint32_t img_height, uint8_t *out_buf);
int ei_camera_get_data(size_t offset, size_t length, float *out_ptr);

/* ================================= SERVOS ==================================
 * Se generan con el PWM del ESP32 (LEDC) en el temporizador 1. NO usar ESP32Servo:
 * probado en esta placa, al conectar los servos con esa libreria la camara deja de
 * entregar fotos porque le quita su reloj (temporizador 0).
 */
const ledc_mode_t SERVO_MODO = LEDC_LOW_SPEED_MODE;
const ledc_timer_t SERVO_TIMER = LEDC_TIMER_1;
const uint32_t SERVO_PERIODO_US = 20000;          // 50 Hz.
const uint32_t SERVO_RESOLUCION = 1 << 14;        // 14 bits.

ledc_channel_t canalServo(int indice) {
    return (ledc_channel_t)(LEDC_CHANNEL_1 + indice);  // El canal 0 es de la camara.
}

void moverServoGrados(int indice, int angulo) {
    if (indice < 0 || indice > 2) return;
    angulo = constrain(angulo, 0, 180);
    int pulso = map(angulo, 0, 180, PULSO_MIN_US, PULSO_MAX_US);
    ledc_set_duty(SERVO_MODO, canalServo(indice), (uint32_t)pulso * SERVO_RESOLUCION / SERVO_PERIODO_US);
    ledc_update_duty(SERVO_MODO, canalServo(indice));
    Serial.printf("Servo %d -> %d deg (%d us)\n", indice, angulo, pulso);
}

void iniciarServos() {
    ledc_timer_config_t timer = {};
    timer.speed_mode = SERVO_MODO;
    timer.timer_num = SERVO_TIMER;
    timer.duty_resolution = LEDC_TIMER_14_BIT;
    timer.freq_hz = 1000000 / SERVO_PERIODO_US;
    timer.clk_cfg = LEDC_AUTO_CLK;
    if (ledc_timer_config(&timer) != ESP_OK) Serial.println("ERROR: no se pudo configurar el PWM de los servos");

    for (int i = 0; i < 3; i++) {
        ledc_channel_config_t canal = {};
        canal.gpio_num = PIN_SERVO[i];
        canal.speed_mode = SERVO_MODO;
        canal.channel = canalServo(i);
        canal.timer_sel = SERVO_TIMER;
        if (ledc_channel_config(&canal) != ESP_OK) {
            Serial.printf("ERROR: No se pudo configurar el servo en pin %d\n", PIN_SERVO[i]);
        }
        moverServoGrados(i, ANGULO_CERRADO[i]);
        delay(150);
    }
}

/* ============================ ETIQUETA -> NIVEL ============================ */
bool esClaseDeAve(const char *etiqueta) {
    for (const char *sinAve : CLASES_SIN_AVE) {
        if (strcmp(etiqueta, sinAve) == 0) return false;
    }
    return true;
}

const AveNivel *buscarAve(const char *etiqueta) {
    for (const AveNivel &ave : AVES) {
        if (strcmp(etiqueta, ave.etiqueta) == 0) return &ave;
    }
    return nullptr;
}

/* ======================= COMUNICACION CON EL SERVIDOR ====================== */
// Traduce el codigo HTTP a la causa mas probable, para el Monitor Serie.
const char *explicarHttp(int codigo) {
    if (codigo == 200) return "(OK)";
    if (codigo == 401) return "(CLAVE_PLACA distinta de DEVICE_KEY en servidor/.env)";
    if (codigo == 400) return "(el servidor rechazo los datos: lee el motivo en la consola de Flask)";
    if (codigo == 404) return "(esa ruta no existe: ejecuta servidor/app.py, no el servidor viejo)";
    if (codigo < 0) return "(no llega al servidor: revisa que la laptop siga en la misma red, con app.py abierto)";
    return "";
}

/* ---------------------- Busqueda automatica del servidor -------------------- */
Preferences memoria;
int fallasSeguidas = 0;

// true solo si en esa IP responde el servidor del comedero aceptando nuestra clave.
bool esServidor(IPAddress ip) {
    WiFiClient prueba;
    if (!prueba.connect(ip, PUERTO_SERVIDOR, 150)) return false;  // Puerto cerrado: no es la laptop.
    prueba.stop();
    HTTPClient http;
    http.setConnectTimeout(1000);
    http.setTimeout(1500);
    if (!http.begin(clientePlano, "http://" + ip.toString() + ":" + PUERTO_SERVIDOR + "/api/placa/sync")) return false;
    http.addHeader("X-Device-Key", CLAVE_PLACA);
    int codigo = http.GET();
    http.end();
    if (codigo == 401) Serial.printf("  %s es el servidor, pero CLAVE_PLACA no coincide\n", ip.toString().c_str());
    return codigo == 200;
}

// Recorre la red (mascara 255.255.255.0, la de los hotspots) buscando la laptop. Prueba
// primero la ultima IP que funciono y la terminacion .175, que el hotspot suele repetir.
// ponytail: barrido secuencial, hasta ~40 s si la laptop esta al final; usar UDP si molesta.
bool buscarServidor() {
    if (WiFi.status() != WL_CONNECTED) return false;
    IPAddress yo = WiFi.localIP();
    Serial.println("Buscando el servidor en la red...");

    auto probar = [&](IPAddress ip) {
        if (ip[0] == 0 || ip == yo || !esServidor(ip)) return false;
        servidor = "http://" + ip.toString() + ":" + String(PUERTO_SERVIDOR);
        memoria.putString("ip", ip.toString());
        Serial.printf("Servidor encontrado: %s\n", servidor.c_str());
        return true;
    };

    IPAddress guardada;
    guardada.fromString(memoria.getString("ip", "0.0.0.0"));
    if (guardada[0] == yo[0] && guardada[1] == yo[1] && guardada[2] == yo[2] && probar(guardada)) return true;
    IPAddress ip = yo;
    ip[3] = 175;
    if (probar(ip)) return true;
    for (int h = 1; h < 255; h++) {
        ip[3] = h;
        if (probar(ip)) return true;
    }
    Serial.println("No se encontro el servidor: la laptop debe estar en la misma red y con app.py abierto.");
    return false;
}

bool configurarClienteHttp(HTTPClient &http, const char *ruta) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("HTTP omitido: sin conexion Wi-Fi");
        return false;
    }
    if (servidor.isEmpty()) return false;  // Todavia no se encontro; loop() lo sigue buscando.
    WiFiClient &cliente = servidor.startsWith("https")
                              ? static_cast<WiFiClient &>(clienteSeguro)
                              : clientePlano;
    http.setReuse(false);
    http.setConnectTimeout(4000);
    http.setTimeout(4000);

    String url = servidor + ruta;
    if (!http.begin(cliente, url)) {
        Serial.printf("Error al iniciar HTTP hacia %s\n", url.c_str());
        return false;
    }
    http.addHeader("X-Device-Key", CLAVE_PLACA);
    return true;
}

// Guarda la visita en el servidor con la foto JPEG tal como la entrega la camara.
void enviarRegistro(const String &ave, float confianza, int nivel, const char *origen) {
    if (fb_actual == nullptr) {
        Serial.println("Registro omitido: no hay foto de la camara");
        return;
    }
    HTTPClient http;
    if (!configurarClienteHttp(http, "/upload")) return;
    http.addHeader("Content-Type", "image/jpeg");
    http.addHeader("X-Bird-Class", ave);
    http.addHeader("X-Confidence", String(confianza, 3));
    http.addHeader("X-Piso", String(nivel));
    http.addHeader("X-Origen", origen);
    int codigo = http.POST(fb_actual->buf, fb_actual->len);
    Serial.printf("Registro (%u bytes) -> HTTP %d %s\n", (unsigned)fb_actual->len, codigo, explicarHttp(codigo));
    http.end();
}

// Pregunta si hay una orden de la web y, si alguien mira la camara, sube la foto.
// Devuelve el nivel a abrir, o 0 si no hay orden.
int sincronizar() {
    if (millis() - ultimaSync < MS_ENTRE_SYNC) return 0;
    ultimaSync = millis();

    HTTPClient http;
    if (!configurarClienteHttp(http, "/api/placa/sync")) return 0;

    int codigo;
    if (vivoActivo && fb_actual != nullptr) {
        http.addHeader("Content-Type", "image/jpeg");
        codigo = http.POST(fb_actual->buf, fb_actual->len);
    } else {
        codigo = http.GET();
    }

    // El servidor responde dos numeros: "nivel_a_abrir alguien_mirando".
    int nivel = 0, vivo = 0;
    if (codigo == 200) {
        sscanf(http.getString().c_str(), "%d %d", &nivel, &vivo);
        fallasSeguidas = 0;
    } else {
        Serial.printf("Sync fallida. HTTP %d %s\n", codigo, explicarHttp(codigo));
        if (codigo < 0 && ++fallasSeguidas >= 3) {  // La laptop cambio de IP o de red.
            Serial.println("El servidor no responde: se buscara de nuevo.");
            servidor = "";
            fallasSeguidas = 0;
        }
    }
    http.end();

    vivoActivo = (vivo == 1);
    return (nivel >= 1 && nivel <= 3) ? nivel : 0;
}

void cicloCompuerta(const String &ave, float confianza, int nivel, const char *origen,
                    unsigned long msAbierta) {
    unsigned long inicio = millis();
    if (nivel >= 1 && nivel <= 3) {
        moverServoGrados(nivel - 1, ANGULO_ABIERTO[nivel - 1]);
    }

    enviarRegistro(ave, confianza, nivel, origen);

    if (nivel >= 1 && nivel <= 3) {
        unsigned long transcurrido = millis() - inicio;
        if (transcurrido < msAbierta) {
            delay(msAbierta - transcurrido);
        }
        moverServoGrados(nivel - 1, ANGULO_CERRADO[nivel - 1]);
    }
}

void asegurarWiFi() {
    if (WiFi.status() == WL_CONNECTED) return;
    static unsigned long ultimoIntento = 0;
    if (millis() - ultimoIntento < 5000) return;
    ultimoIntento = millis();
    Serial.println("Reconectando Wi-Fi...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASS);
}

/* ================================== SETUP ================================== */
void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.println("\nGuardian de Aves en Peligro de Extincion");
    Serial.printf("PSRAM disponible: %s (%u bytes)\n",
                  psramFound() ? "SI" : "NO",
                  (unsigned)ESP.getFreePsram());

    size_t rawBytes = EI_CAMERA_RAW_FRAME_BUFFER_COLS * EI_CAMERA_RAW_FRAME_BUFFER_ROWS * EI_CAMERA_FRAME_BYTE_SIZE;
    // crop_and_interpolate_rgb888 primero copia el recorte (240x240) en este bufer y
    // despues lo reduce a 96x96: necesita el tamano de la foto completa, no el del modelo.
    size_t modelBytes = rawBytes;

    // La camara y el modelo necesitan PSRAM: sin ella no hay foto ni deteccion.
    if (!psramFound()) {
        Serial.println("ERROR CRITICO: PSRAM desactivada. En Arduino IDE elige "
                       "Herramientas > Placa > AI Thinker ESP32-CAM (o PSRAM: Enabled).");
    } else {
        raw_rgb_buf = (uint8_t *)ps_malloc(rawBytes);
        model_rgb_buf = (uint8_t *)ps_malloc(modelBytes);
    }

    if (raw_rgb_buf == nullptr || model_rgb_buf == nullptr) {
        Serial.println("ERROR CRITICO: No hay memoria suficiente para buffers de imagen");
    }

    if (ei_camera_init()) {
        ei_printf("Camera initialized\r\n");
    } else {
        ei_printf("Failed to initialize Camera!\r\n");
    }

    iniciarServos();
    pinMode(PIN_PIR, INPUT_PULLDOWN);  // Sin sensor conectado se lee "sin movimiento".

    for (uint16_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT; i++) {
        const char *etiqueta = ei_classifier_inferencing_categories[i];
        const AveNivel *ave = buscarAve(etiqueta);
        if (ave != nullptr) {
            Serial.printf("Clase '%s' -> nivel %d (%s)\n", etiqueta, ave->nivel, ave->alimento);
        } else if (esClaseDeAve(etiqueta)) {
            Serial.printf("ATENCION: clase '%s' SIN NIVEL. Revisa la tabla AVES.\n", etiqueta);
        } else {
            Serial.printf("Clase '%s' -> no es ave\n", etiqueta);
        }
    }

    clienteSeguro.setInsecure();
    clienteSeguro.setHandshakeTimeout(8);

    Serial.print("Conectando a Wi-Fi");
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) {
        delay(500);
        Serial.print(".");
    }
    Serial.println(WiFi.status() == WL_CONNECTED
                       ? "\nWi-Fi conectado. IP: " + WiFi.localIP().toString()
                       : "\nSin Wi-Fi: se reintenta en segundo plano");

    memoria.begin("comedero", false);
    buscarServidor();

    ei_sleep(1000);
}

/* =================================== LOOP ================================== */
void loop() {
    asegurarWiFi();

    // Sin servidor conocido, lo busca cada 10 s; mientras tanto el comedero sigue detectando.
    static unsigned long ultimaBusqueda = 0;
    if (servidor.isEmpty() && WiFi.status() == WL_CONNECTED && millis() - ultimaBusqueda > 10000) {
        ultimaBusqueda = millis();
        buscarServidor();
    }

    if (raw_rgb_buf == nullptr || model_rgb_buf == nullptr) {
        delay(2000);
        return;
    }

    ei::signal_t signal;
    signal.total_length = EI_CLASSIFIER_INPUT_WIDTH * EI_CLASSIFIER_INPUT_HEIGHT;
    signal.get_data = &ei_camera_get_data;

    // El PIR decide cuando buscar aves. La camara tambien se usa si alguien
    // mira la imagen en vivo en la web.
    bool movimiento = digitalRead(PIN_PIR) == HIGH;
    static bool movimientoAntes = false;
    if (movimiento != movimientoAntes) {
        Serial.println(movimiento ? "PIR: movimiento, buscando aves..." : "PIR: sin movimiento, en espera");
        movimientoAntes = movimiento;
    }

    bool capturaOk = false;
    if ((DETECCION_AUTOMATICA && movimiento) || vivoActivo) {
        capturaOk = ei_camera_capture((size_t)EI_CLASSIFIER_INPUT_WIDTH,
                                      (size_t)EI_CLASSIFIER_INPUT_HEIGHT,
                                      model_rgb_buf);
        if (!capturaOk) ei_printf("Failed to capture image\r\n");
    }

    // El boton de la web funciona siempre, haya movimiento o no.
    int nivelManual = sincronizar();
    if (nivelManual > 0) {
        if (fb_actual == nullptr) {  // Foto para el registro aunque no haya movimiento.
            ei_camera_capture((size_t)EI_CLASSIFIER_INPUT_WIDTH, (size_t)EI_CLASSIFIER_INPUT_HEIGHT, model_rgb_buf);
        }
        cicloCompuerta("manual", 1.0, nivelManual, "manual", MS_ABIERTA_MANUAL);
    } else if (DETECCION_AUTOMATICA && movimiento && capturaOk) {
        ei_impulse_result_t result = {0};
        EI_IMPULSE_ERROR err = run_classifier(&signal, &result, debug_nn);
        if (err != EI_IMPULSE_OK) {
            ei_printf("ERR: Failed to run classifier (%d)\n", err);
        } else {
            int claseAve = -1;
            for (uint16_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT; i++) {
                ei_printf("  %s: %.5f\r\n", ei_classifier_inferencing_categories[i], result.classification[i].value);
                if (claseAve < 0 && result.classification[i].value > UMBRAL_CONFIANZA &&
                    esClaseDeAve(ei_classifier_inferencing_categories[i])) {
                    claseAve = i;
                }
            }

            if (claseAve >= 0) {
                const char *etiqueta = ei_classifier_inferencing_categories[claseAve];
                const AveNivel *ave = buscarAve(etiqueta);
                if (ave != nullptr) {
                    Serial.printf("Abriendo Nivel %d (%s) para %s...\n", ave->nivel, ave->alimento, etiqueta);
                } else {
                    Serial.printf("El ave '%s' no tiene un nivel asignado.\n", etiqueta);
                }
                cicloCompuerta(etiqueta,
                               result.classification[claseAve].value,
                               ave != nullptr ? ave->nivel : 0,
                               "auto",
                               MS_ABIERTA_AUTO);
                delay(MS_PAUSA_ESCANEO);
            }
        }
    }

    if (fb_actual != nullptr) {
        esp_camera_fb_return(fb_actual);
        fb_actual = nullptr;
    }

    delay(MS_DESCANSO_ESCANEO);
}

/* ============================ CAMARA Y MODELO ============================== */
bool ei_camera_init(void) {
    if (is_initialised) return true;
    if (!psramFound()) return false;  // Ya se aviso en setup().

    esp_err_t err = esp_camera_init(&camera_config);
    if (err != ESP_OK) {
        Serial.printf("Camera init failed with error 0x%x\n", err);
        if (err == ESP_ERR_NOT_FOUND) {
            Serial.println("  -> No se detecta la camara: revisa el cable plano y su conector.");
        }
        return false;
    }

    sensor_t *s = esp_camera_sensor_get();
    if (s != nullptr) {
        Serial.printf("Camara lista (sensor PID 0x%x)\n", s->id.PID);
        delay(100);
        if (s->id.PID == OV5640_PID) {
            s->set_vflip(s, 1);
            s->set_hmirror(s, 1);
        } else if (s->id.PID == OV3660_PID) {
            s->set_vflip(s, 1);
            s->set_brightness(s, 1);
            s->set_saturation(s, 0);
        }
    }

    is_initialised = true;
    return true;
}

bool ei_camera_capture(uint32_t img_width, uint32_t img_height, uint8_t *out_buf) {
    if (!is_initialised) {
        ei_printf("ERR: Camera is not initialized\r\n");
        return false;
    }

    if (fb_actual != nullptr) {
        esp_camera_fb_return(fb_actual);
        fb_actual = nullptr;
    }

    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) {
        ei_printf("Camera capture failed\n");
        return false;
    }

    // Una foto mas grande que 320x240 desbordaria raw_rgb_buf y corromperia la memoria.
    if (fb->width != EI_CAMERA_RAW_FRAME_BUFFER_COLS || fb->height != EI_CAMERA_RAW_FRAME_BUFFER_ROWS) {
        Serial.printf("Foto de %ux%u, se esperaba %ux%u: descartada\n", fb->width, fb->height,
                      EI_CAMERA_RAW_FRAME_BUFFER_COLS, EI_CAMERA_RAW_FRAME_BUFFER_ROWS);
        esp_camera_fb_return(fb);
        return false;
    }

    if (!fmt2rgb888(fb->buf, fb->len, PIXFORMAT_JPEG, raw_rgb_buf)) {
        ei_printf("Conversion failed\n");
        esp_camera_fb_return(fb);
        return false;
    }

    fb_actual = fb;

    if (img_width != EI_CAMERA_RAW_FRAME_BUFFER_COLS || img_height != EI_CAMERA_RAW_FRAME_BUFFER_ROWS) {
        ei::image::processing::crop_and_interpolate_rgb888(
            raw_rgb_buf,
            EI_CAMERA_RAW_FRAME_BUFFER_COLS,
            EI_CAMERA_RAW_FRAME_BUFFER_ROWS,
            out_buf,
            img_width,
            img_height);
    } else {
        memcpy(out_buf, raw_rgb_buf, img_width * img_height * EI_CAMERA_FRAME_BYTE_SIZE);
    }

    return true;
}

int ei_camera_get_data(size_t offset, size_t length, float *out_ptr) {
    size_t pixel_ix = offset * 3;
    size_t out_ptr_ix = 0;
    for (size_t pixels_left = length; pixels_left != 0; pixels_left--) {
        out_ptr[out_ptr_ix] = (model_rgb_buf[pixel_ix + 2] << 16) +
                              (model_rgb_buf[pixel_ix + 1] << 8) +
                              model_rgb_buf[pixel_ix];
        out_ptr_ix++;
        pixel_ix += 3;
    }
    return 0;
}

"""Servidor del comedero: recibe eventos de la ESP32-CAM y sirve el panel web."""
import hmac
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, Response, abort, jsonify, request, send_from_directory, session
from sqlalchemy import Column, Float, Integer, LargeBinary, MetaData, String, Table, create_engine, func, select, text

BASE = Path(__file__).parent
load_dotenv(BASE / ".env")

DEVICE_KEY = os.environ["DEVICE_KEY"]
ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]

LIMA = timezone(timedelta(hours=-5))  # Peru no usa horario de verano.
SEGUNDOS_ABIERTA = {"auto": 5, "manual": 3}  # Solo para mostrar el estado; el tiempo real esta en el firmware.
COMANDO_EXPIRA_S = 15
PLACA_EN_LINEA_S = 20
VIVO_INTERES_S = 5
FRAME_VIGENTE_S = 10
ETIQUETA_VALIDA = re.compile(r"[\w \-]{1,60}")

app = Flask(__name__, static_folder="static")
app.secret_key = os.environ["SECRET_KEY"]
app.config.update(
    MAX_CONTENT_LENGTH=512 * 1024,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.environ.get("RENDER") == "true",
)

db = create_engine(os.environ.get("DATABASE_URL", f"sqlite:///{BASE / 'comedero.db'}"), pool_pre_ping=True)
meta = MetaData()
# ponytail: la foto vive en la fila (una QVGA pesa pocos KB). Pasarla a Supabase Storage
# si la base se acerca al limite del plan.
eventos = Table(
    "eventos", meta,
    Column("id", Integer, primary_key=True),
    Column("fecha", String(19), nullable=False),  # Hora de Lima: "2026-11-08 14:32:05".
    Column("ave", String(60), nullable=False),
    Column("confianza", Float, nullable=False),
    Column("piso", Integer, nullable=False),  # 0 = ave registrada sin compuerta asignada.
    Column("origen", String(10), nullable=False),  # "auto" o "manual".
    Column("foto", LargeBinary, nullable=False),
)
meta.create_all(db)
if db.dialect.name == "postgresql":
    with db.begin() as conexion:  # La API publica de Supabase no debe poder leer esta tabla.
        conexion.execute(text("ALTER TABLE eventos ENABLE ROW LEVEL SECURITY"))

with db.connect() as conexion:
    ultimo_id_inicial = conexion.scalar(select(func.max(eventos.c.id))) or 0

# ponytail: estado en memoria, exige un solo proceso (gunicorn -w 1). Mover a Redis si hay varios.
candado = threading.Lock()
estado = {
    "visto": 0.0,        # Ultima vez que la placa se reporto.
    "interes": 0.0,      # Ultima vez que alguien pidio la imagen en vivo.
    "frame": None,
    "frame_t": 0.0,
    "pendiente": None,   # (piso, instante_de_la_orden)
    "abierta": (0, 0.0), # (piso, abierta_hasta)
    "ultimo_id": ultimo_id_inicial,
}


def ahora_lima():
    return datetime.now(LIMA).strftime("%Y-%m-%d %H:%M:%S")


def rechazar(codigo, motivo):
    """Corta la peticion de la placa y deja el motivo en la consola, para depurar en la maqueta."""
    app.logger.warning("Placa rechazada (HTTP %s): %s", codigo, motivo)
    abort(codigo)


def exigir_placa():
    if not hmac.compare_digest(request.headers.get("X-Device-Key", "").encode(), DEVICE_KEY.encode()):
        rechazar(401, "X-Device-Key no coincide con DEVICE_KEY del .env")


def es_jpeg(datos):
    return datos[:2] == b"\xff\xd8"


def pendiente_vigente(ahora):
    return estado["pendiente"] is not None and ahora - estado["pendiente"][1] < COMANDO_EXPIRA_S


def piso_abierto(ahora):
    piso, hasta = estado["abierta"]
    return piso if ahora < hasta else 0


# ---------- Rutas de la placa ----------
@app.post("/upload")
def upload():
    exigir_placa()
    foto = request.get_data()
    ave = request.headers.get("X-Bird-Class", "")
    origen = request.headers.get("X-Origen", "auto")
    try:
        confianza = float(request.headers.get("X-Confidence", "0"))
        piso = int(request.headers.get("X-Piso", "0"))
    except ValueError:
        rechazar(400, "X-Confidence o X-Piso no son numeros")
    if not es_jpeg(foto):
        rechazar(400, f"la foto no es JPEG ({len(foto)} bytes)")
    if not ETIQUETA_VALIDA.fullmatch(ave):
        rechazar(400, f"etiqueta de ave no valida: {ave!r}")
    if not (origen in SEGUNDOS_ABIERTA and 0 <= confianza <= 1 and 0 <= piso <= 3):
        rechazar(400, f"datos fuera de rango: origen={origen!r} confianza={confianza} piso={piso}")

    with db.begin() as conexion:
        nuevo = conexion.execute(eventos.insert().values(
            fecha=ahora_lima(), ave=ave, confianza=confianza, piso=piso, origen=origen, foto=foto,
        )).inserted_primary_key[0]
    ahora = time.time()
    with candado:
        estado["visto"] = ahora
        estado["ultimo_id"] = max(estado["ultimo_id"], nuevo)
        if piso:
            estado["abierta"] = (piso, ahora + SEGUNDOS_ABIERTA[origen])
    return "OK"


@app.route("/api/placa/sync", methods=["GET", "POST"])
def sync():
    """Responde "<piso a abrir o 0> <1 si alguien mira la imagen>"; si llega un cuerpo, es la imagen en vivo."""
    exigir_placa()
    frame = request.get_data()
    if frame and not es_jpeg(frame):
        rechazar(400, f"la imagen en vivo no es JPEG ({len(frame)} bytes)")
    ahora = time.time()
    piso = 0
    with candado:
        estado["visto"] = ahora
        if frame:
            estado["frame"], estado["frame_t"] = frame, ahora
        if pendiente_vigente(ahora):
            piso = estado["pendiente"][0]
            estado["abierta"] = (piso, ahora + SEGUNDOS_ABIERTA["manual"])
        estado["pendiente"] = None
        vivo = ahora - estado["interes"] < VIVO_INTERES_S
    return Response(f"{piso} {int(vivo)}", mimetype="text/plain")


# ---------- Rutas del panel ----------
@app.get("/")
def inicio():
    return send_from_directory(BASE, "index.html")


@app.post("/api/login")
def login():
    clave = str((request.get_json(silent=True) or {}).get("clave", ""))
    if not hmac.compare_digest(clave.encode(), ADMIN_PASSWORD.encode()):
        time.sleep(1)  # ponytail: frena fuerza bruta por hilo; limitar por IP si el enlace se difunde.
        return jsonify(error="Contraseña incorrecta."), 401
    session["control"] = True
    return jsonify(ok=True)


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@app.post("/api/abrir/<int:piso>")
def abrir(piso):
    if not session.get("control"):
        abort(401)
    if not 1 <= piso <= 3:
        abort(404)
    ahora = time.time()
    with candado:
        if ahora - estado["visto"] > PLACA_EN_LINEA_S:
            return jsonify(error="La placa no está conectada."), 409
        if pendiente_vigente(ahora) or piso_abierto(ahora):
            return jsonify(error="Hay una compuerta en uso. Intenta en unos segundos."), 409
        estado["pendiente"] = (piso, ahora)
    return jsonify(ok=True)


@app.get("/api/estado")
def ver_estado():
    ahora = time.time()
    with candado:
        return jsonify(
            en_linea=ahora - estado["visto"] <= PLACA_EN_LINEA_S,
            abierta=piso_abierto(ahora),
            pendiente=estado["pendiente"][0] if pendiente_vigente(ahora) else 0,
            ultimo_id=estado["ultimo_id"],
            control=bool(session.get("control")),
        )


@app.get("/api/vivo.jpg")
def vivo():
    ahora = time.time()
    with candado:
        estado["interes"] = ahora
        frame = estado["frame"] if ahora - estado["frame_t"] < FRAME_VIGENTE_S else None
    if frame is None:
        return "", 204
    return Response(frame, mimetype="image/jpeg", headers={"Cache-Control": "no-store"})


@app.get("/api/eventos")
def listar_eventos():
    consulta = select(eventos.c.id, eventos.c.fecha, eventos.c.ave, eventos.c.confianza, eventos.c.piso,
                      eventos.c.origen).order_by(eventos.c.fecha.desc(), eventos.c.id.desc()).limit(50)
    with db.connect() as conexion:
        return jsonify([dict(fila._mapping) for fila in conexion.execute(consulta)])


@app.get("/foto/<int:evento>")
def foto(evento):
    with db.connect() as conexion:
        datos = conexion.scalar(select(eventos.c.foto).where(eventos.c.id == evento))
    if datos is None:
        abort(404)
    return Response(datos, mimetype="image/jpeg", headers={"Cache-Control": "public, max-age=86400"})


def contar(conexion, columna, donde):
    # columna y donde son constantes de este archivo, nunca datos del usuario.
    filas = conexion.execute(text(
        f"SELECT {columna} AS clave, COUNT(*) AS n FROM eventos WHERE {donde} GROUP BY clave ORDER BY clave"))
    return [[fila.clave, fila.n] for fila in filas]


@app.get("/api/estadisticas")
def estadisticas():
    hoy = ahora_lima()[:10]
    with db.connect() as conexion:
        por_dia = contar(conexion, "SUBSTR(fecha, 1, 10)", "origen = 'auto'")
        por_ave = contar(conexion, "ave", "origen = 'auto'")
        por_hora = contar(conexion, "SUBSTR(fecha, 12, 2)", "origen = 'auto'")
        por_piso = contar(conexion, "piso", "piso > 0")
        manuales = conexion.scalar(text("SELECT COUNT(*) FROM eventos WHERE origen = 'manual'"))
        aves_por_piso = conexion.execute(text(
            "SELECT DISTINCT piso, ave FROM eventos WHERE origen = 'auto' AND piso > 0 ORDER BY ave")).all()
    return jsonify(
        hoy=hoy,
        visitas_hoy=dict(map(tuple, por_dia)).get(hoy, 0),
        visitas_total=sum(n for _, n in por_dia),
        manuales=manuales,
        por_dia=por_dia,
        por_ave=sorted(por_ave, key=lambda fila: -fila[1]),
        por_hora=por_hora,
        por_piso=dict(map(tuple, por_piso)),
        aves_por_piso=[[fila.piso, fila.ave] for fila in aves_por_piso],
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), threaded=True)

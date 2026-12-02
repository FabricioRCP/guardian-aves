"""Prueba del flujo completo sin hardware. Ejecutar: python test_app.py"""
import os
import tempfile
import time

os.environ.update(
    DEVICE_KEY="clave-prueba", ADMIN_PASSWORD="admin-prueba", SECRET_KEY="secreto-prueba",
    DATABASE_URL=f"sqlite:///{tempfile.mkdtemp()}/prueba.db",
)
import app as servidor  # noqa: E402

JPEG = b"\xff\xd8contenido"
PLACA = {"X-Device-Key": "clave-prueba"}
web = servidor.app.test_client()
placa = servidor.app.test_client()


def subir(**cabeceras):
    base = {**PLACA, "X-Bird-Class": "ave_a", "X-Confidence": "0.91", "X-Piso": "2", "X-Origen": "auto"}
    return placa.post("/upload", data=JPEG, headers={**base, **cabeceras})


# La placa se autentica y solo se aceptan datos validos.
assert subir(**{"X-Device-Key": "mala"}).status_code == 401
assert subir(**{"X-Bird-Class": "../../etc/passwd"}).status_code == 400
assert subir(**{"X-Piso": "9"}).status_code == 400
assert subir(**{"X-Confidence": "nan"}).status_code == 400
assert placa.post("/upload", data=b"no-jpeg", headers={**PLACA, "X-Bird-Class": "a"}).status_code == 400

# Un ave registrada aparece en la lista, en la foto y en las estadisticas.
assert subir().status_code == 200
evento = web.get("/api/eventos").json[0]
assert (evento["ave"], evento["piso"], evento["origen"]) == ("ave_a", 2, "auto")
assert web.get(f"/foto/{evento['id']}").data == JPEG
stats = web.get("/api/estadisticas").json
assert stats["visitas_total"] == stats["visitas_hoy"] == 1
assert stats["por_ave"] == [["ave_a", 1]] and stats["por_piso"] == {"2": 1}
assert stats["aves_por_piso"] == [[2, "ave_a"]]
assert web.get("/api/estado").json["abierta"] == 2

# Mientras la compuerta esta en uso no se aceptan ordenes; abrir exige contrasena.
assert web.post("/api/abrir/1").status_code == 401
assert web.post("/api/login", json={"clave": "x"}).status_code == 401
assert web.post("/api/login", json={"clave": "admin-prueba"}).status_code == 200
assert web.post("/api/abrir/1").status_code == 409
servidor.estado["abierta"] = (0, 0.0)

# La orden se entrega una sola vez.
assert web.post("/api/abrir/9").status_code == 404
assert web.post("/api/abrir/1").status_code == 200
assert web.post("/api/abrir/2").status_code == 409
assert placa.get("/api/placa/sync", headers=PLACA).text == "1 0"
assert web.get("/api/estado").json["abierta"] == 1
assert placa.get("/api/placa/sync", headers=PLACA).text == "0 0"
assert placa.get("/api/placa/sync").status_code == 401
servidor.estado["abierta"] = (0, 0.0)

# Una orden vieja no se ejecuta; con la placa apagada se rechaza.
web.post("/api/abrir/3")
servidor.estado["pendiente"] = (3, time.time() - servidor.COMANDO_EXPIRA_S - 1)
assert placa.get("/api/placa/sync", headers=PLACA).text == "0 0"
servidor.estado["visto"] = 0.0
respuesta = web.post("/api/abrir/3")
assert respuesta.status_code == 409 and "conectada" in respuesta.json["error"]

# La imagen en vivo solo se pide mientras alguien la mira.
assert web.get("/api/vivo.jpg").status_code == 204
assert placa.post("/api/placa/sync", data=JPEG, headers=PLACA).text == "0 1"
assert web.get("/api/vivo.jpg").data == JPEG
servidor.estado["interes"] = 0.0
assert placa.get("/api/placa/sync", headers=PLACA).text == "0 0"

# Una apertura manual se registra aparte y no cuenta como visita de ave.
assert subir(**{"X-Bird-Class": "manual", "X-Origen": "manual", "X-Piso": "3"}).status_code == 200
stats = web.get("/api/estadisticas").json
assert stats["manuales"] == 1 and stats["visitas_total"] == 1 and stats["por_piso"]["3"] == 1

print("OK: todas las comprobaciones pasaron")

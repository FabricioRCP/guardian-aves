"""Imita a la ESP32-CAM para probar el panel sin hardware.

Todos los datos y las imagenes salen marcados como simulados.
Uso:  python simulador_placa.py [--historial 60]
Para volver a empezar con datos reales, detener el servidor y borrar comedero.db.
"""
import argparse
import io
import os
import random
import time
import urllib.request
from datetime import datetime, timedelta

from PIL import Image, ImageDraw

import app as servidor

AVES = ["Simulado A", "Simulado B", "Simulado C"]


def imagen(texto):
    lienzo = Image.new("RGB", (320, 240), (32, 70, 58))
    dibujo = ImageDraw.Draw(lienzo)
    x = 60 + (time.time() * 40) % 200
    dibujo.ellipse((x, 90, x + 40, 130), fill=(235, 160, 60))
    dibujo.text((12, 40), f"SIMULADO {datetime.now():%H:%M:%S}", fill="white")
    dibujo.text((12, 214), texto, fill="white")
    salida = io.BytesIO()
    lienzo.save(salida, "JPEG", quality=70)
    return salida.getvalue()


def llamar(url, ruta, cuerpo=None, **cabeceras):
    peticion = urllib.request.Request(url + ruta, data=cuerpo, headers={"X-Device-Key": os.environ["DEVICE_KEY"], **cabeceras})
    with urllib.request.urlopen(peticion, timeout=5) as respuesta:
        return respuesta.read().decode()


def registrar(url, ave, confianza, piso, origen):
    cabeceras = {"X-Bird-Class": ave, "X-Confidence": str(confianza), "X-Piso": str(piso), "X-Origen": origen}
    llamar(url, "/upload", imagen(ave), **cabeceras)
    print(f"{origen}: {ave} -> piso {piso}")


def crear_historial(cantidad):
    with servidor.db.begin() as conexion:
        for _ in range(cantidad):
            indice = random.choices(range(3), weights=(5, 3, 2))[0]
            fecha = datetime.now(servidor.LIMA) - timedelta(days=random.randint(1, 13))
            fecha = fecha.replace(hour=random.choice((6, 7, 7, 8, 9, 10, 15, 16, 17, 17, 18)), minute=random.randint(0, 59))
            conexion.execute(servidor.eventos.insert().values(
                fecha=fecha.strftime("%Y-%m-%d %H:%M:%S"), ave=AVES[indice], piso=indice + 1, origen="auto",
                confianza=round(random.uniform(0.76, 0.99), 3), foto=imagen(AVES[indice]),
            ))


def main():
    parametros = argparse.ArgumentParser()
    parametros.add_argument("--url", default="http://127.0.0.1:5000")
    parametros.add_argument("--historial", type=int, default=0, help="crea N visitas simuladas en los ultimos 13 dias")
    args = parametros.parse_args()
    if args.historial:
        crear_historial(args.historial)

    vivo = False
    proxima_ave = time.time() + 5
    while True:
        piso, mirando = map(int, llamar(args.url, "/api/placa/sync", imagen("vivo") if vivo else None).split())
        vivo = mirando == 1
        if piso:
            registrar(args.url, "manual", 1.0, piso, "manual")
            time.sleep(3)
        elif time.time() >= proxima_ave:
            indice = random.choices(range(3), weights=(5, 3, 2))[0]
            registrar(args.url, AVES[indice], round(random.uniform(0.76, 0.99), 3), indice + 1, "auto")
            time.sleep(7)
            proxima_ave = time.time() + random.uniform(8, 20)
        time.sleep(1)


if __name__ == "__main__":
    main()

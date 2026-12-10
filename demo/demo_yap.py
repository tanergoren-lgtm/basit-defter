"""Demo paketini baştan üretir: örnek veri → tek dosya exe → zip.

Kullanım:  py -3 demo/demo_yap.py
Gerekenler: demo/.arac-venv içinde PyInstaller (py -3 -m venv demo/.arac-venv; demo/.arac-venv/Scripts/python -m pip install pyinstaller).
Çıktı: demo/dist/BasitDefter-Demo.exe ve demo/dist/BasitDefter-Demo.zip (exe + BENI-OKU.txt).
"""
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEMO = os.path.join(KOK, "demo")
ARAC = os.path.join(DEMO, ".arac-venv", "Scripts", "python.exe")
# Programın kullanmadığı modüller (ssl, hashlib, unicodedata çıkarılamaz: şifre ve ağ için gerekli)
DISARIDA = ["tkinter", "_tkinter", "unittest", "pydoc", "decimal", "_decimal", "_pydecimal"]


def main():
    subprocess.run([sys.executable, os.path.join(DEMO, "ornek_veri.py")], check=True, cwd=KOK)
    is_klasoru = tempfile.mkdtemp(prefix="bd-pyi-")
    try:
        komut = [ARAC, "-m", "PyInstaller", "--noconfirm", "--onefile", "--name", "BasitDefter-Demo",
                 "--icon", os.path.join(DEMO, "basit-defter.ico"), "--paths", KOK, "--hidden-import", "encodings.idna",
                 "--add-data", f"{os.path.join(KOK, 'static')};static",
                 "--add-data", f"{os.path.join(DEMO, 'ornek.db')};demo",
                 "--add-data", f"{os.path.join(DEMO, 'ornek-ekler')};demo/ornek-ekler",
                 "--add-data", f"{os.path.join(KOK, 'KULLANIM-SARTLARI.md')};.",
                 "--add-data", f"{os.path.join(KOK, 'LISANS.md')};.",
                 "--distpath", os.path.join(DEMO, "dist"), "--workpath", is_klasoru, "--specpath", is_klasoru, "--log-level", "ERROR"]
        for m in DISARIDA:
            komut += ["--exclude-module", m]
        subprocess.run(komut + [os.path.join(DEMO, "demo_baslat.py")], check=True, cwd=KOK)
    finally:
        shutil.rmtree(is_klasoru, ignore_errors=True)
    exe = os.path.join(DEMO, "dist", "BasitDefter-Demo.exe")
    zip_yol = os.path.join(DEMO, "dist", "BasitDefter-Demo.zip")
    with zipfile.ZipFile(zip_yol, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.write(exe, "BasitDefter-Demo.exe")
        z.write(os.path.join(DEMO, "paket", "BENI-OKU.txt"), "BENI-OKU.txt")
    print(f"hazır: {zip_yol} ({os.path.getsize(zip_yol) / 1048576:.1f} MB)")


if __name__ == "__main__":
    main()

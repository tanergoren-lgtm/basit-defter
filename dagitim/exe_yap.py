"""Gerçek kullanım için tek dosya exe üretir (demo değil, örnek veri yok).

Kullanım:  py -3 dagitim/exe_yap.py
Gerekenler: demo/.arac-venv içinde PyInstaller (bkz. demo/demo_yap.py).
Çıktı: dagitim/dist/BasitDefter.exe ve dagitim/dist/BasitDefter.zip (exe + BENI-OKU.txt).
"""
import os
import shutil
import subprocess
import tempfile
import zipfile

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAG = os.path.join(KOK, "dagitim")
ARAC = os.path.join(KOK, "demo", ".arac-venv", "Scripts", "python.exe")
# Programın kullanmadığı modüller (ssl, hashlib, unicodedata çıkarılamaz: şifre ve ağ için gerekli)
DISARIDA = ["tkinter", "_tkinter", "unittest", "pydoc", "decimal", "_decimal", "_pydecimal"]


def main():
    is_klasoru = tempfile.mkdtemp(prefix="bd-pyi-")
    try:
        komut = [ARAC, "-m", "PyInstaller", "--noconfirm", "--onefile", "--name", "BasitDefter",
                 "--icon", os.path.join(KOK, "demo", "basit-defter.ico"), "--paths", KOK, "--hidden-import", "encodings.idna",
                 "--add-data", f"{os.path.join(KOK, 'static')};static",
                 "--add-data", f"{os.path.join(KOK, 'KULLANIM-SARTLARI.md')};.",
                 "--add-data", f"{os.path.join(KOK, 'LISANS.md')};.",
                 "--distpath", os.path.join(DAG, "dist"), "--workpath", is_klasoru, "--specpath", is_klasoru, "--log-level", "ERROR"]
        for m in DISARIDA:
            komut += ["--exclude-module", m]
        subprocess.run(komut + [os.path.join(DAG, "basit_defter_baslat.py")], check=True, cwd=KOK)
    finally:
        shutil.rmtree(is_klasoru, ignore_errors=True)
    exe = os.path.join(DAG, "dist", "BasitDefter.exe")
    zip_yol = os.path.join(DAG, "dist", "BasitDefter.zip")
    with zipfile.ZipFile(zip_yol, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.write(exe, "BasitDefter.exe")
        z.write(os.path.join(DAG, "BENI-OKU.txt"), "BENI-OKU.txt")
    print(f"hazır: {zip_yol} ({os.path.getsize(zip_yol) / 1048576:.1f} MB)")


if __name__ == "__main__":
    main()

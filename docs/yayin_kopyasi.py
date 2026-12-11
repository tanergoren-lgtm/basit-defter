"""GitHub için temiz yayın kopyası üretir: gerçek veri, yedekler, derlenmiş dosyalar ve kişisel notlar girmez.

Kullanım:  py -3 docs/yayin_kopyasi.py  [hedef klasör]
Varsayılan hedef: program klasörünün yanında "basit-defter-yayin".
Kopya her çalıştırmada baştan kurulur; hedefte .git klasörü varsa korunur.
"""
import fnmatch
import os
import shutil
import sys

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEDEF = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(KOK), "basit-defter-yayin")

ALINACAK = [
    "server.py", "yetki.py", "yedek.py", "excel.py", "Baslat.bat",
    "README.md", "README.en.md", "KULLANIM-SARTLARI.md", "LISANS.md",
    "static/app.js", "static/style.css", "static/index.html", "static/basit-defter-logo.svg",
    "static/giris-gorsel.jpg", "static/tr-bayrak.svg",
    "docs/ekran-goruntuleri/*.png", "docs/gorseller/kapak.png", "docs/gorseller/basit-defter-tur.gif", "docs/gorseller/sosyal-onizleme.png",
    "docs/gorseller/kapak.html", "docs/gorseller/uretim/11-shop-hero.png", "docs/ekran_al.py", "docs/yayin_kopyasi.py",
    "dagitim/basit_defter_baslat.py", "dagitim/exe_yap.py", "dagitim/BENI-OKU.txt",
    "demo/demo_baslat.py", "demo/ornek_veri.py", "demo/demo_yap.py", "demo/demo_dene.py", "demo/basit-defter.ico", "demo/paket/BENI-OKU.txt", "demo/urun-fotolari/*.jpg",
]

GITIGNORE = """# Kullanıcı verisi ve yedekler asla depoya girmez
veri/
*.db
*.db-journal
*.tnry
# Python
__pycache__/
*.pyc
# Demo derleme çıktıları
demo/dist/
dagitim/dist/
demo/ornek.db
demo/ornek-ekler/
build/
*.spec
demo/.arac-venv/
"""


def main():
    os.makedirs(HEDEF, exist_ok=True)
    for ad in os.listdir(HEDEF):  # .git dışında her şeyi temizle
        if ad == ".git":
            continue
        yol = os.path.join(HEDEF, ad)
        shutil.rmtree(yol) if os.path.isdir(yol) else os.remove(yol)
    sayi = 0
    for desen in ALINACAK:
        klasor = os.path.join(KOK, os.path.dirname(desen))
        adlar = fnmatch.filter(os.listdir(klasor), os.path.basename(desen)) if any(c in desen for c in "*?") else [os.path.basename(desen)]
        for ad in adlar:
            kaynak = os.path.join(klasor, ad)
            if not os.path.isfile(kaynak):
                raise SystemExit(f"Eksik dosya: {kaynak}")
            hedef = os.path.join(HEDEF, os.path.dirname(desen), ad)
            os.makedirs(os.path.dirname(hedef), exist_ok=True)
            shutil.copy2(kaynak, hedef)
            sayi += 1
    with open(os.path.join(HEDEF, ".gitignore"), "w", encoding="utf-8", newline="\n") as f:
        f.write(GITIGNORE)
    print(f"{sayi} dosya kopyalandı → {HEDEF}")


if __name__ == "__main__":
    main()

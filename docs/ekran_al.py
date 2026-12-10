"""GitHub için ekran görüntüleri: çalışan bir Basit Defter adresinden sayfaları tarayıcıyla (görünmeden) çeker.

Kullanım:  py -3 docs/ekran_al.py http://127.0.0.1:8992
Görüntüler docs/ekran-goruntuleri/ klasörüne PNG olarak yazılır. Örnek veri (demo/ornek.db) kullanın; gerçek veri kullanmayın.
"""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CIKTI = os.path.join(KOK, "docs", "ekran-goruntuleri")
EDGE = next((y for y in (r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                         r"C:\Program Files\Microsoft\Edge\Application\msedge.exe") if os.path.isfile(y)), None)

SAYFALAR = [  # (dosya adı, sayfa adresi)
    ("00-kullanim-sartlari", "#/"),  # yalnız şartlar henüz kabul edilmemişken çekilir
    ("01-ana-sayfa", "#/"),
    ("02-cari-karti", "#/cari/2"),
    ("03-musteri-listesi", "#/cariler"),
    ("04-teklif", "#/belge/4"),
    ("05-siparis-parca-parca-teslim", "#/belge/5"),
    ("06-satis-faturasi", "#/belge/6"),
    ("07-fatura-yazma", "#/belge/6/duzenle"),
    ("08-urunler-ve-stoklar", "#/urunler"),
    ("09-stok-karti", "#/urun/3"),
    ("10-depolar", "#/depolar"),
    ("11-cek-senet", "#/cekler"),
    ("12-kasa-ve-banka", "#/kasa"),
    ("13-gelir-gider", "#/gelir-gider"),
    ("14-raporlar", "#/raporlar"),
    ("15-hatirlatmalar", "#/hatirlatmalar"),
    ("16-nasil-yaparim", "#/rehber"),
]


def cek(adres, ad, gen=1440, yuk=900, bekle=7000):
    profil = tempfile.mkdtemp(prefix="bd-ekran-")
    hedef = os.path.join(CIKTI, ad + ".png")
    try:
        subprocess.run([EDGE, "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=1",
                        f"--user-data-dir={profil}", f"--window-size={gen},{yuk}", f"--virtual-time-budget={bekle}",
                        f"--screenshot={hedef}", adres], timeout=90, capture_output=True)
    finally:
        shutil.rmtree(profil, ignore_errors=True)
    return os.path.isfile(hedef)


def main():
    taban = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8992").rstrip("/")
    secili = set(sys.argv[2:])
    os.makedirs(CIKTI, exist_ok=True)
    for ad, yol in SAYFALAR:
        if secili and ad not in secili:
            continue
        print(("tamam " if cek(f"{taban}/{yol}", ad) else "HATA  ") + ad)


if __name__ == "__main__":
    main()

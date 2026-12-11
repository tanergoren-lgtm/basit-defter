"""Basit Defter DEMO: tek dosya (.exe) açılışı.

Veri kullanıcının bilgisayarında %LOCALAPPDATA%\\OnMuhasebeDemo klasöründe durur; 30 gün sonra örnek verilerle baştan başlar.
Gerçek programla karışmasın diye ayrı port (8790) ve ayrı klasör kullanılır.
"""
import os
import sys

# Türkçe harfler hangi konsolda açılırsa açılsın program çökmesin
for _akis in (sys.stdout, sys.stderr):
    try:
        _akis.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

DONDURULMUS = getattr(sys, "frozen", False)
KOK = sys._MEIPASS if DONDURULMUS else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERI = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "BasitDefterDemo")
os.environ.setdefault("MUHASEBE_VERI", VERI)  # deneme için dışarıdan verilebilir
os.environ.setdefault("MUHASEBE_PORT", "8790")
os.environ.update({
    "MUHASEBE_DEMO": "1",
    "MUHASEBE_DEMO_SABLON": os.path.join(KOK, "demo", "ornek.db"),
})
if not DONDURULMUS:
    sys.path.insert(0, KOK)

try:
    import ctypes
    ctypes.windll.kernel32.SetConsoleTitleW("Basit Defter DEMO - kapatmak için bu pencereyi kapatın")
except Exception:
    pass

print("=" * 64)
print("  Basit Defter  ·  DEMO")
print("  Program tarayıcıda açılıyor. Bu pencere açık kaldıkça çalışır;")
print("  kapatınca program da kapanır. Kayıtlarınız 30 gün saklanır.")
print("=" * 64)

import server  # noqa: E402  (ortam değişkenleri önce ayarlanmalı)

server.main()

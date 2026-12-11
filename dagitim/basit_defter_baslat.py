"""Basit Defter: tek dosya (.exe) açılışı, gerçek kullanım için.

Veriler kullanıcının bilgisayarında %LOCALAPPDATA%\\BasitDefter klasöründe durur (muhasebe.db, yedekler, ekler).
Yeni sürüm çıkınca yalnız exe değiştirilir; veriler yerinde kalır.
MUHASEBE_VERI ve MUHASEBE_PORT ortam değişkenleri verilmişse onlar kullanılır.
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
os.environ.setdefault("MUHASEBE_VERI", os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "BasitDefter"))
os.environ.setdefault("MUHASEBE_PORT", "8765")
os.environ.pop("MUHASEBE_DEMO", None)
if not DONDURULMUS:
    sys.path.insert(0, KOK)

try:
    import ctypes
    ctypes.windll.kernel32.SetConsoleTitleW("Basit Defter - kapatmak için bu pencereyi kapatın")
except Exception:
    pass

print("=" * 64)
print("  Basit Defter  ·  Geliştiren: Taner Gören")
print("  Program tarayıcıda açılıyor. Bu pencere açık kaldıkça çalışır;")
print("  kapatınca program da kapanır. Kayıtlarınız bu bilgisayarda kalır.")
print("=" * 64)

import server  # noqa: E402  (ortam değişkenleri önce ayarlanmalı)

server.main()

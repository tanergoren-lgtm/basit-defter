#!/usr/bin/env python3
"""Basit Defter - yerel web sunucusu.

Yalnız Python standart kütüphanesi kullanır. Veriler veri/muhasebe.db (SQLite) dosyasında tutulur.
Çalıştırma:  py -3 server.py   (tarayıcı otomatik açılır: http://127.0.0.1:8765)
"""
import datetime as dt
import base64
import hashlib
import hmac
import secrets
import json
import uuid
import os
import re
import sqlite3
import sys
import time
import threading
import socket
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import excel
import yedek
import yetki

BASE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("MUHASEBE_VERI", os.path.join(BASE, "veri"))
DB_PATH = os.path.join(DATA_DIR, "muhasebe.db")
BACKUP_DIR = os.path.join(DATA_DIR, "yedekler")
STATIC_DIR = os.path.join(BASE, "static")
HOST = "127.0.0.1"
PORT = int(os.environ.get("MUHASEBE_PORT", "8765"))
DB_LOCK = threading.Lock()
# Demo kipi (tek dosya demo): veri kullanıcının bilgisayarında DEMO_SURE gün durur, sonra örnek verilerle baştan başlar
DEMO = os.environ.get("MUHASEBE_DEMO") == "1"
DEMO_SABLON = os.environ.get("MUHASEBE_DEMO_SABLON", "")
DEMO_SURE = 30
DEMO_BILGI = os.path.join(DATA_DIR, "demo_bilgi.json")

# --------------------------------------------------------------------------- şema

SCHEMA = """
CREATE TABLE IF NOT EXISTS ayarlar (anahtar TEXT PRIMARY KEY, deger TEXT);

CREATE TABLE IF NOT EXISTS cariler (
  id INTEGER PRIMARY KEY,
  tip TEXT NOT NULL DEFAULT 'musteri',
  unvan TEXT NOT NULL,
  yetkili TEXT, telefon TEXT, eposta TEXT, adres TEXT,
  vergi_dairesi TEXT, vergi_no TEXT, notlar TEXT,
  olusturma TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS urunler (
  id INTEGER PRIMARY KEY,
  kod TEXT, ad TEXT NOT NULL, birim TEXT DEFAULT 'Adet',
  alis_fiyat REAL DEFAULT 0, satis_fiyat REAL DEFAULT 0, kdv_orani REAL DEFAULT 20,
  kritik_stok REAL DEFAULT 0, notlar TEXT, aktif INTEGER DEFAULT 1,
  olusturma TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS hesaplar (
  id INTEGER PRIMARY KEY,
  tur TEXT NOT NULL DEFAULT 'kasa',
  ad TEXT NOT NULL, banka TEXT, iban TEXT,
  acilis_bakiye REAL DEFAULT 0, aktif INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS belgeler (
  id INTEGER PRIMARY KEY,
  tur TEXT NOT NULL,
  no TEXT NOT NULL,
  cari_id INTEGER NOT NULL REFERENCES cariler(id),
  tarih TEXT NOT NULL,
  vade_tarihi TEXT,
  durum TEXT,
  aciklama TEXT,
  kdv_dahil INTEGER DEFAULT 0,
  ara_toplam REAL DEFAULT 0, iskonto_toplam REAL DEFAULT 0,
  kdv_toplam REAL DEFAULT 0, genel_toplam REAL DEFAULT 0,
  kaynak_belge_id INTEGER REFERENCES belgeler(id) ON DELETE SET NULL,
  olusturma TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS belge_kalemleri (
  id INTEGER PRIMARY KEY,
  belge_id INTEGER NOT NULL REFERENCES belgeler(id) ON DELETE CASCADE,
  sira INTEGER DEFAULT 0,
  urun_id INTEGER REFERENCES urunler(id) ON DELETE SET NULL,
  kaynak_kalem_id INTEGER REFERENCES belge_kalemleri(id) ON DELETE SET NULL,
  aciklama TEXT, miktar REAL DEFAULT 0, birim TEXT,
  birim_fiyat REAL DEFAULT 0, iskonto_orani REAL DEFAULT 0, kdv_orani REAL DEFAULT 0,
  net_tutar REAL DEFAULT 0, kdv_tutari REAL DEFAULT 0, toplam REAL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stok_hareketleri (
  id INTEGER PRIMARY KEY,
  urun_id INTEGER NOT NULL REFERENCES urunler(id),
  tarih TEXT NOT NULL,
  tur TEXT NOT NULL,
  miktar REAL NOT NULL,
  belge_id INTEGER REFERENCES belgeler(id) ON DELETE CASCADE,
  aciklama TEXT
);

CREATE TABLE IF NOT EXISTS cekler (
  id INTEGER PRIMARY KEY,
  tur TEXT NOT NULL DEFAULT 'cek',
  yon TEXT NOT NULL,
  cari_id INTEGER NOT NULL REFERENCES cariler(id),
  no TEXT, banka TEXT,
  tarih TEXT NOT NULL, vade TEXT NOT NULL,
  tutar REAL NOT NULL,
  durum TEXT NOT NULL DEFAULT 'portfoyde',
  islem_tarihi TEXT,
  ciro_cari_id INTEGER REFERENCES cariler(id),
  hesap_id INTEGER REFERENCES hesaplar(id),
  aciklama TEXT
);

CREATE TABLE IF NOT EXISTS hareketler (
  id INTEGER PRIMARY KEY,
  tarih TEXT NOT NULL,
  tur TEXT NOT NULL,
  hesap_id INTEGER NOT NULL REFERENCES hesaplar(id),
  hedef_hesap_id INTEGER REFERENCES hesaplar(id),
  cari_id INTEGER REFERENCES cariler(id),
  belge_id INTEGER REFERENCES belgeler(id) ON DELETE SET NULL,
  cek_id INTEGER REFERENCES cekler(id) ON DELETE CASCADE,
  tutar REAL NOT NULL,
  kdv_tutari REAL DEFAULT 0,
  kategori TEXT, aciklama TEXT,
  olusturma TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Borç / alacak fişi ve cariler arası virman
CREATE TABLE IF NOT EXISTS cari_fisler (
  id INTEGER PRIMARY KEY,
  tarih TEXT NOT NULL,
  tur TEXT NOT NULL,                 -- borc | alacak | virman
  cari_id INTEGER NOT NULL REFERENCES cariler(id),
  hedef_cari_id INTEGER REFERENCES cariler(id),
  tutar REAL NOT NULL,
  aciklama TEXT,
  olusturma TEXT
);

-- İptal edilen / silinen fiş ve belgelerin kopyası (geri alınabilir)
CREATE TABLE IF NOT EXISTS silinenler (
  id INTEGER PRIMARY KEY,
  kaynak TEXT NOT NULL,              -- belge | hareket | cari_fis | cek
  kayit_tur TEXT,
  no TEXT,
  cari_unvan TEXT,
  tarih TEXT,
  tutar REAL,
  islem TEXT NOT NULL,               -- iptal | silme
  neden TEXT,
  veri TEXT NOT NULL,
  zaman TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_belge_tur ON belgeler(tur, tarih);
CREATE INDEX IF NOT EXISTS ix_fis_cari ON cari_fisler(cari_id);

-- Hatırlatmalar (ana sayfadaki "Bugün" ve "Yaklaşan" kutularında görünür)
CREATE TABLE IF NOT EXISTS hatirlatmalar (
  id INTEGER PRIMARY KEY,
  tarih TEXT NOT NULL,
  baslik TEXT NOT NULL,
  aciklama TEXT,
  cari_id INTEGER REFERENCES cariler(id) ON DELETE SET NULL,
  tamamlandi INTEGER DEFAULT 0,
  olusturma TEXT
);
CREATE INDEX IF NOT EXISTS ix_belge_cari ON belgeler(cari_id);
CREATE INDEX IF NOT EXISTS ix_kalem_belge ON belge_kalemleri(belge_id);
CREATE INDEX IF NOT EXISTS ix_kalem_kaynak ON belge_kalemleri(kaynak_kalem_id);
CREATE INDEX IF NOT EXISTS ix_stok_urun ON stok_hareketleri(urun_id);
CREATE INDEX IF NOT EXISTS ix_har_hesap ON hareketler(hesap_id);
CREATE INDEX IF NOT EXISTS ix_har_cari ON hareketler(cari_id);
CREATE INDEX IF NOT EXISTS ix_har_belge ON hareketler(belge_id);
"""

# Cari bakiye: borc - alacak > 0  => cari bize borçlu (bizim alacağımız)
VIEWS = """
DROP VIEW IF EXISTS v_cari_hareket;
CREATE VIEW v_cari_hareket AS
SELECT cari_id, tarih, 'belge' AS kaynak, id AS kaynak_id,
       (CASE tur WHEN 'satis_fatura' THEN 'Satış faturası ' WHEN 'perakende_fatura' THEN 'Perakende satış fişi ' WHEN 'alis_fatura' THEN 'Alış faturası '
                 WHEN 'satis_iade' THEN 'Satıştan iade ' ELSE 'Alıştan iade ' END) || no AS aciklama,
       -- Satış faturası ve alıştan iade cariyi borçlandırır; alış faturası ve satıştan iade alacaklandırır
       CASE WHEN tur IN ('satis_fatura','perakende_fatura','alis_iade') THEN genel_toplam ELSE 0 END AS borc,
       CASE WHEN tur IN ('alis_fatura','satis_iade') THEN genel_toplam ELSE 0 END AS alacak
  FROM belgeler WHERE tur IN ('satis_fatura','perakende_fatura','alis_fatura','satis_iade','alis_iade')
UNION ALL
SELECT cari_id, tarih, 'hareket', id,
       (CASE tur WHEN 'tahsilat' THEN 'Tahsilat' ELSE 'Ödeme' END) || COALESCE(' - ' || NULLIF(aciklama,''), ''),
       CASE tur WHEN 'odeme' THEN tutar ELSE 0 END,
       CASE tur WHEN 'tahsilat' THEN tutar ELSE 0 END
  FROM hareketler WHERE tur IN ('tahsilat','odeme') AND cari_id IS NOT NULL
UNION ALL
SELECT cari_id, tarih, 'cek', id,
       (CASE yon WHEN 'alinan' THEN 'Alınan ' ELSE 'Verilen ' END) || (CASE tur WHEN 'cek' THEN 'çek' ELSE 'senet' END)
         || COALESCE(' No ' || NULLIF(no,''), '') || COALESCE(' · ' || NULLIF(banka,''), '')
         || ' · Vade ' || substr(vade,9,2) || '.' || substr(vade,6,2) || '.' || substr(vade,1,4),
       CASE yon WHEN 'verilen' THEN tutar ELSE 0 END,
       CASE yon WHEN 'alinan' THEN tutar ELSE 0 END
  FROM cekler
UNION ALL
SELECT cari_id, islem_tarihi, 'cek', id,
       (CASE durum WHEN 'karsiliksiz' THEN 'Karşılıksız ' ELSE 'İade edilen ' END) || (CASE tur WHEN 'cek' THEN 'çek' ELSE 'senet' END)
         || COALESCE(' No ' || NULLIF(no,''), '') || COALESCE(' · ' || NULLIF(banka,''), '')
         || ' · Vade ' || substr(vade,9,2) || '.' || substr(vade,6,2) || '.' || substr(vade,1,4),
       CASE yon WHEN 'alinan' THEN tutar ELSE 0 END,
       CASE yon WHEN 'verilen' THEN tutar ELSE 0 END
  FROM cekler WHERE durum IN ('karsiliksiz','iade')
UNION ALL
SELECT ciro_cari_id, islem_tarihi, 'cek', id,
       'Ciro edilen ' || (CASE tur WHEN 'cek' THEN 'çek' ELSE 'senet' END) || COALESCE(' No ' || NULLIF(no,''), '')
         || COALESCE(' · ' || NULLIF(banka,''), '') || ' · Vade ' || substr(vade,9,2) || '.' || substr(vade,6,2) || '.' || substr(vade,1,4)
         || COALESCE(' · Alındığı cari: ' || (SELECT unvan FROM cariler WHERE id = cekler.cari_id), ''),
       tutar, 0
  FROM cekler WHERE durum = 'ciro_edildi' AND ciro_cari_id IS NOT NULL
UNION ALL
SELECT f.cari_id, f.tarih, 'fis', f.id,
       CASE WHEN f.devir = 1 THEN 'Devreden bakiye' || COALESCE(' · Vade ' || substr(f.vade,9,2) || '.' || substr(f.vade,6,2) || '.' || substr(f.vade,1,4), '') ELSE
       (CASE f.tur WHEN 'borc' THEN 'Borç fişi' WHEN 'alacak' THEN 'Alacak fişi'
             WHEN 'virman' THEN CASE WHEN f.aciklama LIKE '% hesabından % hesabına virman' THEN 'Virman' ELSE 'Virman: ' || COALESCE((SELECT unvan FROM cariler WHERE id = f.hedef_cari_id), '') || ' hesabına aktarıldı' END END)
         || COALESCE(' - ' || NULLIF(CASE WHEN f.tur = 'virman' AND f.aciklama LIKE 'Virman · % hesabından % hesabına virman' THEN substr(f.aciklama, 10) ELSE f.aciklama END,''), '') END,
       CASE f.tur WHEN 'borc' THEN f.tutar ELSE 0 END,
       CASE f.tur WHEN 'borc' THEN 0 ELSE f.tutar END
  FROM cari_fisler f
UNION ALL
SELECT f.hedef_cari_id, f.tarih, 'fis', f.id,
       CASE WHEN f.aciklama LIKE '% hesabından % hesabına virman' THEN 'Virman' ELSE 'Virman: ' || COALESCE((SELECT unvan FROM cariler WHERE id = f.cari_id), '') || ' hesabından devralındı' END
         || COALESCE(' - ' || NULLIF(CASE WHEN f.aciklama LIKE 'Virman · % hesabından % hesabına virman' THEN substr(f.aciklama, 10) ELSE f.aciklama END,''), ''),
       f.tutar, 0
  FROM cari_fisler f WHERE f.tur = 'virman' AND f.hedef_cari_id IS NOT NULL;

DROP VIEW IF EXISTS v_hesap_hareket;
CREATE VIEW v_hesap_hareket AS
SELECT hesap_id, tarih, id AS hareket_id, tur, cari_id, aciklama, kategori,
       CASE WHEN tur IN ('tahsilat','gelir','cek_tahsil','kredi_giris') THEN tutar ELSE 0 END AS giris,
       CASE WHEN tur IN ('odeme','gider','cek_odeme','virman','kredi_taksit') THEN tutar ELSE 0 END AS cikis
  FROM hareketler
UNION ALL
SELECT hedef_hesap_id, tarih, id, 'virman_giris', cari_id, aciklama, kategori, tutar, 0
  FROM hareketler WHERE tur = 'virman' AND hedef_hesap_id IS NOT NULL;
"""

BELGE_TURLERI = {
    "teklif": "Teklif",
    "satis_siparis": "Satış Siparişi",
    "alis_siparis": "Alış Siparişi",
    "satis_fatura": "Satış Faturası",
    "perakende_fatura": "Perakende Satış Fişi",
    "alis_fatura": "Alış Faturası",
    "satis_iade": "Satıştan İade Faturası",
    "alis_iade": "Alıştan İade Faturası",
}
NO_ONEK = {"teklif": "TKL", "satis_siparis": "SS", "alis_siparis": "AS", "satis_fatura": "SF", "perakende_fatura": "PS", "alis_fatura": "AF",
           "satis_iade": "SI", "alis_iade": "AI"}
DONUSUM = {
    "teklif": ["satis_siparis", "satis_fatura"],
    "satis_siparis": ["satis_fatura"],
    "alis_siparis": ["alis_fatura"],
    "perakende_fatura": ["satis_iade"],
    "satis_fatura": ["satis_iade"],  # faturadan iade: kalem kalem, faturadakinden fazla iade edilemez
    "alis_fatura": ["alis_iade"],
}
SIPARIS_TURLERI = ("satis_siparis", "alis_siparis")
FATURA_TURLERI = ("satis_fatura", "perakende_fatura", "alis_fatura")
SATIS_FATURALARI = ("satis_fatura", "perakende_fatura")  # perakende satış fişi de satış faturası gibi işler
PERAKENDE_CARI = "Perakende Müşteri"
IADE_TURLERI = ("satis_iade", "alis_iade")
# Stok yönü: satış ve alıştan iade stoktan düşer, alış ve satıştan iade stoka girer
STOK_YONU = {"satis_fatura": -1, "perakende_fatura": -1, "alis_iade": -1, "alis_fatura": 1, "satis_iade": 1}
TEKLIF_DURUMLARI = ("beklemede", "kabul", "red")
AYAR_ANAHTARLARI = (
    "firma_unvan", "firma_adres", "firma_telefon", "firma_eposta",
    "firma_vergi_dairesi", "firma_vergi_no", "firma_iban", "belge_notu", "firma_sehir",
    "firma_telefon2", "firma_web", "firma_banka", "firma_ibanlar", "firma_logo", "firma_imza",
    "smtp_sunucu", "smtp_port", "smtp_guvenlik", "smtp_kullanici", "smtp_sifre", "smtp_gonderen",
)
SIFRE_MASKE = "••••••••"


class ApiError(Exception):
    def __init__(self, mesaj, status=400):
        super().__init__(mesaj)
        self.status = status


def r2(x):
    return round(float(x or 0) + 1e-9, 2)


def num(v, default=0.0):
    if v is None or v == "":
        return default
    try:
        return float(str(v).replace(",", "."))
    except ValueError:
        raise ApiError(f"Geçersiz sayı: {v}")


def today():
    return dt.date.today().isoformat()


def simdi():
    """Kayıt oluşturma anı (yerel saat)."""
    # Milisaniye: aynı saniyede girilen kayıtlar da doğru sırada görünsün ("son işlemler")
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]


def check_date(v, alan="Tarih", zorunlu=True):
    if not v:
        if zorunlu:
            raise ApiError(f"{alan} zorunlu.")
        return None
    try:
        g = dt.date.fromisoformat(str(v))
    except ValueError:
        raise ApiError(f"{alan} geçersiz: {v}")
    if not 2000 <= g.year <= dt.date.today().year + 30:
        raise ApiError(f"{alan} yılı hatalı görünüyor: {g.day:02d}.{g.month:02d}.{g.year}. Yılı kontrol edin.")
    return str(v)


def rows(cur):
    return [dict(r) for r in cur.fetchall()]


def one(conn, sql, args=()):
    r = conn.execute(sql, args).fetchone()
    return dict(r) if r else None


def connect():
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    yeni = not os.path.exists(DB_PATH)
    conn = connect()
    conn.executescript(SCHEMA)
    gecis_yap(conn)
    conn.executescript(VIEWS)
    if yeni:
        conn.execute("INSERT INTO hesaplar (tur, ad, olusturma) VALUES ('kasa', 'Merkez Kasa', ?)", (simdi(),))
        conn.execute("INSERT INTO cariler (tip, unvan, olusturma) VALUES ('musteri', 'Perakende Müşteri', ?)", (simdi(),))
        conn.execute("INSERT INTO ayarlar VALUES ('firma_unvan', 'Firmanızın adı')")  # ilk kurulumda Ayarlar → Firma'dan değiştirilir
    giris_hazirla(conn)
    conn.commit()
    conn.close()


def kolonlar(conn, table):
    return {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}


def gecis_yap(conn):
    """Eski veritabanlarını yeni sürüme taşır. Veri silmez; yalnız kolon ekler."""
    # 1) Eklenme tarihi: her ana kayıtta olsun
    for table, tarih_kolonu in (("hesaplar", None), ("cekler", "tarih"), ("stok_hareketleri", "tarih")):
        if "olusturma" not in kolonlar(conn, table):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN olusturma TEXT")
            if tarih_kolonu:
                conn.execute(f"UPDATE {table} SET olusturma = {tarih_kolonu} || ' 00:00:00' WHERE olusturma IS NULL")
    # CURRENT_TIMESTAMP UTC yazıyordu; ilk sürümde girilen kayıtları bir kez yerel saate çevir
    if not conn.execute("SELECT 1 FROM ayarlar WHERE anahtar='_gecis_yerel_saat'").fetchone():
        for table in ("cariler", "urunler", "belgeler", "hareketler"):
            conn.execute(f"UPDATE {table} SET olusturma = datetime(olusturma, 'localtime') WHERE olusturma IS NOT NULL")
        conn.execute("INSERT INTO ayarlar VALUES ('_gecis_yerel_saat', '1')")
    # 2) Her satır kendi KDV dahil/hariç bilgisini taşısın
    if "kdv_dahil" not in kolonlar(conn, "belge_kalemleri"):
        conn.execute("ALTER TABLE belge_kalemleri ADD COLUMN kdv_dahil INTEGER DEFAULT 0")
        conn.execute("UPDATE belge_kalemleri SET kdv_dahil = (SELECT b.kdv_dahil FROM belgeler b WHERE b.id = belge_id)")
    # 3) Faturadan yapılan tahsilat: ödeme şekli ve çek/senet/virmanın hangi faturaya ait olduğu
    if "yontem" not in kolonlar(conn, "hareketler"):
        conn.execute("ALTER TABLE hareketler ADD COLUMN yontem TEXT")
    for table in ("cekler", "cari_fisler"):
        if "belge_id" not in kolonlar(conn, table):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN belge_id INTEGER REFERENCES belgeler(id) ON DELETE SET NULL")
    # 2. birim: ürün kartında çevrim (1 ana birim = oran x 2. birim); satırda o anki oran saklanır
    for table in ("urunler", "belge_kalemleri"):
        for kolon, tip in (("birim2", "TEXT"), ("birim2_oran", "REAL")):
            if kolon not in kolonlar(conn, table):
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {kolon} {tip}")
    # Hatırlatma tekrarı: '' bir kez · gun · hafta · ay · yil
    # Cari vesikalık fotoğrafı (ekler tablosundaki kayıt)
    if "foto_ek_id" not in kolonlar(conn, "cariler"):
        conn.execute("ALTER TABLE cariler ADD COLUMN foto_ek_id INTEGER")
    # İkinci e-posta, borç limiti, ürün görseli; satışın / alışın resmî faturası (iç takip işareti, hesapları etkilemez)
    for table, kolon, tip in (("cariler", "eposta2", "TEXT"), ("cariler", "borc_limiti", "REAL"), ("urunler", "foto_ek_id", "INTEGER"), ("belgeler", "resmi_tamam", "INTEGER"), ("urunler", "depo", "TEXT")):
        if kolon not in kolonlar(conn, table):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {kolon} {tip}")
    # Depolar (2026-11-26): ürün depo adını tutar; depo adı değişince ürünlerde de değişir
    # Gider tanımları (2026-11-26): kira, elektrik gibi sık giderler bir kez tanımlanır, tek tuşla gider olarak işlenir
    conn.execute("""CREATE TABLE IF NOT EXISTS gider_tanimlari (id INTEGER PRIMARY KEY, ad TEXT NOT NULL, tutar REAL DEFAULT 0, kdv_orani REAL DEFAULT 0,
                    hesap_id INTEGER, cari_id INTEGER, aciklama TEXT, aktif INTEGER DEFAULT 1, olusturma TEXT DEFAULT CURRENT_TIMESTAMP)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS depolar (id INTEGER PRIMARY KEY, ad TEXT NOT NULL, adres TEXT, sorumlu TEXT, notlar TEXT,
                    olusturma TEXT DEFAULT CURRENT_TIMESTAMP)""")
    conn.execute("""INSERT INTO depolar (ad) SELECT DISTINCT TRIM(depo) FROM urunler
                    WHERE TRIM(COALESCE(depo, '')) <> '' AND TRIM(depo) NOT IN (SELECT ad FROM depolar)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS resmi_faturalar (
        id INTEGER PRIMARY KEY, no TEXT, tarih TEXT NOT NULL, tutar REAL NOT NULL, olusturma TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS kullanicilar (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ad TEXT NOT NULL, kullanici_adi TEXT NOT NULL UNIQUE, ozet TEXT NOT NULL, rol TEXT NOT NULL,
        yetki TEXT NOT NULL, aktif INTEGER NOT NULL DEFAULT 1, ilk INTEGER NOT NULL DEFAULT 1, olusturma TEXT, son_giris TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS gunluk (
        id INTEGER PRIMARY KEY AUTOINCREMENT, zaman TEXT NOT NULL, kullanici_id INTEGER, kullanici TEXT, islem TEXT NOT NULL, ozet TEXT, git TEXT)""")
    conn.execute("CREATE INDEX IF NOT EXISTS gunluk_zaman ON gunluk(zaman)")
    conn.execute("""CREATE TABLE IF NOT EXISTS gun_sonu (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tarih TEXT NOT NULL, hesap_id INTEGER NOT NULL, beklenen REAL NOT NULL, sayilan REAL NOT NULL,
        fark REAL NOT NULL, notu TEXT, kullanici TEXT, olusturma TEXT, UNIQUE (tarih, hesap_id))""")
    for table in yetki.DEGISEN:  # kaydı kim girdi (değiştirme yetkisi "yalnız kendi girdiğini" için)
        if "ekleyen" not in kolonlar(conn, table):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN ekleyen INTEGER")
    conn.execute("""CREATE TABLE IF NOT EXISTS resmi_bag (
        resmi_id INTEGER NOT NULL REFERENCES resmi_faturalar(id) ON DELETE CASCADE, belge_id INTEGER NOT NULL REFERENCES belgeler(id) ON DELETE CASCADE,
        tutar REAL NOT NULL, PRIMARY KEY (resmi_id, belge_id))""")
    # Excel aktarımı: açılış stoğunun kendi maliyeti, devreden bakiye fişi (devir=1) ve vadesi, aktarım geçmişi
    for table, kolon, tip in (("stok_hareketleri", "birim_maliyet", "REAL"), ("cari_fisler", "devir", "INTEGER"), ("cari_fisler", "vade", "TEXT")):
        if kolon not in kolonlar(conn, table):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {kolon} {tip}")
    conn.execute("""CREATE TABLE IF NOT EXISTS aktarimlar (
        id INTEGER PRIMARY KEY, tur TEXT NOT NULL, dosya TEXT, sayi INTEGER, kayitlar TEXT NOT NULL, yedek TEXT, zaman TEXT, geri_alindi TEXT)""")
    if "tekrar" not in kolonlar(conn, "hatirlatmalar"):
        conn.execute("ALTER TABLE hatirlatmalar ADD COLUMN tekrar TEXT")
    # Cari görüşmeleri (telefon vb.): ne konuşuldu, ödeme sözü verdiyse hangi tarihte. Cariye ait hatırlatmaların yerini aldı.
    conn.execute("""CREATE TABLE IF NOT EXISTS gorusmeler (
        id INTEGER PRIMARY KEY, cari_id INTEGER NOT NULL REFERENCES cariler(id) ON DELETE CASCADE, tarih TEXT NOT NULL, kanal TEXT,
        notu TEXT NOT NULL, soz_tarihi TEXT, soz_tutar REAL, soz_durum TEXT, olusturma TEXT)""")
    # Eski cari hatırlatmaları genel hatırlatmaya çevrilir (başlığın başına cari adı yazılır); artık cariye bağlı hatırlatma yok
    conn.execute("""UPDATE hatirlatmalar SET baslik = COALESCE((SELECT unvan FROM cariler WHERE id = hatirlatmalar.cari_id) || ': ', '') || baslik,
                    cari_id = NULL WHERE cari_id IS NOT NULL""")
    # Hatırlatma ayak izi: her ekleme, değişiklik ve silme kaydedilir (silinen hatırlatmanın son hâli de saklanır)
    conn.execute("""CREATE TABLE IF NOT EXISTS hatirlatma_gecmis (
        id INTEGER PRIMARY KEY, hatirlatma_id INTEGER, islem TEXT, baslik TEXT, cari_id INTEGER, degisen TEXT, zaman TEXT)""")
    # Sipariş: vazgeçilen miktar. miktar = geçerli sipariş, ilk sipariş = miktar + iptal_miktar. Her değişikliğin izi tutulur.
    conn.execute("""CREATE TABLE IF NOT EXISTS siparis_vazgecme (
        id INTEGER PRIMARY KEY, belge_id INTEGER, kalem_id INTEGER, aciklama TEXT, eski REAL, yeni REAL, neden TEXT, zaman TEXT)""")
    if "iptal_miktar" not in kolonlar(conn, "belge_kalemleri"):
        conn.execute("ALTER TABLE belge_kalemleri ADD COLUMN iptal_miktar REAL DEFAULT 0")
        # Bir kerelik: tekliften gelip siparişte miktarı elle düşürülmüş kalemlerde fark "vazgeçilen" olarak işlenir
        for r in rows(conn.execute("""
                SELECT k.id, k.belge_id, k.aciklama, k.miktar, t.miktar AS teklif_miktar FROM belge_kalemleri k
                  JOIN belgeler d ON d.id = k.belge_id JOIN belge_kalemleri t ON t.id = k.kaynak_kalem_id JOIN belgeler tb ON tb.id = t.belge_id
                 WHERE d.tur IN ('satis_siparis', 'alis_siparis') AND COALESCE(d.durum, '') <> 'iptal' AND tb.tur = 'teklif'
                   AND k.miktar < t.miktar - 1e-9
                   AND (SELECT COUNT(*) FROM belge_kalemleri x JOIN belgeler xd ON xd.id = x.belge_id
                         WHERE x.kaynak_kalem_id = t.id AND COALESCE(xd.durum, '') <> 'iptal') = 1""")):
            fark = round(r["teklif_miktar"] - r["miktar"], 4)
            conn.execute("UPDATE belge_kalemleri SET iptal_miktar=? WHERE id=?", (fark, r["id"]))
            conn.execute("INSERT INTO siparis_vazgecme (belge_id, kalem_id, aciklama, eski, yeni, neden, zaman) VALUES (?,?,?,?,?,?,?)",
                         (r["belge_id"], r["id"], r["aciklama"], 0, fark, "Siparişte miktar düşürülmüştü (program güncellemesinde aktarıldı)", simdi()))
    # Çek / senet: keşideci (çeki ilk yazan) ve ciro zinciri (JSON liste: keşideciden bize verene)
    for kolon in ("kesideci", "cirolar"):
        if kolon not in kolonlar(conn, "cekler"):
            conn.execute(f"ALTER TABLE cekler ADD COLUMN {kolon} TEXT")
    # Evraklar: çek, fatura, cari vb. kayıtlara eklenen görsel / belge dosyaları (dosyalar veri/ekler klasöründe)
    conn.execute("""CREATE TABLE IF NOT EXISTS ekler (
        id INTEGER PRIMARY KEY, kaynak TEXT NOT NULL, kaynak_id INTEGER NOT NULL, ad TEXT, dosya TEXT NOT NULL,
        mime TEXT, boyut INTEGER, aciklama TEXT, olusturma TEXT)""")
    conn.execute("CREATE INDEX IF NOT EXISTS ix_ekler_kaynak ON ekler(kaynak, kaynak_id)")
    # Satır açıklaması (ürün adının altındaki not) ve KDV tevkifatı
    if "satir_notu" not in kolonlar(conn, "belge_kalemleri"):
        conn.execute("ALTER TABLE belge_kalemleri ADD COLUMN satir_notu TEXT")
    for kolon in ("tevkifat_orani", "tevkifat_tutari"):
        if kolon not in kolonlar(conn, "belgeler"):
            conn.execute(f"ALTER TABLE belgeler ADD COLUMN {kolon} REAL DEFAULT 0")
    # 4) Cari telefonları: telefon = Cep 1; Cep 2, Cep 3 ve iş telefonu
    for kolon in ("telefon2", "telefon3", "is_telefonu"):
        if kolon not in kolonlar(conn, "cariler"):
            conn.execute(f"ALTER TABLE cariler ADD COLUMN {kolon} TEXT")
    # 5) POS ve kredi kartı tanımları: hesabın bağlı olduğu banka ve kart/terminal bilgisi
    if "bagli_hesap_id" not in kolonlar(conn, "hesaplar"):
        conn.execute("ALTER TABLE hesaplar ADD COLUMN bagli_hesap_id INTEGER REFERENCES hesaplar(id)")
    if "kart_no" not in kolonlar(conn, "hesaplar"):
        conn.execute("ALTER TABLE hesaplar ADD COLUMN kart_no TEXT")
    # 6) Krediler: taksit planı; ödenen taksit hesaptan "kredi_taksit" hareketi olarak çıkar (gider sayılmaz)
    conn.execute("""CREATE TABLE IF NOT EXISTS krediler (
        id INTEGER PRIMARY KEY, ad TEXT NOT NULL, banka TEXT, hesap_id INTEGER REFERENCES hesaplar(id),
        anapara REAL DEFAULT 0, aciklama TEXT, giris_hareket_id INTEGER, olusturma TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS kredi_taksitleri (
        id INTEGER PRIMARY KEY, kredi_id INTEGER NOT NULL REFERENCES krediler(id) ON DELETE CASCADE,
        sira INTEGER, vade TEXT NOT NULL, tutar REAL NOT NULL, odeme_tarihi TEXT, hareket_id INTEGER)""")
    conn.execute("CREATE INDEX IF NOT EXISTS ix_taksit_kredi ON kredi_taksitleri(kredi_id)")
    # 7) Personel: kart + hesap (hak ediş, ödeme, avans, prim, kesinti). Bakiye > 0: personele borcumuz; < 0: avans alacağımız
    conn.execute("""CREATE TABLE IF NOT EXISTS personeller (
        id INTEGER PRIMARY KEY, ad TEXT NOT NULL, gorev TEXT, telefon TEXT, tc TEXT, iban TEXT, adres TEXT,
        giris_tarihi TEXT, cikis_tarihi TEXT, maas REAL DEFAULT 0, maas_gunu INTEGER DEFAULT 1, sigortali INTEGER DEFAULT 1,
        notlar TEXT, takip_baslangic TEXT, olusturma TEXT)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS personel_hareketleri (
        id INTEGER PRIMARY KEY, personel_id INTEGER NOT NULL REFERENCES personeller(id) ON DELETE CASCADE,
        tarih TEXT NOT NULL, tur TEXT NOT NULL, tutar REAL NOT NULL, donem TEXT, hesap_id INTEGER, hareket_id INTEGER,
        aciklama TEXT, olusturma TEXT)""")
    conn.execute("CREATE INDEX IF NOT EXISTS ix_ph_personel ON personel_hareketleri(personel_id)")


def gunluk_yedek():
    if not os.path.exists(DB_PATH):
        return
    os.makedirs(BACKUP_DIR, exist_ok=True)
    hedef = os.path.join(BACKUP_DIR, f"muhasebe-{today()}.db")
    if not os.path.exists(hedef):
        src = sqlite3.connect(DB_PATH)
        dst = sqlite3.connect(hedef)
        src.backup(dst)
        dst.close()
        src.close()
    dosyalar = sorted(f for f in os.listdir(BACKUP_DIR) if f.startswith("muhasebe-") and f.endswith(".db"))
    for eski in dosyalar[:-30]:
        try:
            os.remove(os.path.join(BACKUP_DIR, eski))
        except OSError:
            pass


def guncel_yedek():
    """Gün içi yedek: guncel-yedek.db (geçici dosyaya yazılıp yer değiştirilir) ve yeni evrakların kopyası. Yedekten evrak silinmez."""
    import shutil
    if not os.path.exists(DB_PATH):
        return
    os.makedirs(BACKUP_DIR, exist_ok=True)
    hedef, gecici = os.path.join(BACKUP_DIR, "guncel-yedek.db"), os.path.join(BACKUP_DIR, "guncel-yedek.gecici")
    src = sqlite3.connect(DB_PATH)
    dst = sqlite3.connect(gecici)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    os.replace(gecici, hedef)
    if os.path.isdir(EK_DIR):
        kop = os.path.join(BACKUP_DIR, "ekler")
        os.makedirs(kop, exist_ok=True)
        for f in os.listdir(EK_DIR):
            k, h = os.path.join(EK_DIR, f), os.path.join(kop, f)
            if os.path.isfile(k) and not os.path.exists(h):
                shutil.copy2(k, h + ".gecici")
                os.replace(h + ".gecici", h)


def yedek_dongusu():
    while True:
        try:
            guncel_yedek()
        except (OSError, sqlite3.Error) as e:
            print(f"Yedek alınamadı: {e}")
        try:
            dis_yedek()
        except Exception as e:  # noqa: BLE001  (yedek döngüsü hiç durmasın)
            print(f"Dış yedek alınamadı: {e}")
        time.sleep(2 * 3600)


# --------------------------------------------------------------------------- yönlendirme

ROUTES = []


def route(method, pattern):
    def deco(f):
        ROUTES.append((method, re.compile("^" + pattern + "$"), f))
        return f
    return deco


# --------------------------------------------------------------------------- genel CRUD

CRUD = {
    "cariler": {
        "fields": {"tip": "s", "unvan": "s", "yetkili": "s", "telefon": "s", "telefon2": "s", "telefon3": "s", "is_telefonu": "s",
                   "eposta": "s", "eposta2": "s", "adres": "s", "vergi_dairesi": "s", "vergi_no": "s", "notlar": "s", "foto_ek_id": "i", "borc_limiti": "n"},
        "required": {"unvan": "Ünvan"},
        "choices": {"tip": ("musteri", "tedarikci", "her_ikisi")},
    },
    "gider_tanimlari": {
        "fields": {"ad": "s", "tutar": "n", "kdv_orani": "n", "hesap_id": "i", "cari_id": "i", "aciklama": "s", "aktif": "i"},
        "required": {"ad": "Gider adı"},
    },
    "depolar": {
        "fields": {"ad": "s", "adres": "s", "sorumlu": "s", "notlar": "s"},
        "required": {"ad": "Depo adı"},
    },
    "urunler": {
        "fields": {"kod": "s", "ad": "s", "birim": "s", "alis_fiyat": "n", "satis_fiyat": "n", "kdv_orani": "n",
                   "kritik_stok": "n", "notlar": "s", "aktif": "i", "birim2": "s", "birim2_oran": "n", "foto_ek_id": "i", "depo": "s"},
        "required": {"ad": "Ürün adı"},
    },
    "hesaplar": {
        "fields": {"tur": "s", "ad": "s", "banka": "s", "iban": "s", "acilis_bakiye": "n", "aktif": "i",
                   "bagli_hesap_id": "i", "kart_no": "s"},
        "required": {"ad": "Hesap adı", "tur": "Hesap türü"},
        # pos: bankaya bağlı POS cihazı (kartla tahsilat), kredi_karti: firma kredi kartı (kartla ödeme)
        "choices": {"tur": ("kasa", "banka", "pos", "kredi_karti")},
    },
    "hareketler": {
        "fields": {"tarih": "d", "tur": "s", "hesap_id": "i", "hedef_hesap_id": "i", "cari_id": "i", "belge_id": "i",
                   "tutar": "n", "kdv_tutari": "n", "kategori": "s", "aciklama": "s", "yontem": "s"},
        "required": {"tarih": "Tarih", "tur": "İşlem türü", "hesap_id": "Hesap"},
        "choices": {"tur": ("tahsilat", "odeme", "gelir", "gider", "virman")},
    },
    "stok_hareketleri": {
        "fields": {"urun_id": "i", "tarih": "d", "tur": "s", "miktar": "n", "aciklama": "s"},
        "required": {"urun_id": "Ürün", "tarih": "Tarih", "tur": "Tür"},
        "choices": {"tur": ("giris", "cikis", "sayim")},
    },
    "cekler": {
        "fields": {"tur": "s", "yon": "s", "cari_id": "i", "no": "s", "banka": "s", "tarih": "d", "vade": "d",
                   "tutar": "n", "aciklama": "s", "belge_id": "i", "kesideci": "s", "cirolar": "s"},
        "required": {"yon": "Yön", "cari_id": "Cari", "tarih": "Tarih", "vade": "Vade", "tutar": "Tutar"},
        "choices": {"tur": ("cek", "senet"), "yon": ("alinan", "verilen")},
    },
    "cari_fisler": {
        "fields": {"tarih": "d", "tur": "s", "cari_id": "i", "hedef_cari_id": "i", "tutar": "n", "aciklama": "s", "belge_id": "i",
                   "devir": "i", "vade": "d"},
        "required": {"tarih": "Tarih", "tur": "Fiş türü", "cari_id": "Cari", "tutar": "Tutar"},
        "choices": {"tur": ("borc", "alacak", "virman")},
    },
    "hatirlatmalar": {
        "fields": {"tarih": "d", "baslik": "s", "aciklama": "s", "cari_id": "i", "tamamlandi": "i", "tekrar": "s"},
        "required": {"tarih": "Tarih", "baslik": "Başlık"},
    },
    "gorusmeler": {
        "fields": {"cari_id": "i", "tarih": "d", "kanal": "s", "notu": "s", "soz_tarihi": "d", "soz_tutar": "n", "soz_durum": "s"},
        "required": {"cari_id": "Cari", "tarih": "Tarih", "notu": "Görüşme notu"},
        "choices": {"soz_durum": ("geldi", "kapandi")},
    },
}

# Silinince / iptal edilince arşive kopyası alınan tablolar
ARSIVLENEN = {"hareketler": "hareket", "cari_fisler": "cari_fis", "cekler": "cek"}


def temizle(table, body):
    spec = CRUD[table]
    out = {}
    for f, t in spec["fields"].items():
        if f not in body:
            continue
        v = body[f]
        if t == "n":
            v = num(v)
        elif t == "i":
            v = None if v in (None, "") else int(v)
        elif t == "d":
            v = check_date(v, f, zorunlu=False)
        else:
            v = str(v).strip() if v is not None else None
            v = v or None
        out[f] = v
    for f, etiket in spec["required"].items():
        if out.get(f) in (None, ""):
            raise ApiError(f"{etiket} zorunlu.")
    for f, secenekler in spec.get("choices", {}).items():
        if out.get(f) is not None and out[f] not in secenekler:
            raise ApiError(f"Geçersiz değer: {f}={out[f]}")
    return out


def sonraki_tarih(iso, tekrar):
    """Tekrarlayan hatırlatmanın bugünden sonraki ilk tarihi."""
    t = dt.date.fromisoformat(iso)
    bugun = dt.date.today()
    while t <= bugun:
        if tekrar == "gun":
            t += dt.timedelta(days=1)
        elif tekrar == "hafta":
            t += dt.timedelta(days=7)
        else:
            ay = 12 if tekrar == "yil" else 1
            y, m = divmod(t.month - 1 + ay, 12)
            yil, ayi = t.year + y, m + 1
            son = (dt.date(yil + (ayi == 12), ayi % 12 + 1, 1) - dt.timedelta(days=1)).day
            t = dt.date(yil, ayi, min(t.day, son))
    return t.isoformat()


def virman_yazi(conn, tablo, a, b):
    """Açıklama yazılmayan virman: "X hesabından Y hesabına virman" """
    ad = lambda i: (conn.execute(f"SELECT {'ad' if tablo == 'hesaplar' else 'unvan'} FROM {tablo} WHERE id=?", (i,)).fetchone() or [""])[0]
    return f"{ad(a)} hesabından {ad(b)} hesabına virman"


def dogrula(conn, table, d, eski=None):
    if table == "gider_tanimlari":
        d["ad"] = (d.get("ad") or "").strip()
        if conn.execute("SELECT 1 FROM gider_tanimlari WHERE LOWER(ad) = LOWER(?) AND id <> ?", (d["ad"], (eski or {}).get("id") or 0)).fetchone():
            raise ApiError(f"\"{d['ad']}\" adında bir gider tanımı zaten var.")
        if not 0 <= (d.get("kdv_orani") or 0) <= 100:
            raise ApiError("KDV oranı 0 ile 100 arasında olmalı.")
        if (d.get("tutar") or 0) < 0:
            raise ApiError("Tutar eksi olamaz.")
    if table == "depolar":
        d["ad"] = (d.get("ad") or "").strip()
        if conn.execute("SELECT 1 FROM depolar WHERE LOWER(ad) = LOWER(?) AND id <> ?", (d["ad"], (eski or {}).get("id") or 0)).fetchone():
            raise ApiError(f"\"{d['ad']}\" adında bir depo zaten var.")
    if table == "hatirlatmalar":
        if d.get("tekrar") not in (None, "", "gun", "hafta", "ay", "yil"):
            raise ApiError("Geçersiz tekrar sıklığı.")
        d["tekrar"] = d.get("tekrar") or None
        # Tekrarlayan hatırlatma "tamamlandı" denince kapanmaz, bir sonraki tarihe geçer
        if d.get("tamamlandi") and d.get("tekrar") and d.get("tarih"):
            d["tarih"] = sonraki_tarih(d["tarih"], d["tekrar"])
            d["tamamlandi"] = 0
    if table == "cariler" and (d.get("borc_limiti") or 0) < 0:
        raise ApiError("Borç limiti eksi olamaz.")
    if table == "urunler" and "birim2" in d:
        if d.get("birim2") and not (d.get("birim2_oran") or 0) > 0:
            raise ApiError("2. birim için çevrim oranı girin (ör. 1 Paket = 2,4 m² ise 2,4).")
        if not d.get("birim2"):
            d["birim2_oran"] = None
        elif d["birim2"] == d.get("birim"):
            raise ApiError("2. birim ana birimden farklı olmalı.")
    if table == "hareketler":
        if eski and eski.get("cek_id"):
            raise ApiError("Bu hareket bir çek/senet işleminden geliyor. Değiştirmek için Çek/Senet ekranında 'Geri al' kullanın.")
        if d["tutar"] is None or d["tutar"] <= 0:
            raise ApiError("Tutar sıfırdan büyük olmalı.")
        d["tutar"] = r2(d["tutar"])
        d["kdv_tutari"] = r2(d.get("kdv_tutari") or 0)
        if d["tur"] in ("tahsilat", "odeme") and not d.get("cari_id"):
            raise ApiError("Tahsilat ve ödemede cari seçilmeli.")
        if d["tur"] == "virman":
            if not d.get("hedef_hesap_id"):
                raise ApiError("Virmanda hedef hesap seçilmeli.")
            if d["hedef_hesap_id"] == d["hesap_id"]:
                raise ApiError("Kaynak ve hedef hesap aynı olamaz.")
            otomatik = eski and eski.get("hedef_hesap_id") and d.get("aciklama") == virman_yazi(conn, "hesaplar", eski["hesap_id"], eski["hedef_hesap_id"])
            if not (d.get("aciklama") or "").strip() or otomatik:
                d["aciklama"] = virman_yazi(conn, "hesaplar", d["hesap_id"], d["hedef_hesap_id"])
        else:
            d["hedef_hesap_id"] = None
        if d.get("belge_id"):
            b = one(conn, "SELECT tur, cari_id FROM belgeler WHERE id=?", (d["belge_id"],))
            if not b or b["tur"] not in FATURA_TURLERI:
                d["belge_id"] = None
    elif table == "stok_hareketleri":
        m = d.get("miktar") or 0
        if d["tur"] == "sayim":
            mevcut = conn.execute("SELECT COALESCE(SUM(miktar), 0) FROM stok_hareketleri WHERE urun_id=? AND id<>?",
                                  (d["urun_id"], eski["id"] if eski else 0)).fetchone()[0]
            d["miktar"] = round(m - mevcut, 4)
            d["aciklama"] = d.get("aciklama") or f"Sayım: {m:g}"
        else:
            if m <= 0:
                raise ApiError("Miktar sıfırdan büyük olmalı.")
            d["miktar"] = m if d["tur"] == "giris" else -m
    elif table == "cekler":
        if eski and eski["durum"] != "portfoyde":
            raise ApiError("İşlem görmüş çek/senet düzenlenemez. Önce 'Geri al' yapın.")
        if d["tutar"] <= 0:
            raise ApiError("Tutar sıfırdan büyük olmalı.")
        d["tutar"] = r2(d["tutar"])
        d["tur"] = d.get("tur") or "cek"
        if d.get("cirolar"):
            try:
                lst = json.loads(d["cirolar"])
            except ValueError:
                raise ApiError("Ciro listesi okunamadı.")
            if not isinstance(lst, list) or len(lst) > 30:
                raise ApiError("Ciro listesi geçersiz.")
            lst = [str(x).strip()[:120] for x in lst if str(x).strip()]
            d["cirolar"] = json.dumps(lst, ensure_ascii=False) if lst else None
    elif table == "urunler":
        if (d.get("alis_fiyat") or 0) < 0 or (d.get("satis_fiyat") or 0) < 0:
            raise ApiError("Alış ve satış fiyatı eksi olamaz.")
        if not 0 <= (d.get("kdv_orani") or 0) <= 100:
            raise ApiError("KDV oranı hatalı.")
        if d.get("aktif") is None and not eski:
            d["aktif"] = 1
    elif table == "hesaplar":
        if d["tur"] in ("kasa", "banka"):
            d["bagli_hesap_id"] = None
        elif d.get("bagli_hesap_id"):
            b = one(conn, "SELECT tur FROM hesaplar WHERE id=?", (d["bagli_hesap_id"],))
            if not b or b["tur"] != "banka":
                raise ApiError("POS / kredi kartı yalnız bir banka hesabına bağlanabilir.")
        elif d["tur"] == "pos":
            raise ApiError("POS cihazının bağlı olduğu bankayı seçin.")
    elif table == "cari_fisler":
        if d["tutar"] <= 0:
            raise ApiError("Tutar sıfırdan büyük olmalı.")
        d["tutar"] = r2(d["tutar"])
        if d["tur"] == "virman":
            if not d.get("hedef_cari_id"):
                raise ApiError("Virmanda aktarılacak cari seçilmeli.")
            if d["hedef_cari_id"] == d["cari_id"]:
                raise ApiError("Aynı cariye virman yapılamaz.")
            otomatik = eski and eski.get("hedef_cari_id") and d.get("aciklama") == virman_yazi(conn, "cariler", eski["cari_id"], eski["hedef_cari_id"])
            if not (d.get("aciklama") or "").strip() or otomatik:
                d["aciklama"] = virman_yazi(conn, "cariler", d["cari_id"], d["hedef_cari_id"])
        else:
            d["hedef_cari_id"] = None
    return d


CARI_BAKIYE = "COALESCE((SELECT ROUND(SUM(v.borc) - SUM(v.alacak), 2) FROM v_cari_hareket v WHERE v.cari_id = c.id), 0)"
# Riskin çek / senet kısmı: elimizdeki ya da bankadaki alınan çekler + ciro ettiğimiz, vadesi gelmemiş çekler (karşılıksız çıkarsa bize döner)
CARI_RISK_CEK = """COALESCE((SELECT ROUND(SUM(k.tutar), 2) FROM cekler k WHERE k.cari_id = c.id AND k.yon = 'alinan'
    AND (k.durum IN ('portfoyde','tahsilde') OR (k.durum = 'ciro_edildi' AND k.vade >= date('now','localtime')))), 0)"""
URUN_STOK = "COALESCE((SELECT ROUND(SUM(s.miktar), 4) FROM stok_hareketleri s WHERE s.urun_id = u.id), 0)"
HESAP_BAKIYE = "ROUND(h.acilis_bakiye + COALESCE((SELECT SUM(v.giris) - SUM(v.cikis) FROM v_hesap_hareket v WHERE v.hesap_id = h.id), 0), 2)"


def kosul(q, mapping):
    w, a = [], []
    for key, (sql, coklu) in mapping.items():
        val = q.get(key)
        if val in (None, ""):
            continue
        if coklu:
            parcalar = [p for p in val.split(",") if p]
            w.append(sql % ",".join("?" * len(parcalar)))
            a += parcalar
        else:
            n = sql.count("?")
            w.append(sql)
            a += [val] * n
    return (" WHERE " + " AND ".join(w)) if w else "", a


def liste(conn, table, q):
    if table == "cariler":
        where, a = kosul(q, {"tip": ("c.tip IN (%s)", True)})
        return rows(conn.execute(f"SELECT c.*, {CARI_BAKIYE} AS bakiye, {CARI_RISK_CEK} AS risk_cek FROM cariler c{where} ORDER BY c.unvan", a))
    if table == "urunler":
        return rows(conn.execute(f"SELECT u.*, {URUN_STOK} AS stok FROM urunler u ORDER BY u.ad"))
    if table == "gider_tanimlari":
        return rows(conn.execute("""SELECT g.*, h.ad AS hesap_ad, c.unvan AS cari_unvan,
              (SELECT MAX(x.tarih) FROM hareketler x WHERE x.tur = 'gider' AND x.kategori = g.ad) AS son_tarih,
              (SELECT x.tutar FROM hareketler x WHERE x.tur = 'gider' AND x.kategori = g.ad ORDER BY x.tarih DESC, x.id DESC LIMIT 1) AS son_tutar
            FROM gider_tanimlari g LEFT JOIN hesaplar h ON h.id = g.hesap_id LEFT JOIN cariler c ON c.id = g.cari_id
            ORDER BY g.aktif DESC, g.ad COLLATE NOCASE"""))
    if table == "depolar":
        return rows(conn.execute("""SELECT d.*, (SELECT COUNT(*) FROM urunler u WHERE u.depo = d.ad AND u.aktif = 1) AS urun_say
                                    FROM depolar d ORDER BY d.ad COLLATE NOCASE"""))
    if table == "hesaplar":
        return rows(conn.execute(f"""SELECT h.*, {HESAP_BAKIYE} AS bakiye, b.ad AS bagli_hesap_ad FROM hesaplar h
                                     LEFT JOIN hesaplar b ON b.id = h.bagli_hesap_id ORDER BY h.tur, h.ad"""))
    if table == "hareketler":
        where, a = kosul(q, {
            "tur": ("h.tur IN (%s)", True),
            "hesap_id": ("(h.hesap_id = ? OR h.hedef_hesap_id = ?)", False),
            "cari_id": ("h.cari_id = ?", False),
            "belge_id": ("h.belge_id = ?", False),
            "bas": ("h.tarih >= ?", False),
            "bit": ("h.tarih <= ?", False),
        })
        limit = int(q.get("limit") or 1000)
        return rows(conn.execute(f"""
            SELECT h.*, c.unvan AS cari_unvan, hs.ad AS hesap_ad, hh.ad AS hedef_hesap_ad, b.no AS belge_no
              FROM hareketler h
              LEFT JOIN cariler c ON c.id = h.cari_id
              LEFT JOIN hesaplar hs ON hs.id = h.hesap_id
              LEFT JOIN hesaplar hh ON hh.id = h.hedef_hesap_id
              LEFT JOIN belgeler b ON b.id = h.belge_id
              {where} ORDER BY h.tarih DESC, h.id DESC LIMIT ?""", a + [limit]))
    if table == "stok_hareketleri":
        where, a = kosul(q, {"urun_id": ("s.urun_id = ?", False)})
        return rows(conn.execute(f"""
            SELECT s.*, u.ad AS urun_ad, u.birim, b.no AS belge_no, b.tur AS belge_tur, c.unvan AS cari_unvan
              FROM stok_hareketleri s JOIN urunler u ON u.id = s.urun_id
              LEFT JOIN belgeler b ON b.id = s.belge_id LEFT JOIN cariler c ON c.id = b.cari_id
              {where} ORDER BY s.tarih DESC, s.id DESC""", a))
    if table == "cekler":
        where, a = kosul(q, {"yon": ("k.yon = ?", False), "durum": ("k.durum IN (%s)", True),
                             "cari_id": ("(k.cari_id = ? OR k.ciro_cari_id = ?)", False)})
        return rows(conn.execute(f"""
            SELECT k.*, c.unvan AS cari_unvan, cc.unvan AS ciro_cari_unvan, h.ad AS hesap_ad
              FROM cekler k JOIN cariler c ON c.id = k.cari_id
              LEFT JOIN cariler cc ON cc.id = k.ciro_cari_id LEFT JOIN hesaplar h ON h.id = k.hesap_id
              {where} ORDER BY k.vade, k.id""", a))
    if table == "cari_fisler":
        where, a = kosul(q, {"cari_id": ("(f.cari_id = ? OR f.hedef_cari_id = ?)", False)})
        return rows(conn.execute(f"""
            SELECT f.*, c.unvan AS cari_unvan, hc.unvan AS hedef_cari_unvan
              FROM cari_fisler f JOIN cariler c ON c.id = f.cari_id LEFT JOIN cariler hc ON hc.id = f.hedef_cari_id
              {where} ORDER BY f.tarih DESC, f.id DESC""", a))
    if table == "hatirlatmalar":
        where, a = kosul(q, {"acik": ("COALESCE(t.tamamlandi, 0) = 0 AND ? = ?", False), "cari_id": ("t.cari_id = ?", False)})
        return rows(conn.execute(f"""SELECT t.*, c.unvan AS cari_unvan FROM hatirlatmalar t LEFT JOIN cariler c ON c.id = t.cari_id
                                     {where} ORDER BY COALESCE(t.tamamlandi, 0), t.tarih, t.id""", a))
    if table == "gorusmeler":
        where, a = kosul(q, {"cari_id": ("g.cari_id = ?", False),
                             "soz": ("g.soz_tarihi IS NOT NULL AND COALESCE(g.soz_durum, '') = '' AND ? = ?", False)})
        # sonra_tahsilat: görüşme gününden beri bu cariden girilen tahsilat ve alınan çek / senet (ödeme geldi mi ipucu)
        return rows(conn.execute(f"""SELECT g.*, c.unvan AS cari_unvan, c.telefon AS cari_telefon,
              ROUND(COALESCE((SELECT SUM(h.tutar) FROM hareketler h WHERE h.cari_id = g.cari_id AND h.tur = 'tahsilat' AND h.tarih >= g.tarih), 0)
                  + COALESCE((SELECT SUM(k.tutar) FROM cekler k WHERE k.cari_id = g.cari_id AND k.yon = 'alinan' AND k.tarih >= g.tarih
                              AND k.durum NOT IN ('karsiliksiz','iade')), 0), 2) AS sonra_tahsilat
            FROM gorusmeler g JOIN cariler c ON c.id = g.cari_id {where} ORDER BY g.tarih DESC, g.id DESC""", a))
    raise ApiError("Bilinmeyen tablo", 404)


def kayit_getir(conn, table, rid):
    if table == "cariler":
        r = one(conn, f"SELECT c.*, {CARI_BAKIYE} AS bakiye, {CARI_RISK_CEK} AS risk_cek FROM cariler c WHERE c.id=?", (rid,))
    elif table == "urunler":
        r = one(conn, f"SELECT u.*, {URUN_STOK} AS stok FROM urunler u WHERE u.id=?", (rid,))
    elif table == "hesaplar":
        r = one(conn, f"SELECT h.*, {HESAP_BAKIYE} AS bakiye FROM hesaplar h WHERE h.id=?", (rid,))
    else:
        r = one(conn, f"SELECT * FROM {table} WHERE id=?", (rid,))
    if not r:
        raise ApiError("Kayıt bulunamadı.", 404)
    return r


TABLO_RX = "(" + "|".join(CRUD) + ")"


# --------------------------------------------------------------------------- belgeler

def kalem_hesapla(k, varsayilan_kdv_dahil):
    # Satır kendi bilgisini taşıyorsa onu, yoksa belgenin üst seçimini kullan
    v = k.get("kdv_dahil")
    if v in (None, ""):
        v = varsayilan_kdv_dahil
    kdv_dahil = 0 if str(v).lower() in ("0", "false", "none") else 1
    miktar = num(k.get("miktar"))
    fiyat = num(k.get("birim_fiyat"))
    isk = num(k.get("iskonto_orani"))
    kdv = num(k.get("kdv_orani"))
    ad = (str(k.get("aciklama") or "").strip() or "kalem")
    if fiyat < 0:
        raise ApiError(f"Birim fiyat eksi olamaz: {ad}")
    if not 0 <= isk <= 100:
        raise ApiError(f"İskonto 0 ile 100 arasında olmalı: {ad}")
    if not 0 <= kdv <= 100:
        raise ApiError(f"KDV oranı hatalı (%{kdv:g}): {ad}")
    brut = miktar * fiyat
    isk_t = brut * isk / 100
    sonra = brut - isk_t
    if kdv_dahil:
        bolen = 1 + kdv / 100
        toplam = sonra
        net = sonra / bolen
        brut_net, isk_net = brut / bolen, isk_t / bolen
    else:
        net = sonra
        toplam = net * (1 + kdv / 100)
        brut_net, isk_net = brut, isk_t
    net, toplam = r2(net), r2(toplam)
    return {
        "urun_id": int(k["urun_id"]) if k.get("urun_id") not in (None, "") else None,
        "kaynak_kalem_id": int(k["kaynak_kalem_id"]) if k.get("kaynak_kalem_id") not in (None, "") else None,
        "aciklama": (str(k.get("aciklama") or "").strip() or None),
        "miktar": miktar, "birim": (str(k.get("birim") or "").strip() or None),
        "birim_fiyat": round(fiyat, 6), "iskonto_orani": isk, "kdv_orani": kdv, "kdv_dahil": kdv_dahil,
        "net_tutar": net, "kdv_tutari": r2(toplam - net), "toplam": toplam,
        **ikinci_birim(k), "satir_notu": (str(k.get("satir_notu") or "").strip() or None),
    }, r2(brut_net), r2(isk_net)


def ikinci_birim(k):
    """Satırın 2. birimi: ad ve çevrim oranı birlikte olmalı, oran sıfırdan büyük olmalı."""
    ad = str(k.get("birim2") or "").strip()
    oran = num(k.get("birim2_oran"))
    return {"birim2": ad, "birim2_oran": oran} if ad and oran > 0 else {"birim2": None, "birim2_oran": None}


def yeni_no(conn, tur, tarih):
    onek = f"{NO_ONEK[tur]}-{tarih[:4]}-"
    mx = 0
    # faturaya çevrilen perakende fişin numarası yeniden verilmez
    for r in conn.execute("""SELECT no FROM belgeler WHERE tur=? AND no LIKE ?
                             UNION ALL SELECT no FROM silinenler WHERE kaynak='belge' AND islem='cevirme' AND kayit_tur=? AND no LIKE ?""", (tur, onek + "%", tur, onek + "%")):
        m = re.match(re.escape(onek) + r"(\d+)$", r["no"])
        if m:
            mx = max(mx, int(m.group(1)))
    return f"{onek}{mx + 1:04d}"


def teslim_miktarlari(conn, kalem_ids):
    """Kaynak kalem id -> sonraki belgelere aktarılmış toplam miktar."""
    if not kalem_ids:
        return {}
    ph = ",".join("?" * len(kalem_ids))
    return {r[0]: r[1] for r in conn.execute(
        f"""SELECT k.kaynak_kalem_id, SUM(k.miktar + COALESCE(k.iptal_miktar, 0)) FROM belge_kalemleri k JOIN belgeler d ON d.id = k.belge_id
             WHERE k.kaynak_kalem_id IN ({ph}) AND COALESCE(d.durum, '') <> 'iptal' GROUP BY k.kaynak_kalem_id""",
        list(kalem_ids))}


def teklif_bagli(conn, bid):
    """Tekliften oluşmuş, iptal edilmemiş sipariş / faturalar. Varsa teklif kilitlidir: değişiklik siparişte yapılır."""
    return rows(conn.execute("""
        SELECT DISTINCT d.id, d.tur, d.no FROM belgeler d
         WHERE COALESCE(d.durum, '') <> 'iptal'
           AND (d.kaynak_belge_id = ?1
                OR d.id IN (SELECT k.belge_id FROM belge_kalemleri k JOIN belge_kalemleri s ON s.id = k.kaynak_kalem_id
                             WHERE s.belge_id = ?1))
         ORDER BY d.tarih, d.id""", (bid,)))


def teklif_teslim(conn, kalem_ids):
    """Teklif kalemi id -> gerçekten teslim edilen (faturalanan) miktar: doğrudan fatura + sipariş üzerinden fatura."""
    if not kalem_ids:
        return {}
    ph = ",".join("?" * len(kalem_ids))
    out = {}
    for sql in (
        f"""SELECT k.kaynak_kalem_id, SUM(k.miktar) FROM belge_kalemleri k JOIN belgeler d ON d.id = k.belge_id
             WHERE k.kaynak_kalem_id IN ({ph}) AND d.tur LIKE '%fatura' GROUP BY k.kaynak_kalem_id""",
        f"""SELECT s.kaynak_kalem_id, SUM(k.miktar) FROM belge_kalemleri k JOIN belge_kalemleri s ON s.id = k.kaynak_kalem_id
              JOIN belgeler d ON d.id = k.belge_id
             WHERE s.kaynak_kalem_id IN ({ph}) AND d.tur LIKE '%fatura' GROUP BY s.kaynak_kalem_id"""):
        for kid, m in conn.execute(sql, list(kalem_ids)):
            out[kid] = out.get(kid, 0) + (m or 0)
    return out


def kaynak_durum_guncelle(conn, belge_id):
    """Sipariş ise teslim durumuna göre durumunu, teklif ise kabul durumunu günceller."""
    b = one(conn, "SELECT id, tur, durum FROM belgeler WHERE id=?", (belge_id,))
    if not b:
        return
    kalemler = rows(conn.execute("SELECT id, miktar FROM belge_kalemleri WHERE belge_id=?", (belge_id,)))
    aktarilan = teslim_miktarlari(conn, [k["id"] for k in kalemler])
    if b["tur"] in SIPARIS_TURLERI:
        if b["durum"] == "iptal":
            return
        toplam_aktarilan = sum(aktarilan.values())
        tamam = kalemler and all((aktarilan.get(k["id"], 0) + 1e-9) >= k["miktar"] for k in kalemler)
        durum = "tamamlandi" if tamam else ("kismi" if toplam_aktarilan > 0 else "acik")
        conn.execute("UPDATE belgeler SET durum=? WHERE id=?", (durum, belge_id))
    elif b["tur"] == "teklif" and sum(aktarilan.values()) > 0 and b["durum"] != "kabul":
        conn.execute("UPDATE belgeler SET durum='kabul' WHERE id=?", (belge_id,))


def bagli_kaynak_belgeler(conn, belge_id):
    return [r[0] for r in conn.execute("""
        SELECT DISTINCT kk.belge_id FROM belge_kalemleri k JOIN belge_kalemleri kk ON kk.id = k.kaynak_kalem_id
         WHERE k.belge_id = ?""", (belge_id,))]


def perakende_cari(conn):
    """Perakende satış fişlerinde müşteri seçilmezse kullanılan genel cari (yoksa oluşturulur)."""
    c = one(conn, "SELECT id FROM cariler WHERE unvan=?", (PERAKENDE_CARI,))
    if c:
        return c["id"]
    return conn.execute("INSERT INTO cariler (unvan, tip, notlar, olusturma) VALUES (?, 'musteri', ?, ?)",
                        (PERAKENDE_CARI, "Perakende satış fişlerinde müşteri seçilmediğinde kullanılır.", simdi())).lastrowid


def belge_kaydet(conn, body, bid=None):
    eski = one(conn, "SELECT * FROM belgeler WHERE id=?", (bid,)) if bid else None
    if bid and not eski:
        raise ApiError("Belge bulunamadı.", 404)
    tur = eski["tur"] if eski else body.get("tur")
    if tur not in BELGE_TURLERI:
        raise ApiError("Geçersiz belge türü.")
    if eski and tur == "teklif":
        bagli = teklif_bagli(conn, bid)
        if bagli:
            adlar = ", ".join(f"{BELGE_TURLERI[d['tur']]} {d['no']}" for d in bagli)
            raise ApiError(f"Bu teklif {adlar} belgesine çevrildi; teklif artık değiştirilemez. Değişikliği o belgede yapın.")
    if tur == "perakende_fatura" and (not eski or eski["cari_id"] == perakende_cari(conn)):
        body["cari_id"] = perakende_cari(conn)  # perakende fişte cari seçilmez, vade olmaz (eski carili fişler olduğu gibi kalır)
        body["vade_tarihi"] = None
    if not body.get("cari_id"):
        raise ApiError("Cari seçilmeli.")
    cari_id = int(body["cari_id"])
    if not one(conn, "SELECT id FROM cariler WHERE id=?", (cari_id,)):
        raise ApiError("Cari bulunamadı.")
    tarih = check_date(body.get("tarih"))
    if dt.date.fromisoformat(tarih) > dt.date.today() + dt.timedelta(days=366):
        raise ApiError("Belge tarihi bugünden bir yıldan fazla ileride. Yılı kontrol edin.")
    vade = check_date(body.get("vade_tarihi"), "Vade", zorunlu=False)
    kdv_dahil = 1 if body.get("kdv_dahil") else 0
    aciklama = (body.get("aciklama") or "").strip() or None

    durum = body.get("durum") or (eski["durum"] if eski else None)
    if tur == "teklif":
        durum = durum if durum in TEKLIF_DURUMLARI else "beklemede"
    elif tur in SIPARIS_TURLERI:
        durum = "iptal" if durum == "iptal" else "acik"  # gerçek durum aşağıda yeniden hesaplanır
    else:
        durum = None

    no = (body.get("no") or "").strip() or (eski["no"] if eski else yeni_no(conn, tur, tarih))
    cakisan = one(conn, "SELECT id FROM belgeler WHERE tur=? AND no=? AND id<>?", (tur, no, bid or 0))
    if cakisan:
        raise ApiError(f"{no} numaralı {BELGE_TURLERI[tur].lower()} zaten var.")

    girdi = [k for k in (body.get("kalemler") or []) if k.get("aciklama") or k.get("urun_id")]
    if not girdi:
        raise ApiError("En az bir kalem girilmeli.")
    hesaplanan = []
    ara = isk = kdv = genel = 0.0
    for k in girdi:
        h, brut_net, isk_net = kalem_hesapla(k, kdv_dahil)
        h["iptal_miktar"] = round(max(0.0, num(k.get("iptal_miktar"))), 4) if tur in SIPARIS_TURLERI else 0.0
        if h["miktar"] < 0 or (h["miktar"] == 0 and not h["iptal_miktar"] > 0):
            raise ApiError(f"Miktar sıfırdan büyük olmalı: {h['aciklama'] or 'kalem'}")
        if not h["aciklama"] and h["urun_id"]:
            u = one(conn, "SELECT ad FROM urunler WHERE id=?", (h["urun_id"],))
            h["aciklama"] = u["ad"] if u else None
        h["id"] = int(k["id"]) if k.get("id") not in (None, "") else None
        hesaplanan.append(h)
        ara += brut_net
        isk += isk_net
        kdv += h["kdv_tutari"]
        genel += h["toplam"]

    # Kaynak kalemlerden fazla aktarım olmasın (ör. 10 adetlik sipariş satırından 12 teslim edilemez)
    kaynak_ids = {h["kaynak_kalem_id"] for h in hesaplanan if h["kaynak_kalem_id"]}
    if kaynak_ids:
        ph = ",".join("?" * len(kaynak_ids))
        kaynaklar = {r["id"]: r for r in rows(conn.execute(
            f"""SELECT k.id, k.miktar, k.aciklama, d.tur AS belge_tur FROM belge_kalemleri k JOIN belgeler d ON d.id = k.belge_id
                 WHERE k.id IN ({ph})""", list(kaynak_ids)))}
        diger = {r[0]: r[1] for r in conn.execute(
            f"""SELECT k.kaynak_kalem_id, SUM(k.miktar + COALESCE(k.iptal_miktar, 0)) FROM belge_kalemleri k JOIN belgeler d ON d.id = k.belge_id
                 WHERE k.kaynak_kalem_id IN ({ph}) AND k.belge_id<>? AND COALESCE(d.durum, '') <> 'iptal' GROUP BY k.kaynak_kalem_id""",
            list(kaynak_ids) + [bid or 0])}
        bu = {}
        for h in hesaplanan:
            if h["kaynak_kalem_id"]:
                bu[h["kaynak_kalem_id"]] = bu.get(h["kaynak_kalem_id"], 0) + h["miktar"]
        for kid, m in bu.items():
            src = kaynaklar.get(kid)
            if not src or (eski and src["belge_tur"] == "teklif"):
                continue
            kalan = src["miktar"] - diger.get(kid, 0)
            if m > kalan + 1e-9:
                raise ApiError(f"'{src['aciklama']}' için kalan miktar {kalan:g}, {m:g} aktarılamaz.")

    # KDV tevkifatı (ör. 5/10): KDV'nin bu kısmını alıcı öder; cariye yansıyan tutar KDV dahil toplamdan düşer
    tev_oran = num(body.get("tevkifat_orani"))
    if tev_oran < 0 or tev_oran > 1:
        raise ApiError("Tevkifat oranı 0 ile 1 arasında olmalı (ör. 5/10 için 0,5).")
    tev_tutar = r2(kdv * tev_oran)
    alanlar = dict(cari_id=cari_id, tarih=tarih, vade_tarihi=vade, durum=durum, aciklama=aciklama, kdv_dahil=kdv_dahil,
                   no=no, ara_toplam=r2(ara), iskonto_toplam=r2(isk), kdv_toplam=r2(kdv), genel_toplam=r2(genel - tev_tutar),
                   tevkifat_orani=tev_oran, tevkifat_tutari=tev_tutar)
    if eski:
        conn.execute("UPDATE belgeler SET " + ", ".join(f"{k}=?" for k in alanlar) + " WHERE id=?",
                     list(alanlar.values()) + [bid])
    else:
        alanlar["tur"] = tur
        alanlar["kaynak_belge_id"] = int(body["kaynak_belge_id"]) if body.get("kaynak_belge_id") else None
        alanlar["olusturma"] = simdi()
        cur = conn.execute(f"INSERT INTO belgeler ({', '.join(alanlar)}) VALUES ({', '.join('?' * len(alanlar))})",
                           list(alanlar.values()))
        bid = cur.lastrowid

    # Kalemleri yerinde güncelle (id'ler korunur, sonraki belgelerin bağlantısı kopmaz)
    mevcut_ids = {r[0] for r in conn.execute("SELECT id FROM belge_kalemleri WHERE belge_id=?", (bid,))}
    # Siparişte miktar düşürülmez, satır silinmez: vazgeçilen ayrıca yazılır ki iz kalsın
    eski_kalem = {r["id"]: r for r in rows(conn.execute(
        "SELECT id, aciklama, miktar, COALESCE(iptal_miktar, 0) AS iptal FROM belge_kalemleri WHERE belge_id=?", (bid,)))} \
        if eski and tur in SIPARIS_TURLERI else {}
    kalan_ids = set()
    kolonlar = ["sira", "urun_id", "kaynak_kalem_id", "aciklama", "miktar", "birim", "birim_fiyat", "iskonto_orani",
                "kdv_orani", "kdv_dahil", "net_tutar", "kdv_tutari", "toplam", "birim2", "birim2_oran", "satir_notu", "iptal_miktar"]
    for sira, h in enumerate(hesaplanan, 1):
        h["sira"] = sira
        degerler = [h[c] for c in kolonlar]
        if h["id"] in mevcut_ids:
            ek = eski_kalem.get(h["id"])
            if ek and h["miktar"] + h["iptal_miktar"] < ek["miktar"] + ek["iptal"] - 1e-9:
                raise ApiError(f"Siparişte miktar düşürülemez ('{h['aciklama']}' {ek['miktar']:g} idi). Müşteri vazgeçtiyse sipariş "
                               "sayfasındaki \"↩ Vazgeçilen ürün\" düğmesini kullanın; böylece iz kalır.")
            if eski and h["id"] and h["miktar"] < teslim_miktarlari(conn, [h["id"]]).get(h["id"], 0) - 1e-9:
                raise ApiError(f"'{h['aciklama']}' için zaten {teslim_miktarlari(conn, [h['id']])[h['id']]:g} teslim/aktarım yapılmış; miktar bunun altına düşemez.")
            conn.execute("UPDATE belge_kalemleri SET " + ", ".join(f"{c}=?" for c in kolonlar) + " WHERE id=?",
                         degerler + [h["id"]])
            kalan_ids.add(h["id"])
        else:
            conn.execute(f"INSERT INTO belge_kalemleri (belge_id, {', '.join(kolonlar)}) VALUES (?, {', '.join('?' * len(kolonlar))})",
                         [bid] + degerler)
    silinecek = mevcut_ids - kalan_ids
    if silinecek and eski_kalem:
        ad = eski_kalem[next(iter(silinecek))]["aciklama"]
        raise ApiError(f"Siparişten satır silinemez ('{ad}'). Müşteri vazgeçtiyse sipariş sayfasındaki \"↩ Vazgeçilen ürün\" düğmesini kullanın.")
    if silinecek:
        aktarilmis = teslim_miktarlari(conn, silinecek)
        if any(v > 0 for v in aktarilmis.values()):
            raise ApiError("Teslim/aktarım yapılmış bir kalem silinemez. Önce ilgili faturayı düzenleyin.")
        conn.execute(f"DELETE FROM belge_kalemleri WHERE id IN ({','.join('?' * len(silinecek))})", list(silinecek))

    # Stok: yalnız faturalar etkiler
    conn.execute("DELETE FROM stok_hareketleri WHERE belge_id=?", (bid,))
    if tur in STOK_YONU:
        isaret = STOK_YONU[tur]
        for h in hesaplanan:
            if h["urun_id"]:
                conn.execute("INSERT INTO stok_hareketleri (urun_id, tarih, tur, miktar, belge_id, aciklama) VALUES (?,?,?,?,?,?)",
                             (h["urun_id"], tarih, "cikis" if isaret < 0 else "giris", isaret * h["miktar"], bid,
                              f"{BELGE_TURLERI[tur]} {no}"))

    if tur == "alis_fatura":
        for h in hesaplanan:
            if not h["urun_id"] or not h["miktar"] > 0 or not h["net_tutar"] > 0:
                continue
            u = one(conn, "SELECT birim FROM urunler WHERE id=?", (h["urun_id"],))
            if not u or (h["birim"] and u["birim"] and h["birim"] != u["birim"]):
                continue
            daha_yeni = one(conn, """SELECT 1 FROM belge_kalemleri k JOIN belgeler b ON b.id = k.belge_id
                                      WHERE k.urun_id=? AND b.tur='alis_fatura' AND b.id<>? AND b.tarih > ? LIMIT 1""",
                            (h["urun_id"], bid, tarih))
            if not daha_yeni:
                conn.execute("UPDATE urunler SET alis_fiyat=? WHERE id=?", (round(h["net_tutar"] / h["miktar"], 4), h["urun_id"]))

    kaynak_durum_guncelle(conn, bid)
    for kb in bagli_kaynak_belgeler(conn, bid):
        kaynak_durum_guncelle(conn, kb)
    return bid


# --------------------------------------------------------------------------- tarih sırasıyla kapatma (FIFO)
# Taner'in kuralı: tahsilat cariye işlenir, faturaya göre ayarlanmaz. Bir faturanın "açık kalanı", carinin tüm
# borç ve alacak hareketlerinin tarih sırasıyla birbirini kapatmasından çıkar: ödemeler en eski borçtan başlar.
def fifo_acik(conn):
    """{"belge": {belge_id: açık tutar}, "kalemler": {cari_id: [açık kalemler]}}. Kalem: tarih, vade, tutar, yon (+ cari borçlu / - biz borçluyuz)."""
    vadeler = {r[0]: r[1] for r in conn.execute("SELECT id, vade_tarihi FROM belgeler WHERE vade_tarihi IS NOT NULL")}
    fis_vade = {r[0]: r[1] for r in conn.execute("SELECT id, vade FROM cari_fisler WHERE vade IS NOT NULL")}
    sira = {"belge": 0, "fis": 1, "cek": 2, "hareket": 3}
    cariler = {}
    for r in rows(conn.execute("SELECT cari_id, tarih, kaynak, kaynak_id, aciklama, borc, alacak FROM v_cari_hareket WHERE cari_id IS NOT NULL")):
        cariler.setdefault(r["cari_id"], []).append(r)
    belge, kalemler = {}, {}
    for cid, lst in cariler.items():
        lst.sort(key=lambda r: (r["tarih"] or "", sira.get(r["kaynak"], 9), r["kaynak_id"]))
        art = [r for r in lst if (r["borc"] or 0) > 0.0049]
        eks = [r for r in lst if (r["alacak"] or 0) > 0.0049]
        P = sum(r["borc"] for r in art)
        N = sum(r["alacak"] for r in eks)
        acik_taraf, kapatan, yon, alan = (art, N, 1, "borc") if P > N + 0.0049 else (eks, P, -1, "alacak")
        if abs(P - N) <= 0.0049:
            acik_taraf = []
        kalan_kapatan = kapatan
        acik = []
        for r in acik_taraf:
            t = r[alan]
            dus = min(t, kalan_kapatan)
            kalan_kapatan -= dus
            a = round(t - dus, 2)
            if a > 0.0049:
                vade = {"belge": vadeler, "fis": fis_vade}.get(r["kaynak"], {}).get(r["kaynak_id"]) or r["tarih"]
                acik.append({"tarih": r["tarih"], "vade": vade, "tutar": a, "yon": yon, "kaynak": r["kaynak"],
                             "kaynak_id": r["kaynak_id"], "aciklama": r["aciklama"]})
                if r["kaynak"] == "belge":
                    belge[r["kaynak_id"]] = a
        kalemler[cid] = acik
    return {"belge": belge, "kalemler": kalemler}


def vadesi_gecenler(conn, fifo=None, yon=1):
    """Vadesi geçmiş açık kalanı olan cariler: toplam geciken tutar ve en eski gecikmenin gün sayısı."""
    fifo = fifo or fifo_acik(conn)
    bugun = dt.date.today()
    adlar = {r[0]: r[1] for r in conn.execute("SELECT id, unvan FROM cariler")}
    out = []
    for cid, lst in fifo["kalemler"].items():
        gec = [k for k in lst if k["yon"] == yon and k["vade"] and k["vade"] < bugun.isoformat()]
        if not gec:
            continue
        gun = max((bugun - dt.date.fromisoformat(k["vade"][:10])).days for k in gec)
        out.append({"cari_id": cid, "unvan": adlar.get(cid, ""), "tutar": r2(sum(k["tutar"] for k in gec)), "gun": gun,
                    "toplam_acik": r2(sum(k["tutar"] for k in lst if k["yon"] == yon))})
    out.sort(key=lambda x: (-x["gun"], -x["tutar"]))
    return out


@route("GET", r"/api/rapor/vadesi-gecen")
def api_vadesi_gecen(conn, q, body):
    return vadesi_gecenler(conn)


def belge_getir(conn, bid):
    b = one(conn, """SELECT b.*, c.unvan AS cari_unvan, c.adres AS cari_adres, c.telefon AS cari_telefon,
                            c.vergi_dairesi AS cari_vergi_dairesi, c.vergi_no AS cari_vergi_no,
                            kb.no AS kaynak_no, kb.tur AS kaynak_tur
                       FROM belgeler b JOIN cariler c ON c.id = b.cari_id
                       LEFT JOIN belgeler kb ON kb.id = b.kaynak_belge_id WHERE b.id=?""", (bid,))
    if not b:
        raise ApiError("Belge bulunamadı.", 404)
    kalemler = rows(conn.execute("""SELECT k.*, u.kod AS urun_kod, u.notlar AS urun_notu, u.foto_ek_id AS urun_foto FROM belge_kalemleri k
                                     LEFT JOIN urunler u ON u.id = k.urun_id WHERE k.belge_id=? ORDER BY k.sira, k.id""", (bid,)))
    aktarilan = teslim_miktarlari(conn, [k["id"] for k in kalemler])
    teklif = b["tur"] == "teklif"
    teslim = teklif_teslim(conn, [k["id"] for k in kalemler]) if teklif else {}
    for k in kalemler:
        k["aktarilan"] = round(aktarilan.get(k["id"], 0), 4)
        k["kalan"] = round(k["miktar"] - k["aktarilan"], 4)
        k["iptal_miktar"] = round(k.get("iptal_miktar") or 0, 4)
        if teklif:  # teklifte "aktarılan" siparişe / faturaya geçendir; gerçek teslimat ayrı sayılır
            k["kalan"] = max(0, k["kalan"])
            k["teslim"] = round(teslim.get(k["id"], 0), 4)
    b["kalemler"] = kalemler
    b["kilit"] = teklif_bagli(conn, bid) if teklif else []
    b["vazgecilenler"] = rows(conn.execute("SELECT * FROM siparis_vazgecme WHERE belge_id=? ORDER BY zaman, id", (bid,))) \
        if b["tur"] in SIPARIS_TURLERI else []
    # Bu belgeden türetilen belgeler (kalem bağlantısı ya da başlık bağlantısı üzerinden)
    b["turetilen"] = rows(conn.execute("""
        SELECT DISTINCT d.id, d.tur, d.no, d.tarih, d.genel_toplam
          FROM belgeler d
         WHERE d.kaynak_belge_id = ?1
            OR d.id IN (SELECT k.belge_id FROM belge_kalemleri k JOIN belge_kalemleri s ON s.id = k.kaynak_kalem_id
                         WHERE s.belge_id = ?1)
         ORDER BY d.tarih, d.id""", (bid,)))
    # Teslimat detayı: hangi kalemden hangi belgeyle ne kadar
    b["teslimatlar"] = rows(conn.execute("""
        SELECT k.kaynak_kalem_id, k.miktar, d.id AS belge_id, d.no, d.tur, d.tarih
          FROM belge_kalemleri k JOIN belgeler d ON d.id = k.belge_id
          JOIN belge_kalemleri s ON s.id = k.kaynak_kalem_id
         WHERE s.belge_id = ? AND COALESCE(d.durum, '') <> 'iptal' ORDER BY d.tarih, d.id""", (bid,)))
    if teklif:  # siparişten kesilen faturalar da teklifte görünsün (gerçek teslimat)
        b["teslimatlar"] += rows(conn.execute("""
            SELECT s.kaynak_kalem_id, k.miktar, d.id AS belge_id, d.no, d.tur, d.tarih, 1 AS dolayli
              FROM belge_kalemleri k JOIN belge_kalemleri s ON s.id = k.kaynak_kalem_id
              JOIN belge_kalemleri t ON t.id = s.kaynak_kalem_id JOIN belgeler d ON d.id = k.belge_id
             WHERE t.belge_id = ? AND d.tur LIKE '%fatura' ORDER BY d.tarih, d.id""", (bid,)))
    b["odemeler"] = belge_odemeleri(conn, bid)
    b["resmi"] = rows(conn.execute("""SELECT f.*, x.tutar AS pay, (SELECT COUNT(*) FROM resmi_bag y WHERE y.resmi_id = f.id) AS belge_sayisi
                                      FROM resmi_bag x JOIN resmi_faturalar f ON f.id = x.resmi_id WHERE x.belge_id=? ORDER BY f.tarih, f.id""", (bid,)))
    b["resmi_kesilen"] = r2(sum(x["pay"] for x in b["resmi"]))
    b["odenen"] = r2(sum(o["tutar"] for o in b["odemeler"] if o.get("sayilir", True)))
    # Bu faturadan yapılan iadeler faturanın açık tutarından düşer
    b["iade_toplam"] = r2(conn.execute("SELECT " + IADE_SQL.replace("b.id", "?"), (bid,)).fetchone()[0] or 0)
    if b["tur"] in FATURA_TURLERI:
        # Açık kalan tarih sırasıyla (FIFO) hesaplanır; "odenen" = bu faturanın kapanan kısmı
        b["bagli_odenen"] = b["odenen"]
        b["kalan"] = r2(fifo_acik(conn)["belge"].get(b["id"], 0))
        b["odenen"] = r2(max(0, b["genel_toplam"] - b["iade_toplam"] - b["kalan"]))
    else:
        b["kalan"] = r2(b["genel_toplam"] - b["odenen"] - b["iade_toplam"])
    return b


def belge_donustur(conn, bid, body):
    kaynak = belge_getir(conn, bid)
    hedef = body.get("hedef")
    if hedef not in DONUSUM.get(kaynak["tur"], []):
        raise ApiError("Bu belge bu türe dönüştürülemez.")
    if kaynak["tur"] in SIPARIS_TURLERI and kaynak["durum"] == "iptal":
        raise ApiError("Kapatılmış sipariş faturalanamaz. Önce siparişi yeniden açın.")
    secim = body.get("kalemler")  # [{kalem_id, miktar}] ; yoksa kalanların hepsi
    if secim is None:
        secim = [{"kalem_id": k["id"], "miktar": k["kalan"]} for k in kaynak["kalemler"]]
    secilen = {int(s["kalem_id"]): num(s.get("miktar")) for s in secim if num(s.get("miktar")) > 0}
    if not secilen:
        raise ApiError("Aktarılacak kalem yok. En az bir kaleme miktar girin.")
    kalemler = []
    for k in kaynak["kalemler"]:
        if k["id"] not in secilen:
            continue
        m = secilen[k["id"]]
        if m > k["kalan"] + 1e-9:
            raise ApiError(f"'{k['aciklama']}' için kalan miktar {k['kalan']:g}; {m:g} aktarılamaz.")
        kalemler.append({"urun_id": k["urun_id"], "kaynak_kalem_id": k["id"], "aciklama": k["aciklama"],
                         "miktar": m, "birim": k["birim"], "birim_fiyat": k["birim_fiyat"],
                         "iskonto_orani": k["iskonto_orani"], "kdv_orani": k["kdv_orani"],
                         "kdv_dahil": k.get("kdv_dahil") or 0, "birim2": k.get("birim2"), "birim2_oran": k.get("birim2_oran"),
                         "satir_notu": k.get("satir_notu")})
    tarih = check_date(body.get("tarih") or today())
    yeni = {"tur": hedef, "cari_id": kaynak["cari_id"], "tarih": tarih, "kdv_dahil": kaynak["kdv_dahil"],
            "aciklama": body.get("aciklama") or kaynak["aciklama"], "kaynak_belge_id": bid, "kalemler": kalemler,
            "no": body.get("no") or None, "vade_tarihi": body.get("vade_tarihi") or None,
            "tevkifat_orani": kaynak.get("tevkifat_orani") or 0}
    return belge_kaydet(conn, yeni)


ODEME_YONTEMLERI = {"nakit": "Nakit", "kart": "Kredi kartı", "havale": "Havale / EFT", "cek": "Çek", "senet": "Senet", "virman": "Virman"}
# Faturaya karşılık yapılan ödemeler: kasa/banka hareketi + çek/senet (karşılıksız/iade hariç) + cari virman
ODENEN_SQL = """(COALESCE((SELECT SUM(h.tutar) FROM hareketler h WHERE h.belge_id = b.id), 0)
               + COALESCE((SELECT SUM(k.tutar) FROM cekler k WHERE k.belge_id = b.id AND k.durum NOT IN ('karsiliksiz','iade')), 0)
               + COALESCE((SELECT SUM(f.tutar) FROM cari_fisler f WHERE f.belge_id = b.id), 0))"""
# Faturadan yapılan iade faturalarının toplamı (faturanın açık tutarından düşer)
IADE_SQL = """COALESCE((SELECT SUM(i.genel_toplam) FROM belgeler i
               WHERE i.kaynak_belge_id = b.id AND i.tur IN ('satis_iade','alis_iade')), 0)"""


def belge_odemeleri(conn, bid):
    tr_tarih = lambda d: ".".join(reversed(d.split("-"))) if d else ""
    out = []
    for h in rows(conn.execute("""SELECT h.*, hs.ad AS hesap_ad FROM hareketler h JOIN hesaplar hs ON hs.id = h.hesap_id
                                  WHERE h.belge_id=? ORDER BY h.tarih, h.id""", (bid,))):
        h.update(kaynak="hareket", yontem_ad=ODEME_YONTEMLERI.get(h.get("yontem") or "", "Kasa / banka"))
        out.append(h)
    for k in rows(conn.execute("SELECT * FROM cekler WHERE belge_id=? ORDER BY tarih, id", (bid,))):
        out.append({"kaynak": "cek", "id": k["id"], "tarih": k["tarih"], "olusturma": k.get("olusturma"), "tutar": k["tutar"], "yontem": k["tur"],
                    "yontem_ad": "Çek" if k["tur"] == "cek" else "Senet", "hesap_ad": "",
                    "aciklama": " · ".join(filter(None, [k["no"] and "No " + k["no"], k["banka"], "Vade " + tr_tarih(k["vade"])])),
                    "durum": k["durum"], "sayilir": k["durum"] not in ("karsiliksiz", "iade")})
    for f in rows(conn.execute("""SELECT f.*, c.unvan AS cari_unvan, hc.unvan AS hedef_unvan FROM cari_fisler f
                                  JOIN cariler c ON c.id = f.cari_id LEFT JOIN cariler hc ON hc.id = f.hedef_cari_id
                                  WHERE f.belge_id=? ORDER BY f.tarih, f.id""", (bid,))):
        out.append({"kaynak": "fis", "id": f["id"], "tarih": f["tarih"], "olusturma": f.get("olusturma"), "tutar": f["tutar"], "yontem": "virman", "yontem_ad": "Virman",
                    "hesap_ad": "", "aciklama": f"{f['cari_unvan']} → {f['hedef_unvan'] or ''}"})
    # Tarih, sonra giriş anı; aynı anda girilenler giriş sırasını korur (sıralama kararlı)
    return sorted(out, key=lambda o: (o["tarih"] or "", o.get("olusturma") or ""))


@route("POST", r"/api/belgeler/(\d+)/tahsilat")
def api_belge_tahsilat(conn, q, body, bid):
    """Faturaya karşılık bir ya da birden çok ödeme şekliyle tahsilat (satış) / ödeme (alış) kaydeder."""
    b = belge_getir(conn, int(bid))
    if b["tur"] not in FATURA_TURLERI:
        raise ApiError("Tahsilat yalnız faturalara yapılır.")
    satis = b["tur"] in SATIS_FATURALARI
    satirlar = body.get("odemeler") or []
    if not satirlar:
        raise ApiError("En az bir ödeme satırı girin.")
    varsayilan_tarih = check_date(body.get("tarih") or today())
    for i, s in enumerate(satirlar, 1):
        yontem = s.get("yontem")
        if yontem not in ODEME_YONTEMLERI:
            raise ApiError(f"{i}. satır: ödeme şekli seçin.")
        tutar = r2(num(s.get("tutar")))
        if tutar <= 0:
            raise ApiError(f"{i}. satır: tutar sıfırdan büyük olmalı.")
        tarih = check_date(s.get("tarih") or varsayilan_tarih)
        ek = (s.get("aciklama") or "").strip()
        aciklama = " · ".join(filter(None, [ODEME_YONTEMLERI[yontem], b["no"], ek]))
        if yontem in ("nakit", "kart", "havale"):
            hid = int(s.get("hesap_id") or 0)
            if not one(conn, "SELECT id FROM hesaplar WHERE id=?", (hid,)):
                raise ApiError(f"{i}. satır ({ODEME_YONTEMLERI[yontem]}): kasa / banka hesabı seçin.")
            conn.execute("""INSERT INTO hareketler (tarih, tur, hesap_id, cari_id, belge_id, tutar, yontem, aciklama, olusturma)
                            VALUES (?,?,?,?,?,?,?,?,?)""",
                         (tarih, "tahsilat" if satis else "odeme", hid, b["cari_id"], b["id"], tutar, yontem, aciklama, simdi()))
        elif yontem in ("cek", "senet"):
            vade = check_date(s.get("vade"), f"{i}. satır vade tarihi")
            conn.execute("""INSERT INTO cekler (tur, yon, cari_id, no, banka, tarih, vade, tutar, durum, aciklama, belge_id, olusturma)
                            VALUES (?,?,?,?,?,?,?,?,'portfoyde',?,?,?)""",
                         (yontem, "alinan" if satis else "verilen", b["cari_id"], (s.get("no") or "").strip() or None,
                          (s.get("banka") or "").strip() or None, tarih, vade, tutar, aciklama, b["id"], simdi()))
        else:  # virman
            hedef = int(s.get("hedef_cari_id") or 0)
            if not one(conn, "SELECT id FROM cariler WHERE id=?", (hedef,)) or hedef == b["cari_id"]:
                raise ApiError(f"{i}. satır (Virman): aktarılacak başka bir cari seçin.")
            # Satışta müşterinin borcu seçilen cariye geçer; alışta seçilen carinin alacağımız borcumuza mahsup edilir
            cari_id, hedef_id = (b["cari_id"], hedef) if satis else (hedef, b["cari_id"])
            if not ek:
                aciklama += " · " + virman_yazi(conn, "cariler", cari_id, hedef_id)
            conn.execute("""INSERT INTO cari_fisler (tarih, tur, cari_id, hedef_cari_id, tutar, aciklama, belge_id, olusturma)
                            VALUES (?,'virman',?,?,?,?,?,?)""", (tarih, cari_id, hedef_id, tutar, aciklama, b["id"], simdi()))
    return belge_getir(conn, b["id"])


@route("POST", r"/api/cari-tahsilat")
def api_cari_tahsilat(conn, q, body):
    """Cariden (faturasız) bir ya da birden çok ödeme şekliyle tahsilat / ödeme. Hepsi birlikte kaydedilir; biri hatalıysa hiçbiri kaydedilmez."""
    satis = body.get("tur") == "tahsilat"
    if body.get("tur") not in ("tahsilat", "odeme"):
        raise ApiError("İşlem türü geçersiz.")
    cari = int(body.get("cari_id") or 0)
    if not one(conn, "SELECT id FROM cariler WHERE id=?", (cari,)):
        raise ApiError("Cari seçin.")
    satirlar = body.get("odemeler") or []
    if not satirlar:
        raise ApiError("En az bir ödeme satırı girin.")
    tarih = check_date(body.get("tarih") or today())
    ek = (body.get("aciklama") or "").strip()
    sonuc = []
    for i, s in enumerate(satirlar, 1):
        yontem = s.get("yontem")
        if yontem not in ODEME_YONTEMLERI:
            raise ApiError(f"{i}. satır: ödeme şekli seçin.")
        tutar = r2(num(s.get("tutar")))
        if tutar <= 0:
            raise ApiError(f"{i}. satır: tutar sıfırdan büyük olmalı.")
        if yontem in ("nakit", "kart", "havale"):
            if not one(conn, "SELECT id FROM hesaplar WHERE id=?", (int(s.get("hesap_id") or 0),)):
                raise ApiError(f"{i}. satır ({ODEME_YONTEMLERI[yontem]}): kasa / banka hesabı seçin.")
            k = api_ekle(conn, {}, {"tur": "tahsilat" if satis else "odeme", "tarih": tarih, "cari_id": cari, "hesap_id": s.get("hesap_id"),
                                    "tutar": tutar, "yontem": yontem, "aciklama": ek}, "hareketler")
            kaynak = "hareket"
        elif yontem in ("cek", "senet"):
            k = api_ekle(conn, {}, {"tur": yontem, "yon": "alinan" if satis else "verilen", "cari_id": cari, "no": s.get("no"), "banka": s.get("banka"),
                                    "tarih": tarih, "vade": check_date(s.get("vade"), f"{i}. satır vade tarihi"), "tutar": tutar, "aciklama": ek}, "cekler")
            kaynak = "cek"
        else:  # virman: tahsilatta borcu diğer cari üstlenir; ödemede diğer carinin borcundan düşülür
            hedef = int(s.get("hedef_cari_id") or 0)
            if hedef == cari or not one(conn, "SELECT id FROM cariler WHERE id=?", (hedef,)):
                raise ApiError(f"{i}. satır (Virman): başka bir cari seçin.")
            alacakli, borclu = (cari, hedef) if satis else (hedef, cari)
            k = api_ekle(conn, {}, {"tur": "virman", "cari_id": alacakli, "hedef_cari_id": borclu, "tutar": tutar, "tarih": tarih, "vade": tarih, "aciklama": ek}, "cari_fisler")
            kaynak = "fis"
        sonuc.append({**k, "kaynak": kaynak, "yontem": yontem, "yontem_ad": ODEME_YONTEMLERI[yontem]})
    return {"kayitlar": sonuc}


@route("GET", r"/api/belgeler")
def api_belge_liste(conn, q, body):
    where, a = kosul(q, {"tur": ("b.tur IN (%s)", True), "cari_id": ("b.cari_id = ?", False),
                         "durum": ("b.durum IN (%s)", True), "bas": ("b.tarih >= ?", False), "bit": ("b.tarih <= ?", False)})
    lst = rows(conn.execute(f"""
        SELECT b.*, c.unvan AS cari_unvan,
               {ODENEN_SQL} AS odenen, {IADE_SQL} AS iade_toplam,
               COALESCE((SELECT ROUND(SUM(x.tutar), 2) FROM resmi_bag x WHERE x.belge_id = b.id), 0) AS resmi_kesilen
          FROM belgeler b JOIN cariler c ON c.id = b.cari_id {where}
         ORDER BY b.tarih DESC, b.id DESC""", a))
    acik = fifo_acik(conn)["belge"] if any(b["tur"] in FATURA_TURLERI for b in lst) else {}
    for b in lst:
        if b["tur"] in FATURA_TURLERI:
            b["kalan"] = r2(acik.get(b["id"], 0))
            b["odenen"] = r2(max(0, b["genel_toplam"] - (b["iade_toplam"] or 0) - b["kalan"]))
        else:
            b["kalan"] = r2(b["genel_toplam"] - b["odenen"] - (b["iade_toplam"] or 0))
    return lst


@route("GET", r"/api/belgeler/(\d+)")
def api_belge_getir(conn, q, body, bid):
    return belge_getir(conn, int(bid))


def carisiz_fis(conn, b):
    """Perakende Müşteri'ye yazılan fiş: parası fişle birlikte yaşar (düzenlenince değişir, silinince silinir)."""
    return b["tur"] == "perakende_fatura" and b["cari_id"] == perakende_cari(conn)


def perakende_iade(conn, b):
    """Perakende fişten alınan iade: geri verilen para iade belgesiyle birlikte yaşar."""
    return b["tur"] == "satis_iade" and b["cari_id"] == perakende_cari(conn)


def perakende_iade_odeme(conn, bid, hesap_id=None):
    """Perakende iadede müşteriye geri verilen parayı seçilen hesaptan çıkarır; iade düzenlenince tutarı eşitler."""
    b = one(conn, "SELECT * FROM belgeler WHERE id=?", (bid,))
    if not b or not perakende_iade(conn, b):
        return
    eski = one(conn, "SELECT * FROM hareketler WHERE belge_id=? ORDER BY id", (bid,))
    hesap_id = int(hesap_id or 0) or (eski and eski["hesap_id"])
    if not hesap_id:
        return
    hs = one(conn, "SELECT tur FROM hesaplar WHERE id=?", (hesap_id,))
    if not hs:
        raise ApiError("Paranın geri verildiği kasa / banka hesabı bulunamadı.")
    conn.execute("DELETE FROM hareketler WHERE belge_id=?", (bid,))
    if b["genel_toplam"] > 0:
        yontem = {"kasa": "nakit", "banka": "havale"}.get(hs["tur"], "kart")
        conn.execute("""INSERT INTO hareketler (tarih, tur, hesap_id, cari_id, belge_id, tutar, yontem, aciklama, olusturma)
                        VALUES (?,'odeme',?,?,?,?,?,?,?)""", (b["tarih"], hesap_id, b["cari_id"], bid, b["genel_toplam"], yontem,
                                                             f"Perakende iade · {b['no']}", simdi()))


@route("POST", r"/api/belgeler/(\d+)/iade-odeme")
def api_iade_odeme(conn, q, body, bid):
    b = belge_getir(conn, int(bid))
    if not perakende_iade(conn, b):
        raise ApiError("Bu işlem yalnız perakende iadede yapılır.")
    if not body.get("hesap_id"):
        raise ApiError("Para nereden geri verildi? Kasa ya da hesap seçin.")
    perakende_iade_odeme(conn, b["id"], body["hesap_id"])
    return belge_getir(conn, b["id"])


def perakende_odeme(conn, bid, odemeler):
    """Perakende fişin ödemesini fişe eşitler: ödeme zorunlu, toplamı fiş toplamına eşit olmalı."""
    b = belge_getir(conn, bid)
    if not carisiz_fis(conn, b):
        return
    toplam = b["genel_toplam"]
    sifir = next((k for k in b["kalemler"] if not (k["birim_fiyat"] or 0) > 0), None)
    if sifir:
        raise ApiError(f"'{sifir['aciklama']}' için fiyat yazın; perakende fişte fiyat sıfır olamaz.")
    if toplam <= 0:
        raise ApiError("Fiş toplamı sıfır olamaz.")
    eski = rows(conn.execute("SELECT * FROM hareketler WHERE belge_id=? ORDER BY id", (bid,)))
    diger = r2(sum(o["tutar"] for o in b["odemeler"] if o["kaynak"] != "hareket" and o.get("sayilir", True)))
    if odemeler is None:  # ödeme bilgisi gelmediyse eskisi, toplamı hâlâ tutuyorsa kalır
        odemeler = [{"yontem": h["yontem"], "hesap_id": h["hesap_id"], "tutar": h["tutar"]} for h in eski]
    temiz = []
    for o in odemeler:
        if o.get("yontem") not in ("nakit", "kart", "havale"):
            raise ApiError("Ödeme şeklini seçin: Nakit, Kart veya Havale.")
        tutar = r2(num(o.get("tutar")))
        if tutar <= 0:
            raise ApiError("Ödeme tutarı sıfırdan büyük olmalı.")
        temiz.append((o["yontem"], int(o.get("hesap_id") or 0), tutar))
    if toplam > 0 and not temiz and not diger:
        raise ApiError("Ödeme şeklini seçin: Nakit, Kart veya Havale.")
    odenen = r2(sum(t[2] for t in temiz) + diger)
    if abs(odenen - toplam) > 0.009:
        raise ApiError(f"Ödeme toplamı ({odenen:.2f} ₺) fiş toplamına ({toplam:.2f} ₺) eşit olmalı.")
    if sorted(temiz) == sorted((h["yontem"], h["hesap_id"], h["tutar"]) for h in eski) and all(h["tarih"] == b["tarih"] for h in eski):
        return
    conn.execute("DELETE FROM hareketler WHERE belge_id=?", (bid,))
    if temiz:
        api_belge_tahsilat(conn, {}, {"tarih": b["tarih"], "odemeler": [{"yontem": y, "hesap_id": h, "tutar": t} for y, h, t in temiz]}, str(bid))


@route("POST", r"/api/belgeler")
def api_belge_ekle(conn, q, body):
    if body.get("tur") == "satis_iade" and str(body.get("cari_id") or "") == str(perakende_cari(conn)) and not body.get("iade_hesap_id"):
        raise ApiError("Perakende iadesini satış fişinin içindeki \"İade al\" düğmesiyle yapın; paranın nereden verildiği orada seçilir.")
    bid = belge_kaydet(conn, body)
    perakende_odeme(conn, bid, body.get("odemeler"))
    perakende_iade_odeme(conn, bid, body.get("iade_hesap_id"))
    # Satış / alış faturasında peşin alınan / ödenen: aynı veritabanı işleminde; hata olursa fatura da kaydedilmez
    if body.get("pesinat") and body.get("tur") in ("satis_fatura", "alis_fatura"):
        api_belge_tahsilat(conn, {}, {"tarih": body.get("tarih"), "odemeler": body["pesinat"]}, str(bid))
    resmi_belgeyle(conn, bid, body)
    return belge_getir(conn, bid)


@route("PUT", r"/api/belgeler/(\d+)")
def api_belge_guncelle(conn, q, body, bid):
    bid = belge_kaydet(conn, body, int(bid))
    perakende_odeme(conn, bid, body.get("odemeler"))
    perakende_iade_odeme(conn, bid)
    resmi_belgeyle(conn, bid, body)
    return belge_getir(conn, bid)


def arsivle(conn, kaynak, kayit_tur, no, cari_unvan, tarih, tutar, veri, q):
    islem = "iptal" if q.get("islem") == "iptal" else "silme"
    conn.execute("""INSERT INTO silinenler (kaynak, kayit_tur, no, cari_unvan, tarih, tutar, islem, neden, veri, zaman)
                    VALUES (?,?,?,?,?,?,?,?,?,?)""",
                 (kaynak, kayit_tur, no, cari_unvan, tarih, tutar, islem, (q.get("neden") or "").strip() or None,
                  json.dumps(veri, ensure_ascii=False), simdi()))


@route("DELETE", r"/api/belgeler/(\d+)")
def api_belge_sil(conn, q, body, bid):
    """Belgeyi siler. Kopyası 'Silinenler' arşivinde saklanır."""
    bid = int(bid)
    b = belge_getir(conn, bid)
    if any(k["aktarilan"] > 0 for k in b["kalemler"]):
        raise ApiError("Bu belgeden başka belge (sipariş, fatura ya da iade) oluşturulmuş. Önce onları silin.")
    kaynaklar = bagli_kaynak_belgeler(conn, bid)
    if b["kaynak_belge_id"]:
        kaynaklar.append(b["kaynak_belge_id"])
    b["odeme_silindi"] = carisiz_fis(conn, b) or perakende_iade(conn, b)
    arsivle(conn, "belge", b["tur"], b["no"], b["cari_unvan"], b["tarih"], b["genel_toplam"], b, q)
    if b["odeme_silindi"]:  # perakende fişin parası da kasadan / POS'tan çıkar; geri alınınca yeniden yazılır
        conn.execute("DELETE FROM hareketler WHERE belge_id=?", (bid,))
    conn.execute("DELETE FROM belgeler WHERE id=?", (bid,))
    resmi_temizle(conn)
    for kb in set(kaynaklar):
        kaynak_durum_guncelle(conn, kb)
    return {"ok": True}


@route("GET", r"/api/silinenler")
def api_silinenler(conn, q, body):
    where, a = kosul(q, {"kaynak": ("kaynak = ?", False)})
    return rows(conn.execute(f"""SELECT id, kaynak, kayit_tur, no, cari_unvan, tarih, tutar, islem, neden, zaman
                                 FROM silinenler{where} ORDER BY zaman DESC, id DESC""", a))


@route("GET", r"/api/silinenler/(\d+)")
def api_silinen_getir(conn, q, body, sid):
    r = one(conn, "SELECT * FROM silinenler WHERE id=?", (int(sid),))
    if not r:
        raise ApiError("Kayıt bulunamadı.", 404)
    r["veri"] = json.loads(r["veri"])
    return r


@route("POST", r"/api/silinenler/(\d+)/geri-al")
def api_silinen_geri_al(conn, q, body, sid):
    r = api_silinen_getir(conn, q, body, sid)
    v = r["veri"]
    if r["islem"] == "cevirme":
        raise ApiError(f"Bu fiş {v.get('cevrilen_no')} faturasına çevrildi; geri alınırsa para ve stok iki kez işlenir. Değişikliği faturada yapın.")
    var = lambda tablo, i: bool(i) and one(conn, f"SELECT id FROM {tablo} WHERE id=?", (i,)) is not None
    if (v.get("cari_id") or r["kaynak"] != "hareket") and not var("cariler", v.get("cari_id")):  # gider, gelir ve hesap virmanında cari olmaz
        raise ApiError("Bu kaydın carisi artık yok; geri alınamaz.")
    sonuc = {"kaynak": r["kaynak"]}
    if r["kaynak"] == "belge":
        no = v["no"] if not one(conn, "SELECT id FROM belgeler WHERE tur=? AND no=?", (v["tur"], v["no"])) else None
        kalemler = []
        for k in v["kalemler"]:
            kalemler.append({c: k.get(c) for c in ("urun_id", "aciklama", "miktar", "birim", "birim_fiyat", "iskonto_orani",
                                                   "kdv_orani", "kdv_dahil", "iptal_miktar", "birim2", "birim2_oran", "satir_notu")})
            kalemler[-1]["urun_id"] = k["urun_id"] if var("urunler", k.get("urun_id")) else None
            kalemler[-1]["kaynak_kalem_id"] = k["kaynak_kalem_id"] if var("belge_kalemleri", k.get("kaynak_kalem_id")) else None
        yeni = {c: v.get(c) for c in ("tur", "cari_id", "tarih", "vade_tarihi", "aciklama", "kdv_dahil", "tevkifat_orani")}
        yeni.update(no=no, kalemler=kalemler,
                    kaynak_belge_id=v["kaynak_belge_id"] if var("belgeler", v.get("kaynak_belge_id")) else None)
        bid = belge_kaydet(conn, yeni)
        if v.get("durum") and v["tur"] == "teklif":
            conn.execute("UPDATE belgeler SET durum=? WHERE id=?", (v["durum"], bid))
        # Belgeye bağlı olan ve hâlâ boşta duran tahsilat/ödemeleri yeniden bağla
        tablo_adi = {"hareket": "hareketler", "cek": "cekler", "fis": "cari_fisler"}
        for o in v.get("odemeler", []):
            if v.get("odeme_silindi") and o.get("kaynak") == "hareket":
                if not var("hesaplar", o.get("hesap_id")):
                    raise ApiError("Fişin parasının girdiği kasa / banka hesabı artık yok; geri alınamaz.")
                conn.execute("""INSERT INTO hareketler (tarih, tur, hesap_id, cari_id, belge_id, tutar, yontem, aciklama, olusturma)
                                VALUES (?,?,?,?,?,?,?,?,?)""", (o["tarih"], o.get("tur") or "tahsilat", o["hesap_id"], v["cari_id"], bid, o["tutar"], o.get("yontem"),
                                                                        o.get("aciklama"), o.get("olusturma") or simdi()))
                continue
            conn.execute(f"UPDATE {tablo_adi.get(o.get('kaynak'), 'hareketler')} SET belge_id=? WHERE id=? AND belge_id IS NULL",
                         (bid, o["id"]))
        for f in v.get("resmi", []):  # resmî fatura işareti de geri gelir
            x = one(conn, "SELECT id FROM resmi_faturalar WHERE id=? AND olusturma=?", (f["id"], f.get("olusturma")))
            fid = x["id"] if x else conn.execute("INSERT INTO resmi_faturalar (no, tarih, tutar, olusturma) VALUES (?,?,?,?)",
                                                 (f["no"], f["tarih"], f["pay"], f.get("olusturma"))).lastrowid
            conn.execute("INSERT INTO resmi_bag VALUES (?,?,?)", (fid, bid, f["pay"]))
        if v.get("resmi_tamam"):
            conn.execute("UPDATE belgeler SET resmi_tamam=1 WHERE id=?", (bid,))
        sonuc["id"] = bid
    elif r["kaynak"] == "hareket":
        if v["tur"] in ("cek_tahsil", "cek_odeme"):
            raise ApiError("Çek/senet hareketi buradan geri alınamaz; Çek/Senet ekranını kullanın.")
        if not var("hesaplar", v.get("hesap_id")):
            raise ApiError("Bu hareketin kasa/banka hesabı artık yok.")
        d = {f: v.get(f) for f in CRUD["hareketler"]["fields"]}
        d["belge_id"] = v["belge_id"] if var("belgeler", v.get("belge_id")) else None
        d["hedef_hesap_id"] = v["hedef_hesap_id"] if var("hesaplar", v.get("hedef_hesap_id")) else None
        d = dogrula(conn, "hareketler", temizle("hareketler", d))
        d["olusturma"] = v.get("olusturma") or simdi()
        sonuc["id"] = conn.execute(f"INSERT INTO hareketler ({', '.join(d)}) VALUES ({', '.join('?' * len(d))})", list(d.values())).lastrowid
    elif r["kaynak"] in ("cari_fis", "cek"):
        tablo = "cari_fisler" if r["kaynak"] == "cari_fis" else "cekler"
        d = dogrula(conn, tablo, temizle(tablo, {f: v.get(f) for f in CRUD[tablo]["fields"]}))
        d["olusturma"] = v.get("olusturma") or simdi()
        sonuc["id"] = conn.execute(f"INSERT INTO {tablo} ({', '.join(d)}) VALUES ({', '.join('?' * len(d))})", list(d.values())).lastrowid
        if tablo == "cekler" and v.get("durum") != "portfoyde":
            sonuc["not"] = "Çek/senet portföye geri alındı; önceki işlemini (tahsil, ciro vb.) yeniden yapın."
    conn.execute("DELETE FROM silinenler WHERE id=?", (r["id"],))
    return sonuc


@route("POST", r"/api/belgeler/(\d+)/donustur")
def api_belge_donustur(conn, q, body, bid):
    yeni = belge_donustur(conn, int(bid), body)
    b = one(conn, "SELECT * FROM belgeler WHERE id=?", (yeni,))
    if perakende_iade(conn, b):
        if not body.get("iade_hesap_id"):
            raise ApiError("Para nereden geri verildi? Kasa ya da hesap seçin.")
        perakende_iade_odeme(conn, yeni, body["iade_hesap_id"])
    return belge_getir(conn, yeni)


@route("POST", r"/api/belgeler/(\d+)/durum")
def api_belge_durum(conn, q, body, bid):
    b = belge_getir(conn, int(bid))
    durum = body.get("durum")
    if b["tur"] == "teklif" and durum in TEKLIF_DURUMLARI:
        conn.execute("UPDATE belgeler SET durum=? WHERE id=?", (durum, b["id"]))
    elif b["tur"] in SIPARIS_TURLERI and durum in ("iptal", "ac"):
        conn.execute("UPDATE belgeler SET durum=? WHERE id=?", ("iptal" if durum == "iptal" else "acik", b["id"]))
        if durum == "ac":
            kaynak_durum_guncelle(conn, b["id"])
    else:
        raise ApiError("Geçersiz durum.")
    return belge_getir(conn, b["id"])


@route("POST", r"/api/belgeler/(\d+)/vazgec")
def api_belge_vazgec(conn, q, body, bid):
    """Siparişte vazgeçilen miktar: satır silinmez, geçerli miktar düşer, vazgeçilen ayrı tutulur ve izi kalır.
    kalemler: [{kalem_id, iptal}] — iptal o kalemde toplam vazgeçilen miktardır (düşürülürse geri alınmış olur)."""
    b = belge_getir(conn, int(bid))
    if b["tur"] not in SIPARIS_TURLERI:
        raise ApiError("Vazgeçilen ürün yalnız siparişte girilir.")
    if b["durum"] == "iptal":
        raise ApiError("Kapatılmış siparişte işlem yapılamaz. Önce siparişi yeniden açın.")
    istek = {int(x["kalem_id"]): num(x.get("iptal")) for x in (body.get("kalemler") or [])}
    degisen, kalemler = [], []
    for k in b["kalemler"]:
        k2 = dict(k)
        if k["id"] in istek:
            yeni, once = istek[k["id"]], k["iptal_miktar"]
            ilk = k["miktar"] + once
            if yeni < -1e-9 or yeni > ilk - k["aktarilan"] + 1e-9:
                raise ApiError(f"'{k['aciklama']}': vazgeçilen en çok {ilk - k['aktarilan']:g} olabilir. Teslim edilenden vazgeçilemez; onun için iade kullanılır.")
            if abs(yeni - once) > 1e-9:
                k2["miktar"], k2["iptal_miktar"] = round(ilk - yeni, 4), round(yeni, 4)
                degisen.append((k["id"], k["aciklama"], once, round(yeni, 4)))
        kalemler.append(k2)
    if not degisen:
        raise ApiError("Değişiklik yok.")
    if all(k["miktar"] <= 1e-9 for k in kalemler) and not any(k["aktarilan"] > 0 for k in b["kalemler"]):
        raise ApiError("Siparişin tamamından vazgeçiliyorsa \"Siparişi kapat\" düğmesini kullanın.")
    govde = {c: b.get(c) for c in ("cari_id", "tarih", "vade_tarihi", "aciklama", "kdv_dahil", "no", "durum", "tevkifat_orani")}
    govde["kalemler"] = kalemler
    belge_kaydet(conn, govde, b["id"])
    neden = (body.get("neden") or "").strip() or None
    for kid, ad, once, yeni in degisen:
        conn.execute("INSERT INTO siparis_vazgecme (belge_id, kalem_id, aciklama, eski, yeni, neden, zaman) VALUES (?,?,?,?,?,?,?)",
                     (b["id"], kid, ad, once, yeni, neden, simdi()))
    return belge_getir(conn, b["id"])


# --------------------------------------------------------------------------- özel uçlar

@route("GET", r"/api/cariler/(\d+)/ekstre")
def api_cari_ekstre(conn, q, body, cid):
    """Cari ekstresi. bas/bit: tarih aralığı (öncesi 'devir' olur). detay=1: fatura kalemleri ve fiş ayrıntıları."""
    cari = kayit_getir(conn, "cariler", int(cid))
    bas = check_date(q.get("bas"), "Başlangıç", zorunlu=False)
    bit = check_date(q.get("bit"), "Bitiş", zorunlu=False)
    tum = rows(conn.execute("SELECT * FROM v_cari_hareket WHERE cari_id=? ORDER BY tarih, kaynak, kaynak_id", (cari["id"],)))
    bakiye = devir = 0.0
    lst = []
    for r in tum:
        bakiye = r2(bakiye + r["borc"] - r["alacak"])
        r["bakiye"] = bakiye
        if bas and r["tarih"] < bas:
            devir = bakiye
        elif not (bit and r["tarih"] > bit):
            lst.append(r)
    if q.get("detay") == "1":
        for r in lst:
            if r["kaynak"] == "belge":
                r["belge"] = one(conn, "SELECT no, tur, vade_tarihi, ara_toplam, iskonto_toplam, kdv_toplam, genel_toplam, aciklama FROM belgeler WHERE id=?", (r["kaynak_id"],))
                r["kalemler"] = rows(conn.execute("""SELECT aciklama, miktar, birim, birim_fiyat, iskonto_orani, kdv_orani, kdv_dahil, toplam
                                                     FROM belge_kalemleri WHERE belge_id=? ORDER BY sira, id""", (r["kaynak_id"],)))
            elif r["kaynak"] == "hareket":
                r["detay"] = one(conn, """SELECT h.tur, h.aciklama, hs.ad AS hesap_ad, b.no AS belge_no FROM hareketler h
                                          JOIN hesaplar hs ON hs.id = h.hesap_id LEFT JOIN belgeler b ON b.id = h.belge_id
                                          WHERE h.id=?""", (r["kaynak_id"],))
            elif r["kaynak"] == "cek":
                r["detay"] = one(conn, "SELECT tur, no, banka, vade, durum FROM cekler WHERE id=?", (r["kaynak_id"],))
    return {"cari": cari, "hareketler": lst, "devir": devir, "bas": bas, "bit": bit,
            "toplam_borc": r2(sum(r["borc"] for r in lst)), "toplam_alacak": r2(sum(r["alacak"] for r in lst)),
            "son_bakiye": r2(devir + sum(r["borc"] - r["alacak"] for r in lst))}


@route("GET", r"/api/cariler/(\d+)/urun-rapor")
def api_cari_urun_rapor(conn, q, body, cid):
    """Bu cariyle hangi üründen ne kadar alınıp satıldı (iadeler düşülür). yon: satis | alis"""
    cari = kayit_getir(conn, "cariler", int(cid))
    alis = q.get("yon") == "alis"
    bas = check_date(q.get("bas"), "Başlangıç", zorunlu=False) or "0000-00-00"
    bit = check_date(q.get("bit"), "Bitiş", zorunlu=False) or "9999-99-99"
    turler, iade = (("alis_fatura",), "alis_iade") if alis else (("satis_fatura", "perakende_fatura"), "satis_iade")
    soru = ",".join("?" * (len(turler) + 1))
    d = {}
    for k in rows(conn.execute(f"""SELECT k.urun_id, COALESCE(u.ad, k.aciklama, '') AS ad, COALESCE(k.birim, '') AS birim, k.miktar, k.net_tutar, k.toplam, b.tur, b.tarih
                                     FROM belge_kalemleri k JOIN belgeler b ON b.id = k.belge_id LEFT JOIN urunler u ON u.id = k.urun_id
                                    WHERE b.cari_id = ? AND b.tur IN ({soru}) AND b.tarih BETWEEN ? AND ?""", (cari["id"], *turler, iade, bas, bit))):
        r = d.setdefault((k["urun_id"] or k["ad"], k["birim"]), {"urun_id": k["urun_id"], "ad": k["ad"], "birim": k["birim"], "miktar": 0.0, "iade": 0.0, "net": 0.0, "toplam": 0.0, "son": ""})
        i = -1 if k["tur"] == iade else 1
        r["miktar" if i > 0 else "iade"] += k["miktar"] or 0
        r["net"] += i * (k["net_tutar"] or 0)
        r["toplam"] += i * (k["toplam"] or 0)
        if i > 0:
            r["son"] = max(r["son"], k["tarih"])
    for r in d.values():
        r["miktar"], r["iade"], r["net"], r["toplam"] = round(r["miktar"], 4), round(r["iade"], 4), r2(r["net"]), r2(r["toplam"])
    return sorted(d.values(), key=lambda r: (-r["toplam"], tr_kucuk(r["ad"])))


@route("POST", r"/api/excel")
def api_excel(conn, q, body):
    """Ekrandaki listeyi .xlsx dosyasına çevirir: kolonlar [[başlık, 'sayi' | 'metin']], satirlar [[...]]"""
    kol, st = body.get("kolonlar"), body.get("satirlar")
    if not isinstance(kol, list) or not 0 < len(kol) <= 26 or not isinstance(st, list) or len(st) > 20000 \
            or any(not isinstance(k, list) or len(k) != 2 for k in kol) or any(not isinstance(x, list) or len(x) != len(kol) for x in st):
        raise ApiError("Liste Excel'e çevrilemedi.")
    tanim = [(str(b), 16 if t == "sayi" else max(12, min(46, max([len(str(b))] + [len(str(x[i] or "")) for x in st]) + 2)), 8 if t == "sayi" else 2, None)
             for i, (b, t) in enumerate(kol)]
    return {"veri": base64.b64encode(excel.yaz(tanim, st, [str(a) for a in body.get("aciklama") or []], 0, "Bilgi")).decode()}


@route("GET", r"/api/hesaplar/(\d+)/ekstre")
def api_hesap_ekstre(conn, q, body, hid):
    """Hesap dökümü; bas/bit verilirse dönem içi hareketler ve öncesi devir olarak."""
    hesap = kayit_getir(conn, "hesaplar", int(hid))
    bas = check_date(q.get("bas"), "Başlangıç", zorunlu=False)
    bit = check_date(q.get("bit"), "Bitiş", zorunlu=False)
    tum = rows(conn.execute("""SELECT v.*, c.unvan AS cari_unvan, h.yontem FROM v_hesap_hareket v
                               LEFT JOIN cariler c ON c.id = v.cari_id LEFT JOIN hareketler h ON h.id = v.hareket_id
                               WHERE v.hesap_id=? ORDER BY v.tarih, v.hareket_id""", (hesap["id"],)))
    bakiye = devir = r2(hesap["acilis_bakiye"])
    lst = []
    for r in tum:
        bakiye = r2(bakiye + r["giris"] - r["cikis"])
        r["bakiye"] = bakiye
        if bas and r["tarih"] < bas:
            devir = bakiye
        elif not (bit and r["tarih"] > bit):
            lst.append(r)
    return {"hesap": hesap, "hareketler": lst, "devir": devir, "bas": bas, "bit": bit,
            "toplam_giris": r2(sum(r["giris"] for r in lst)), "toplam_cikis": r2(sum(r["cikis"] for r in lst))}


@route("GET", r"/api/rapor/hesaplar")
def api_hesap_raporu(conn, q, body):
    """Kasa, banka, POS ve kredi kartı bazında dönem toplamları (ör. hangi POS'tan ne kadar çekildi)."""
    bas = check_date(q.get("bas"), "Başlangıç")
    bit = check_date(q.get("bit"), "Bitiş")
    out = []
    for h in liste(conn, "hesaplar", {}):
        r = conn.execute("""SELECT COALESCE(SUM(giris),0), COALESCE(SUM(cikis),0), COUNT(*) FROM v_hesap_hareket
                            WHERE hesap_id=? AND tarih BETWEEN ? AND ?""", (h["id"], bas, bit)).fetchone()
        out.append({**h, "giris": r2(r[0]), "cikis": r2(r[1]), "adet": r[2]})
    return {"bas": bas, "bit": bit, "hesaplar": out}


@route("POST", r"/api/cekler/toplu")
def api_cek_toplu(conn, q, body):
    """Çek / senet bordrosu: aynı cariye ait birden çok çek tek seferde (hepsi ya da hiçbiri) kaydedilir."""
    satirlar = body.get("cekler") or []
    if not satirlar:
        raise ApiError("Bordroda çek yok.")
    if len(satirlar) > 120:
        raise ApiError("Bir bordroda en çok 120 çek olabilir.")
    ortak = {k: body.get(k) for k in ("tur", "yon", "cari_id", "tarih", "banka", "aciklama", "kesideci", "cirolar")}
    sonuc = []
    for i, s_ in enumerate(satirlar, 1):
        veri = {**ortak, **{k: v for k, v in s_.items() if v not in (None, "")}}
        try:
            d = dogrula(conn, "cekler", temizle("cekler", veri))
        except ApiError as e:
            raise ApiError(f"{i}. çek: {e}")
        d["olusturma"] = simdi()
        cur = conn.execute(f"INSERT INTO cekler ({', '.join(d)}) VALUES ({', '.join('?' * len(d))})", list(d.values()))
        sonuc.append(kayit_getir(conn, "cekler", cur.lastrowid))
    return {"adet": len(sonuc), "toplam": r2(sum(c["tutar"] for c in sonuc)), "cekler": sonuc}


EK_DIR = os.path.join(DATA_DIR, "ekler")
EK_KAYNAKLAR = {"cek": "cekler", "belge": "belgeler", "hareket": "hareketler", "cari": "cariler", "fis": "cari_fisler", "cari_foto": "cariler", "urun_foto": "urunler"}
EK_UZANTI = {"image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/webp": ".webp", "image/heic": ".heic",
             "application/pdf": ".pdf", "text/plain": ".txt",
             "application/msword": ".doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
             "application/vnd.ms-excel": ".xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx"}
EK_AZAMI = 20 * 1024 * 1024  # 20 MB
EK_DOSYA_RX = re.compile(r"^[a-f0-9]{32}\.[a-z]{3,4}$")


@route("GET", r"/api/ekler")
def api_ek_liste(conn, q, body):
    if q.get("kaynak") not in EK_KAYNAKLAR:
        raise ApiError("Geçersiz kaynak.")
    return rows(conn.execute("SELECT id, kaynak, kaynak_id, ad, mime, boyut, aciklama, olusturma FROM ekler WHERE kaynak=? AND kaynak_id=? ORDER BY id",
                             (q["kaynak"], int(q.get("kaynak_id") or 0))))


@route("POST", r"/api/ekler")
def api_ek_ekle(conn, q, body):
    """Görsel / evrak yükleme. Dosya base64 olarak gelir, veri/ekler klasörüne rastgele adla yazılır."""
    kaynak = body.get("kaynak")
    if kaynak not in EK_KAYNAKLAR:
        raise ApiError("Geçersiz kaynak.")
    kid = int(body.get("kaynak_id") or 0)
    if not one(conn, f"SELECT id FROM {EK_KAYNAKLAR[kaynak]} WHERE id=?", (kid,)):
        raise ApiError("Evrakın ekleneceği kayıt bulunamadı.", 404)
    mime = (body.get("mime") or "").lower()
    if mime not in EK_UZANTI:
        raise ApiError("Bu dosya türü yüklenemez. Resim (JPG, PNG…), PDF, Word, Excel ya da metin dosyası yükleyin.")
    try:
        veri = base64.b64decode(body.get("veri") or "", validate=True)
    except (ValueError, TypeError):
        raise ApiError("Dosya okunamadı.")
    if not veri:
        raise ApiError("Dosya boş.")
    if len(veri) > EK_AZAMI:
        raise ApiError("Dosya 20 MB'tan büyük olamaz.")
    os.makedirs(EK_DIR, exist_ok=True)
    dosya = uuid.uuid4().hex + EK_UZANTI[mime]
    with open(os.path.join(EK_DIR, dosya), "wb") as f:
        f.write(veri)
    ad = os.path.basename(str(body.get("ad") or "evrak"))[:150]
    cur = conn.execute("INSERT INTO ekler (kaynak, kaynak_id, ad, dosya, mime, boyut, aciklama, olusturma) VALUES (?,?,?,?,?,?,?,?)",
                       (kaynak, kid, ad, dosya, mime, len(veri), (body.get("aciklama") or "").strip()[:200] or None, simdi()))
    return one(conn, "SELECT id, kaynak, kaynak_id, ad, mime, boyut, aciklama, olusturma FROM ekler WHERE id=?", (cur.lastrowid,))


@route("DELETE", r"/api/ekler/(\d+)")
def api_ek_sil(conn, q, body, eid):
    e = one(conn, "SELECT * FROM ekler WHERE id=?", (int(eid),))
    if not e:
        raise ApiError("Evrak bulunamadı.", 404)
    conn.execute("DELETE FROM ekler WHERE id=?", (e["id"],))
    yol = os.path.join(EK_DIR, e["dosya"])
    if EK_DOSYA_RX.match(e["dosya"]) and os.path.isfile(yol):
        os.remove(yol)
    return {"ok": True}


@route("POST", r"/api/cekler/(\d+)/islem")
def api_cek_islem(conn, q, body, kid):
    cek = kayit_getir(conn, "cekler", int(kid))
    islem = body.get("islem")
    tarih = check_date(body.get("tarih") or today())
    ad = "çek" if cek["tur"] == "cek" else "senet"
    if islem == "geri_al":
        conn.execute("DELETE FROM hareketler WHERE cek_id=?", (cek["id"],))
        conn.execute("UPDATE cekler SET durum='portfoyde', islem_tarihi=NULL, ciro_cari_id=NULL, hesap_id=NULL WHERE id=?",
                     (cek["id"],))
        return kayit_getir(conn, "cekler", cek["id"])
    # Bankaya tahsile gönderilmiş çek ("tahsilde") yalnız tahsil edilir ya da karşılıksız çıkar; diğer işlemler portföydekine yapılır
    if not (cek["durum"] == "portfoyde" or (cek["durum"] == "tahsilde" and islem in ("tahsil", "karsiliksiz"))):
        raise ApiError("Bu çek/senet zaten işlem görmüş. Önce 'Geri al' yapın.")
    if islem == "tahsile_gonder":
        if cek["yon"] != "alinan":
            raise ApiError("Yalnız alınan çek/senet bankaya tahsile gönderilir.")
        if not body.get("hesap_id"):
            raise ApiError("Banka hesabı seçilmeli.")
        conn.execute("UPDATE cekler SET durum='tahsilde', islem_tarihi=?, hesap_id=? WHERE id=?", (tarih, int(body["hesap_id"]), cek["id"]))
    elif islem in ("tahsil", "ode"):
        if (islem == "tahsil") != (cek["yon"] == "alinan"):
            raise ApiError("Alınan çek tahsil edilir, verilen çek ödenir.")
        if not body.get("hesap_id"):
            raise ApiError("Hesap seçilmeli.")
        hid = int(body["hesap_id"])
        conn.execute("INSERT INTO hareketler (tarih, tur, hesap_id, cek_id, tutar, aciklama) VALUES (?,?,?,?,?,?)",
                     (tarih, "cek_tahsil" if islem == "tahsil" else "cek_odeme", hid, cek["id"], cek["tutar"],
                      f"{ad.capitalize()} {'tahsili' if islem == 'tahsil' else 'ödemesi'} {cek['no'] or ''}".strip()))
        conn.execute("UPDATE cekler SET durum=?, islem_tarihi=?, hesap_id=? WHERE id=?",
                     ("tahsil_edildi" if islem == "tahsil" else "odendi", tarih, hid, cek["id"]))
    elif islem == "ciro":
        if cek["yon"] != "alinan":
            raise ApiError("Yalnız alınan çek/senet ciro edilebilir.")
        if not body.get("ciro_cari_id"):
            raise ApiError("Ciro edilecek cari seçilmeli.")
        conn.execute("UPDATE cekler SET durum='ciro_edildi', islem_tarihi=?, ciro_cari_id=? WHERE id=?",
                     (tarih, int(body["ciro_cari_id"]), cek["id"]))
    elif islem == "karsiliksiz":
        if cek["yon"] != "alinan":
            raise ApiError("Yalnız alınan çek/senet karşılıksız işaretlenebilir.")
        conn.execute("UPDATE cekler SET durum='karsiliksiz', islem_tarihi=? WHERE id=?", (tarih, cek["id"]))
    elif islem == "iade":
        conn.execute("UPDATE cekler SET durum='iade', islem_tarihi=? WHERE id=?", (tarih, cek["id"]))
    else:
        raise ApiError("Geçersiz işlem.")
    return kayit_getir(conn, "cekler", cek["id"])


@route("GET", r"/api/ayarlar")
def api_ayarlar(conn, q, body):
    a = {r["anahtar"]: r["deger"] for r in conn.execute("SELECT * FROM ayarlar WHERE anahtar NOT LIKE '\\_%' ESCAPE '\\'")}
    if a.get("smtp_sifre"):
        a["smtp_sifre"] = SIFRE_MASKE  # şifre tarayıcıya hiç gönderilmez
    a["smtp_hazir"] = bool(a.get("smtp_sunucu") and a.get("smtp_kullanici"))
    return a


def ayarlar_tam(conn):
    return {r["anahtar"]: r["deger"] for r in conn.execute("SELECT * FROM ayarlar")}


@route("PUT", r"/api/ayarlar")
def api_ayarlar_kaydet(conn, q, body):
    # Yazdırma seçenekleri "yazdir_" ile başlayan serbest anahtarlardır (şablonlar ve metinleri)
    for k in [k for k in body if re.match(r"^yazdir_[a-z0-9_]{1,40}$", k)]:
        conn.execute("INSERT INTO ayarlar VALUES (?, ?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger",
                     (k, str(body[k]) if body[k] is not None else ""))
    for k in ("firma_logo", "firma_imza"):  # küçültülmüş görsel (data URL); boş = kaldırıldı
        v = body.get(k)
        if v and (not isinstance(v, str) or len(v) > 2_000_000 or not re.fullmatch(r"data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+", v)):
            raise ApiError("Görsel kaydedilemedi. Daha küçük bir JPG ya da PNG deneyin.")
    if body.get("firma_ibanlar"):
        try:
            lst = json.loads(body["firma_ibanlar"])
            lst = [{"banka": str(x.get("banka") or "").strip()[:80], "iban": str(x.get("iban") or "").strip()[:50]} for x in lst if isinstance(x, dict)]
        except (ValueError, TypeError):
            raise ApiError("IBAN listesi okunamadı.")
        lst = [x for x in lst if x["iban"]]
        if len(lst) > 10:
            raise ApiError("En çok 10 IBAN yazılabilir.")
        body["firma_ibanlar"] = json.dumps(lst, ensure_ascii=False)
        body["firma_iban"], body["firma_banka"] = (lst[0]["iban"], lst[0]["banka"]) if lst else ("", "")
    for k in AYAR_ANAHTARLARI:
        if k in body:
            if k == "smtp_sifre" and body[k] == SIFRE_MASKE:
                continue  # değiştirilmedi
            if k == "smtp_sifre" and body[k]:
                body[k] = str(body[k]).replace(" ", "")  # Gmail uygulama şifresi boşluklu gösterilir
            conn.execute("INSERT INTO ayarlar VALUES (?, ?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger",
                         (k, (str(body[k]).strip() if body[k] is not None else "")))
    return api_ayarlar(conn, q, body)


@route("GET", r"/api/kategoriler")
def api_kategoriler(conn, q, body):
    varsayilan = {"gider": ["Kira", "Elektrik", "Su", "Doğalgaz", "İnternet/Telefon", "Personel maaşı", "SGK", "Vergi",
                            "Yakıt", "Nakliye", "Yemek", "Kırtasiye", "Bakım/Onarım", "Banka masrafı", "Muhasebeci", "Diğer"],
                  "gelir": ["Faiz geliri", "Kira geliri", "Hizmet geliri", "Diğer"]}
    tanim = [r[0] for r in conn.execute("SELECT ad FROM gider_tanimlari WHERE aktif = 1 ORDER BY ad COLLATE NOCASE")]
    varsayilan["gider"] = tanim + [k for k in varsayilan["gider"] if k not in tanim]  # tanımlanan giderler listenin başında
    for tur in ("gider", "gelir"):
        for r in conn.execute("SELECT DISTINCT kategori FROM hareketler WHERE tur=? AND kategori IS NOT NULL", (tur,)):
            if r[0] not in varsayilan[tur]:
                varsayilan[tur].append(r[0])
    return varsayilan


# --------------------------------------------------------------------------- raporlar

def ay_ekle(tarih, n):
    y, m = tarih.year, tarih.month + n
    while m <= 0:
        m += 12
        y -= 1
    while m > 12:
        m -= 12
        y += 1
    return dt.date(y, m, 1)


@route("GET", r"/api/rapor/ozet")
def api_ozet(conn, q, body):
    bugun = dt.date.today()
    ay_bas = bugun.replace(day=1).isoformat()
    hesaplar = liste(conn, "hesaplar", {})
    cari = rows(conn.execute("SELECT cari_id, ROUND(SUM(borc)-SUM(alacak),2) AS b FROM v_cari_hareket GROUP BY cari_id"))
    tek = lambda sql, a=(): conn.execute(sql, a).fetchone()[0] or 0
    aylik = []
    for i in range(5, -1, -1):
        bas = ay_ekle(bugun.replace(day=1), -i)
        bit = ay_ekle(bas, 1)
        a = (bas.isoformat(), bit.isoformat())
        aylik.append({
            "ay": bas.isoformat()[:7],
            "satis": r2(tek("SELECT SUM(genel_toplam) FROM belgeler WHERE tur IN ('satis_fatura','perakende_fatura') AND tarih>=? AND tarih<?", a)),
            "alis": r2(tek("SELECT SUM(genel_toplam) FROM belgeler WHERE tur='alis_fatura' AND tarih>=? AND tarih<?", a)),
            "gider": r2(tek("SELECT SUM(tutar) FROM hareketler WHERE tur='gider' AND tarih>=? AND tarih<?", a)),
        })
    fifo = fifo_acik(conn)
    geciken = vadesi_gecenler(conn, fifo, 1)
    # Varlıklar / borçlar (Bizim Hesap'taki gibi tek bakış)
    hes_t = lambda tur: r2(sum(h["bakiye"] for h in hesaplar if h["aktif"] and h["tur"] == tur))
    kart_borc = r2(-sum(h["bakiye"] for h in hesaplar if h["aktif"] and h["tur"] == "kredi_karti" and h["bakiye"] < 0))
    _, mal = maliyet_hesapla(conn)
    stok_deger = r2(sum(max(u["stok"], 0) * (mal.get(u["id"], {}).get("ort_maliyet") or 0) for u in liste(conn, "urunler", {})))
    cek_al = r2(tek("SELECT SUM(tutar) FROM cekler WHERE yon='alinan' AND durum IN ('portfoyde','tahsilde')"))
    cek_ver = r2(tek("SELECT SUM(tutar) FROM cekler WHERE yon='verilen' AND durum='portfoyde'"))
    kredi_borc = r2(tek("SELECT SUM(tutar) FROM kredi_taksitleri WHERE odeme_tarihi IS NULL"))
    hakedis_uret(conn)
    pb = [r[0] for r in conn.execute(f"SELECT {PERSONEL_BAKIYE} FROM personeller p")]
    personel_borc = r2(sum(b for b in pb if b > 0))
    personel_avans = r2(-sum(b for b in pb if b < 0))
    alacak_t = r2(sum(c["b"] for c in cari if c["b"] > 0))
    borc_t = r2(-sum(c["b"] for c in cari if c["b"] < 0))
    varliklar = [{"ad": "Kasa", "tutar": hes_t("kasa"), "git": "#/kasa"}, {"ad": "Banka", "tutar": hes_t("banka"), "git": "#/kasa"},
                 {"ad": "POS", "tutar": hes_t("pos"), "git": "#/kasa"}, {"ad": "Stok (ortalama maliyetle)", "tutar": stok_deger, "git": "#/raporlar?r=stok"},
                 {"ad": "Müşteri alacakları (açık hesap)", "tutar": alacak_t, "git": "#/cariler?f=alacak"},
                 {"ad": "Portföydeki çek / senet", "tutar": cek_al, "git": "#/cekler?yon=alinan"},
                 {"ad": "Personel avansları", "tutar": personel_avans, "git": "#/personel"}]
    borclar = [{"ad": "Tedarikçi borçları (açık hesap)", "tutar": borc_t, "git": "#/cariler?f=borc"},
               {"ad": "Verilen çek / senet", "tutar": cek_ver, "git": "#/cekler?yon=verilen"},
               {"ad": "Kredi kartı", "tutar": kart_borc, "git": "#/kasa"}, {"ad": "Krediler (kalan taksitler)", "tutar": kredi_borc, "git": "#/krediler"},
               {"ad": "Personele borç (ödenmemiş maaş)", "tutar": personel_borc, "git": "#/personel"}]
    kritik = [u for u in liste(conn, "urunler", {}) if u["aktif"] and u["kritik_stok"] and u["stok"] <= u["kritik_stok"]]
    cekler = rows(conn.execute("""SELECT k.*, c.unvan AS cari_unvan FROM cekler k JOIN cariler c ON c.id=k.cari_id
                                  WHERE k.durum IN ('portfoyde','tahsilde') AND k.vade <= ? ORDER BY k.vade""",
                               ((bugun + dt.timedelta(days=30)).isoformat(),)))
    return {
        "hesaplar": hesaplar,
        "nakit_toplam": r2(sum(h["bakiye"] for h in hesaplar if h["aktif"])),
        "alacak_toplam": r2(sum(c["b"] for c in cari if c["b"] > 0)),
        "borc_toplam": r2(-sum(c["b"] for c in cari if c["b"] < 0)),
        "ay_satis": r2(tek("""SELECT SUM(CASE WHEN b.tur='satis_iade' THEN -k.net_tutar ELSE k.net_tutar END) FROM belge_kalemleri k JOIN belgeler b ON b.id=k.belge_id
                               WHERE b.tur IN ('satis_fatura','perakende_fatura','satis_iade') AND b.tarih>=? AND b.tarih<=?""", (ay_bas, bugun.isoformat()))),
        "ay_alis": r2(tek("SELECT SUM(genel_toplam) FROM belgeler WHERE tur='alis_fatura' AND tarih>=?", (ay_bas,))),
        "ay_tahsilat": r2(tek("SELECT SUM(tutar) FROM hareketler WHERE tur='tahsilat' AND tarih>=?", (ay_bas,))),
        "ay_gider": r2(tek("SELECT SUM(tutar) FROM hareketler WHERE tur='gider' AND tarih>=?", (ay_bas,))),
        "bekleyen_teklif": tek("SELECT COUNT(*) FROM belgeler WHERE tur='teklif' AND durum='beklemede'"),
        "acik_siparis": tek("SELECT COUNT(*) FROM belgeler WHERE tur IN ('satis_siparis','alis_siparis') AND durum IN ('acik','kismi')"),
        "aylik": aylik,
        "geciken_faturalar": geciken[:10], "vadesi_gecen": geciken[:12], "vadesi_gecen_sayi": len(geciken),
        "vadesi_gecen_toplam": r2(sum(g["tutar"] for g in geciken)),
        "varliklar": varliklar, "borclar": borclar,
        "varlik_toplam": r2(sum(v["tutar"] for v in varliklar if v["tutar"] > 0)), "borc_toplam2": r2(sum(v["tutar"] for v in borclar if v["tutar"] > 0)),
        "kritik_stok": kritik[:10],
        "yaklasan_cekler": cekler[:10],
    }


FINANS_ONBELLEK = {"kur": [0.0, None], "haber": [0.0, None]}
FINANS_KILIT = threading.Lock()


def _finans_getir(url, sure=6):
    import urllib.request
    istek = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (OnMuhasebe)"})
    with urllib.request.urlopen(istek, timeout=sure) as r:
        return r.read()


def _tr_sayi(x):
    """'50,3856' / '6.277,16' / '%-0,12' -> float"""
    try:
        return float(str(x).replace("%", "").replace(".", "").replace(",", ".").strip())
    except ValueError:
        return None


def _kurlari_getir():
    kurlar = []
    d = json.loads(_finans_getir("https://finans.truncgil.com/today.json"))
    for kod, ad, anahtar in (("USD", "Dolar", "USD"), ("EUR", "Euro", "EUR"), ("GBP", "Sterlin", "GBP"), ("ALTIN", "Gram altın", "gram-altin")):
        k = d.get(anahtar) or {}
        if k:
            kurlar.append({"kod": kod, "ad": ad, "alis": _tr_sayi(k.get("Alış")), "satis": _tr_sayi(k.get("Satış")), "degisim": _tr_sayi(k.get("Değişim"))})
    try:
        b = json.loads(_finans_getir("https://api.binance.com/api/v3/ticker/24hr?symbol=BTCTRY"))
        kurlar.insert(3, {"kod": "BTC", "ad": "Bitcoin", "alis": float(b["bidPrice"]), "satis": float(b["askPrice"]), "degisim": float(b["priceChangePercent"])})
    except Exception:
        try:
            g = json.loads(_finans_getir("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=try&include_24hr_change=true"))["bitcoin"]
            kurlar.insert(3, {"kod": "BTC", "ad": "Bitcoin", "alis": g["try"], "satis": g["try"], "degisim": g.get("try_24h_change")})
        except Exception:
            pass
    return {"kurlar": kurlar, "guncelleme": d.get("Update_Date")}


def _haberleri_getir():
    import xml.etree.ElementTree as ET
    kok = ET.fromstring(_finans_getir("https://www.bloomberght.com/rss"))
    return [re.sub(r"\s+", " ", (i.findtext("title") or "")).strip() for i in kok.iter("item")][:15]


@route("GET", r"/api/finans")
def api_finans(conn, q, body):
    """Sağ üstteki bant için döviz / altın / bitcoin kurları ve ekonomi başlıkları. İnternet yoksa son bilinen değerler döner."""
    import time
    simdi = time.time()
    with FINANS_KILIT:
        for anahtar, omur, fn in (("kur", 60, _kurlari_getir), ("haber", 900, _haberleri_getir)):
            zaman, deger = FINANS_ONBELLEK[anahtar]
            if simdi - zaman > omur:
                try:
                    FINANS_ONBELLEK[anahtar] = [simdi, fn()]
                except Exception:
                    FINANS_ONBELLEK[anahtar] = [simdi - omur + 20, deger]  # 20 sn sonra yeniden dene
        kur, haber = FINANS_ONBELLEK["kur"][1], FINANS_ONBELLEK["haber"][1]
    return {"kurlar": (kur or {}).get("kurlar", []), "guncelleme": (kur or {}).get("guncelleme"), "haberler": haber or [],
            "kaynak": "finans.truncgil.com · Binance · Bloomberg HT"}


@route("GET", r"/api/rapor/takvim")
def api_takvim(conn, q, body):
    """Bugün, gecikmiş ve önümüzdeki günlerde vadesi gelen çek/senet, fatura ve hatırlatmalar."""
    bugun = dt.date.today().isoformat()
    bit = (dt.date.today() + dt.timedelta(days=int(q.get("gun") or 30))).isoformat()
    ogeler = []

    def ekle(tarih, tur, baslik, cari, tutar, yon, git, detay="", cari_id=None):
        ogeler.append({"tarih": tarih, "tur": tur, "baslik": baslik, "cari_unvan": cari, "cari_id": cari_id, "tutar": tutar, "yon": yon,
                       "git": git, "detay": detay, "gecikmis": tarih < bugun, "bugun": tarih == bugun})

    for k in rows(conn.execute("""SELECT k.*, c.unvan FROM cekler k JOIN cariler c ON c.id = k.cari_id
                                  WHERE k.durum IN ('portfoyde','tahsilde') AND k.vade <= ? ORDER BY k.vade""", (bit,))):
        ad = "Çek" if k["tur"] == "cek" else "Senet"
        alinan = k["yon"] == "alinan"
        ekle(k["vade"], "cek", f"{ad} {'tahsil edilecek' if alinan else 'ödenecek'}", k["unvan"], k["tutar"],
             "giris" if alinan else "cikis", f"#/cekler?yon={k['yon']}",
             " · ".join(filter(None, [k["no"] and "No " + k["no"], k["banka"]])), k["cari_id"])
    try:
        hakedis_uret(conn)
        for p in rows(conn.execute(f"SELECT p.*, {PERSONEL_BAKIYE} AS bakiye FROM personeller p WHERE p.cikis_tarihi IS NULL AND p.maas > 0")):
            gunler = []
            d0 = dt.date.today()
            for ek_ay in (0, 1):
                y, m = d0.year + (d0.month + ek_ay - 1) // 12, (d0.month + ek_ay - 1) % 12 + 1
                g = dt.date(y, m, min(int(p["maas_gunu"] or 1), ay_gun(y, m))).isoformat()
                if bugun <= g <= bit:
                    gunler.append(g)
            for g in gunler[:1]:
                ekle(g, "maas", "Maaş günü", p["ad"], r2(max(p["bakiye"], 0) + kist_maas(p, int(g[:4]), int(g[5:7]))) if g > bugun else r2(max(p["bakiye"], 0)),
                     "cikis", f"#/personel/{p['id']}", p["gorev"] or "")
            if p["bakiye"] > 0.009 and not gunler:
                pass
    except sqlite3.Error:
        pass
    for t in rows(conn.execute("""SELECT t.*, k.ad, k.banka FROM kredi_taksitleri t JOIN krediler k ON k.id = t.kredi_id
                                  WHERE t.odeme_tarihi IS NULL AND t.vade <= ? ORDER BY t.vade""", (bit,))):
        ekle(t["vade"], "kredi", f"Kredi taksiti ({t['sira']}. taksit)", t["ad"], t["tutar"], "cikis", "#/krediler", t["banka"] or "")
    for b in api_belge_liste(conn, {"tur": "satis_fatura,alis_fatura"}, {}):
        if b["kalan"] > 0.009 and b["vade_tarihi"] and b["vade_tarihi"] <= bit:
            satis = b["tur"] == "satis_fatura"
            ekle(b["vade_tarihi"], "fatura", f"Fatura {'tahsilatı' if satis else 'ödemesi'} ({b['no']})", b["cari_unvan"],
                 b["kalan"], "giris" if satis else "cikis", f"#/belge/{b['id']}", "", b["cari_id"])
    for t in rows(conn.execute("""SELECT t.*, c.unvan FROM hatirlatmalar t LEFT JOIN cariler c ON c.id = t.cari_id
                                  WHERE COALESCE(t.tamamlandi, 0) = 0 AND t.tarih <= ?""", (bit,))):
        ekle(t["tarih"], "hatirlatma", t["baslik"], t["unvan"], None, None, f"hatirlatma:{t['id']}", t["aciklama"] or "", t["cari_id"])
    ogeler.sort(key=lambda o: (o["tarih"], o["tur"]))
    toplam = lambda secim, yon: r2(sum(o["tutar"] or 0 for o in ogeler if secim(o) and o["yon"] == yon))
    simdi_mi = lambda o: o["bugun"] or o["gecikmis"]
    sonra_mi = lambda o: not simdi_mi(o)
    return {"bugun": bugun, "ogeler": ogeler,
            "bugun_giris": toplam(simdi_mi, "giris"), "bugun_cikis": toplam(simdi_mi, "cikis"),
            "yaklasan_giris": toplam(sonra_mi, "giris"), "yaklasan_cikis": toplam(sonra_mi, "cikis")}


HAREKET_ADI = {"tahsilat": "Tahsilat", "odeme": "Ödeme", "gelir": "Gelir", "gider": "Gider", "virman": "Virman",
               "cek_tahsil": "Çek tahsili", "cek_odeme": "Çek ödemesi", "kredi_taksit": "Kredi taksiti", "kredi_giris": "Kredi girişi"}
FIS_ADI = {"borc": "Borç fişi", "alacak": "Alacak fişi", "virman": "Cari virman"}


@route("GET", r"/api/urun-fiyatlari")
def api_urun_fiyatlari(conn, q, body):
    """Bir ürünün faturalardaki geçmiş fiyatları: bu cariye ve diğer carilere (KDV hariç, iskonto sonrası birim fiyat)."""
    uid = int(q.get("urun_id") or 0)
    cid = int(q.get("cari_id") or 0)
    turlar = ("alis_fatura",) if q.get("yon") == "alis" else SATIS_FATURALARI
    tur_kosul = "b.tur IN (" + ",".join(f"'{t}'" for t in turlar) + ")"  # sabit tür adları (kullanıcı girdisi değil)
    haric = int(q.get("haric_belge") or 0)
    sql = """SELECT b.id AS belge_id, b.no, b.tarih, c.id AS cari_id, c.unvan, k.miktar, k.birim, k.birim_fiyat, k.kdv_dahil,
                    k.iskonto_orani, k.kdv_orani, ROUND(k.net_tutar / k.miktar, 4) AS net_fiyat
               FROM belge_kalemleri k JOIN belgeler b ON b.id = k.belge_id JOIN cariler c ON c.id = b.cari_id
              WHERE k.urun_id = ? AND """ + tur_kosul + """ AND k.miktar > 0 AND b.id <> ? AND c.id {} ?
              ORDER BY b.tarih DESC, b.id DESC LIMIT 12"""
    bu = rows(conn.execute(sql.format("="), (uid, haric, cid)))
    diger = rows(conn.execute(sql.format("<>"), (uid, haric, cid)))
    # Özet birim birim: farklı birimdeki satışlar (ör. Adet ile m³) birbirine karışmasın
    birimli = rows(conn.execute("""SELECT COALESCE(k.birim, '') AS birim, COUNT(*) AS adet, AVG(k.net_tutar / k.miktar) AS ort,
                                          MIN(k.net_tutar / k.miktar) AS en_az, MAX(k.net_tutar / k.miktar) AS en_cok
                                     FROM belge_kalemleri k JOIN belgeler b ON b.id = k.belge_id
                                    WHERE k.urun_id = ? AND """ + tur_kosul + """ AND k.miktar > 0 AND b.id <> ? GROUP BY COALESCE(k.birim, '')""",
                                 (uid, haric)))
    ozet = {r["birim"]: {k: (r2(v) if isinstance(v, float) else v) for k, v in r.items() if k != "birim"} for r in birimli}
    # Tipik fiyat = ortanca (medyan): 50 kez 100'den, 2 kez 1000'den satılmışsa tipik fiyat 100 kalır
    fiyatlar = {}
    for birim, f in conn.execute("""SELECT COALESCE(k.birim, ''), k.net_tutar / k.miktar FROM belge_kalemleri k JOIN belgeler b ON b.id = k.belge_id
                                    WHERE k.urun_id = ? AND """ + tur_kosul + """ AND k.miktar > 0 AND b.id <> ?""", (uid, haric)):
        fiyatlar.setdefault(birim, []).append(f)
    for birim, lst in fiyatlar.items():
        lst.sort()
        n = len(lst)
        ozet[birim]["orta"] = r2(lst[n // 2] if n % 2 else (lst[n // 2 - 1] + lst[n // 2]) / 2)
    return {"bu_cari": bu, "diger": diger, "ozet": ozet}


@route("GET", r"/api/rapor/son-islemler")
def api_son_islemler(conn, q, body):
    """Son girilen kayıtlar (en yeni üstte); her birinde kayda giden kısayol."""
    n = min(int(q.get("limit") or 15), 100)
    out = []

    def al(sql):
        # Her sorguda 1. sütun id, 2. sütun olusturma (birleştirmelerde ad çakışmasın diye sırayla sıralanır)
        return rows(conn.execute(sql + " ORDER BY 2 DESC, 1 DESC LIMIT ?", (n,)))

    for b in al("SELECT b.id, b.olusturma, b.tur, b.no, b.genel_toplam, c.unvan FROM belgeler b JOIN cariler c ON c.id = b.cari_id"):
        out.append({"zaman": b["olusturma"], "tur": BELGE_TURLERI[b["tur"]], "aciklama": b["no"], "cari": b["unvan"],
                    "tutar": b["genel_toplam"], "git": f"#/belge/{b['id']}", "ikon": "fis"})
    for h in al("""SELECT h.id, h.olusturma, h.tur, h.tutar, h.kategori, h.aciklama, c.unvan FROM hareketler h
                   LEFT JOIN cariler c ON c.id = h.cari_id"""):
        out.append({"zaman": h["olusturma"], "tur": HAREKET_ADI.get(h["tur"], h["tur"]),
                    "aciklama": " · ".join(filter(None, [h["kategori"], h["aciklama"]])), "cari": h["unvan"], "tutar": h["tutar"],
                    "git": "#/cekler" if h["tur"].startswith("cek_") else f"hareket:{h['id']}",
                    "ikon": "tahsilat" if h["tur"] in ("tahsilat", "gelir", "cek_tahsil") else "odeme"})
    for k in al("SELECT k.id, k.olusturma, k.tur, k.yon, k.no, k.tutar, c.unvan FROM cekler k JOIN cariler c ON c.id = k.cari_id"):
        out.append({"zaman": k["olusturma"], "tur": f"{'Alınan' if k['yon'] == 'alinan' else 'Verilen'} {'çek' if k['tur'] == 'cek' else 'senet'}",
                    "aciklama": " · ".join(filter(None, [k["no"] and "No " + k["no"]])), "cari": k["unvan"], "tutar": k["tutar"],
                    "git": f"#/cekler?yon={k['yon']}", "ikon": "cek"})
    for f in al("SELECT f.id, f.olusturma, f.tur, f.tutar, f.aciklama, c.unvan FROM cari_fisler f JOIN cariler c ON c.id = f.cari_id"):
        out.append({"zaman": f["olusturma"], "tur": FIS_ADI.get(f["tur"], "Fiş"), "aciklama": f["aciklama"] or "", "cari": f["unvan"],
                    "tutar": f["tutar"], "git": f"fis:{f['id']}", "ikon": "virman" if f["tur"] == "virman" else "fis"})
    for c in al("SELECT id, olusturma, unvan FROM cariler"):
        out.append({"zaman": c["olusturma"], "tur": "Yeni cari", "aciklama": "", "cari": c["unvan"], "tutar": None, "git": f"#/cari/{c['id']}", "ikon": "kisiler"})
    for u in al("SELECT id, olusturma, ad FROM urunler"):
        out.append({"zaman": u["olusturma"], "tur": "Yeni ürün", "aciklama": u["ad"], "tutar": None, "git": f"#/urun/{u['id']}", "ikon": "stok"})
    for s in al("SELECT s.id, s.olusturma, s.urun_id, s.miktar, u.ad FROM stok_hareketleri s JOIN urunler u ON u.id = s.urun_id WHERE s.belge_id IS NULL"):
        out.append({"zaman": s["olusturma"], "tur": "Stok hareketi", "aciklama": f"{s['ad']} ({s['miktar']:+g})", "tutar": None,
                    "git": f"#/urun/{s['urun_id']}", "ikon": "stok"})
    for t in al("SELECT id, olusturma, baslik, tarih FROM hatirlatmalar"):
        out.append({"zaman": t["olusturma"], "tur": "Hatırlatma", "aciklama": t["baslik"], "tutar": None, "git": f"hatirlatma:{t['id']}", "ikon": "takvim"})
    for s in rows(conn.execute("SELECT id, zaman, islem, kaynak, kayit_tur, no, cari_unvan, tutar FROM silinenler ORDER BY zaman DESC LIMIT ?", (n,))):
        out.append({"zaman": s["zaman"], "tur": "Silindi",
                    "aciklama": " · ".join(filter(None, [BELGE_TURLERI.get(s["kayit_tur"]) or HAREKET_ADI.get(s["kayit_tur"]) or FIS_ADI.get(s["kayit_tur"]), s["no"]])),
                    "cari": s["cari_unvan"],
                    "tutar": s["tutar"], "git": "#/silinenler", "ikon": "sil"})
    out = [o for o in out if o["zaman"]]
    out.sort(key=lambda o: o["zaman"], reverse=True)
    return out[:n]


# --------------------------------------------------------------------------- ortalama maliyet
# Hareketli ağırlıklı ortalama: her alışta depodaki malın ortalaması yeniden hesaplanır, satış ortalamayı değiştirmez.
# Fiyat: alış faturasındaki KDV hariç, iskonto düşülmüş birim fiyat. Hesap her istekte baştan yapılır (eski rakam takılı kalmaz).
# Alış yoksa ürün kartındaki alış fiyatı kullanılır; o da yoksa maliyet "bilinmiyor" (None) olur.
MALIYET_SIRA = {"alis_fatura": 0, "satis_iade": 1, "elle": 1, "alis_iade": 2, "satis_fatura": 3, "perakende_fatura": 3}


def maliyet_hesapla(conn):
    kart = {r["id"]: (r["alis_fiyat"] or 0) for r in rows(conn.execute("SELECT id, alis_fiyat FROM urunler"))}
    olaylar = []
    for k in rows(conn.execute("""SELECT k.id, k.urun_id, k.miktar, k.net_tutar, k.kaynak_kalem_id, b.tur, b.tarih, b.id AS belge_id
                                    FROM belge_kalemleri k JOIN belgeler b ON b.id = k.belge_id
                                   WHERE k.urun_id IS NOT NULL AND k.miktar > 0
                                     AND b.tur IN ('alis_fatura','alis_iade','satis_fatura','perakende_fatura','satis_iade')""")):
        olaylar.append((k["urun_id"], k["tarih"], MALIYET_SIRA[k["tur"]], k["belge_id"], k["id"], k))
    for h in rows(conn.execute("SELECT id, urun_id, tarih, miktar, birim_maliyet FROM stok_hareketleri WHERE belge_id IS NULL")):
        olaylar.append((h["urun_id"], h["tarih"], MALIYET_SIRA["elle"], 0, h["id"], {"tur": "elle", "miktar": h["miktar"], "maliyet": h["birim_maliyet"]}))
    olaylar.sort(key=lambda o: o[:5])
    kalem_birim = {}   # satış / iade kalemi id -> birim maliyet (None: bilinmiyor)
    durum = {}         # urun_id -> [miktar, ortalama (None: bilinmiyor), son alış fiyatı, son alış tarihi]
    for uid, tarih, _, _, _, k in olaylar:
        d = durum.setdefault(uid, [0.0, None, None, None])
        q, ort = d[0], d[1]
        yedek = ort if ort is not None else (kart.get(uid) or None)
        tur = k["tur"]
        if tur == "alis_fatura":
            fiyat = k["net_tutar"] / k["miktar"]
            if q <= 1e-9 or ort is None:
                d[1] = fiyat
            else:
                d[1] = (q * ort + k["net_tutar"]) / (q + k["miktar"])
            d[0] = q + k["miktar"]
            d[2], d[3] = fiyat, tarih
        elif tur == "alis_iade":
            d[0] = q - k["miktar"]
            if ort is None:
                d[1] = k["net_tutar"] / k["miktar"]
        elif tur in ("satis_fatura", "perakende_fatura"):
            kalem_birim[k["id"]] = yedek
            d[0] = q - k["miktar"]
            if ort is None and yedek:
                d[1] = yedek
        elif tur == "satis_iade":
            birim = kalem_birim.get(k["kaynak_kalem_id"]) or yedek
            kalem_birim[k["id"]] = birim
            if birim:
                d[1] = birim if (q <= 1e-9 or ort is None) else (q * ort + k["miktar"] * birim) / (q + k["miktar"])
            d[0] = q + k["miktar"]
        else:  # elle giriş / çıkış / sayım: ortalamayı değiştirmez
            d[0] = q + k["miktar"]
            if k["maliyet"] and k["miktar"] > 0:  # açılış stoğu kendi maliyetiyle girer (kart fiyatı sonradan değişse de aynı kalır)
                d[1] = k["maliyet"] if (q <= 1e-9 or ort is None) else (q * ort + k["miktar"] * k["maliyet"]) / (q + k["miktar"])
            elif ort is None and yedek:
                d[1] = yedek
    urun = {}
    for uid, d in durum.items():
        urun[uid] = {"ort_maliyet": round(d[1], 4) if d[1] is not None else None, "son_alis": round(d[2], 4) if d[2] is not None else None,
                     "son_alis_tarih": d[3]}
    for uid, f in kart.items():
        if uid not in urun:
            urun[uid] = {"ort_maliyet": round(f, 4) if f else None, "son_alis": None, "son_alis_tarih": None}
    return kalem_birim, urun


# --------------------------------------------------------------------------- personel
# Hesap mantığı: hak ediş (maaş) + prim personeli alacaklandırır; ödeme + avans + kesinti düşer.
# Maaş hak edişi her ay maaş gününde kendiliğinden yazılır (takip başladığı aydan itibaren; giriş/çıkış ayında gün oranıyla).
# Ödeme ve avans kasadan / bankadan "gider" olarak çıkar (kâr raporunda Personel giderleri).
PH_ISARET = {"hakedis": 1, "prim": 1, "odeme": -1, "avans": -1, "kesinti": -1}
PH_ADI = {"hakedis": "Maaş hak edişi", "prim": "Prim / mesai", "odeme": "Maaş ödemesi", "avans": "Avans", "kesinti": "Kesinti"}
PERSONEL_BAKIYE = "COALESCE((SELECT ROUND(SUM(CASE WHEN x.tur IN ('hakedis','prim') THEN x.tutar ELSE -x.tutar END), 2) FROM personel_hareketleri x WHERE x.personel_id = p.id), 0)"


def ay_gun(y, m):
    return (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).day


def kist_maas(p, y, m):
    """Ay içinde çalışılan gün oranıyla maaş (30 gün esası). Giriş / çıkış ayında kısmi, diğer aylarda tam."""
    maas = p["maas"] or 0
    son = ay_gun(y, m)
    bas_gun, bit_gun = 1, son
    if p["giris_tarihi"] and p["giris_tarihi"][:7] == f"{y}-{m:02d}":
        bas_gun = int(p["giris_tarihi"][8:10])
    if p["cikis_tarihi"] and p["cikis_tarihi"][:7] == f"{y}-{m:02d}":
        bit_gun = int(p["cikis_tarihi"][8:10])
    if bas_gun == 1 and bit_gun == son:
        return r2(maas)
    gun = max(0, min(30, bit_gun) - bas_gun + 1) if bit_gun < son else max(0, 30 - bas_gun + 1)
    return r2(maas * gun / 30)


def hakedis_uret(conn):
    """Eksik aylık maaş hak edişlerini yazar. Maaş günü gelmemiş ay yazılmaz; çıkış ayında çıkış gününe kadar yazılır."""
    bugun = dt.date.today()
    for p in rows(conn.execute("SELECT * FROM personeller")):
        if not (p["maas"] or 0) > 0:
            continue
        bas = max(filter(None, [p["takip_baslangic"], (p["giris_tarihi"] or "")[:7]]), default=bugun.isoformat()[:7])
        y, m = int(bas[:4]), int(bas[5:7])
        cikis = p["cikis_tarihi"]
        while (y, m) <= (bugun.year, bugun.month):
            donem = f"{y}-{m:02d}"
            if cikis and donem > cikis[:7]:
                break
            gun = min(int(p["maas_gunu"] or 1), ay_gun(y, m))
            tarih = f"{donem}-{gun:02d}"
            if cikis and cikis[:7] == donem:
                tarih = min(tarih, cikis) if tarih <= cikis else cikis
            if tarih <= bugun.isoformat() and not one(conn, "SELECT id FROM personel_hareketleri WHERE personel_id=? AND tur='hakedis' AND donem=?", (p["id"], donem)):
                tutar = kist_maas(p, y, m)
                if tutar > 0:
                    conn.execute("INSERT INTO personel_hareketleri (personel_id, tarih, tur, tutar, donem, aciklama, olusturma) VALUES (?,?,?,?,?,?,?)",
                                 (p["id"], tarih, "hakedis", tutar, donem, f"{AY_ADLARI[m - 1]} {y} maaşı" + (" (kıst)" if tutar < r2(p["maas"]) else ""), simdi()))
            m += 1
            if m > 12:
                y, m = y + 1, 1


AY_ADLARI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]


def personel_getir(conn, pid):
    p = one(conn, f"SELECT p.*, {PERSONEL_BAKIYE} AS bakiye FROM personeller p WHERE p.id=?", (pid,))
    if not p:
        raise ApiError("Personel bulunamadı.", 404)
    p["hareketler"] = rows(conn.execute("""SELECT x.*, h.ad AS hesap_ad FROM personel_hareketleri x LEFT JOIN hesaplar h ON h.id = x.hesap_id
                                           WHERE x.personel_id=? ORDER BY x.tarih DESC, x.id DESC""", (pid,)))
    return p


PERSONEL_ALAN = ("ad", "gorev", "telefon", "tc", "iban", "adres", "giris_tarihi", "maas", "maas_gunu", "sigortali", "notlar")


def personel_temizle(body):
    d = {}
    for k in PERSONEL_ALAN:
        v = body.get(k)
        if k in ("maas",):
            d[k] = r2(num(v))
        elif k in ("maas_gunu",):
            d[k] = max(1, min(28, int(num(v) or 1)))
        elif k == "sigortali":
            d[k] = 1 if v in (1, "1", True, "true", "on") else 0
        elif k == "giris_tarihi":
            d[k] = check_date(v, "İşe giriş tarihi", zorunlu=False)
        else:
            d[k] = (str(v).strip() or None) if v not in (None, "") else None
    if not d["ad"]:
        raise ApiError("Personelin adını yazın.")
    return d


@route("GET", r"/api/personel")
def api_personel_liste(conn, q, body):
    hakedis_uret(conn)
    return rows(conn.execute(f"SELECT p.*, {PERSONEL_BAKIYE} AS bakiye FROM personeller p ORDER BY (p.cikis_tarihi IS NOT NULL), p.ad"))


@route("GET", r"/api/personel/(\d+)")
def api_personel(conn, q, body, pid):
    hakedis_uret(conn)
    return personel_getir(conn, int(pid))


@route("POST", r"/api/personel")
def api_personel_ekle(conn, q, body):
    d = personel_temizle(body)
    d["takip_baslangic"] = today()[:7]  # geçmiş aylar için maaş yazılmaz; devreden bakiye "açılış" olarak girilebilir
    d["olusturma"] = simdi()
    cur = conn.execute(f"INSERT INTO personeller ({', '.join(d)}) VALUES ({', '.join('?' * len(d))})", list(d.values()))
    pid = cur.lastrowid
    acilis = r2(num(body.get("acilis")))
    if acilis:
        conn.execute("INSERT INTO personel_hareketleri (personel_id, tarih, tur, tutar, aciklama, olusturma) VALUES (?,?,?,?,?,?)",
                     (pid, today(), "prim" if acilis > 0 else "kesinti", abs(acilis), "Devreden bakiye (programa geçiş)", simdi()))
    hakedis_uret(conn)
    return personel_getir(conn, pid)


@route("PUT", r"/api/personel/(\d+)")
def api_personel_duzenle(conn, q, body, pid):
    personel_getir(conn, int(pid))
    d = personel_temizle(body)
    conn.execute("UPDATE personeller SET " + ", ".join(f"{k}=?" for k in d) + " WHERE id=?", list(d.values()) + [int(pid)])
    return personel_getir(conn, int(pid))


@route("DELETE", r"/api/personel/(\d+)")
def api_personel_sil(conn, q, body, pid):
    p = personel_getir(conn, int(pid))
    if any(x["tur"] in ("odeme", "avans") for x in p["hareketler"]):
        raise ApiError("Ödeme ya da avans kaydı olan personel silinemez. İşten çıkış yapın; kayıtları korunur.")
    conn.execute("DELETE FROM personeller WHERE id=?", (p["id"],))
    return {"ok": True}


def personel_islem_yaz(conn, pid, tur, tarih, tutar, hesap_id=None, aciklama=None, donem=None):
    p = personel_getir(conn, pid)
    if tur not in PH_ISARET:
        raise ApiError("Geçersiz işlem.")
    tutar = r2(num(tutar))
    if tutar <= 0:
        raise ApiError("Tutar sıfırdan büyük olmalı.")
    tarih = check_date(tarih or today())
    hareket_id = None
    if tur in ("odeme", "avans"):
        if not hesap_id or not one(conn, "SELECT id FROM hesaplar WHERE id=?", (int(hesap_id),)):
            raise ApiError("Paranın çıktığı kasa / banka hesabını seçin.")
        kat = "Personel maaşı" if tur == "odeme" else "Personel avansı"
        hx = conn.execute("INSERT INTO hareketler (tarih, tur, hesap_id, tutar, kdv_tutari, kategori, aciklama, olusturma) VALUES (?,?,?,?,?,?,?,?)",
                          (tarih, "gider", int(hesap_id), tutar, 0, kat, f"{p['ad']} · {PH_ADI[tur]}" + (f" · {aciklama}" if aciklama else ""), simdi()))
        hareket_id = hx.lastrowid
    conn.execute("""INSERT INTO personel_hareketleri (personel_id, tarih, tur, tutar, donem, hesap_id, hareket_id, aciklama, olusturma)
                    VALUES (?,?,?,?,?,?,?,?,?)""", (pid, tarih, tur, tutar, donem, int(hesap_id) if hesap_id else None, hareket_id,
                                                    (aciklama or "").strip() or None, simdi()))


@route("POST", r"/api/personel/(\d+)/islem")
def api_personel_islem(conn, q, body, pid):
    personel_islem_yaz(conn, int(pid), body.get("tur"), body.get("tarih"), body.get("tutar"), body.get("hesap_id"), body.get("aciklama"))
    return personel_getir(conn, int(pid))


@route("DELETE", r"/api/personel-hareket/(\d+)")
def api_personel_hareket_sil(conn, q, body, hid):
    x = one(conn, "SELECT * FROM personel_hareketleri WHERE id=?", (int(hid),))
    if not x:
        raise ApiError("Kayıt bulunamadı.", 404)
    if x["hareket_id"]:
        conn.execute("DELETE FROM hareketler WHERE id=?", (x["hareket_id"],))
    if x["tur"] == "hakedis":  # aylık hak ediş silinmez, sıfırlanır; yoksa ertesi açılışta yeniden yazılırdı (ör. ücretsiz izin)
        conn.execute("UPDATE personel_hareketleri SET tutar=0, aciklama=COALESCE(aciklama,'') || ' (iptal edildi)' WHERE id=?", (x["id"],))
    else:
        conn.execute("DELETE FROM personel_hareketleri WHERE id=?", (x["id"],))
    return personel_getir(conn, x["personel_id"])


@route("GET", r"/api/personel/(\d+)/cikis")
def api_personel_cikis_onizle(conn, q, body, pid):
    """İşten çıkış hesaplaşması: çıkış ayının kıst maaşı (henüz yazılmadıysa) + mevcut bakiye."""
    p = personel_getir(conn, int(pid))
    tarih = check_date(q.get("tarih") or today())
    donem = tarih[:7]
    p2 = dict(p, cikis_tarihi=tarih)
    var = one(conn, "SELECT tutar FROM personel_hareketleri WHERE personel_id=? AND tur='hakedis' AND donem=?", (p["id"], donem))
    kist = kist_maas(p2, int(tarih[:4]), int(tarih[5:7]))
    ek = r2(kist - (var["tutar"] if var else 0))
    return {"tarih": tarih, "bakiye": p["bakiye"], "kist": kist, "yazili_hakedis": var["tutar"] if var else 0, "ek": ek,
            "sonuc": r2(p["bakiye"] + ek), "gun": min(30, int(tarih[8:10])) - (int(p["giris_tarihi"][8:10]) - 1 if (p["giris_tarihi"] or "")[:7] == donem else 0)}


@route("POST", r"/api/personel/(\d+)/cikis")
def api_personel_cikis(conn, q, body, pid):
    p = personel_getir(conn, int(pid))
    tarih = check_date(body.get("tarih") or today())
    if p["giris_tarihi"] and tarih < p["giris_tarihi"]:
        raise ApiError("Çıkış tarihi işe girişten önce olamaz.")
    donem = tarih[:7]
    # Çıkıştan sonraki aylar için yazılmış hak edişler silinir, çıkış ayınınki kıst maaşa göre düzeltilir
    conn.execute("DELETE FROM personel_hareketleri WHERE personel_id=? AND tur='hakedis' AND donem>?", (p["id"], donem))
    conn.execute("UPDATE personeller SET cikis_tarihi=? WHERE id=?", (tarih, p["id"]))
    p2 = dict(p, cikis_tarihi=tarih)
    kist = kist_maas(p2, int(tarih[:4]), int(tarih[5:7]))
    var = one(conn, "SELECT id FROM personel_hareketleri WHERE personel_id=? AND tur='hakedis' AND donem=?", (p["id"], donem))
    if var:
        conn.execute("UPDATE personel_hareketleri SET tutar=?, tarih=?, aciklama=? WHERE id=?",
                     (kist, tarih, f"{AY_ADLARI[int(tarih[5:7]) - 1]} {tarih[:4]} maaşı (çıkış, kıst)", var["id"]))
    elif kist > 0 and (p["takip_baslangic"] or "") <= donem:
        conn.execute("INSERT INTO personel_hareketleri (personel_id, tarih, tur, tutar, donem, aciklama, olusturma) VALUES (?,?,?,?,?,?,?)",
                     (p["id"], tarih, "hakedis", kist, donem, f"{AY_ADLARI[int(tarih[5:7]) - 1]} {tarih[:4]} maaşı (çıkış, kıst)", simdi()))
    ek = r2(num(body.get("ek_odeme")))
    if ek > 0:
        conn.execute("INSERT INTO personel_hareketleri (personel_id, tarih, tur, tutar, aciklama, olusturma) VALUES (?,?,?,?,?,?)",
                     (p["id"], tarih, "prim", ek, (body.get("ek_aciklama") or "").strip() or "Çıkış ek ödemesi (tazminat vb.)", simdi()))
    if body.get("ode") and body.get("hesap_id"):
        bak = personel_getir(conn, p["id"])["bakiye"]
        if bak > 0.009:
            personel_islem_yaz(conn, p["id"], "odeme", tarih, bak, body.get("hesap_id"), "İşten çıkış hesaplaşması")
    return personel_getir(conn, p["id"])


@route("POST", r"/api/personel/(\d+)/geri-al-cikis")
def api_personel_cikis_geri(conn, q, body, pid):
    conn.execute("UPDATE personeller SET cikis_tarihi=NULL WHERE id=?", (int(pid),))
    hakedis_uret(conn)
    return personel_getir(conn, int(pid))


# --------------------------------------------------------------------------- krediler
def kredi_getir(conn, kid):
    k = one(conn, "SELECT k.*, h.ad AS hesap_ad FROM krediler k LEFT JOIN hesaplar h ON h.id = k.hesap_id WHERE k.id=?", (kid,))
    if not k:
        raise ApiError("Kredi bulunamadı.", 404)
    k["taksitler"] = rows(conn.execute("""SELECT t.*, h.ad AS hesap_ad FROM kredi_taksitleri t
                                          LEFT JOIN hareketler x ON x.id = t.hareket_id LEFT JOIN hesaplar h ON h.id = x.hesap_id
                                          WHERE t.kredi_id=? ORDER BY t.vade, t.sira""", (kid,)))
    k["toplam"] = r2(sum(t["tutar"] for t in k["taksitler"]))
    k["odenen"] = r2(sum(t["tutar"] for t in k["taksitler"] if t["odeme_tarihi"]))
    k["kalan"] = r2(k["toplam"] - k["odenen"])
    k["odenen_sayi"] = sum(1 for t in k["taksitler"] if t["odeme_tarihi"])
    acik = [t for t in k["taksitler"] if not t["odeme_tarihi"]]
    k["sonraki"] = acik[0] if acik else None
    return k


@route("GET", r"/api/krediler")
def api_krediler(conn, q, body):
    return [kredi_getir(conn, r[0]) for r in conn.execute("SELECT id FROM krediler ORDER BY id DESC")]


@route("GET", r"/api/krediler/(\d+)")
def api_kredi(conn, q, body, kid):
    return kredi_getir(conn, int(kid))


@route("POST", r"/api/krediler")
def api_kredi_ekle(conn, q, body):
    ad = (body.get("ad") or "").strip()
    if not ad:
        raise ApiError("Kredi adı yazın (ör. Ziraat işletme kredisi).")
    taksitler = body.get("taksitler") or []
    if not taksitler:
        raise ApiError("Taksit planı boş.")
    temiz = []
    for i, t in enumerate(taksitler, 1):
        tutar = r2(num(t.get("tutar")))
        if tutar <= 0:
            raise ApiError(f"{i}. taksit tutarı sıfırdan büyük olmalı.")
        temiz.append((i, check_date(t.get("vade"), f"{i}. taksit vadesi"), tutar))
    hesap_id = int(body["hesap_id"]) if body.get("hesap_id") else None
    anapara = r2(num(body.get("anapara")))
    cur = conn.execute("INSERT INTO krediler (ad, banka, hesap_id, anapara, aciklama, olusturma) VALUES (?,?,?,?,?,?)",
                       (ad, (body.get("banka") or "").strip() or None, hesap_id, anapara, (body.get("aciklama") or "").strip() or None, simdi()))
    kid = cur.lastrowid
    conn.executemany("INSERT INTO kredi_taksitleri (kredi_id, sira, vade, tutar) VALUES (?,?,?,?)", [(kid, *t) for t in temiz])
    # İsteğe bağlı: çekilen para hesaba girsin (yeni kredide)
    if body.get("giris") and hesap_id and anapara > 0:
        hx = conn.execute("INSERT INTO hareketler (tarih, tur, hesap_id, tutar, aciklama, olusturma) VALUES (?,?,?,?,?,?)",
                          (check_date(body.get("giris_tarihi") or today()), "kredi_giris", hesap_id, anapara, f"Kredi kullanıldı: {ad}", simdi()))
        conn.execute("UPDATE krediler SET giris_hareket_id=? WHERE id=?", (hx.lastrowid, kid))
    return kredi_getir(conn, kid)


@route("DELETE", r"/api/krediler/(\d+)")
def api_kredi_sil(conn, q, body, kid):
    k = kredi_getir(conn, int(kid))
    if k["odenen_sayi"]:
        raise ApiError("Ödenmiş taksiti olan kredi silinemez. Önce ödemeleri geri alın.")
    if k["giris_hareket_id"]:
        conn.execute("DELETE FROM hareketler WHERE id=?", (k["giris_hareket_id"],))
    conn.execute("DELETE FROM krediler WHERE id=?", (k["id"],))
    return {"ok": True}


@route("PUT", r"/api/kredi-taksit/(\d+)")
def api_taksit_duzenle(conn, q, body, tid):
    t = one(conn, "SELECT * FROM kredi_taksitleri WHERE id=?", (int(tid),))
    if not t:
        raise ApiError("Taksit bulunamadı.", 404)
    if t["odeme_tarihi"]:
        raise ApiError("Ödenmiş taksit değiştirilemez. Önce ödemeyi geri alın.")
    tutar = r2(num(body.get("tutar")))
    if tutar <= 0:
        raise ApiError("Tutar sıfırdan büyük olmalı.")
    conn.execute("UPDATE kredi_taksitleri SET vade=?, tutar=? WHERE id=?", (check_date(body.get("vade")), tutar, t["id"]))
    return kredi_getir(conn, t["kredi_id"])


@route("DELETE", r"/api/kredi-taksit/(\d+)")
def api_taksit_sil(conn, q, body, tid):
    """Fazla girilen taksiti siler. Ödenmiş taksit ve kredinin tek taksiti silinmez."""
    t = one(conn, "SELECT * FROM kredi_taksitleri WHERE id=?", (int(tid),))
    if not t:
        raise ApiError("Taksit bulunamadı.", 404)
    if t["odeme_tarihi"]:
        raise ApiError("Ödenmiş taksit silinemez. Önce ödemeyi geri alın.")
    if conn.execute("SELECT COUNT(*) FROM kredi_taksitleri WHERE kredi_id=?", (t["kredi_id"],)).fetchone()[0] == 1:
        raise ApiError("Kredinin tek taksiti silinemez; krediyi silin.")
    conn.execute("DELETE FROM kredi_taksitleri WHERE id=?", (t["id"],))
    conn.execute("UPDATE kredi_taksitleri SET sira = sira - 1 WHERE kredi_id=? AND sira > ?", (t["kredi_id"], t["sira"]))
    return kredi_getir(conn, t["kredi_id"])


@route("POST", r"/api/krediler/(\d+)/taksit")
def api_taksit_ekle(conn, q, body, kid):
    k = kredi_getir(conn, int(kid))
    tutar = r2(num(body.get("tutar")))
    if tutar <= 0:
        raise ApiError("Tutar sıfırdan büyük olmalı.")
    conn.execute("INSERT INTO kredi_taksitleri (kredi_id, sira, vade, tutar) VALUES (?,?,?,?)",
                 (k["id"], max(t["sira"] or 0 for t in k["taksitler"]) + 1, check_date(body.get("vade"), "Vade"), tutar))
    return kredi_getir(conn, k["id"])


@route("POST", r"/api/kredi-taksit/(\d+)/ode")
def api_taksit_ode(conn, q, body, tid):
    t = one(conn, "SELECT t.*, k.ad FROM kredi_taksitleri t JOIN krediler k ON k.id = t.kredi_id WHERE t.id=?", (int(tid),))
    if not t:
        raise ApiError("Taksit bulunamadı.", 404)
    if t["odeme_tarihi"]:
        raise ApiError("Bu taksit zaten ödenmiş.")
    hid = int(body.get("hesap_id") or 0)
    if not one(conn, "SELECT id FROM hesaplar WHERE id=?", (hid,)):
        raise ApiError("Taksitin ödeneceği hesabı seçin.")
    tarih = check_date(body.get("tarih") or today())
    tutar = r2(num(body.get("tutar")) or t["tutar"])
    hx = conn.execute("INSERT INTO hareketler (tarih, tur, hesap_id, tutar, aciklama, kategori, olusturma) VALUES (?,?,?,?,?,?,?)",
                      (tarih, "kredi_taksit", hid, tutar, f"{t['ad']} · {t['sira']}. taksit", "Kredi taksiti", simdi()))
    conn.execute("UPDATE kredi_taksitleri SET odeme_tarihi=?, hareket_id=?, tutar=? WHERE id=?", (tarih, hx.lastrowid, tutar, t["id"]))
    return kredi_getir(conn, t["kredi_id"])


@route("POST", r"/api/kredi-taksit/(\d+)/geri-al")
def api_taksit_geri(conn, q, body, tid):
    t = one(conn, "SELECT * FROM kredi_taksitleri WHERE id=?", (int(tid),))
    if not t:
        raise ApiError("Taksit bulunamadı.", 404)
    if t["hareket_id"]:
        conn.execute("DELETE FROM hareketler WHERE id=?", (t["hareket_id"],))
    conn.execute("UPDATE kredi_taksitleri SET odeme_tarihi=NULL, hareket_id=NULL WHERE id=?", (t["id"],))
    return kredi_getir(conn, t["kredi_id"])



@route("GET", r"/api/rapor/kar-zarar")
def api_kar_zarar(conn, q, body):
    bas = check_date(q.get("bas"), "Başlangıç")
    bit = check_date(q.get("bit"), "Bitiş")
    tek = lambda sql, a: conn.execute(sql, a).fetchone()[0] or 0
    # İadeler düşülür: net satış = satış - satıştan iade, net alış = alış - alıştan iade
    satis = tek("""SELECT SUM(CASE WHEN b.tur IN ('satis_fatura','perakende_fatura') THEN k.net_tutar ELSE -k.net_tutar END) FROM belge_kalemleri k
                   JOIN belgeler b ON b.id=k.belge_id WHERE b.tur IN ('satis_fatura','perakende_fatura','satis_iade') AND b.tarih BETWEEN ? AND ?""", (bas, bit))
    alis = tek("""SELECT SUM(CASE b.tur WHEN 'alis_fatura' THEN k.net_tutar ELSE -k.net_tutar END) FROM belge_kalemleri k
                  JOIN belgeler b ON b.id=k.belge_id WHERE b.tur IN ('alis_fatura','alis_iade') AND b.tarih BETWEEN ? AND ?""", (bas, bit))
    # Satılan malın maliyeti: ortalama alış maliyeti × miktar. Maliyeti bilinmeyen satış kâra katılmaz, ayrı gösterilir.
    kalem_birim, _ = maliyet_hesapla(conn)
    maliyet = bilinmeyen = kart_disi = 0.0
    bilinmeyen_urun = {}
    for k in rows(conn.execute("""SELECT k.id, k.urun_id, k.aciklama, k.miktar, k.net_tutar, b.tur FROM belge_kalemleri k
                                   JOIN belgeler b ON b.id=k.belge_id
                                  WHERE b.tur IN ('satis_fatura','perakende_fatura','satis_iade') AND b.tarih BETWEEN ? AND ?""", (bas, bit))):
        isaret = -1 if k["tur"] == "satis_iade" else 1
        if not k["urun_id"]:
            kart_disi += isaret * (k["net_tutar"] or 0)
            continue
        birim = kalem_birim.get(k["id"])
        if birim is None:
            bilinmeyen += isaret * (k["net_tutar"] or 0)
            b = bilinmeyen_urun.setdefault(k["urun_id"], {"urun_id": k["urun_id"], "ad": k["aciklama"], "tutar": 0.0, "miktar": 0.0})
            b["tutar"] = r2(b["tutar"] + isaret * (k["net_tutar"] or 0))
            b["miktar"] = round(b["miktar"] + isaret * k["miktar"], 4)
        else:
            maliyet += isaret * k["miktar"] * birim
    giderler = rows(conn.execute("""SELECT COALESCE(kategori,'Diğer') AS kategori, ROUND(SUM(tutar - kdv_tutari),2) AS tutar
                                    FROM hareketler WHERE tur='gider' AND tarih BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC""", (bas, bit)))
    gelirler = rows(conn.execute("""SELECT COALESCE(kategori,'Diğer') AS kategori, ROUND(SUM(tutar - kdv_tutari),2) AS tutar
                                    FROM hareketler WHERE tur='gelir' AND tarih BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC""", (bas, bit)))
    gider_t = sum(g["tutar"] for g in giderler)
    gelir_t = sum(g["tutar"] for g in gelirler)
    brut = satis - bilinmeyen - maliyet
    return {
        "bas": bas, "bit": bit,
        "net_satis": r2(satis), "net_alis": r2(alis), "tahmini_maliyet": r2(maliyet), "brut_kar": r2(brut),
        "bilinmeyen_satis": r2(bilinmeyen), "kart_disi_satis": r2(kart_disi),
        "bilinmeyen_urunler": sorted(bilinmeyen_urun.values(), key=lambda x: -x["tutar"]),
        "giderler": giderler, "gelirler": gelirler, "gider_toplam": r2(gider_t), "gelir_toplam": r2(gelir_t),
        "net_kar": r2(brut - gider_t + gelir_t),
        "nakit_sonuc": r2(satis - alis - gider_t + gelir_t),
    }


@route("GET", r"/api/rapor/kdv")
def api_kdv(conn, q, body):
    yil = str(int(q.get("yil") or dt.date.today().year))
    aylar = []
    for m in range(1, 13):
        ay = f"{yil}-{m:02d}"
        a = (ay + "%",)
        hes = conn.execute("""SELECT SUM(CASE WHEN b.tur IN ('satis_fatura','perakende_fatura') THEN k.kdv_tutari ELSE -k.kdv_tutari END) FROM belge_kalemleri k
                              JOIN belgeler b ON b.id=k.belge_id WHERE b.tur IN ('satis_fatura','perakende_fatura','satis_iade') AND b.tarih LIKE ?""", a).fetchone()[0] or 0
        ind = conn.execute("""SELECT SUM(CASE b.tur WHEN 'alis_fatura' THEN k.kdv_tutari ELSE -k.kdv_tutari END) FROM belge_kalemleri k
                              JOIN belgeler b ON b.id=k.belge_id WHERE b.tur IN ('alis_fatura','alis_iade') AND b.tarih LIKE ?""", a).fetchone()[0] or 0
        gid = conn.execute("SELECT SUM(kdv_tutari) FROM hareketler WHERE tur='gider' AND tarih LIKE ?", a).fetchone()[0] or 0
        tev = conn.execute("""SELECT SUM(CASE WHEN tur IN ('satis_fatura','perakende_fatura') THEN tevkifat_tutari ELSE -tevkifat_tutari END) FROM belgeler
                              WHERE tur IN ('satis_fatura','perakende_fatura','satis_iade') AND tarih LIKE ?""", a).fetchone()[0] or 0
        hes -= tev
        aylar.append({"ay": ay, "hesaplanan": r2(hes), "indirilecek_alis": r2(ind), "indirilecek_gider": r2(gid),
                      "fark": r2(hes - ind - gid)})
    oranlar = rows(conn.execute("""
        SELECT k.kdv_orani AS oran,
               ROUND(SUM(CASE WHEN b.tur IN ('satis_fatura','perakende_fatura') THEN k.net_tutar WHEN b.tur = 'satis_iade' THEN -k.net_tutar ELSE 0 END),2) AS satis_matrah,
               ROUND(SUM(CASE WHEN b.tur IN ('satis_fatura','perakende_fatura') THEN k.kdv_tutari WHEN b.tur = 'satis_iade' THEN -k.kdv_tutari ELSE 0 END),2) AS satis_kdv,
               ROUND(SUM(CASE b.tur WHEN 'alis_fatura' THEN k.net_tutar WHEN 'alis_iade' THEN -k.net_tutar ELSE 0 END),2) AS alis_matrah,
               ROUND(SUM(CASE b.tur WHEN 'alis_fatura' THEN k.kdv_tutari WHEN 'alis_iade' THEN -k.kdv_tutari ELSE 0 END),2) AS alis_kdv
          FROM belge_kalemleri k JOIN belgeler b ON b.id=k.belge_id
         WHERE b.tur IN ('satis_fatura','perakende_fatura','alis_fatura','satis_iade','alis_iade') AND b.tarih LIKE ? GROUP BY k.kdv_orani ORDER BY k.kdv_orani""",
        (yil + "%",)))
    return {"yil": yil, "aylar": aylar, "oranlar": oranlar}


@route("GET", r"/api/rapor/stok")
def api_stok_rapor(conn, q, body):
    lst = liste(conn, "urunler", {})
    _, mal = maliyet_hesapla(conn)
    for u in lst:
        u.update(mal.get(u["id"], {}))
        u["alis_deger"] = r2(max(u["stok"], 0) * (u.get("ort_maliyet") or 0))  # eksi stok değer düşürmez
        u["satis_deger"] = r2(u["stok"] * u["satis_fiyat"])
    return {"urunler": lst, "alis_toplam": r2(sum(u["alis_deger"] for u in lst)),
            "satis_toplam": r2(sum(u["satis_deger"] for u in lst))}


@route("GET", r"/api/rapor/acik-siparisler")
def api_acik_siparisler(conn, q, body):
    """Tüm açık siparişlerde teslim edilmeyi bekleyen kalemler."""
    tur = q.get("tur") or "satis_siparis"
    out = []
    for b in rows(conn.execute("""SELECT b.id, b.no, b.tarih, b.vade_tarihi, c.unvan AS cari_unvan FROM belgeler b
                                  JOIN cariler c ON c.id=b.cari_id
                                  WHERE b.tur=? AND b.durum IN ('acik','kismi') ORDER BY b.tarih""", (tur,))):
        kalemler = rows(conn.execute("SELECT * FROM belge_kalemleri WHERE belge_id=? ORDER BY sira", (b["id"],)))
        ak = teslim_miktarlari(conn, [k["id"] for k in kalemler])
        for k in kalemler:
            kalan = round(k["miktar"] - ak.get(k["id"], 0), 4)
            if kalan > 0:
                out.append({**b, "belge_id": b["id"], "aciklama": k["aciklama"], "birim": k["birim"],
                            "miktar": k["miktar"], "teslim": round(ak.get(k["id"], 0), 4), "kalan": kalan})
    return out


# --------------------------------------------------------------------------- Excel'den aktarım
# Önizleme ile aktarma aynı planı kullanır; önizlemeden sonra veri değiştiyse aktarma durur.
# Dolu bilgi değişmez, yalnız boş olan tamamlanır. Aktarımdan önce yedek alınır, son aktarım geri alınabilir.

AKTARIM_KOLON = {
    "urun": [("No", 7, 3, None), ("Kod", 12, 2, None), ("Ürün adı", 36, 2, None), ("Birim", 10, 2, None),
             ("Programdaki stok (bilgi)", 14, 3, None), ("Sayılan miktar", 13, 4, None), ("Alış fiyatı (KDV hariç)", 14, 4, None),
             ("Satış fiyatı", 13, 4, None), ("KDV %", 8, 7, None), ("Kritik stok", 11, 7, None)],
    "cari": [("No", 7, 3, None), ("Ünvan", 34, 2, None), ("Tip", 12, 2, ("Müşteri", "Tedarikçi", "Her ikisi")), ("Yetkili", 18, 2, None),
             ("Telefon", 16, 2, None), ("E-posta", 22, 2, None), ("Adres", 30, 2, None), ("Vergi dairesi", 16, 2, None),
             ("Vergi / TC no", 15, 2, None), ("Programdaki bakiye (bilgi)", 15, 3, None), ("Devreden bakiye", 14, 4, None),
             ("Yönü", 14, 6, ("Alacağımız", "Borcumuz")), ("Vade tarihi", 13, 5, None)],
}
AKTARIM_ANAHTAR = {"urun": "Ürün adı", "cari": "Ünvan"}
CARI_TIPLERI = {"musteri": "Müşteri", "tedarikci": "Tedarikçi", "her_ikisi": "Her ikisi"}


def tr_kucuk(s):
    return re.sub(r"\s+", " ", str(s or "").replace("İ", "i").replace("I", "ı")).strip().lower()


def rakam(s):
    return re.sub(r"\D", "", str(s or ""))


def aktarim_liste(conn, tur):
    if tur == "urun":
        st = [[u["id"], u["kod"], u["ad"], u["birim"], u["stok"], None, u["alis_fiyat"] or None, u["satis_fiyat"] or None, u["kdv_orani"], u["kritik_stok"] or None]
              for u in sorted(liste(conn, "urunler", {}), key=lambda u: tr_kucuk(u["ad"])) if u["aktif"]]
        ac = ["1. Sarı sütunları doldurun: sayılan miktar ve alış fiyatı. Boş bıraktığınız değişmez.",
              "2. Sayımı ana birimle yazın (Birim sütununda yazan). Kerestede m³ ise m³ yazın.",
              "3. Önce eksik alış faturalarınızı programa girin; yoksa program onları açılış stoğu sanar.",
              "4. Yeni ürün için en alta satır ekleyin, No sütununu boş bırakın.",
              "5. Programda dolu olan bilgi değişmez; yalnız boş olan tamamlanır. Alış fiyatı açılış stoğunun maliyeti olur.",
              "6. Dosyayı .xlsx olarak kaydedip programda Ürünler → Excel'den aktar → Dosya seç deyin."]
    else:
        st = [[c["id"], c["unvan"], CARI_TIPLERI.get(c["tip"], ""), c["yetkili"], c["telefon"], c["eposta"], c["adres"], c["vergi_dairesi"], c["vergi_no"],
               c["bakiye"], None, None, None] for c in sorted(liste(conn, "cariler", {}), key=lambda c: tr_kucuk(c["unvan"]))]
        ac = ["1. Devreden bakiye: programda OLMAYAN eski borçtur. Programdaki faturaları içine katmayın, iki kez sayılır.",
              "2. Yönü: müşteri size borçluysa Alacağımız, siz borçluysanız Borcumuz seçin. Tutarı artı yazın.",
              "3. Yeni cari için en alta satır ekleyin, No sütununu boş bırakın.",
              "4. Aynı vergi no veya ünvan varsa ikinci cari açılmaz, boş bilgileri tamamlanır. Dolu bilgi değişmez.",
              "5. Devreden bakiye bir cariye bir kez aktarılır; sonra cari sayfasındaki fişten düzeltilir.",
              "6. Dosyayı .xlsx olarak kaydedip programda Müşteri / Tedarikçi → Excel'den aktar → Dosya seç deyin."]
    return excel.yaz(AKTARIM_KOLON[tur], st, ac)


def aktarim_oku(tur, body):
    """Dosyayı {başlık: hücre} satırlarına çevirir."""
    try:
        veri = base64.b64decode(body.get("veri") or "", validate=True)
    except (ValueError, TypeError):
        raise ApiError("Dosya okunamadı.")
    if not veri.startswith(b"PK"):
        raise ApiError("Yalnız .xlsx dosyası okunur. Excel'de \"Farklı kaydet → Excel Çalışma Kitabı (.xlsx)\" deyin.")
    try:
        ham = excel.oku(veri)
    except excel.ExcelHata as e:
        raise ApiError(str(e))

    def sade(s):
        return re.sub(r"[^a-zçğıöşü0-9%]", "", tr_kucuk(s))
    adlar = {sade(k[0]): k[0] for k in AKTARIM_KOLON[tur]}
    adlar.update({sade("Sayılan"): "Sayılan miktar", sade("Alış fiyatı"): "Alış fiyatı (KDV hariç)", sade("Vergi no"): "Vergi / TC no", sade("KDV"): "KDV %"})
    bas = kol = None
    for i, (_, h) in enumerate(ham[:10]):
        kol = {}
        for j, x in enumerate(h):
            ad = adlar.get(sade(x)) if isinstance(x, str) else None
            if not ad:
                continue
            if ad in kol.values():
                raise ApiError(f"\"{ad}\" sütunu iki kez var.")
            kol[j] = ad
        if AKTARIM_ANAHTAR[tur] in kol.values():
            bas = i
            break
    if bas is None:
        raise ApiError(f"Başlık satırı bulunamadı. Dosyada \"{AKTARIM_ANAHTAR[tur]}\" sütunu olmalı; \"Listeyi indir\" ile gelen dosyayı kullanın.")
    out = []
    for sn, h in ham[bas + 1:]:
        s = {ad: h[j] for j, ad in kol.items() if j < len(h)}
        if any(excel.metin_cevir(v) or isinstance(v, excel.HucreHata) for v in s.values()):
            out.append((sn, s))
    return out


def _sayi(s, alan, kucuk=None, buyuk=None):
    v = s.get(alan)
    if not isinstance(v, excel.HucreHata) and excel.metin_cevir(v) == "":
        return None
    try:
        n = excel.sayi_cevir(v)
    except ValueError:
        raise ApiError(f"{alan} sayı değil: {str(v)[:30]}.")
    if kucuk is not None and n < kucuk:
        raise ApiError(f"{alan} eksi olamaz.")
    if buyuk is not None and n > buyuk:
        raise ApiError(f"{alan} en çok {buyuk} olabilir.")
    return round(n, 4)


def _no(s):
    n = _sayi(s, "No", 0)
    if n is not None and n != int(n):
        raise ApiError("No hatalı.")
    return int(n) if n else None


def _eslesen(lst, anahtar, deger):
    b = [x for x in lst if deger and anahtar(x) == deger]
    if len(b) > 1:
        raise ApiError("Bu ada / numaraya uyan birden çok kayıt var; \"Listeyi indir\" ile gelen No'yu yazın.")
    return b[0] if b else None


def plan_urun(conn, satirlar):
    lst = liste(conn, "urunler", {})
    kimlik = {u["id"]: u for u in lst}
    har = {}
    for h in rows(conn.execute("SELECT urun_id, tarih, miktar, belge_id FROM stok_hareketleri ORDER BY tarih, id")):
        har.setdefault(h["urun_id"], []).append(h)
    plan, gorulen = [], set()
    for sn, s in satirlar:
        p = {"satir": sn, "ad": excel.metin_cevir(s.get("Ürün adı")), "uyari": []}
        plan.append(p)
        try:
            ad, kod, birim = p["ad"], excel.metin_cevir(s.get("Kod")), excel.metin_cevir(s.get("Birim"))
            no = _no(s)
            u = kimlik.get(no) if no else None
            if no and not u:
                raise ApiError("Bu No programda yok. Yeni ürünse No'yu boş bırakın.")
            if not ad and not u:
                raise ApiError("Ürün adı boş.")
            if u and ad and tr_kucuk(u["ad"]) != tr_kucuk(ad):
                raise ApiError(f"No {no} programda \"{u['ad']}\"; ad uyuşmuyor.")
            if not u:
                u = _eslesen(lst, lambda x: tr_kucuk(x["kod"]), tr_kucuk(kod)) if kod else None
                if u and ad and tr_kucuk(u["ad"]) != tr_kucuk(ad):
                    raise ApiError(f"{kod} kodu programda \"{u['ad']}\" ürününün.")
                u = u or _eslesen(lst, lambda x: tr_kucuk(x["ad"]), tr_kucuk(ad))
            anahtar = u["id"] if u else tr_kucuk(ad)
            if anahtar in gorulen:
                raise ApiError("Bu ürün dosyada ikinci kez geçiyor.")
            gorulen.add(anahtar)
            if not u and kod:
                if ("kod", tr_kucuk(kod)) in gorulen:
                    raise ApiError("Bu kod dosyada başka üründe de var.")
                gorulen.add(("kod", tr_kucuk(kod)))
            if u and birim and tr_kucuk(birim) != tr_kucuk(u["birim"]):
                raise ApiError(f"Birim farklı: programda {u['birim']}. Sayımı bu birimle yazın.")
            sayilan = _sayi(s, "Sayılan miktar", 0)
            alis, satis = _sayi(s, "Alış fiyatı (KDV hariç)", 0), _sayi(s, "Satış fiyatı", 0)
            kdv, kritik = _sayi(s, "KDV %", 0, 100), _sayi(s, "Kritik stok", 0)
            if u:
                p.update(id=u["id"], ad=u["ad"], birim=u["birim"] or "", stok=u["stok"], islem="guncelle")
                p["dolan"] = {a: v for a, v in (("kod", kod), ("alis_fiyat", alis), ("satis_fiyat", satis), ("kritik_stok", kritik)) if v and not u[a]}
                h = har.get(u["id"], [])
                acilis_var = any(x["belge_id"] is None for x in h)
            else:
                p.update(islem="yeni", birim=birim or "Adet", stok=0,
                         alanlar={"ad": ad, "kod": kod or None, "birim": birim or "Adet", "alis_fiyat": alis or 0, "satis_fiyat": satis or 0,
                                  "kdv_orani": 20 if kdv is None else kdv, "kritik_stok": kritik or 0})
                h, acilis_var = [], False
            p["sayilan"], p["alis"] = sayilan, alis
            fark = None if sayilan is None else round(sayilan - p["stok"], 4)
            if fark:
                if fark > 0 and not acilis_var:
                    gun = (dt.date.fromisoformat(h[0]["tarih"][:10]) - dt.timedelta(days=1)).isoformat() if h else today()
                    p["stok_islem"] = {"tur": "giris", "miktar": fark, "tarih": min(gun, today()), "maliyet": alis or None}
                    if not alis:
                        p["uyari"].append("Alış fiyatı yok; açılışın maliyeti bilinmez")
                else:
                    p["stok_islem"] = {"tur": "sayim", "miktar": fark, "tarih": today(), "maliyet": None}
            if u and sayilan is not None:
                yuru = p["stok_islem"]["miktar"] if p.get("stok_islem", {}).get("tur") == "giris" else 0
                en_az, gunluk = yuru, {}
                for x in h:
                    gunluk[x["tarih"]] = gunluk.get(x["tarih"], 0) + x["miktar"]
                for g in sorted(gunluk):
                    yuru = round(yuru + gunluk[g], 4)
                    en_az = min(en_az, yuru)
                if en_az < -0.0001:
                    p["uyari"].append("Eski bir tarihte stok eksiye düşüyor; eksik alış faturası olabilir")
            if p["islem"] == "guncelle" and not p["dolan"] and not p.get("stok_islem"):
                p["islem"] = "ayni"
        except ApiError as e:
            p.update(islem="hata", hata=str(e))
    return plan


def plan_cari(conn, satirlar):
    lst = liste(conn, "cariler", {})
    kimlik = {c["id"]: c for c in lst}
    ilk = conn.execute("SELECT MIN(tarih) FROM v_cari_hareket").fetchone()[0]
    devir_gun = min(today(), (dt.date.fromisoformat(ilk[:10]) - dt.timedelta(days=1)).isoformat() if ilk else today())
    fisler, eski_devir = {}, []
    for f in rows(conn.execute("SELECT cari_id, hedef_cari_id, devir, tarih FROM cari_fisler WHERE tur IN ('borc','alacak')")):
        fisler.setdefault(f["cari_id"], []).append(f)
        if f["devir"]:
            eski_devir.append(f["tarih"])
    # İkinci aktarımda da aynı devir günü kullanılır (ilk hareket zaten devir fişi ise bir gün daha geriye gidilmez)
    if eski_devir and ilk and min(eski_devir)[:10] == ilk[:10]:
        devir_gun = ilk[:10]
    tipler = {tr_kucuk(v): k for k, v in CARI_TIPLERI.items()}
    plan, gorulen = [], set()
    for sn, s in satirlar:
        p = {"satir": sn, "ad": excel.metin_cevir(s.get("Ünvan")), "uyari": []}
        plan.append(p)
        try:
            def m(a, s=s):
                return excel.metin_cevir(s.get(a))
            unvan, vno = p["ad"], rakam(m("Vergi / TC no"))
            no = _no(s)
            c = kimlik.get(no) if no else None
            if no and not c:
                raise ApiError("Bu No programda yok. Yeni cariyse No'yu boş bırakın.")
            if not unvan and not c:
                raise ApiError("Ünvan boş.")
            if c and unvan and tr_kucuk(c["unvan"]) != tr_kucuk(unvan):
                raise ApiError(f"No {no} programda \"{c['unvan']}\"; ünvan uyuşmuyor.")
            vc = _eslesen(lst, lambda x: rakam(x["vergi_no"]), vno) if vno and not c else None
            if c and vno and rakam(c["vergi_no"]) != vno:
                baska = [x for x in lst if x["id"] != c["id"] and rakam(x["vergi_no"]) == vno]
                if baska:
                    raise ApiError(f"Bu vergi no programda \"{baska[0]['unvan']}\" carisinin.")
                if rakam(c["vergi_no"]):
                    p["uyari"].append("Vergi no programdakinden farklı; programdaki kalır")
            if not c:
                c = vc
                if c and tr_kucuk(c["unvan"]) != tr_kucuk(unvan):
                    p["uyari"].append(f"Vergi no aynı; dosyadaki ünvan \"{unvan}\" yerine programdaki kalır")
                c = c or _eslesen(lst, lambda x: tr_kucuk(x["unvan"]), tr_kucuk(unvan))
                if c and not vc and vno and rakam(c["vergi_no"]):
                    raise ApiError("Aynı ünvan programda başka vergi no ile kayıtlı. Aynı cariyse No'yu yazın.")
            anahtarlar = {("id", c["id"])} if c else {("unvan", tr_kucuk(unvan))} | ({("vno", vno)} if vno else set())
            if anahtarlar & gorulen:
                raise ApiError("Bu cari dosyada ikinci kez geçiyor.")
            gorulen |= anahtarlar
            tip_y = tr_kucuk(m("Tip"))
            if tip_y and tip_y not in tipler:
                raise ApiError("Tip Müşteri, Tedarikçi veya Her ikisi olmalı.")
            tutar = _sayi(s, "Devreden bakiye", 0)
            yon = tr_kucuk(m("Yönü"))
            vade_ham, vade = s.get("Vade tarihi"), None
            if excel.metin_cevir(vade_ham) or isinstance(vade_ham, excel.HucreHata):
                try:
                    vade = check_date(excel.tarih_cevir(vade_ham), "Vade")
                except ValueError:
                    raise ApiError(f"Vade tarihi anlaşılmadı: {str(vade_ham)[:20]}.")
            alan = {"yetkili": m("Yetkili"), "telefon": m("Telefon"), "eposta": m("E-posta"), "adres": m("Adres"),
                    "vergi_dairesi": m("Vergi dairesi"), "vergi_no": vno}
            if c:
                p.update(id=c["id"], ad=c["unvan"], bakiye=c["bakiye"], islem="guncelle", dolan={a: v for a, v in alan.items() if v and not c[a]})
            else:
                p.update(islem="yeni", bakiye=0, alanlar={"unvan": unvan, "tip": tipler.get(tip_y, "musteri"), **{a: v or None for a, v in alan.items()}})
            if vno and len(vno) not in (10, 11) and (not c or "vergi_no" in p["dolan"]):
                p["uyari"].append("Vergi no 10, TC no 11 hane olmalı")
            if tutar:
                tutar = r2(tutar)
                if yon not in ("alacağımız", "borcumuz"):
                    raise ApiError("Devreden bakiyenin yönü yok: Alacağımız veya Borcumuz yazın.")
                var = fisler.get(c["id"], []) if c else []
                if any(f["devir"] for f in var):
                    p["uyari"].append("Devreden bakiye daha önce girilmiş; tekrar eklenmez")
                else:
                    if var:
                        p["uyari"].append("Elle girilmiş borç / alacak fişi var; aynı bakiyeyse iki kez sayılır")
                    if c and c["bakiye"] and abs(abs(c["bakiye"]) - tutar) < 0.01:
                        p["uyari"].append("Programdaki bakiyeyle aynı tutar; iki kez sayılabilir")
                    p["devir"] = {"tur": "borc" if yon == "alacağımız" else "alacak", "tutar": tutar, "vade": vade, "tarih": devir_gun}
                    p["yeni_bakiye"] = r2(p["bakiye"] + (tutar if yon == "alacağımız" else -tutar))
            if p["islem"] == "guncelle" and not p["dolan"] and not p.get("devir"):
                p["islem"] = "ayni"
        except ApiError as e:
            p.update(islem="hata", hata=str(e))
    return plan


def aktarim_uygula(conn, tur, plan):
    """Planı yazar; geri almak için yazdıklarının listesini döner."""
    tablo = "urunler" if tur == "urun" else "cariler"
    iz = {"yeni": [], "dolan": [], "stok": [], "fis": []}
    z = simdi()
    for p in plan:
        if p["islem"] not in ("yeni", "guncelle"):
            continue
        if p["islem"] == "yeni":
            d = {**p["alanlar"], "olusturma": z}
            kid = conn.execute(f"INSERT INTO {tablo} ({', '.join(d)}) VALUES ({', '.join('?' * len(d))})", list(d.values())).lastrowid
            iz["yeni"].append(kid)
        else:
            kid = p["id"]
            for a, v in p["dolan"].items():
                eski = conn.execute(f"SELECT {a} FROM {tablo} WHERE id=?", (kid,)).fetchone()[0]
                conn.execute(f"UPDATE {tablo} SET {a}=? WHERE id=?", (v, kid))
                iz["dolan"].append([kid, a, v, eski])
        si = p.get("stok_islem")
        if si:
            ac = "Açılış stoğu (Excel)" if si["tur"] == "giris" else f"Sayım farkı (Excel): sayılan {p['sayilan']:g}"
            iz["stok"].append(conn.execute("INSERT INTO stok_hareketleri (urun_id, tarih, tur, miktar, aciklama, birim_maliyet, olusturma) VALUES (?,?,?,?,?,?,?)",
                                           (kid, si["tarih"], si["tur"], si["miktar"], ac, si["maliyet"], z)).lastrowid)
        dv = p.get("devir")
        if dv:
            iz["fis"].append(conn.execute("INSERT INTO cari_fisler (tarih, tur, cari_id, tutar, aciklama, devir, vade, olusturma) VALUES (?,?,?,?,?,1,?,?)",
                                          (dv["tarih"], dv["tur"], kid, dv["tutar"], "Devreden bakiye", dv["vade"], z)).lastrowid)
    return iz


def aktarim_hazirla(conn, body):
    tur = body.get("tur")
    if tur not in AKTARIM_KOLON:
        raise ApiError("Geçersiz aktarım.")
    plan = (plan_urun if tur == "urun" else plan_cari)(conn, aktarim_oku(tur, body))
    imza = hashlib.sha256(json.dumps(plan, sort_keys=True).encode()).hexdigest()
    return tur, plan, imza


def aktarim_kar(conn):
    k = api_kar_zarar(conn, {"bas": "2000-01-01", "bit": (dt.date.today() + dt.timedelta(days=30)).isoformat()}, {})
    eksi = conn.execute("SELECT COUNT(*) FROM (SELECT SUM(miktar) m FROM stok_hareketleri GROUP BY urun_id) WHERE m < -0.0001").fetchone()[0]
    return {"brut_kar": k["brut_kar"], "bilinmeyen": k["bilinmeyen_satis"], "eksi": eksi}


@route("POST", r"/api/aktarim/onizle")
def api_aktarim_onizle(conn, q, body):
    tur, plan, imza = aktarim_hazirla(conn, body)
    out = {"plan": plan, "imza": imza}
    if tur == "urun":
        out["once"] = aktarim_kar(conn)
        try:
            aktarim_uygula(conn, tur, plan)
            out["sonra"] = aktarim_kar(conn)
        finally:
            conn.rollback()  # önizleme hiçbir şey yazmaz
    return out


@route("POST", r"/api/aktarim")
def api_aktarim(conn, q, body):
    tur, plan, imza = aktarim_hazirla(conn, body)
    if imza != body.get("imza"):
        raise ApiError("Önizlemeden sonra kayıtlar değişmiş. Dosyayı yeniden seçip önizlemeye bakın.")
    n = sum(p["islem"] in ("yeni", "guncelle") for p in plan)
    if not n:
        raise ApiError("Aktarılacak kayıt yok.")
    os.makedirs(BACKUP_DIR, exist_ok=True)
    yedek = f"aktarim-once-{dt.datetime.now():%Y-%m-%d-%H%M%S}.db"
    src, dst = sqlite3.connect(DB_PATH), sqlite3.connect(os.path.join(BACKUP_DIR, yedek))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    iz = aktarim_uygula(conn, tur, plan)
    conn.execute("INSERT INTO aktarimlar (tur, dosya, sayi, kayitlar, yedek, zaman) VALUES (?,?,?,?,?,?)",
                 (tur, os.path.basename(str(body.get("ad") or ""))[:150], n, json.dumps(iz), yedek, simdi()))
    return {"ok": True, "sayi": n}


def son_aktarim(conn, tur):
    return one(conn, "SELECT * FROM aktarimlar WHERE tur=? AND geri_alindi IS NULL ORDER BY id DESC LIMIT 1", (tur,))


@route("GET", r"/api/aktarim/son")
def api_aktarim_son(conn, q, body):
    a = son_aktarim(conn, q.get("tur"))
    return {"son": a and {k: a[k] for k in ("id", "dosya", "sayi", "zaman")}}


@route("POST", r"/api/aktarim/(\d+)/geri-al")
def api_aktarim_geri(conn, q, body, aid):
    a = one(conn, "SELECT * FROM aktarimlar WHERE id=?", (int(aid),))
    if not a or a["geri_alindi"]:
        raise ApiError("Bu aktarım zaten geri alınmış.")
    if son_aktarim(conn, a["tur"])["id"] != a["id"]:
        raise ApiError("Önce daha yeni aktarımı geri alın.")
    iz = json.loads(a["kayitlar"])
    for i in iz["stok"]:
        conn.execute("DELETE FROM stok_hareketleri WHERE id=? AND belge_id IS NULL", (i,))
    for i in iz["fis"]:
        conn.execute("DELETE FROM cari_fisler WHERE id=? AND devir=1", (i,))
    tablo = "urunler" if a["tur"] == "urun" else "cariler"
    for kid, alan, yeni, eski in iz["dolan"]:
        if alan in CRUD[tablo]["fields"]:
            conn.execute(f"UPDATE {tablo} SET {alan}=? WHERE id=? AND {alan}=?", (eski, kid, yeni))
    bagli = (("belge_kalemleri", "urun_id"), ("stok_hareketleri", "urun_id")) if a["tur"] == "urun" else (
        ("belgeler", "cari_id"), ("hareketler", "cari_id"), ("cekler", "cari_id"), ("cekler", "ciro_cari_id"), ("cari_fisler", "cari_id"),
        ("cari_fisler", "hedef_cari_id"), ("gorusmeler", "cari_id"), ("hatirlatmalar", "cari_id"))
    kalan = []
    for kid in iz["yeni"]:
        r = one(conn, f"SELECT {'ad' if a['tur'] == 'urun' else 'unvan'} AS ad FROM {tablo} WHERE id=?", (kid,))
        if not r:
            continue
        ek = a["tur"] == "cari" and one(conn, "SELECT id FROM ekler WHERE kaynak IN ('cari','cari_foto') AND kaynak_id=?", (kid,))
        if ek or any(one(conn, f"SELECT 1 AS v FROM {t} WHERE {k}=? LIMIT 1", (kid,)) for t, k in bagli):
            kalan.append(r["ad"])
        else:
            conn.execute(f"DELETE FROM {tablo} WHERE id=?", (kid,))
    conn.execute("UPDATE aktarimlar SET geri_alindi=? WHERE id=?", (simdi(), a["id"]))
    return {"ok": True, "kalan": kalan}


# --------------------------------------------------------------------------- giriş şifresi
# Tek şifre. Şifrenin kendisi değil geri çevrilemeyen özeti saklanır; oturum bellekte tutulur (program kapanınca biter).
ILK_SIFRE = "1923"
OTURUM_SURE = 20 * 60
OTURUMLAR = {}          # anahtar -> son istek zamanı
GIRIS_DENEME = [0, 0.0]  # yanlış deneme sayısı, bekleme bitişi
CEREZ = f"tnr_oturum_{PORT}"


def sifre_ozet(metin, tuz=None):
    tuz = tuz or secrets.token_hex(16)
    return tuz + "$" + hashlib.pbkdf2_hmac("sha256", metin.encode("utf-8"), bytes.fromhex(tuz), 300_000).hex()


def sifre_dogru(metin, kayit):
    return bool(kayit) and hmac.compare_digest(sifre_ozet(str(metin or ""), kayit.split("$")[0]), kayit)


def ic_ayar(conn, k, v=None):
    if v is not None:
        conn.execute("INSERT INTO ayarlar VALUES (?, ?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger", (k, v))
        return v
    r = conn.execute("SELECT deger FROM ayarlar WHERE anahtar=?", (k,)).fetchone()
    return r[0] if r else None


def giris_hazirla(conn):
    if ic_ayar(conn, "_giris_ozet") is None:
        ic_ayar(conn, "_giris_ozet", sifre_ozet(ILK_SIFRE))
        ic_ayar(conn, "_giris_ilk", "1")
        ic_ayar(conn, "_giris_acik", "1")


ISTEK = threading.local()  # o anki isteği yapan kullanıcı


def oturum_gecerli(anahtar):
    """Geçerli oturumun kullanıcı numarası (0: ana yönetici); oturum yoksa None"""
    simdi_ = time.monotonic()
    for k in [k for k, t in list(OTURUMLAR.items()) if simdi_ - t[0] > OTURUM_SURE]:
        OTURUMLAR.pop(k, None)
    if anahtar and anahtar in OTURUMLAR:
        OTURUMLAR[anahtar][0] = simdi_
        return OTURUMLAR[anahtar][1]
    return None


def oturum_ac(uid=0):
    k = secrets.token_urlsafe(32)
    OTURUMLAR[k] = [time.monotonic(), uid]
    return k


def oturum_kapat(uid):
    for k in [k for k, t in list(OTURUMLAR.items()) if t[1] == uid]:
        OTURUMLAR.pop(k, None)


def kullanici_getir(conn, uid):
    """{'id','ad','rol','y','ilk'}; kapatılmış ya da silinmişse None"""
    if uid == 0:
        return {"id": 0, "ad": ic_ayar(conn, "_giris_yonetici_ad") or "Yönetici", "rol": "yonetici", "y": yetki.duzelt("yonetici", {}), "ilk": 0}
    r = one(conn, "SELECT * FROM kullanicilar WHERE id=? AND aktif=1", (uid,))
    if not r:
        return None
    return {"id": r["id"], "ad": r["ad"], "rol": r["rol"], "y": yetki.duzelt(r["rol"], json.loads(r["yetki"] or "{}")), "ilk": r["ilk"]}


def sifre_dene(metin, kayit, hata="Şifre yanlış."):
    if time.monotonic() < GIRIS_DENEME[1]:
        raise ApiError(f"Çok fazla yanlış deneme. {int(GIRIS_DENEME[1] - time.monotonic()) + 1} saniye sonra yeniden deneyin.", 429)
    if sifre_dogru(metin, kayit):
        GIRIS_DENEME[0] = 0
        return
    GIRIS_DENEME[0] += 1
    if GIRIS_DENEME[0] >= 5:
        GIRIS_DENEME[0], GIRIS_DENEME[1] = 0, time.monotonic() + 60
    raise ApiError(hata, 403)


def giris_dene(conn, metin, alan):
    if alan == "_giris_kurtarma":
        metin = re.sub(r"[^A-Z0-9]", "", str(metin or "").upper())
    sifre_dene(metin, ic_ayar(conn, alan), "Şifre yanlış." if alan == "_giris_ozet" else "Kurtarma kodu yanlış.")


def yeni_sifre_yaz(conn, yeni):
    yeni = str(yeni or "")
    if not 4 <= len(yeni) <= 100:
        raise ApiError("Şifre en az 4 karakter olmalı.")
    if yeni == ILK_SIFRE:
        raise ApiError("1923 herkesin bildiği ilk şifre; başka bir şifre seçin.")
    kod = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(16))
    ic_ayar(conn, "_giris_ozet", sifre_ozet(yeni))
    ic_ayar(conn, "_giris_kurtarma", sifre_ozet(kod))
    ic_ayar(conn, "_giris_ilk", "0")
    OTURUMLAR.clear()
    return "-".join(kod[i:i + 4] for i in range(0, 16, 4))


def giris_durumu(conn):
    return {"demo": DEMO, "acik": ic_ayar(conn, "_giris_acik") == "1", "ilk": ic_ayar(conn, "_giris_ilk") == "1", "kurtarma": bool(ic_ayar(conn, "_giris_kurtarma")),
            "kullanicilar": [{"id": 0, "ad": kullanici_getir(conn, 0)["ad"]}] + rows(conn.execute("SELECT id, ad FROM kullanicilar WHERE aktif=1 ORDER BY ad"))}


def giris_ok(conn, uid):
    k = kullanici_getir(conn, uid)
    if uid:
        conn.execute("UPDATE kullanicilar SET son_giris=? WHERE id=?", (simdi(), uid))
    gunluk_ekle(conn, k, "Giriş", "Programa girdi")
    return {**giris_durumu(conn), "ilk": bool(k["ilk"]) if uid else ic_ayar(conn, "_giris_ilk") == "1", "ben": ben_bilgi(k), "_oturum": oturum_ac(uid)}


def ben_bilgi(k):
    return {"id": k["id"], "ad": k["ad"], "rol": k["rol"], "rol_ad": yetki.ROLLER[k["rol"]][0], "y": k["y"], "ilk": k["ilk"]}


@route("GET", r"/api/giris")
def api_giris_durum(conn, q, body):
    k = getattr(ISTEK, "k", None)
    return {**giris_durumu(conn), "ben": ben_bilgi(k) if k else None}


@route("POST", r"/api/giris")
def api_giris(conn, q, body):
    uid = int(body.get("kullanici") or 0)
    if not uid:
        giris_dene(conn, body.get("sifre"), "_giris_ozet")
    else:
        r = one(conn, "SELECT ozet FROM kullanicilar WHERE id=? AND aktif=1", (uid,))
        sifre_dene(body.get("sifre"), r["ozet"] if r else None)
    return giris_ok(conn, uid)


@route("POST", r"/api/giris/kilitle")
def api_giris_kilitle(conn, q, body):
    OTURUMLAR.clear()
    return {"ok": True}


@route("POST", r"/api/giris/kurtar")
def api_giris_kurtar(conn, q, body):
    giris_dene(conn, body.get("kod"), "_giris_kurtarma")
    return {"kod": yeni_sifre_yaz(conn, body.get("yeni")), "_oturum": oturum_ac()}


def kullanici_sifre(yeni):
    yeni = str(yeni or "")
    if not 4 <= len(yeni) <= 100:
        raise ApiError("Şifre en az 4 karakter olmalı.")
    return sifre_ozet(yeni)


@route("POST", r"/api/sifre-degistir")
def api_sifre_degistir(conn, q, body):
    k = ISTEK.k
    if k["id"]:
        r = one(conn, "SELECT ozet FROM kullanicilar WHERE id=?", (k["id"],))
        sifre_dene(body.get("eski"), r["ozet"])
        if sifre_dogru(body.get("yeni"), r["ozet"]):
            raise ApiError("Yeni şifre eskisinden farklı olmalı.")
        conn.execute("UPDATE kullanicilar SET ozet=?, ilk=0 WHERE id=?", (kullanici_sifre(body.get("yeni")), k["id"]))
        oturum_kapat(k["id"])
        return {"ok": True, "_oturum": oturum_ac(k["id"])}
    giris_dene(conn, body.get("eski"), "_giris_ozet")
    return {"kod": yeni_sifre_yaz(conn, body.get("yeni")), "_oturum": oturum_ac()}


@route("POST", r"/api/sifre-ac-kapa")
def api_sifre_ac_kapa(conn, q, body):
    giris_dene(conn, body.get("sifre"), "_giris_ozet")
    if not body.get("acik") and one(conn, "SELECT id FROM kullanicilar WHERE aktif=1 LIMIT 1", ()):
        raise ApiError("Başka kullanıcılar varken şifre kapatılamaz; herkes yönetici gibi girebilirdi. Önce kullanıcıları kapatın.")
    ic_ayar(conn, "_giris_acik", "1" if body.get("acik") else "0")
    return {**giris_durumu(conn), "_oturum": oturum_ac(ISTEK.k["id"])}


# --- kullanıcılar (yalnız yönetici; kuralı yetki.py'de olmadığı için diğerlerine kapalı)
def kullanici_satir(r):
    return {"id": r["id"], "ad": r["ad"], "kullanici_adi": r["kullanici_adi"], "rol": r["rol"], "y": yetki.duzelt(r["rol"], json.loads(r["yetki"] or "{}")),
            "aktif": r["aktif"], "ilk": r["ilk"], "son_giris": r["son_giris"]}


@route("GET", r"/api/kullanicilar")
def api_kullanicilar(conn, q, body):
    return {"liste": [kullanici_satir(r) for r in rows(conn.execute("SELECT * FROM kullanicilar ORDER BY aktif DESC, ad"))],
            "yonetici_ad": kullanici_getir(conn, 0)["ad"], "kutular": yetki.KUTULAR, "roller": [[k, v[0], v[1]] for k, v in yetki.ROLLER.items()],
            "hazir": ic_ayar(conn, "_giris_acik") == "1" and ic_ayar(conn, "_giris_ilk") != "1"}


def kullanici_oku(conn, body, uid=0):
    ad = str(body.get("ad") or "").strip()[:60]
    ka = str(body.get("kullanici_adi") or ad).strip()[:40]
    rol = body.get("rol")
    if not ad:
        raise ApiError("Ad soyad yazın.")
    if rol not in yetki.ROLLER:
        raise ApiError("Görev seçin.")
    if one(conn, "SELECT id FROM kullanicilar WHERE id<>? AND (lower(kullanici_adi)=lower(?) OR lower(ad)=lower(?))", (uid, ka, ad)):
        raise ApiError("Bu adla başka bir kullanıcı var.")
    return ad, ka, rol, json.dumps(yetki.duzelt(rol, body.get("y")))


@route("POST", r"/api/kullanicilar")
def api_kullanici_ekle(conn, q, body):
    if ic_ayar(conn, "_giris_acik") != "1" or ic_ayar(conn, "_giris_ilk") == "1":
        raise ApiError("Önce kendi yönetici şifrenizi belirleyin (Ayarlar → Şifre ve yedek) ve şifreyi açık tutun.")
    ad, ka, rol, yt = kullanici_oku(conn, body)
    conn.execute("INSERT INTO kullanicilar (ad, kullanici_adi, ozet, rol, yetki, aktif, ilk, olusturma) VALUES (?,?,?,?,?,1,1,?)",
                 (ad, ka, kullanici_sifre(body.get("sifre")), rol, yt, simdi()))
    return api_kullanicilar(conn, q, body)


@route("PUT", r"/api/kullanicilar/(\d+)")
def api_kullanici_guncelle(conn, q, body, uid):
    uid = int(uid)
    r = one(conn, "SELECT * FROM kullanicilar WHERE id=?", (uid,))
    if not r:
        raise ApiError("Kullanıcı bulunamadı.", 404)
    if uid == ISTEK.k["id"] and ("aktif" in body and not body["aktif"] or body.get("rol", r["rol"]) != r["rol"]):
        raise ApiError("Kendi görevinizi değiştiremez ya da kendinizi kapatamazsınız.")
    ad, ka, rol, yt = kullanici_oku(conn, {**kullanici_satir(r), **body}, uid)
    conn.execute("UPDATE kullanicilar SET ad=?, kullanici_adi=?, rol=?, yetki=?, aktif=? WHERE id=?", (ad, ka, rol, yt, 1 if body.get("aktif", r["aktif"]) else 0, uid))
    if body.get("sifre"):
        conn.execute("UPDATE kullanicilar SET ozet=?, ilk=1 WHERE id=?", (kullanici_sifre(body["sifre"]), uid))
    if body.get("sifre") or not body.get("aktif", r["aktif"]):
        oturum_kapat(uid)
    return api_kullanicilar(conn, q, body)


@route("PUT", r"/api/kullanicilar/yonetici")
def api_yonetici_ad(conn, q, body):
    ic_ayar(conn, "_giris_yonetici_ad", str(body.get("ad") or "").strip()[:60] or "Yönetici")
    return api_kullanicilar(conn, q, body)


@route("GET", r"/api/gunluk")
def api_gunluk(conn, q, body):
    where, a = "WHERE 1=1", []
    if q.get("kullanici"):
        where += " AND kullanici_id=?"; a.append(int(q["kullanici"]))
    if q.get("bas"):
        where += " AND zaman>=?"; a.append(check_date(q["bas"]))
    if q.get("bit"):
        where += " AND zaman<=?"; a.append(check_date(q["bit"]) + " 99")
    if q.get("ara"):
        where += " AND (ozet LIKE ? OR islem LIKE ?)"; a += [f"%{q['ara']}%"] * 2
    return gunluk_bag(conn, rows(conn.execute(f"SELECT * FROM gunluk {where} ORDER BY id DESC LIMIT 500", a)))


def gunluk_bag(conn, lst):
    """Sonradan silinen kayda giden bağlantı Silinenler'e çevrilir ("belge bulunamadı" çıkmasın)"""
    for x in lst:
        m = re.fullmatch(r"#/(belge|cari)/(\d+)", x.get("git") or "")
        if m and not one(conn, f"SELECT id FROM {'belgeler' if m[1] == 'belge' else 'cariler'} WHERE id=?", (int(m[2]),)):
            x["git"], x["silindi"] = "#/silinenler", True
    return lst


def yonetici_listesi(conn):
    return [{"id": 0, "ad": kullanici_getir(conn, 0)["ad"]}] + rows(conn.execute("SELECT id, ad FROM kullanicilar WHERE aktif=1 AND rol='yonetici' ORDER BY ad"))


def yonetici_onayi(conn, baslik):
    """Başlık: base64("kullanıcı_no:şifre"). Doğruysa onaylayan yöneticinin adı"""
    try:
        kim, _, sifre = base64.b64decode(baslik).decode("utf-8").partition(":")
        kim = int(kim or 0)
    except (ValueError, UnicodeDecodeError):
        raise ApiError("Onay okunamadı.", 403)
    if kim:
        r = one(conn, "SELECT ad, ozet FROM kullanicilar WHERE id=? AND aktif=1 AND rol='yonetici'", (kim,))
        sifre_dene(sifre, r["ozet"] if r else None, "Yönetici şifresi yanlış.")
        return r["ad"]
    sifre_dene(sifre, ic_ayar(conn, "_giris_ozet"), "Yönetici şifresi yanlış.")
    return kullanici_getir(conn, 0)["ad"]


def degisiklik_ozeti(conn, m, p, body):
    """Onay penceresinde gösterilecek: hangi kayıt, ne değişecek"""
    x = re.fullmatch(r"(belgeler|" + "|".join(GUNLUK_TABLO) + r")/(\d+)(?:/(durum|vazgec))?", p)
    if not x:
        return []
    once = gunluk_once(conn, "PUT", f"{x[1]}/{x[2]}") or {}
    if x[1] == "belgeler":
        bas = f"{BELGE_TURLERI.get(once.get('tur'), 'Belge')} {once.get('no') or ''} · {once.get('cari_unvan') or ''} · {gunluk_tl(once.get('genel_toplam'))}"
        if m == "DELETE":
            return [bas, "Belge silinecek."]
        if x[3] == "durum":
            return [bas, f"Durum değişecek: {body.get('durum')}"]
        if x[3] == "vazgec":
            return [bas, "Vazgeçilen ürün girilecek."]
        yeni = [{"id": int(k["id"]) if str(k.get("id") or "").isdigit() else None, "aciklama": k.get("aciklama") or "", "miktar": num(k.get("miktar")),
                 "birim": k.get("birim"), "birim_fiyat": num(k.get("birim_fiyat"))} for k in body.get("kalemler") or [] if k.get("aciklama") or k.get("urun_id")]
        return [bas] + (kalem_farki(once.get("_kalemler") or [], yeni) or ["Ürünler aynı; tarih, vade ya da açıklama değişiyor."])
    ad = GUNLUK_TABLO[x[1]]
    bas = " · ".join(str(z) for z in (ad, HAREKET_ADI.get(once.get("tur")) if x[1] == "hareketler" else once.get("unvan") or once.get("ad"),
                                       gunluk_tl(once["tutar"]) if once.get("tutar") else None, once.get("tarih") and "tarih " + once["tarih"]) if z)
    if m == "DELETE":
        return [bas, "Kayıt silinecek."]
    return [bas] + [f"{f}: {once.get(f) if once.get(f) not in (None, '') else 'boş'} → {v if v not in (None, '') else 'boş'}"
                    for f, v in body.items() if f in once and str(once.get(f) or "") != str(v or "")][:8]


def gunluk_ekle(conn, k, islem, ozet="", git=None):
    onaylayan = getattr(ISTEK, "onaylayan", None)
    if onaylayan and k and islem not in ("Giriş",):
        ozet = f"{ozet} · Onaylayan: {onaylayan}" if ozet else f"Onaylayan: {onaylayan}"
    conn.execute("INSERT INTO gunluk (zaman, kullanici_id, kullanici, islem, ozet, git) VALUES (?,?,?,?,?,?)",
                 (simdi(), k["id"] if k else None, k["ad"] if k else "", islem, (ozet or "")[:1500], git))


GUNLUK_TABLO = {"cariler": "Cari", "urunler": "Ürün", "hesaplar": "Kasa / banka hesabı", "hareketler": "Para hareketi", "stok_hareketleri": "Stok hareketi",
                "cekler": "Çek / senet", "cari_fisler": "Cari fiş", "hatirlatmalar": "Hatırlatma", "gorusmeler": "Görüşme"}
GUNLUK_YOL = [(r"belgeler/\d+/tahsilat", "Faturadan tahsilat / ödeme"), (r"belgeler/\d+/donustur", "Belge çevirme"), (r"belgeler/\d+/durum", "Belge durumu"),
              (r"belgeler/\d+/vazgec", "Vazgeçilen ürün"), (r"belgeler/\d+/iade-odeme", "Geri verilen para"), (r"cari-tahsilat", "Tahsilat / ödeme"), (r"silinenler/\d+/geri-al", "Silineni geri alma"),
              (r"cekler/toplu", "Toplu çek / senet"), (r"cekler/\d+/islem", "Çek / senet işlemi"), (r"ekler", "Evrak ekleme"), (r"ekler/\d+", "Evrak silme"), (r"ayarlar", "Ayarlar"),
              (r"resmi(/\d+)?", "Resmî fatura bilgisi"), (r"aktarim", "Excel aktarımı"), (r"aktarim/\d+/geri-al", "Excel aktarımını geri alma"), (r"personel(/.*)?|personel-hareket/\d+", "Personel"),
              (r"kredi(ler|-taksit)(/.*)?", "Kredi"), (r"kullanicilar(/.*)?", "Kullanıcı"), (r"gun-sonu", "Gün sonu kapatıldı"), (r"sifre-(degistir|ac-kapa)", "Şifre"), (r"eposta-(gonder|yaz|test)", "E-posta gönderme")]
GUNLUK_YOK = ("bildirim/gordum", "giris", "giris/kilitle", "giris/kurtar", "pdf", "excel", "whatsapp-hazirla", "aktarim/onizle")


def gunluk_once(conn, m, p):
    """Değişiklikten önceki kayıt (neyin değiştiği yazılabilsin)"""
    x = re.fullmatch(r"(belgeler|" + "|".join(GUNLUK_TABLO) + r")/(\d+)", p)
    if m not in ("PUT", "DELETE") or not x:
        return None
    if x[1] == "belgeler":
        b = one(conn, "SELECT b.*, c.unvan AS cari_unvan FROM belgeler b JOIN cariler c ON c.id=b.cari_id WHERE b.id=?", (int(x[2]),))
        if b:
            b["_kalemler"] = rows(conn.execute("SELECT id, aciklama, miktar, birim, birim_fiyat FROM belge_kalemleri WHERE belge_id=? ORDER BY sira, id", (b["id"],)))
        return b
    return one(conn, f"SELECT * FROM {x[1]} WHERE id=?", (int(x[2]),))


def kalem_farki(eski, yeni):
    """Düzenlenen belgede satır satır ne değişti"""
    sayi_ = lambda v: f"{float(v or 0):g}".replace(".", ",")
    y = {k["id"]: k for k in yeni if k.get("id")}
    out = [f"{k['aciklama']} satırı silindi ({sayi_(k['miktar'])} {k['birim'] or ''})".replace(" )", ")") for k in eski if k["id"] not in y]
    for k in eski:
        n = y.get(k["id"])
        if not n:
            continue
        if abs((n["miktar"] or 0) - (k["miktar"] or 0)) > 1e-9:
            out.append(f"{k['aciklama']}: miktar {sayi_(k['miktar'])} → {sayi_(n['miktar'])}")
        if abs((n["birim_fiyat"] or 0) - (k["birim_fiyat"] or 0)) > 1e-9:
            out.append(f"{k['aciklama']}: fiyat {gunluk_tl(k['birim_fiyat'])} → {gunluk_tl(n['birim_fiyat'])}")
    eski_id = {k["id"] for k in eski}
    out += [f"{k['aciklama']} satırı eklendi ({sayi_(k['miktar'])} {k.get('birim') or ''})".replace(" )", ")") for k in yeni if k.get("id") not in eski_id]
    return out


def gunluk_tl(n):
    return f"{float(n or 0):,.2f}".replace(",", "x").replace(".", ",").replace("x", ".") + " ₺"


def gunluk_yaz(conn, k, m, p, body, res, once):
    if m == "GET" or p in GUNLUK_YOK:
        return
    fiil = {"POST": "ekledi", "PUT": "değiştirdi", "DELETE": "sildi"}[m]
    x = re.fullmatch(r"belgeler(?:/(\d+))?", p)
    if x:
        b = res if isinstance(res, dict) and res.get("no") else once or {}
        ek = f" · tutar {gunluk_tl(once['genel_toplam'])} → {gunluk_tl(b.get('genel_toplam'))}" if m == "PUT" and once and once["genel_toplam"] != b.get("genel_toplam") else f" · {gunluk_tl(b.get('genel_toplam'))}"
        if m == "PUT" and once and isinstance(res, dict):
            ek += "".join(" · " + z for z in kalem_farki(once.get("_kalemler") or [], res.get("kalemler") or []))
        return gunluk_ekle(conn, k, f"{BELGE_TURLERI.get(b.get('tur'), 'Belge')} {fiil}", f"{b.get('no') or ''} · {b.get('cari_unvan') or ''}{ek}", f"#/belge/{b['id']}" if b.get("id") and m != "DELETE" else None)
    x = re.fullmatch("(" + "|".join(GUNLUK_TABLO) + r")(?:/(\d+))?", p)
    if x:
        r = res if isinstance(res, dict) and res.get("id") else {}
        kayit = {**(once or {}), **r}
        ad = kayit.get("unvan") or kayit.get("ad") or kayit.get("baslik") or ""
        if x[1] == "hareketler":
            ad = HAREKET_ADI.get(kayit.get("tur"), "")
        cari = one(conn, "SELECT unvan FROM cariler WHERE id=?", (kayit["cari_id"],)) if kayit.get("cari_id") and x[1] != "cariler" else None
        urun = one(conn, "SELECT ad FROM urunler WHERE id=?", (kayit["urun_id"],)) if kayit.get("urun_id") else None
        parca = [ad, cari and cari["unvan"], urun and urun["ad"], gunluk_tl(kayit["tutar"]) if kayit.get("tutar") else None]
        if x[1] == "stok_hareketleri":
            parca.append(f"miktar {kayit.get('miktar'):g}" if isinstance(kayit.get("miktar"), (int, float)) else None)
        if m == "PUT" and once:
            parca += [f"{f}: {once.get(f) if once.get(f) not in (None, '') else 'boş'} → {r.get(f) if r.get(f) not in (None, '') else 'boş'}" for f in once
                      if f in r and f not in ("foto_ek_id",) and str(once.get(f) or "") != str(r.get(f) or "")][:4]
        return gunluk_ekle(conn, k, f"{GUNLUK_TABLO[x[1]]} {fiil}", " · ".join(str(z) for z in parca if z),
                           f"#/cari/{kayit['id']}" if x[1] == "cariler" and m != "DELETE" else f"#/cari/{kayit['cari_id']}" if kayit.get("cari_id") else None)
    ad = next((a for rx, a in GUNLUK_YOL if re.fullmatch(rx, p)), p)
    ozet, git = "", None
    if p == "cari-tahsilat":
        c = one(conn, "SELECT unvan FROM cariler WHERE id=?", (int(body.get("cari_id") or 0),))
        ad = "Tahsilat ekledi" if body.get("tur") == "tahsilat" else "Ödeme ekledi"
        ozet = f"{c['unvan'] if c else ''} · " + " + ".join(f"{z['yontem_ad']} {gunluk_tl(z['tutar'])}" for z in res.get("kayitlar", []))
        git = f"#/cari/{body.get('cari_id')}"
    elif isinstance(res, dict) and res.get("no") and res.get("tur") in BELGE_TURLERI:
        ozet, git = f"{res['no']} · {res.get('cari_unvan') or ''}", f"#/belge/{res['id']}"
        if p.endswith("/tahsilat"):
            ozet += " · " + gunluk_tl(sum(num(z.get("tutar")) for z in body.get("odemeler") or []))
    elif p.startswith("kullanicilar"):
        ad_ = re.search(r"/(\d+)$", p)
        ad_ = one(conn, "SELECT ad FROM kullanicilar WHERE id=?", (int(ad_[1]),)) if ad_ else None
        ozet = str(body.get("ad") or (ad_ and ad_["ad"]) or "") + (" · kapatıldı" if body.get("aktif") == 0 else "") + (" · yeni şifre verildi" if body.get("sifre") else "")
    elif p == "gun-sonu" and isinstance(res, dict) and res.get("kapanis"):
        g = res["kapanis"]
        ozet = f"{res['kasa']['ad']} · {g['tarih']} · olması gereken {gunluk_tl(g['beklenen'])} · sayılan {gunluk_tl(g['sayilan'])}" + (f" · fark {gunluk_tl(g['fark'])}" if g["fark"] else " · tuttu") + (f" · {g['notu']}" if g["notu"] else "")
        git = "#/gun-sonu"
    elif p.startswith("ayarlar"):
        ozet = "Alanlar: " + ", ".join(list(body)[:6])
    elif p == "cekler/toplu":
        ozet = f"{len(body.get('cekler') or body.get('satirlar') or [])} kayıt"
    elif re.match(r"personel|kredi", p):
        ozet = " · ".join(str(z) for z in (body.get("ad") or (res.get("ad") if isinstance(res, dict) else None), body.get("tur"), gunluk_tl(body["tutar"]) if body.get("tutar") else None) if z)
    elif p == "ekler":
        ozet = str(body.get("ad") or "")
    elif p.startswith("eposta"):
        ozet = str(body.get("kime") or body.get("eposta") or "")
    gunluk_ekle(conn, k, ad, ozet, git)


# --- yöneticiye bildirim: başkalarının değiştirdiği / sildiği kayıtlar ("Gördüm" denene kadar)
BILDIRIM_KOSUL = """(islem LIKE '%değiştirdi%' OR islem LIKE '%sildi%' OR islem IN ('Silineni geri alma', 'Belge durumu', 'Vazgeçilen ürün', 'Evrak silme') OR ozet LIKE '%Onaylayan:%')"""


@route("GET", r"/api/bildirim")
def api_bildirim(conn, q, body):
    k = ISTEK.k
    son = int(ic_ayar(conn, f"_bildirim_{k['id']}") or 0)
    lst = rows(conn.execute(f"SELECT * FROM gunluk WHERE id>? AND COALESCE(kullanici_id, -1)<>? AND {BILDIRIM_KOSUL} ORDER BY id DESC LIMIT 100", (son, k["id"])))
    return {"liste": gunluk_bag(conn, lst), "son": max([x["id"] for x in lst], default=son)}


@route("POST", r"/api/bildirim/gordum")
def api_bildirim_gordum(conn, q, body):
    ic_ayar(conn, f"_bildirim_{ISTEK.k['id']}", str(int(body.get("son") or 0)))
    return {"ok": True}


# --- gün sonu: o günün satışı ödeme şekline göre, kasanın girişi / çıkışı ve akşam sayılan para
def gun_sonu_hesapla(conn, tarih, hesap_id=None):
    kasalar = rows(conn.execute("SELECT id, ad FROM hesaplar WHERE tur='kasa' AND aktif=1 ORDER BY id"))
    if not kasalar:
        raise ApiError("Kasa tanımlı değil. Önce Kasa ve Banka ekranından bir kasa açın.")
    h = next((k for k in kasalar if k["id"] == int(hesap_id or 0)), kasalar[0])
    tek = lambda sql, a: conn.execute(sql, a).fetchone()[0] or 0
    satis = r2(tek("SELECT SUM(genel_toplam) FROM belgeler WHERE tur IN ('satis_fatura','perakende_fatura') AND tarih=?", (tarih,)))
    iade = r2(tek("SELECT SUM(genel_toplam) FROM belgeler WHERE tur='satis_iade' AND tarih=?", (tarih,)))
    pesin = {r["yontem"]: r2(r["t"]) for r in rows(conn.execute("""SELECT COALESCE(h.yontem, 'nakit') AS yontem, SUM(h.tutar) AS t FROM hareketler h JOIN belgeler b ON b.id = h.belge_id
        WHERE h.tur='tahsilat' AND h.tarih=? AND b.tarih=? AND b.tur IN ('satis_fatura','perakende_fatura') GROUP BY 1""", (tarih, tarih)))}
    cek = r2(tek("""SELECT SUM(k.tutar) FROM cekler k JOIN belgeler b ON b.id = k.belge_id WHERE k.yon='alinan' AND k.tarih=? AND b.tarih=?
                    AND b.tur IN ('satis_fatura','perakende_fatura')""", (tarih, tarih)))
    if cek:
        pesin["cek"] = cek
    tahsilat = {r["yontem"]: r2(r["t"]) for r in rows(conn.execute("""SELECT COALESCE(h.yontem, 'nakit') AS yontem, SUM(h.tutar) AS t FROM hareketler h LEFT JOIN belgeler b ON b.id = h.belge_id
        WHERE h.tur='tahsilat' AND h.tarih=? AND (b.id IS NULL OR b.tarih<>?) GROUP BY 1""", (tarih, tarih)))}
    cek2 = r2(tek("""SELECT SUM(k.tutar) FROM cekler k LEFT JOIN belgeler b ON b.id = k.belge_id WHERE k.yon='alinan' AND k.tarih=? AND (b.id IS NULL OR b.tarih<>?)""", (tarih, tarih)))
    if cek2:
        tahsilat["cek"] = cek2
    acilis = r2(tek("SELECT acilis_bakiye FROM hesaplar WHERE id=?", (h["id"],)) + tek("SELECT SUM(giris) - SUM(cikis) FROM v_hesap_hareket WHERE hesap_id=? AND tarih<?", (h["id"], tarih)))
    hareket = rows(conn.execute("""SELECT v.*, c.unvan AS cari_unvan FROM v_hesap_hareket v LEFT JOIN cariler c ON c.id = v.cari_id
                                   WHERE v.hesap_id=? AND v.tarih=? ORDER BY v.hareket_id""", (h["id"], tarih)))
    giris, cikis = r2(sum(x["giris"] for x in hareket)), r2(sum(x["cikis"] for x in hareket))
    for x in hareket:
        x["ad"] = HAREKET_ADI.get(x["tur"], "Virman (giriş)" if x["tur"] == "virman_giris" else x["tur"])
    kapanis = one(conn, "SELECT * FROM gun_sonu WHERE tarih=? AND hesap_id=?", (tarih, h["id"]))
    return {"tarih": tarih, "kasa": h, "kasalar": kasalar, "satis": satis, "iade": iade, "pesin": pesin, "veresiye": r2(satis - sum(pesin.values())),
            "tahsilat": tahsilat, "acilis": acilis, "giris": giris, "cikis": cikis, "beklenen": r2(acilis + giris - cikis), "hareketler": hareket, "kapanis": kapanis}


@route("GET", r"/api/gun-sonu")
def api_gun_sonu(conn, q, body):
    tarih = check_date(q.get("tarih") or today())
    if tarih > today():
        raise ApiError("İleri bir tarihin gün sonu yapılamaz.")
    r = gun_sonu_hesapla(conn, tarih, q.get("hesap_id"))
    r["gecmis"] = rows(conn.execute("SELECT g.*, h.ad AS kasa_ad FROM gun_sonu g JOIN hesaplar h ON h.id = g.hesap_id ORDER BY g.tarih DESC, g.id DESC LIMIT 30"))
    return r


@route("POST", r"/api/gun-sonu")
def api_gun_sonu_kapat(conn, q, body):
    tarih = check_date(body.get("tarih") or today())
    if tarih > today():
        raise ApiError("İleri bir tarihin gün sonu yapılamaz.")
    r = gun_sonu_hesapla(conn, tarih, body.get("hesap_id"))
    if body.get("sayilan") in (None, ""):
        raise ApiError("Saydığınız parayı yazın.")
    sayilan = r2(num(body.get("sayilan")))
    if sayilan < 0:
        raise ApiError("Sayılan para eksi olamaz.")
    fark, notu = r2(sayilan - r["beklenen"]), (body.get("notu") or "").strip()[:300] or None
    k = getattr(ISTEK, "k", None)
    conn.execute("""INSERT INTO gun_sonu (tarih, hesap_id, beklenen, sayilan, fark, notu, kullanici, olusturma) VALUES (?,?,?,?,?,?,?,?)
                    ON CONFLICT(tarih, hesap_id) DO UPDATE SET beklenen=excluded.beklenen, sayilan=excluded.sayilan, fark=excluded.fark, notu=excluded.notu,
                    kullanici=excluded.kullanici, olusturma=excluded.olusturma""",
                 (tarih, r["kasa"]["id"], r["beklenen"], sayilan, fark, notu, k["ad"] if k else "", simdi()))
    return api_gun_sonu(conn, {"tarih": tarih, "hesap_id": r["kasa"]["id"]}, {})


@route("GET", r"/api/fiyat-kontrol")
def api_fiyat_kontrol(conn, q, body):
    """Yazılan net fiyat son alışın altında mı? Alış fiyatının kendisi verilmez."""
    r = api_urun_fiyatlari(conn, {"urun_id": q.get("urun_id"), "cari_id": "0", "yon": "alis"}, {})
    lst = [x for x in r["bu_cari"] + r["diger"] if (x["birim"] or "") == (q.get("birim") or "")]
    son = max(lst, key=lambda x: (x["tarih"], x["belge_id"]), default=None)
    return {"altinda": bool(son and son["net_fiyat"] and num(q.get("net")) < son["net_fiyat"] - 0.005)}


GIRIS_SERBEST = ("/api/giris", "/api/giris/kurtar")
PDF_SAHIP = {}  # PDF adı -> hazırlayan kullanıcı


# --------------------------------------------------------------------------- resmî fatura takibi
# "Faturası kesildi" işareti: hangi satışın / alışın resmî faturası hangi no, tarih ve tutarla kesildi. Cari, kasa ve stoğu etkilemez.

def resmi_temizle(conn):
    conn.execute("DELETE FROM resmi_faturalar WHERE id NOT IN (SELECT resmi_id FROM resmi_bag)")


def resmi_oku(body):
    tutar = r2(num(body.get("tutar")))
    if tutar <= 0:
        raise ApiError("Fatura tutarı sıfırdan büyük olmalı.")
    return (str(body.get("no") or "").strip()[:60] or None, check_date(body.get("tarih"), "Fatura tarihi"), tutar)


def resmi_dagit(conn, fid, idler, tutar, tamam):
    """Tutar en eski belgeden başlayarak dağıtılır; fazlası son belgeye yazılır."""
    if not idler or len(set(idler)) != len(idler):
        raise ApiError("En az bir belge seçin.")
    bl = []
    for i in idler:
        b = one(conn, f"""SELECT b.id, b.tur, b.cari_id, b.tarih, b.genel_toplam - {IADE_SQL} - COALESCE((SELECT SUM(x.tutar) FROM resmi_bag x WHERE x.belge_id = b.id), 0) AS kalan
                          FROM belgeler b WHERE b.id=?""", (i,))
        if not b or b["tur"] not in FATURA_TURLERI:
            raise ApiError("Resmî fatura yalnız satış, perakende ve alış belgelerine işlenir.")
        bl.append(b)
    if len({b["cari_id"] for b in bl}) > 1 or len({b["tur"] == "alis_fatura" for b in bl}) > 1:
        raise ApiError("Seçilen belgeler aynı carinin ve aynı yönde olmalı.")
    bl.sort(key=lambda b: (b["tarih"], b["id"]))
    for n, b in enumerate(bl):
        pay = tutar if n == len(bl) - 1 else r2(min(tutar, max(0, b["kalan"])))
        tutar = r2(tutar - pay)
        conn.execute("INSERT INTO resmi_bag VALUES (?,?,?)", (fid, b["id"], pay))
        conn.execute("UPDATE belgeler SET resmi_tamam=? WHERE id=?", (1 if tamam else None, b["id"]))


def resmi_belgeyle(conn, bid, body):
    """Fatura yazarken / düzenlerken girilen resmî faturalar; belgeyle aynı işlemde kaydedilir.
    resmi_liste belgenin tam listesidir: listede olmayan silinir. Birkaç belgeye bağlı fatura buradan değişmez."""
    if not isinstance(body.get("resmi_liste"), list):
        return
    b = one(conn, "SELECT id, tur FROM belgeler WHERE id=?", (bid,))
    if b["tur"] not in FATURA_TURLERI:
        return
    tek = {r[0] for r in conn.execute("""SELECT x.resmi_id FROM resmi_bag x WHERE x.belge_id=?
                                          AND (SELECT COUNT(*) FROM resmi_bag y WHERE y.resmi_id = x.resmi_id) = 1""", (bid,))}
    hepsi = {r[0] for r in conn.execute("SELECT resmi_id FROM resmi_bag WHERE belge_id=?", (bid,))}
    kalan = set()
    for f in body["resmi_liste"]:
        fid = int(f.get("id") or 0)
        if fid in hepsi - tek:
            continue
        no, tarih, tutar = resmi_oku(f)
        if fid and fid not in tek:
            raise ApiError("Resmî fatura kaydı değişmiş. Sayfayı yenileyip tekrar deneyin.")
        if fid:
            conn.execute("UPDATE resmi_faturalar SET no=?, tarih=?, tutar=? WHERE id=?", (no, tarih, tutar, fid))
            conn.execute("UPDATE resmi_bag SET tutar=? WHERE resmi_id=?", (tutar, fid))
        else:
            fid = conn.execute("INSERT INTO resmi_faturalar (no, tarih, tutar, olusturma) VALUES (?,?,?,?)", (no, tarih, tutar, simdi())).lastrowid
            conn.execute("INSERT INTO resmi_bag VALUES (?,?,?)", (fid, bid, tutar))
        kalan.add(fid)
    for fid in tek - kalan:
        conn.execute("DELETE FROM resmi_faturalar WHERE id=?", (fid,))
    conn.execute("UPDATE belgeler SET resmi_tamam=? WHERE id=?", (1 if body.get("resmi_tamam") and (kalan or hepsi - tek) else None, bid))


@route("POST", r"/api/resmi")
def api_resmi_ekle(conn, q, body):
    no, tarih, tutar = resmi_oku(body)
    fid = conn.execute("INSERT INTO resmi_faturalar (no, tarih, tutar, olusturma) VALUES (?,?,?,?)", (no, tarih, tutar, simdi())).lastrowid
    resmi_dagit(conn, fid, [int(i) for i in body.get("belgeler") or []], tutar, body.get("tamam"))
    return {"id": fid}


@route("PUT", r"/api/resmi/(\d+)")
def api_resmi_guncelle(conn, q, body, fid):
    fid = int(fid)
    no, tarih, tutar = resmi_oku(body)
    idler = [r[0] for r in conn.execute("SELECT belge_id FROM resmi_bag WHERE resmi_id=?", (fid,))]
    if not idler:
        raise ApiError("Kayıt bulunamadı.", 404)
    conn.execute("DELETE FROM resmi_bag WHERE resmi_id=?", (fid,))
    conn.execute("UPDATE resmi_faturalar SET no=?, tarih=?, tutar=? WHERE id=?", (no, tarih, tutar, fid))
    resmi_dagit(conn, fid, idler, tutar, body.get("tamam"))
    return {"id": fid}


@route("DELETE", r"/api/resmi/(\d+)")
def api_resmi_sil(conn, q, body, fid):
    conn.execute("UPDATE belgeler SET resmi_tamam=NULL WHERE id IN (SELECT belge_id FROM resmi_bag WHERE resmi_id=?)", (int(fid),))
    conn.execute("DELETE FROM resmi_faturalar WHERE id=?", (int(fid),))
    return {"ok": True}


# --------------------------------------------------------------------------- genel CRUD uçları (en sonda)

@route("GET", r"/api/" + TABLO_RX)
def api_liste(conn, q, body, table):
    return liste(conn, table, q)


@route("GET", r"/api/" + TABLO_RX + r"/(\d+)")
def api_getir(conn, q, body, table, rid):
    r = kayit_getir(conn, table, int(rid))
    if table == "urunler":
        r.update(maliyet_hesapla(conn)[1].get(r["id"], {}))
    return r


HAT_ALAN = {"baslik": "Hatırlatma", "tarih": "Tarih", "tekrar": "Tekrar", "aciklama": "Not", "tamamlandi": "Durum"}


def hat_iz(conn, islem, eski, yeni):
    """Hatırlatmanın ayak izi: ekle / guncelle / sil. Güncellemede yalnız değişen alanlar yazılır."""
    norm = lambda v: "" if v in (None, 0, "") else str(v)
    if islem == "guncelle":
        degisen = [{"k": k, "alan": ad, "eski": eski.get(k), "yeni": yeni.get(k)}
                   for k, ad in HAT_ALAN.items() if norm(eski.get(k)) != norm(yeni.get(k))]
        if not degisen:
            return
    else:
        kayit = yeni if islem == "ekle" else eski
        degisen = [{"k": k, "alan": ad, "deger": kayit.get(k)} for k, ad in HAT_ALAN.items() if norm(kayit.get(k))]
    k = yeni or eski
    conn.execute("INSERT INTO hatirlatma_gecmis (hatirlatma_id, islem, baslik, cari_id, degisen, zaman) VALUES (?,?,?,?,?,?)",
                 (k["id"], islem, k.get("baslik"), k.get("cari_id"), json.dumps(degisen, ensure_ascii=False), simdi()))


@route("GET", r"/api/hatirlatma-gecmis")
def api_hat_gecmis(conn, q, body):
    a, kosul_ = [], ""
    if q.get("hid"):
        kosul_, a = "WHERE g.hatirlatma_id = ?", [int(q.get("hid"))]
    l = rows(conn.execute(f"""SELECT g.*, c.unvan AS cari_unvan FROM hatirlatma_gecmis g LEFT JOIN cariler c ON c.id = g.cari_id
                              {kosul_} ORDER BY g.id DESC LIMIT 500""", a))
    for g in l:
        g["degisen"] = json.loads(g["degisen"] or "[]")
    return l


@route("POST", r"/api/" + TABLO_RX)
def api_ekle(conn, q, body, table):
    d = dogrula(conn, table, temizle(table, body))
    d["olusturma"] = simdi()
    cur = conn.execute(f"INSERT INTO {table} ({', '.join(d)}) VALUES ({', '.join('?' * len(d))})", list(d.values()))
    yeni = kayit_getir(conn, table, cur.lastrowid)
    if table == "hatirlatmalar":
        hat_iz(conn, "ekle", None, yeni)
    return yeni


def bagli_hareket_kontrol(conn, hid):
    """Personel, kredi ve perakende fiş paraları kendi ekranından yönetilir; buradan silinirse kasa ile o kayıt ayrışır."""
    b = one(conn, "SELECT b.* FROM hareketler h JOIN belgeler b ON b.id = h.belge_id WHERE h.id=?", (hid,))
    if b and carisiz_fis(conn, b):
        raise ApiError(f"Bu para {b['no']} perakende fişinin ödemesi. Fişi düzenleyerek değiştirin ya da fişi silin.")
    if b and perakende_iade(conn, b):
        raise ApiError(f"Bu para {b['no']} perakende iadesinin geri ödemesi. İadenin sayfasından değiştirin ya da iadeyi silin.")
    p = one(conn, "SELECT p.ad FROM personel_hareketleri x JOIN personeller p ON p.id = x.personel_id WHERE x.hareket_id=?", (hid,))
    if p:
        raise ApiError(f"Bu kayıt {p['ad']} personelinin ödemesi / avansı. Personel sayfasındaki hareketlerden silin.")
    k = one(conn, """SELECT k.ad FROM kredi_taksitleri t JOIN krediler k ON k.id = t.kredi_id WHERE t.hareket_id=?
                     UNION SELECT ad FROM krediler WHERE giris_hareket_id=?""", (hid, hid))
    if k:
        raise ApiError(f"Bu kayıt {k['ad']} kredisine bağlı. Krediler sayfasından işlem yapın (taksitte \"Geri al\").")


@route("PUT", r"/api/" + TABLO_RX + r"/(\d+)")
def api_guncelle(conn, q, body, table, rid):
    eski = kayit_getir(conn, table, int(rid))
    if table == "hareketler":
        bagli_hareket_kontrol(conn, eski["id"])
    birlesik = {**{k: eski.get(k) for k in CRUD[table]["fields"]}, **body}
    if table == "stok_hareketleri":
        if eski.get("belge_id"):
            raise ApiError("Faturadan gelen stok hareketi faturadan düzenlenir.")
        if "miktar" not in body:
            birlesik["miktar"] = abs(eski["miktar"])
    d = dogrula(conn, table, temizle(table, birlesik), eski)
    if table == "stok_hareketleri" and "miktar" not in body and d["tur"] == eski["tur"] and d["urun_id"] == eski["urun_id"]:
        d["miktar"] = eski["miktar"]  # yalnız not / tarih değişti; sayım farkı yeniden hesaplanmaz
    conn.execute(f"UPDATE {table} SET {', '.join(f'{k}=?' for k in d)} WHERE id=?", list(d.values()) + [int(rid)])
    yeni = kayit_getir(conn, table, int(rid))
    if table == "depolar" and yeni["ad"] != eski["ad"]:
        conn.execute("UPDATE urunler SET depo = ? WHERE depo = ?", (yeni["ad"], eski["ad"]))  # depo adı ürünlerde de değişir
    if table == "hatirlatmalar":
        hat_iz(conn, "guncelle", eski, yeni)
    return yeni


@route("DELETE", r"/api/" + TABLO_RX + r"/(\d+)")
def api_sil(conn, q, body, table, rid):
    eski = kayit_getir(conn, table, int(rid))
    if table == "cariler":
        # Hareket gören cari silinmez: önce hareketlerinin iptal edilmesi gerekir
        say = lambda sql: conn.execute(sql, (eski["id"],) * sql.count("?")).fetchone()[0]
        sayilar = [
            ("belge (teklif, sipariş, fatura)", say("SELECT COUNT(*) FROM belgeler WHERE cari_id=?")),
            ("tahsilat / ödeme", say("SELECT COUNT(*) FROM hareketler WHERE cari_id=?")),
            ("çek / senet", say("SELECT COUNT(*) FROM cekler WHERE cari_id=? OR ciro_cari_id=?")),
            ("borç / alacak / virman fişi", say("SELECT COUNT(*) FROM cari_fisler WHERE cari_id=? OR hedef_cari_id=?")),
        ]
        dolu = [f"{n} {ad}" for ad, n in sayilar if n]
        if dolu:
            raise ApiError(f"Hareket gören cari silinemez. {eski['unvan']} carisinin {', '.join(dolu)} kaydı var. "
                           "Silmek için önce bu kayıtları silmelisiniz.")
    if table == "hesaplar":
        if conn.execute("SELECT COUNT(*) FROM hesaplar WHERE bagli_hesap_id=?", (eski["id"],)).fetchone()[0]:
            raise ApiError("Bu bankaya bağlı POS veya kredi kartı tanımı var; önce onları silin.")
    if table == "hareketler":
        bagli_hareket_kontrol(conn, eski["id"])
    if table == "depolar":
        conn.execute("UPDATE urunler SET depo = NULL WHERE depo = ?", (eski["ad"],))  # ürünler silinmez, deposuz kalır
    if table == "hareketler" and eski.get("cek_id"):
        raise ApiError("Bu hareket çek/senet işleminden geliyor. Çek/Senet ekranında 'Geri al' kullanın.")
    if table == "stok_hareketleri" and eski.get("belge_id"):
        raise ApiError("Faturadan gelen stok hareketi silinemez; faturayı düzenleyin.")
    if table in ARSIVLENEN:
        cari = one(conn, "SELECT unvan FROM cariler WHERE id=?", (eski.get("cari_id"),)) if eski.get("cari_id") else None
        hesap = one(conn, "SELECT ad FROM hesaplar WHERE id=?", (eski.get("hesap_id"),)) if eski.get("hesap_id") else None
        hedef = None
        if eski.get("hedef_cari_id"):
            hedef = one(conn, "SELECT unvan FROM cariler WHERE id=?", (eski["hedef_cari_id"],))
        veri = {**eski, "cari_unvan": cari and cari["unvan"], "hesap_ad": hesap and hesap["ad"],
                "hedef_cari_unvan": hedef and hedef["unvan"]}
        arsivle(conn, ARSIVLENEN[table], eski.get("tur"), eski.get("no"), cari and cari["unvan"],
                eski.get("tarih"), eski.get("tutar"), veri, q)
    if table == "hatirlatmalar":
        hat_iz(conn, "sil", eski, None)
    conn.execute(f"DELETE FROM {table} WHERE id=?", (int(rid),))
    return {"ok": True}


# --------------------------------------------------------------------------- PDF, e-posta, WhatsApp

PDF_DIR = os.path.join(DATA_DIR, "pdf")
TARAYICI_YOLLARI = [
    os.environ.get("MUHASEBE_TARAYICI", ""),
    os.path.join(os.environ.get("ProgramFiles(x86)", ""), "Microsoft", "Edge", "Application", "msedge.exe"),
    os.path.join(os.environ.get("ProgramFiles", ""), "Microsoft", "Edge", "Application", "msedge.exe"),
    os.path.join(os.environ.get("ProgramFiles", ""), "Google", "Chrome", "Application", "chrome.exe"),
    os.path.join(os.environ.get("LOCALAPPDATA", ""), "Google", "Chrome", "Application", "chrome.exe"),
]
PDF_AD_RX = re.compile(r"^[A-Za-z0-9_-]{1,120}\.pdf$")


def dosya_adi(s):
    s = str(s or "belge").translate(str.maketrans("çğıöşüÇĞİÖŞÜ₺", "cgiosuCGIOSUT"))
    s = re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-")
    return (s or "belge")[:80]


def pdf_uret(baslik, html):
    """HTML'i bilgisayardaki Edge/Chrome ile (görünmeden) PDF'e çevirir. (yol, dosya_adi) döner."""
    import pathlib
    import subprocess
    import time
    tarayici = next((y for y in TARAYICI_YOLLARI if y and os.path.isfile(y)), None)
    if not tarayici:
        raise ApiError("PDF için Microsoft Edge ya da Google Chrome bulunamadı.")
    if not isinstance(html, str) or len(html) > 5_000_000:
        raise ApiError("Geçersiz belge.")
    os.makedirs(PDF_DIR, exist_ok=True)
    # 30 günden eski PDF'leri temizle
    for f in os.listdir(PDF_DIR):
        yol = os.path.join(PDF_DIR, f)
        if f.endswith((".pdf", ".html")) and os.path.isfile(yol) and time.time() - os.path.getmtime(yol) > 30 * 86400:
            try:
                os.remove(yol)
            except OSError:
                pass
    ad = f"{dosya_adi(baslik)}-{dt.datetime.now():%Y%m%d-%H%M%S}"
    html_yol = os.path.join(PDF_DIR, ad + ".html")
    pdf_yol = os.path.join(PDF_DIR, ad + ".pdf")
    with open(html_yol, "w", encoding="utf-8") as f:
        f.write(html)
    try:
        subprocess.run(
            [tarayici, "--headless=new", "--disable-gpu", "--no-first-run", "--no-pdf-header-footer",
             f"--user-data-dir={os.path.join(PDF_DIR, '_tarayici')}",
             f"--print-to-pdf={pdf_yol}", pathlib.Path(html_yol).as_uri()],
            timeout=60, capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        raise ApiError("PDF oluşturma zaman aşımına uğradı.")
    finally:
        try:
            os.remove(html_yol)
        except OSError:
            pass
    if not os.path.isfile(pdf_yol) or os.path.getsize(pdf_yol) == 0:
        raise ApiError("PDF oluşturulamadı.")
    return pdf_yol, ad + ".pdf"


def smtp_gonder(a, kime, konu, metin, ekler=()):
    import smtplib
    import ssl
    from email.message import EmailMessage
    from email.utils import formataddr
    sunucu, kullanici, sifre = a.get("smtp_sunucu"), a.get("smtp_kullanici"), a.get("smtp_sifre")
    if not (sunucu and kullanici):
        raise ApiError("E-posta hesabı ayarlanmamış. Ayarlar → E-posta hesabı bölümünü doldurun.")
    port = int(a.get("smtp_port") or 465)
    guvenlik = a.get("smtp_guvenlik") or ("ssl" if port == 465 else "starttls")
    msg = EmailMessage()
    msg["From"] = formataddr((a.get("smtp_gonderen") or a.get("firma_unvan") or "", kullanici))
    msg["To"] = kime
    msg["Subject"] = konu
    msg.set_content(metin or "")
    for e in ekler:  # (dosya yolu, ad) PDF ya da (içerik, ad, mime)
        if len(e) == 2:
            with open(e[0], "rb") as f:
                msg.add_attachment(f.read(), maintype="application", subtype="pdf", filename=e[1])
        else:
            ana, _, alt = (e[2] if re.fullmatch(r"[\w.+-]+/[\w.+-]+", e[2] or "") else "application/octet-stream").partition("/")
            if ana in ("text", "message", "multipart"):
                ana, alt = "application", "octet-stream"
            msg.add_attachment(e[0], maintype=ana, subtype=alt, filename=e[1])
    try:
        if guvenlik == "ssl":
            s = smtplib.SMTP_SSL(sunucu, port, context=ssl.create_default_context(), timeout=30)
        else:
            s = smtplib.SMTP(sunucu, port, timeout=30)
            if guvenlik == "starttls":
                s.starttls(context=ssl.create_default_context())
        with s:
            if sifre:
                s.login(kullanici, sifre)
            s.send_message(msg)
    except smtplib.SMTPAuthenticationError:
        raise ApiError("E-posta şifresi kabul edilmedi. Gmail kullanıyorsanız normal şifreniz değil, 16 haneli 'uygulama şifresi' gerekir.")
    except (smtplib.SMTPException, OSError) as e:
        raise ApiError(f"E-posta gönderilemedi: {e}")


EPOSTA_RX = re.compile(r"^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$")


@route("POST", r"/api/pdf")
def api_pdf(conn, q, body):
    _, ad = pdf_uret(body.get("baslik"), body.get("html"))
    return {"ad": ad, "adres": "/api/pdf/" + ad}


@route("POST", r"/api/eposta-gonder")
def api_eposta_gonder(conn, q, body):
    if DEMO:
        raise ApiError("Demo sürümünde e-posta gönderme kapalı. Yazdır, PDF ve WhatsApp çalışır.")
    kime = (body.get("kime") or "").strip()
    if not EPOSTA_RX.match(kime):
        raise ApiError("Geçerli bir e-posta adresi yazın.")
    yol, ad = pdf_uret(body.get("baslik"), body.get("html"))
    smtp_gonder(ayarlar_tam(conn), kime, (body.get("konu") or body.get("baslik") or "").strip(), body.get("metin"), [(yol, ad)])
    return {"ok": True, "kime": kime, "ad": ad}


@route("POST", r"/api/eposta-yaz")
def api_eposta_yaz(conn, q, body):
    """Cari sayfasından serbest e-posta: konu, mesaj ve isteğe bağlı dosyalar."""
    kime = (body.get("kime") or "").strip()
    if not EPOSTA_RX.match(kime):
        raise ApiError("Geçerli bir e-posta adresi yazın.")
    konu = " ".join((body.get("konu") or "").split())
    if not konu:
        raise ApiError("Konu yazın.")
    ekler = []
    for e in body.get("ekler") or []:
        try:
            veri = base64.b64decode(e.get("veri") or "", validate=True)
        except (ValueError, TypeError):
            raise ApiError(f"{e.get('ad')}: dosya okunamadı.")
        ekler.append((veri, re.sub(r'[\\/:*?"<>|\r\n]', " ", str(e.get("ad") or "dosya"))[:120], e.get("mime") or ""))
    if sum(len(e[0]) for e in ekler) > 18 * 1024 * 1024:
        raise ApiError("Dosyaların toplamı 18 MB'ı geçemez.")
    smtp_gonder(ayarlar_tam(conn), kime, konu, body.get("metin"), ekler)
    return {"ok": True, "kime": kime, "ek": len(ekler)}


@route("POST", r"/api/eposta-test")
def api_eposta_test(conn, q, body):
    if DEMO:
        raise ApiError("Demo sürümünde e-posta gönderme kapalı.")
    a = ayarlar_tam(conn)
    smtp_gonder(a, a.get("smtp_kullanici"), "Ön muhasebe deneme e-postası",
                "Bu bir deneme e-postasıdır. Bunu aldıysanız ön muhasebe programından PDF'li e-posta gönderebilirsiniz.")
    return {"ok": True, "kime": a.get("smtp_kullanici")}


def resim_uret(html, sayfa):
    """Belgenin ekran resmi (PNG): tarayıcı görünmeden açar, A4 genişliğinde, sayfa sayısı kadar boyda çeker."""
    import pathlib
    import subprocess
    tarayici = next((y for y in TARAYICI_YOLLARI if y and os.path.isfile(y)), None)
    if not tarayici:
        raise ApiError("Resim için Microsoft Edge ya da Google Chrome bulunamadı.")
    ad = f"resim-{dt.datetime.now():%Y%m%d-%H%M%S}-{secrets.token_hex(3)}"
    html_yol, png_yol = os.path.join(PDF_DIR, ad + ".html"), os.path.join(PDF_DIR, ad + ".png")
    with open(html_yol, "w", encoding="utf-8") as f:
        f.write(html.replace("</head>", "<style>html,body{background:#fff}body{margin:24px 30px}</style></head>", 1))
    try:
        subprocess.run([tarayici, "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=2",
                        "--default-background-color=ffffffff", f"--user-data-dir={os.path.join(PDF_DIR, '_tarayici')}",
                        f"--window-size=820,{min(6, max(1, sayfa)) * 1160}", f"--screenshot={png_yol}", pathlib.Path(html_yol).as_uri()],
                       timeout=60, capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        raise ApiError("Resim oluşturma zaman aşımına uğradı.")
    finally:
        try:
            os.remove(html_yol)
        except OSError:
            pass
    if not os.path.isfile(png_yol) or os.path.getsize(png_yol) == 0:
        raise ApiError("Resim oluşturulamadı.")
    return png_yol


# --------------------------------------------------------------------------- kullanım şartları
# Metin program klasöründeki KULLANIM-SARTLARI.md dosyasıdır (GitHub'da da aynı dosya durur).
# Sürüm değişince herkes yeni metni bir kez daha kabul eder.
SARTLAR_SURUM = "1.0"
SARTLAR_DOSYA = os.path.join(BASE, "KULLANIM-SARTLARI.md")
# Kabul ekranında ayrı ayrı işaretlenmesi gereken onaylar (önemli maddeler ayrıca gösterilip ayrıca onaylatılır; TBK m.21).
# Cümleler avukat ajanı incelemesiyle yazıldı (hukuk/Son-inceleme.md): "hiçbir talepte bulunmam" gibi geçersiz sayılabilecek ifade kullanılmaz.
SARTLAR_ONAYLAR = [
    "Programın ücretsiz, henüz geliştirme aşamasında (tamamlanmış sürüm değil) ve \"olduğu gibi\" verildiğini, hata içerebileceğini ve onu kendi riskimle kullandığımı; doğabilecek zararlardan geliştiricinin, mevzuatın izin verdiği en geniş ölçüde sorumlu olmadığını kabul ediyorum.",
    "Programın resmî muhasebe, e-Fatura ve mali müşavir yerine geçmediğini; rakamları kontrol etmenin, önemli kayıtlarımı ayrıca başka yerde de tutmanın, düzenli yedek almanın ve programa girdiğim müşteri bilgilerini korumanın benim görevim olduğunu kabul ediyorum.",
    "Kullanım Şartları'nın tamamını okudum, anladım ve kabul ediyorum.",
]


def md_html(metin):
    """Kullanım şartları için küçük Markdown → HTML çevirici (başlık, madde, kalın, eğik, paragraf)."""
    import html as h
    satir_ic = lambda t: re.sub(r"\*(.+?)\*", r"<i>\1</i>", re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", h.escape(t)))
    o, liste, para = [], None, []
    def bitir():
        nonlocal liste, para
        if para:
            o.append("<p>" + " ".join(para) + "</p>"); para = []
        if liste:
            o.append(f"<{liste}>" + "".join(f"<li>{x}</li>" for x in lst) + f"</{liste}>"); liste = None
    lst = []
    satirlar, alinti = [], []
    for ham in metin.splitlines() + [""]:  # ardışık ">" satırları tek alıntı kutusu olur (içinde liste olabilir)
        if ham.lstrip().startswith(">"):
            alinti.append(re.sub(r"^\s*>\s?", "", ham)); continue
        if alinti:
            satirlar.append(("ALINTI", chr(10).join(alinti))); alinti = []
        satirlar.append(("", ham))
    for tur, ham in satirlar:
        if tur == "ALINTI":
            bitir(); lst = []
            o.append(f"<blockquote>{md_html(ham)}</blockquote>")
            continue
        t = ham.strip()
        m = re.match(r"^(#{1,4})\s+(.*)", t)
        if not t or t == "---":
            bitir(); lst = []
            continue
        if m:
            bitir(); lst = []
            n = min(len(m.group(1)) + 1, 4)
            o.append(f"<h{n}>{satir_ic(m.group(2))}</h{n}>")
        elif re.match(r"^([-*]|\d+[.)])\s+", t):
            if para:
                o.append("<p>" + " ".join(para) + "</p>"); para = []
            tur = "ol" if re.match(r"^\d", t) else "ul"
            if liste != tur:
                bitir(); lst = []; liste = tur
            lst.append(satir_ic(re.sub(r"^([-*]|\d+[.)])\s+", "", t)))
        else:
            if liste:
                bitir(); lst = []
            para.append(satir_ic(t))
    bitir()
    return "\n".join(o)


@route("GET", r"/api/sartlar")
def api_sartlar(conn, q, body):
    try:
        with open(SARTLAR_DOSYA, encoding="utf-8") as f:
            metin = f.read()
    except OSError:
        metin = "# Kullanım şartları\n\nMetin bulunamadı."
    try:
        kabul = json.loads(ic_ayar(conn, "_sartlar_kabul") or "null")
    except ValueError:
        kabul = None
    return {"surum": SARTLAR_SURUM, "html": md_html(metin), "kabul": kabul, "demo": DEMO, "onaylar": SARTLAR_ONAYLAR,
            "gecerli": bool(kabul and kabul.get("surum") == SARTLAR_SURUM)}


@route("POST", r"/api/sartlar/kabul")
def api_sartlar_kabul(conn, q, body):
    onaylar = body.get("onaylar")
    if str(body.get("surum")) != SARTLAR_SURUM or not isinstance(onaylar, list) or len(onaylar) != len(SARTLAR_ONAYLAR) or not all(x is True for x in onaylar):
        raise ApiError("Kullanım şartlarını okuyup bütün onay kutularını işaretleyin.")
    k = getattr(ISTEK, "k", None)
    import hashlib
    try:
        with open(SARTLAR_DOSYA, "rb") as f:
            ozet = hashlib.sha256(f.read()).hexdigest()  # hangi metnin kabul edildiği sonradan gösterilebilsin
    except OSError:
        ozet = None
    kayit = {"surum": SARTLAR_SURUM, "tarih": simdi(), "kim": k["ad"] if k else None, "metin_sha256": ozet, "onaylar": SARTLAR_ONAYLAR}
    ic_ayar(conn, "_sartlar_kabul", json.dumps(kayit, ensure_ascii=False))
    return {"tamam": True, "kabul": kayit}


# --------------------------------------------------------------------------- demo
def demo_bilgi_oku():
    try:
        with open(DEMO_BILGI, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def demo_bilgi_yaz():
    with open(DEMO_BILGI, "w", encoding="utf-8") as f:
        json.dump({"baslangic": dt.date.today().isoformat()}, f)


def demo_sablondan(hedef):
    """Örnek veritabanını hedef bağlantıya kopyalar; tarihleri bugüne göre kaydırır (örnek kayıtlar hep taze görünür)."""
    gecici = os.path.join(DATA_DIR, "_demo_gecici.db")
    if os.path.exists(gecici):
        os.remove(gecici)
    src, dst = sqlite3.connect(DEMO_SABLON), sqlite3.connect(gecici)
    src.backup(dst)
    src.close()
    r = dst.execute("SELECT deger FROM ayarlar WHERE anahtar = '_demo_tarih'").fetchone()
    gun = (dt.date.today() - dt.date.fromisoformat(r[0])).days if r else 0
    if gun:
        for (t,) in dst.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('ayarlar', 'sqlite_sequence')").fetchall():
            for k in dst.execute(f"PRAGMA table_info({t})").fetchall():
                c = k[1]
                dst.execute(f"""UPDATE {t} SET "{c}" = date(substr("{c}", 1, 10), '{gun:+d} days') || substr("{c}", 11)
                                WHERE typeof("{c}") = 'text' AND "{c}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'""")
        dst.execute("UPDATE ayarlar SET deger = ? WHERE anahtar = '_demo_tarih'", (dt.date.today().isoformat(),))
        dst.commit()
    dst.backup(hedef)
    dst.close()
    os.remove(gecici)
    if os.path.isdir(EK_DIR):
        for ad in os.listdir(EK_DIR):
            try:
                os.remove(os.path.join(EK_DIR, ad))
            except OSError:
                pass
    ornek_ek = os.path.join(os.path.dirname(DEMO_SABLON), "ornek-ekler")  # örnek ürün fotoğrafları
    if os.path.isdir(ornek_ek):
        import shutil
        os.makedirs(EK_DIR, exist_ok=True)
        for ad in os.listdir(ornek_ek):
            if EK_DOSYA_RX.match(ad):
                shutil.copy2(os.path.join(ornek_ek, ad), os.path.join(EK_DIR, ad))


def demo_hazirla():
    """Demo ilk açılışta ya da süresi dolunca örnek verilerle baştan kurulur."""
    os.makedirs(DATA_DIR, exist_ok=True)
    bas = demo_bilgi_oku().get("baslangic")
    try:
        doldu = (dt.date.today() - dt.date.fromisoformat(bas)).days >= DEMO_SURE
    except (TypeError, ValueError):
        doldu = True
    if doldu or not os.path.isfile(DB_PATH):
        if os.path.isfile(DB_PATH):
            os.remove(DB_PATH)
        conn = sqlite3.connect(DB_PATH)
        demo_sablondan(conn)
        conn.close()
        demo_bilgi_yaz()


@route("GET", r"/api/demo")
def api_demo(conn, q, body):
    if not DEMO:
        return {"demo": False}
    try:
        bas = dt.date.fromisoformat(demo_bilgi_oku().get("baslangic"))
    except (TypeError, ValueError):
        bas = dt.date.today()
    bitis = bas + dt.timedelta(days=DEMO_SURE)
    return {"demo": True, "bitis": bitis.isoformat(), "kalan_gun": max(0, (bitis - dt.date.today()).days), "sure": DEMO_SURE}


@route("POST", r"/api/demo/sifirla")
def api_demo_sifirla(conn, q, body):
    if not DEMO:
        raise ApiError("Bu işlem yalnız demo sürümünde var.")
    conn.commit()
    demo_sablondan(conn)
    demo_bilgi_yaz()
    return {"tamam": True}


@route("POST", r"/api/depolar/(\d+)/bagla")
def api_depo_bagla(conn, q, body, did):
    """Ürünleri depoya bağlar (ekle) ya da depodan çıkarır (cikar)."""
    dp = kayit_getir(conn, "depolar", int(did))
    ekle = [int(x) for x in body.get("ekle") or []]
    cikar = [int(x) for x in body.get("cikar") or []]
    for uid in ekle:
        conn.execute("UPDATE urunler SET depo = ? WHERE id = ?", (dp["ad"], uid))
    for uid in cikar:
        conn.execute("UPDATE urunler SET depo = NULL WHERE id = ? AND depo = ?", (uid, dp["ad"]))
    return {"tamam": True, "eklenen": len(ekle), "cikarilan": len(cikar)}


@route("POST", r"/api/whatsapp-hazirla")
def api_whatsapp_hazirla(conn, q, body):
    """PDF'i (ya da belgenin resmini) üretip Windows panosuna kopyalar; kullanıcı WhatsApp sohbetinde Ctrl+V ile ekler."""
    import subprocess
    yol, ad = pdf_uret(body.get("baslik"), body.get("html"))
    panoda = False
    if os.name == "nt" and body.get("resim"):
        with open(yol, "rb") as f:
            sayfa = len(re.findall(rb"/Type\s*/Page[^s]", f.read())) or 1
        png = resim_uret(body.get("html"), sayfa)
        try:
            p_ps = png.replace("'", "''")
            r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-STA", "-Command",
                                f"Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $i = [System.Drawing.Image]::FromFile('{p_ps}'); [System.Windows.Forms.Clipboard]::SetImage($i); $i.Dispose()"],
                               timeout=20, capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            panoda = r.returncode == 0
        except (OSError, subprocess.TimeoutExpired):
            panoda = False
        return {"ad": ad, "adres": "/api/pdf/" + ad, "panoda": panoda, "resim": True}
    if os.name == "nt":
        try:
            yol_ps = yol.replace("'", "''")
            r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", f"Set-Clipboard -LiteralPath '{yol_ps}'"],
                               timeout=20, capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            panoda = r.returncode == 0
        except (OSError, subprocess.TimeoutExpired):
            panoda = False
    return {"ad": ad, "adres": "/api/pdf/" + ad, "panoda": panoda}


# --------------------------------------------------------------------------- HTTP

MIME = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon"}


# --------------------------------------------------------------------------- dış yedek ve geri yükleme
# Bu işlemler uzun sürebilir (klasör seçme, e-posta, sıkıştırma); veritabanı kilidi yalnız gereken anda alınır.
YEDEK_KILIT = threading.Lock()
YEDEK_RX = re.compile(r"^TNR-Yedek-\d{4}-\d{2}-\d{2}-\d{4}\.zip$")
YEREL_RX = re.compile(r"^(muhasebe-\d{4}-\d{2}-\d{2}\.db|guncel-yedek\.db|geri-yukleme-oncesi-[\d-]+\.zip)$")
YEDEK_AYAR = ("_yedek_klasor", "_yedek_klasor_son", "_yedek_klasor_hata", "_yedek_ep_acik", "_yedek_ep_adres", "_yedek_ep_son", "_yedek_ep_hata")


def yedek_adi():
    return f"TNR-Yedek-{dt.datetime.now():%Y-%m-%d-%H%M}"


def yedek_ayar(**degis):
    with DB_LOCK:
        conn = connect()
        try:
            for k, v in degis.items():
                ic_ayar(conn, k, v)
            conn.commit()
            return {k: ic_ayar(conn, k) for k in (*YEDEK_AYAR, "_yedek_tuz", "_yedek_anahtar")}
        finally:
            conn.close()


def klasore_yedek(klasor):
    """Tam yedeği klasöre yazar, yazılanı okuyup doğrular; kendi yedeklerinden son 30'u bırakır (başka dosyaya dokunmaz)."""
    if not os.path.isdir(klasor):
        raise ApiError("Yedek klasörü bulunamadı (USB takılı mı?).")
    veri = yedek.zip_yap(DB_PATH, EK_DIR, simdi())
    hedef = os.path.join(klasor, yedek_adi() + ".zip")
    gecici = hedef + ".gecici"
    try:
        with open(gecici, "wb") as f:
            f.write(veri)
            f.flush()
            os.fsync(f.fileno())
        with open(gecici, "rb") as f:
            if f.read() != veri:
                raise ApiError("Yedek yazıldı ama okununca farklı çıktı; disk bozuk olabilir.")
        os.replace(gecici, hedef)
    except OSError as e:
        try:
            os.remove(gecici)
        except OSError:
            pass
        raise ApiError(f"Klasöre yazılamadı: {e.strerror or e}")
    for eski in sorted(f for f in os.listdir(klasor) if YEDEK_RX.match(f))[:-30]:
        try:
            os.remove(os.path.join(klasor, eski))
        except OSError:
            pass
    return os.path.basename(hedef)


def epostaya_yedek(a):
    if not (a["_yedek_tuz"] and a["_yedek_anahtar"]):
        raise ApiError("Önce yedek parolası belirleyin.")
    veri = yedek.zip_yap(DB_PATH, EK_DIR, simdi())
    evrakli = len(veri) <= 17 * 1024 * 1024
    if not evrakli:
        veri = yedek.zip_yap(DB_PATH, EK_DIR, simdi(), evrakli=False)
    veri = yedek.sifrele(veri, bytes.fromhex(a["_yedek_anahtar"]), bytes.fromhex(a["_yedek_tuz"]))
    if len(veri) > 18 * 1024 * 1024:
        raise ApiError("Yedek e-postaya sığmıyor (18 MB'ı geçti). Klasör yedeğini kullanın.")
    conn = connect()
    try:
        ay = ayarlar_tam(conn)
    finally:
        conn.close()
    ad = yedek_adi()
    smtp_gonder(ay, a["_yedek_ep_adres"], f"Ön muhasebe yedeği {dt.date.today():%d.%m.%Y}",
                "Şifreli yedek ektedir. Açmak için programda Ayarlar → Yedek → Yedekten geri yükle deyip bu dosyayı seçin ve yedek parolanızı yazın."
                + ("" if evrakli else "\n\nNot: Evraklar sığmadığı için bu e-postada yok; onlar klasör yedeğinde."), [(veri, ad + ".tnry", "application/octet-stream")])
    return evrakli


def dis_yedek(zorla=False):
    """Günde bir kez klasöre ve e-postaya. Başaramazsa 2 saat sonra yeniden dener. Sonuç: {yer: hata ya da None}"""
    with YEDEK_KILIT:
        a, sonuc, bugun = yedek_ayar(), {}, today()
        for yer, kosul_, yap, son, hata in (("klasor", a["_yedek_klasor"], lambda: klasore_yedek(a["_yedek_klasor"]), "_yedek_klasor_son", "_yedek_klasor_hata"),
                                            ("eposta", a["_yedek_ep_acik"] == "1", lambda: epostaya_yedek(a), "_yedek_ep_son", "_yedek_ep_hata")):
            if not kosul_ or (not zorla and (a[son] or "")[:10] == bugun):
                continue
            try:
                yap()
                yedek_ayar(**{son: simdi(), hata: ""})
                sonuc[yer] = None
            except (ApiError, yedek.YedekHata, OSError, sqlite3.Error) as e:
                sonuc[yer] = str(e)
                yedek_ayar(**{hata: str(e)[:300]})
        return sonuc


def yedek_durum():
    a = yedek_ayar()
    sonlar = [x for x in (a["_yedek_klasor_son"] if a["_yedek_klasor"] else None, a["_yedek_ep_son"] if a["_yedek_ep_acik"] == "1" else None) if x]
    gun = (dt.date.today() - dt.date.fromisoformat(max(sonlar)[:10])).days if sonlar else None
    ic = os.path.join(BACKUP_DIR, "guncel-yedek.db")
    ayni = False
    if a["_yedek_klasor"]:
        k = os.path.normcase(a["_yedek_klasor"])
        ayni = os.path.splitdrive(k)[0] == os.path.splitdrive(os.path.normcase(BASE))[0] and not re.search(r"onedrive|google|drive|dropbox|icloud", k)
    return {"kurulu": bool(a["_yedek_klasor"] or a["_yedek_ep_acik"] == "1"), "son": max(sonlar) if sonlar else None, "gun": gun, "uyari": gun is None or gun >= 3,
            "ic": dt.datetime.fromtimestamp(os.path.getmtime(ic)).isoformat(" ", "seconds") if os.path.exists(ic) else None, "ayni_disk": ayni,
            "klasor": a["_yedek_klasor"] or "", "klasor_son": a["_yedek_klasor_son"], "klasor_hata": a["_yedek_klasor_hata"] or "",
            "ep_acik": a["_yedek_ep_acik"] == "1", "ep_adres": a["_yedek_ep_adres"] or "", "ep_son": a["_yedek_ep_son"], "ep_hata": a["_yedek_ep_hata"] or "",
            "parola_var": bool(a["_yedek_anahtar"])}


def klasor_sec():
    """Windows klasör seçme penceresi; ayrı bir süreçte açılır ki program beklemesin."""
    import subprocess
    kod = ("import tkinter as t, sys\nfrom tkinter import filedialog as f\nr=t.Tk(); r.withdraw(); r.attributes('-topmost', True)\n"
           "p=f.askdirectory(parent=r, title='Yedeklerin yazılacağı klasörü seçin', mustexist=True)\nsys.stdout.buffer.write((p or '').encode('utf-8'))")
    try:
        r = subprocess.run([sys.executable, "-c", kod], capture_output=True, timeout=180, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (subprocess.TimeoutExpired, OSError):
        return ""
    return os.path.normpath(r.stdout.decode("utf-8")) if r.returncode == 0 and r.stdout else ""


def klasor_onerileri():
    ev, o = os.path.expanduser("~"), []
    for ad, y in (("OneDrive", os.environ.get("OneDrive") or os.path.join(ev, "OneDrive")), ("Google Drive", r"G:\Drive'ım"), ("Google Drive", r"G:\My Drive"), ("Google Drive", os.path.join(ev, "Google Drive")),
                  ("Dropbox", os.path.join(ev, "Dropbox"))):
        if os.path.isdir(y):
            o.append({"ad": ad, "yol": os.path.join(y, "TNR-Yedek")})
    if sys.platform == "win32":
        import ctypes
        for h in "DEFGHIJKLMNOPQRSTUVWXYZ":
            if ctypes.windll.kernel32.GetDriveTypeW(f"{h}:\\") == 2 and os.path.isdir(f"{h}:\\"):  # çıkarılabilir disk
                o.append({"ad": f"USB ({h}:)", "yol": f"{h}:\\TNR-Yedek"})
    return o


def klasor_kaydet(body):
    k = str(body.get("klasor") or "").strip().strip('"')
    if not k:
        return yedek_ayar(_yedek_klasor="", _yedek_klasor_hata="")
    if not os.path.isabs(k) or k.startswith("\\\\?"):
        raise ApiError("Klasörün tam yolunu yazın (ör. E:\\TNR-Yedek).")
    k = os.path.normpath(k)
    if os.path.normcase(k + os.sep).startswith(os.path.normcase(os.path.abspath(BASE) + os.sep)):
        raise ApiError("Programın kendi klasörü olmaz; başka bir klasör seçin.")
    try:
        os.makedirs(k, exist_ok=True)
    except OSError:
        raise ApiError("Bu klasör açılamadı. USB takılı mı, yol doğru mu?")
    klasore_yedek(k)  # ilk yedek hemen alınır; yazılamayan klasör kaydedilmez
    yedek_ayar(_yedek_klasor=k, _yedek_klasor_son=simdi(), _yedek_klasor_hata="")


def eposta_kaydet(body):
    if not body.get("acik"):
        yedek_ayar(_yedek_ep_acik="0", _yedek_ep_hata="")
        return
    adres, parola = str(body.get("adres") or "").strip(), str(body.get("parola") or "")
    if not EPOSTA_RX.match(adres):
        raise ApiError("Geçerli bir e-posta adresi yazın.")
    with DB_LOCK:
        conn = connect()
        try:
            hazir = all(ayarlar_tam(conn).get(x) for x in ("smtp_sunucu", "smtp_kullanici"))
        finally:
            conn.close()
    if not hazir:
        raise ApiError("Önce yukarıdaki E-posta hesabı bölümünü doldurun.")
    if parola:
        if len(parola) < 8:
            raise ApiError("Yedek parolası en az 8 karakter olmalı.")
        if parola != body.get("parola2"):
            raise ApiError("İki parola aynı değil.")
        tuz = os.urandom(16)
        yedek_ayar(_yedek_tuz=tuz.hex(), _yedek_anahtar=yedek.anahtar_uret(parola, tuz).hex())  # parolanın kendisi saklanmaz
    elif not yedek_ayar()["_yedek_anahtar"]:
        raise ApiError("Yedek parolası belirleyin.")
    yedek_ayar(_yedek_ep_acik="1", _yedek_ep_adres=adres, _yedek_ep_hata="")


def yedek_kaynaklari():
    l = []
    for yer, k, rx in (("program", BACKUP_DIR, YEREL_RX), ("klasor", yedek_ayar()["_yedek_klasor"], YEDEK_RX)):
        if k and os.path.isdir(k):
            l += [{"yer": yer, "ad": f, "boyut": os.path.getsize(os.path.join(k, f)), "zaman": dt.datetime.fromtimestamp(os.path.getmtime(os.path.join(k, f))).isoformat(" ", "seconds")}
                  for f in os.listdir(k) if rx.match(f)]
    return sorted(l, key=lambda x: x["zaman"], reverse=True)


def yedek_al(body):
    """İstekteki yedeği okur: seçilen dosya (veri) ya da listeden (yer, ad)."""
    if body.get("veri"):
        try:
            veri = base64.b64decode(body["veri"], validate=True)
        except (ValueError, TypeError):
            raise ApiError("Dosya okunamadı.")
    else:
        yer, ad = body.get("yer"), str(body.get("ad") or "")
        k, rx = (BACKUP_DIR, YEREL_RX) if yer == "program" else (yedek_ayar()["_yedek_klasor"], YEDEK_RX)
        if not k or not rx.match(ad) or not os.path.isfile(os.path.join(k, ad)):
            raise ApiError("Yedek dosyası bulunamadı.")
        with open(os.path.join(k, ad), "rb") as f:
            veri = f.read()
    return yedek.oku(veri, str(body.get("parola") or ""))


def yedek_gecici(db):
    yol = os.path.join(DATA_DIR, f"_geri-{uuid.uuid4().hex}.db")
    with open(yol, "wb") as f:
        f.write(db)
    return yol


def yedek_incele(body):
    db, ekler, bilgi = yedek_al(body)
    yol = yedek_gecici(db)
    try:
        return {"yedek": yedek.ozet(yol), "simdi": yedek.ozet(DB_PATH), "evrak": len(ekler), "zaman": bilgi.get("zaman")}
    finally:
        os.remove(yol)


def yedek_geri_yukle(body):
    db, ekler, _ = yedek_al(body)
    yol = yedek_gecici(db)
    try:
        yedek.ozet(yol)
        with DB_LOCK:
            conn = connect()
            try:
                if ic_ayar(conn, "_giris_acik") == "1" and not sifre_dogru(str(body.get("sifre") or ""), ic_ayar(conn, "_giris_ozet") or ""):
                    raise ApiError("Giriş şifresi yanlış.")
                # Bu bilgisayarın giriş şifresi, e-posta hesabı ve yedek ayarı değişmez
                koru = conn.execute("SELECT anahtar, deger FROM ayarlar WHERE anahtar LIKE '\\_giris%' ESCAPE '\\' OR anahtar LIKE '\\_yedek%' ESCAPE '\\' OR anahtar LIKE 'smtp\\_%' ESCAPE '\\'").fetchall()
                koru_t = {t: [tuple(r) for r in conn.execute(f"SELECT * FROM {t}")] for t in ("kullanicilar", "gunluk")}  # kullanıcılar ve işlem geçmişi de değişmez
            finally:
                conn.close()
            onceki = f"geri-yukleme-oncesi-{dt.datetime.now():%Y-%m-%d-%H%M%S}.zip"
            os.makedirs(BACKUP_DIR, exist_ok=True)
            with open(os.path.join(BACKUP_DIR, onceki), "wb") as f:
                f.write(yedek.zip_yap(DB_PATH, EK_DIR, simdi()))
            kurtar = yol + ".once"
            src, dst = sqlite3.connect(DB_PATH), sqlite3.connect(kurtar)
            src.backup(dst)
            src.close()
            dst.close()
            try:
                src, dst = sqlite3.connect(yol), sqlite3.connect(DB_PATH, timeout=10)
                src.backup(dst)
                dst.execute("DELETE FROM ayarlar WHERE anahtar LIKE '\\_giris%' ESCAPE '\\' OR anahtar LIKE '\\_yedek%' ESCAPE '\\' OR anahtar LIKE 'smtp\\_%' ESCAPE '\\'")
                dst.executemany("INSERT INTO ayarlar VALUES (?, ?)", koru)
                dst.commit()
                src.close()
                dst.close()
                init_db()  # eski sürüm yedeği bugünkü yapıya taşır
                conn = connect()
                for t, lst in koru_t.items():
                    conn.execute(f"DELETE FROM {t}")
                    if lst:
                        conn.executemany(f"INSERT INTO {t} VALUES ({','.join('?' * len(lst[0]))})", lst)
                gunluk_ekle(conn, getattr(ISTEK, "k", None), "Yedekten geri yükleme", onceki)
                conn.commit()
                conn.close()
                os.makedirs(EK_DIR, exist_ok=True)
                yer_yedek = os.path.join(BACKUP_DIR, "ekler")
                conn = connect()
                gerekli = [r[0] for r in conn.execute("SELECT dosya FROM ekler")]
                conn.close()
                for ad in gerekli:  # yalnız eksik evrak tamamlanır, var olanın üstüne yazılmaz
                    h = os.path.join(EK_DIR, ad)
                    if os.path.exists(h) or not EK_DOSYA_RX.match(ad):
                        continue
                    if ad in ekler:
                        with open(h, "wb") as f:
                            f.write(ekler[ad])
                    elif os.path.isfile(os.path.join(yer_yedek, ad)):
                        import shutil
                        shutil.copy2(os.path.join(yer_yedek, ad), h)
                eksik = sum(1 for ad in gerekli if not os.path.exists(os.path.join(EK_DIR, ad)))
            except Exception:
                src, dst = sqlite3.connect(kurtar), sqlite3.connect(DB_PATH, timeout=10)  # yarıda kaldıysa eski veri aynen geri gelir
                src.backup(dst)
                src.close()
                dst.close()
                raise
            finally:
                try:
                    os.remove(kurtar)
                except OSError:
                    pass
        return {"ok": True, "onceki": onceki, "eksik_evrak": eksik, **yedek.ozet(DB_PATH)}
    finally:
        try:
            os.remove(yol)
        except OSError:
            pass


def yedek_istek(method, yol, body):
    is_ = {("GET", "durum"): yedek_durum, ("GET", "oneriler"): klasor_onerileri, ("GET", "liste"): yedek_kaynaklari, ("POST", "klasor-sec"): lambda: {"klasor": klasor_sec()},
           ("POST", "klasor"): lambda: klasor_kaydet(body) and None or yedek_durum(), ("POST", "eposta"): lambda: eposta_kaydet(body) or yedek_durum(),
           ("POST", "simdi"): lambda: {"sonuc": dis_yedek(True), **yedek_durum()}, ("POST", "incele"): lambda: yedek_incele(body), ("POST", "geri"): lambda: yedek_geri_yukle(body)}.get((method, yol))
    if not is_:
        raise ApiError("Bulunamadı.", 404)
    try:
        return is_()
    except yedek.YedekHata as e:
        raise ApiError("PAROLA" if str(e) == "PAROLA" else str(e))


YAZDIR_SAYFA = {}  # {anahtar: (zaman, html)}; yalnız bellekte, yarım saat
YAZDIR_KILIT = threading.Lock()


def yazdir_ekle(html):
    if not isinstance(html, str) or not html or len(html) > 30_000_000:
        raise ApiError("Yazdırılacak sayfa hazırlanamadı.")
    with YAZDIR_KILIT:
        for k in [k for k, v in YAZDIR_SAYFA.items() if time.time() - v[0] > 1800]:
            del YAZDIR_SAYFA[k]
        while len(YAZDIR_SAYFA) >= 12:
            del YAZDIR_SAYFA[min(YAZDIR_SAYFA, key=lambda k: YAZDIR_SAYFA[k][0])]
        k = secrets.token_hex(24)
        YAZDIR_SAYFA[k] = (time.time(), html.encode("utf-8"))
    return {"yol": "/yazdir/" + k}


class Handler(BaseHTTPRequestHandler):
    server_version = "BasitDefter/1.0"

    def log_message(self, fmt, *args):
        if os.environ.get("MUHASEBE_LOG"):
            super().log_message(fmt, *args)

    def _send(self, status, data, ctype="application/json; charset=utf-8", extra=None):
        if not isinstance(data, (bytes, bytearray)):
            data = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def _guvenli(self):
        # Yalnız bu bilgisayardan erişim; başka sitelerin istek atmasını engelle
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost"):
            return False
        if self.command in ("POST", "PUT", "DELETE"):
            if not (self.headers.get("Content-Type") or "").startswith("application/json"):
                return False
            origin = self.headers.get("Origin")
            if origin and urlparse(origin).hostname not in ("127.0.0.1", "localhost"):
                return False
        return True

    def _kullanici(self):
        from http.cookies import CookieError, SimpleCookie
        try:
            c = SimpleCookie(self.headers.get("Cookie") or "").get(CEREZ)
        except CookieError:
            c = None
        uid = oturum_gecerli(c.value if c else None)
        with DB_LOCK:
            conn = connect()
            try:
                if uid is not None:
                    return kullanici_getir(conn, uid)
                return kullanici_getir(conn, 0) if ic_ayar(conn, "_giris_acik") != "1" else None
            finally:
                conn.close()

    def _api(self, method):
        if not self._guvenli():
            return self._send(403, {"hata": "Erişim reddedildi."})
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        ISTEK.k = kul = self._kullanici()
        ISTEK.onaylayan = None
        if u.path not in GIRIS_SERBEST and not kul:
            n = int(self.headers.get("Content-Length") or 0)
            if 0 < n <= 64 * 1024 * 1024:
                self.rfile.read(n)  # gövde okunmadan kapatılırsa tarayıcı yanıtı göremeyebilir
            return self._send(401, {"hata": "Giriş yapın.", "giris": True})
        body = {}
        if method in ("POST", "PUT"):
            n = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(n) if n else b""
            try:
                body = json.loads(raw.decode("utf-8") or "{}")
            except (ValueError, UnicodeDecodeError):
                return self._send(400, {"hata": "Geçersiz istek."})
            if not isinstance(body, dict):
                return self._send(400, {"hata": "Geçersiz istek."})
        if kul and u.path not in GIRIS_SERBEST:
            if kul["ilk"] and kul["id"] and u.path != "/api/sifre-degistir":
                return self._send(401, {"hata": "Önce kendi şifrenizi belirleyin.", "giris": True})
            try:
                with DB_LOCK:
                    conn = connect()
                    try:
                        yetki.denetle(conn, kul, method, u.path, q, body, today())
                    finally:
                        conn.close()
            except yetki.Yetkisiz as e:
                with DB_LOCK:
                    conn = connect()
                    try:
                        if not yetki.onaylanir(conn, kul, method, u.path, q, body):
                            return self._send(403, {"hata": str(e), "yetki": True})
                        onay = self.headers.get("X-Yonetici-Onay")
                        if not onay:  # yönetici onayı istenir; neyin değişeceği önceden gösterilir
                            return self._send(403, {"hata": str(e), "onay": True, "neden": str(e), "ozet": degisiklik_ozeti(conn, method, u.path[5:], body),
                                                    "yoneticiler": yonetici_listesi(conn)})
                        try:
                            ISTEK.onaylayan = yonetici_onayi(conn, onay)
                        except ApiError as e2:
                            return self._send(e2.status, {"hata": str(e2), "onay_hata": True})
                    finally:
                        conn.close()
            except (ValueError, TypeError, KeyError, AttributeError):
                return self._send(400, {"hata": "Geçersiz istek."})
            if u.path.startswith("/api/pdf/") and kul["rol"] != "yonetici" and PDF_SAHIP.get(u.path[len("/api/pdf/"):]) != kul["id"]:
                return self._send(404, {"hata": "PDF bulunamadı."})
        if u.path == "/api/yedek" and method == "GET":
            return self._send(200, yedek.zip_yap(DB_PATH, EK_DIR, simdi()), "application/zip", {"Content-Disposition": f'attachment; filename="{yedek_adi()}.zip"'})
        if u.path == "/api/aktarim/liste" and method == "GET" and q.get("tur") in AKTARIM_KOLON:
            with DB_LOCK:
                conn = connect()
                try:
                    data = aktarim_liste(conn, q["tur"])
                finally:
                    conn.close()
            ad = f"{'urunler' if q['tur'] == 'urun' else 'cariler'}-{today()}.xlsx"
            return self._send(200, data, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                              {"Content-Disposition": f'attachment; filename="{ad}"'})
        if u.path.startswith("/api/pdf/") and method == "GET":
            ad = u.path[len("/api/pdf/"):]
            yol = os.path.join(PDF_DIR, ad)
            if not PDF_AD_RX.match(ad) or not os.path.isfile(yol):
                return self._send(404, {"hata": "PDF bulunamadı."})
            with open(yol, "rb") as f:
                data = f.read()
            kip = "inline" if q.get("goster") == "1" else "attachment"
            return self._send(200, data, "application/pdf", {"Content-Disposition": f'{kip}; filename="{ad}"'})
        if u.path.startswith("/api/ek/") and method == "GET":
            kimlik = u.path[len("/api/ek/"):]
            if not kimlik.isdigit():
                return self._send(404, {"hata": "Evrak bulunamadı."})
            with DB_LOCK:
                conn = connect()
                try:
                    e = one(conn, "SELECT dosya, mime, ad FROM ekler WHERE id=?", (int(kimlik),))
                finally:
                    conn.close()
            yol = os.path.join(EK_DIR, e["dosya"]) if e else ""
            if not e or not EK_DOSYA_RX.match(e["dosya"]) or not os.path.isfile(yol):
                return self._send(404, {"hata": "Evrak bulunamadı."})
            with open(yol, "rb") as f:
                data = f.read()
            kip = "inline" if e["mime"].startswith("image/") or e["mime"] in ("application/pdf", "text/plain") else "attachment"
            from urllib.parse import quote
            return self._send(200, data, e["mime"], {"Content-Disposition": f"{kip}; filename*=UTF-8''{quote(e['ad'] or 'evrak')}"})
        if u.path == "/api/yazdir" and method == "POST":
            try:
                return self._send(200, yazdir_ekle(body.get("html")))
            except ApiError as e:
                return self._send(e.status, {"hata": str(e)})
        if u.path.startswith("/api/yedek/"):
            try:
                return self._send(200, yedek_istek(method, u.path[len("/api/yedek/"):], body))
            except ApiError as e:
                return self._send(e.status, {"hata": str(e)})
            except Exception as e:  # noqa: BLE001
                import traceback
                traceback.print_exc()
                return self._send(500, {"hata": f"Beklenmeyen hata: {e}"})
        if u.path == "/api/finans" and method == "GET":  # internet beklenirken veritabanı kilidi tutulmaz
            return self._send(200, api_finans(None, q, body))
        for m, rx, f in ROUTES:
            mt = rx.match(u.path)
            if m == method and mt:
                try:
                    with DB_LOCK:
                        conn = connect()
                        try:
                            once = gunluk_once(conn, method, u.path[5:]) if kul else None
                            son_id = {t: conn.execute(f"SELECT COALESCE(MAX(id), 0) FROM {t}").fetchone()[0] for t in yetki.DEGISEN} if kul and method == "POST" else {}
                            res = f(conn, q, body, *mt.groups())
                            for t, n in son_id.items():  # bu istekle eklenen kayıtlara girenin adı düşülür
                                conn.execute(f"UPDATE {t} SET ekleyen=? WHERE id>? AND ekleyen IS NULL", (kul["id"], n))
                            if kul and method != "GET":
                                gunluk_yaz(conn, kul, method, u.path[5:], body, res, once)
                            conn.commit()
                        except Exception:
                            conn.rollback()
                            raise
                        finally:
                            conn.close()
                    ek = None
                    if kul and isinstance(res, dict) and str(res.get("adres") or "").startswith("/api/pdf/"):
                        PDF_SAHIP[res.get("ad")] = kul["id"]
                    if kul and u.path not in GIRIS_SERBEST:
                        res = yetki.suz(kul, u.path, q, res)
                    if isinstance(res, dict) and "_oturum" in res:  # oturum anahtarı yalnız çerezle gider, sayfa kodu göremez
                        ek = {"Set-Cookie": f"{CEREZ}={res.pop('_oturum')}; Path=/; HttpOnly; SameSite=Strict"}
                    return self._send(200, res, extra=ek)
                except ApiError as e:
                    return self._send(e.status, {"hata": str(e)})
                except sqlite3.IntegrityError as e:
                    msg = str(e)
                    if "FOREIGN KEY" in msg:
                        msg = "Bu kayıt başka kayıtlarda kullanılıyor; silinemez. (Ürünse 'pasif' yapabilirsiniz.)"
                    return self._send(400, {"hata": msg})
                except Exception as e:  # noqa: BLE001
                    import traceback
                    traceback.print_exc()
                    return self._send(500, {"hata": f"Beklenmeyen hata: {e}"})
        return self._send(404, {"hata": "Bulunamadı."})

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self._api("GET")
        if not self._guvenli():
            return self._send(403, b"Erisim reddedildi", "text/plain")
        yol = urlparse(self.path).path
        if yol.startswith("/yazdir/"):
            with YAZDIR_KILIT:
                v = YAZDIR_SAYFA.get(yol[len("/yazdir/"):])
            if not v or time.time() - v[0] > 1800:
                return self._send(404, "<meta charset=utf-8><p style='font:16px sans-serif;padding:30px'>Bu önizlemenin süresi doldu. Programdan yeniden Yazdır'a basın.</p>".encode("utf-8"), "text/html; charset=utf-8")
            return self._send(200, v[1], "text/html; charset=utf-8", {"Referrer-Policy": "no-referrer"})
        if yol in ("/", ""):
            yol = "/index.html"
        tam = os.path.normpath(os.path.join(STATIC_DIR, yol.lstrip("/")))
        if not tam.startswith(STATIC_DIR) or not os.path.isfile(tam):
            return self._send(404, b"Bulunamadi", "text/plain")
        with open(tam, "rb") as f:
            self._send(200, f.read(), MIME.get(os.path.splitext(tam)[1], "application/octet-stream"))

    def do_POST(self):
        self._api("POST")

    def do_PUT(self):
        self._api("PUT")

    def do_DELETE(self):
        self._api("DELETE")


class TekKopyaSunucu(ThreadingHTTPServer):
    """Aynı adrese ikinci bir kopyanın bağlanmasını engeller."""
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):  # Windows
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main():
    # Windows konsolu Türkçe karakterde çökmesin
    for akis in (sys.stdout, sys.stderr):
        try:
            akis.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    url = f"http://{HOST}:{PORT}"
    # Program zaten açıksa ikinci kopya başlamaz (Windows aynı adrese birden çok programın bağlanmasına izin veriyor;
    # iki kopya aynı veriye farklı sürümlerle yazabilir). Açık olanı tarayıcıda göster ve çık.
    try:
        srv = TekKopyaSunucu((HOST, PORT), Handler)
    except OSError:
        print(f"Program zaten çalışıyor: {url}")
        if "--tarayici-yok" not in sys.argv:
            webbrowser.open(url)
        return
    if DEMO:
        demo_hazirla()  # demoda günlük yedek yok; süre dolunca örnek verilerle baştan başlar
        init_db()
    else:
        gunluk_yedek()  # önce yedek, sonra olası veritabanı geçişi
        init_db()
        threading.Thread(target=yedek_dongusu, daemon=True).start()
    print(f"{'Basit Defter DEMO' if DEMO else 'Basit Defter'} çalışıyor: {url}")
    print(f"Veri dosyası: {DB_PATH}")
    print("Kapatmak için bu pencereyi kapatın veya Ctrl+C basın.")
    if "--tarayici-yok" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()

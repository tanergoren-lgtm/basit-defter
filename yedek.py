"""Yedek dosyası: hazırlama, şifreleme, okuma. Yalnız standart kütüphane; şifreleme Windows'un kendi AES-256-GCM'i (bcrypt.dll)."""
import ctypes
import hashlib
import io
import json
import os
import re
import sqlite3
import struct
import tempfile
import zipfile

IMZA = b"TNRY1"
TEKRAR = 600_000
EK_RX = re.compile(r"^ekler/([A-Za-z0-9._-]{1,120})$")
AZAMI_ACIK = 2 * 1024 * 1024 * 1024
# Yedeğe yazılmayan gizli bilgiler: gönderen e-posta şifresi ve yedek anahtarı
GIZLI = ("smtp_sifre", "_yedek_anahtar")


class YedekHata(Exception):
    pass


# ------------------------------------------------------------------ AES-256-GCM
class _Bilgi(ctypes.Structure):
    _fields_ = [("cbSize", ctypes.c_ulong), ("dwInfoVersion", ctypes.c_ulong), ("pbNonce", ctypes.c_void_p), ("cbNonce", ctypes.c_ulong),
                ("pbAuthData", ctypes.c_void_p), ("cbAuthData", ctypes.c_ulong), ("pbTag", ctypes.c_void_p), ("cbTag", ctypes.c_ulong),
                ("pbMacContext", ctypes.c_void_p), ("cbMacContext", ctypes.c_ulong), ("cbAAD", ctypes.c_ulong), ("cbData", ctypes.c_ulonglong),
                ("dwFlags", ctypes.c_ulong)]


def _gcm(anahtar, nonce, ek, veri, etiket=None):
    """etiket yoksa şifreler (şifreli, etiket) döner; varsa çözer. Etiket tutmazsa YedekHata."""
    b = ctypes.WinDLL("bcrypt")
    alg, key = ctypes.c_void_p(), ctypes.c_void_p()

    def bak(s, ne):
        if s & 0xFFFFFFFF:
            if s & 0xFFFFFFFF == 0xC000A002:
                raise YedekHata("Parola yanlış ya da yedek dosyası bozuk.")
            raise YedekHata(f"Şifreleme hatası ({ne}: {s & 0xFFFFFFFF:08X})")
    bak(b.BCryptOpenAlgorithmProvider(ctypes.byref(alg), "AES", None, 0), "aç")
    try:
        mod = "ChainingModeGCM"
        bak(b.BCryptSetProperty(alg, "ChainingMode", ctypes.create_unicode_buffer(mod), (len(mod) + 1) * 2, 0), "kip")
        bak(b.BCryptGenerateSymmetricKey(alg, ctypes.byref(key), None, 0, anahtar, len(anahtar), 0), "anahtar")
        try:
            nb, eb = ctypes.create_string_buffer(nonce, len(nonce)), ctypes.create_string_buffer(ek, max(1, len(ek)))
            tb = ctypes.create_string_buffer(etiket or b"", 16)
            bi = _Bilgi(ctypes.sizeof(_Bilgi), 1, ctypes.addressof(nb), len(nonce), ctypes.addressof(eb) if ek else None, len(ek), ctypes.addressof(tb), 16)
            cik, n = ctypes.create_string_buffer(max(1, len(veri))), ctypes.c_ulong()
            f = b.BCryptDecrypt if etiket else b.BCryptEncrypt
            f.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_ulong, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p, ctypes.c_ulong]
            bak(f(key, veri, len(veri), ctypes.byref(bi), None, 0, cik, len(veri), ctypes.byref(n), 0), "işle")
            return cik.raw[:n.value] if etiket else (cik.raw[:n.value], tb.raw)
        finally:
            b.BCryptDestroyKey(key)
    finally:
        b.BCryptCloseAlgorithmProvider(alg, 0)


def anahtar_uret(parola, tuz, tekrar=TEKRAR):
    return hashlib.pbkdf2_hmac("sha256", parola.encode("utf-8"), tuz, tekrar, 32)


def sifrele(veri, anahtar, tuz):
    bas = IMZA + tuz + struct.pack(">I", TEKRAR) + os.urandom(12)
    sifreli, etiket = _gcm(anahtar, bas[-12:], bas, veri)
    return bas + sifreli + etiket


def coz(dosya, parola):
    n = len(IMZA) + 16 + 4 + 12
    if len(dosya) < n + 16 or not dosya.startswith(IMZA):
        raise YedekHata("Bu bir şifreli yedek dosyası değil.")
    bas, tuz = dosya[:n], dosya[5:21]
    tekrar = struct.unpack(">I", dosya[21:25])[0]
    if not 100_000 <= tekrar <= 5_000_000:
        raise YedekHata("Yedek dosyası bozuk.")
    return _gcm(anahtar_uret(parola, tuz, tekrar), bas[-12:], bas, dosya[n:-16], dosya[-16:])


# ------------------------------------------------------------------ hazırlama
def temiz_db(db_yolu):
    """Veritabanının gizli bilgileri çıkarılmış tam kopyası (bytes)."""
    with tempfile.TemporaryDirectory() as t:
        y = os.path.join(t, "y.db")
        src, dst = sqlite3.connect(db_yolu), sqlite3.connect(y)
        try:
            src.backup(dst)
            dst.execute(f"DELETE FROM ayarlar WHERE anahtar IN ({','.join('?' * len(GIZLI))})", GIZLI)
            dst.commit()
            dst.execute("VACUUM")  # silinen şifre boş sayfalarda da kalmasın
        finally:
            dst.close()
            src.close()
        with open(y, "rb") as f:
            return f.read()


def zip_yap(db_yolu, ek_dir, zaman, evrakli=True):
    db = temiz_db(db_yolu)
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("muhasebe.db", db)
        n = 0
        if evrakli and os.path.isdir(ek_dir):
            for f in sorted(os.listdir(ek_dir)):
                y = os.path.join(ek_dir, f)
                if os.path.isfile(y) and EK_RX.match("ekler/" + f):
                    z.write(y, "ekler/" + f)
                    n += 1
        z.writestr("bilgi.json", json.dumps({"program": "Basit Defter", "zaman": zaman, "evrak": n, "evrakli": evrakli,
                                             "db_sha256": hashlib.sha256(db).hexdigest()}, ensure_ascii=False))
    return b.getvalue()


# ------------------------------------------------------------------ okuma
def oku(veri, parola=""):
    """Yedek dosyası (.tnry / .zip / .db) → (db bytes, {evrak adı: bytes}, bilgi). Kontrollerden geçmezse YedekHata."""
    if veri.startswith(IMZA):
        if not parola:
            raise YedekHata("PAROLA")
        veri = coz(veri, parola)
    ekler, bilgi = {}, {}
    if veri.startswith(b"PK"):
        try:
            with zipfile.ZipFile(io.BytesIO(veri)) as z:
                if sum(i.file_size for i in z.infolist()) > AZAMI_ACIK:
                    raise YedekHata("Yedek dosyası çok büyük.")
                if "muhasebe.db" not in z.namelist():
                    raise YedekHata("Bu dosya bu programın yedeği değil.")
                db = z.read("muhasebe.db")
                if "bilgi.json" in z.namelist():
                    bilgi = json.loads(z.read("bilgi.json").decode("utf-8"))
                for ad in z.namelist():
                    m = EK_RX.match(ad)
                    if m and m.group(1) not in (".", ".."):
                        ekler[m.group(1)] = z.read(ad)
        except (zipfile.BadZipFile, ValueError, EOFError, OSError):
            raise YedekHata("Yedek dosyası bozuk, okunamadı.")
        if bilgi.get("db_sha256") and bilgi["db_sha256"] != hashlib.sha256(db).hexdigest():
            raise YedekHata("Yedek dosyası bozulmuş (kontrol toplamı tutmuyor).")
    elif veri.startswith(b"SQLite format 3\x00"):
        db = veri
    else:
        raise YedekHata("Bu dosya bu programın yedeği değil.")
    return db, ekler, bilgi


def ozet(db_yolu):
    """Yedeğin içindekiler; bozuksa ya da bu programın değilse YedekHata."""
    c = sqlite3.connect(f"file:{db_yolu}?mode=ro", uri=True)
    try:
        if c.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or c.execute("PRAGMA foreign_key_check").fetchone():
            raise YedekHata("Yedeğin içindeki veri bozuk; geri yüklenmedi.")
        tablolar = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {"cariler", "belgeler", "belge_kalemleri", "hareketler", "hesaplar", "urunler", "ayarlar"} <= tablolar:
            raise YedekHata("Bu dosya bu programın yedeği değil.")
        t = lambda s: c.execute(s).fetchone()[0]
        return {"cari": t("SELECT COUNT(*) FROM cariler"), "belge": t("SELECT COUNT(*) FROM belgeler"), "urun": t("SELECT COUNT(*) FROM urunler"),
                "hareket": t("SELECT COUNT(*) FROM hareketler"), "son": t("SELECT MAX(olusturma) FROM belgeler")}
    except sqlite3.DatabaseError:
        raise YedekHata("Yedeğin içindeki veri okunamadı.")
    finally:
        c.close()

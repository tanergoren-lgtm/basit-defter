"""Demo için örnek veritabanı (demo/ornek.db) üretir.

Bütün kayıtlar programın kendi API'siyle girilir; hesaplar gerçek programdaki gibi tutarlı olur.
Firma, cariler ve ürünler tamamen uydurmadır; gerçek veriyle hiçbir bağı yoktur.
Çalıştırma:  py -3 demo/ornek_veri.py
"""
import datetime as dt
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import http.cookiejar
import urllib.error
import urllib.request

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CIKTI = os.path.join(KOK, "demo", "ornek.db")
PORT = 8991
B = f"http://127.0.0.1:{PORT}/api/"
ACICI = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))  # oturum çerezi


def istek(m, yol, govde=None):
    data = json.dumps(govde).encode() if govde is not None else None
    r = urllib.request.Request(B + yol, data=data, method=m, headers={"Content-Type": "application/json"})
    try:
        with ACICI.open(r) as x:
            return json.loads(x.read())
    except urllib.error.HTTPError as e:
        hata = json.loads(e.read() or b"{}")
        raise SystemExit(f"HATA {m} {yol}: {hata}")


G = lambda y: istek("GET", y)
P = lambda y, g: istek("POST", y, g)
U = lambda y, g: istek("PUT", y, g)
gun = lambda n: (dt.date.today() - dt.timedelta(days=n)).isoformat()  # n gün önce
ileri = lambda n: (dt.date.today() + dt.timedelta(days=n)).isoformat()


def doldur():
    P("giris", {"sifre": "1923"})  # yeni veritabanının ilk şifresi; demoda şifre sonra kapatılır
    U("ayarlar", {"firma_unvan": "Örnek Yapı Market", "firma_adres": "Cumhuriyet Mah. Örnek Cad. No:12, Merkez",
                  "firma_telefon": "0 (500) 000 00 00", "firma_eposta": "bilgi@ornekyapi.test", "firma_vergi_dairesi": "Merkez",
                  "firma_vergi_no": "0000000000", "firma_sehir": "Merkez",
                  "firma_ibanlar": json.dumps([{"banka": "Örnek Bankası", "iban": "TR00 0000 0000 0000 0000 0000 00"}])})
    kasa = [h for h in G("hesaplar") if h["tur"] == "kasa"][0]
    U(f"hesaplar/{kasa['id']}", {"tur": "kasa", "ad": "Merkez Kasa", "acilis_bakiye": 25000})
    banka = P("hesaplar", {"tur": "banka", "ad": "Örnek Bankası", "banka": "Örnek Bankası", "acilis_bakiye": 180000})
    pos = P("hesaplar", {"tur": "pos", "ad": "Örnek Bankası POS", "bagli_hesap_id": banka["id"]})

    # depolar ve ürünler
    ana = P("depolar", {"ad": "Ana depo", "sorumlu": "Murat", "adres": "Dükkân arkası"})
    dukkan = P("depolar", {"ad": "Dükkân", "adres": "Satış katı"})
    urunler = {}
    for kod, ad, birim, alis, satis, kdv, kritik, depo in [
        ("KRM-01", "Kiremit (marsilya)", "Adet", 9, 14, 20, 500, "Ana depo"),
        ("MHY-01", "Mahya kiremidi", "Adet", 18, 28, 20, 50, "Ana depo"),
        ("OSB-11", "OSB levha 11 mm 122x244", "Plaka", 310, 420, 20, 20, "Ana depo"),
        ("MBR-03", "Su yalıtım membranı 3 mm", "Rulo", 520, 720, 20, 10, "Ana depo"),
        ("KRS-510", "Çam kereste 5x10 4 m", "Adet", 160, 230, 20, 30, "Ana depo"),
        ("TSY-05", "Taş yünü levha 5 cm", "Paket", 380, 520, 20, 10, "Ana depo"),
        ("OLK-01", "Yağmur oluğu (galvaniz)", "Metre", 85, 130, 20, 40, "Dükkân"),
        ("CVI-01", "Çatı çivisi", "Kg", 55, 85, 20, 15, "Dükkân"),
        ("SLK-01", "Şeffaf silikon", "Adet", 60, 95, 20, 24, "Dükkân"),
        ("LMB-01", "Ahşap lambri 2,5 m", "Paket", 610, 850, 20, 8, "Dükkân"),
        ("ISC-01", "Montaj işçiliği", "Saat", 0, 450, 20, 0, ""),
    ]:
        u = P("urunler", {"kod": kod, "ad": ad, "birim": birim, "alis_fiyat": alis, "satis_fiyat": satis, "kdv_orani": kdv,
                          "kritik_stok": kritik, "depo": depo or None, "aktif": 1})
        urunler[kod] = u

    def kalem(kod, miktar, fiyat=None, kdv=None):
        u = urunler[kod]
        return {"urun_id": u["id"], "aciklama": u["ad"], "miktar": miktar, "birim": u["birim"],
                "birim_fiyat": u["satis_fiyat"] if fiyat is None else fiyat, "kdv_orani": u["kdv_orani"] if kdv is None else kdv}

    # cariler (uydurma; alan adları ornek.com.tr altında, gerçek firmalara ait değil)
    EPOSTA = {"yildiz": "satinalma@yildizyapi.ornek.com.tr", "ahmet": "ahmetkaya@ornek.com.tr", "deniz": "info@denizcati.ornek.com.tr",
              "selin": "selin.demir@ornek.com.tr", "kartal": "hakan@kartalyapi.ornek.com.tr", "mavi": "satis@mavikereste.ornek.com.tr",
              "ege": "siparis@egeyalitim.ornek.com.tr", "toprak": "muhasebe@toprakkiremit.ornek.com.tr", "ozkan": "elif@ozkanmimarlik.ornek.com.tr",
              "bulut": "serkan@bulutpeyzaj.ornek.com.tr", "aydin": "mehmetaydin@ornek.com.tr", "cinar": "ozan@cinarahsap.ornek.com.tr"}
    c = {}
    for anahtar, tip, unvan, yetkili, tel, adres, vd, vno, limit in [
        ("yildiz", "musteri", "Yıldız Yapı İnşaat Ltd. Şti.", "Kemal Yıldız", "0 (500) 111 11 11", "Sanayi Mah. 3. Sok. No:4", "Merkez", "1111111111", 150000),
        ("ahmet", "musteri", "Ahmet Kaya", "", "0 (500) 222 22 22", "Bahçe Mah. Lale Sok. No:9", "", "", 20000),
        ("deniz", "musteri", "Deniz Çatı Tadilat", "Deniz Arslan", "0 (500) 333 33 33", "Yeni Mah. Atatürk Cad. No:45", "Merkez", "3333333333", 0),
        ("selin", "musteri", "Selin Demir", "", "0 (500) 444 44 44", "Gül Mah. 12. Sok. No:2", "", "", 0),
        ("kartal", "musteri", "Kartal Yapı Dekorasyon", "Hakan Kartal", "0 (500) 555 55 55", "Çarşı Mah. No:18", "Merkez", "5555555555", 60000),
        ("mavi", "tedarikci", "Mavi Kereste Orman Ürünleri A.Ş.", "Satış birimi", "0 (500) 666 66 66", "Organize Sanayi Bölgesi 7. Cad.", "Organize", "6666666666", 0),
        ("ege", "tedarikci", "Ege Yalıtım Sanayi Ltd. Şti.", "Burak Ege", "0 (500) 777 77 77", "Sanayi Sitesi B Blok No:3", "Organize", "7777777777", 0),
        ("toprak", "tedarikci", "Toprak Kiremit Fabrikası", "Muhasebe", "0 (500) 888 88 88", "Fabrika Yolu Üzeri", "Organize", "8888888888", 0),
        ("ozkan", "musteri", "Özkan Mimarlık ve Proje", "Elif Özkan", "0 (500) 121 21 21", "Kızılay Mah. Meşrutiyet Cad. No:33 D:5", "Çankaya", "1212121212", 80000),
        ("bulut", "musteri", "Bulut Peyzaj Ltd. Şti.", "Serkan Bulut", "0 (500) 131 31 31", "Yıldız Mah. Bahar Sok. No:7", "Merkez", "1313131313", 40000),
        ("aydin", "musteri", "Mehmet Aydın", "", "0 (500) 141 41 41", "Esentepe Mah. Kavak Sok. No:21", "", "", 15000),
        ("cinar", "her_ikisi", "Çınar Ahşap Ev Sistemleri", "Ozan Çınar", "0 (500) 151 51 51", "Küçük Sanayi 4. Blok No:12", "Organize", "1515151515", 50000),
    ]:
        eposta = EPOSTA.get(anahtar)
        c[anahtar] = P("cariler", {"tip": tip, "unvan": unvan, "yetkili": yetkili, "telefon": tel, "adres": adres,
                                   "vergi_dairesi": vd, "vergi_no": vno, "borc_limiti": limit or None, "eposta": eposta,
                                   "is_telefonu": ("0 (500) 9" + tel[-8:]) if vno else None,
                                   "telefon2": "0 (500) 7" + tel[-8:] if anahtar in ("yildiz", "kartal", "mavi") else None})

    # alışlar (stok girişi)
    a1 = P("belgeler", {"tur": "alis_fatura", "cari_id": c["toprak"]["id"], "tarih": gun(48), "vade_tarihi": gun(18),
                        "kalemler": [kalem("KRM-01", 6000, 9), kalem("MHY-01", 400, 18)]})
    a2 = P("belgeler", {"tur": "alis_fatura", "cari_id": c["mavi"]["id"], "tarih": gun(45), "vade_tarihi": ileri(15),
                        "kalemler": [kalem("OSB-11", 120, 310), kalem("KRS-510", 200, 160), kalem("LMB-01", 40, 610)]})
    a3 = P("belgeler", {"tur": "alis_fatura", "cari_id": c["ege"]["id"], "tarih": gun(40), "vade_tarihi": ileri(20),
                        "kalemler": [kalem("MBR-03", 60, 520), kalem("TSY-05", 50, 380), kalem("OLK-01", 300, 85),
                                     kalem("CVI-01", 120, 55), kalem("SLK-01", 96, 60)]})
    # tedarikçiye ödemeler
    P("cari-tahsilat", {"tur": "odeme", "cari_id": c["toprak"]["id"], "tarih": gun(17), "aciklama": "Kiremit faturası ödemesi",
                        "odemeler": [{"yontem": "havale", "tutar": a1["genel_toplam"], "hesap_id": banka["id"]}]})
    P("cari-tahsilat", {"tur": "odeme", "cari_id": c["mavi"]["id"], "tarih": gun(10), "aciklama": "Kısmi ödeme",
                        "odemeler": [{"yontem": "havale", "tutar": 40000, "hesap_id": banka["id"]}]})

    # teklif → sipariş → parça parça teslim (programın en güçlü yanı)
    tk = P("belgeler", {"tur": "teklif", "cari_id": c["yildiz"]["id"], "tarih": gun(30), "vade_tarihi": gun(15),
                        "aciklama": "Villa çatısı malzeme teklifi",
                        "kalemler": [kalem("KRM-01", 3000), kalem("MHY-01", 120), kalem("OSB-11", 60), kalem("MBR-03", 25), kalem("OLK-01", 80)]})
    sp = P(f"belgeler/{tk['id']}/donustur", {"hedef": "satis_siparis", "tarih": gun(27)})
    sp = G(f"belgeler/{sp['id']}")
    k = {x["aciklama"]: x for x in sp["kalemler"]}
    t1 = P(f"belgeler/{sp['id']}/donustur", {"hedef": "satis_fatura", "tarih": gun(25), "vade_tarihi": gun(5),
                                             "kalemler": [{"kalem_id": k["Kiremit (marsilya)"]["id"], "miktar": 1500},
                                                          {"kalem_id": k["OSB levha 11 mm 122x244"]["id"], "miktar": 60},
                                                          {"kalem_id": k["Su yalıtım membranı 3 mm"]["id"], "miktar": 25}]})
    t2 = P(f"belgeler/{sp['id']}/donustur", {"hedef": "satis_fatura", "tarih": gun(12), "vade_tarihi": ileri(18),
                                             "kalemler": [{"kalem_id": k["Kiremit (marsilya)"]["id"], "miktar": 1000},
                                                          {"kalem_id": k["Mahya kiremidi"]["id"], "miktar": 60}]})
    P("cari-tahsilat", {"tur": "tahsilat", "cari_id": c["yildiz"]["id"], "tarih": gun(20), "aciklama": "1. teslimat ödemesi",
                        "odemeler": [{"yontem": "havale", "tutar": 30000, "hesap_id": banka["id"]},
                                     {"yontem": "cek", "tutar": 25000, "vade": ileri(25), "no": "0012345", "banka": "Örnek Bankası Merkez"}]})

    # bekleyen ikinci teklif
    P("belgeler", {"tur": "teklif", "cari_id": c["kartal"]["id"], "tarih": gun(3), "vade_tarihi": ileri(12), "aciklama": "Dükkân tavanı lambri",
                   "kalemler": [kalem("LMB-01", 12), kalem("KRS-510", 20), kalem("ISC-01", 16)]})

    # veresiye satışlar
    s1 = P("belgeler", {"tur": "satis_fatura", "cari_id": c["ahmet"]["id"], "tarih": gun(38), "vade_tarihi": gun(8),
                        "kalemler": [kalem("KRM-01", 400), kalem("MHY-01", 30), kalem("CVI-01", 5)]})
    P("cari-tahsilat", {"tur": "tahsilat", "cari_id": c["ahmet"]["id"], "tarih": gun(30), "aciklama": "Peşinat",
                        "odemeler": [{"yontem": "nakit", "tutar": 3000, "hesap_id": kasa["id"]}]})
    P("gorusmeler", {"cari_id": c["ahmet"]["id"], "tarih": gun(6), "kanal": "telefon", "notu": "Ay sonunda kalanını getireceğini söyledi.",
                     "soz_tarihi": ileri(2), "soz_tutar": 2000})
    s2 = P("belgeler", {"tur": "satis_fatura", "cari_id": c["deniz"]["id"], "tarih": gun(15), "vade_tarihi": ileri(15),
                        "kalemler": [kalem("MBR-03", 10), kalem("TSY-05", 8), kalem("SLK-01", 12), kalem("ISC-01", 6)]})
    P("cari-tahsilat", {"tur": "tahsilat", "cari_id": c["deniz"]["id"], "tarih": gun(15), "aciklama": "Kartla ödeme",
                        "odemeler": [{"yontem": "kart", "tutar": 8000, "hesap_id": pos["id"]}]})
    s3 = P("belgeler", {"tur": "satis_fatura", "cari_id": c["selin"]["id"], "tarih": gun(4),
                        "kalemler": [kalem("OLK-01", 24), kalem("CVI-01", 2), kalem("SLK-01", 4)]})
    P("cari-tahsilat", {"tur": "tahsilat", "cari_id": c["selin"]["id"], "tarih": gun(4),
                        "odemeler": [{"yontem": "nakit", "tutar": s3["genel_toplam"], "hesap_id": kasa["id"]}]})
    s4 = P("belgeler", {"tur": "satis_fatura", "cari_id": c["kartal"]["id"], "tarih": gun(9), "vade_tarihi": ileri(21),
                        "kalemler": [kalem("LMB-01", 6), kalem("KRS-510", 12)]})

    s5 = P("belgeler", {"tur": "satis_fatura", "cari_id": c["ozkan"]["id"], "tarih": gun(21), "vade_tarihi": ileri(9),
                        "kalemler": [kalem("TSY-05", 20), kalem("MBR-03", 12), kalem("ISC-01", 10)]})
    P("cari-tahsilat", {"tur": "tahsilat", "cari_id": c["ozkan"]["id"], "tarih": gun(11), "aciklama": "Havale",
                        "odemeler": [{"yontem": "havale", "tutar": 15000, "hesap_id": banka["id"]}]})
    P("belgeler", {"tur": "satis_fatura", "cari_id": c["bulut"]["id"], "tarih": gun(7), "vade_tarihi": ileri(23),
                   "kalemler": [kalem("KRS-510", 30), kalem("CVI-01", 6)]})
    P("belgeler", {"tur": "satis_fatura", "cari_id": c["aydin"]["id"], "tarih": gun(33), "vade_tarihi": gun(3),
                   "kalemler": [kalem("OLK-01", 40), kalem("SLK-01", 6)]})
    P("belgeler", {"tur": "alis_fatura", "cari_id": c["cinar"]["id"], "tarih": gun(20), "vade_tarihi": ileri(10),
                   "kalemler": [kalem("LMB-01", 20, 600)]})
    P("belgeler", {"tur": "satis_fatura", "cari_id": c["cinar"]["id"], "tarih": gun(5), "vade_tarihi": ileri(25),
                   "kalemler": [kalem("OSB-11", 15), kalem("KRS-510", 25)]})
    P("cekler", {"yon": "alinan", "tur": "senet", "cari_id": c["aydin"]["id"], "tutar": 4000, "vade": ileri(40), "no": "S-0007",
                 "tarih": gun(2), "aciklama": "Kalan borç için senet"})
    # perakende satış
    P("belgeler", {"tur": "perakende_fatura", "tarih": gun(1), "kalemler": [kalem("SLK-01", 3), kalem("CVI-01", 1)],
                   "odemeler": [{"yontem": "nakit", "hesap_id": kasa["id"], "tutar": 444}]})

    # giderler
    kira = P("gider_tanimlari", {"ad": "Dükkân kirası", "tutar": 18000, "kdv_orani": 0, "hesap_id": banka["id"], "aktif": 1})
    P("gider_tanimlari", {"ad": "Elektrik", "kdv_orani": 20, "hesap_id": banka["id"], "aktif": 1})
    P("gider_tanimlari", {"ad": "Muhasebeci ücreti", "tutar": 4500, "kdv_orani": 20, "hesap_id": banka["id"], "aktif": 1})
    P("hareketler", {"tur": "gider", "tarih": gun(26), "kategori": "Dükkân kirası", "tutar": 18000, "hesap_id": banka["id"]})
    P("hareketler", {"tur": "gider", "tarih": gun(14), "kategori": "Elektrik", "tutar": 2340, "kdv_tutari": 390, "hesap_id": banka["id"]})
    P("hareketler", {"tur": "gider", "tarih": gun(2), "kategori": "Yakıt", "tutar": 1500, "hesap_id": kasa["id"], "aciklama": "Kamyonet mazotu"})

    # hatırlatma
    P("hatirlatmalar", {"tarih": ileri(1), "baslik": "Yıldız Yapı'ya kalan kiremit teslimatı", "cari_id": c["yildiz"]["id"], "tamamlandi": 0})
    # ürün fotoğrafları (demo/urun-fotolari/<kod>.jpg)
    import base64
    klasor = os.path.join(KOK, "demo", "urun-fotolari")
    for kod, u in urunler.items():
        yol = os.path.join(klasor, kod + ".jpg")
        if os.path.isfile(yol):
            with open(yol, "rb") as f:
                ek = P("ekler", {"kaynak": "urun_foto", "kaynak_id": u["id"], "ad": "urun.jpg", "mime": "image/jpeg", "veri": base64.b64encode(f.read()).decode()})
            U(f"urunler/{u['id']}", {"foto_ek_id": ek["id"]})
    print("örnek veriler girildi")


def main():
    tmp = tempfile.mkdtemp(prefix="demo-veri-")
    env = {**os.environ, "MUHASEBE_VERI": tmp, "MUHASEBE_PORT": str(PORT), "PYTHONIOENCODING": "utf-8"}
    p = subprocess.Popen([sys.executable, os.path.join(KOK, "server.py"), "--tarayici-yok"], cwd=KOK, env=env,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(B + "giris", timeout=1)
                break
            except OSError:
                time.sleep(0.2)
        doldur()
    finally:
        p.terminate()
        p.wait(10)
    db = os.path.join(tmp, "muhasebe.db")
    conn = sqlite3.connect(db)
    for t in ("gunluk", "kullanicilar"):
        try:
            conn.execute(f"DELETE FROM {t}")
        except sqlite3.Error:
            pass
    for a, v in (("_giris_acik", "1"), ("_giris_ilk", "0"), ("_demo_tarih", dt.date.today().isoformat())):  # demo şifresi 1923 (giriş ekranında yazar)
        conn.execute("INSERT INTO ayarlar VALUES (?, ?) ON CONFLICT(anahtar) DO UPDATE SET deger = excluded.deger", (a, v))
    conn.execute("DELETE FROM ayarlar WHERE anahtar LIKE 'smtp\\_%' ESCAPE '\\' OR anahtar LIKE '\\_yedek%' ESCAPE '\\'")
    # "Son işlemler" kayıt zamanına göre sıralanır: örnek kayıtların zamanı kendi tarihleri olsun
    for (t,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall():
        kol = [k[1] for k in conn.execute(f"PRAGMA table_info({t})")]
        if "olusturma" in kol and "tarih" in kol:
            conn.execute(f"UPDATE {t} SET olusturma = substr(tarih, 1, 10) || substr(olusturma, 11) WHERE tarih GLOB '[0-9][0-9][0-9][0-9]-*'")
    conn.commit()
    conn.execute("VACUUM")
    conn.close()
    shutil.copy(db, CIKTI)
    hedef_ek = os.path.join(KOK, "demo", "ornek-ekler")  # demo ilk açılışta bu evrakları kendi klasörüne kopyalar
    shutil.rmtree(hedef_ek, ignore_errors=True)
    if os.path.isdir(os.path.join(tmp, "ekler")):
        shutil.copytree(os.path.join(tmp, "ekler"), hedef_ek)
    shutil.rmtree(tmp, ignore_errors=True)
    print("hazır:", CIKTI, os.path.getsize(CIKTI) // 1024, "KB")


if __name__ == "__main__":
    main()

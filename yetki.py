"""Kullanıcı yetkileri: neyi görebilir, neyi yapabilir. Kural yazılmamış her yol yöneticiden başkasına kapalıdır."""
import json
import re

# 0 göremez / yapamaz · 1 görür · 2 yapar
KUTULAR = [
    ("satis", "Satış, teklif, sipariş", 2), ("alis", "Alış", 2), ("tahsilat", "Tahsilat", 2), ("odeme", "Ödeme, gider, çek", 2),
    ("fiyat", "Satış fiyatı ve tutarlar", 1), ("kasa", "Kasa / banka toplamı", 1), ("maliyet", "Alış fiyatı ve kâr", 1),
    ("stok", "Stok girişi, sayım", 2), ("personel", "Personel maaşı, kredi", 2), ("sil", "Kayıt silme", 3),  # 3: yalnız yapar / yapamaz
    ("degistir", "Kayıtlı kaydı değiştirme", 4),  # 4: yapamaz / yalnız bugün kendi girdiğini / yapar
]
_AD = [k[0] for k in KUTULAR]
_R = lambda *v: dict(zip(_AD, v))
ROLLER = {
    "yonetici": ("Yönetici", _R(2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2)),
    "muhasebe": ("Muhasebe", _R(2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2)),
    "satis": ("Satış", _R(2, 0, 2, 0, 1, 0, 0, 1, 0, 0, 1)),
    "depo": ("Depo", _R(1, 1, 0, 0, 0, 0, 0, 2, 0, 0, 1)),
    "bakar": ("Yalnız bakar", _R(1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 0)),
}
SATIS_T = {"teklif", "satis_siparis", "satis_fatura", "perakende_fatura", "satis_iade"}
ALIS_T = {"alis_siparis", "alis_fatura", "alis_iade"}
FIYAT_ALAN = {"birim_fiyat", "net_tutar", "kdv_tutari", "toplam", "ara_toplam", "iskonto_toplam", "kdv_toplam", "genel_toplam", "iskonto_tutari",
              "tevkifat_tutari", "odenen", "bagli_odenen", "iade_toplam", "resmi_kesilen", "pay", "tutar", "iskonto_orani"}
MALIYET_ALAN = {"alis_fiyat", "ort_maliyet", "son_alis", "birim_maliyet", "alis_toplam", "maliyet"}
CARI_PARA = {"bakiye", "risk_cek", "borc_limiti"}
HESAP_T = {"kasa", "banka", "pos", "kredi_karti"}


class Yetkisiz(Exception):
    pass


def duzelt(rol, y):
    """Kutuları geçerli değerlere çeker; birbirini gerektirenleri tamamlar."""
    if rol == "yonetici":
        return dict(ROLLER["yonetici"][1])
    y = y if isinstance(y, dict) else {}
    s = {}
    for ad, _, tip in KUTULAR:
        try:
            v = int(y.get(ad, ROLLER[rol][1].get(ad, 0)))
        except (TypeError, ValueError):
            v = 0
        s[ad] = max(0, min(1 if tip == 1 else 2, v))
        if tip == 3 and s[ad] == 1:
            s[ad] = 0
    if s["alis"] == 2:
        s["maliyet"] = 1
    if s["maliyet"] or s["satis"] == 2 or s["alis"] == 2 or s["tahsilat"] or s["odeme"] or s["kasa"] or s["personel"]:
        s["fiyat"] = 1
    return s


DEGISEN = {"belgeler": "belgeler", "hareketler": "hareketler", "cekler": "cekler", "cari_fisler": "cari_fisler", "stok_hareketleri": "stok_hareketleri"}


def denetle(conn, k, m, yol, q, body, bugun=""):
    """İzin yoksa Yetkisiz fırlatır. k: {'id','rol','y'}"""
    if k["rol"] == "yonetici":
        return
    y = k["y"]
    if not _izin(conn, y, m, yol, q, body):
        raise Yetkisiz("Bu işlem için yetkiniz yok. Yöneticinize sorun.")
    # Kaydedilmiş kaydı değiştirmek ayrı yetki: yapamaz / yalnız bugün kendi girdiğini / yapar
    p = yol[len("/api/"):]
    x = re.fullmatch(r"(" + "|".join(DEGISEN) + r")/(\d+)(?:/(durum|vazgec))?", p)
    if x and (m == "PUT" or (m == "POST" and x[3])):
        r = _bir(conn, f"SELECT * FROM {x[1]} WHERE id=?", (int(x[2]),))
        if r and not degistirebilir(k, r, bugun):
            raise Yetkisiz("Kaydedilmiş kaydı değiştirme yetkiniz yok." if y["degistir"] == 0
                           else "Yalnız bugün kendi girdiğiniz kaydı değiştirebilirsiniz. Bu kayıt için yöneticinize sorun.")
        # Silme yetkisi olmayan, düzenlerken de satır silemez
        if r and x[1] == "belgeler" and m == "PUT" and y["sil"] != 2:
            eski = {i for (i,) in conn.execute("SELECT id FROM belge_kalemleri WHERE belge_id=?", (r["id"],))}
            yeni = {int(z["id"]) for z in (body.get("kalemler") or []) if str(z.get("id") or "").isdigit() and (z.get("aciklama") or z.get("urun_id"))}
            if eski - yeni:
                raise Yetkisiz("Kayıt silme yetkiniz olmadığı için belgeden satır silemezsiniz; miktarı değiştirebilirsiniz.")


def onaylanir(conn, k, m, yol, q, body):
    """Reddedilen istek değiştirme / silme ise yönetici onayıyla yapılabilir (kişinin o kayıt türünde yazma yetkisi olmalı)"""
    if m not in ("PUT", "DELETE") and not re.fullmatch(r"/api/belgeler/\d+/(durum|vazgec)", yol):
        return False
    y2 = {**k["y"], "sil": 2, "degistir": 2}
    try:
        return _izin(conn, y2, m, yol, q, dict(body))
    except Exception:  # noqa: BLE001
        return False


def degistirebilir(k, r, bugun):
    if k["rol"] == "yonetici" or k["y"]["degistir"] == 2:
        return True
    return k["y"]["degistir"] == 1 and r.get("ekleyen") == k["id"] and str(r.get("olusturma") or "")[:10] == bugun


def _bir(conn, sql, a):
    r = conn.execute(sql, a).fetchone()
    return dict(zip(r.keys(), tuple(r))) if r else None


def belge_g(y, tur, n=1):
    return y["satis"] >= n if tur in SATIS_T else y["alis"] >= n if tur in ALIS_T else False


def har_g(y, h, n=1):
    t = h.get("tur")
    if str(h.get("kategori") or "").startswith("Personel") or str(t).startswith("kredi"):
        return y["personel"] >= n
    if t == "tahsilat":
        return y["tahsilat"] >= n
    if t == "virman":
        return y["kasa"] >= 1 and y["odeme"] >= n
    if t == "cek_tahsil":
        return y["odeme"] >= n or (n == 1 and y["tahsilat"] >= 1)
    return y["odeme"] >= n


def cek_g(y, c, n=1):
    return y["odeme"] >= n or (c.get("yon") == "alinan" and y["tahsilat"] >= n)


def fis_g(y, n=1):
    return y["odeme"] >= n or (n == 1 and y["tahsilat"] >= 1)


def tam(y):
    return all(y[a] >= 1 for a in ("satis", "alis", "tahsilat", "odeme", "fiyat", "kasa", "maliyet", "personel"))


def ek_g(conn, y, kaynak, kid, yaz=False):
    n = 2 if yaz else 1
    if kaynak in ("cari_foto", "urun_foto"):
        return not yaz or (_cari_yaz(y) if kaynak == "cari_foto" else y["stok"] == 2)
    if kaynak == "belge":
        b = _bir(conn, "SELECT tur FROM belgeler WHERE id=?", (kid,))
        return bool(b) and (belge_g(y, b["tur"], n) or (yaz and belge_g(y, b["tur"]) and y["stok"] == 2))  # depo imzalı fişi yükleyebilir
    if kaynak == "cari":
        return _cari_yaz(y) if yaz else y["fiyat"] >= 1
    if kaynak == "hareket":
        h = _bir(conn, "SELECT * FROM hareketler WHERE id=?", (kid,))
        return bool(h) and har_g(y, h, n)
    if kaynak == "cek":
        c = _bir(conn, "SELECT * FROM cekler WHERE id=?", (kid,))
        return bool(c) and cek_g(y, c, n)
    if kaynak == "fis":
        return fis_g(y, n) or (yaz and y["tahsilat"] == 2)
    return False


def _cari_yaz(y):
    return y["satis"] == 2 or y["alis"] == 2 or y["tahsilat"] == 2 or y["odeme"] == 2


def _izin(conn, y, m, yol, q, body):
    p = yol[len("/api/"):]
    GET = m == "GET"
    sil = y["sil"] == 2
    if p in ("sartlar", "sartlar/kabul", "demo", "demo/sifirla", "giris", "giris/kilitle", "sifre-degistir", "kategoriler", "finans", "pdf", "yazdir", "excel", "eposta-gonder", "eposta-yaz", "whatsapp-hazirla"):
        return True
    if GET and (p in ("ayarlar", "hatirlatmalar", "hatirlatma-gecmis", "hesaplar", "yedek/durum") or p.startswith("pdf/")):
        return p != "yedek/durum"
    x = re.fullmatch(r"ek/(\d+)", p)
    if x:
        e = _bir(conn, "SELECT kaynak, kaynak_id FROM ekler WHERE id=?", (int(x[1]),))
        return bool(e) and ek_g(conn, y, e["kaynak"], e["kaynak_id"])
    if p == "ekler":
        d = q if GET else body
        return str(d.get("kaynak_id") or "").isdigit() and ek_g(conn, y, d.get("kaynak"), int(d["kaynak_id"]), not GET)
    x = re.fullmatch(r"ekler/(\d+)", p)
    if x:
        e = _bir(conn, "SELECT kaynak, kaynak_id FROM ekler WHERE id=?", (int(x[1]),))
        return bool(e) and (sil or e["kaynak"].endswith("_foto")) and ek_g(conn, y, e["kaynak"], e["kaynak_id"], True)
    # --- belgeler
    if p == "belgeler":
        if GET:
            return y["satis"] >= 1 or y["alis"] >= 1
        tur = body.get("tur")
        if body.get("pesinat") and (y["tahsilat"] if tur in SATIS_T else y["odeme"]) < 2:
            return False
        return belge_g(y, tur, 2)
    x = re.fullmatch(r"belgeler/(\d+)(?:/([a-z-]+))?", p)
    if x:
        b = _bir(conn, "SELECT tur FROM belgeler WHERE id=?", (int(x[1]),))
        if not b:
            return True  # "bulunamadı" hatasını asıl yol verir
        t, alt = b["tur"], x[2]
        if GET and not alt:
            return belge_g(y, t)
        if m == "DELETE":
            return sil and belge_g(y, t, 2)
        if alt == "tahsilat":
            return y["tahsilat"] == 2 if t in SATIS_T else y["odeme"] == 2
        if alt == "donustur":
            return belge_g(y, t) and belge_g(y, body.get("hedef"), 2)
        if m == "PUT" and body.get("tur") not in (None, "", t):
            return False
        return belge_g(y, t, 2)
    if p == "cari-tahsilat":
        return y["tahsilat"] == 2 if body.get("tur") == "tahsilat" else y["odeme"] == 2
    # --- tanımlar
    x = re.fullmatch(r"cariler(?:/(\d+))?(?:/(ekstre|urun-rapor))?", p)
    if x:
        if x[2] == "urun-rapor":
            return y["fiyat"] >= 1 and (y["alis"] >= 1 and y["maliyet"] >= 1 if q.get("yon") == "alis" else y["satis"] >= 1)
        if x[2]:
            return y["fiyat"] >= 1
        if GET:
            return any(y[a] >= 1 for a in ("satis", "alis", "tahsilat", "odeme"))
        return _cari_yaz(y) and (m != "DELETE" or sil)
    if re.fullmatch(r"gider_tanimlari(?:/\d+)?", p):
        return y["odeme"] >= 1 if GET else y["odeme"] == 2 and (m != "DELETE" or sil)
    if re.fullmatch(r"depolar/\d+/bagla", p):
        return y["stok"] == 2
    if re.fullmatch(r"depolar(?:/\d+)?", p):
        return y["stok"] >= 1 or y["satis"] >= 1 or y["alis"] >= 1 if GET else y["stok"] == 2 and (m != "DELETE" or sil)
    x = re.fullmatch(r"(urunler|stok_hareketleri)(?:/(\d+))?", p)
    if x:
        if GET:
            return y["stok"] >= 1 or (x[1] == "urunler" and (y["satis"] >= 1 or y["alis"] >= 1))
        for alan, kutu in (("alis_fiyat", "maliyet"), ("satis_fiyat", "fiyat")):
            if not y[kutu]:
                body.pop(alan, None)  # görmediği fiyatı boşla ezmesin
        return (y["stok"] == 2 or (x[1] == "urunler" and y["alis"] == 2)) and (m != "DELETE" or sil)
    x = re.fullmatch(r"hareketler(?:/(\d+))?", p)
    if x:
        if GET and not x[1]:
            return y["tahsilat"] >= 1 or y["odeme"] >= 1
        eski = _bir(conn, "SELECT * FROM hareketler WHERE id=?", (int(x[1]),)) if x[1] else None
        if x[1] and not eski:
            return True
        if GET:
            return har_g(y, eski)
        if m == "POST":
            return _har_yaz(y, body)
        if m == "PUT":
            return _har_yaz(y, eski) and _har_yaz(y, {**eski, **body})
        return sil and _har_yaz(y, eski)
    x = re.fullmatch(r"cekler(?:/(\d+|toplu))?(?:/(islem))?", p)
    if x:
        if GET and not x[1]:
            return y["tahsilat"] >= 1 or y["odeme"] >= 1
        if x[1] and x[1] != "toplu":
            c = _bir(conn, "SELECT * FROM cekler WHERE id=?", (int(x[1]),))
            if not c:
                return True
            if GET:
                return cek_g(y, c)
            if x[2]:
                return y["odeme"] == 2
            return cek_g(y, c, 2) and cek_g(y, {**c, **body}, 2) and (m != "DELETE" or sil)
        return cek_g(y, body, 2)
    x = re.fullmatch(r"cari_fisler(?:/(\d+))?", p)
    if x:
        return fis_g(y) if GET else y["odeme"] == 2 and (m != "DELETE" or sil)
    if re.fullmatch(r"hatirlatmalar(/\d+)?", p):
        return GET or _cari_yaz(y) or y["stok"] == 2
    if re.fullmatch(r"gorusmeler(/\d+)?", p):
        return y["fiyat"] >= 1 and (GET or _cari_yaz(y))
    x = re.fullmatch(r"hesaplar(?:/(\d+))?(?:/(ekstre))?", p)
    if x:
        if x[2]:
            return y["kasa"] >= 1
        if GET:
            return True
        return y["kasa"] >= 1 and y["odeme"] == 2 and (m != "DELETE" or sil)
    # --- arşiv, resmî fatura, fiyatlar
    x = re.fullmatch(r"silinenler(?:/(\d+))?(?:/(geri-al))?", p)
    if x:
        if not sil:
            return False
        if not x[1]:
            return True
        s = _bir(conn, "SELECT * FROM silinenler WHERE id=?", (int(x[1]),))
        return not s or silinen_g(y, s, 2 if x[2] else 1)
    if p == "resmi":
        idler = [int(i) for i in (body.get("belgeler") or []) if str(i).isdigit()]
        turler = [r[0] for i in idler for r in conn.execute("SELECT tur FROM belgeler WHERE id=?", (i,))]
        return bool(turler) and all(belge_g(y, t, 2) for t in turler)
    x = re.fullmatch(r"resmi/(\d+)", p)
    if x:
        turler = [r[0] for r in conn.execute("SELECT b.tur FROM resmi_bag x JOIN belgeler b ON b.id = x.belge_id WHERE x.resmi_id=?", (int(x[1]),))]
        return all(belge_g(y, t, 2) for t in turler) and (m != "DELETE" or sil)
    if p == "urun-fiyatlari":
        return y["maliyet"] >= 1 if q.get("yon") == "alis" else y["fiyat"] >= 1 and y["satis"] >= 1
    if p == "fiyat-kontrol":
        return y["satis"] == 2
    # --- raporlar
    if p in ("rapor/ozet", "rapor/son-islemler"):
        return tam(y)
    if p == "rapor/takvim":
        return True
    if p == "rapor/vadesi-gecen":
        return y["fiyat"] >= 1 and y["tahsilat"] >= 1
    if p == "rapor/hesaplar":
        return y["kasa"] >= 1
    if p in ("rapor/kar-zarar", "rapor/kdv", "rapor/stok"):
        return tam(y)
    if p == "rapor/acik-siparisler":
        return belge_g(y, q.get("tur") or "satis_siparis")
    if p == "gun-sonu":
        return y["kasa"] >= 1
    if re.match(r"(personel|personel-hareket|krediler|kredi-taksit)(/|$)", p):
        return y["personel"] >= 1 if GET else y["personel"] == 2 and (m != "DELETE" or sil)
    return False


def _har_yaz(y, h):
    t = h.get("tur")
    return y["tahsilat"] == 2 if t == "tahsilat" else har_g(y, h, 2)


def silinen_g(y, s, n=1):
    if s["kaynak"] == "belge":
        return belge_g(y, s["kayit_tur"], n)
    if s["kaynak"] == "hareket":
        return har_g(y, {"tur": s["kayit_tur"]}, n)
    return y["odeme"] >= n


def suz(k, yol, q, res):
    """Yanıttan yetkisiz kayıtları ve tutarları çıkarır."""
    if k["rol"] == "yonetici":
        return res
    y = k["y"]
    p = yol[len("/api/"):]
    if p == "ayarlar" and isinstance(res, dict):
        return {a: v for a, v in res.items() if not a.startswith("smtp_") or a in ("smtp_hazir", "smtp_kullanici")}
    if p == "hareketler" and isinstance(res, list):
        res = [h for h in res if har_g(y, h)]
    elif p == "cekler" and isinstance(res, list):
        res = [c for c in res if cek_g(y, c)]
    elif p == "silinenler" and isinstance(res, list):
        res = [s for s in res if silinen_g(y, s)]
    elif p == "rapor/takvim" and isinstance(res, dict):
        def gor(o):
            t = o["tur"]
            if t == "hatirlatma":
                return True
            if t in ("maas", "kredi"):
                return y["personel"] >= 1
            return y["tahsilat"] >= 1 if o["yon"] == "giris" else y["odeme"] >= 1
        og = [o for o in res["ogeler"] if gor(o)]
        top = lambda simdi, yon: round(sum(o["tutar"] or 0 for o in og if (o["bugun"] or o["gecikmis"]) == simdi and o["yon"] == yon), 2)
        res = {**res, "ogeler": og, "bugun_giris": top(True, "giris"), "bugun_cikis": top(True, "cikis"), "yaklasan_giris": top(False, "giris"), "yaklasan_cikis": top(False, "cikis")}
    return _gez(y, res, False)


def _gez(y, d, gizli):
    if isinstance(d, list):
        return [_gez(y, v, gizli) for v in d if not (_belge_mi(v) and not belge_g(y, v["tur"]))]
    if not isinstance(d, dict):
        return d
    t = d.get("tur")
    if _belge_mi(d) and (not y["fiyat"] or (t in ALIS_T and not y["maliyet"])):
        gizli = True
    b = d.get("belge")
    if isinstance(b, dict) and b.get("tur") in ALIS_T and not y["maliyet"]:
        gizli = True
    s = {}
    for a, v in d.items():
        if a in MALIYET_ALAN and not y["maliyet"]:
            v = None
        elif a == "satis_fiyat" and not y["fiyat"]:
            v = None
        elif a == "bakiye" and t in HESAP_T:
            v = v if y["kasa"] else None
        elif a in CARI_PARA and not y["fiyat"]:
            v = None
        elif (gizli or not y["fiyat"]) and a in FIYAT_ALAN:
            v = None
        elif gizli and a == "kalan" and "genel_toplam" in d:
            v = None
        elif gizli and a in ("odemeler", "resmi"):
            v = []
        elif a == "veri" and isinstance(v, str) and v[:1] in "{[":
            try:
                v = json.dumps(_gez(y, json.loads(v), gizli), ensure_ascii=False)
            except ValueError:
                pass
        else:
            v = _gez(y, v, gizli)
        s[a] = v
    return s


def _belge_mi(v):
    return isinstance(v, dict) and v.get("tur") in (SATIS_T | ALIS_T) and "no" in v and ("genel_toplam" in v or "kalemler" in v or "cari_id" in v)

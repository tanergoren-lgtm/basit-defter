"""Çalışan demo exe'yi (http://127.0.0.1:8790) uçtan uca dener. Önce exe'yi --tarayici-yok ile açın.

Kullanım:  py -3 demo/demo_dene.py
"""
import http.cookiejar
import json
import urllib.error
import urllib.request

import sys
B = f"http://127.0.0.1:{sys.argv[1] if len(sys.argv) > 1 else 8790}/api/"
A = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def istek(m, yol, g=None, ham=False):
    r = urllib.request.Request(B + yol, data=json.dumps(g).encode() if g is not None else None, method=m, headers={"Content-Type": "application/json"})
    try:
        with A.open(r, timeout=90) as x:
            v = x.read()
            return (len(v), x.headers.get("Content-Type")) if ham else json.loads(v)
    except urllib.error.HTTPError as e:
        return {"HATA": e.code, "govde": e.read()[:200].decode("utf-8", "replace")}


def main():
    sonuc = []
    def bak(ad, v, ok=None):
        ok = (not (isinstance(v, dict) and "HATA" in v)) if ok is None else ok
        sonuc.append(("OK " if ok else "XX ") + ad + ("" if ok else " " + str(v)[:200]))
    bak("giriş 1923", istek("POST", "giris", {"sifre": "1923"}))
    s = istek("GET", "sartlar")
    bak("şartlarda yer tutucu yok", s, "[" not in s.get("html", "["))
    bak("şartlar kabul", istek("POST", "sartlar/kabul", {"surum": s.get("surum"), "onaylar": [True] * len(s.get("onaylar", []))}))
    c = istek("GET", "cariler"); u = istek("GET", "urunler"); h = istek("GET", "hesaplar")
    bak("listeler", c, isinstance(c, list) and len(c) > 5)
    bak("ürün fotoğrafları", u, isinstance(u, list) and sum(1 for x in u if x.get("foto_ek_id")) >= 10)
    musteri = c[1]
    f = istek("POST", "belgeler", {"tur": "satis_fatura", "cari_id": musteri["id"], "tarih": "2026-12-10",
              "kalemler": [{"urun_id": u[0]["id"], "aciklama": u[0]["ad"], "miktar": 2, "birim": u[0]["birim"], "birim_fiyat": 100, "kdv_orani": 20}]})
    bak("fatura", f)
    bak("tahsilat", istek("POST", "cari-tahsilat", {"tur": "tahsilat", "cari_id": musteri["id"], "tarih": "2026-12-10", "odemeler": [{"yontem": "nakit", "tutar": 240, "hesap_id": h[0]["id"]}]}))
    bak("ekstre", istek("GET", f"cariler/{musteri['id']}/ekstre"))
    bak("kâr raporu", istek("GET", "rapor/kar-zarar?bas=2026-12-01&bit=2026-12-31"))
    bak("PDF", istek("POST", "pdf", {"baslik": "deneme", "html": "<html><head></head><body><h1>Basit Defter</h1></body></html>"}))
    bak("Excel", istek("GET", "aktarim/liste?tur=urun", ham=True))
    bak("yedek durumu", istek("GET", "yedek/durum"))
    e = istek("POST", "eposta-gonder", {"kime": "a@b.co"})
    bak("e-posta demoda kapalı", e, isinstance(e, dict) and "HATA" in e)
    print("\n".join(sonuc))


if __name__ == "__main__":
    main()

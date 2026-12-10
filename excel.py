"""Küçük .xlsx okuyucu / yazıcı (ek paket gerekmez)."""
import datetime as dt
import io
import posixpath
import re
import zipfile
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

N = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
AZAMI_DOSYA, AZAMI_ACIK, AZAMI_SATIR, AZAMI_SUTUN = 10 * 1024 * 1024, 60 * 1024 * 1024, 5000, 60


class ExcelHata(Exception):
    pass


class HucreHata(str):
    """#YOK, #DEĞER! gibi hata veren Excel hücresi"""


def _xml(z, ad):
    ham = z.read(ad)
    if b"<!DOCTYPE" in ham or b"<!ENTITY" in ham:
        raise ExcelHata("Dosya güvenli değil, okunmadı.")
    return ET.fromstring(ham)


def oku(veri):
    """İlk sayfayı okur: [(satır no, [hücre, ...])]. Boş satırlar atlanır."""
    if len(veri) > AZAMI_DOSYA:
        raise ExcelHata("Dosya 10 MB'tan büyük olamaz.")
    try:
        with zipfile.ZipFile(io.BytesIO(veri)) as z:
            if sum(i.file_size for i in z.infolist()) > AZAMI_ACIK:
                raise ExcelHata("Dosya çok büyük.")
            return _oku(z)
    except (zipfile.BadZipFile, ET.ParseError, KeyError, IndexError, ValueError, TypeError, RuntimeError, NotImplementedError):
        raise ExcelHata("Dosya okunamadı. Excel'de \"Farklı kaydet → Excel Çalışma Kitabı (.xlsx)\" ile kaydedip yeniden deneyin.")


def _metin(el):
    p = []
    for c in el:  # fonetik okunuş (rPh) hariç bütün metin parçaları
        if c.tag == N + "t":
            p.append(c.text or "")
        elif c.tag == N + "r":
            p.extend(t.text or "" for t in c.findall(N + "t"))
    return re.sub(r"_x([0-9A-Fa-f]{4})_", lambda m: chr(int(m.group(1), 16)), "".join(p))


def _oku(z):
    wb = _xml(z, "xl/workbook.xml")
    rel = {r.get("Id"): r.get("Target") for r in _xml(z, "xl/_rels/workbook.xml.rels")}
    hedef = rel[wb.find(N + "sheets")[0].get(R + "id")]
    yol = hedef.lstrip("/") if hedef.startswith("/") else posixpath.normpath(posixpath.join("xl", hedef))
    ortak = []
    if "xl/sharedStrings.xml" in z.namelist():
        ortak = [_metin(si) for si in _xml(z, "xl/sharedStrings.xml").findall(N + "si")]
    out, sn = [], 0
    for satir in _xml(z, yol).iter(N + "row"):
        sn = int(satir.get("r") or sn + 1)
        h, kol = [], -1
        for c in satir.findall(N + "c"):
            m = re.match(r"([A-Z]+)", c.get("r") or "")
            if m:
                kol = 0
                for ch in m.group(1):
                    kol = kol * 26 + ord(ch) - 64
                kol -= 1
            else:
                kol += 1
            if kol >= AZAMI_SUTUN:
                continue
            tip, v = c.get("t"), c.find(N + "v")
            if tip == "inlineStr":
                d = _metin(c.find(N + "is")) if c.find(N + "is") is not None else None
            elif v is None or v.text is None:
                d = None
            elif tip == "s":
                d = ortak[int(v.text)]
            elif tip == "e":
                d = HucreHata(v.text)
            elif tip in ("str", "d", "b"):
                d = v.text
            else:
                d = float(v.text)
            h.extend([None] * (kol + 1 - len(h)))
            h[kol] = d
        if any(str(x).strip() for x in h if x is not None):
            out.append((sn, h))
            if len(out) > AZAMI_SATIR:
                raise ExcelHata(f"Dosyada {AZAMI_SATIR} satırdan fazla kayıt var; bölerek aktarın.")
    return out


def tarih_cevir(d):
    """Excel hücresinden ISO tarih (sayı = Excel gün numarası). Anlaşılmazsa ValueError."""
    if isinstance(d, float):
        if not 20000 <= d <= 80000:
            raise ValueError
        return (dt.date(1899, 12, 30) + dt.timedelta(days=int(d))).isoformat()
    s = str(d).strip()[:10]
    m = re.match(r"^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$", s)
    if m:
        return dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat()
    return dt.date.fromisoformat(s).isoformat()


def sayi_cevir(d):
    """1.234,50 · 1234.5 · 12,5 ₺ → float. Anlaşılmazsa ValueError."""
    if isinstance(d, HucreHata):
        raise ValueError
    s = d
    if not isinstance(d, float):
        s = re.sub(r"(₺|TL|\s)", "", str(d), flags=re.I)
        if not re.match(r"^-?[0-9.,]+$", s):
            raise ValueError
        if "," in s:
            if not re.match(r"^-?(\d+|\d{1,3}(\.\d{3})+),\d+$", s):
                raise ValueError
            s = s.replace(".", "").replace(",", ".")
        elif re.match(r"^-?[1-9]\d{0,2}(\.\d{3})+$", s):
            s = s.replace(".", "")
    s = float(s)
    if not abs(s) < 1e12:
        raise ValueError
    return s


def metin_cevir(d):
    if d is None or isinstance(d, HucreHata):
        return ""
    if isinstance(d, float):
        return str(int(d)) if d == int(d) else repr(d)
    return re.sub(r"\s+", " ", d).strip()


def _harf(i):
    return chr(65 + i) if i < 26 else chr(64 + i // 26) + chr(65 + i % 26)


def _hucre(ad, deger, stil):
    if deger is None or deger == "":
        return f'<c r="{ad}" s="{stil}"/>'
    if isinstance(deger, (int, float)):
        return f'<c r="{ad}" s="{stil}"><v>{deger!r}</v></c>'
    t = escape(re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(deger)))
    return f'<c r="{ad}" s="{stil}" t="inlineStr"><is><t xml:space="preserve">{t}</t></is></c>'


_KENAR = "".join(f'<{k} style="thin"><color rgb="FFD3DCE7"/></{k}>' for k in ("left", "right", "top", "bottom"))
_DOLGU = "".join(f'<fill><patternFill patternType="solid"><fgColor rgb="{r}"/></patternFill></fill>' for r in ("FF1F5FA8", "FFFFF6D6", "FFF1F4F7"))
# Biçimler: 0 düz, 1 başlık, 2 metin, 3 bilgi (gri), 4 doldurulacak sayı (sarı), 5 doldurulacak tarih, 6 doldurulacak metin, 7 sayı, 8 tutar
STIL = f"""<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00##"/><numFmt numFmtId="165" formatCode="dd\\.mm\\.yyyy"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF7A8794"/><name val="Calibri"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>{_DOLGU}</fills>
<borders count="2"><border><left/><right/><top/><bottom/></border><border>{_KENAR}</border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1"/>
<xf numFmtId="165" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1"/>
<xf numFmtId="49" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"""


def yaz(kolonlar, satirlar, aciklama, bos_satir=200, ikinci="Nasıl doldurulur"):
    """kolonlar: [(başlık, genişlik, biçim, açılır seçenekler | None)]"""
    bas = "".join(_hucre(_harf(i) + "1", k[0], 1) for i, k in enumerate(kolonlar))
    x = [f'<row r="1" ht="34" customHeight="1">{bas}</row>']
    for n, s in enumerate(list(satirlar) + [[None] * len(kolonlar)] * bos_satir, 2):
        x.append(f'<row r="{n}">' + "".join(_hucre(_harf(i) + str(n), s[i], k[2]) for i, k in enumerate(kolonlar)) + "</row>")
    son = len(satirlar) + bos_satir + 1
    dv = [f'<dataValidation type="list" allowBlank="1" sqref="{_harf(i)}2:{_harf(i)}{son}"><formula1>"{",".join(k[3])}"</formula1></dataValidation>'
          for i, k in enumerate(kolonlar) if k[3]]
    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    h = '<?xml version="1.0" encoding="UTF-8"?>'
    donuk = 3 if len(kolonlar) > 2 and kolonlar[2][0] == "Ürün adı" else min(2, len(kolonlar))
    sayfa1 = (f'{h}<worksheet {ns}><sheetViews><sheetView tabSelected="1" workbookViewId="0">'
              f'<pane xSplit="{donuk}" ySplit="1" topLeftCell="{_harf(donuk)}2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>'
              + "".join(f'<col min="{i + 1}" max="{i + 1}" width="{k[1]}" customWidth="1"/>' for i, k in enumerate(kolonlar))
              + f'</cols><sheetData>{"".join(x)}</sheetData>'
              + (f'<dataValidations count="{len(dv)}">{"".join(dv)}</dataValidations>' if dv else "") + "</worksheet>")
    sayfa2 = (f'{h}<worksheet {ns}><cols><col min="1" max="1" width="110" customWidth="1"/></cols><sheetData>'
              + "".join(f'<row r="{i}">{_hucre(f"A{i}", a, 0)}</row>' for i, a in enumerate(aciklama, 1)) + "</sheetData></worksheet>")
    pr = "http://schemas.openxmlformats.org/package/2006"
    od = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    sm = "application/vnd.openxmlformats-officedocument.spreadsheetml"
    parca = "".join(f'<Override PartName="/xl/{y}.xml" ContentType="{sm}.{t}+xml"/>' for y, t in (
        ("workbook", "sheet.main"), ("worksheets/sheet1", "worksheet"), ("worksheets/sheet2", "worksheet"), ("styles", "styles")))
    bag = "".join(f'<Relationship Id="rId{i}" Type="{od}/{t}" Target="{y}.xml"/>' for i, t, y in (
        (1, "worksheet", "worksheets/sheet1"), (2, "worksheet", "worksheets/sheet2"), (3, "styles", "styles")))
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", f'{h}<Types xmlns="{pr}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   f'<Default Extension="xml" ContentType="application/xml"/>{parca}</Types>')
        z.writestr("_rels/.rels", f'{h}<Relationships xmlns="{pr}/relationships"><Relationship Id="rId1" Type="{od}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr("xl/workbook.xml", f'{h}<workbook {ns} xmlns:r="{od}"><sheets><sheet name="Liste" sheetId="1" r:id="rId1"/><sheet name="{ikinci}" sheetId="2" r:id="rId2"/></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels", f'{h}<Relationships xmlns="{pr}/relationships">{bag}</Relationships>')
        z.writestr("xl/worksheets/sheet1.xml", sayfa1)
        z.writestr("xl/worksheets/sheet2.xml", sayfa2)
        z.writestr("xl/styles.xml", STIL)
    return b.getvalue()

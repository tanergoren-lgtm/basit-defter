'use strict';
/* Basit Defter - tek sayfa arayüz (kütüphanesiz) */

// ------------------------------------------------------------------ yardımcılar
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NF = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NQ = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
/* Giren kullanıcı ve yetkileri (asıl denetim sunucuda; burada yetkisiz menü ve düğmeler gizlenir) */
let BEN = null;
const Y = (ad, n = 1) => !BEN || BEN.rol === 'yonetici' || (BEN.y[ad] || 0) >= n;
const yoneticiMi = () => !BEN || BEN.rol === 'yonetici';
const tamYetki = () => ['satis', 'alis', 'tahsilat', 'odeme', 'fiyat', 'kasa', 'maliyet', 'personel'].every(a => Y(a));
const belgeYazar = tur => Y(String(tur).startsWith('alis') ? 'alis' : 'satis', 2), belgeGorur = tur => Y(String(tur).startsWith('alis') ? 'alis' : 'satis');
/* Kaydedilmiş kayıt değiştirilebilir mi (yetki: yapar / yalnız bugün kendi girdiği) */
const degistirir = r => yoneticiMi() || Y('degistir', 2) || (Y('degistir') && r && r.ekleyen === BEN.id && String(r.olusturma || '').slice(0, 10) === bugun());
const cariYazar = () => ['satis', 'alis', 'tahsilat', 'odeme'].some(a => Y(a, 2));
const para = n => n == null && BEN && BEN.rol !== 'yonetici' && (!Y('fiyat') || !Y('maliyet')) || !Y('fiyat') ? '•••' : NF.format(+n || 0) + ' ₺';
const sayi = n => NQ.format(+n || 0);
/* 2. birim karşılığı: 10 Paket × 2,4 → "24 m²" (ürün kartındaki çevrim, satırda saklanır) */
const ikinciMiktar = (k, miktar = k.miktar) => k.birim2 && +k.birim2_oran > 0 ? `${sayi(Math.round((+miktar || 0) * k.birim2_oran * 1000) / 1000)} ${k.birim2}` : '';
const tarih = d => d ? String(d).slice(0, 10).split('-').reverse().join('.') : '';
const bugun = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const gunEkle = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const r2 = x => Math.round((+x || 0) * 100 + 1e-7) / 100;
const trSirala = (a, b) => String(a).localeCompare(String(b), 'tr', { numeric: true });
const icerik = () => $('#icerik');
const zaman = s => s ? `${tarih(s)} ${String(s).slice(11, 16)}` : '';

/* Hesap makinesi: "15*3", "25-12", "1.250,50", "12,5x4" gibi girişleri sayıya çevirir.
   Boşsa '' döner, geçersizse NaN. */
function hesapla(metin) {
  let s = String(metin ?? '').trim().replace(/\s+/g, '').replace(/[x×X]/g, '*').replace(/÷/g, '/');
  if (s === '') return '';
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '');
  s = s.replace(/,/g, '.');
  if (!/^[-+*/().\d]+$/.test(s) || /[-+*/.]$/.test(s)) return NaN;
  let v;
  try { v = Function('"use strict"; return (' + s + ');')(); } catch (e) { return NaN; }
  if (typeof v !== 'number' || !isFinite(v)) return NaN;
  return Math.round(v * 1e6) / 1e6;
}
/* Sayıyı kutuya yazmak için: 12.5 -> "12,5" */
function sayiYaz(n, ondalik = 6) {
  if (n === '' || n === null || n === undefined || Number.isNaN(+n)) return '';
  const k = 10 ** ondalik;
  return String(Math.round(+n * k) / k).replace('.', ',');
}
function hesapUygula(i) {
  const v = hesapla(i.value);
  if (v === '') { i.classList.remove('hatali'); return v; }
  if (Number.isNaN(v)) { i.classList.add('hatali'); i.title = 'Geçersiz işlem. Örnek: 15*3 veya 25-12'; return v; }
  i.classList.remove('hatali'); i.title = '';
  if (/[-+*/()x×]/i.test(i.value.trim().replace(/^-/, ''))) i.value = sayiYaz(v);
  return v;
}

/* Liste sıralama seçimi (son seçim hatırlanır) */
function siralaSecimi(anahtar, secenekler) {
  const kayitli = localStorage.getItem('sirala_' + anahtar);
  const deger = secenekler.some(s => s[0] === kayitli) ? kayitli : secenekler[0][0];
  return `<select id="sirala" data-anahtar="${anahtar}" title="Sıralama">${secenekler.map(([v, t]) =>
    `<option value="${v}" ${v === deger ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
}
function siralamaOku() {
  const s = $('#sirala');
  localStorage.setItem('sirala_' + s.dataset.anahtar, s.value);
  return s.value;
}
const SIRA = {
  yeni: (a, b) => String(b.olusturma || '').localeCompare(String(a.olusturma || '')) || b.id - a.id,
  eski: (a, b) => String(a.olusturma || '').localeCompare(String(b.olusturma || '')) || a.id - b.id,
};

/* --- Giriş şifresi: kilit ekranı. Alttaki sayfa olduğu gibi kalır; şifre girilince kaldığı yerden sürer --- */
let GIRIS_BEKLE = null, GIRIS_ACIK = false, SON_HAREKET = Date.now();
async function girisIstek(url, govde) {
  const r = await fetch('/api/' + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(govde || {}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.hata || 'Sunucuya ulaşılamadı.');
  return d;
}
function girisEkrani() {
  if (GIRIS_BEKLE) return GIRIS_BEKLE;
  GIRIS_BEKLE = new Promise(async resolve => {
    const durum = await fetch('/api/giris').then(r => r.json()).catch(() => ({ acik: true }));
    const onceki = document.activeElement, kutu = document.createElement('div');
    kutu.className = 'giris-perde';
    document.body.appendChild(kutu);
    const diger = [...document.body.children].filter(x => x !== kutu && x.tagName !== 'SCRIPT');
    diger.forEach(x => { x.inert = true; });
    let GIREN = null;
    const bitti = async () => {
      if (!GIREN) GIREN = (await fetch('/api/giris').then(r => r.json()).catch(() => ({}))).ben || null;
      // Başka kullanıcı girdiyse öncekinin yarım işi sürdürülmez: sayfa baştan açılır
      if (BEN && GIREN && BEN.id !== GIREN.id) { AYRILMA_KONTROL = null; sessionStorage.clear(); history.replaceState(null, '', location.pathname + '#/'); location.reload(); return; }
      benAyarla(GIREN); setTimeout(() => bildirimGoster(), 900);
      diger.forEach(x => { x.inert = false; }); kutu.remove(); GIRIS_BEKLE = null; GIRIS_ACIK = true; SON_HAREKET = Date.now();
      if (onceki && onceki.isConnected && onceki.focus) onceki.focus();
      resolve();
    };
    const cizim = govde => { kutu.innerHTML = `<form class="giris-kart"><img src="/basit-defter-logo.svg" alt="">${govde}<div class="giris-hata" role="alert"></div></form>${IMZA_HTML}`; const i = $('input', kutu); if (i) i.focus(); };
    const hata = e => { $('.giris-hata', kutu).textContent = e.message; const k = $('.giris-kart', kutu); k.classList.remove('salla'); void k.offsetWidth; k.classList.add('salla'); };
    const gonder = f => { $('form', kutu).onsubmit = async e => { e.preventDefault(); const b = $('button[type=submit]', kutu); b.disabled = true; try { await f(); } catch (x) { hata(x); const i = $('input', kutu); if (i) { i.focus(); i.select(); } } b.disabled = false; }; };
    const giris = () => {
      const ks = durum.kullanicilar || [], son = localStorage.getItem('son_kullanici') || '0';
      cizim(`<h1>Basit Defter</h1>${ks.length > 1 ? `<label for="gr_kim">Kim giriyor?</label><select id="gr_kim">${ks.map(k => `<option value="${k.id}" ${String(k.id) === son ? 'selected' : ''}>${esc(k.ad)}</option>`).join('')}</select>` : ''}
        <label for="gr_s">Şifre</label><input id="gr_s" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off">
        ${durum.demo ? '<small class="giris-demo">Demo şifresi: <b>1923</b></small>' : durum.ilk ? '<small class="soluk">İlk şifre: <b>1923</b>. Girdikten sonra kendi şifrenizi belirleyin.</small>' : ''}
        <button type="submit" class="ana" data-ikonlu>Giriş</button><small class="giris-not">Basit Defter henüz geliştirme aşamasındadır ve hata içerebilir; önemli kayıtlarınızı ayrıca başka yerde de tutun ve düzenli yedek alın.</small>${durum.kurtarma ? '<button type="button" class="giris-link" data-ikonlu>Şifremi unuttum</button>' : ''}`);
      const kim = $('#gr_kim', kutu), link = $('.giris-link', kutu);
      const kimBak = () => { if (link) link.textContent = kim && kim.value !== '0' ? 'Şifremi unuttum (yöneticiye sorun)' : 'Şifremi unuttum'; };
      if (kim) kim.onchange = () => { kimBak(); $('#gr_s', kutu).focus(); }; kimBak(); $('#gr_s', kutu).focus();
      gonder(async () => { const sifre = $('#gr_s', kutu).value, d = await girisIstek('giris', { kullanici: kim ? +kim.value : 0, sifre });
        localStorage.setItem('son_kullanici', d.ben.id); GIREN = d.ben;
        if (d.ilk) ilkSor(sifre, d.ben); else bitti(); });
      if (link) link.onclick = () => { if (kim && kim.value !== '0') hata(new Error('Yönetici, Ayarlar → Kullanıcılar bölümünden size yeni şifre verebilir.')); else kurtar(); };
    };
    const kodGoster = kod => {
      cizim(`<h1>Kurtarma kodu</h1><p>Şifrenizi unutursanız bu kodla yenilersiniz. <b>Bir kez gösterilir</b>; yazın ya da yazdırıp saklayın.</p><div class="giris-kod">${esc(kod)}</div>
        <button type="button" id="gr_yaz" data-ikonlu>Yazdır</button><label class="onay"><input type="checkbox" id="gr_ok"> Kodu sakladım</label><button type="submit" class="ana" data-ikonlu>Devam</button>`);
      $('#gr_yaz', kutu).onclick = () => yazdirAc('Kurtarma kodu', `<h2>Basit Defter kurtarma kodu</h2><p style="font-size:26px;letter-spacing:2px"><b>${esc(kod)}</b></p><p>${tarih(bugun())}. Güvenli bir yerde saklayın.</p>`);
      gonder(async () => { if (!$('#gr_ok', kutu).checked) throw new Error('Önce kodu saklayıp kutuyu işaretleyin.'); bitti(); });
    };
    const ikiSifre = () => { const a = $('#gr_y', kutu).value, b2 = $('#gr_y2', kutu).value; if (a !== b2) throw new Error('İki şifre aynı değil.'); return a; };
    const alanlar = '<label for="gr_y">Yeni şifre (en az 4)</label><input id="gr_y" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off"><label for="gr_y2">Yeni şifre (tekrar)</label><input id="gr_y2" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off">';
    const ilkSor = (eski, ben) => {
      if (ben && ben.id) {  // yöneticinin verdiği ilk şifre: kişi kendi şifresini koymadan giremez
        cizim(`<h1>Kendi şifrenizi belirleyin</h1><p class="soluk">Hoş geldiniz ${esc(ben.ad)}. Bu şifreyi yalnız siz bileceksiniz.</p>${alanlar}<button type="submit" class="ana" data-ikonlu>Şifreyi kaydet</button>`);
        gonder(async () => { await girisIstek('sifre-degistir', { eski, yeni: ikiSifre() }); GIREN = { ...ben, ilk: 0 }; bitti(); });
        return;
      }
      if (sessionStorage.getItem('giris_sonra')) return bitti();
      cizim(`<h1>Kendi şifrenizi belirleyin</h1><p class="soluk">1923 herkesin bildiği ilk şifredir.</p>${alanlar}<button type="submit" class="ana" data-ikonlu>Şifreyi kaydet</button><button type="button" class="giris-link" data-ikonlu>Sonra</button>`);
      gonder(async () => kodGoster((await girisIstek('sifre-degistir', { eski, yeni: ikiSifre() })).kod));
      $('.giris-link', kutu).onclick = () => { sessionStorage.setItem('giris_sonra', '1'); bitti(); };
    };
    const kurtar = () => {
      cizim(`<h1>Şifremi unuttum</h1><label for="gr_k">Kurtarma kodu</label><input id="gr_k" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX">${alanlar}<button type="submit" class="ana" data-ikonlu>Şifreyi yenile</button><button type="button" class="giris-link" data-ikonlu>Geri</button>`);
      gonder(async () => kodGoster((await girisIstek('giris/kurtar', { kod: $('#gr_k', kutu).value, yeni: ikiSifre() })).kod));
      $('.giris-link', kutu).onclick = giris;
    };
    giris();
  });
  return GIRIS_BEKLE;
}
/* Giren kişi: menüde adı, yetkisine göre gizlenecekler */
function benAyarla(ben) {
  if (ben) { if (sessionStorage.getItem('oturum_kim') !== String(ben.id)) sessionStorage.removeItem('acik_cari'); sessionStorage.setItem('oturum_kim', ben.id); }  // öncekinin açık carisi kalmaz
  BEN = ben;
  const k = $('#ben'); if (k) { k.hidden = !ben || (ben.id === 0 && !KULLANICI_VAR); k.innerHTML = ben ? `${ikonSvg('kisiler')}<span>${esc(ben.ad)}<small>${esc(ben.rol_ad)}</small></span>` : ''; k.onclick = benMenu; }
  yetkiStil();
}
let KULLANICI_VAR = false;
function benMenu() {
  modalAc({ baslik: BEN.ad, govde: `<p style="margin:0">Görevi: <b>${esc(BEN.rol_ad)}</b></p>`, dugmeler: [{ metin: 'Kapat', tikla: k => k() },
    ...(BEN.id ? [{ metin: 'Şifremi değiştir', tikla: k => { k(); sifreDegistir(); } }] : []), { metin: 'Başka kullanıcıya geç', sinif: 'ana', tikla: k => { k(); kilitle(); } }] });
}
const MENU_YETKI = { cariler: () => Y('fiyat'), satis_fatura: () => Y('satis'), perakende_fatura: () => Y('satis'), siparisler: () => Y('satis') || Y('alis'), teklif: () => Y('satis'), alis_fatura: () => Y('alis'),
  urunler: () => Y('stok') || Y('satis') || Y('alis'), depolar: () => Y('stok') || Y('satis') || Y('alis'), kasa: () => Y('kasa'), 'gun-sonu': () => Y('kasa'), 'gelir-gider': () => Y('odeme'), cekler: () => Y('odeme'), krediler: () => Y('personel'), personel: () => Y('personel'),
  raporlar: tamYetki, listeler: tamYetki, silinenler: () => Y('sil', 2), ayarlar: yoneticiMi };
function yetkiStil() {
  let st = $('#yetki-stil'); if (!st) { st = document.createElement('style'); st.id = 'yetki-stil'; document.head.appendChild(st); }
  const g = [];  // gizlenecek seçiciler
  if (!yoneticiMi()) {
    const yol = (y, ...l) => l.forEach(x => g.push(`body[data-yol="${y}"] ${x}`));
    g.push('body[data-yol="cariler"] #excel', 'body[data-yol="urunler"] #excel', '#k_yedek', '.yedek-uyari', '#g_ayar');
    if (!Y('satis', 2)) g.push('a[href*="belge/yeni/teklif"]', 'a[href*="belge/yeni/satis_"]', 'a[href*="belge/yeni/perakende"]', '[data-menu="@resmi_satis"]', 'body[data-bt="s"] .belge-arac [data-donustur="satis_siparis"]', 'body[data-bt="s"] .belge-arac [data-donustur="satis_fatura"]', 'body[data-bt="s"] .belge-arac [data-donustur="satis_iade"]', 'body[data-bt="s"] [data-durum]', 'body[data-bt="s"] #vazgec', 'body[data-bt="s"] #kopyala', 'body[data-bt="s"] .ba-diger a[href$="/duzenle"]', 'body[data-bt="s"] .resmi-bant button', 'body[data-bt="s"] .resmi-bant label', 'body[data-bt="s"] #iade_para');
    if (!Y('alis', 2)) g.push('a[href*="belge/yeni/alis"]', '[data-menu="@resmi_alis"]', 'body[data-bt="a"] .belge-arac [data-donustur]', 'body[data-bt="a"] [data-durum]', 'body[data-bt="a"] #vazgec', 'body[data-bt="a"] #kopyala', 'body[data-bt="a"] .ba-diger a[href$="/duzenle"]', 'body[data-bt="a"] .resmi-bant button', 'body[data-bt="a"] .resmi-bant label');
    if (!Y('satis', 2)) g.push('body[data-bt="s"] .ba-diger #sil');
    if (!Y('alis', 2)) g.push('body[data-bt="a"] .ba-diger #sil');
    if (!Y('tahsilat', 2)) g.push('#h-tahsilat', '[data-menu="#tahsilat"]', '[data-eski="tahsilat"]', '[data-menu="@cek_alinan"]', '[data-menu="@bordro_alinan"]', 'body[data-yol="kasa"] #tahsilat', ...['#odeme', '#odeme2', '#odeme3'].map(x => `body[data-bt="s"] ${x}`));
    if (!Y('tahsilat', 2) && !Y('odeme', 2)) g.push('#cp_para');
    if (!Y('odeme', 2)) { g.push('#h-odeme', '#h-gider', '[data-menu="#odeme"]', '[data-menu="#virman"]', '[data-menu="#fis"]', '[data-menu="@cek_verilen"]', '[data-menu="@bordro_verilen"]', '[data-i="tahsil"]', '[data-i="tahsile_gonder"]', '[data-i="ciro"]', '[data-i="ode"]', '[data-i="geri_al"]', '[data-i="karsiliksiz"]', '[data-i="iade"]', '[data-i="duzenle"]', 'body[data-yol="kasa"] .ust button', ...['#odeme', '#odeme2', '#odeme3'].map(x => `body[data-bt="a"] ${x}`));
      yol('gelir-gider', '#gelir', '#gider'); yol('cekler', '#yeni', '#bordro'); if (!Y('tahsilat', 2)) yol('cari', '#yeni', '#bordro'); }
    if (!cariYazar() && !Y('stok', 2)) { g.push('#h-hatirlatma', '#h-hatirlatma2', '[data-tamam]'); yol('hatirlatmalar', '.ust button', '[data-duzenle]', '[data-sil]', '[data-bitir]', '.hat-grup button:not([data-git])'); }
    if (!Y('odeme') && !Y('tahsilat')) g.push('.cari-islem .acilir:has([href*="p=r_cek"])');
    if (!Y('alis')) g.push('.cari-islem .acilir:has([href*="p=r_alis"])');
    if (!Y('maliyet')) g.push('a[href*="p=r_alis"]');
    if (!Y('satis')) g.push('.cari-islem .acilir:has([href*="p=r_satis"])', '.cari-islem .acilir:has([href*="p=r_teklif"])');
    if (Y('stok', 2) === false) { yol('urunler', '#yeni', '#stok'); yol('urun', '#duzenle', '#stok'); }
    if (!cariYazar()) { yol('cariler', '#yeni'); g.push('#c_duzenle', '#c_gorusme', '#k_yeni_cari', '#c_foto .ck-foto-ipucu'); }
    if (!Y('personel', 2)) { yol('personel', '.ust button', '[data-pav]', '[data-pod]', '[data-pis]'); yol('krediler', '.ust button', 'td button'); }
    g.push('body[data-yol="belge"][data-gizli="1"] .toplamlar', 'body[data-yol="belge"][data-gizli="1"] .ilerleme');
    if (!Y('fiyat')) g.push('.serit-geri[href^="#/cari/"]', 'a[href^="#/cariler"]', '#acik-cari', '.k-cari');
    if (!tamYetki()) g.push('a.btn[href^="#/listeler"]');
    if (!Y('kasa')) g.push('a[href^="#/hesap/"]');
    if (!Y('maliyet')) g.push('[data-yon="alis"]');
    Object.entries(MENU_YETKI).forEach(([k, f]) => { if (!f()) g.push(`#menu nav a[data-m="${k}"]`); });
    if (!['kasa', 'gun-sonu', 'gelir-gider', 'cekler', 'krediler', 'personel'].some(k => MENU_YETKI[k]())) g.push('#menu .mgrup.b-finans');
    if (!['satis_fatura', 'perakende_fatura', 'teklif', 'siparisler'].some(k => MENU_YETKI[k]())) g.push('#menu .mgrup.b-satis');
    if (!MENU_YETKI.alis_fatura()) g.push('#menu .mgrup.b-alis');
    if (!MENU_YETKI.urunler()) g.push('#menu .mgrup.b-stok');
  }
  st.textContent = g.length ? g.map(x => `${x} { display: none !important; }`).join('\n') : '';
}
/* Yetkisi olmayan sayfa adresi elle yazılırsa */
function sayfaYasak(yol, q) {
  if (yoneticiMi()) return false;
  const p = yol.split('/'), b = p[1] || '';
  if (b === 'cari') return !Y('fiyat');
  if (b === 'urun' || b === 'depolar') return !MENU_YETKI.urunler();
  if (b === 'hesap') return !Y('kasa');
  if (b === 'belgeler') return p[2] === 'teklif' ? !Y('satis') : q.t && q.t !== 'hepsi' ? !belgeGorur(q.t) : p[2] === 'siparis' ? !MENU_YETKI.siparisler() : !Y('satis');
  if (b === 'belge' && p[2] === 'yeni') return !belgeYazar(p[3]);
  return !!MENU_YETKI[b] && !MENU_YETKI[b]();
}
/* Yetkisi olmayan değişiklik / silme: yönetici yanındaysa şifresiyle onaylar; neyin değişeceği yazar */
function yoneticiOnayi(d, tekrar) {
  return new Promise((resolve, reject) => {
    const vazgec = () => { const e = new Error('Değişiklik yapılmadı.'); e.sessiz = true; reject(e); };
    const m = modalAc({
      baslik: 'Yönetici onayı gerekiyor', sinif: 'onay-modal', kapaninca: vazgec,
      govde: `<p class="onay-neden">${esc(d.neden)}</p>
        ${(d.ozet || []).length ? `<div class="onay-ozet"><b>${esc(d.ozet[0])}</b><ul>${d.ozet.slice(1).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <p style="margin:12px 0 6px">Yönetici yanınızdaysa şifresini yazsın; değişiklik hemen yapılır ve yöneticiye bildirilir.</p>
        <div class="alanlar">${d.yoneticiler.length > 1 ? `<div><label for="yo_kim">Onaylayan</label><select id="yo_kim">${d.yoneticiler.map(y => `<option value="${y.id}">${esc(y.ad)}</option>`).join('')}</select></div>` : ''}
          <div><label for="yo_s">Yönetici şifresi</label><input id="yo_s" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off"></div></div>`,
      dugmeler: [{ metin: 'Vazgeç', tikla: k => { k(); vazgec(); } }, { metin: 'Onayla ve kaydet', sinif: 'ana', tikla: async (k, el) => {
        const kim = $('#yo_kim', el) ? $('#yo_kim', el).value : (d.yoneticiler[0] || {}).id || 0, s = $('#yo_s', el).value;
        if (!s) { bildir('Yönetici şifresini yazın.', true); hataIsaret($('#yo_s', el)); return; }
        const b = new TextEncoder().encode(`${kim}:${s}`); let ikili = ''; b.forEach(x => { ikili += String.fromCharCode(x); });
        try { const r = await tekrar(btoa(ikili)); k(); bildir('Yönetici onayıyla kaydedildi.'); resolve(r); }
        catch (e) { if (e.sessiz) { k(); reject(e); return; } bildir(e.message, true); $('#yo_s', el).value = ''; $('#yo_s', el).focus(); hataIsaret($('#yo_s', el)); } } }],
    });
    m.arka.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'yo_s') { e.preventDefault(); $('footer .ana', m.arka).click(); } });
  });
}
/* Yöneticiye: başkalarının değiştirdiği / sildiği kayıtlar */
async function bildirimGoster(zorla) {
  if (!yoneticiMi() || !KULLANICI_VAR) return;
  const d = await GET('bildirim').catch(() => null);
  if (!d || (!d.liste.length && !zorla)) return;
  const gordum = () => POST('bildirim/gordum', { son: d.son }).catch(() => {});
  modalAc({ baslik: 'Son değişiklikler', genis: true, sinif: 'bildirim-modal',
    govde: d.liste.length ? `<p class="soluk" style="margin-top:0">Siz yokken başkalarının değiştirdiği ya da sildiği kayıtlar. Ayrıntı İşlem geçmişinde.</p><div class="bl-liste">${d.liste.map(x => `<div class="bl-satir ${/Onaylayan:/.test(x.ozet || '') ? 'onayli' : ''}">
        <span class="bl-zaman">${zaman(x.zaman)}</span><span class="bl-ic"><b>${esc(x.kullanici || '')}</b> · ${esc(x.islem)}<small>${esc(x.ozet || '')}</small></span>
        ${x.silindi ? `<a class="btn kucuk" href="#/silinenler" data-bl-git title="Bu kayıt sonradan silindi">Silinenler</a>` : /^#\/(belge|cari)\/\d+$/.test(x.git || '') ? `<a class="btn kucuk" href="${x.git}" data-bl-git>Git</a>` : ''}</div>`).join('')}</div>` : '<p>Yeni değişiklik yok.</p>',
    dugmeler: [{ metin: 'Sonra bakarım', tikla: k => k() }, { metin: 'Gördüm', sinif: 'ana', tikla: k => { k(); gordum(); } }] });
  $$('[data-bl-git]').forEach(a => a.addEventListener('click', () => { $$('.bildirim-modal .modal-kapat').forEach(x => x.click()); }));
}
async function kilitle() {
  await girisIstek('giris/kilitle').catch(() => {});
  const d = await fetch('/api/giris').then(r => r.json()).catch(() => ({}));
  if (d.acik) girisEkrani(); else bildir('Giriş şifresi kapalı. Ayarlardan açabilirsiniz.');
}
/* Ayarlar → Giriş şifresi */
async function sifreDegistir() {
  const r = await formModal({ baslik: 'Giriş şifresini değiştir', alanlar: [{ ad: 'eski', etiket: 'Şimdiki şifre', tip: 'password', zorunlu: true, tam: true }, { ad: 'yeni', etiket: 'Yeni şifre (en az 4)', tip: 'password', zorunlu: true }, { ad: 'yeni2', etiket: 'Yeni şifre (tekrar)', tip: 'password', zorunlu: true }],
    kaydet: d => { if (d.yeni !== d.yeni2) throw new Error('İki şifre aynı değil.'); return POST('sifre-degistir', { eski: d.eski, yeni: d.yeni }); } });
  if (r && !r.kod) bildir('Şifreniz değişti.');
  if (r && r.kod) { modalAc({ baslik: 'Kurtarma kodu', govde: `<p>Şifreniz değişti. Eski kurtarma kodu geçersiz; yenisi <b>bir kez gösterilir</b>, saklayın:</p><div class="giris-kod">${esc(r.kod)}</div>`,
    dugmeler: [{ metin: 'Yazdır', tikla: () => yazdirAc('Kurtarma kodu', `<h2>Basit Defter kurtarma kodu</h2><p style="font-size:26px"><b>${esc(r.kod)}</b></p>`) }, { metin: 'Sakladım, kapat', sinif: 'ana', tikla: k => { k(); yenile(); } }] }); }
}
async function sifreAcKapa(acik) {
  const r = await formModal({ baslik: acik ? 'Giriş şifresini aç' : 'Giriş şifresini kapat', bilgi: acik ? '' : 'Kapatırsanız bu bilgisayarı açan herkes programa girebilir.', kaydetMetni: acik ? 'Aç' : 'Kapat',
    alanlar: [{ ad: 'sifre', etiket: 'Şifre', tip: 'password', zorunlu: true, tam: true }], kaydet: d => POST('sifre-ac-kapa', { sifre: d.sifre, acik }) });
  if (r) { bildir(acik ? 'Giriş şifresi açıldı.' : 'Giriş şifresi kapatıldı.'); yenile(); }
}
['pointerdown', 'keydown', 'wheel'].forEach(t => addEventListener(t, () => { SON_HAREKET = Date.now(); }, { passive: true, capture: true }));
setInterval(async () => {
  if (GIRIS_BEKLE || !GIRIS_ACIK) return;
  if (Date.now() - SON_HAREKET > 20 * 60 * 1000) { const d = await fetch('/api/giris').then(r => r.json()).catch(() => ({})); if (d.acik) kilitle(); }
  else fetch('/api/kategoriler').catch(() => {});  // uzun fatura yazarken oturum düşmesin
}, 60 * 1000);

async function api(method, url, body, onayBaslik) {
  const opt = { method, headers: onayBaslik ? { 'X-Yonetici-Onay': onayBaslik } : {} };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  else if (method !== 'GET') { opt.headers['Content-Type'] = 'application/json'; }
  if (GIRIS_BEKLE && url.startsWith('finans')) throw new Error('Kilitli');
  const r = await fetch('/api/' + url, opt);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && data.giris) { await girisEkrani(); return api(method, url, body); }  // şifre girilince yarım kalan istek sürer
  if (r.status === 403 && data.onay) return yoneticiOnayi(data, onayBaslik => api(method, url, body, onayBaslik));
  if (!r.ok) throw new Error(data.hata || 'Sunucuya ulaşılamadı.');
  return data;
}
const GET = u => api('GET', u);
const POST = (u, b) => api('POST', u, b || {});
const PUT = (u, b) => api('PUT', u, b || {});
const DEL = u => api('DELETE', u);

/* --- Sesler: kayıt (olumlu), dikkat, hata. Ayarlar → Görünüm'den kapatılabilir --- */
let SES_BAG = null;
const SES_SON = {};
function ses(tur) {
  if (localStorage.getItem('ses_kapali') === '1') return;
  const simdi = Date.now(); if (simdi - (SES_SON.son || 0) < 2500) return; SES_SON.son = simdi;  // üst üste ses çalmaz
  try {
    SES_BAG = SES_BAG || new (window.AudioContext || window.webkitAudioContext)();
    if (SES_BAG.state === 'suspended') SES_BAG.resume();
    const t0 = SES_BAG.currentTime + .01;
    const nota = (f, bas, sure, tip = 'sine', guc = .18) => { guc *= .55;
      const o = SES_BAG.createOscillator(), g = SES_BAG.createGain();
      o.type = tip; o.frequency.value = f; o.connect(g); g.connect(SES_BAG.destination);
      g.gain.setValueAtTime(0.0001, t0 + bas); g.gain.exponentialRampToValueAtTime(guc, t0 + bas + .015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + bas + sure);
      o.start(t0 + bas); o.stop(t0 + bas + sure + .03);
    };
    if (tur === 'basari') { nota(784, 0, .16); nota(1047, .1, .22); nota(1319, .2, .4, 'sine', .14); }
    else if (tur === 'dikkat') { nota(660, 0, .2, 'triangle', .22); nota(523, .22, .3, 'triangle', .22); }
    else { nota(196, 0, .15, 'square', .08); nota(196, .2, .22, 'square', .08); }
  } catch (e) { /* ses çalınamazsa sessiz geç */ }
}
/* Hata olunca hatalı alan (yoksa açık pencere) kırmızı yanıp sallanır */
function hataSalla() {
  setTimeout(() => {
    const el = document.activeElement;
    const hedef = el && el.matches && el.matches('input, select, textarea') ? el : $('#modal-kok .modal-arka:last-child .modal');
    if (!hedef) return;
    hedef.classList.remove('hata-salla'); void hedef.offsetWidth; hedef.classList.add('hata-salla');
    setTimeout(() => hedef.classList.remove('hata-salla'), 1500);
  }, 40);
}
/* Hatanın yeri kırmızı çerçeveyle yanıp söner; kullanıcı oraya dokununca durur */
function hataIsaret(el) {
  if (!el) return;
  el.classList.remove('hata-yer'); void el.offsetWidth; el.classList.add('hata-yer');
  el.scrollIntoView({ block: 'nearest' });
  const bitir = e => { if (e.type === 'keydown' && e.key === 'Tab') return; el.classList.remove('hata-yer'); ['pointerdown', 'input', 'change', 'keydown'].forEach(t => el.removeEventListener(t, bitir, true)); };
  ['pointerdown', 'input', 'change', 'keydown'].forEach(t => el.addEventListener(t, bitir, true));
}
/* Programın resmî GitHub sayfası: yayımlanınca buraya yazılır (Kullanım Şartları m.16.3 bu adrese atıf yapar) */
const GITHUB_ADRESI = 'https://github.com/tanergoren-lgtm/basit-defter';
/* Giriş ve kabul ekranının altındaki imza: geliştirici ve bayrak */
const IMZA_HTML = '<div class="giris-imza"><b>Basit Defter</b> · Geliştiren: Taner Gören <span class="imza-bayrak"><img src="/tr-bayrak.svg" alt="Türk bayrağı">Türkiye\'de geliştirildi</span></div>';
function bildir(mesaj, hata = false, sure) {
  const d = document.createElement('div');
  d.textContent = mesaj;
  if (hata) { d.className = 'hata'; ses('hata'); hataSalla(); }
  $('#bildirim').appendChild(d);
  setTimeout(() => d.remove(), sure || (hata ? 6000 : 3000));
}
async function dene(fn) {
  try { return await fn(); } catch (e) { bildir(e.message, true); throw e; }
}
/* Kırmızı siren penceresi: para yanlışlığı gibi önemli durumlar. devam verilmezse yalnız "Geri dön" vardır. Devam: true */
function alarmSor(baslik, govde, { devam = '', geri = 'Geri dön, düzelteyim' } = {}) {
  ses('hata');
  return new Promise(resolve => {
    let bitti = false;
    const sonuc = v => { if (!bitti) { bitti = true; resolve(v); } };
    const m = modalAc({
      baslik: 'Dikkat! ' + baslik, sinif: 'alarm-modal', govde: `<div class="alarm-ic"><span class="alarm-isik" aria-hidden="true"></span><div>${govde}</div></div>`,
      kapaninca: () => sonuc(false),
      dugmeler: [...(devam ? [{ metin: devam, sinif: 't-gri', tikla: k => { k(); sonuc(true); } }] : []),
        { metin: geri, sinif: 'renkli r-kirmizi', tikla: k => { k(); sonuc(false); } }],
    });
    m.arka.setAttribute('role', 'alertdialog');
    setTimeout(() => $('footer button:last-child', m.arka).focus(), 40);
  });
}
/* Silme / iptal öncesi "Emin misiniz?" penceresi. neden: true ise isteğe bağlı iptal nedeni sorulur.
   Vazgeçilirse null, onaylanırsa { neden } döner. */
function eminMisin(mesaj, { evet = 'Evet, sil', neden = false, kod = false, baslik } = {}) {
  ses('dikkat');
  // kod: gerçek kayıt silmede ekrandaki 4 haneli sayı yazılmadan düğme çalışmaz (yanlışlıkla silmeye karşı)
  const sayi = kod ? String(1000 + Math.floor(Math.random() * 9000)) : '';
  return new Promise(resolve => {
    let bitti = false;
    const sonuc = v => { if (!bitti) { bitti = true; resolve(v); } };
    const m = modalAc({
      baslik: baslik || (kod ? 'Silme onayı' : 'Emin misiniz?'), sinif: 'emin-modal' + (kod ? ' kodlu-sil' : ''),
      govde: `<div class="emin-ic"><div class="emin-isaret">!</div><div><p>${esc(mesaj).replace(/\n/g, '<br>')}</p>
        ${neden ? '<label>Silme nedeni (isteğe bağlı)</label><input id="emin_neden" placeholder="ör. müşteri vazgeçti">' : ''}
        ${kod ? `<div class="sil-kod"><span>Onaylamak için bu sayıyı aşağıya yazın</span><b aria-label="Doğrulama kodu ${sayi.split('').join(' ')}">${sayi}</b>
          <input id="emin_kod" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Doğrulama kodu"></div>` : ''}</div></div>`,
      kapaninca: () => sonuc(null),
      dugmeler: [
        { metin: 'Vazgeç', tikla: k => { k(); sonuc(null); } },
        { metin: evet, sinif: 'tehlike', tikla: (k, el) => {
          if (kod && $('#emin_kod', el).value.trim() !== sayi) { bildir('Kod yanlış. Kırmızı kutudaki sayıyı yazın.', true); hataIsaret($('#emin_kod', el)); $('#emin_kod', el).focus(); $('#emin_kod', el).select(); return; }
          const n = neden ? $('#emin_neden', el).value : ''; k(); sonuc({ neden: n }); } },
      ],
    });
    const dg = $('footer button.tehlike', m.arka);
    if (kod) {
      const kk = $('#emin_kod', m.arka), bak = () => { dg.classList.toggle('kod-bekler', kk.value.trim() !== sayi); };
      kk.addEventListener('input', bak); bak();
      kk.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); dg.click(); } });
      setTimeout(() => kk.focus(), 60);
    } else $('footer button', m.arka).focus();  // yanlışlıkla Enter'a basılırsa "Vazgeç" çalışır
  });
}

/* Dikkat sorusu: işlem engellenmez; "Devam" true, "Geri dön" false döner */
function dikkatSor(baslik, govde, { devam = 'Devam et, kaydet', geri = 'Geri dön' } = {}) {
  return new Promise(resolve => {
    let bitti = false;
    const sonuc = v => { if (!bitti) { bitti = true; resolve(v); } };
    const m = modalAc({
      baslik: 'Dikkat: ' + baslik, genis: true, govde,
      kapaninca: () => sonuc(false),
      dugmeler: [
        { metin: geri, sinif: 'ana', tikla: k => { k(); sonuc(false); } },
        { metin: devam, sinif: 'renkli r-turuncu', tikla: k => { k(); sonuc(true); } },
      ],
    });
    $('footer button', m.arka).focus();
  });
}
const STOK_DUSEN = ['satis_fatura', 'perakende_fatura', 'alis_iade'];
/* Stok eksiye düşecekse uyar (işlem kesilmez). satirlar: [{urun_id, miktar}], eski: düzenlenen belgenin önceki satırları */
async function stokEksiUyari(tur, satirlar, eski = []) {
  if (!STOK_DUSEN.includes(tur)) return true;
  const ihtiyac = {}, iade = {};
  satirlar.forEach(k => { if (k.urun_id && +k.miktar > 0) ihtiyac[k.urun_id] = (ihtiyac[k.urun_id] || 0) + +k.miktar; });
  eski.forEach(k => { if (k.urun_id) iade[k.urun_id] = (iade[k.urun_id] || 0) + (+k.miktar || 0); });
  if (!Object.keys(ihtiyac).length) return true;
  const urunler = await GET('urunler');
  const eksik = Object.entries(ihtiyac).map(([id, m]) => {
    const u = urunler.find(x => x.id === +id); if (!u) return null;
    const var_ = r2((+u.stok || 0) + (iade[id] || 0));
    return var_ - m < -1e-9 ? { u, var_, m, sonra: r2(var_ - m) } : null;
  }).filter(Boolean);
  if (!eksik.length) return true;
  return dikkatSor('stok eksiye düşecek', `<div class="uyari-kutu">Aşağıdaki ${eksik.length > 1 ? 'ürünlerde' : 'üründe'} stokta olandan fazla çıkış yapıyorsunuz.
      Devam ederseniz kayıt yapılır, stok eksi görünür. <b>Malın alış faturasını sonradan girmeyi unutmayın</b>; yoksa maliyet ve kâr yanlış çıkar.</div>
    <table class="tablo"><thead><tr><th>Ürün</th><th class="sag">Stokta</th><th class="sag">Bu belgede</th><th class="sag">Kayıttan sonra</th></tr></thead><tbody>
    ${eksik.map(x => `<tr><td><b>${esc(x.u.ad)}</b></td><td class="sag">${sayi(x.var_)} ${esc(x.u.birim || '')}</td><td class="sag">${sayi(x.m)}</td>
      <td class="sag negatif"><b>${sayi(x.sonra)} ${esc(x.u.birim || '')}</b></td></tr>`).join('')}</tbody></table>`);
}

/* Belge düzenleyicide kaydedilmemiş değişiklik kontrolü (aşağıda hashchange'de kullanılır) */
let AYRILMA_KONTROL = null, SON_ADRES = location.hash;
const TUR_AD = {
  teklif: 'Teklif', satis_siparis: 'Satış Siparişi', alis_siparis: 'Alış Siparişi',
  satis_fatura: 'Satış Faturası', perakende_fatura: 'Perakende Satış Fişi', alis_fatura: 'Alış Faturası',
  satis_iade: 'Satıştan İade Faturası', alis_iade: 'Alıştan İade Faturası',
};
const ODEME_AD = { nakit: 'Nakit', kart: 'Kredi kartı', havale: 'Havale / EFT', cek: 'Çek', senet: 'Senet', virman: 'Virman' };
const iadeMi = tur => tur === 'satis_iade' || tur === 'alis_iade';
const trKucuk = s => String(s || '').toLocaleLowerCase('tr');
/* Arama için: Özlem ŞANLI → ozlem sanli. Her kelime geçmeli, sırası önemsiz */
const aramaSade = s => trKucuk(s).replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function aramaUyar(metin, ...alanlar) {
  const h = aramaSade(alanlar.filter(Boolean).join(' '));
  return aramaSade(metin).split(/\s+/).filter(Boolean).every(k => h.includes(k));
}
/* Harfi harfine uyan üstte */
const aramaOnce = (metin, ad) => { const q = trKucuk(metin).trim(), a = trKucuk(ad), qs = aramaSade(q), as = aramaSade(a); return a.startsWith(q) ? 0 : as.startsWith(qs) ? 1 : a.includes(q) ? 2 : 3; };
const PERAKENDE_CARI = 'Perakende Müşteri';
/* Cari seçilmeden kesilen perakende fiş: parası fişle birlikte yaşar, borç kalmaz */
const perakendeIade = b => b.tur === 'satis_iade' && b.cari_unvan === PERAKENDE_CARI;  // parası iadeyle birlikte yaşar
const carisizFis = b => b.tur === 'perakende_fatura' && b.cari_unvan === PERAKENDE_CARI;
const satisFaturaMi = tur => tur === 'satis_fatura' || tur === 'perakende_fatura';  // perakende fiş satış faturası gibi işler
const CARI_TIP = { musteri: 'Müşteri', tedarikci: 'Tedarikçi', her_ikisi: 'Müşteri + Tedarikçi' };
const HESAP_TUR = { kasa: 'Kasa', banka: 'Banka', pos: 'POS', kredi_karti: 'Kredi Kartı' };
const HAREKET_AD = {
  tahsilat: 'Tahsilat', odeme: 'Ödeme', gelir: 'Gelir', gider: 'Gider', virman: 'Virman',
  cek_tahsil: 'Çek tahsili', cek_odeme: 'Çek ödemesi', virman_giris: 'Virman (giriş)', kredi_giris: 'Kredi girişi', kredi_taksit: 'Kredi taksiti',
};
const DURUM = {
  beklemede: ['Bekliyor', 'turuncu'], kabul: ['Kabul edildi', 'yesil'], red: ['Reddedildi', 'kirmizi'],
  acik: ['Açık', 'mavi'], kismi: ['Kısmi teslim', 'turuncu'], tamamlandi: ['Teslim edildi', 'yesil'], iptal: ['Kapatıldı', 'kirmizi'],
};
const CEK_DURUM = {
  portfoyde: ['Portföyde', 'mavi'], tahsilde: ['Bankada (tahsilde)', 'turuncu'], tahsil_edildi: ['Tahsil edildi', 'yesil'], odendi: ['Ödendi', 'yesil'],
  ciro_edildi: ['Ciro edildi', ''], karsiliksiz: ['Karşılıksız', 'kirmizi'], iade: ['İade', ''],
};
// Satırlarda ve ürün kartında seçilebilen birimler (listede olmayan eski bir birim de korunur)
const BIRIMLER = ['Adet', 'm²', 'm³', 'Metre', 'Metretül', 'Rulo', 'Paket', 'Kg', 'Ton', 'Plaka', 'Levha', 'Boy', 'Koli', 'Kutu',
  'Torba', 'Çuval', 'Palet', 'Top', 'Takım', 'Set', 'Çift', 'Düzine', 'Litre', 'Bidon', 'Kova', 'Saat', 'Gün', 'Sefer', 'Hizmet'];
const birimSecenekleri = sec => [...BIRIMLER, ...(sec && !BIRIMLER.includes(sec) ? [sec] : [])]
  .map(b => `<option value="${esc(b)}" ${b === (sec || 'Adet') ? 'selected' : ''}>${esc(b)}</option>`).join('');

const etiket = (metin, renk = '') => `<span class="etiket ${renk}">${esc(metin)}</span>`;
const durumEtiket = d => DURUM[d] ? etiket(...DURUM[d]) : '';
function odemeEtiket(b) {
  if (b.genel_toplam == null) return '';  // tutarı görme yetkisi yok
  if (b.kalan <= 0.009) return etiket(b.tur === 'alis_fatura' ? 'Ödendi' : 'Tahsil edildi', 'yesil');
  if (b.vade_tarihi && b.vade_tarihi < bugun()) return etiket('Vadesi geçti', 'kirmizi');
  if (b.odenen > 0) return etiket('Kısmen ödendi', 'turuncu');
  return etiket(b.tur === 'alis_fatura' ? 'Ödenmedi' : 'Tahsil edilmedi');
}
function bakiyeHtml(b) {
  b = +b || 0;
  if (Math.abs(b) < 0.005) return '<span class="soluk">0,00 ₺</span>';
  return b > 0 ? `<span class="pozitif kalin">${para(b)}</span> <small class="soluk">borç</small>`
    : `<span class="negatif kalin">${para(-b)}</span> <small class="soluk">alacak</small>`;
}

// ------------------------------------------------------------------ tablo
/* kolon.k verilirse başlık tıklanabilir (sıralama); siralama = {k, yon: 1|-1} etkin olanı gösterir */
function tablo(kolonlar, satirlar, { bos = 'Henüz kayıt yok.', link, alt, siralama } = {}) {
  const th = kolonlar.map(k => k.k
    ? `<th class="${k.s || ''} siralanir ${siralama && siralama.k === k.k ? 'sirali' : ''}" data-sira="${k.k}" title="Bu sütuna göre sırala">${esc(k.b)}<i>${siralama && siralama.k === k.k ? (siralama.yon > 0 ? '▲' : '▼') : '↕'}</i></th>`
    : `<th class="${k.s || ''}">${esc(k.b)}</th>`).join('');
  if (!satirlar.length) return siralama ? `<div class="tablo-kutu"><table><thead><tr>${th}</tr></thead></table><div class="bos">${esc(bos)}</div></div>`
    : `<div class="tablo-kutu"><div class="bos">${esc(bos)}</div></div>`;
  const tr = satirlar.map(r => {
    const href = link ? link(r) : null;
    return `<tr${href ? ` class="tik" data-href="${esc(href)}"` : ''}>` +
      kolonlar.map(k => `<td class="${k.s || ''}">${k.d(r) ?? ''}</td>`).join('') + '</tr>';
  }).join('');
  const tf = alt ? `<tfoot><tr>${alt.map(a => `<td class="${a.s || ''}">${a.d ?? ''}</td>`).join('')}</tr></tfoot>` : '';
  return `<div class="tablo-kutu"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody>${tf}</table></div>`;
}
function linkleriBagla(el = icerik()) {
  $$('tr[data-href]', el).forEach(tr => tr.addEventListener('click', e => {
    const oge = e.target.closest('button, a, input, select');
    if (oge && !oge.classList.contains('satir-git')) return;  // "Git" düğmesi satırın kısayoludur
    location.hash = tr.dataset.href;
  }));
}

// ------------------------------------------------------------------ modal ve form
/* Pencereler katlanarak açılır / kapanır; sağ üstte × düğmesi vardır.
   kapaninca: kullanıcı ×, Esc ya da dışarı tıklayarak kapatırsa çağrılır. genis: true | 'cok' */
function modalAc({ baslik, govde, dugmeler = [], genis = false, kapaninca, sinif = '' }) {
  const kok = $('#modal-kok');
  const arka = document.createElement('div');
  arka.className = 'modal-arka';
  const bk = String(baslik || '').toLocaleLowerCase('tr');
  const baslikRenk = /^yazdır/.test(bk) ? 'mh-mor' : /tahsil|kaydedildi/.test(bk) ? 'mh-yesil' : /ödeme|dikkat|kontrol|kayıtlı olmayan/.test(bk) ? 'mh-turuncu'
    : /iptal|sil/.test(bk) ? 'mh-kirmizi' : /yazdır|gönder|makbuz|ekstre|bordro/.test(bk) ? 'mh-mor' : 'mh-mavi';
  arka.innerHTML = `<div class="modal ${baslikRenk} ${sinif} ${genis === 'cok' ? 'genis cok-genis' : genis ? 'genis' : ''}"><header><span>${esc(baslik)}</span>
    <button class="modal-kapat" title="Kapat (Esc)" aria-label="Kapat">×</button></header>
    <div class="govde">${govde}</div><footer></footer></div>`;
  let kapandi = false;
  const kapat = (kullanici = false) => {
    if (kapandi) return; kapandi = true;
    document.removeEventListener('keydown', tus);
    arka.classList.add('kapaniyor');
    setTimeout(() => arka.remove(), 340);
    if (kullanici && kapaninca) kapaninca();
  };
  const tus = e => { if (e.key === 'Escape' && kok.lastElementChild === arka) kapat(true); };
  document.addEventListener('keydown', tus);
  // Bilgi girilen pencere dışarı tıklayınca kapanmaz (yazılanlar kaybolmasın); yalnız × / Vazgeç / Esc ile kapanır
  arka.addEventListener('mousedown', e => { if (e.target === arka && !$('input:not([type=hidden]), select, textarea', arka)) kapat(true); });
  $('.modal-kapat', arka).addEventListener('click', () => kapat(true));
  const footer = $('footer', arka);
  dugmeler.forEach(d => {
    const b = document.createElement('button');
    b.textContent = d.metin;
    if (d.sinif) b.className = d.sinif;
    b.addEventListener('click', () => d.tikla(kapat, arka));
    footer.appendChild(b);
  });
  kok.appendChild(arka);
  const ilk = $('input:not([type=hidden]):not([type=checkbox]), select, textarea', arka);
  if (ilk) setTimeout(() => ilk.focus(), 30);
  return { arka, kapat };
}

/* alanlar: [{ad, etiket, tip, secenekler:[[deger, metin]], zorunlu, tam, liste:[...], ipucu}] */
function formHtml(alanlar, d) {
  return '<div class="alanlar">' + alanlar.map(a => {
    const v = d[a.ad] ?? a.varsayilan ?? '';
    const id = 'f_' + a.ad;
    const ortak = `id="${id}" name="${a.ad}" ${a.zorunlu ? 'required' : ''}`;
    let input;
    if (a.tip === 'gizli') return `<input type="hidden" ${ortak} value="${esc(v)}">`;
    if (a.tip === 'select') {
      // Listede olmayan kayıtlı bir değer (ör. eski bir birim) kaybolmasın
      const secenekler = v !== '' && !a.secenekler.some(([sv]) => String(sv) === String(v)) && a.bosSecenek === undefined && typeof v === 'string'
        ? [...a.secenekler, [v, v]] : a.secenekler;
      input = `<select ${ortak}>${(a.bosSecenek !== undefined ? `<option value="">${esc(a.bosSecenek)}</option>` : '') +
        secenekler.map(([sv, st]) => `<option value="${esc(sv)}" ${String(sv) === String(v) ? 'selected' : ''}>${esc(st)}</option>`).join('')}</select>`;
    } else if (a.tip === 'textarea') {
      input = `<textarea ${ortak}>${esc(v)}</textarea>`;
    } else if (a.tip === 'checkbox') {
      return `<div class="${a.tam ? 'tam' : ''}"><label class="onay"><input type="checkbox" ${ortak} ${v ? 'checked' : ''}> ${esc(a.etiket)}</label></div>`;
    } else if (a.tip === 'para' || a.tip === 'sayi') {
      input = `<input type="text" inputmode="decimal" class="hesap" ${ortak} value="${esc(sayiYaz(v))}" autocomplete="off">`;
    } else {
      const tip = a.tip === 'password' ? 'text" class="gizli-sifre" spellcheck="false' : a.tip || 'text';  // tarayıcı şifreyi kaydedip başkasına doldurmasın
      const liste = a.liste ? `list="${id}_l"` : '';
      input = `<input type="${tip}" ${ortak} ${liste} value="${esc(v)}" autocomplete="off">` +
        (a.liste ? `<datalist id="${id}_l">${a.liste.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : '');
    }
    return `<div class="${a.tam ? 'tam' : ''}"><label for="${id}">${esc(a.etiket)}${a.zorunlu ? ' *' : ''}</label>${input}
      ${a.ipucu ? `<small class="soluk">${esc(a.ipucu)}</small>` : ''}</div>`;
  }).join('') + '</div>';
}
function formOku(el, alanlar) {
  const out = {};
  for (const a of alanlar) {
    const i = $(`[name="${a.ad}"]`, el);
    if (!i) continue;
    if (a.tip === 'checkbox') out[a.ad] = i.checked ? 1 : 0;
    else if (a.tip === 'para' || a.tip === 'sayi') out[a.ad] = hesapla(i.value);
    else out[a.ad] = i.value;
  }
  return out;
}
function formModal({ baslik, alanlar, degerler = {}, bilgi, kaydet, kaydetMetni = 'Kaydet', sil, iptal: iptalIs, ekDugmeler = [], genis, hazirla, sinif }) {
  const iptal = iptalIs;
  return new Promise(resolve => {
    const dugmeler = [];
    if (sil) dugmeler.push({ metin: 'Sil', sinif: 'tehlike', tikla: async kapat => {
      if (!(await eminMisin('Bu kayıt silinsin mi?', { evet: 'Evet, sil', kod: true }))) return;
      try { await sil(); kapat(); resolve('silindi'); } catch (e) { bildir(e.message, true); }
    } });
    if (iptal) dugmeler.push({ metin: 'Sil', sinif: 'tehlike', tikla: async kapat => {
      const neden = await silNedeni('Bu kayıt silinsin mi? Hesaplardan çıkar.');
      if (neden === null) return;
      try { await iptal(neden); kapat(); bildir('Silindi. "Silinenler" bölümünden geri alabilirsiniz.'); resolve('silindi'); } catch (e) { bildir(e.message, true); }
    } });
    ekDugmeler.forEach(d => dugmeler.push({ metin: d.metin, tikla: () => d.tikla() }));
    dugmeler.push({ metin: 'Vazgeç', tikla: kapat => { kapat(); resolve(null); } });
    dugmeler.push({ metin: kaydetMetni, sinif: 'ana', tikla: async (kapat, el) => {
      const d = formOku(el, alanlar);
      for (const a of alanlar) {
        if (Number.isNaN(d[a.ad])) { bildir(`${a.etiket}: geçersiz işlem. Örnek: 15*3 veya 25-12`, true); $(`[name="${a.ad}"]`, el)?.focus(); return; }
        if (a.zorunlu && (d[a.ad] === '' || d[a.ad] == null)) { bildir(`${a.etiket} zorunlu.`, true); const k = $(`[name="${a.ad}"]`, el), g = k && (k.closest('.alanlar > div') || k.parentNode); ((g && $('.ara-girdi', g)) || k)?.focus(); hataIsaret(g); return; }
      }
      try { const sonuc = await kaydet(d); kapat(); resolve(sonuc ?? true); } catch (e) { if (!e.sessiz) bildir(e.message, true); }
    } });
    const m = modalAc({ baslik, govde: (bilgi ? `<div class="bilgi">${bilgi}</div>` : '') + formHtml(alanlar, degerler), dugmeler, genis, sinif,
      kapaninca: () => resolve(null) });
    if (hazirla) hazirla(m.arka);  // ör. ödeme şekline göre hesap listesini süzmek için
    m.arka.addEventListener('keydown', e => {
      if (e.defaultPrevented) return;  // açık arama listesinde Enter seçim içindir, formu göndermez
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); $('footer button.ana', m.arka).click(); }
    });
  });
}

// ------------------------------------------------------------------ önbellekli listeler
async function cariListesi() { return (await GET('cariler')).sort((a, b) => trSirala(a.unvan, b.unvan)); }
async function hesapListesi() { return (await GET('hesaplar')).filter(h => h.aktif); }
const cariSecenek = cariler => cariler.map(c => [c.id, c.unvan]);
const HESAP_KISA = { kasa: 'Kasa', banka: 'Banka', pos: 'POS', kredi_karti: 'Kredi kartı' };
const hesapSecenek = hesaplar => hesaplar.map(h => [h.id, `${h.ad} · ${HESAP_KISA[h.tur] || h.tur}${h.kart_no ? ' *' + h.kart_no : ''}${h.bakiye == null ? '' : ` (${para(h.bakiye)})`}`]);
/* Ödeme şekline göre uygun hesaplar: nakit → kasa; kart → tahsilatta POS, ödemede kredi kartı; havale → banka */
function uygunHesaplar(hesaplar, yontem, giris) {
  const turler = { nakit: ['kasa'], kart: giris ? ['pos', 'banka'] : ['kredi_karti', 'banka'], havale: ['banka'] }[yontem];
  if (!turler) return hesaplar;
  const f = hesaplar.filter(h => turler.includes(h.tur)).sort((a, c) => turler.indexOf(a.tur) - turler.indexOf(c.tur));
  return f.length ? f : hesaplar;
}

// ------------------------------------------------------------------ ortak formlar
/* Resmi küçültür → JPEG (base64). kip 'kart': 4:3 çerçeve (yakın oran doldurur, diğerleri sığdırılır) · 'kare': en uzun kenar 420 px */
/* Logo / imza: oranı korunur, saydamlık için PNG (büyükse beyaz zeminli JPG) */
async function gorselKucult(dosya, azami) {
  if (!dosya || !dosya.type.startsWith('image/')) throw new Error('Lütfen bir resim seçin.');
  const url = URL.createObjectURL(dosya), im = new Image();
  try {
    await new Promise((r, x) => { im.onload = r; im.onerror = () => x(new Error('Bu resim açılamadı. JPG ya da PNG deneyin.')); im.src = url; });
    const k = Math.min(1, azami / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
    const c = cv.getContext('2d'); c.drawImage(im, 0, 0, cv.width, cv.height);
    const png = cv.toDataURL('image/png'); if (png.length < 400000) return png;
    c.globalCompositeOperation = 'destination-over'; c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', .88);
  } finally { URL.revokeObjectURL(url); }
}
async function resimKucult(dosya, kip) {
  if (!dosya || !dosya.type.startsWith('image/')) throw new Error('Lütfen bir resim seçin.');
  const url = URL.createObjectURL(dosya), im = new Image();
  try {
    await new Promise((r, x) => { im.onload = r; im.onerror = () => x(new Error('Bu resim açılamadı. JPG ya da PNG deneyin.')); im.src = url; });
    const w = im.naturalWidth, h = im.naturalHeight, cv = document.createElement('canvas');
    let k, en, boy;
    if (kip === 'kart') { en = 640; boy = 480; const o = w / h; k = o >= 1.15 && o <= 1.55 ? Math.max(en / w, boy / h) : Math.min(en / w, boy / h); }
    else { k = Math.min(1, 420 / Math.max(w, h)); en = Math.max(1, Math.round(w * k)); boy = Math.max(1, Math.round(h * k)); }
    cv.width = en; cv.height = boy;
    const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, en, boy);
    c.drawImage(im, (en - w * k) / 2, (boy - h * k) / 2, w * k, h * k);
    return cv.toDataURL('image/jpeg', .86);
  } finally { URL.revokeObjectURL(url); }
}
/* Kaydedilmiş cariye / ürüne görsel bağlar; eskisini siler. foto: data URL · null = kaldır */
async function fotoBagla(tablo, kayit, foto) {
  const kaynak = tablo === 'urunler' ? 'urun_foto' : 'cari_foto', eski = kayit.foto_ek_id;
  let id = null;
  if (foto) id = (await POST('ekler', { kaynak, kaynak_id: kayit.id, ad: kaynak + '.jpg', mime: 'image/jpeg', veri: foto.split(',')[1] })).id;
  const r = await PUT(`${tablo}/${kayit.id}`, { foto_ek_id: id });
  if (eski) await DEL('ekler/' + eski).catch(() => {});
  return r;
}
const basHarf = ad => String(ad || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toLocaleUpperCase('tr')).join('') || '?';
const limitRisk = c => Math.max(0, r2((+c.bakiye || 0) + (+c.risk_cek || 0)));

/* Cari kimlik kartı: solda canlı kart, sağda iPhone ayarları gibi gruplar */
function cariFormu(c = {}) {
  return new Promise(resolve => {
    let foto, bitti = false;  // foto: undefined = dokunulmadı, null = kaldırıldı, data URL = yeni
    const son = v => { if (!bitti) { bitti = true; resolve(v); } };
    const v = k => esc(c[k] ?? '');
    // Sade düzen: bütün kutular açık, etiketi üstünde; gizli bölüm yok
    const alan = (k, ad, ek = '', genis = '') => `<div class="${genis}"><label for="kk_${k}">${ad}</label><input id="kk_${k}" name="${k}" value="${v(k)}" autocomplete="off" ${ek}></div>`;
    const metin = (k, ad) => `<div class="kk-tam"><label for="kk_${k}">${ad}</label><textarea id="kk_${k}" name="${k}" rows="2">${v(k)}</textarea></div>`;
    const m = modalAc({
      baslik: c.id ? 'Cariyi düzenle' : 'Yeni cari', genis: true, sinif: 'kimlik-modal',
      govde: `<div class="kk"><div class="kk-kart" data-tip="${esc(c.tip || 'musteri')}">
          <label class="kk-foto" title="Logo / fotoğraf seç"><input type="file" accept="image/*" hidden><span id="kk_foto"></span></label>
          <span class="kk-foto-alt"><span>Logo / fotoğraf</span> <button type="button" id="kk_fsil" data-ikonlu hidden>Kaldır</button></span>
          <b id="kk_ad"></b><span class="kk-tip" id="kk_tip"></span><div class="kk-bilgi" id="kk_bilgi"></div><div class="kk-limit" id="kk_limit"></div></div>
        <div class="kk-form">
          ${alan('unvan', 'Ad soyad / Ünvan *', '', 'kk-tam')}
          <div class="kk-tam"><label>Türü</label><div class="kk-tipler" role="radiogroup" aria-label="Türü">${Object.entries(CARI_TIP).map(([k, ad]) => `<button type="button" data-tip="${k}" role="radio" data-ikonlu>${ad}</button>`).join('')}</div></div>
          ${alan('telefon', 'Cep telefonu 1 <small>(WhatsApp)</small>', 'inputmode="tel"')}${alan('telefon2', 'Cep telefonu 2', 'inputmode="tel"')}
          ${alan('telefon3', 'Cep telefonu 3', 'inputmode="tel"')}${alan('is_telefonu', 'İş telefonu', 'inputmode="tel"')}
          ${alan('eposta', 'E-posta 1', 'inputmode="email"')}${alan('eposta2', 'E-posta 2', 'inputmode="email"')}
          ${metin('adres', 'Adres')}
          ${alan('yetkili', 'Yetkili kişi')}${alan('vergi_dairesi', 'Vergi dairesi')}
          ${alan('vergi_no', 'Vergi no / TC', 'inputmode="numeric"')}
          <div><label for="kk_borc_limiti">Borç limiti (₺)</label><input id="kk_borc_limiti" name="borc_limiti" class="hesap" inputmode="decimal" value="${esc(sayiYaz(c.borc_limiti || '', 2))}" autocomplete="off"></div>
          ${metin('notlar', 'Not')}</div></div>`,
      kapaninca: () => son(null),
      dugmeler: [
        ...(c.id ? [{ metin: 'Sil', sinif: 'tehlike', tikla: async k => {
          if (!(await eminMisin('Bu kayıt silinsin mi?', { evet: 'Evet, sil', kod: true }))) return;
          try { await DEL('cariler/' + c.id); k(); son('silindi'); } catch (e) { bildir(e.message, true); } } }] : []),
        { metin: 'Vazgeç', tikla: k => { k(); son(null); } },
        { metin: 'Kaydet', sinif: 'ana', tikla: async (k, el) => { const b = $('footer .ana', el); if (b.disabled) return; b.disabled = true; try { await kaydet(k); } finally { b.disabled = false; } } },
      ],
    });
    const el = m.arka, oku = k => $(`[name="${k}"]`, el).value.trim();
    let tip = c.tip || 'musteri';
    const ciz = () => {
      const ad = oku('unvan'), f = foto === undefined ? (c.foto_ek_id ? '/api/ek/' + c.foto_ek_id : null) : foto;
      $('.kk-kart', el).dataset.tip = tip;
      $('#kk_foto', el).innerHTML = f ? `<img src="${f}" alt="">` : `<b>${esc(basHarf(ad))}</b>`;
      $('#kk_fsil', el).hidden = !f;
      $('#kk_ad', el).textContent = ad || 'Yeni cari'; $('#kk_tip', el).textContent = CARI_TIP[tip] || '';
      $('#kk_bilgi', el).innerHTML = [oku('telefon'), oku('eposta')].filter(Boolean).map(esc).join('<br>');
      const l = +hesapla(oku('borc_limiti')) || 0; $('#kk_limit', el).textContent = l > 0 ? 'Limit ' + para(l) : '';
      $$('.kk-tipler button', el).forEach(b => { const s = b.dataset.tip === tip; b.classList.toggle('secili', s); b.setAttribute('aria-checked', s); });
    };
    el.addEventListener('input', ciz);
    $$('.kk-tipler button', el).forEach(b => b.onclick = () => { tip = b.dataset.tip; ciz(); });
    const sec = async f => { try { foto = await resimKucult(f, 'kart'); ciz(); } catch (e) { bildir(e.message, true); } };
    $('.kk-foto input', el).onchange = e => { if (e.target.files[0]) sec(e.target.files[0]); e.target.value = ''; };
    const kart = $('.kk-kart', el);
    kart.addEventListener('dragover', e => e.preventDefault());
    kart.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) sec(e.dataTransfer.files[0]); });
    $('#kk_fsil', el).onclick = () => { foto = null; ciz(); };
    el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); $('footer .ana', el).click(); } });
    ciz();
    setTimeout(() => $('#kk_unvan', el).focus(), 60);  // ilk kutu logo seçici olduğu için imleç elle ünvana konur
    async function kaydet(kapat) {
      const d = { tip };
      ['unvan', 'telefon', 'telefon2', 'telefon3', 'is_telefonu', 'eposta', 'eposta2', 'adres', 'yetkili', 'vergi_dairesi', 'vergi_no', 'notlar'].forEach(k => { d[k] = oku(k); });
      d.borc_limiti = oku('borc_limiti') ? hesapla(oku('borc_limiti')) : 0;
      const hata = (k, mesaj) => { bildir(mesaj, true); $(`[name="${k}"]`, el).focus(); };
      if (!d.unvan) return hata('unvan', 'Ad soyad / ünvan yazın.');
      if (!(d.borc_limiti >= 0)) return hata('borc_limiti', 'Borç limiti geçersiz.');
      // Mükerrer ünvan / vergi no ve hane sayısı: uyarır, kaydı kesmez (Türkçe harf farkına bakmaz)
      const no = x => String(x || '').replace(/\D/g, ''), sade = x => aramaSade(String(x || '').trim().replace(/\s+/g, ' '));
      const diger = (await cariListesi()).filter(x => x.id !== c.id), uy = [];
      const ayniAd = diger.find(x => sade(x.unvan) === sade(d.unvan)), ayniNo = no(d.vergi_no) && diger.find(x => no(x.vergi_no) === no(d.vergi_no));
      if (ayniAd) uy.push(`<b>${esc(ayniAd.unvan)}</b> adında bir cari zaten var.`);
      if (ayniNo && ayniNo !== ayniAd) uy.push(`Bu vergi / TC no <b>${esc(ayniNo.unvan)}</b> carisinde kayıtlı.`);
      const noDegisti = no(d.vergi_no) !== no(c.vergi_no), adDegisti = sade(d.unvan) !== sade(c.unvan);
      if (d.vergi_no && noDegisti && ![10, 11].includes(no(d.vergi_no).length)) uy.push(`Vergi no 10, TC kimlik no 11 haneli olur; yazdığınız <b>${no(d.vergi_no).length}</b> haneli.`);
      if (uy.length && (!c.id || noDegisti || adDegisti) && !(await dikkatSor('cari bilgileri', `<div class="uyari-kutu">${uy.join('<br>')}</div>`, { devam: 'Yine de kaydet' }))) return;
      let r;
      try { r = c.id ? await PUT('cariler/' + c.id, d) : await POST('cariler', d); } catch (e) { bildir(e.message, true); return; }
      if (foto !== undefined) { try { r = await fotoBagla('cariler', r, foto); } catch (e) { bildir('Cari kaydedildi, görsel yüklenemedi: ' + e.message, true); } }
      kapat(); son(r);
    }
  });
}

/* Borç limiti: satıştan önce riske bakar (borç + tahsil edilmemiş çek / senet). Uyarır, engellemez. ekTutar: bu satışın riske eklediği */
async function limitUyari(cariId, ekTutar) {
  const c = await GET('cariler/' + cariId).catch(() => null);
  if (!c || !(c.borc_limiti > 0) || ekTutar <= 0.009) return true;
  const risk = r2((+c.bakiye || 0) + (+c.risk_cek || 0)), yeni = r2(risk + ekTutar);
  if (yeni <= c.borc_limiti + 0.009) return true;
  return alarmSor('Borç limiti aşılıyor', `<table class="alarm-tablo"><tbody><tr><td>Şu anki borç</td><td>${para(c.bakiye)}</td></tr>
    ${c.risk_cek ? `<tr><td>Tahsil edilmemiş çek / senet</td><td>${para(c.risk_cek)}</td></tr>` : ''}<tr><td>Bu satış (peşin düşülmüş)</td><td>${para(ekTutar)}</td></tr>
    <tr><td><b>Toplam risk</b></td><td>${para(yeni)}</td></tr><tr><td>Borç limiti</td><td>${para(c.borc_limiti)}</td></tr>
    <tr class="alarm-fark"><td>FAZLA</td><td>${para(yeni - c.borc_limiti)}</td></tr></tbody></table><p><b>${esc(c.unvan)}</b> için belirlediğiniz limit aşılıyor.</p>`, { devam: 'Yine de kaydet', geri: 'Geri dön' });
}
const limitYazi = (c, risk) => c.borc_limiti > 0 && risk >= c.borc_limiti * .8 ? `<div class="limit-yazi ${risk > c.borc_limiti + .009 ? 'asti' : ''}">${risk > c.borc_limiti + .009 ? '⛔ Limit aşıldı' : '⚠ Limite yaklaşıldı'}: risk <b>${para(risk)}</b> / limit ${para(c.borc_limiti)}</div>` : '';

/* ---------- Resmî fatura takibi: yalnız işaret; cari, kasa ve stoğu etkilemez ---------- */
const resmiVar = b => b.tur === 'satis_fatura' || b.tur === 'alis_fatura';  // perakende fişe fatura no girilmez: fatura varsa cari açılır
const resmiHedef = b => r2((b.genel_toplam || 0) - (b.iade_toplam || 0));
/* 'tamam' | 'kismi' | 'yok' */
const resmiDurum = b => b.resmi_tamam || (b.resmi_kesilen > 0 && b.resmi_kesilen >= resmiHedef(b) - .009) || resmiHedef(b) <= .009 ? 'tamam' : b.resmi_kesilen > 0 ? 'kismi' : 'yok';
const resmiGun = b => Math.round((new Date(bugun()) - new Date(b.tarih)) / 864e5);
function resmiRozet(b) {
  if (!resmiVar(b)) return '';
  const d = resmiDurum(b), alis = b.tur === 'alis_fatura', g = resmiGun(b);
  if (d === 'tamam') return `<span class="rf rf-tamam" title="Resmî faturası ${alis ? 'geldi' : 'kesildi'}">✓</span>`;
  const sinif = b.tur !== 'satis_fatura' ? '' : g > 7 ? 'rf-gec' : g >= 5 ? 'rf-yakin' : '';
  return `<span class="rf ${d === 'kismi' ? 'rf-kismi' : ''} ${sinif}" title="Resmî faturası ${d === 'kismi' ? 'kısmen ' : ''}${alis ? (d === 'kismi' ? 'geldi' : 'gelmedi') : (d === 'kismi' ? 'kesildi' : 'kesilmedi')}${sinif ? ` · ${g} gün oldu` : ''}">${d === 'kismi' ? '◐' : '☐'}</span>`;
}
function resmiBant(b) {
  if (!resmiVar(b)) return '';
  const d = resmiDurum(b), alis = b.tur === 'alis_fatura', fazla = resmiGun(b);
  const ad = alis ? 'Tedarikçi faturası geldi' : 'Resmî faturası kesildi';
  const uyari = d !== 'tamam' && b.tur === 'satis_fatura' && fazla >= 5 ? `<span class="${fazla > 7 ? 'negatif' : 'rf-sari'}">${fazla} gün oldu${fazla > 7 ? ' · 7 gün geçti' : ''}</span>` : '';
  return `<div class="resmi-bant rb-${d}"><label class="onay"><input type="checkbox" id="rf_tik" ${d === 'tamam' ? 'checked' : ''}> <b>${ad}</b></label>
    ${(b.resmi || []).map(f => `<span class="rf-cip">✓ ${esc(f.no || 'no yok')} · ${tarih(f.tarih)} · <b>${para(f.pay)}</b>${f.belge_sayisi > 1 ? ` <small>(${f.belge_sayisi} belge, ${para(f.tutar)})</small>` : ''} <button type="button" class="kucuk" data-rf="${f.id}" data-ikonlu>Düzenle</button></span>`).join('')}
    ${d === 'kismi' ? `<span class="rf-sari">Kısmen · kalan <b>${para(resmiHedef(b) - b.resmi_kesilen)}</b></span>` : ''}${uyari}
    <button type="button" class="kucuk" id="rf_ekle" data-ikonlu>+ ${(b.resmi || []).length ? 'Başka fatura' : 'Fatura bilgisi gir'}</button></div>`;
}
/* f: düzenlenen kayıt · bl: hangi belgelere işlenecek */
function resmiPencere(bl, f = null) {
  const alis = bl[0].tur === 'alis_fatura', kalan = r2(bl.reduce((t, b) => t + Math.max(0, resmiHedef(b) - (b.resmi_kesilen || 0)), 0));
  return new Promise(resolve => {
    const m = modalAc({
      baslik: f ? 'Fatura bilgisi' : alis ? 'Gelen fatura bilgisi' : 'Kesilen fatura bilgisi', sinif: 'resmi-modal',
      govde: `<p class="soluk" style="margin-top:0">${bl.length > 1 ? `<b>${bl.length} belge</b> için tek fatura · toplam ${para(kalan)}` : `${esc(bl[0].no)} · ${para(resmiHedef(bl[0]))}`}</p>
        <div class="alanlar"><div><label for="rf_no">Fatura no (isteğe bağlı)</label><input id="rf_no" value="${esc(f ? f.no || '' : '')}" autocomplete="off"></div>
          <div><label for="rf_tarih">Fatura tarihi *</label><input type="date" id="rf_tarih" value="${esc(f ? f.tarih : bugun())}"></div>
          <div><label for="rf_tutar">Fatura tutarı *</label><input id="rf_tutar" class="hesap" inputmode="decimal" value="${sayiYaz(f ? f.tutar : kalan, 2)}"></div></div>
        <div id="rf_not"></div>
        <label class="onay" id="rf_tamam_k" hidden><input type="checkbox" id="rf_tamam"> Tutar farklı ama bu kadar; <b>tamamı faturalandı</b> say</label>
        <p class="soluk" style="font-size:12.5px;margin-bottom:0">Yalnız takip içindir; cari hesabı, kasayı ve stoğu değiştirmez, çıktılarda görünmez.${f ? '' : ' Faturanın kendisini Evraklar\'a ekleyebilirsiniz.'}</p>`,
      kapaninca: () => resolve(false),
      dugmeler: [...(f ? [{ metin: 'Kaldır', sinif: 'tehlike', tikla: async k => { if (!(await eminMisin(`Fatura bilgisi kaldırılsın mı?${f.belge_sayisi > 1 ? `\nBu fatura ${f.belge_sayisi} belgeye bağlı; hepsinden kalkar.` : ''}`, { evet: 'Evet, kaldır' }))) return;
          try { await DEL('resmi/' + f.id); k(); resolve(true); } catch (e) { bildir(e.message, true); } } }] : []),
        { metin: 'Vazgeç', tikla: k => { k(); resolve(false); } },
        { metin: 'Kaydet', sinif: 'ana', tikla: async (k, el) => {
          const tutar = hesapla($('#rf_tutar', el).value), d = { no: $('#rf_no', el).value, tarih: $('#rf_tarih', el).value, tutar, tamam: !$('#rf_tamam_k', el).hidden && $('#rf_tamam', el).checked };
          if (!(tutar > 0)) { bildir('Fatura tutarı yazın.', true); $('#rf_tutar', el).focus(); return; }
          const btn = $('footer .ana', el); btn.disabled = true;
          try { await (f ? PUT('resmi/' + f.id, d) : POST('resmi', { ...d, belgeler: bl.map(b => b.id) })); k(); resolve(true); } catch (e) { bildir(e.message, true); btn.disabled = false; } } }],
    });
    const el = m.arka, hedef = f ? (f.belge_sayisi > 1 ? f.tutar : r2(resmiHedef(bl[0]) - ((bl[0].resmi_kesilen || 0) - f.pay))) : kalan;
    if (f && bl[0].resmi_tamam) $('#rf_tamam', el).checked = true;
    const bak = () => { const t = +hesapla($('#rf_tutar', el).value) || 0, fark = r2(t - hedef);
      $('#rf_tamam_k', el).hidden = !(fark < -.009 || (f && f.belge_sayisi > 1));
      $('#rf_not', el).innerHTML = t && Math.abs(fark) > .009 ? `<div class="uyari-kutu" style="margin:10px 0 6px">Tutar, belgeden <b>${para(Math.abs(fark))} ${fark > 0 ? 'fazla' : 'eksik'}</b>. ${fark > 0 ? 'KDV farkı olabilir; yine de kaydedebilirsiniz.' : 'Kalanı "kısmen" görünür.'}</div>` : ''; };
    $('#rf_tutar', el).addEventListener('input', bak); bak();
    el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); $('footer .ana', el).click(); } });
  });
}
/* Cariden: faturası kesilmeyen satışlar; birkaçını seçip tek faturayla işaretle */
async function resmiToplu(c, alis = false) {
  const bl = (await GET('belgeler?cari_id=' + c.id)).filter(b => (alis ? b.tur === 'alis_fatura' : satisFaturaMi(b.tur)) && resmiDurum(b) !== 'tamam').sort((a, b) => a.tarih.localeCompare(b.tarih) || a.id - b.id);
  if (!bl.length) { bildir(alis ? 'Faturası gelmeyen alış yok.' : 'Faturası kesilmeyen satış yok.'); return; }
  const kalan = b => r2(resmiHedef(b) - (b.resmi_kesilen || 0));
  const m = modalAc({
    baslik: `${alis ? 'Faturası gelmeyen alışlar' : 'Faturası kesilmeyen satışlar'} · ${c.unvan}`, genis: true, sinif: 'resmi-modal',
    govde: `<div class="dar-resmi"><table><thead><tr><th><input type="checkbox" id="rt_hep" aria-label="Hepsini seç"></th><th>No</th><th>Tarih</th><th class="sag">Tutar</th><th class="sag">Faturalanmayan</th><th></th></tr></thead><tbody>
      ${bl.map(b => `<tr><td><input type="checkbox" data-rt="${b.id}" aria-label="${esc(b.no)} seç"></td><td><b>${esc(b.no)}</b></td><td>${tarih(b.tarih)}</td><td class="sag">${para(b.genel_toplam)}</td><td class="sag"><b>${para(kalan(b))}</b></td><td>${resmiRozet(b)}</td></tr>`).join('')}</tbody></table></div>
      <p style="margin-bottom:0">Seçilen: <b id="rt_top">0 belge · 0,00 ₺</b> <span class="soluk">/ toplam ${para(bl.reduce((t, b) => t + kalan(b), 0))}</span></p>`,
    dugmeler: [{ metin: 'Kapat', tikla: k => k() }, { metin: 'Seçilenlere fatura bilgisi gir', sinif: 'ana', tikla: async (k, el) => {
      const s = bl.filter(b => $(`[data-rt="${b.id}"]`, el).checked);
      if (!s.length) { bildir('Önce belge seçin.', true); return; }
      if (await resmiPencere(s)) { k(); bildir('Fatura bilgisi kaydedildi.'); yenile(); } } }],
  });
  const el = m.arka, ciz = () => { const s = bl.filter(b => $(`[data-rt="${b.id}"]`, el).checked); $('#rt_top', el).textContent = `${s.length} belge · ${para(s.reduce((t, b) => t + kalan(b), 0))}`; };
  $$('[data-rt]', el).forEach(x => x.onchange = ciz);
  $('#rt_hep', el).onchange = e => { $$('[data-rt]', el).forEach(x => { x.checked = e.target.checked; }); ciz(); };
}

/* Çıktıda ürün görselleri: PDF ve e-postada da görünsün diye belge içine gömülür */
const GORSEL_ONBELLEK = {};
async function gorselYukle(b) {
  const idler = [...new Set((b.kalemler || []).map(k => k.urun_foto).filter(Boolean))].slice(0, 60);
  await Promise.all(idler.filter(i => !GORSEL_ONBELLEK[i]).map(async i => {
    try { const bl = await (await fetch('/api/ek/' + i)).blob(); if (!bl.type.startsWith('image/')) return;
      GORSEL_ONBELLEK[i] = await new Promise((r, x) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = x; f.readAsDataURL(bl); }); } catch (e) { /* görsel yoksa satır görselsiz çıkar */ }
  }));
  (b.kalemler || []).forEach(k => { k._gorsel = k.urun_foto ? GORSEL_ONBELLEK[k.urun_foto] || '' : ''; });
  return b;
}
const urunFotoKucuk = u => u.foto_ek_id ? `<img class="urun-kucuk" src="/api/ek/${u.foto_ek_id}" alt="" loading="lazy">` : '';

const URUN_ALANLAR = [
  { ad: 'ad', etiket: 'Ürün adı', zorunlu: true, tam: true },
  { ad: 'kod', etiket: 'Ürün kodu' },
  { ad: 'birim', etiket: 'Birim', tip: 'select', secenekler: BIRIMLER.map(b => [b, b]), varsayilan: 'Adet' },
  { ad: 'alis_fiyat', etiket: 'Alış fiyatı (KDV hariç)', tip: 'para' },
  { ad: 'satis_fiyat', etiket: 'Satış fiyatı (KDV hariç)', tip: 'para' },
  { ad: 'kdv_orani', etiket: 'KDV %', tip: 'select', secenekler: [[20, '%20'], [10, '%10'], [1, '%1'], [0, '%0'], ['elle', 'Elle yaz…']], varsayilan: 20,
    ipucu: 'Faturada ürün seçilince bu oran gelir. Listede olmayan oran için "Elle yaz…".' },
  { ad: 'birim2', etiket: '2. birim (isteğe bağlı)', tip: 'select', secenekler: BIRIMLER.map(b => [b, b]), bosSecenek: '— yok —',
    ipucu: 'Ör. paketle satılan lambirinin kaç m² kapattığını görmek için m².' },
  { ad: 'birim2_oran', etiket: '1 ana birim = kaç 2. birim?', tip: 'sayi', ipucu: 'Ör. 1 Paket = 2,4 m² ise 2,4 yazın.' },
  { ad: 'kritik_stok', etiket: 'Kritik stok (uyarı)', tip: 'sayi', ipucu: 'Stok bu sayının altına inince ana sayfada uyarı çıkar.' },
  { ad: 'depo', etiket: 'Bağlı bulunduğu depo', tip: 'select', secenekler: [], bosSecenek: '— depo seçilmedi —', ipucu: 'Yeni depo eklemek için sol menüde Ürünler ve stoklar altındaki Depolar.' },
  { ad: 'aktif', etiket: 'Aktif (listelerde görünsün)', tip: 'checkbox', varsayilan: 1, tam: true },
  { ad: 'notlar', etiket: 'Not', tip: 'textarea', tam: true },
];
/* Listede olmayan KDV oranını elle sorar; vazgeçilirse null */
async function kdvElleSor(simdiki) {
  const r = await formModal({ baslik: 'KDV oranını elle yazın', bilgi: 'Standart oranlar %20, %10, %1 ve %0. Başka bir oran gerekiyorsa buraya yazın (0 ile 100 arası).',
    alanlar: [{ ad: 'oran', etiket: 'KDV %', tip: 'sayi', zorunlu: true }], degerler: { oran: simdiki },
    kaydet: async x => { const o = +x.oran; if (!(o >= 0 && o <= 100)) { bildir('KDV oranı 0 ile 100 arasında olmalı.', true); throw Object.assign(new Error(''), { sessiz: true }); } return { oran: Math.round(o * 100) / 100 }; } });
  return r ? r.oran : null;
}
const kdvSecenekleri = oran => [20, 10, 1, 0].concat([+oran].filter(x => !Number.isNaN(x) && ![20, 10, 1, 0].includes(x)));
/* KDV'yi oranlara göre ayrı satırlarda gösterir: KDV (%20), KDV (%10)… Tutarı 0 olan oranlar yazılmaz (hepsi 0 ise tek "KDV" satırı) */
function kdvOranSatirlari(kalemler, kdvAl, matrahAl = null) {
  const g = {};
  kalemler.forEach(k => { const o = +k.kdv_orani || 0, v = +kdvAl(k) || 0; if (!g[o]) g[o] = { k: 0, m: 0 }; g[o].k += v; if (matrahAl) g[o].m += +matrahAl(k) || 0; });
  const oranlar = Object.keys(g).map(Number).filter(o => Math.abs(g[o].k) > 0.004).sort((x, y) => y - x);
  if (!oranlar.length) return `<div><span>KDV</span><span>${para(0)}</span></div>`;
  return oranlar.map(o => `<div><span>KDV (%${sayi(o)})${matrahAl ? ` <small>(matrah ${para(g[o].m)})</small>` : ''}</span><span>${para(g[o].k)}</span></div>`).join('');
}
async function urunFormu(u = {}) {
  const depolar = (await GET('depolar').catch(() => [])).map(x => x.ad);
  if (u.depo && !depolar.includes(u.depo)) depolar.push(u.depo);
  let foto;  // undefined = dokunulmadı, null = kaldırıldı, data URL = yeni
  return formModal({
    baslik: u.id ? 'Ürünü düzenle' : 'Yeni ürün', degerler: u, sinif: 'urun-modal',
    alanlar: URUN_ALANLAR.filter(x => (x.ad !== 'alis_fiyat' || Y('maliyet')) && (x.ad !== 'satis_fiyat' || Y('fiyat')))
      .map(x => x.ad === 'kdv_orani' ? { ...x, secenekler: [...kdvSecenekleri(u.kdv_orani ?? 20).map(o => [o, '%' + sayi(o)]), ['elle', 'Elle yaz…']] }
        : x.ad === 'depo' ? { ...x, secenekler: depolar.map(a => [a, a]) } : x),
    hazirla: el => {
      const kdv = $('[name="kdv_orani"]', el); let onceki = kdv.value;
      kdv.addEventListener('change', async () => {
        if (kdv.value !== 'elle') { onceki = kdv.value; return; }
        const o = await kdvElleSor(+onceki);
        if (o === null) { kdv.value = onceki; return; }
        if (![...kdv.options].some(x => +x.value === o && x.value !== 'elle')) kdv.querySelector('option[value="elle"]').insertAdjacentHTML('beforebegin', `<option value="${o}">%${sayi(o)}</option>`);
        kdv.value = String(o); if (kdv.value === 'elle' || !kdv.value) kdv.value = [...kdv.options].find(x => +x.value === o).value; onceki = kdv.value;
      });
      $('.govde', el).insertAdjacentHTML('afterbegin', `<div class="urun-foto-sec"><label title="Ürün görseli seç ya da sürükle"><input type="file" accept="image/*" hidden><span></span></label>
        <div><b>Ürün görseli</b><small class="soluk">İsteğe bağlı · seçin ya da sürükleyin. Çıktıda görünmesi Yazdırma seçeneklerinden açılır.</small><button type="button" class="kucuk" hidden data-ikonlu>Görseli kaldır</button></div></div>`);
      const kutu = $('.urun-foto-sec', el), sil = $('button', kutu);
      const ciz = () => { const f = foto === undefined ? (u.foto_ek_id ? '/api/ek/' + u.foto_ek_id : null) : foto; $('label span', kutu).innerHTML = f ? `<img src="${f}" alt="">` : '📷<small>Görsel seç</small>'; sil.hidden = !f; };
      const sec = async f => { try { foto = await resimKucult(f, 'kare'); ciz(); } catch (e) { bildir(e.message, true); } };
      $('input', kutu).onchange = e => { if (e.target.files[0]) sec(e.target.files[0]); e.target.value = ''; };
      kutu.addEventListener('dragover', e => e.preventDefault());
      kutu.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) sec(e.dataTransfer.files[0]); });
      sil.onclick = () => { foto = null; ciz(); };
      ciz();
    },
    kaydet: async d => {
      if (Y('maliyet') && !(+d.alis_fiyat > 0) && !(await dikkatSor('alış fiyatı girilmedi', `<div class="uyari-kutu"><b>${esc(d.ad || 'Bu ürün')}</b> için alış fiyatı (maliyet) boş.
          <br>Bu ürünün alış faturası yoksa satıldığında <b>maliyeti bilinmez</b>; kâr / zarar ve stok değeri raporları eksik ya da yanlış çıkar.</div>
          <p class="soluk" style="margin-bottom:0">Ürünü kendiniz üretiyorsanız birim maliyetini yazmanız yeterli. Alış faturası girildiğinde alış fiyatı kendiliğinden güncellenir.</p>`,
          { devam: 'Yine de kaydet', geri: 'Alış fiyatını gireyim' }))) {
        setTimeout(() => { const f = $('.modal [name="alis_fiyat"]'); if (f) { f.focus(); f.select && f.select(); f.classList.add('hata-salla'); } }, 200);
        throw Object.assign(new Error(''), { sessiz: true });
      }
      let r = await (u.id ? PUT('urunler/' + u.id, d) : POST('urunler', d));
      if (foto !== undefined) { try { r = await fotoBagla('urunler', r, foto); } catch (e) { bildir('Ürün kaydedildi, görsel yüklenemedi: ' + e.message, true); } }
      return r;
    },
    sil: u.id ? () => DEL('urunler/' + u.id) : null,
  });
}

async function stokFormu(urunId, tur = 'giris') {
  const urunler = (await GET('urunler')).filter(u => u.aktif || u.id === urunId).sort((a, b) => trSirala(a.ad, b.ad));
  return formModal({
    baslik: 'Elle stok hareketi',
    bilgi: 'Fatura kestiğinizde stok kendiliğinden değişir. Bunu yalnız açılış stoku, fire veya sayım için kullanın.',
    alanlar: [
      { ad: 'urun_id', etiket: 'Ürün', tip: 'select', secenekler: urunler.map(u => [u.id, `${u.ad} (stok: ${sayi(u.stok)})`]), zorunlu: true, tam: true },
      { ad: 'tur', etiket: 'İşlem', tip: 'select', secenekler: [['giris', 'Giriş (stok artar)'], ['cikis', 'Çıkış (stok azalır)'], ['sayim', 'Sayım (stoku bu sayıya eşitle)']] },
      { ad: 'miktar', etiket: 'Miktar', tip: 'sayi', zorunlu: true },
      { ad: 'tarih', etiket: 'Tarih', tip: 'date', zorunlu: true },
      { ad: 'aciklama', etiket: 'Açıklama', tam: true },
    ],
    degerler: { urun_id: urunId, tarih: bugun(), tur },
    kaydet: d => POST('stok_hareketleri', d),
  });
}

/* Para hareketi: tahsilat, ödeme, gelir, gider, virman */
async function hareketFormu(tur, on = {}) {
  if (!on.id && (tur === 'tahsilat' || tur === 'odeme')) return tahsilatModal(null, { tur, cariId: on.cari_id });  // her yerden aynı pencere
  const [cariler, hesaplar, kat] = await Promise.all([cariListesi(), hesapListesi(), GET('kategoriler')]);
  if (!hesaplar.length) { bildir('Önce Kasa ve Banka ekranından bir hesap açın.', true); return null; }
  const d = { tarih: bugun(), ...on };
  tur = d.tur || tur;
  const giris = ['tahsilat', 'gelir'].includes(tur);
  if (!d.hesap_id) d.hesap_id = (uygunHesaplar(hesaplar, d.yontem || 'nakit', giris)[0] || hesaplar[0]).id;
  const hesap = { ad: 'hesap_id', etiket: tur === 'virman' ? 'Çıkan hesap' : (['tahsilat', 'gelir'].includes(tur) ? 'Paranın girdiği hesap' : 'Paranın çıktığı hesap'), tip: 'select', secenekler: hesapSecenek(hesaplar), zorunlu: true };
  const ortak = [
    { ad: 'tarih', etiket: 'Tarih', tip: 'date', zorunlu: true },
    { ad: 'tutar', etiket: 'Tutar (₺)', tip: 'para', zorunlu: true },
  ];
  let alanlar, baslik;
  if (tur === 'tahsilat' || tur === 'odeme') {
    baslik = tur === 'tahsilat' ? 'Tahsilat al (müşteriden para geldi)' : 'Ödeme yap (tedarikçiye para gitti)';
    alanlar = [{ ad: 'cari_id', etiket: 'Cari', tip: 'select', secenekler: cariSecenek(cariler.filter(c => c.unvan !== PERAKENDE_CARI || c.id === d.cari_id)), zorunlu: true, tam: true, bosSecenek: 'Seçin…' },
      { ad: 'yontem', etiket: 'Ödeme şekli', tip: 'select', secenekler: [['nakit', 'Nakit'], ['kart', tur === 'tahsilat' ? 'Kredi kartı (POS)' : 'Kredi kartımızla'], ['havale', 'Havale / EFT']], varsayilan: 'nakit' },
      ...ortak, hesap, { ad: 'aciklama', etiket: 'Açıklama', tam: true }, { ad: 'belge_id', tip: 'gizli' }];
  } else if (tur === 'virman') {
    baslik = 'Hesaplar arası para aktar';
    alanlar = [...ortak, hesap, { ad: 'hedef_hesap_id', etiket: 'Giren hesap', tip: 'select', secenekler: hesapSecenek(hesaplar), zorunlu: true },
      { ad: 'aciklama', etiket: 'Açıklama', tam: true }];
    d.hedef_hesap_id = d.hedef_hesap_id || (hesaplar[1] || hesaplar[0]).id;
  } else {
    baslik = tur === 'gider' ? 'Gider ekle' : 'Gelir ekle';
    alanlar = [{ ad: 'kategori', etiket: 'Kategori', liste: kat[tur], zorunlu: true }, ...ortak, hesap,
      { ad: 'kdv_tutari', etiket: 'İçindeki KDV (₺)', tip: 'para', ipucu: tur === 'gider' ? 'Faturalı giderse KDV tutarını yazın; KDV raporunda indirilir.' : '' },
      { ad: 'cari_id', etiket: 'Cari (isteğe bağlı)', tip: 'select', secenekler: cariSecenek(cariler), bosSecenek: '—' },
      { ad: 'aciklama', etiket: 'Açıklama', tam: true }];
  }
  const sonuc = await formModal({
    baslik: on.id ? baslik.replace(/ \(.*\)/, '') + ' — düzenle' : baslik, alanlar, degerler: d,
    sinif: tur === 'tahsilat' ? 'kagit-modal km-tahsilat' : tur === 'odeme' ? 'kagit-modal km-odeme' : tur === 'virman' ? 'kagit-modal km-virman km-hesap' : '',
    kaydet: async v => { v.tur = tur;
      if (!on.id && ['odeme', 'gider', 'virman'].includes(tur) && !(await eksiKasaSor([{ hesap_id: v.hesap_id, tutar: v.tutar }]))) { const e = new Error(''); e.sessiz = true; throw e; }
      return on.id ? PUT('hareketler/' + on.id, v) : POST('hareketler', v); },
    iptal: on.id ? neden => DEL(`hareketler/${on.id}?neden=${encodeURIComponent(neden)}`) : null,
    ekDugmeler: on.id ? [{ metin: tur === 'tahsilat' || tur === 'odeme' ? 'Makbuz / Gönder' : 'Yazdır / Gönder', tikla: () => makbuzGonder(on) },
      { metin: '📎 Evraklar', tikla: () => evrakPenceresi('hareket', on.id, HAREKET_AD[tur] || 'Hareket') }] : [],
    // Ödeme şekli değişince hesap listesi süzülür: nakit → kasalar, kart → POS (tahsilat) / kredi kartları (ödeme), havale → bankalar
    hazirla: el => {
      const ys = $('[name=yontem]', el), hs = $('[name=hesap_id]', el);
      if (!ys || !hs) return;
      const etiket = $('label[for=f_hesap_id]', el);
      const doldur = () => {
        const liste = uygunHesaplar(hesaplar, ys.value, giris), secili = hs.value;
        hs.innerHTML = hesapSecenek(liste).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
        if (liste.some(h => String(h.id) === secili)) hs.value = secili;
        if (etiket) etiket.textContent = ({ nakit: 'Kasa', kart: giris ? 'POS cihazı' : 'Kredi kartı', havale: 'Banka hesabı' }[ys.value] || 'Hesap') + ' *';
      };
      ys.addEventListener('change', doldur);
      doldur();
    },
  });
  if (sonuc && sonuc.id) hareketKayitPenceresi(sonuc, tur);  // her kayıttan sonra aynı "Kaydedildi" penceresi
  return sonuc;
}
function hareketDuzenle(h) {
  if (h.cek_id) { bildir('Bu hareket çek/senet işleminden geliyor; Çek/Senet ekranından geri alın.', true); return Promise.resolve(null); }
  return hareketFormu(h.tur, h);
}

// ------------------------------------------------------------------ yönlendirme
const ROTALAR = [
  [/^\/?$/, 'panel', sayfaPanel],
  [/^\/cariler$/, 'cariler', sayfaCariler],
  [/^\/cari\/(\d+)$/, 'cariler', sayfaCari],
  [/^\/urunler$/, 'urunler', sayfaUrunler],
  [/^\/depolar$/, 'depolar', sayfaDepolar],
  [/^\/urun\/(\d+)$/, 'urunler', sayfaUrun],
  [/^\/belgeler\/(teklif|siparis|fatura)$/, null, sayfaBelgeler],
  [/^\/belge\/yeni\/(\w+)$/, null, (tur, q) => belgeDuzenleyici(null, tur, q)],
  [/^\/belge\/(\d+)\/duzenle$/, null, id => belgeDuzenleyici(+id)],
  [/^\/belge\/(\d+)$/, null, sayfaBelge],
  [/^\/kasa$/, 'kasa', sayfaKasa],
  [/^\/hesap\/(\d+)$/, 'kasa', sayfaHesap],
  [/^\/gelir-gider$/, 'gelir-gider', sayfaGelirGider],
  [/^\/cekler$/, 'cekler', sayfaCekler],
  [/^\/krediler$/, 'krediler', sayfaKrediler],
  [/^\/personel$/, 'personel', sayfaPersonel],
  [/^\/personel\/(\d+)$/, 'personel', sayfaPersonelKart],
  [/^\/raporlar$/, 'raporlar', sayfaRaporlar],
  [/^\/ayarlar$/, 'ayarlar', sayfaAyarlar],
  [/^\/silinenler$/, 'silinenler', sayfaSilinenler],
  [/^\/hatirlatmalar$/, 'hatirlatmalar', sayfaHatirlatmalar],
  [/^\/listeler$/, 'listeler', sayfaListeler],
  [/^\/rehber$/, 'rehber', sayfaRehber],
  [/^\/gun-sonu$/, 'gun-sonu', sayfaGunSonu],
];
const MENU_ES = { satis_siparis: 'siparisler', alis_siparis: 'siparisler', hepsi: 'siparisler', satis_iade: 'satis_fatura', alis_iade: 'alis_fatura', listeler: 'raporlar', yazdirma: 'ayarlar' };  // sekme olan sayfalar → menü satırı
function menuIsaretle(m) {
  m = MENU_ES[m] || m; $$('#menu nav a').forEach(a => a.classList.toggle('aktif', a.dataset.m === m));
  $$('#menu .mgrup').forEach(g => { const ic = !!$('a.aktif', g); g.classList.toggle('ici-aktif', ic); if (ic) mgrupAc(g, true); });
}
/* Sol menü grupları (SATIŞ, ALIŞ, STOK, FİNANS, DİĞER; altın başlık): tıklayınca açılır / kapanır, tercih hatırlanır;
   bulunduğun sayfanın grubu kendiliğinden açılır. */
const MGRUP_ANAHTAR = 'bd_menu_acik', MGRUP_HEPSI = ['satis', 'alis', 'stok', 'finans', 'diger'];
function mgrupAcikler() { try { const x = JSON.parse(localStorage.getItem(MGRUP_ANAHTAR)); return Array.isArray(x) ? x : MGRUP_HEPSI; } catch { return MGRUP_HEPSI; } }
function mgrupAc(g, acik) {
  g.classList.toggle('kapali', !acik); const b = $('.mgrup-bas', g); if (b) b.setAttribute('aria-expanded', acik ? 'true' : 'false');
  const l = new Set(mgrupAcikler()); acik ? l.add(g.dataset.g) : l.delete(g.dataset.g);
  try { localStorage.setItem(MGRUP_ANAHTAR, JSON.stringify([...l])); } catch {}
}
function menuGruplari() {
  const acik = mgrupAcikler();
  $$('#menu .mgrup').forEach(g => {
    const b = $('.mgrup-bas', g); if (!b || b.dataset.hazir) return; b.dataset.hazir = '1';
    b.insertAdjacentHTML('afterbegin', ikonSvg(b.dataset.mi));
    g.classList.toggle('kapali', !acik.includes(g.dataset.g)); b.setAttribute('aria-expanded', acik.includes(g.dataset.g) ? 'true' : 'false');
    b.onclick = () => mgrupAc(g, g.classList.contains('kapali'));
  });
}
function grupTur(tur) { return tur === 'teklif' ? 'teklif' : tur.endsWith('siparis') ? 'siparis' : 'fatura'; }
function hashParcala() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [yol, qs] = h.split('?');
  return [yol, Object.fromEntries(new URLSearchParams(qs || ''))];
}
/* --- Sayfa geçiş efektleri (Ayarlar → Görünüm). cik: eski sayfanın gidiş animasyonu, yenisi "gir-<ad>" ile gelir --- */
const GECIS_EFEKTLERI = {
  yumusak: { ad: 'Yumuşak (alttan kayarak gelir)', cik: false },
  apple: { ad: 'Apple tarzı küçülme (küçülüp aşağı iner)', cik: true },
  solma: { ad: 'Solup yeniden belirme (beyaza söner)', cik: true },
  katla: { ad: 'İkiye bükülme (kâğıt gibi katlanır)', cik: true, parca: [1, 2], sure: 900 },
  cozulme: { ad: 'Yavaş yavaş çözülme (noktalara ayrılır)', cik: true, sure: 1000 },
  buz: { ad: 'Buzlanma (buzlanıp gider, buzu çözülerek gelir)', cik: true, sure: 800 },
  kum: { ad: 'Kum gibi savrulma', cik: true, parca: [6, 4], sure: 1050 },
  mozaik: { ad: 'Mozaik karolar (dönerek kaybolur)', cik: true, parca: [5, 3], sure: 900 },
  panjur: { ad: 'Panjur (şerit şerit kapanır)', cik: true, sure: 800 },
  iris: { ad: 'Daire (ortada kapanır, ortadan açılır)', cik: true },
  girdap: { ad: 'Girdap (dönerek içe çekilir)', cik: true, sure: 800 },
  burusma: { ad: 'Kâğıt buruşturma (top olup düşer)', cik: true, sure: 800 },
  dusme: { ad: 'Yerçekimi (eğilip aşağı düşer)', cik: true, sure: 800 },
  yaprak: { ad: 'Yaprak (sallanarak süzülür)', cik: true, sure: 1000 },
  tunel: { ad: 'Tünel (uzaklaşır, yenisi içinden çıkar)', cik: true },
  ters: { ad: 'Ters dönme (kart gibi arkası döner)', cik: true },
  patlama: { ad: 'Patlama (büyüyüp dağılır)', cik: true },
  saga: { ad: 'Sağa kayma', cik: true },
  sola: { ad: 'Sola kayma', cik: true },
  kitap: { ad: 'Kitap sayfası çevirme', cik: true },
  kart: { ad: 'Kart değiştirme (geriye yatar)', cik: true },
  perde: { ad: 'Perde (yukarı çekilir)', cik: true },
  yakinlas: { ad: 'Yakınlaşma (yeni sayfa uzaktan gelir)', cik: false },
  elastik: { ad: 'Lastik (zıplayarak gelir)', cik: false },
  yok: { ad: 'Animasyon yok (anında)', cik: false },
};
let ONCEKI_YOL = '', ONCEKI_TAM_YOL = '';
/* Eski sayfanın bir kopyası üstte kalır ve seçilen efektle uçup gider; altta yeni sayfa hazırlanır */
/* Pencere daralınca sayfa CSS zoom ile küçülür; ekran ölçüleri (getBoundingClientRect) CSS pikseline çevrilir */
const ZOOM = () => parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
const olcu = el => { const r = el.getBoundingClientRect(), z = ZOOM(); return { left: r.left / z, top: r.top / z, right: r.right / z, bottom: r.bottom / z, width: r.width / z, height: r.height / z }; };
function eskiSayfaUcur(efekt) {
  const ic = icerik();
  ic.getAnimations().forEach(a => a.finish());  // önceki geçiş bitmeden yenisi gelirse sayfa doğru ölçülsün
  const r = olcu(ic);
  if (!ic.firstElementChild || r.width < 100) return;
  const tanim = GECIS_EFEKTLERI[efekt] || {}, [sut, sat] = tanim.parca || [1, 1], n = sut * sat;
  const ici = ic.cloneNode(true); ici.removeAttribute('id'); ici.className = ''; ici.style.marginTop = (r.top < 0 ? r.top : 0) + 'px';
  $$('[id]', ici).forEach(x => x.removeAttribute('id'));
  const yer = `left:${r.left}px;top:${Math.max(r.top, 0)}px;width:${r.width}px;height:${Math.min(r.height, innerHeight / ZOOM())}px`;
  const parcalar = [];
  // Parçalı efektlerde (katlanma, kum, mozaik) sayfa kopyası karolara bölünür; her karo kendi gecikmesiyle gider
  for (let k = 0; k < n; k++) {
    const x = k % sut, y = Math.floor(k / sut), d = document.createElement('div');
    d.className = `sayfa-eski cik-${efekt}${n > 1 ? ' parca p' + k : ''}`;
    d.style.cssText = yer + (n > 1 ? `;clip-path:inset(${y * 100 / sat}% ${100 - (x + 1) * 100 / sut}% ${100 - (y + 1) * 100 / sat}% ${x * 100 / sut}%);`
      + `--x:${x};--y:${y};--r:${((k * 37) % 11) / 10}` : '');
    d.appendChild(n > 1 ? ici.cloneNode(true) : ici);
    parcalar.push(d);
  }
  document.body.append(...parcalar);
  setTimeout(() => parcalar.forEach(d => d.remove()), (tanim.sure || 650) + 120);
}

/* --- Hatırlatma alarmı: zamanı gelen hatırlatmalar sağ üstte kırmızı, kayan yazılı bildirim --- */
async function alarmGuncelle() {
  let zil = $('#zil'), kutu = $('#alarm');
  if (!zil) {
    ($('#menu .logo') || document.body).insertAdjacentHTML('afterend', '<button type="button" id="zil" data-ikonlu aria-expanded="false" aria-controls="alarm" title="Bildirimler"><span aria-hidden="true">🔔</span><i>Bildirimler</i><b hidden></b></button>');
    document.body.insertAdjacentHTML('beforeend', '<div id="alarm" class="kapali" aria-hidden="true"></div>');
    zil = $('#zil'); kutu = $('#alarm');
    zil.onclick = () => { const ac = kutu.classList.contains('kapali'); kutu.style.top = Math.max(6, zil.getBoundingClientRect().top / ZOOM() - 5) + 'px'; kutu.classList.toggle('kapali', !ac); kutu.setAttribute('aria-hidden', !ac); zil.setAttribute('aria-expanded', ac); zil.classList.toggle('acik', ac); };
  }
  const [hat, oto, sozler] = await Promise.all([GET('hatirlatmalar?acik=1').catch(() => []), otomatikUyarilar().catch(() => null), sozUyarilari()]);
  const vakti = hat.filter(h => h.tarih <= bugun());
  const otoVar = oto ? UYARI_TURLERI.filter(([k]) => oto.ayar[k] && oto[k].length && !uyariGizli(k)) : [];
  const sayi2 = vakti.length + sozler.length + otoVar.reduce((t, [k]) => t + oto[k].length, 0);
  alarmRozet(sayi2);
  const gizle = localStorage.getItem('alarm_kapali') === '1'; zil.hidden = gizle; if (gizle) kutu.classList.add('kapali');
  const rozet = $('b', zil); rozet.hidden = !sayi2; rozet.textContent = sayi2; zil.classList.toggle('var', !!sayi2);
  zil.title = sayi2 ? `${sayi2} bildirim · açmak için tıklayın` : 'Bildirim yok';
  const otoYazi = ([k, ik]) => `${ik} ${k === 'odeme' ? oto[k].length + ' ödeme yaklaşıyor' : k === 'tahsilat' ? oto[k].length + ' tahsilat yaklaşıyor' : k === 'limit' ? oto[k].length + ' müşteri borç limitini aştı' : oto[k].length + ' müşterinin vadesi geçti'}`;
  const ogeler = [...vakti.map(h => `${h.cari_id ? '👤' : '🏦'} ${h.tarih < bugun() ? '⚠ ' : ''}${esc(h.baslik)}${h.cari_unvan ? ' — ' + esc(h.cari_unvan) : ''}`),
    ...sozler.map(g => `📞 ${sozGun(g) < 0 ? '⚠ ' : ''}${esc(sozYazi(g))}`), ...otoVar.map(otoYazi)];
  kutu.innerHTML = ogeler.length ? `<div class="kayan"><span>${ogeler.join('   •   ')}</span></div><button type="button" class="alarm-ac kucuk" data-ikonlu>Hepsini aç</button>`
    : '<span class="alarm-bos">Bekleyen bildirim yok.</span>';
  kutu.onclick = () => { if (!ogeler.length) return; alarmPenceresi(vakti, oto, otoVar, otoYazi, sozler); };
  const ic = $('.kayan span', kutu); if (ic) ic.style.animationDuration = Math.min(60, Math.max(10, ogeler.join('').length / 6)) + 's';
}
const ALARM_ARA = 30 * 60 * 1000;
let ALARM_SURE = null;
/* Bildirim gidince de unutulmasın: sol menüde Hatırlatmalar'ın yanında sayı */
function alarmRozet(n) {
  const a = $('[data-m="hatirlatmalar"]'); if (!a) return;
  let r = $('.menu-rozet', a); if (!n) { if (r) r.remove(); return; }
  if (!r) { a.insertAdjacentHTML('beforeend', '<span class="menu-rozet"></span>'); r = $('.menu-rozet', a); }
  r.textContent = n;
}
function alarmPenceresi(vakti, oto, otoVar = [], otoYazi = () => '', sozler = []) {
  const satirH = h => `<div class="alarm-satir" data-h="${h.id}">
        <div><b>${esc(h.baslik)}</b><small>${h.tarih < bugun() ? `<span class="negatif">gecikmiş · ${tarih(h.tarih)}</span>` : 'bugün'}${h.cari_unvan ? ' · ' + esc(h.cari_unvan) : ''}${h.tekrar ? ' · ' + (TEKRARLAR.find(t => t[0] === h.tekrar) || [])[1] : ''}</small>
          ${h.aciklama ? `<small class="soluk">${esc(h.aciklama)}</small>` : ''}</div>
        <div class="alarm-dugmeler">${h.cari_id ? `<button class="kucuk" data-h-git="${h.cari_id}">Cariye git</button>` : ''}
          <button class="kucuk" data-h-duzenle="${h.id}">Düzenle</button><button class="kucuk tehlike" data-h-sil="${h.id}">Sil</button>
          <button class="kucuk" data-h-ertele="${h.id}">Yarın hatırlat</button><button class="kucuk t-yesil" data-h-tamam="${h.id}">${h.tekrar ? 'Tamam, sonrakine geç' : 'Tamamla'}</button></div></div>`;
  const genel = vakti.filter(h => !h.cari_id), cariH = vakti.filter(h => h.cari_id);
  const bolum = (ad, l) => l.length ? `<h3 class="alarm-baslik">${ad}</h3>${l.map(satirH).join('')}` : '';
  const m = modalAc({
    baslik: 'Hatırlatmalar ve uyarılar',
    govde: `<div class="alarm-liste">${bolum('🏦 Hatırlatmalar', [...genel, ...cariH])}
      ${sozler.length ? `<h3 class="alarm-baslik">📞 Ödeme sözleri (görüşmelerden)</h3>${sozler.map(g => `<div class="alarm-satir soz" data-soz="${g.id}">
        <div><b>${esc(sozYazi(g))}</b><small>Görüşme ${tarih(g.tarih)}: ${esc((g.notu || '').slice(0, 140))}</small><small class="soluk">${sozIpucu(g)}</small></div>
        <div class="alarm-dugmeler"><button class="kucuk" data-h-git="${g.cari_id}">Cariye git</button><button class="kucuk t-yesil" data-soz-geldi="${g.id}">Ödeme geldi</button>
          <button class="kucuk" data-soz-kapat="${g.id}">Sözü kapat</button></div></div>`).join('')}` : ''}
      ${otoVar.length ? `<h3 class="alarm-baslik">📅 Otomatik uyarılar</h3>${otoVar.map(t => `<div class="alarm-satir oto" data-oto="${t[0]}"><div><b>${otoYazi(t)}</b><small class="soluk">${t[3]}</small></div>
        <div class="alarm-dugmeler"><button class="kucuk" data-oto-ac="${t[0]}">Listeyi aç</button><button class="kucuk" data-oto-gizle="${t[0]}">Bugün gösterme</button></div></div>`).join('')}` : ''}</div>`,
    dugmeler: [{ metin: 'Tüm hatırlatmalar', tikla: k => { k(); location.hash = '#/hatirlatmalar'; } }, { metin: 'Kapat', tikla: k => k() }],
  });
  const bosMu = () => !$('[data-h], [data-oto], [data-soz]', m.arka);
  [['geldi', 'sozGeldi'], ['kapandi', 'sozKapat']].forEach(([durum, anahtar]) => $$(`[data-soz-${durum === 'geldi' ? 'geldi' : 'kapat'}]`, m.arka).forEach(b => b.onclick = async () => {
    const g = sozler.find(x => x.id === +b.dataset[anahtar]); await sozKapat(g, durum);
    $(`[data-soz="${g.id}"]`, m.arka).remove(); alarmGuncelle(); if (bosMu()) m.kapat(); yenile();
  }));
  const bitti = (id, mesaj) => { const s2 = $(`[data-h="${id}"]`, m.arka); if (s2) s2.remove(); bildir(mesaj); alarmGuncelle(); if (bosMu()) m.kapat(); };
  $$('[data-h-tamam]', m.arka).forEach(b => b.onclick = async () => { await dene(() => PUT('hatirlatmalar/' + b.dataset.hTamam, { tamamlandi: 1 })); bitti(b.dataset.hTamam, 'Tamamlandı.'); });
  $$('[data-h-ertele]', m.arka).forEach(b => b.onclick = async () => { await dene(() => PUT('hatirlatmalar/' + b.dataset.hErtele, { tarih: gunEkle(bugun(), 1) })); bitti(b.dataset.hErtele, 'Yarın yeniden hatırlatılacak.'); });
  $$('[data-h-git]', m.arka).forEach(b => b.onclick = () => { m.kapat(); location.hash = '#/cari/' + b.dataset.hGit; });
  $$('[data-h-duzenle]', m.arka).forEach(b => b.onclick = async () => {
    const h = vakti.find(x => x.id === +b.dataset.hDuzenle); m.kapat();
    if (await hatirlatmaFormu(h)) { alarmGuncelle(); yenile(); }
  });
  $$('[data-h-sil]', m.arka).forEach(b => b.onclick = async () => {
    const h = vakti.find(x => x.id === +b.dataset.hSil);
    if (!(await eminMisin(`"${h.baslik}" hatırlatması silinsin mi?\n\nSilinen hatırlatma Hatırlatmalar → Geçmiş bölümünde görünmeye devam eder.`, { evet: 'Evet, sil' }))) return;
    await dene(() => DEL('hatirlatmalar/' + h.id)); bitti(h.id, 'Hatırlatma silindi.'); yenile();
  });
  $$('[data-oto-ac]', m.arka).forEach(b => b.onclick = () => { m.kapat(); location.hash = '#/hatirlatmalar?g=otomatik#' + b.dataset.otoAc; });
  $$('[data-oto-gizle]', m.arka).forEach(b => b.onclick = () => { uyariGizle(b.dataset.otoGizle); $(`[data-oto="${b.dataset.otoGizle}"]`, m.arka).remove();
    bildir('Bu uyarı yarın yeniden gösterilecek.'); alarmGuncelle(); if (bosMu()) m.kapat(); });
}
setInterval(alarmGuncelle, 5 * 60 * 1000);

async function yonlendir() {
  const [yol, q] = hashParcala();
  const efekt = GECIS_EFEKTLERI[localStorage.getItem('sayfa_gecisi')] ? localStorage.getItem('sayfa_gecisi') : 'yumusak';
  const yeniSayfa = ONCEKI_YOL && ONCEKI_YOL !== yol;  // aynı sayfanın yenilenmesinde büyük animasyon yok
  if (yeniSayfa && GECIS_EFEKTLERI[efekt].cik) eskiSayfaUcur(efekt);
  ONCEKI_YOL = yol;
  // Başka bir sayfaya / cariye geçilince tam ekran ekstre unutulur; yeni cari ilk haliyle açılır
  if (sessionStorage.getItem('ekstre_tam') && yol !== '/cari/' + sessionStorage.getItem('ekstre_tam')) sessionStorage.removeItem('ekstre_tam');
  for (const [rx, menu, fn] of ROTALAR) {
    const m = yol.match(rx);
    if (!m) continue;
    let mm = menu;
    document.body.dataset.yol = yol.split('/')[1] || 'panel'; delete document.body.dataset.bt;
    if (sayfaYasak(yol, q)) { icerik().innerHTML = '<div class="kart"><h2>Bu bölüm size kapalı</h2><p>Yetkiniz yok. Gerekiyorsa yöneticinize sorun.</p><a href="#/">Ana sayfaya dön</a></div>'; return; }
    if (!mm && m[1] && isNaN(m[1])) mm = grupTur(m[1]);
    menuIsaretle(mm);
    // Aynı sayfa içinde kalınıyorsa (ör. carinin belge sekmesi, ekstre tarihi) kaydırma yeri korunur, ekran en üste zıplamaz
    const ayniSayfa = !yeniSayfa && ONCEKI_TAM_YOL === yol, eskiKaydirma = icerik().scrollTop;
    ONCEKI_TAM_YOL = yol;
    if (!ayniSayfa) {
      icerik().classList.remove('cari-modu');  // cari rengi yalnız cari ve o carinin belgelerinde
      acikCariMenu(false);
      icerik().innerHTML = '<div class="bos">Yükleniyor…</div>';
    }
    try { await fn(...m.slice(1), q); } catch (e) {
      icerik().innerHTML = /bulunamadı/.test(e.message) ? `<div class="kart"><h2>Bu kayıt artık yok</h2><p>Kayıt sonradan silinmiş olabilir. Silinen fatura, fiş ve para kayıtları <b>Silinenler</b>de durur; oradan açıp geri alabilirsiniz.</p>
        <div class="islemler" style="justify-content:flex-start"><a class="btn ana" href="#/silinenler">Silinenler</a><a class="btn" href="#/">Ana sayfa</a></div></div>`
        : `<div class="kart"><h2>Bir sorun oldu</h2><p>${esc(e.message)}</p><a href="#/">Ana sayfaya dön</a></div>`;
      console.error(e);
    }
    ikonla();  // yeni sayfadaki düğmelere ikon ve renk
    if (ayniSayfa) { icerik().scrollTop = eskiKaydirma; alarmGuncelle(); return; }
    icerik().scrollTop = 0;
    // Sayfa geçişi: yeni ekran hafifçe kayıp zıplayarak gelir; kartlar sırayla belirir
    const ic = icerik(); ic.classList.remove(...[...ic.classList].filter(c => c.startsWith('gir-') || c.startsWith('sayfa-'))); void ic.offsetWidth;
    if (efekt !== 'yok') ic.classList.add(yeniSayfa ? 'gir-' + efekt : 'sayfa-gir');
    alarmGuncelle();
    $$(':scope > .kart, :scope > .izgara > *, :scope > .izgara-2 > *, :scope > .panel-duzen > *, :scope > .tablo-kutu', ic).slice(0, 12)
      .forEach((el, n) => { el.style.animationDelay = (0.04 + n * 0.035) + 's'; el.classList.add('kart-gir'); });
    return;
  }
  location.hash = '#/';
}
function yenile() { yonlendir(); }

/* --- Açık cari: cariden bir belgeye gidince bağlam kopmasın ---
   Son girilen cari sol menünün üstünde kısayol olarak durur; tıklayınca aynı cari görünümüne (sekme, tarih) döner. */
function acikCari() { try { return JSON.parse(sessionStorage.getItem('acik_cari') || 'null'); } catch (e) { return null; } }
function acikCariAyarla(c, aktif) { sessionStorage.setItem('acik_cari', JSON.stringify(c)); acikCariMenu(aktif); }
function acikCariMenu(aktif) {
  const k = $('#acik-cari'); if (!k) return;
  const c = acikCari();
  if (!c) { k.innerHTML = ''; return; }
  k.innerHTML = `<a href="#${esc(c.adres)}" class="acik-cari ${aktif ? 'aktif' : ''}" title="Açık cariye dön: ${esc(c.unvan)}">
    ${ikonSvg('kisiler')}<span><small>Açık cari</small>${esc(c.unvan)}</span><b data-kapat title="Kapat">×</b></a>`;
  $('[data-kapat]', k).onclick = e => { e.preventDefault(); e.stopPropagation(); sessionStorage.removeItem('acik_cari'); acikCariMenu(); if (/^(#\/?)?$/.test(location.hash)) yenile(); };
}

// ------------------------------------------------------------------ Ana sayfa
/* Ana sayfa: uygulama ikonu gibi (yuvarlak köşeli, parlak, 3 boyutlu) ikonlar ve renkli özet kutuları */
const UYG_OZEL = {
  whatsapp: '<path d="M20.5 11.6a8.5 8.5 0 0 1-12.6 7.4L3.5 20.5l1.5-4.3A8.5 8.5 0 1 1 20.5 11.6Z"/><path d="M8.7 8.1c.3-.6.6-.7 1-.6.3 0 .5.2.6.5l.6 1.4c.1.3 0 .5-.2.7l-.5.6c.6 1.2 1.6 2.2 2.8 2.7l.6-.6c.2-.2.5-.3.7-.2l1.4.6c.4.2.5.4.5.8-.1.9-.9 1.6-1.9 1.6-3.1-.2-6.1-3.2-6.2-6.2 0-.5.2-.9.6-1.3Z" fill="currentColor" stroke="none"/>',
  cep: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  istel: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/>',
  konum: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
  yetkili: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  vergi: '<path d="M4 21V9l8-6 8 6v12"/><path d="M9 21v-6h6v6"/><path d="M2 21h20"/>',
  mektup: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  kasa: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v10a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2Z"/><circle cx="16.5" cy="14" r="1.3"/>',
  kamyon: '<path d="M2 6h11v10H2z"/><path d="M13 9h4l4 4v3h-8"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17" cy="17.5" r="2"/>',
  teklif: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="m9 15 2 2 4-5"/>',
  atac: '<path d="m21 11-8.6 8.6a5 5 0 0 1-7-7L13.5 4.4a3.3 3.3 0 0 1 4.7 4.7L10 17.2a1.7 1.7 0 0 1-2.4-2.4L15 7.5"/>',
};
/* Ana sayfa kısayol çubuğu (2026-12-11): en çok kullanılanlar çubukta, kalanlar "Diğer" menüsünde.
   Sıra ve yer (çubuk / Diğer) kullanıcıya göre bu tarayıcıda saklanır; Ayarlar → Kısayollar ya da "Kısayolları düzenle". */
const KISAYOLLAR = [
  { k: 'satis', ad: 'Satış faturası', ikon: 'fatura', renk: 'mavi', git: '#/belge/yeni/satis_fatura', y: () => Y('satis', 2) },
  { k: 'tahsilat', ad: 'Tahsilat', ikon: 'tahsilat', renk: 'yesil', f: 'tahsilat', y: () => Y('tahsilat', 2) },
  { k: 'teklif', ad: 'Teklif', ikon: 'teklif', renk: 'turuncu', git: '#/belge/yeni/teklif', y: () => Y('satis', 2) },
  { k: 'alis', ad: 'Alış faturası', ikon: 'kamyon', renk: 'turkuaz', git: '#/belge/yeni/alis_fatura', y: () => Y('alis', 2) },
  { k: 'perakende', ad: 'Perakende', ikon: 'fis', renk: 'turkuaz', git: '#/belge/yeni/perakende_fatura', y: () => Y('satis', 2) },
  { k: 'odeme', ad: 'Ödeme', ikon: 'odeme', renk: 'pembe', f: 'odeme', y: () => Y('odeme', 2) },
  { k: 'gider', ad: 'Gider', ikon: 'fis', renk: 'kirmizi', f: 'gider', y: () => Y('odeme', 2) },
  { k: 'hatirlatma', ad: 'Hatırlatma', ikon: 'takvim', renk: 'mor', f: 'hatirlatma', y: () => yoneticiMi() || cariYazar() || Y('stok', 2) },
  { k: 'stok', ad: 'Stok / sayım', ikon: 'stok', renk: 'mor', f: 'stok', y: () => Y('stok', 2) },
  { k: 'teslim', ad: 'Teslim bekleyen', ikon: 'kamyon', renk: 'mavi', git: '#/belgeler/siparis?g=bekleyen&t=hepsi', y: () => MENU_YETKI.siparisler() },
];
const KS_CUBUK = ['satis', 'tahsilat', 'teklif', 'alis'], KS_EN_COK = 6;
const ksAnahtar = () => 'bd_kisayol_' + (BEN && BEN.id != null ? BEN.id : 'x');
function ksDuzen() {  // [{ k, c }]: c = çubukta
  let l = []; try { l = JSON.parse(localStorage.getItem(ksAnahtar())) || []; } catch { l = []; }
  l = Array.isArray(l) ? l.filter(x => x && KISAYOLLAR.some(s => s.k === x.k)) : [];
  if (!l.length) return [...KS_CUBUK.map(k => ({ k, c: true })), ...KISAYOLLAR.filter(s => !KS_CUBUK.includes(s.k)).map(s => ({ k: s.k, c: false }))];
  KISAYOLLAR.forEach(s => { if (!l.some(x => x.k === s.k)) l.push({ k: s.k, c: false }); });
  return l;
}
function ksKaydet(l) { try { localStorage.setItem(ksAnahtar(), JSON.stringify(l)); } catch { /* sessiz */ } }
const KS_DIGER_IKON = '<span class="uyg-ikon ui-gri"><svg class="ikon" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/></svg></span>';
function kisayolCubugu() {
  const l = ksDuzen().map(x => ({ ...KISAYOLLAR.find(s => s.k === x.k), c: x.c })).filter(s => s.y());
  const kutu = s => s.git ? `<a class="uyg" href="${s.git}" data-ks="${s.k}">${uygIkon(s.ikon, s.renk)}<span>${s.ad}</span></a>`
    : `<div class="uyg" role="button" tabindex="0" data-ks="${s.k}">${uygIkon(s.ikon, s.renk)}<span>${s.ad}</span></div>`;
  const satir = s => s.git ? `<a class="ks-mi" href="${s.git}" data-ks="${s.k}">${uygIkon(s.ikon, s.renk, true)}${s.ad}</a>`
    : `<button type="button" class="ks-mi" data-ikonlu data-ks="${s.k}">${uygIkon(s.ikon, s.renk, true)}${s.ad}</button>`;
  const diger = l.filter(s => !s.c);
  return `<div class="uyg-sira ks-cubuk">${l.filter(s => s.c).map(kutu).join('')}
    <div class="uyg ks-diger" role="button" tabindex="0" aria-haspopup="true" aria-expanded="false">${KS_DIGER_IKON}<span>Diğer</span>
      <div class="ks-menu" hidden>${diger.map(satir).join('')}${diger.length ? '<hr>' : ''}<button type="button" class="ks-mi ks-duzen" data-ikonlu>⚙ Kısayolları düzenle</button></div></div></div>`;
}
async function ksCalistir(k) {
  const s = KISAYOLLAR.find(x => x.k === k); if (!s || s.git) return;
  if (['tahsilat', 'odeme', 'gider'].includes(s.f)) { if (await hareketFormu(s.f)) { bildir('Kaydedildi.'); yenile(); } }
  else if (s.f === 'hatirlatma') { if (await hatirlatmaFormu()) { bildir('Hatırlatma eklendi.'); yenile(); } }
  else if (s.f === 'stok') { if (await stokFormu()) { bildir('Stok güncellendi.'); yenile(); } }
}
function kisayolBagla() {
  const d = $('.ks-diger'), m = d && $('.ks-menu', d);
  const dis = e => { if (d && !d.contains(e.target)) kapat(); };
  const kapat = () => { if (!m) return; m.hidden = true; d.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', dis); };
  $$('.ks-cubuk [data-ks]').forEach(e => {
    if (e.tagName === 'A') { e.addEventListener('click', kapat); return; }
    e.onclick = ev => { ev.stopPropagation(); kapat(); ksCalistir(e.dataset.ks); };
    e.onkeydown = x => { if (x.key === 'Enter') e.click(); };
  });
  if (!d) return;
  d.onclick = e => { if (e.target.closest('.ks-menu')) return; if (m.hidden) { m.hidden = false; d.setAttribute('aria-expanded', 'true'); document.addEventListener('mousedown', dis); } else kapat(); };
  d.onkeydown = e => { if (e.key === 'Escape') kapat(); else if (e.key === 'Enter' && e.target === d) d.click(); };
  $('.ks-duzen', m).onclick = e => { e.stopPropagation(); kapat(); kisayolDuzenle(); };
}
function ksEditor(kok) {
  let l = ksDuzen(), surukle = null;
  const degis = yeni => { l = yeni; ksKaydet(l); ciz(); };
  const ciz = () => {
    kok.innerHTML = `<p class="soluk" style="margin-top:0">Sürükleyip ya da oklarla sıralayın. Etikete tıklayınca çubuk ↔ Diğer arasında yer değiştirir. Çubukta en fazla ${KS_EN_COK}.</p>
      <div class="ks-liste">${l.map((x, i) => { const s = KISAYOLLAR.find(z => z.k === x.k), yok = !s.y();
        return `<div class="ks-sr${yok ? ' yok' : ''}" draggable="true" data-i="${i}"><span class="ks-tut" aria-hidden="true">⠿</span>${uygIkon(s.ikon, s.renk, true)}<span class="ks-ad">${s.ad}${yok ? ' <small class="soluk">(yetkiniz yok, görünmez)</small>' : ''}</span>
          <button type="button" class="kucuk ks-yer ${x.c ? 'c' : 'd'}" data-ikonlu data-yer="${i}">${x.c ? 'Çubukta' : 'Diğer'}</button>
          <button type="button" class="kucuk" data-ikonlu data-ok="${i},-1" aria-label="Yukarı" ${i ? '' : 'disabled'}>↑</button><button type="button" class="kucuk" data-ikonlu data-ok="${i},1" aria-label="Aşağı" ${i < l.length - 1 ? '' : 'disabled'}>↓</button></div>`; }).join('')}</div>
      <div class="islemler"><button type="button" class="kucuk" data-ikonlu data-ks-sifirla>Varsayılana dön</button></div>`;
    $$('[data-yer]', kok).forEach(b => b.onclick = () => { const i = +b.dataset.yer;
      if (!l[i].c && l.filter(x => x.c).length >= KS_EN_COK) return bildir(`Çubukta en fazla ${KS_EN_COK} kısayol olabilir; önce birini "Diğer"e alın.`, true);
      degis(l.map((x, j) => j === i ? { ...x, c: !x.c } : x)); });
    $$('[data-ok]', kok).forEach(b => b.onclick = () => { const [i, y] = b.dataset.ok.split(',').map(Number), n = [...l]; [n[i], n[i + y]] = [n[i + y], n[i]]; degis(n); });
    $('[data-ks-sifirla]', kok).onclick = () => { try { localStorage.removeItem(ksAnahtar()); } catch { /* sessiz */ } l = ksDuzen(); ciz(); };
    $$('.ks-sr', kok).forEach(r => {
      r.ondragstart = e => { surukle = +r.dataset.i; e.dataTransfer.effectAllowed = 'move'; r.classList.add('suruk'); };
      r.ondragend = () => r.classList.remove('suruk');
      r.ondragover = e => { e.preventDefault(); r.classList.add('ust'); };
      r.ondragleave = () => r.classList.remove('ust');
      r.ondrop = e => { e.preventDefault(); const h = +r.dataset.i; if (surukle == null || surukle === h) return ciz(); const n = [...l], [x] = n.splice(surukle, 1); n.splice(h, 0, x); surukle = null; degis(n); };
    });
  };
  ciz();
}
function kisayolDuzenle() {
  const { arka } = modalAc({ baslik: 'Kısayolları düzenle', govde: '<div id="ks_ed"></div>', kapaninca: yenile,
    dugmeler: [{ metin: 'Tamam', sinif: 'ana', tikla: k => { k(); yenile(); } }] });
  ksEditor($('#ks_ed', arka));
}
function uygIkon(ad, renk, kucuk = false) {
  const svg = UYG_OZEL[ad] ? `<svg class="ikon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${UYG_OZEL[ad]}</svg>` : ikonSvg(ad);
  return `<span class="uyg-ikon ui-${renk}${kucuk ? ' kucuk' : ''}">${svg}</span>`;
}
/* Renkli özet kutusu (Kasa, Gelir/Gider, Krediler, Personel, stok raporu) ve renkli sekme düğmeleri (Raporlar, Silinenler) */
const ozetR = (renk, ikon, ad, deger, alt = '') => `<div class="ozet rk ui-${renk}"><div class="e">${ad}</div><div class="d">${deger}</div>${alt ? `<small>${alt}</small>` : ''}<span class="rk-ikon">${ikonSvg(ikon)}</span></div>`;
const renkSekme = (liste, secili, git) => `<div class="sekmeler renk-sekme">${liste.map(([k, ad, renk, ikon]) => `<a href="${git(k)}" class="ui-${renk} ${k === secili ? 'aktif' : ''}"${k === secili ? ' aria-current="page"' : ''}>${ikonSvg(ikon)}<span>${ad}</span></a>`).join('')}</div>`;
const ozet3 = (renk, ikon, ad, deger, alt, git) => `<a class="ozet3 o3-${renk}" href="${git}">${uygIkon(ikon, renk)}
  <div class="o3-yazi"><small>${ad}</small><b>${deger}</b><em>${alt}</em></div></a>`;

/* Sınırlı yetkide sade ana sayfa */
async function sayfaPanelSade() {
  const [hat, urunler, cariler, tk] = await Promise.all([GET('hatirlatmalar?acik=1').catch(() => []), Y('stok') ? GET('urunler').catch(() => []) : [], Y('fiyat') ? cariListesi().catch(() => []) : [], GET('rapor/takvim?gun=7').catch(() => ({ ogeler: [] }))]);
  const bek = (await Promise.all([['satis', 'satis_siparis'], ['alis', 'alis_siparis']].filter(([a]) => Y(a)).map(([, t]) => GET('rapor/acik-siparisler?tur=' + t).catch(() => [])))).flat();
  const kritik = urunler.filter(u => u.aktif && u.kritik_stok && u.stok <= u.kritik_stok), saat = new Date().getHours(), isler = tk.ogeler.filter(x => x.tur !== 'hatirlatma');
  const kis = (git, ikon, renk, ad) => `<a class="uyg" href="${git}">${uygIkon(ikon, renk)}<span>${ad}</span></a>`, dug = (id, ikon, renk, ad) => `<div class="uyg" id="${id}" role="button" tabindex="0">${uygIkon(ikon, renk)}<span>${ad}</span></div>`;
  icerik().innerHTML = `<div class="karsilama"><img src="/basit-defter-logo.svg" alt="" id="k_logo"><div class="k-yazi"><h1>${saat < 12 ? 'Günaydın' : saat < 18 ? 'İyi günler' : 'İyi akşamlar'} ${esc(BEN.ad)}</h1></div>
      ${kisayolCubugu()}
      ${Y('fiyat') ? '<div class="k-cari"><input id="k_cari_ara" placeholder="Cari ara: ad, telefon…" autocomplete="off"><a class="btn renkli r-turkuaz" href="#/cariler">Cari listesi</a></div>' : ''}</div>
    <div class="izgara-2">
      ${isler.length ? `<div class="kart"><h2>Bu hafta</h2>${isListesi(isler, '')}</div>` : ''}
      <div class="kart"><h2>Teslim bekleyen</h2>${tablo([{ b: 'Sipariş', d: k => `<b>${esc(k.no)}</b>` }, { b: 'Cari', d: k => esc(k.cari_unvan) }, { b: 'Ürün', d: k => esc(k.aciklama) }, { b: 'Kalan', s: 'sag', d: k => `${sayi(k.kalan)} ${esc(k.birim || '')}` }], bek.slice(0, 12), { link: k => '#/belge/' + k.belge_id, bos: 'Teslim bekleyen yok.' })}</div>
      <div class="kart"><h2>Hatırlatmalar</h2>${hat.length ? `<div class="is-liste">${hat.slice(0, 8).map(h => `<div class="is-satir"><span class="is-tarih">${tarih(h.tarih).slice(0, 5)}</span><span class="is-ikon">${ikonSvg('takvim')}</span><span class="is-metin"><b>${esc(h.baslik)}</b><small>${esc(h.cari_unvan || '')}</small></span><button class="kucuk" data-tamam="${h.id}">Tamamla</button></div>`).join('')}</div>` : '<div class="bos">Açık hatırlatma yok.</div>'}</div>
      ${Y('stok') ? `<div class="kart"><h2>Kritik stok</h2>${tablo([{ b: 'Ürün', d: u => esc(u.ad) }, { b: 'Stok', s: 'sag', d: u => `<span class="negatif">${sayi(u.stok)} ${esc(u.birim || '')}</span>` }], kritik.slice(0, 12), { bos: 'Kritik seviyede ürün yok.', link: u => '#/urun/' + u.id })}</div>` : ''}</div>`;
  GET('ayarlar').then(x => { const l = $('#k_logo'); if (l && x.firma_logo) { l.src = logoAdres(x); l.classList.add('firma-logo'); } }).catch(() => {});
  const bag = (id, f) => { const e = $('#' + id); if (e) { e.onclick = f; e.onkeydown = x => { if (x.key === 'Enter') f(); }; } };
  kisayolBagla();
  $$('[data-tamam]').forEach(b => b.onclick = async () => { await dene(() => PUT('hatirlatmalar/' + b.dataset.tamam, { tamamlandi: 1 })); yenile(); });
  $$('[data-git]').forEach(b => b.onclick = () => kisayolaGit(b.dataset.git));
  const ara = $('#k_cari_ara');
  if (ara) { const bul = () => oneriAc(ara, cariler.filter(c => aramaUyar(ara.value, c.unvan, c.telefon)).slice(0, 12).map(c => ({ html: `<b>${esc(c.unvan)}</b>`, sec: () => { location.hash = '#/cari/' + c.id; } })));
    ara.oninput = () => { if (ara.value.trim()) bul(); else oneriKapat(); }; ara.addEventListener('keydown', e => oneriTus(e)); }
  linkleriBagla();
}
async function sayfaPanel() {
  if (!yoneticiMi() && !(tamYetki() && ['satis', 'alis', 'tahsilat', 'odeme'].every(a => Y(a, 2)))) return sayfaPanelSade();
  const ac = acikCari();
  const [o, t, son, cariler, a, hat] = await Promise.all([GET('rapor/ozet'), GET('rapor/takvim?gun=30'), GET('rapor/son-islemler?limit=10'),
    cariListesi(), GET('ayarlar'), GET('hatirlatmalar?acik=1')]);
  const gd = await GET('giris').catch(() => ({})), yd = await GET('yedek/durum').catch(() => null);
  const saat = new Date().getHours();
  const selam = saat < 12 ? 'Günaydın' : saat < 18 ? 'İyi günler' : 'İyi akşamlar';
  const gunAdi = new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const simdi = t.ogeler.filter(x => x.bugun || x.gecikmis), sonra = t.ogeler.filter(x => !x.bugun && !x.gecikmis);
  const gecikmis = simdi.filter(x => x.gecikmis).length;
  const enBuyuk = Math.max(1, ...o.aylik.flatMap(x => [x.satis, x.alis, x.gider]));
  const AYLAR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const aktifHesap = o.hesaplar.filter(h => h.aktif), kasalar = aktifHesap.filter(h => h.tur === 'kasa'), bankalar = aktifHesap.filter(h => h.tur !== 'kasa');
  const kasaTop = kasalar.reduce((x, h) => x + h.bakiye, 0), bankaTop = bankalar.reduce((x, h) => x + h.bakiye, 0);
  const ozetYazi = simdi.length
    ? `Bugün <b>${simdi.length}</b> iş var${gecikmis ? ` (<b class="negatif">${gecikmis} gecikmiş</b>)` : ''}: ${para(t.bugun_giris)} tahsilat, ${para(t.bugun_cikis)} ödeme bekliyor.`
    : 'Bugün için bekleyen ödeme, tahsilat ya da hatırlatma yok.';

  icerik().innerHTML = `
    ${gd.acik && gd.ilk ? '<div class="sifre-hatirlat">🔑 Giriş şifreniz hâlâ <b>1923</b>. <a href="javascript:void 0" onclick="sifreDegistir()">Kendi şifrenizi belirleyin</a></div>' : ''}
    ${yd && yd.uyari ? `<a class="yedek-uyari" href="#/ayarlar?b=yedek">💾 ${!yd.kurulu ? 'Bilgisayar dışında yedeğiniz yok. <b>Yedek yerini seçin</b>' : yd.gun == null ? `Dış yedek henüz alınamadı. <b>${esc(yd.klasor_hata || yd.ep_hata || 'Ayarlara bakın')}</b>` : `<b>${yd.gun} gündür</b> dış yedek alınamadı. ${esc(yd.klasor_hata || yd.ep_hata || '')} <b>Bakın</b>`}</a>` : ''}
    <div class="karsilama">
      <img src="/basit-defter-logo.svg" alt="" id="k_logo">
      <div class="k-yazi"><h1>${selam}</h1>
        <div class="soluk">${esc(a.firma_unvan || '')} · ${esc(gunAdi)}</div>
        <div class="k-ozet">${ozetYazi}</div>${yd && yd.son ? `<a class="k-yedek" href="#/ayarlar?b=yedek">💾 Son yedek: ${yedekZaman(yd.son)}</a>` : ''}</div>
      ${kisayolCubugu()}
      <div class="k-cari">
        <input id="k_cari_ara" placeholder="Cari ara: ad, telefon, vergi no… (Enter ile git)" autocomplete="off">
        <a class="btn renkli r-turkuaz" href="#/cariler">Cari listesi</a>
        <button id="k_yeni_cari">+ Yeni cari</button>
      </div>
    </div>
    <div class="ozet3-sira">
      ${ozet3('yesil', 'kasa', 'Kasa', para(kasaTop), kasalar.length + ' kasa', '#/kasa')}
      ${ozet3('mavi', 'banka', 'Banka', para(bankaTop), bankalar.length ? bankalar.length + ' hesap' : 'hesap tanımlı değil', '#/kasa')}
      ${ozet3('turkuaz', 'kisiler', 'Müşterilerden alacak', para(o.alacak_toplam), cariler.filter(c => c.bakiye > 0.005).length + ' cari', '#/cariler?f=alacak')}
      ${ozet3('kirmizi', 'kamyon', 'Tedarikçilere borç', para(o.borc_toplam), cariler.filter(c => c.bakiye < -0.005).length + ' cari', '#/cariler?f=borc')}
      ${ozet3('mor', 'grafik', 'Bu ay satış', para(o.ay_satis), 'KDV hariç, iade düşülmüş · tahsilat ' + para(o.ay_tahsilat), '#/belgeler/fatura')}
      ${ozet3('turuncu', 'stok', 'Teslimi bekleyen sipariş', o.acik_siparis, o.bekleyen_teklif + ' teklif bekliyor', '#/belgeler/siparis?g=bekleyen')}
    </div>
    <div class="panel-duzen">
      <div class="kart son-kart"><h2>Son işlemler</h2>
        ${son.length ? `<div class="son-liste">${son.map(s => `<div class="son-satir" data-git="${esc(s.git)}" title="${esc([s.tur, s.aciklama].filter(Boolean).join(' · '))} — açmak için tıklayın">
            <span class="son-tarih">${zaman(s.zaman).slice(0, 5)}</span>
            <span class="son-unvan">${esc(s.cari || s.aciklama || s.tur)}</span>
            <span class="son-tutar">${s.tutar != null ? para(s.tutar) : ''}</span></div>`).join('')}</div>` : '<div class="bos">Henüz işlem yok.</div>'}</div>
    <div class="izgara-2">
      <div class="kart"><h2>Bugün vadesi gelenler ${simdi.length ? `<span class="sayi-rozet">${simdi.length}</span>` : ''}</h2>
        <div class="kart-alt">Bugün tahsil edilecek / ödenecek çek, senet, fatura ve hatırlatmalar
          <span>Gelecek para <b class="pozitif">${para(t.bugun_giris)}</b> · Çıkacak para <b class="negatif">${para(t.bugun_cikis)}</b></span></div>
        ${isListesi(simdi, 'Bugün vadesi gelen bir şey yok.')}</div>
      <div class="kart"><h2>Önümüzdeki 30 gün</h2>
        <div class="kart-alt">Vadesi yaklaşan çek, senet, fatura ve hatırlatmalar
          <span>Gelecek para <b class="pozitif">${para(t.yaklasan_giris)}</b> · Çıkacak para <b class="negatif">${para(t.yaklasan_cikis)}</b></span></div>
        ${isListesi(sonra, 'Önümüzdeki 30 günde vadesi gelen bir şey yok.')}</div>
      <div class="kart"><h2>Varlıklar / Borçlar</h2>
        <div class="kart-alt">Elimizde ne var, kime ne borcumuz var
          <span>Net durum <b class="${o.varlik_toplam - o.borc_toplam2 < 0 ? 'negatif' : 'pozitif'}">${para(o.varlik_toplam - o.borc_toplam2)}</b></span></div>
        ${(() => { const enb = Math.max(1, ...o.varliklar.map(v => v.tutar), ...o.borclar.map(v => v.tutar));
          const blok = (ad, lst, top, sinif) => `<div class="vb-blok ${sinif}"><div class="vb-bas"><b>${ad}</b><b>${para(top)}</b></div>
            ${lst.map(v => `<a class="vb-satir" href="${v.git}" title="${esc(v.ad)}"><span class="vb-ust"><span>${esc(v.ad.replace(/ \(.*\)$/, ''))}</span><span>${para(v.tutar)}</span></span>
              <span class="vb-cubuk"><i style="width:${Math.max(0, Math.min(100, v.tutar / enb * 100))}%"></i></span></a>`).join('')}</div>`;
          return `<div class="vb-izgara">${blok('Varlıklar', o.varliklar, o.varlik_toplam, 'vb-var')}${blok('Borçlar', o.borclar, o.borc_toplam2, 'vb-borc')}</div>`; })()}</div>
      <div class="kart"><h2>Vadesi geçen alacaklar ${o.vadesi_gecen_sayi ? `<span class="sayi-rozet">${o.vadesi_gecen_sayi}</span>` : ''}</h2>
        <div class="kart-alt">Ödeme günü geçmiş müşteri borçları (tahsilatlar tarih sırasıyla en eski borçtan düşülür)
          <span>Toplam geciken <b class="negatif">${para(o.vadesi_gecen_toplam || 0)}</b></span></div>
        ${(o.vadesi_gecen || []).length ? `<div class="vg-liste">${o.vadesi_gecen.map(v => `<a class="vg-satir" href="#/cari/${v.cari_id}" title="Toplam açık borcu: ${para(v.toplam_acik)}">
            <span class="vg-ad">${esc(v.unvan)}</span><span class="vg-gun ${v.gun > 30 ? 'cok' : ''}">${v.gun} gün</span><b class="negatif">${para(v.tutar)}</b></a>`).join('')}
          ${o.vadesi_gecen_sayi > o.vadesi_gecen.length ? `<a href="#/hatirlatmalar?g=otomatik" style="font-size:13px;padding:4px 2px;display:block">Tümü (${o.vadesi_gecen_sayi} cari) ›</a>` : ''}</div>`
          : '<div class="bos">Vadesi geçmiş alacak yok.</div>'}</div>
      <div class="kart"><h2>Hatırlatmalar <span class="sag-ic"><button class="kucuk" id="h-hatirlatma2">+ Ekle</button> <a class="btn kucuk" href="#/hatirlatmalar">Tümü</a></span></h2>
        ${hat.length ? `<div class="is-liste">${hat.slice(0, 8).map(h => `<div class="is-satir">
            <span class="is-tarih ${h.tarih < bugun() ? 'gecikti' : h.tarih === bugun() ? 'bugun' : ''}">${h.tarih === bugun() ? 'Bugün' : tarih(h.tarih).slice(0, 5)}</span>
            <span class="is-ikon">${ikonSvg('takvim')}</span>
            <span class="is-metin"><b>${esc(h.baslik)}</b><small>${esc([h.cari_unvan, h.aciklama].filter(Boolean).join(' · '))}</small></span>
            <button class="kucuk" data-tamam="${h.id}">Tamamla</button>
            <button class="kucuk" data-git="hatirlatma:${h.id}">Aç</button></div>`).join('')}</div>`
          : '<div class="bos">Açık hatırlatma yok. "+ Ekle" ile not düşebilirsiniz (ör. "Mustafa Bey\'i ara").</div>'}</div>
      <div class="kart"><h2>Müşteriler <span class="sag-ic"><a class="btn kucuk" href="#/cariler">Tümü</a></span></h2>
        <input id="m_ara" placeholder="Müşteri ara: ad, telefon…" style="margin-bottom:10px">
        <div id="m_liste"></div></div>
      <div class="kart"><h2>Kasa ve banka</h2>
        ${tablo([{ b: 'Hesap', d: h => esc(h.ad) }, { b: 'Tür', d: h => HESAP_TUR[h.tur] || h.tur }, { b: 'Bakiye', s: 'sag', d: h => `<b class="${h.bakiye < 0 ? 'negatif' : ''}">${para(h.bakiye)}</b>` }],
          o.hesaplar.filter(h => h.aktif), { link: h => '#/hesap/' + h.id })}</div>
      <div class="kart"><h2>Son 6 ay <span class="sag-ic lejant"><span><i class="renk-satis"></i>Satış</span><span><i class="renk-alis"></i>Alış</span><span><i class="renk-gider"></i>Gider</span></span></h2>
        <div class="grafik">${o.aylik.map(x => `<div class="ay" title="Satış ${para(x.satis)} · Alış ${para(x.alis)} · Gider ${para(x.gider)}">
          <div class="sutunlar"><div class="sutun renk-satis" style="height:${x.satis / enBuyuk * 100}%"></div>
            <div class="sutun renk-alis" style="height:${x.alis / enBuyuk * 100}%"></div>
            <div class="sutun renk-gider" style="height:${x.gider / enBuyuk * 100}%"></div></div><small>${AYLAR[+x.ay.slice(5) - 1]}</small></div>`).join('')}</div></div>
      <div class="kart"><h2>Kritik stok</h2>
        ${tablo([{ b: 'Ürün', d: u => esc(u.ad) }, { b: 'Stok', s: 'sag', d: u => `<span class="negatif">${sayi(u.stok)} ${esc(u.birim || '')}</span>` }, { b: 'Kritik', s: 'sag', d: u => sayi(u.kritik_stok) }],
          o.kritik_stok, { bos: 'Kritik seviyede ürün yok.', link: u => '#/urun/' + u.id })}</div>
    </div></div>`;

  // Müşteri listesi: yazdıkça süzülür
  const musteriler = cariler.filter(c => c.tip !== 'tedarikci');
  const mCiz = () => {
    const q = $('#m_ara').value.trim();
    const f = musteriler.filter(c => aramaUyar(q, c.unvan, c.telefon, c.yetkili));
    const g = q ? f : [...f].sort((x, y) => Math.abs(y.bakiye) - Math.abs(x.bakiye) || trSirala(x.unvan, y.unvan));
    $('#m_liste').innerHTML = tablo([
      { b: 'Müşteri', d: c => `<b>${esc(c.unvan)}</b>${c.telefon ? `<br><small class="soluk">${esc(c.telefon)}</small>` : ''}` },
      { b: 'Bakiye', s: 'sag', d: c => bakiyeHtml(c.bakiye) },
    ], g.slice(0, 8), { link: c => '#/cari/' + c.id, bos: 'Müşteri bulunamadı.' }) + (g.length > 8 ? `<div class="soluk" style="margin-top:6px;font-size:13px">${g.length - 8} müşteri daha… <a href="#/cariler">Tümünü gör</a></div>` : '');
    linkleriBagla($('#m_liste'));
  };
  $('#m_ara').addEventListener('input', mCiz);
  mCiz();

  // Ana sayfadaki cari arama: yazdıkça liste açılır, Enter ya da tıklama cariye götürür
  const kAra = $('#k_cari_ara');
  const kListe = () => {
    const kel = trKucuk(kAra.value).split(/\s+/).filter(Boolean);
    if (!kel.length) return oneriKapat();
    const f = cariler.filter(c => aramaUyar(kAra.value, c.unvan, c.telefon, c.vergi_no, c.yetkili)).sort((x, y) => aramaOnce(kAra.value, x.unvan) - aramaOnce(kAra.value, y.unvan)).slice(0, 12);
    oneriAc(kAra, f.length ? f.map(c => ({
      html: `<b>${esc(c.unvan)}</b><span>${esc(c.telefon || '')}</span><span>${CARI_TIP[c.tip] || ''}</span><span>${para(Math.abs(c.bakiye))}${Math.abs(c.bakiye) < 0.005 ? '' : c.bakiye > 0 ? ' (B)' : ' (A)'}</span>`,
      sec: () => { location.hash = '#/cari/' + c.id; },
    })) : [{ html: '<span class="soluk">Eşleşen cari yok — "+ Yeni cari" ile ekleyebilirsiniz</span>', sec: () => {} }]);
  };
  kAra.addEventListener('input', kListe);
  kAra.addEventListener('keydown', e => oneriTus(e));
  kAra.addEventListener('blur', () => setTimeout(() => { if (ONERI.input === kAra) oneriKapat(); }, 150));
  // Ana sayfa kartları: her biri kendi renginde çerçeve ve başlık ikonu alır
  const PK = [['lacivert', 'liste'], ['turuncu', 'takvim'], ['mavi', 'takvim'], ['lacivert', 'grafik'], ['kirmizi', 'kisiler'], ['turuncu', 'takvim'], ['turkuaz', 'kisiler'], ['yesil', 'kasa'], ['mor', 'grafik'], ['sari', 'stok']];
  $$('.panel-duzen .kart').forEach((k, n) => { const [renk, ik] = PK[n] || PK[0]; k.classList.add('pk', 'pk-' + renk);
    const h = $('h2', k); if (h) h.insertAdjacentHTML('afterbegin', uygIkon(ik, renk, true)); });
  GET('ayarlar').then(x => { const l = $('#k_logo'); if (l && x.firma_logo) { l.src = logoAdres(x); l.classList.add('firma-logo'); } }).catch(() => {});
  $('#k_yeni_cari').onclick = async () => { const c = await cariFormu({ unvan: kAra.value.trim() }); if (c && c.id) location.hash = '#/cari/' + c.id; };
  setTimeout(() => kAra.focus(), 50);
  $$('#h-hatirlatma2').forEach(s => s.onclick = async () => { if (await hatirlatmaFormu()) { bildir('Hatırlatma eklendi.'); yenile(); } });
  kisayolBagla();
  $$('[data-tamam]').forEach(b => b.onclick = async () => { await dene(() => PUT('hatirlatmalar/' + b.dataset.tamam, { tamamlandi: 1 })); bildir('Tamamlandı.'); yenile(); });
  $$('[data-git]').forEach(b => b.onclick = () => kisayolaGit(b.dataset.git));
  linkleriBagla();
}

/* "Bugün" / "Yaklaşan" listesi */
function isListesi(ogeler, bos) {
  if (!ogeler.length) return `<div class="bos">${esc(bos)}</div>`;
  const ikon = { cek: 'cek', fatura: 'fatura', hatirlatma: 'takvim', kredi: 'banka', maas: 'kisiler' };
  return `<div class="is-liste">${ogeler.slice(0, 12).map(x => `<div class="is-satir">
      <span class="is-tarih ${x.gecikmis ? 'gecikti' : x.bugun ? 'bugun' : ''}">${x.bugun ? 'Bugün' : tarih(x.tarih).slice(0, 5)}${x.gecikmis ? '<small>gecikti</small>' : ''}</span>
      <span class="is-ikon">${ikonSvg(ikon[x.tur] || 'takvim')}</span>
      <span class="is-metin" title="${esc([x.cari_unvan, x.baslik, x.detay].filter(Boolean).join(' · '))}"><b>${esc(x.cari_unvan || x.baslik)}</b><small>${esc([x.cari_unvan ? x.baslik : '', x.detay].filter(Boolean).join(' · '))}</small></span>
      <span class="is-tutar ${x.yon === 'giris' ? 'pozitif' : x.yon === 'cikis' ? 'negatif' : ''}">${x.tutar != null ? (x.yon === 'cikis' ? '−' : '+') + para(x.tutar) : ''}</span>
      <button class="kucuk" data-git="${esc(x.git)}">Git</button></div>`).join('')}
    ${ogeler.length > 12 ? `<div class="soluk" style="font-size:13px;padding:6px 2px">… ve ${ogeler.length - 12} kayıt daha</div>` : ''}</div>`;
}

/* Kısayollar: "#/..." adres, "hareket:ID", "fis:ID", "hatirlatma:ID" */
async function kisayolaGit(g) {
  if (!g) return;
  if (g.startsWith('#')) { location.hash = g; return; }
  const [tur, id] = g.split(':');
  let r = null;
  if (tur === 'hareket') r = await hareketDuzenle(await GET('hareketler/' + id));
  else if (tur === 'fis') r = await cariFisFormu(null, await GET('cari_fisler/' + id));
  else if (tur === 'hatirlatma') r = await hatirlatmaFormu(await GET('hatirlatmalar/' + id));
  if (r) yenile();
}

/* --- Hatırlatmalar --- */
const TEKRARLAR = [['', 'Bir kez'], ['gun', 'Her gün'], ['hafta', 'Her hafta'], ['ay', 'Her ay'], ['yil', 'Her yıl']];
async function hatirlatmaFormu(h = {}, { cariSabit = false } = {}) {
  const cariler = await cariListesi();
  // İki tür hatırlatma: cariye ait olan (yalnız carinin sayfasından eklenir) ve bizim işlerimiz (genel, cari yok)
  const cari = h.cari_id ? cariler.find(c => String(c.id) === String(h.cari_id)) : null;
  return formModal({
    baslik: (h.id ? 'Hatırlatmayı düzenle' : 'Yeni hatırlatma') + (cari ? ' · ' + cari.unvan : ' · Bizim işler'),
    alanlar: [
      { ad: 'baslik', etiket: 'Ne hatırlatılsın?', zorunlu: true, tam: true,
        ipucu: cari ? 'Örn: Ödemeyi sor, teklif fiyatlarını güncelle' : 'Örn: Bankaya gidilecek, SGK ödemesi, kredi taksiti' },
      { ad: 'tarih', etiket: 'İlk hatırlatma tarihi', tip: 'date', zorunlu: true },
      { ad: 'tekrar', etiket: 'Ne sıklıkla hatırlatayım?', tip: 'select', secenekler: TEKRARLAR },
      { ad: 'aciklama', etiket: 'Not', tip: 'textarea', tam: true },
      ...(h.id ? [{ ad: 'tamamlandi', etiket: 'Tamamlandı', tip: 'checkbox', tam: true }] : []),
    ],
    bilgi: 'Tarihi gelince sağ üstte kırmızı bir bildirim çıkar. Tekrarlayan hatırlatma "Tamamla" deyince bir sonraki tarihe geçer.'
      + (cari ? '' : ' Kredi taksiti gibi düzenli ödemeler için "Her ay" seçin.'),
    degerler: { tarih: bugun(), tekrar: '', ...h },
    kaydet: d => { d.cari_id = cari ? cari.id : null; return h.id ? PUT('hatirlatmalar/' + h.id, d) : POST('hatirlatmalar', d); },
    sil: h.id ? () => DEL('hatirlatmalar/' + h.id) : null,
    hazirla: h.id ? async el => {
      const g = await GET('hatirlatma-gecmis?hid=' + h.id).catch(() => []);
      if (g.length) $('.govde', el).insertAdjacentHTML('beforeend', `<details class="hat-iz"><summary>🕘 Değişiklik geçmişi (${g.length})</summary>${hatGecmisListe(g, false)}</details>`);
    } : null,
  });
}
/* Hatırlatmanın ayak izi: ne zaman eklendi, neyi nasıl değiştirdik, ne zaman silindi */
function hatDeger(k, v) {
  if (v == null || v === '') return '<i class="soluk">boş</i>';
  if (k === 'tarih') return tarih(v);
  if (k === 'tekrar') return esc((TEKRARLAR.find(t => t[0] === v) || [, v])[1]);
  if (k === 'tamamlandi') return +v ? 'Tamamlandı' : 'Açık';
  return esc(String(v));
}
function hatGecmisListe(g, baslikli = true) {
  const IS = { ekle: ['➕', 'Eklendi', 'yesil'], guncelle: ['✏️', 'Değiştirildi', 'mavi'], sil: ['🗑', 'Silindi', 'kirmizi'] };
  return `<div class="hat-iz-liste">${g.map(x => { const [ik, ad, renk] = IS[x.islem] || ['•', x.islem, ''];
    const ayrinti = x.islem === 'guncelle'
      ? x.degisen.map(d => d.k === 'tamamlandi' ? `<span>${+d.yeni ? '✔ Tamamlandı olarak işaretlendi' : '↺ Yeniden açıldı'}</span>`
        : `<span><b>${esc(d.alan)}:</b> <s>${hatDeger(d.k, d.eski)}</s> → ${hatDeger(d.k, d.yeni)}</span>`).join('')
      : x.degisen.filter(d => d.k !== 'baslik' && d.k !== 'tamamlandi').map(d => `<span><b>${esc(d.alan)}:</b> ${hatDeger(d.k, d.deger)}</span>`).join('');
    return `<div class="hiz-satir hiz-${renk}"><span class="hiz-ikon">${ik}</span><div>
      <div><b>${ad}</b> <small class="soluk">· ${zaman(x.zaman)}</small>${baslikli ? ` · ${esc(x.baslik || '')}${x.cari_unvan ? ` <small class="soluk">(${esc(x.cari_unvan)})</small>` : ''}` : ''}</div>
      ${ayrinti ? `<div class="hiz-ayrinti">${ayrinti}</div>` : ''}</div></div>`; }).join('') || '<p class="soluk">Kayıt yok.</p>'}</div>`;
}
/* --- Cari görüşmeleri: telefonda / yüz yüze ne konuşuldu. Ödeme sözü verdiyse tarihiyle yazılır;
   program bir gün önce, o gün ve ödeme gelmediyse sonraki günlerde genel hatırlatıcıdan haber verir. --- */
const GOR_KANAL = [['telefon', '📞 Telefon'], ['yuzyuze', '🤝 Yüz yüze'], ['whatsapp', '💬 WhatsApp'], ['diger', 'Diğer']];
const gorKanal = k => (GOR_KANAL.find(x => x[0] === k) || GOR_KANAL[0])[1];
async function gorusmeFormu(c, g = {}) {
  return formModal({
    baslik: (g.id ? 'Görüşmeyi düzenle' : 'Görüşme kaydet') + ' · ' + c.unvan,
    alanlar: [
      { ad: 'tarih', etiket: 'Görüşme tarihi', tip: 'date', zorunlu: true },
      { ad: 'kanal', etiket: 'Nasıl görüşüldü?', tip: 'select', secenekler: GOR_KANAL },
      { ad: 'notu', etiket: 'Ne konuşuldu?', tip: 'textarea', zorunlu: true, tam: true, ipucu: 'Örn: Aradım, ay sonunda ödeme yapacağını söyledi.' },
      { ad: 'soz_tarihi', etiket: 'Ödeme sözü verdi mi? Hangi gün ödeyecek?', tip: 'date' },
      { ad: 'soz_tutar', etiket: 'Söz verdiği tutar (isteğe bağlı)', tip: 'para' },
      ...(g.id && g.soz_tarihi ? [{ ad: 'soz_durum', etiket: 'Ödeme sözünün durumu', tip: 'select', secenekler: [['', 'Bekleniyor'], ['geldi', 'Ödeme geldi'], ['kapandi', 'Kapatıldı (takip etme)']], tam: true }] : []),
    ],
    bilgi: 'Ödeme sözü tarihi yazarsanız program <b>bir gün önce</b> ve <b>o gün</b> hatırlatır; ödeme gelmediyse sonraki günlerde de "ödeme gelmedi, kontrol et" diye uyarır.',
    degerler: { tarih: bugun(), kanal: 'telefon', ...g, soz_tutar: g.soz_tutar || '', soz_durum: g.soz_durum || '' },
    kaydet: d => { d.cari_id = c.id; d.soz_tutar = d.soz_tutar || null; if (!d.soz_tarihi) d.soz_durum = null;
      return g.id ? PUT('gorusmeler/' + g.id, d) : POST('gorusmeler', d); },
    sil: g.id ? () => DEL('gorusmeler/' + g.id) : null,
  });
}
const sozAcik = g => g.soz_tarihi && !g.soz_durum;
const sozGun = g => Math.round((new Date(g.soz_tarihi) - new Date(bugun())) / 864e5);
/* Ödeme sözü cümlesi: "Yarın … ödeme yapacağını söylemişti", "Bugün … ödeme yapacaktı", "… dün ödeme yapacaktı, gelmedi" */
function sozYazi(g, cariAdli = true) { const y = sozYazi0(g, cariAdli); return y[0].toLocaleUpperCase('tr') + y.slice(1); }
function sozYazi0(g, cariAdli) {
  const n = sozGun(g), kim = cariAdli ? (g.cari_unvan || '') + ' ' : '', t = g.soz_tutar > 0 ? para(g.soz_tutar) + ' ' : '';
  if (n > 1) return `${kim}${tarih(g.soz_tarihi)} günü ${t}ödeme yapacağını söyledi`;
  if (n === 1) return `${kim}yarın ${t}ödeme yapacağını söylemişti`;
  if (n === 0) return `${kim}bugün ${t}ödeme yapacaktı`;
  return `${kim}${n === -1 ? 'dün' : tarih(g.soz_tarihi) + ' günü (' + (-n) + ' gün önce)'} ${t}ödeme yapacağını söylemişti — ödeme geldi mi, kontrol et`;
}
const sozIpucu = g => g.sonra_tahsilat > 0 ? `Görüşmeden sonra bu cariden ${para(g.sonra_tahsilat)} tahsilat girilmiş` : 'Görüşmeden sonra bu cariden tahsilat girilmemiş';
async function sozKapat(g, durum) { await dene(() => PUT('gorusmeler/' + g.id, { soz_durum: durum })); bildir(durum === 'geldi' ? 'Ödeme geldi olarak işaretlendi.' : 'Ödeme sözü kapatıldı.'); }
function gorusmeSatir(g, cariAdli = false) {
  const n = g.soz_tarihi ? sozGun(g) : null;
  const soz = !g.soz_tarihi ? '' : g.soz_durum === 'geldi' ? `<span class="gor-soz tamam">✔ Ödeme sözü ${tarih(g.soz_tarihi)} · ödeme geldi</span>`
    : g.soz_durum ? `<span class="gor-soz kapali">Ödeme sözü ${tarih(g.soz_tarihi)} · kapatıldı</span>`
    : `<span class="gor-soz ${n < 0 ? 'gecikti' : n <= 1 ? 'yakin' : ''}">💰 Ödeme sözü: <b>${tarih(g.soz_tarihi)}</b>${g.soz_tutar > 0 ? ' · ' + para(g.soz_tutar) : ''}${n < 0 ? ` · ${-n} gün geçti` : n === 0 ? ' · bugün' : n === 1 ? ' · yarın' : ''}</span>
       <small class="soluk">${sozIpucu(g)}</small>`;
  return `<div class="gor-satir ${sozAcik(g) && n < 0 ? 'gecikti' : ''}" data-gor="${g.id}">
    <div class="gor-ust"><b>${tarih(g.tarih)}</b><span>${gorKanal(g.kanal)}</span>${cariAdli ? `<a href="#/cari/${g.cari_id}">👤 ${esc(g.cari_unvan || '')}</a>` : ''}
      <span class="gor-dugmeler">${sozAcik(g) ? `<button class="kucuk t-yesil" data-gor-geldi="${g.id}">Ödeme geldi</button><button class="kucuk" data-gor-kapat="${g.id}">Sözü kapat</button>` : ''}
        <button class="kucuk" data-gor-duzenle="${g.id}">Düzenle</button><button class="kucuk tehlike" data-gor-sil="${g.id}">Sil</button></span></div>
    <div class="gor-not">${esc(g.notu || '').replace(/\n/g, '<br>')}</div>${soz ? `<div class="gor-alt">${soz}</div>` : ''}</div>`;
}
/* Görüşme listesindeki düğmeleri bağlar; her değişiklikten sonra "sonra" çağrılır */
function gorusmeBagla(kok, liste, cariBul, sonra) {
  const bul = id => liste.find(x => x.id === +id);
  $$('[data-gor-geldi]', kok).forEach(b => b.onclick = async () => { await sozKapat(bul(b.dataset.gorGeldi), 'geldi'); sonra(); });
  $$('[data-gor-kapat]', kok).forEach(b => b.onclick = async () => { await sozKapat(bul(b.dataset.gorKapat), 'kapandi'); sonra(); });
  $$('[data-gor-duzenle]', kok).forEach(b => b.onclick = async () => { const g = bul(b.dataset.gorDuzenle); if (await gorusmeFormu(cariBul(g), g)) sonra(); });
  $$('[data-gor-sil]', kok).forEach(b => b.onclick = async () => { const g = bul(b.dataset.gorSil);
    if (!(await eminMisin(`${tarih(g.tarih)} tarihli görüşme kaydı silinsin mi?`, { evet: 'Evet, sil' }))) return; await dene(() => DEL('gorusmeler/' + g.id)); bildir('Görüşme silindi.'); sonra(); });
}
async function gorusmelerPenceresi(c) {
  const gor = await GET('gorusmeler?cari_id=' + c.id);
  let degisti = false;
  const m = modalAc({ baslik: `Görüşmeler · ${c.unvan}`, genis: true,
    govde: `<div class="gor-liste">${gor.map(g => gorusmeSatir(g)).join('') || '<div class="bos">Henüz görüşme kaydı yok. "+ Görüşme kaydet" ile ilk kaydı ekleyin.</div>'}</div>`,
    dugmeler: [{ metin: '+ Görüşme kaydet', sinif: 'ana', tikla: async k => { if (await gorusmeFormu(c)) { k(); alarmGuncelle(); yenile(); gorusmelerPenceresi(c); } } }, { metin: 'Kapat', tikla: k => { k(); if (degisti) yenile(); } }],
    kapaninca: () => { if (degisti) yenile(); } });
  gorusmeBagla(m.arka, gor, () => c, () => { degisti = true; m.kapat(); alarmGuncelle(); yenile(); gorusmelerPenceresi(c); });
}
/* Genel hatırlatıcıya düşen ödeme sözleri: yarın, bugün ve günü geçenler */
async function sozUyarilari() { return (await GET('gorusmeler?soz=1').catch(() => [])).filter(g => sozGun(g) <= 1).sort((x, y) => x.soz_tarihi.localeCompare(y.soz_tarihi)); }

/* --- Otomatik uyarılar: kayıtlardan kendiliğinden çıkan vadeler (yaklaşan ödeme / tahsilat, vadesi geçen müşteri) --- */
const UYARI_TURLERI = [
  ['odeme', '💸', 'Yaklaşan ödemelerimiz', 'Verdiğimiz çek / senetler ve alış faturalarımız'],
  ['tahsilat', '💰', 'Yaklaşan tahsilatlar', 'Aldığımız çek / senetler ve satış faturaları'],
  ['geciken', '⏰', 'Vadesi geçen müşteriler', 'Ödeme günü geçmiş müşteri borçları (tarih sırasıyla)'],
  ['limit', '⛔', 'Borç limitini aşanlar', 'Riski (borç + tahsil edilmemiş çek / senet) limitinden fazla olan müşteriler'],
];
function uyariAyar() { return { gun: 3, odeme: true, tahsilat: true, geciken: true, limit: true, ...JSON.parse(localStorage.getItem('uyari_ayar') || '{}') }; }
async function otomatikUyarilar() {
  const a = uyariAyar();
  const [t, limitCari, gec] = await Promise.all([GET('rapor/takvim?gun=' + a.gun).catch(() => ({ ogeler: [] })), GET('cariler').catch(() => []), GET('rapor/vadesi-gecen').catch(() => [])]);
  const para2 = o => o.filter(x => x.tur !== 'hatirlatma');
  const og = para2(t.ogeler);
  return {
    ayar: a,
    odeme: og.filter(o => o.yon === 'cikis'),
    tahsilat: og.filter(o => o.yon === 'giris' && !(o.tur === 'fatura' && o.gecikmis)),
    geciken: gec.map(g => ({ cari_id: g.cari_id, cari_unvan: g.unvan, tutar: g.tutar, gun: g.gun })),  // ana sayfayla aynı kaynak: tarih sırasıyla kapanan cari borcu
    limit: limitCari.filter(c => c.borc_limiti > 0 && limitRisk(c) > c.borc_limiti + .009).map(c => ({ cari_id: c.id, cari_unvan: c.unvan, risk: limitRisk(c), limit: c.borc_limiti, tutar: r2(limitRisk(c) - c.borc_limiti) })).sort((x, y) => y.tutar - x.tutar),
  };
}
const uyariGizli = k => (JSON.parse(localStorage.getItem('uyari_gizle') || '{}'))[k] === bugun();
function uyariGizle(k) { const g = JSON.parse(localStorage.getItem('uyari_gizle') || '{}'); g[k] = bugun(); localStorage.setItem('uyari_gizle', JSON.stringify(g)); }
const uyariToplam = l => l.reduce((t, o) => t + (o.tutar || 0), 0);
function uyariListesi(kat, l) {
  if (!l.length) return '<p class="soluk">Şu an bir şey yok.</p>';
  if (kat === 'limit') return tablo([
    { b: 'Müşteri', d: x => `<b>${esc(x.cari_unvan || '')}</b>` }, { b: 'Risk', s: 'sag', d: x => para(x.risk) }, { b: 'Limit', s: 'sag', d: x => para(x.limit) },
    { b: 'Fazla', s: 'sag', d: x => `<b class="negatif">${para(x.tutar)}</b>` }], l, { link: x => '#/cari/' + x.cari_id });
  if (kat === 'geciken') return tablo([
    { b: 'Müşteri', d: m2 => `<b>${esc(m2.cari_unvan || '')}</b>` },
    { b: 'Gecikme', d: m2 => `<span class="negatif">${m2.gun} gün</span>` },
    { b: 'Kalan', s: 'sag', d: m2 => `<b class="negatif">${para(m2.tutar)}</b>` },
  ], l, { link: m2 => '#/cari/' + m2.cari_id });
  return tablo([
    { b: 'Vade', d: o => `<span class="${o.gecikmis ? 'negatif kalin' : o.bugun ? 'kalin' : ''}">${o.bugun ? 'Bugün' : tarih(o.tarih)}</span>${o.gecikmis ? ' <small class="negatif">gecikti</small>' : ''}` },
    { b: 'Ne', d: o => `${esc(o.baslik)}${o.detay ? ` <small class="soluk">· ${esc(o.detay)}</small>` : ''}` },
    { b: 'Cari', d: o => esc(o.cari_unvan || '') },
    { b: 'Tutar', s: 'sag', d: o => `<b>${para(o.tutar)}</b>` },
  ], l, { link: o => o.git });
}
async function sayfaHatirlatmalar(q = {}) {
  const [hepsi, oto, sozHepsi] = await Promise.all([GET('hatirlatmalar'), otomatikUyarilar(), GET('gorusmeler?soz=1').catch(() => [])]);
  const g = q.g === 'gecmis' || q.g === 'tamam' ? 'gecmis' : 'genel', git = { soz: 'soz', otomatik: location.hash.split('#')[2] || 'oto' }[q.g];
  const acik = hepsi.filter(h => !h.tamamlandi);
  const genel = acik, cariH = [];
  sozHepsi.sort((x, y) => x.soz_tarihi.localeCompare(y.soz_tarihi));
  const otoSay = UYARI_TURLERI.reduce((t, [k]) => t + oto[k].length, 0);
  const sekme = (k, ad) => `<a href="#/hatirlatmalar${k === 'genel' ? '' : '?g=' + k}" class="${g === k ? 'aktif' : ''}">${ad}</a>`;
  const tarihHucre = h => `<span class="${!h.tamamlandi && h.tarih < bugun() ? 'negatif kalin' : ''}">${h.tarih === bugun() ? 'Bugün' : tarih(h.tarih)}</span>`;
  const hatSutun = [
    { b: 'Tarih', d: tarihHucre },
    { b: 'Hatırlatma', d: h => `<b>${esc(h.baslik)}</b>${h.tekrar ? ` <small class="soluk">· 🔁 ${(TEKRARLAR.find(t => t[0] === h.tekrar) || [])[1]}</small>` : ''}${h.aciklama ? `<br><small class="soluk">${esc(h.aciklama)}</small>` : ''}` },
    { b: '', s: 'sag', d: h => `<span class="hat-dugmeler">${h.tamamlandi ? `<button class="kucuk" data-ac="${h.id}">Yeniden aç</button>` : `<button class="kucuk t-yesil" data-tamam="${h.id}">${h.tekrar ? 'Tamam, sonrakine geç' : 'Tamamla'}</button>`}
      <button class="kucuk" data-duzenle="${h.id}">Düzenle</button><button class="kucuk tehlike" data-sil="${h.id}">Sil</button></span>` },
  ];
  const hatTablo = (l, bos, cariSut) => tablo(cariSut ? [hatSutun[0], hatSutun[1], { b: 'Cari', d: h => h.cari_id ? `<a href="#/cari/${h.cari_id}">${esc(h.cari_unvan || '')}</a>` : '<small class="soluk">Bizim işler</small>' }, hatSutun[2]] : hatSutun,
    l, { bos, link: h => 'T' + h.id }).replace(/data-href="T(\d+)"/g, 'data-tid="$1"');
  let govde = '';
  if (g === 'genel') {
    const a = oto.ayar;
    govde = `<div class="oto-kartlar">${UYARI_TURLERI.map(([k, ik, ad]) => `<a class="oto-kart ok-${k}${oto[k].length ? ' var' : ''}" href="#/hatirlatmalar?g=otomatik#${k}">
        <span class="ok-ikon">${ik}</span><div><small>${ad}</small><b>${oto[k].length ? (k === 'geciken' || k === 'limit' ? oto[k].length + ' müşteri' : oto[k].length + ' kayıt') : 'Yok'}</b>
        ${oto[k].length ? `<span>${para(uyariToplam(oto[k]))}</span>` : ''}</div></a>`).join('')}</div>
      <div class="kart hat-grup"><h2>🏦 Hatırlatmalarım <small class="soluk">(${genel.length})</small><span class="sag-ic"><button class="kucuk ana" id="yeni">+ Yeni hatırlatma</button></span></h2>
        <p class="soluk kucuk-not">Bankaya gidilecek, kredi taksiti, SGK, vergi gibi kendi işleriniz.</p>${hatTablo(genel, 'Açık iş yok.')}</div>
      <div class="kart hat-grup" id="soz"><h2>📞 Ödeme sözleri <small class="soluk">(${sozHepsi.length})</small></h2>
        <p class="soluk kucuk-not">Müşteriyle görüşmede verilen sözler. Carinin sayfasında "Görüşme kaydet" ile eklenir; günü gelince bildirimde çıkar.</p>
        <div class="gor-liste">${sozHepsi.map(x => gorusmeSatir(x, true)).join('') || '<div class="bos">Bekleyen ödeme sözü yok.</div>'}</div></div>
      <div id="oto">${UYARI_TURLERI.map(([k, ik, ad, acik2]) => `<div class="kart hat-grup" id="${k}"><h2>${ik} ${ad} <small class="soluk">${acik2}${k !== 'geciken' && k !== 'limit' ? ` · önümüzdeki ${a.gun} gün ve gecikenler` : ''}</small>
        ${oto[k].length ? `<span class="sag-ic"><b>${para(uyariToplam(oto[k]))}</b></span>` : ''}</h2>${uyariListesi(k, oto[k])}</div>`).join('')}</div>
      <details class="kart oto-ayar-kutu"><summary><b>Uyarı ayarları</b> <small class="soluk">kaç gün önceden, hangileri bildirimde çıksın</small></summary><div class="oto-ayar">
        <label>Kaç gün önceden haber verilsin? <select id="oa_gun">${[1, 3, 5, 7, 15, 30].map(n => `<option value="${n}" ${a.gun === n ? 'selected' : ''}>${n} gün</option>`).join('')}</select></label>
        ${UYARI_TURLERI.map(([k, ik, ad]) => `<label class="secim"><input type="checkbox" data-oa="${k}" ${a[k] ? 'checked' : ''}> ${ik} ${ad} bildirimde çıksın</label>`).join('')}</div></details>`;
  } else {
    const gec = await GET('hatirlatma-gecmis').catch(() => []);
    govde = `<div class="kart hat-grup"><h2>✔ Tamamlananlar</h2>${hatTablo(hepsi.filter(h => h.tamamlandi), 'Tamamlanan hatırlatma yok.', true)}</div>
      <div class="kart hat-grup"><h2>🕘 Değişiklik izi <small class="soluk">eklenen, değiştirilen, silinen hatırlatmalar</small></h2>${hatGecmisListe(gec)}</div>`;
  }
  icerik().innerHTML = `<div class="ust"><h1>Hatırlatmalar</h1></div>
    <div class="sekmeler">${sekme('genel', `⏰ Bekleyenler (${genel.length + sozHepsi.length + otoSay})`)}${sekme('gecmis', '🕘 Geçmiş')}</div>
    ${govde}`;
  if ($('#yeni')) $('#yeni').onclick = async () => { if (await hatirlatmaFormu()) yenile(); };
  if (g === 'genel') gorusmeBagla(icerik(), sozHepsi, x => ({ id: x.cari_id, unvan: x.cari_unvan }), () => { alarmGuncelle(); yenile(); });
  $$('[data-tamam]').forEach(b => b.onclick = async e => { e.stopPropagation(); await dene(() => PUT('hatirlatmalar/' + b.dataset.tamam, { tamamlandi: 1 })); yenile(); });
  $$('[data-ac]').forEach(b => b.onclick = async e => { e.stopPropagation(); await dene(() => PUT('hatirlatmalar/' + b.dataset.ac, { tamamlandi: 0 })); yenile(); });
  $$('[data-duzenle]').forEach(b => b.onclick = async e => { e.stopPropagation(); if (await hatirlatmaFormu(hepsi.find(h => h.id === +b.dataset.duzenle))) { alarmGuncelle(); yenile(); } });
  $$('[data-sil]').forEach(b => b.onclick = async e => {
    e.stopPropagation(); const h = hepsi.find(x => x.id === +b.dataset.sil);
    if (!(await eminMisin(`"${h.baslik}" hatırlatması silinsin mi?\n\nSilinen hatırlatma "Geçmiş" sekmesinde görünmeye devam eder.`, { evet: 'Evet, sil' }))) return;
    await dene(() => DEL('hatirlatmalar/' + h.id)); bildir('Hatırlatma silindi.'); alarmGuncelle(); yenile();
  });
  $$('tr[data-tid]').forEach(tr => tr.addEventListener('click', async e => {
    if (e.target.closest('button, a')) return;
    if (await hatirlatmaFormu(hepsi.find(h => h.id === +tr.dataset.tid))) yenile();
  }));
  if ($('#oa_gun')) {
    const kaydet = () => { const a = uyariAyar(); a.gun = +$('#oa_gun').value; $$('[data-oa]').forEach(c => a[c.dataset.oa] = c.checked);
      localStorage.setItem('uyari_ayar', JSON.stringify(a)); yenile(); };
    $('#oa_gun').onchange = kaydet; $$('[data-oa]').forEach(c => c.onchange = kaydet);
  }
  linkleriBagla();
  if (git) setTimeout(() => { const k = $('#' + git); if (k) k.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
}

// ------------------------------------------------------------------ Cariler
async function sayfaCariler(q = {}) {
  const cariler = await cariListesi();
  icerik().innerHTML = `
    <div class="ust"><h1>Müşteri / Tedarikçi</h1><button id="excel">Excel'den aktar</button><a class="btn" href="#/listeler?t=cariler">Liste yazdır</a><button class="ana" id="yeni">+ Yeni cari</button></div>
    <div class="arac">
      <input class="ara" id="ara" placeholder="Ad, telefon veya vergi no ile ara…">
      <select id="bak"><option value="">Tüm bakiyeler</option><option value="alacak">Alacaklı olduklarımız</option><option value="borc">Borçlu olduklarımız</option></select>
      <small class="soluk">Sıralamak için sütun başlığına tıklayın</small>
    </div><div id="liste"></div>`;
  $('#bak').value = q.f || '';
  $('#excel').onclick = () => excelAktar('cari');
  // Başlığa tıklayınca sıralama: ünvan/telefon A→Z, eklendi en yeni üstte, bakiye büyükten küçüğe. Varsayılan: son eklenen.
  const telefonu = c => c.telefon || c.telefon2 || c.telefon3 || c.is_telefonu || '';
  const SIRALAYICI = {
    unvan: (a, b) => trSirala(a.unvan, b.unvan),
    telefon: (a, b) => (!telefonu(a)) - (!telefonu(b)) || trSirala(telefonu(a), telefonu(b)),
    eklendi: (a, b) => String(b.olusturma || '').localeCompare(String(a.olusturma || '')) || b.id - a.id,
    bakiye: (a, b) => b.bakiye - a.bakiye,
  };
  let sira = JSON.parse(localStorage.getItem('cari_liste_sira') || 'null') || { k: 'eklendi', yon: 1 };
  const ciz = () => {
    const ara = $('#ara').value.trim(), bak = $('#bak').value;
    const f = cariler.filter(c => aramaUyar(ara, c.unvan, c.telefon, c.telefon2, c.telefon3, c.is_telefonu, c.vergi_no, c.yetkili) &&
      (!bak || (bak === 'alacak' ? c.bakiye > 0.005 : c.bakiye < -0.005)));
    f.sort((a, b) => sira.yon * (SIRALAYICI[sira.k] || SIRALAYICI.eklendi)(a, b));
    $('#liste').innerHTML = tablo([
      { b: 'Ünvan / Ad Soyad', k: 'unvan', d: c => `<b>${esc(c.unvan)}</b>${c.yetkili ? `<br><small class="soluk">${esc(c.yetkili)}</small>` : ''}` },
      { b: 'Telefon', k: 'telefon', d: c => esc(telefonu(c)) },
      { b: 'Eklenme tarihi', k: 'eklendi', d: c => `<small class="soluk">${zaman(c.olusturma)}</small>` },
      { b: 'Bakiye', k: 'bakiye', s: 'sag', d: c => (c.borc_limiti > 0 && limitRisk(c) > c.borc_limiti + .009 ? `<span class="etiket kirmizi" title="Risk ${para(limitRisk(c))} · limit ${para(c.borc_limiti)}">Limit aşıldı</span> ` : '') + bakiyeHtml(c.bakiye) },
    ], f, { link: c => '#/cari/' + c.id, bos: 'Cari bulunamadı.', siralama: sira });
    $$('#liste th[data-sira]').forEach(th => th.onclick = () => {
      sira = sira.k === th.dataset.sira ? { k: sira.k, yon: -sira.yon } : { k: th.dataset.sira, yon: 1 };
      localStorage.setItem('cari_liste_sira', JSON.stringify(sira));
      ciz();
    });
    linkleriBagla();
  };
  ['ara', 'bak'].forEach(id => $('#' + id).addEventListener('input', ciz));
  $('#yeni').onclick = async () => { const c = await cariFormu(); if (c && c.id) location.hash = '#/cari/' + c.id; };
  ciz();
  $('#ara').focus();
}

async function sayfaCari(id, q = {}) {
  const bas = q.bas || '', bit = q.bit || '', detay = q.detay === '1';
  // p: menüden açılan bölüm (CARI_BOLUM anahtarı ya da 'ekstre'); boşsa önceki satışlar / tahsilatlar görünür
  const p = q.p === 'ekstre' || CARI_BOLUM[q.p] ? q.p : !q.p && (bas || bit || detay) ? 'ekstre' : '', ekstrede = p === 'ekstre';
  const sira = sayfaCari.sira = (sayfaCari.sira || 0) + 1, gecersiz = () => sira !== sayfaCari.sira || hashParcala()[0] !== '/cari/' + id;
  const [e, belgeler, cekler, hat] = await Promise.all([GET(`cariler/${id}/ekstre?` + (ekstrede ? `bas=${bas}&bit=${bit}&detay=${detay ? 1 : 0}` : '')), GET('belgeler?cari_id=' + id),
    GET('cekler?cari_id=' + id).catch(() => []), GET('gorusmeler?cari_id=' + id).catch(() => [])]);
  if (gecersiz()) return;
  const c = e.cari;
  // Müşteri bilgileri adın altında tek satır (sıkıştırılmış başlık)
  const bilgiParca = [
    c.yetkili && `${ikonSvg('kisiler')}${esc(c.yetkili)}`,
    c.telefon && `${ikonSvg('whatsapp')}<small>Cep 1</small> ${esc(c.telefon)}`,
    c.telefon2 && `${ikonSvg('whatsapp')}<small>Cep 2</small> ${esc(c.telefon2)}`,
    c.telefon3 && `${ikonSvg('whatsapp')}<small>Cep 3</small> ${esc(c.telefon3)}`,
    c.is_telefonu && `${ikonSvg('banka')}<small>İş</small> ${esc(c.is_telefonu)}`,
    c.eposta && `${ikonSvg('eposta')}${esc(c.eposta)}`,
    (c.vergi_dairesi || c.vergi_no) && `${ikonSvg('fis')}${esc([c.vergi_dairesi, c.vergi_no].filter(Boolean).join(' / '))}`,
    c.adres && `${ikonSvg('ev')}${esc(c.adres)}`,
  ].filter(Boolean);
  icerik().innerHTML = `
    <a class="geri" href="#/cariler">← Müşteri / Tedarikçi</a>
    ${yeniCariUst(c, belgeler, cekler, hat, e)}
    <div class="cari-baslik eski-cari-ust"><button data-eski="duzenle" hidden>Düzenle</button>
      <div class="cb-sol">
        <h1>${esc(c.unvan)} <small>${CARI_TIP[c.tip] || ''}</small> </h1>
        <div class="cb-bilgi">${bilgiParca.map(p => `<span>${p}</span>`).join('') || '<span class="soluk">İletişim bilgisi girilmemiş — "Düzenle" ile ekleyin</span>'}</div>
        ${c.notlar ? `<div class="cb-not">${esc(c.notlar)}</div>` : ''}
      </div>
      <div class="cb-bakiye"><small>Bakiye</small><div>${bakiyeHtml(c.bakiye)}</div></div>
    </div>
    <div class="cari-dugmeler">
      <button data-eski="tahsilat" class="renkli r-yesil">Tahsilat al</button>
      <button data-eski="odeme" class="renkli r-turuncu">Ödeme yap</button>
      <button data-eski="fis" class="renkli r-mor">Borç / Alacak fişi</button>
      <button data-eski="virman" class="renkli r-turkuaz">Virman</button>
      <span class="ayrac"></span>
      <a class="btn renkli r-mavi" href="#/belge/yeni/satis_fatura?cari=${c.id}">+ Satış faturası</a>
      <a class="btn renkli r-yesil2" href="#/belge/yeni/teklif?cari=${c.id}">+ Teklif</a>
      <a class="btn renkli r-mor2" href="#/belge/yeni/satis_siparis?cari=${c.id}">+ Sipariş</a>
      <a class="btn renkli r-gri" href="#/belge/yeni/alis_fatura?cari=${c.id}">+ Alış faturası</a>
      <a class="btn renkli r-kirmizi" href="#/belge/yeni/satis_iade?cari=${c.id}">+ İade faturası</a>
      <button data-eski="ekstre" class="renkli r-lacivert" style="margin-left:auto">Ekstre gönder</button>
    </div>
    ${!p ? cariDortListe(c, belgeler, e) : !ekstrede ? '<div id="cp"></div>' : `
    ${serit('mor', `#/cari/${c.id}`, 'Cari sayfası', 'Hesap ekstresi')}
    <div class="kart ekstre-kart" id="ekstre_kart"><h2 data-cari="${esc(c.unvan)}"><span class="tam-baslik">Hesap ekstresi — ${esc(c.unvan)} · ${bakiyeHtml(c.bakiye)}</span>
        <span class="sag-ic ekstre-ayar">
          <button class="kucuk" id="e_kucult" title="Ekstre alanını daralt">Daralt</button>
          <button class="kucuk" id="e_buyut" title="Ekstre alanını genişlet">Genişlet</button>
          <button class="kucuk" id="e_yazi_k" title="Yazıyı küçült">A−</button>
          <button class="kucuk" id="e_yazi_b" title="Yazıyı büyüt">A+</button>
          <button class="kucuk" id="e_tam" title="Tam ekran (Esc ile çık)">Tam ekran</button>
        </span></h2>
      <div class="arac">
        <label style="margin:0">Başlangıç</label><input type="date" id="e_bas" value="${esc(bas)}">
        <label style="margin:0">Bitiş</label><input type="date" id="e_bit" value="${esc(bit)}">
        <button class="kucuk" id="e_buyil">Bu yıl</button><button class="kucuk" id="e_tumu">Tümü</button>
        <label class="onay"><input type="checkbox" id="e_detay" ${detay ? 'checked' : ''}> Detaylı</label>
        <span class="soluk" style="font-size:13px">${e.hareketler.length} hareket</span>
        <button id="e_gonder" style="margin-left:auto">Yazdır / Gönder</button>
      </div>
      <div class="tablo-kutu ekstre-kutu" id="ekstre_kutu">${ekstreTablo(e, detay, true)}</div>
      <p class="soluk" style="font-size:12px;margin:8px 0 0">Borç: cari bize borçlandı (satış faturası, ödememiz, borç fişi). Alacak: cari alacaklandı (alış faturası, tahsilatımız, alacak fişi).</p>
    </div>`}`;
  if (p && !ekstrede) await cariBolum(p, c, { belgeler, cekler, e, bas, bit }, anahtar => anahtar.startsWith('belge:') ? (location.hash = '#/belge/' + anahtar.slice(6)) : islemeGit(anahtar), q);
  if (gecersiz()) return;
  if (p) $(`.cari-islem .ci-${BOLUM_RENK(p)}`).classList.add('sec');
  ekstreGorunumu();
  // Cari bağlamı: ekran cari rengine geçer, sol menüde "açık cari" kısayolu oluşur (son görünüm adresiyle)
  icerik().classList.add('cari-modu');
  acikCariAyarla({ id: c.id, unvan: c.unvan, adres: location.hash.slice(1) || `/cari/${c.id}` }, true);
  if (ekstrede) {
    const git = (b2, s2, d2) => { location.hash = `#/cari/${id}?p=ekstre&bas=${b2 || ''}&bit=${s2 || ''}&detay=${d2 ? 1 : 0}`; };
    $('#e_bas').onchange = $('#e_bit').onchange = $('#e_detay').onchange = () => git($('#e_bas').value, $('#e_bit').value, $('#e_detay').checked);
    $('#e_buyil').onclick = () => git(bugun().slice(0, 4) + '-01-01', '', $('#e_detay').checked);
    $('#e_tumu').onclick = () => git('', '', $('#e_detay').checked);
    $('#e_gonder').onclick = () => ekstreGonder(id, bas, bit, detay);
  }
  $('[data-eski="ekstre"]').onclick = () => ekstrede ? ekstreGonder(id, bas, bit, detay) : ekstreGonder(id, '', '', false);
  if ($('#c_duzenle')) $('#c_duzenle').onclick = () => $('[data-eski="duzenle"]').click();
  $('[data-eski="duzenle"]').onclick = async () => { const r = await cariFormu(c); if (r === 'silindi') location.hash = '#/cariler'; else if (r) yenile(); };
  $('[data-eski="fis"]').onclick = async () => { if (await cariFisFormu('borc', { cari_id: c.id })) { bildir('Fiş kaydedildi.'); yenile(); } };
  $('[data-eski="virman"]').onclick = async () => { if (await cariFisFormu('virman', { cari_id: c.id })) { bildir('Virman kaydedildi.'); yenile(); } };
  $('[data-eski="tahsilat"]').onclick = async () => { if (await hareketFormu('tahsilat', { cari_id: c.id })) { bildir('Tahsilat kaydedildi.'); yenile(); } };
  $('[data-eski="odeme"]').onclick = async () => { if (await hareketFormu('odeme', { cari_id: c.id })) { bildir('Ödeme kaydedildi.'); yenile(); } };
  // Ekstre ve Belgeler: satıra tıklayınca altında küçük bir fiş gibi ayrıntı açılır; "Git" düğmesi işleme götürür
  $$('#ekstre_kutu tr[data-git]').forEach(tr => tr.addEventListener('click', e => {
    if (e.target.closest('.satir-git')) { islemeGit(tr.dataset.git); return; }
    if (e.target.closest('.onizle-satir')) return;
    const g = tr.dataset.git;
    satirOnizle(tr, g.startsWith('#/belge/') ? 'belge:' + g.split('/').pop() : g, () => islemeGit(g));
  }));
  $$('.cari-liste tr[data-onizle]').forEach(tr => tr.addEventListener('click', ev => {
    const [kaynak, kid] = tr.dataset.onizle.split(':');
    const git = () => kaynak === 'belge' ? (location.hash = '#/belge/' + kid) : islemeGit(kaynak + ':' + kid);
    satirOnizle(tr, tr.dataset.onizle, git);
  }));
  $$('[data-tamami]').forEach(a => a.onclick = () => { a.closest('.kart').classList.add('tamami-acik'); a.remove(); });
  $$('[data-kutu-git]').forEach(k => k.onclick = () => {
    const h = k.dataset.kutuGit;
    location.hash = h === 'ekstre' || h === 'satis' ? `#/cari/${c.id}?p=${h}` : h;
  });
  acilirMenuler();
  $$('.ck-cip[data-wp]').forEach(x => x.onclick = () => whatsappAc(x.dataset.wp));
  $$('.ck-cip[data-ep]').forEach(x => x.onclick = () => epostaYaz(c, x.dataset.ep));
  if ($('#c_foto')) $('#c_foto').onclick = () => cariFotoPenceresi(c);
  // Görüşmeler: telefonda ne konuşuldu, ödeme sözü verdi mi (cariye ait hatırlatmaların yerini aldı)
  $('#c_gorusme').onclick = async () => { if (await gorusmeFormu(c)) { bildir('Görüşme kaydedildi.'); alarmGuncelle(); yenile(); } };
  $('#c_gorusmeler').onclick = () => gorusmelerPenceresi(c);
  $$('[data-gor-ac]').forEach(x => x.onclick = () => gorusmelerPenceresi(c));
  async function islemeGit(g) {
    if (g.startsWith('#')) { location.hash = g; return; }
    const [kaynak, kid] = g.split(':');
    let r = null;
    if (kaynak === 'hareket') r = await hareketDuzenle(await GET('hareketler/' + kid));
    else if (kaynak === 'fis') r = await cariFisFormu(null, await GET('cari_fisler/' + kid));
    else if (kaynak === 'cek') {
      // Portföydeki çek düzenlenebilir; işlem görmüşse bordrosu açılır (yazdır / gönder)
      const k = await GET('cekler/' + kid);
      if (k.durum === 'portfoyde') r = await cekFormu(k); else { location.hash = `#/cari/${c.id}?p=cek&yon=${k.cari_id === c.id ? k.yon : 'ciro'}&cek=${k.id}`; return; }
    }
    if (r) yenile();
  }
  linkleriBagla();
}

/* Satır önizlemesi: tıklanan satırın hemen altında küçük fiş gibi bir ayrıntı açılır (tekrar tıklayınca kapanır).
   anahtar: "belge:12" · "hareket:5" · "fis:3" · "cek:7" */
async function satirOnizle(tr, anahtar, git) {
  const sonraki = tr.nextElementSibling;
  if (sonraki && sonraki.classList.contains('onizle-satir')) { sonraki.remove(); tr.classList.remove('onizleniyor'); return; }
  // Diğer açık önizlemeler kapanmaz: birkaç fiş aynı ekranda yan yana kıyaslanabilir
  const sutun = tr.children.length;
  tr.classList.add('onizleniyor');
  tr.insertAdjacentHTML('afterend', `<tr class="onizle-satir"><td colspan="${sutun}"><div class="onizle-kutu"><span class="soluk">Yükleniyor…</span></div></td></tr>`);
  const kutu = $('.onizle-kutu', tr.nextElementSibling);
  const [kaynak, id] = anahtar.split(':');
  let yazdir = null;
  try {
    let govde = '';
    if (kaynak === 'belge') {
      const b = await GET('belgeler/' + id);
      yazdir = () => belgeGonder(b);
      const fatura = b.tur.endsWith('fatura') || iadeMi(b.tur);
      govde = `<div class="oz-ust"><b>${esc(TUR_AD[b.tur])}</b> ${esc(b.no)} <span class="soluk">· ${tarih(b.tarih)}</span>
          ${b.durum ? durumEtiket(b.durum) : fatura && !iadeMi(b.tur) ? odemeEtiket(b) : ''}</div>
        <div class="oz-kalemler">${b.kalemler.map(k => `<div class="oz-kalem"><span>${esc(k.aciklama)}${k.satir_notu ? ` <small class="soluk">· ${esc(k.satir_notu)}</small>` : ''}</span>
          <span class="soluk">${sayi(k.miktar)} ${esc(k.birim || '')} × ${para(k.birim_fiyat)}</span>
          ${b.tur !== 'teklif' && !fatura && (+k.aktarilan > 0 || +k.iptal_miktar > 0)
            ? `<span class="oz-teslim">${+k.iptal_miktar > 0 ? `vazgeçilen ${sayi(k.iptal_miktar)} · ` : ''}teslim ${sayi(k.aktarilan)} · kalan <b>${sayi(k.kalan)}</b></span>` : '<span></span>'}
          <b>${para(k.toplam)}</b></div>`).join('')}</div>
        <div class="oz-toplam">${b.iskonto_toplam ? `<span>İskonto -${para(b.iskonto_toplam)}</span>` : ''}${b.kdv_toplam ? `<span>KDV ${para(b.kdv_toplam)}</span>` : ''}
          <span class="oz-genel">Toplam ${para(b.genel_toplam)}</span>
          ${fatura && !iadeMi(b.tur) ? `<span>${b.kalan > 0.009 ? `Kalan <b class="negatif">${para(b.kalan)}</b>` : '<b class="pozitif">Ödendi</b>'}</span>` : ''}</div>
        ${b.aciklama ? `<div class="oz-not">${esc(b.aciklama)}</div>` : ''}`;
    } else if (kaynak === 'hareket') {
      const h = await GET('hareketler/' + id);
      yazdir = () => makbuzGonder(h);
      govde = `<div class="oz-ust"><b>${esc(HAREKET_AD[h.tur] || h.tur)}</b> <span class="soluk">· ${tarih(h.tarih)}</span></div>
        <div class="oz-bilgi">${[['Tutar', `<b>${para(h.tutar)}</b>`], ['Ödeme şekli', esc(ODEME_AD[h.yontem] || h.yontem || '')], ['Hesap', esc(h.hesap_ad || '')],
          ['Fatura', esc(h.belge_no || '')], ['Açıklama', esc(h.aciklama || '')]].filter(([, v]) => v).map(([a, v]) => `<div><small>${a}</small>${v}</div>`).join('')}</div>`;
    } else if (kaynak === 'fis') {
      const f = await GET('cari_fisler/' + id);
      yazdir = () => fisGonder(f);
      govde = `<div class="oz-ust"><b>${esc({ borc: 'Borç fişi', alacak: 'Alacak fişi', virman: 'Virman' }[f.tur] || 'Fiş')}</b> <span class="soluk">· ${tarih(f.tarih)}</span></div>
        <div class="oz-bilgi">${[['Tutar', `<b>${para(f.tutar)}</b>`], ['Cari', esc(f.cari_unvan || '')], ['Aktarılan cari', esc(f.hedef_cari_unvan || '')],
          ['Açıklama', esc(f.aciklama || '')]].filter(([, v]) => v).map(([a, v]) => `<div><small>${a}</small>${v}</div>`).join('')}</div>`;
    } else if (kaynak === 'cek') {
      const k = await GET('cekler/' + id);
      yazdir = () => cekGonder(k);
      govde = `<div class="oz-ust"><b>${k.yon === 'alinan' ? 'Alınan' : 'Verilen'} ${k.tur === 'cek' ? 'çek' : 'senet'}</b> <span class="soluk">· ${tarih(k.tarih)}</span>
          ${etiket(...(k.durum === 'portfoyde' && k.yon === 'verilen' ? ['Ödenecek', 'mavi'] : CEK_DURUM[k.durum] || [k.durum]))}</div>
        <div class="oz-bilgi">${[['Tutar', `<b>${para(k.tutar)}</b>`], ['Vade', tarih(k.vade)], ['No', esc(k.no || '')], ['Banka', esc(k.banka || '')],
          ['Açıklama', esc(k.aciklama || '')]].filter(([, v]) => v).map(([a, v]) => `<div><small>${a}</small>${v}</div>`).join('')}</div>${ciroZinciriHtml(k, true)}`;
    }
    kutu.innerHTML = govde + `<div class="oz-evrak" data-oz-evrak></div><div class="oz-alt"><button class="kucuk ana" data-oz-git>${kaynak === 'belge' ? 'Belgeye git ↗' : 'Aç / düzenle ↗'}</button>
      <button class="kucuk renkli r-mor" data-oz-yazdir>🖨 Yazdır</button><button class="kucuk" data-oz-kapat>Kapat</button></div>`;
    evrakSeridi(kaynak, id, $('[data-oz-evrak]', kutu), true);
    $('[data-oz-yazdir]', kutu).onclick = e => { e.stopPropagation(); if (yazdir) yazdir(); };
    $('[data-oz-git]', kutu).onclick = e => { e.stopPropagation(); git(); };
    $('[data-oz-kapat]', kutu).onclick = e => { e.stopPropagation(); tr.nextElementSibling.remove(); tr.classList.remove('onizleniyor'); };
  } catch (e) { kutu.innerHTML = `<span class="negatif">Ayrıntı alınamadı: ${esc(e.message)}</span>`; }
}

/* --- Cari fotoğrafı: vesikalık çerçeve. Fotoğraf yoksa ahşaba oyulmuş siluet görünür --- */
const SILUET_SVG = `<svg class="ck-siluet" viewBox="0 0 60 80" aria-hidden="true"><path d="M30 12c7.2 0 12 5.6 12 13.4 0 8.2-5.2 15.6-12 15.6s-12-7.4-12-15.6C18 17.6 22.8 12 30 12Z"/>
  <path d="M6 80c0-13 8.6-22.4 17.2-25.2 2 1.9 4.4 2.9 6.8 2.9s4.8-1 6.8-2.9C45.4 57.6 54 67 54 80Z"/></svg>`;
function cariFotoHtml(c) {
  return `<button class="ck-foto" id="c_foto" title="${c.foto_ek_id ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle'}">
    <span class="ck-foto-ic">${c.foto_ek_id ? `<img src="/api/ek/${c.foto_ek_id}" alt="${esc(c.unvan)}">` : SILUET_SVG}</span>
    <span class="ck-foto-ipucu">📷</span></button>`;
}
function cariFotoPenceresi(c) {
  const m = modalAc({
    baslik: 'Cari fotoğrafı · ' + c.unvan,
    govde: `<div class="foto-kirp">
        <div class="fk-cerceve"><div class="fk-alan" id="fk_alan">${c.foto_ek_id ? `<img src="/api/ek/${c.foto_ek_id}" alt="">` : SILUET_SVG}</div></div>
        <div class="fk-yan">
          <label class="btn ana">📷 Fotoğraf seç<input type="file" id="fk_dosya" accept="image/*" hidden></label>
          <div class="fk-ayar" hidden><label>Yakınlaştır</label><input type="range" id="fk_zoom" min="1" max="3" step="0.01" value="1">
            <p class="soluk">Fareyle sürükleyin. Çubuğu sola çekerseniz resmin tamamı sığar.</p></div>
          <p class="soluk" id="fk_bilgi">${c.foto_ek_id ? 'Yeni bir fotoğraf seçerek değiştirebilir ya da kaldırabilirsiniz.' : 'Firma logosu, dükkân ya da kişi fotoğrafı seçin.'}</p>
        </div></div>`,
    dugmeler: [
      ...(c.foto_ek_id ? [{ metin: 'Fotoğrafı kaldır', sinif: 'tehlike', tikla: async k => {
        if (!(await eminMisin('Fotoğraf kaldırılsın mı?', { evet: 'Evet, kaldır' }))) return;
        await dene(async () => { await PUT('cariler/' + c.id, { foto_ek_id: null }); await DEL('ekler/' + c.foto_ek_id).catch(() => {}); });
        k(); cariOnbellekSifirla(); yenile(); } }] : []),
      { metin: 'Vazgeç', tikla: k => k() },
      { metin: 'Kaydet', sinif: 'ana', tikla: async k => { if (await kaydet()) { k(); cariOnbellekSifirla(); bildir('Fotoğraf kaydedildi.'); yenile(); } } },
    ],
  });
  const el = m.arka, alan = $('#fk_alan', el);
  let resim = null, zoom = 1, x = 0, y = 0;
  const G = 360, Y = 270;  // çerçeve (4:3, cari kartındaki resim bölümü)
  const ciz = () => {
    if (!resim) return;
    const temel = Math.max(G / resim.naturalWidth, Y / resim.naturalHeight), o2 = temel * zoom;
    const w = resim.naturalWidth * o2, h = resim.naturalHeight * o2;
    x = w <= G ? (G - w) / 2 : Math.min(0, Math.max(G - w, x)); y = h <= Y ? (Y - h) / 2 : Math.min(0, Math.max(Y - h, y));  // küçültülünce (geniş logo) ortalanır
    const img = $('img', alan); img.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;max-width:none`;
  };
  $('#fk_dosya', el).onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    if (!f.type.startsWith('image/')) { bildir('Lütfen bir resim seçin.', true); return; }
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = () => {
      resim = im; zoom = 1; $('#fk_zoom', el).min = Math.min(G / im.naturalWidth, Y / im.naturalHeight) / Math.max(G / im.naturalWidth, Y / im.naturalHeight); $('#fk_zoom', el).value = 1;
      const temel = Math.max(G / im.naturalWidth, Y / im.naturalHeight);
      x = (G - im.naturalWidth * temel) / 2; y = (Y - im.naturalHeight * temel) / 2;
      alan.innerHTML = ''; alan.appendChild(im); alan.classList.add('dolu'); $('.fk-ayar', el).hidden = false; $('#fk_bilgi', el).hidden = true; ciz();
    };
    im.onerror = () => bildir('Bu resim açılamadı. JPG ya da PNG deneyin.', true);
    im.src = url;
  };
  $('#fk_zoom', el).oninput = e => {
    const eski = zoom; zoom = +e.target.value;
    x = G / 2 - (G / 2 - x) * zoom / eski; y = Y / 2 - (Y / 2 - y) * zoom / eski; ciz();
  };
  let surukle = null;
  alan.addEventListener('pointerdown', e => { if (!resim) return; surukle = { sx: e.clientX, sy: e.clientY, x, y }; alan.setPointerCapture(e.pointerId); });
  alan.addEventListener('pointermove', e => { if (!surukle) return; x = surukle.x + e.clientX - surukle.sx; y = surukle.y + e.clientY - surukle.sy; ciz(); });
  alan.addEventListener('pointerup', () => { surukle = null; });
  alan.addEventListener('wheel', e => { if (!resim) return; e.preventDefault(); const z = $('#fk_zoom', el);
    z.value = Math.min(3, Math.max(+z.min, +z.value - e.deltaY * 0.0015)); z.oninput({ target: z }); }, { passive: false });
  async function kaydet() {
    if (!resim) { bildir('Önce bir fotoğraf seçin.', true); return false; }
    const k2 = 1.5, cv = document.createElement('canvas'); cv.width = G * k2; cv.height = Y * k2;
    const ctx = cv.getContext('2d'), temel = Math.max(G / resim.naturalWidth, Y / resim.naturalHeight) * zoom;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(resim, x * k2, y * k2, resim.naturalWidth * temel * k2, resim.naturalHeight * temel * k2);
    const veri = cv.toDataURL('image/jpeg', 0.88).split(',')[1];
    try {
      const ek = await POST('ekler', { kaynak: 'cari_foto', kaynak_id: c.id, ad: 'vesikalik.jpg', mime: 'image/jpeg', veri });
      await PUT('cariler/' + c.id, { foto_ek_id: ek.id });
      if (c.foto_ek_id) await DEL('ekler/' + c.foto_ek_id).catch(() => {});
      return true;
    } catch (e) { bildir(e.message, true); return false; }
  }
}
function cariOnbellekSifirla() { try { if (typeof CARI_ONBELLEK !== 'undefined') CARI_ONBELLEK = null; } catch (e) {} }

/* --- Bono (emre muharrer senet): TTK 776'daki zorunlu unsurlarla doldurulmuş, imzaya hazır çıktı --- */
// Bono tutarı yazıyla: faturalardaki yaziyla() kullanılır, kelimeler büyük harfle başlar
const bonoYaziyla = t => yaziyla(t).split(' ').map(w => w ? w[0].toLocaleUpperCase('tr') + w.slice(1) : w).join(' ');
const AYLAR_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const tarihYaziyla = iso => { const [y, m, d] = String(iso || '').split('-'); return y ? `${+d} ${AYLAR_TR[+m - 1]} ${y}` : ''; };

async function bonoYazdir(senetler) {
  senetler = senetler.filter(k => k && k.tur === 'senet').sort((a, b) => a.vade.localeCompare(b.vade) || a.id - b.id);
  if (!senetler.length) { bildir('Bono yalnız senet için yazdırılır.', true); return; }
  const k0 = senetler[0];
  const [a, c] = await Promise.all([GET('ayarlar'), GET('cariler/' + k0.cari_id)]);
  const alinan = k0.yon === 'alinan';  // alınan senet: müşteri borçlu (düzenleyen), biz lehtar
  const ayar = { odeme_yeri: '', duzenleme_yeri: '', mahkeme: '', bedel: 'malen', duzen: '1', kefil: true, ...JSON.parse(localStorage.getItem('bono_ayar') || '{}') };
  // Ödeme yeri, düzenleme yeri ve mahkeme boşsa Ayarlar → Firma'daki şehir; bedel malen (mahkeme yalnız tacir bonosuna basılır)
  ['odeme_yeri', 'duzenleme_yeri', 'mahkeme'].forEach(k => { if (!String(ayar[k] || '').trim()) ayar[k] = String(a.firma_sehir || '').trim(); });
  if (!ayar.bedel) ayar.bedel = 'malen';
  const firma = { ad: a.firma_unvan || '', adres: a.firma_adres || '', vkn: a.firma_vergi_no || '', vd: a.firma_vergi_dairesi || '' };
  const cari = { ad: c.unvan || '', adres: c.adres || '', vkn: c.vergi_no || '', vd: c.vergi_dairesi || '' };
  const borclu = alinan ? cari : firma, lehtar = alinan ? firma : cari;
  const alan = (id, et, d, ek = '') => `<div ${ek}><label>${et}</label><input id="${id}" value="${esc(d || '')}"></div>`;
  const m = modalAc({
    baslik: `Bono yazdır · ${senetler.length} senet · ${c.unvan}`, genis: true,
    govde: `<div class="alanlar">
        ${alan('bn_borclu', 'Borçlu (bonoyu imzalayan)', borclu.ad, 'class="tam"')}
        ${alan('bn_borclu_adres', 'Borçlunun adresi', borclu.adres, 'class="tam"')}
        ${alan('bn_borclu_vkn', 'Borçlu TC kimlik / vergi no', borclu.vkn)}${alan('bn_borclu_vd', 'Vergi dairesi', borclu.vd)}
        ${alan('bn_lehtar', 'Alacaklı (lehtar) — kime ödenecek', lehtar.ad, 'class="tam"')}
        <div class="tam"><label>Borçlunun durumu</label><select id="bn_kisi"><option value="">— Seçin —</option>
          <option value="tacir">Tacir / şirket / esnaf — ticari iş için (emre yazılı bono)</option>
          <option value="tuketici">Tüketici — şahıs, ticari amaç dışı alım (nama yazılı bono, 6502 s. Kanun m.4/5)</option></select>
          <small class="soluk" id="bn_kisi_ipucu"></small></div>
        ${alan('bn_odeme_yeri', 'Ödeme yeri (şehir / ilçe)', ayar.odeme_yeri)}${alan('bn_duzenleme_yeri', 'Düzenleme yeri', ayar.duzenleme_yeri)}
        <div><label>Bedel</label><select id="bn_bedel"><option value="malen">Malen (mal karşılığı)</option><option value="nakden">Nakden (nakit karşılığı)</option>
          <option value="hizmet">Hizmet karşılığı</option></select></div>
        ${alan('bn_mahkeme', 'Yetkili mahkeme / icra dairesi (şehir)', ayar.mahkeme)}
        <div><label>Sayfa düzeni</label><select id="bn_duzen"><option value="1">A4'e 1 bono</option><option value="2">A4'e 2 bono (kesme çizgili)</option></select></div>
        <div class="tam"><label class="secim-satir"><input type="checkbox" id="bn_kefil" ${ayar.kefil ? 'checked' : ''}> Kefil (aval) alanı olsun</label></div>
        <div class="tam kefil-alan" ${ayar.kefil ? '' : 'hidden'}><div class="alanlar">${alan('bn_kefil_ad', 'Kefil adı soyadı (boş bırakılırsa elle yazılır)', '', 'class="tam"')}
          ${alan('bn_kefil_adres', 'Kefil adresi', '', 'class="tam"')}${alan('bn_kefil_vkn', 'Kefil TC kimlik no', '')}</div></div>
      </div>
      <div class="bono-bilgi">📜 Her bonoda TTK m.776'daki zorunlu unsurlar bulunur: metinde <b>"bono"</b> kelimesi, belli bir bedeli <b>kayıtsız şartsız</b> ödeme sözü,
        vade, ödeme yeri, alacaklının (lehtar) adı, düzenleme tarihi ve yeri, borçlunun imzası. Tutar rakamla ve yazıyla basılır (ikisi farklıysa yazıyla olan geçerlidir).
        <br><b>İmzalatırken:</b> borçlu kendi eliyle imzalasın; boş bono imzalatmayın; vade, tutar ve lehtar doldurulmuş olsun; her taksit ayrı bono olsun; düzenleme tarihi vadeden sonra olamaz.
        ${senetler.length > 1 ? `<br>${senetler.length} bono seri olarak numaralanır (1/${senetler.length}, 2/${senetler.length}…); her bono kendi vadesinde istenir. "Biri ödenmezse hepsi" şartı bonoya yazılmaz; istiyorsanız avukatınıza ayrı taksit sözleşmesi hazırlatın.` : ''}
        <br><b>Bu biçimi kullanmadan önce avukatınıza onaylatın.</b></div>`,
    dugmeler: [{ metin: 'Vazgeç', tikla: k => k() }, { metin: '🖨 Yazdır', sinif: 'ana', tikla: k => { if (yazdir()) k(); } }],
  });
  const el = m.arka;
  $('#bn_bedel', el).value = ayar.bedel; $('#bn_duzen', el).value = ayar.duzen;
  // Numaraya bakarak karar verilmez: şahıs işletmesi de TC kimlik no kullanır. Verilen senette borçlu firmamızdır.
  $('#bn_kisi', el).value = alinan ? '' : 'tacir';
  const kisiIpucu = () => { $('#bn_kisi_ipucu', el).innerHTML = !$('#bn_kisi', el).value
    ? '<b class="negatif">Malı işi için alan esnaf / şirket mi, evi için alan şahıs mı?</b> Numaradan anlaşılmaz (esnaf da TC no kullanır). Emin değilseniz avukatınıza sorun.'
    : $('#bn_kisi', el).value === 'tuketici'
    ? 'Tüketiciye imzalatılan bono yalnız <b>nama yazılı</b> ve her taksit için ayrı olmalı; aksi hâlde tüketici yönünden geçersizdir. Yetkili mahkeme yazılmaz (tüketici kendi yerleşim yerinde dava açabilir).'
    : 'Emre yazılı bono: alacaklı ciro edebilir. Yetkili mahkeme şartı yalnız tacirler arasında geçerlidir.'; };
  $('#bn_kisi', el).onchange = kisiIpucu; kisiIpucu();
  $('#bn_kefil', el).onchange = e => { $('.kefil-alan', el).hidden = !e.target.checked; };
  const v = id => $('#' + id, el).value.trim();
  function yazdir() {
    if (!v('bn_borclu') || !v('bn_lehtar')) { bildir('Borçlu ve alacaklı adı boş olamaz.', true); return false; }
    if (!v('bn_odeme_yeri') && !v('bn_duzenleme_yeri')) { bildir('Ödeme yeri ya da düzenleme yeri yazılmalı (ör. firmanızın bulunduğu şehir).', true); return false; }
    if (!$('#bn_kisi', el).value) { bildir('Borçlunun durumunu seçin: tacir mi, tüketici mi?', true); $('#bn_kisi', el).focus(); return false; }
    const ters = senetler.find(k => k.tarih && k.vade && k.tarih > k.vade);
    if (ters) { bildir(`${ters.no || ters.id} numaralı senette düzenleme tarihi (${tarih(ters.tarih)}) vadeden (${tarih(ters.vade)}) sonra; bono geçersiz olur. Senedi düzeltin.`, true); return false; }
    const yeni = { odeme_yeri: v('bn_odeme_yeri'), duzenleme_yeri: v('bn_duzenleme_yeri'), mahkeme: v('bn_mahkeme'), bedel: v('bn_bedel'), duzen: v('bn_duzen'), kefil: $('#bn_kefil', el).checked };
    localStorage.setItem('bono_ayar', JSON.stringify(yeni));
    const d = { borclu: v('bn_borclu'), adres: v('bn_borclu_adres'), vkn: v('bn_borclu_vkn'), vd: v('bn_borclu_vd'), lehtar: v('bn_lehtar'),
      odemeYeri: yeni.odeme_yeri || yeni.duzenleme_yeri, duzenlemeYeri: yeni.duzenleme_yeri || yeni.odeme_yeri, mahkeme: yeni.mahkeme,
      bedel: { malen: 'malen', nakden: 'nakden', hizmet: 'hizmet karşılığı' }[yeni.bedel], kefil: yeni.kefil,
      kefilAd: v('bn_kefil_ad'), kefilAdres: v('bn_kefil_adres'), kefilVkn: v('bn_kefil_vkn'), tuketici: $('#bn_kisi', el).value === 'tuketici' };
    const n = senetler.length;
    const bonolar = senetler.map((k, i) => bonoHtml(k, d, i + 1, n));
    const ikili = yeni.duzen === '2';
    const sayfalar = [];
    for (let i = 0; i < bonolar.length; i += ikili ? 2 : 1) sayfalar.push(`<div class="bono-sayfa${ikili ? ' ikili' : ''}">${bonolar.slice(i, i + (ikili ? 2 : 1)).join('<div class="kes">✂ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -</div>')}</div>`);
    yazdirAc(`Bono · ${d.borclu}`, BONO_STIL + sayfalar.join(''));
    return true;
  }
}
function bonoHtml(k, d, sira, toplam) {
  const no = k.no || String(k.id);
  const seri = toplam > 1 ? ` <span class="bono-seri">${sira}/${toplam}</span>` : '';
  return `<div class="bono">
    <div class="bono-ust">
      <div class="bk"><small>No</small><b>${esc(no)}${seri}</b></div>
      <div class="bk"><small>Ödeme günü (vade)</small><b>${tarihYaziyla(k.vade)}</b></div>
      <div class="bk tutar"><small>Türk Lirası</small><b>${para(k.tutar)}</b></div>
    </div>
    <h2>BONO <small>(${d.tuketici ? 'Nama Yazılı Senet' : 'Emre Muharrer Senet'})</small></h2>
    <p class="bono-metin">İşbu bono mukabilinde <b>${tarihYaziyla(k.vade)}</b> tarihinde ${d.tuketici ? `adı yazılı alacaklı <b>${esc(d.lehtar)}</b> namına, yalnız kendisine` : `Sayın <b>${esc(d.lehtar)}</b> veya emrühavalesine`}
      yukarıda yazılı <b>yalnız #${bonoYaziyla(k.tutar)}#</b> kayıtsız şartsız ödeyeceğim. Bedeli <b>${esc(d.bedel)}</b> ahzolunmuştur (alınmıştır).
      ${d.tuketici ? '<b>Bu senet nama yazılıdır, emre değildir.</b> ' : ''}
      ${d.mahkeme && !d.tuketici ? `İhtilaf hâlinde <b>${esc(d.mahkeme)}</b> mahkemeleri ve icra dairelerinin yetkili olduğunu kabul ederim.` : ''}</p>
    <div class="bono-alt">
      <div class="bono-yer"><div><small>Ödeme yeri</small><b>${esc(d.odemeYeri)}</b></div>
        <div><small>Düzenleme yeri ve tarihi</small><b>${esc(d.duzenlemeYeri)} · ${tarihYaziyla(k.tarih)}</b></div></div>
      <div class="bono-kisiler">
        <div class="bono-kisi"><small>BORÇLU (DÜZENLEYEN)</small>
          <div><span>Adı soyadı / Ünvanı</span><b>${esc(d.borclu)}</b></div>
          <div><span>Adresi</span><b>${esc(d.adres) || '&nbsp;'}</b></div>
          <div><span>TC kimlik / Vergi no</span><b>${esc(d.vkn) || '&nbsp;'}${d.vd ? ' · V.D. ' + esc(d.vd) : ''}</b></div>
          <div class="imza"><span>İmza</span></div></div>
        ${d.kefil ? `<div class="bono-kisi"><small>KEFİL (AVAL VEREN)</small>
          <div><span>Adı soyadı</span><b>${esc(d.kefilAd) || '&nbsp;'}</b></div>
          <div><span>Adresi</span><b>${esc(d.kefilAdres) || '&nbsp;'}</b></div>
          <div><span>TC kimlik no</span><b>${esc(d.kefilVkn) || '&nbsp;'}</b></div>
          <div class="imza"><span>Borçlu ${esc(d.borclu)} için aval veririm (müteselsil kefilim) · İmza</span></div></div>` : ''}
      </div>
    </div>
  </div>`;
}
const BONO_STIL = `<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { margin: 0 !important; font-family: Georgia, "Times New Roman", serif; color: #111; }
  .bono-sayfa { page-break-after: always; break-after: page; }
  .bono-sayfa:last-child { page-break-after: auto; break-after: auto; }
  .bono { border: 3px double #222; padding: 7mm 8mm; position: relative; background:
    repeating-linear-gradient(45deg, rgba(0,0,0,.018) 0 6px, transparent 6px 12px); }
  .bono-sayfa.ikili .bono { height: 128mm; box-sizing: border-box; overflow: hidden; padding: 5mm 7mm; }
  .kes { text-align: center; color: #888; font: 11px Arial; margin: 3mm 0; letter-spacing: 1px; white-space: nowrap; overflow: hidden; }
  .bono-ust { display: grid; grid-template-columns: 1fr 1.4fr 1.2fr; gap: 0; border: 1.5px solid #222; }
  .bk { padding: 4px 8px; border-left: 1.5px solid #222; }
  .bk:first-child { border-left: 0; }
  .bk small, .bono-yer small, .bono-kisi > small { display: block; font: 10px Arial; color: #444; text-transform: uppercase; letter-spacing: .04em; }
  .bk b { font-size: 15px; }
  .bk.tutar b { font-size: 19px; }
  .bono-seri { font: 11px Arial; border: 1px solid #222; border-radius: 3px; padding: 0 4px; margin-left: 6px; }
  .bono h2 { text-align: center; font-size: 22px; letter-spacing: .25em; margin: 10px 0 6px; }
  .bono h2 small { font-size: 12px; letter-spacing: 0; font-weight: 400; }
  .bono-metin { font-size: 14px; line-height: 1.75; text-align: justify; margin: 0 0 8px; }
  .bono-sayfa.ikili .bono-metin { font-size: 12.5px; line-height: 1.55; }
  .bono-yer { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; border-top: 1px solid #222; padding-top: 5px; margin-bottom: 6px; }
  .bono-kisiler { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .bono-kisi { border: 1px solid #222; padding: 5px 8px; font-size: 12.5px; }
  .bono-kisi > div { display: grid; grid-template-columns: 112px 1fr; gap: 6px; border-bottom: 1px dotted #999; padding: 3px 0; min-height: 18px; }
  .bono-kisi > div span { font: 10.5px Arial; color: #444; }
  .bono-kisi .imza { border-bottom: 0; min-height: 52px; }
  .bono-sayfa.ikili .bono-kisi .imza { min-height: 34px; }
</style>`;

/* --- Yeni cari ekranı: kimlik kartı, özet kutuları ve açılır menülü işlem çubuğu --- */
/* Cari kartındaki bilgi kutucuğu: uygulama ikonu + küçük başlık + değer */
const ckCip = (ikon, renk, ad, deger, genis = false, ek = '') => `<${ek ? 'button type="button" data-ikonlu ' + ek : 'div'} class="ck-cip ckc-${renk}${genis ? ' genis' : ''}">${uygIkon(ikon, renk, true)}<span><small>${ad}</small><b>${deger}</b></span></${ek ? 'button' : 'div'}>`;
/* Belge yazma / bakma sayfasında cari bilgileri: her satırın başında renkli ikon */
function cariSatirlari(c) {
  const sat = (ikon, renk, deger, ad) => `<div class="cs-satir" title="${ad}">${uygIkon(ikon, renk, true)}<span>${deger}</span></div>`;
  return [c.adres && sat('konum', 'turuncu', esc(c.adres).replace(/\n/g, '<br>'), 'Adres'), c.telefon && sat('cep', 'wp', esc(c.telefon), 'Cep telefonu'),
    c.is_telefonu && sat('istel', 'mavi', esc(c.is_telefonu), 'İş telefonu'),
    (c.vergi_dairesi || c.vergi_no) && sat('vergi', 'lacivert', esc([c.vergi_dairesi, c.vergi_no].filter(Boolean).join(' / ')), 'Vergi dairesi / no')].filter(Boolean).join('') || '<span class="soluk">Adres / telefon girilmemiş</span>';
}
function yeniCariUst(c, belgeler, cekler, hat, e) {
  const bas = (c.unvan || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toLocaleUpperCase('tr')).join('');
  const satislar = belgeler.filter(b => satisFaturaMi(b.tur));
  const yil = bugun().slice(0, 4);
  const ciro = satislar.filter(b => b.tarih.startsWith(yil)).reduce((t, b) => t + b.genel_toplam, 0)
    - belgeler.filter(b => b.tur === 'satis_iade' && b.tarih.startsWith(yil)).reduce((t, b) => t + b.genel_toplam, 0);
  const geciken = satislar.filter(b => b.kalan > 0.009 && b.vade_tarihi && b.vade_tarihi < bugun()).reduce((t, b) => t + b.kalan, 0);
  const portfoy = tur => cekler.filter(k => k.tur === tur && k.durum === 'portfoyde');
  const cekToplam = lst => lst.reduce((t, k) => t + k.tutar, 0);
  const cekAlinan = portfoy('cek').filter(k => k.yon === 'alinan'), cekVerilen = portfoy('cek').filter(k => k.yon === 'verilen');
  const senet = portfoy('senet');
  const sonIslem = e.hareketler[e.hareketler.length - 1];
  // "hat" artık carinin görüşme kayıtları: baloncukta bekleyen ödeme sözü, yoksa son görüşme görünür
  const sozler = hat.filter(sozAcik).sort((x, y) => x.soz_tarihi.localeCompare(y.soz_tarihi));
  const vakti = sozler.filter(g => sozGun(g) <= 1);
  const kisa = (m2, n = 110) => esc(m2.length > n ? m2.slice(0, n) + '…' : m2);
  const not = vakti.length ? `<div class="ck-alarm" data-gor-ac title="Görüşmeleri açmak için tıklayın"><span class="el-salla">👋</span>
      <div class="kayan"><span>${vakti.map(g => `${sozGun(g) < 0 ? '⚠ ' : ''}${esc(sozYazi(g, false))}`).join('   •   ')}</span></div></div>`
    : sozler[0] ? `💰 <b>Ödeme sözü: ${tarih(sozler[0].soz_tarihi)}</b>${sozler[0].soz_tutar > 0 ? ' · ' + para(sozler[0].soz_tutar) : ''}<br><small>${tarih(sozler[0].tarih)} görüşmesi: ${kisa(sozler[0].notu || '', 80)}</small>`
    : hat[0] ? `${gorKanal(hat[0].kanal)} <b>${tarih(hat[0].tarih)}</b> · ${kisa(hat[0].notu || '')}`
    : c.notlar ? esc(c.notlar) : sonIslem ? `Son işlem: <b>${tarih(sonIslem.tarih)}</b> · ${esc(sonIslem.aciklama)}` : 'Henüz görüşme kaydı yok.';
  const tel = [c.telefon, c.telefon2, c.telefon3].filter(Boolean);
  return `<div class="cari-kimlik ck-yeni">
      ${cariFotoHtml(c)}
      <div class="ck-bilgi">
        <h1>${esc(c.unvan)} <span class="ck-tip ckt-tip-${c.tip || 'musteri'}">${CARI_TIP[c.tip] || ''}</span><button type="button" class="ck-duzenle" id="c_duzenle" title="Carinin bilgilerini düzenle">Düzenle</button></h1>
        <div class="ck-cipler">
        ${c.yetkili ? ckCip('yetkili', 'turkuaz', 'Yetkili', esc(c.yetkili)) : ''}
        ${tel.map((t, n) => ckCip('whatsapp', 'wp', tel.length > 1 ? 'Cep ' + (n + 1) : 'Cep telefonu', esc(t), false, `data-wp="${esc(t)}" title="WhatsApp'ta aç"`)).join('') || ckCip('whatsapp', 'wp', 'Cep telefonu', '<i>girilmemiş</i>')}
        ${c.is_telefonu ? ckCip('istel', 'mavi', 'İş telefonu', esc(c.is_telefonu)) : ''}
        ${c.eposta ? ckCip('mektup', 'mor', c.eposta2 ? 'E-posta 1' : 'E-posta', esc(c.eposta), false, `data-ep="${esc(c.eposta)}" title="Mail gönder"`) : ''}
        ${c.eposta2 ? ckCip('mektup', 'mor', 'E-posta 2', esc(c.eposta2), false, `data-ep="${esc(c.eposta2)}" title="Mail gönder"`) : ''}
        ${ckCip('vergi', 'lacivert', 'Vergi dairesi / no', esc([c.vergi_dairesi, c.vergi_no].filter(Boolean).join(' / ')) || '<i>girilmemiş</i>')}
        ${ckCip('konum', 'turuncu', 'Adres', esc(c.adres || '') || '<i>girilmemiş</i>', true)}
        </div>
      </div>
      <div class="ck-not ${vakti.length ? 'alarmli' : ''}"><div class="ck-not-ic">${not}</div><div class="ck-not-dugme"><button class="kucuk t-yesil" id="c_gorusme">📞 Görüşme kaydet</button><button class="kucuk" id="c_gorusmeler">Görüşmeler (${hat.length})</button></div></div>
    <div class="cari-kutular">
      <div class="ckt ${c.bakiye > 0.005 ? 'ckt-kirmizi' : c.bakiye < -0.005 ? 'ckt-turuncu' : 'ckt-yesil'}" data-kutu-git="ekstre" title="Hesap ekstresini aç">
        <span class="ckt-ikon">${ikonSvg('banka')}</span><div><small>${c.bakiye > 0.005 ? 'Borç bakiyesi' : c.bakiye < -0.005 ? 'Alacak bakiyesi' : 'Bakiye'}</small>
        <b>${para(Math.abs(c.bakiye))}</b>${c.borc_limiti > 0 ? `<span class="limit-cubuk ${limitRisk(c) > c.borc_limiti + .009 ? 'asti' : limitRisk(c) >= c.borc_limiti * .8 ? 'yakin' : ''}" title="Risk = borç + tahsil edilmemiş çek / senet"><i style="width:${Math.min(100, limitRisk(c) / c.borc_limiti * 100)}%"></i><em>risk ${para(limitRisk(c))} / ${para(c.borc_limiti)}</em></span>` : ''}<small>${geciken > 0 ? `vadesi geçmiş ${para(geciken)}` : c.bakiye > 0.005 ? 'bize borçlu' : c.bakiye < -0.005 ? 'biz borçluyuz' : 'hesap kapalı'}</small></div></div>
      <div class="ckt ckt-mavi" data-kutu-git="#/cari/${c.id}?p=cek&yon=alinan&tur=cek&d=portfoyde" title="Bu carinin çekleri">
        <span class="ckt-ikon">${ikonSvg('cek')}</span><div><small>Portföydeki çekler</small><b>${para(cekToplam(cekAlinan))}</b>
        <small>${cekAlinan.length} alınan${cekVerilen.length ? ` · ${cekVerilen.length} verilen ${para(cekToplam(cekVerilen))}` : ''}</small></div></div>
      <div class="ckt ckt-mor" data-kutu-git="#/cari/${c.id}?p=cek&yon=${senet.some(k => k.yon === 'alinan') || !senet.length ? 'alinan' : 'verilen'}&tur=senet&d=portfoyde" title="Bu carinin senetleri">
        <span class="ckt-ikon">${ikonSvg('fis')}</span><div><small>Senetler</small><b>${para(cekToplam(senet))}</b><small>${senet.length} senet portföyde</small></div></div>
      <div class="ckt ckt-yesil" data-kutu-git="satis" title="Bu carinin satış faturaları">
        <span class="ckt-ikon">${ikonSvg('grafik')}</span><div><small>${yil} cirosu</small><b>${para(ciro)}</b><small>${satislar.filter(b => b.tarih.startsWith(yil)).length} satış belgesi${(() => { const k = r2(satislar.filter(b => b.tur === 'satis_fatura' && resmiDurum(b) !== 'tamam').reduce((t, b) => t + resmiHedef(b) - (b.resmi_kesilen || 0), 0)); return k > .009 ? ` · faturasız ${para(k)}` : ''; })()}</small></div></div>
    </div>
    </div>
    <div class="cari-islem">
      ${islemDugme('Satış', 'mavi', 'fatura', [
        [[`#/belge/yeni/satis_fatura?cari=${c.id}`, 'Yeni satış faturası'], [`#/belge/yeni/satis_siparis?cari=${c.id}`, 'Sipariş al'], [`#/belge/yeni/satis_iade?cari=${c.id}`, 'Satıştan iade'], ['@resmi_satis', 'Resmî fatura no gir']],
        [['satis', 'Satış faturaları'], ['siparis', 'Siparişler'], ['iade', 'Satıştan iadeler']], [['r_satis', 'Satış raporu']]], c)}
      ${islemDugme('Tahsilat / Ödeme', 'yesil', 'tahsilat', [[['#tahsilat', 'Tahsilat al'], ['#odeme', 'Ödeme yap'], ['#virman', 'Virman'], ['#fis', 'Borç / alacak fişi']],
        [['odeme', 'Tahsilat ve ödemeler']]], c)}
      ${islemDugme('Teklif', 'turuncu', 'teklif', [[[`#/belge/yeni/teklif?cari=${c.id}`, 'Yeni teklif hazırla']], [['teklif', 'Teklifler']], [['r_teklif', 'Teklif raporu']]], c)}
      ${islemDugme('Çek / Senet', 'turkuaz', 'cek', [[['@cek_alinan', 'Alınan çek / senet'], ['@cek_verilen', 'Verilen çek / senet'], ['@bordro_alinan', 'Toplu bordro (alınan)'], ['@bordro_verilen', 'Toplu bordro (verilen)']],
        [['cek', 'Çek / senet listesi']], [['r_cek', 'Çek / senet raporu']]], c)}
      ${islemDugme('Alış', 'lacivert', 'kamyon', [
        [[`#/belge/yeni/alis_fatura?cari=${c.id}`, 'Yeni alış faturası'], [`#/belge/yeni/alis_siparis?cari=${c.id}`, 'Tedarikçi siparişi'], [`#/belge/yeni/alis_iade?cari=${c.id}`, 'Alıştan iade'], ['@resmi_alis', 'Tedarikçinin fatura no\'sunu gir']],
        [['alis', 'Alış faturaları'], ['asiparis', 'Tedarikçi siparişleri'], ['aiade', 'Alıştan iadeler']], [['r_alis', 'Alış raporu']]], c)}
      ${islemDugme('Ekstre', 'mor', 'rapor', [[['ekstre', 'Ekstreyi göster']], [['#ekstre', 'Yazdır / gönder'], ['@mutabakat', 'Mutabakat mektubu']]], c)}
    </div>`;
}
/* İnce cari bandı: cari içindeyken açılan fatura / teklif / sipariş ekranlarının üstünde sabit durur (kimlik + 4 özet) */
async function cariBandi(cariId) {
  const kok = icerik(), sira = (cariBandi.sira = (cariBandi.sira || 0) + 1), sayfa = location.hash;
  $$('.cari-bant', kok).forEach(x => x.remove());
  if (!cariId) return;
  const [cariler, belgeler, cekler] = await Promise.all([cariListesi(), GET('belgeler?cari_id=' + cariId), GET('cekler?cari_id=' + cariId).catch(() => [])]);
  const c = cariler.find(x => String(x.id) === String(cariId));
  // Beklerken sayfa değiştiyse, daha yeni bir bant istendiyse ya da alttaki seçili cari başkaysa bant eklenmez
  if (!c || sira !== cariBandi.sira || location.hash !== sayfa) return;
  if ($('#b_cari') && String($('#b_cari').value) !== String(cariId)) return;
  $$('.cari-bant', kok).forEach(x => x.remove());
  const yil = bugun().slice(0, 4), satislar = belgeler.filter(b => satisFaturaMi(b.tur));
  const ciro = satislar.filter(b => b.tarih.startsWith(yil)).reduce((t, b) => t + b.genel_toplam, 0)
    - belgeler.filter(b => b.tur === 'satis_iade' && b.tarih.startsWith(yil)).reduce((t, b) => t + b.genel_toplam, 0);
  const geciken = satislar.filter(b => b.kalan > 0.009 && b.vade_tarihi && b.vade_tarihi < bugun()).reduce((t, b) => t + b.kalan, 0);
  const port = (tur, yon) => cekler.filter(k => k.tur === tur && k.durum === 'portfoyde' && (!yon || k.yon === yon));
  const top = l => l.reduce((t, k) => t + k.tutar, 0);
  const bas = (c.unvan || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toLocaleUpperCase('tr')).join('');
  const kutu = (renk, ad, deger, alt, git) => `<a class="cbk ckt-${renk}" href="${git}"><small>${ad}</small><b>${deger}</b>${alt ? `<small>${alt}</small>` : ''}</a>`;
  kok.insertAdjacentHTML('afterbegin', `<div class="cari-bant">
    <a class="cb-kim" href="#/cari/${c.id}" title="Cariye dön">${c.foto_ek_id ? `<span class="ck-avatar foto"><img src="/api/ek/${c.foto_ek_id}" alt=""></span>` : `<span class="ck-avatar" style="background:${cariRengi(c.unvan)}">${esc(bas)}</span>`}
      <span><b>${esc(c.unvan)}</b><small>${esc([c.telefon || c.telefon2 || c.is_telefonu, CARI_TIP[c.tip]].filter(Boolean).join(' · '))}</small></span></a>
    <div class="cb-kutular">
      ${kutu(c.bakiye > 0.005 ? 'kirmizi' : c.bakiye < -0.005 ? 'turuncu' : 'yesil', c.bakiye > 0.005 ? 'Borç' : c.bakiye < -0.005 ? 'Alacak' : 'Bakiye', para(Math.abs(c.bakiye)), geciken > 0 ? `gecikmiş ${para(geciken)}` : '', `#/cari/${c.id}`)}
      ${kutu('mavi', 'Çekler', para(top(port('cek', 'alinan'))), `${port('cek', 'alinan').length} portföyde`, `#/cari/${c.id}?p=cek&yon=alinan&tur=cek&d=portfoyde`)}
      ${kutu('mor', 'Senetler', para(top(port('senet'))), `${port('senet').length} adet`, `#/cari/${c.id}?p=cek&yon=${port('senet', 'alinan').length || !port('senet').length ? 'alinan' : 'verilen'}&tur=senet&d=portfoyde`)}
      ${kutu('yesil', yil + ' ciro', para(ciro), '', `#/cari/${c.id}`)}
    </div></div>`);
}
/* Açılır menü düğmesi: öğe "#id" ise o kimlikli eski düğmeye tıklar, "@ekstre" ekstreyi açar, diğerleri adrestir */
const acilir = (ad, renk, ogeler) => `<div class="acilir"><button class="${renk} acilir-dugme">${ad} ▾</button><div class="acilir-menu">
  ${ogeler.map(([h, t]) => h.startsWith('#/') ? `<a href="${h}">${t}</a>` : `<button data-menu="${h}">${t}</button>`).join('')}</div></div>`;
/* Cari sayfasının büyük renkli düğmesi: menüde Yeni / Geçmiş / Rapor grupları ince çizgiyle ayrılır. Düz anahtar bu carinin bölümünü açar. */
const islemDugme = (ad, renk, ikon, gruplar, c) => `<div class="acilir"><button class="ci-dugme ci-${renk} acilir-dugme" data-ikonlu>${/<svg[\s\S]*<\/svg>/.exec(uygIkon(ikon, renk))[0]}<span>${ad}</span><i class="ok">▾</i></button><div class="acilir-menu">
  ${gruplar.map(g => g.map(([h, t]) => h.startsWith('#/') ? `<a href="${h}">${t}</a>` : /^[#@]/.test(h) ? `<button data-ikonlu data-menu="${h}">${t}</button>` : `<a href="#/cari/${c.id}?p=${h}">${t}</a>`).join('')).join('<hr>')}</div></div>`;
function acilirMenuler() {
  $$('.acilir-dugme').forEach(b => b.onclick = ev => {
    ev.stopPropagation();
    const m = b.closest('.acilir'); const acik = m.classList.contains('acik');
    $$('.acilir.acik').forEach(x => x.classList.remove('acik'));
    if (!acik) m.classList.add('acik');
  });
  $$('.acilir-menu a').forEach(a => a.addEventListener('click', () => { a.closest('.acilir').classList.remove('acik'); }));
  $$('.acilir-menu [data-menu]').forEach(b => b.onclick = () => {
    b.closest('.acilir').classList.remove('acik');
    const h = b.dataset.menu;
    if (h === '@resmi_satis' || h === '@resmi_alis') { const cid = +location.hash.match(/cari\/(\d+)/)[1]; GET('cariler/' + cid).then(c => resmiToplu(c, h === '@resmi_alis')); return; }
    if (h === '@mutabakat') { mutabakatGonder(+location.hash.match(/cari\/(\d+)/)[1]); return; }
    if (h.startsWith('@cek_')) { const cid = +location.hash.match(/cari\/(\d+)/)[1]; cekFormu({ yon: h.slice(5), cari_id: cid }).then(r => { if (r) yenile(); }); return; }
    if (h.startsWith('@bordro_')) { const cid = +location.hash.match(/cari\/(\d+)/)[1]; cekBordrosu({ yon: h.slice(8), cari_id: cid }).then(r => { if (r) yenile(); }); return; }
    const eski = $(`[data-eski="${h.slice(1)}"]`); if (eski) eski.click();
  });
  document.addEventListener('click', function kapat(ev) {
    if (!document.querySelector('.acilir')) { document.removeEventListener('click', kapat); return; }
    if (!ev.target.closest('.acilir')) $$('.acilir.acik').forEach(x => x.classList.remove('acik'));
  });
}
/* Carinin adından sabit bir renk (avatar için) */
function cariRengi(ad) {
  const renkler = ['#1d6fd8', '#1f9d55', '#6d4fc2', '#e07b24', '#0f8a7a', '#c2417a', '#3d5a80', '#b45309'];
  let h = 0; for (const ch of String(ad || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return renkler[h % renkler.length];
}
/* Cari ana sayfası dörde bölünür: satışlar | tahsilat / ödemeler, teklifler | alışlar. Satıra tıklayınca altında ayrıntı açılır. */
const DORT_SATIR = 8;
function cariDortListe(c, belgeler, e) {
  const bl = f => belgeler.filter(f).sort((a, b) => String(b.tarih).localeCompare(String(a.tarih)) || b.id - a.id).map(b => ({ ...b, _a: 'belge:' + b.id }));
  const odm = e.hareketler.filter(r => r.kaynak !== 'belge').reverse().map(r => ({ ...r, _a: `${r.kaynak}:${r.kaynak_id}` }));
  const sekil = r => r.kaynak === 'cek' ? 'Çek / senet' : r.kaynak === 'fis' ? (String(r.aciklama || '').startsWith('Devreden bakiye') ? 'Devreden bakiye' : 'Fiş / virman')
    : (String(r.aciklama || '').match(/Nakit|Kredi kartı|Havale/) || [r.alacak ? 'Tahsilat' : 'Ödeme'])[0];
  const TARIH = ['Tarih', r => tarih(r.tarih)], NO = ['No', b => `<b>${esc(b.no)}</b>${b.tur === 'perakende_fatura' ? ' <small class="soluk">perakende</small>' : ''}`], TUTAR = ['Tutar', b => para(b.genel_toplam), 1];
  const liste = (ad, renk, l, kol) => `<div class="kart d4-${renk}"><h2>${ad} <small class="soluk">(${l.length})</small></h2>
    ${l.length ? `<table><thead><tr><th></th>${kol.map(k => `<th class="${k[2] ? 'sag' : ''}">${k[0]}</th>`).join('')}</tr></thead><tbody>${l.map((r, n) => `<tr class="tik ${n >= DORT_SATIR ? 'fazla' : ''}" data-onizle="${r._a}"><td class="ac-isaret">+</td>${kol.map(k => `<td class="${k[2] ? 'sag' : ''}">${k[1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      ${l.length > DORT_SATIR ? '<a href="javascript:void 0" data-tamami>tamamı için tıklayın…</a>' : ''}` : '<div class="bos">Kayıt yok.</div>'}</div>`;
  return `<div class="cari-liste cari-dort">
    ${liste('Önceki satışlar', 'mavi', bl(b => satisFaturaMi(b.tur)), [TARIH, NO, ['Durum', b => odemeEtiket(b)], TUTAR])}
    ${liste('Önceki tahsilatlar / ödemeler', 'yesil', odm, [TARIH, ['Şekli', r => esc(sekil(r))], ['Tutar', r => `<b class="${r.alacak ? 'pozitif' : 'negatif'}">${para(r.alacak || r.borc)}</b>`, 1]])}
    ${liste('Önceki teklifler', 'turuncu', bl(b => b.tur === 'teklif'), [TARIH, NO, ['Durum', b => durumEtiket(b.durum)], TUTAR])}
    ${liste('Önceki alışlar', 'lacivert', bl(b => b.tur === 'alis_fatura'), [TARIH, NO, ['Durum', b => odemeEtiket(b)], TUTAR])}
  </div>`;
}

/* Cari sayfasında menüden açılan bölümler: yalnız bu carinin listeleri ve raporları.
   Kolon: b başlık, d ekrandaki, x Excel'e giden ham değer (yoksa d), s hizalama. Satırdaki _a: önizleme anahtarı ("belge:5"). */
const CP_FAT = alis => [{ b: 'Tarih', d: b => tarih(b.tarih) }, { b: 'No', d: b => `<b>${esc(b.no)}</b>${b.tur === 'perakende_fatura' ? ' <small class="soluk">perakende</small>' : ''}`, x: b => b.no },
  { b: 'Vade', d: b => tarih(b.vade_tarihi) }, { b: 'Durum', d: b => odemeEtiket(b) }, { b: 'Tutar', s: 'sag', d: b => para(b.genel_toplam), x: b => b.genel_toplam, t: 1 },
  { b: alis ? 'Ödenen' : 'Tahsil edilen', s: 'sag', d: b => para(b.odenen), x: b => b.odenen, t: 1 }, { b: 'Kalan', s: 'sag', d: b => b.kalan > .009 ? `<b class="negatif">${para(b.kalan)}</b>` : '—', x: b => b.kalan, t: 1 }];
const CP_BELGE = vade => [{ b: 'Tarih', d: b => tarih(b.tarih) }, { b: 'No', d: b => `<b>${esc(b.no)}</b>`, x: b => b.no }, ...(vade ? [{ b: vade, d: b => tarih(b.vade_tarihi) }] : []),
  { b: 'Durum', d: b => iadeMi(b.tur) ? etiket('İade', 'turuncu') : durumEtiket(b.durum) }, { b: 'Tutar', s: 'sag', d: b => para(b.genel_toplam), x: b => b.genel_toplam, t: 1 }];
const cekYon = (k, c) => k.cari_id !== c.id ? 'Bu cariye ciro' : k.yon === 'alinan' ? 'Alınan' : 'Verilen';
const cekDurumAd = k => k.durum === 'portfoyde' && k.yon === 'verilen' ? 'Ödenecek' : (CEK_DURUM[k.durum] || [k.durum])[0];
const CP_CEK = c => [{ b: 'Alındı / verildi', d: k => tarih(k.tarih) }, { b: 'Yönü', d: k => cekYon(k, c) }, { b: 'Tür', d: k => k.tur === 'cek' ? 'Çek' : 'Senet' }, { b: 'No / banka', d: k => esc([k.no, k.banka].filter(Boolean).join(' · ')) },
  { b: 'Vade', d: k => tarih(k.vade) }, { b: 'Durum', d: k => etiket(...(k.durum === 'portfoyde' && k.yon === 'verilen' ? ['Ödenecek', 'mavi'] : CEK_DURUM[k.durum] || [k.durum])) },
  { b: 'Tutar', s: 'sag', d: k => para(k.tutar), x: k => k.tutar, t: 1 }];
const cpBelgeListe = (ad, f, yeni, kolon) => ({ ad, yeni, tablolar: v => [{ kolon, satir: v.belgeler.filter(f).map(b => ({ ...b, _a: 'belge:' + b.id })), bos: `Bu dönemde ${ad.toLocaleLowerCase('tr')} yok.` }] });
const cpTop = (l, k) => r2(l.reduce((t, x) => t + (+x[k] || 0), 0));
/* Aylık döküm: fatura + iade */
function cpAylik(fat, iade) {
  const a = {};
  for (const b of fat) { const r = a[b.tarih.slice(0, 7)] ||= { ay: b.tarih.slice(0, 7), adet: 0, tutar: 0, iade: 0 }; r.adet++; r.tutar = r2(r.tutar + b.genel_toplam); }
  for (const b of iade) { const r = a[b.tarih.slice(0, 7)] ||= { ay: b.tarih.slice(0, 7), adet: 0, tutar: 0, iade: 0 }; r.iade = r2(r.iade + b.genel_toplam); }
  return Object.values(a).map(r => ({ ...r, net: r2(r.tutar - r.iade) })).sort((x, y) => y.ay.localeCompare(x.ay));
}
const cpTicaretRapor = alis => ({
  ad: alis ? 'Alış raporu' : 'Satış raporu', rapor: 1,
  async tablolar(v, c) {
    const fat = v.belgeler.filter(b => alis ? b.tur === 'alis_fatura' : satisFaturaMi(b.tur)), iade = v.belgeler.filter(b => b.tur === (alis ? 'alis_iade' : 'satis_iade'));
    const urun = await GET(`cariler/${c.id}/urun-rapor?yon=${alis ? 'alis' : 'satis'}&bas=${v.bas}&bit=${v.bit}`);
    const top = cpTop(fat, 'genel_toplam'), it = cpTop(iade, 'genel_toplam');
    v.kutular = [['mavi', 'fatura', alis ? 'Alış' : 'Satış', top, `${fat.length} fatura`], ['turuncu', 'gerial', 'İade', it, `${iade.length} iade`], ['yesil', 'grafik', alis ? 'Net alış' : 'Net satış', r2(top - it), 'KDV dahil'],
      ['kirmizi', 'banka', alis ? 'Ödenmemiş' : 'Tahsil edilmemiş', cpTop(fat, 'kalan'), `${alis ? 'ödenen' : 'tahsil edilen'} ${para(cpTop(fat, 'odenen'))}`]];
    return [{ ad: 'Hangi üründen ne kadar', satir: urun, bos: 'Bu dönemde kayıt yok.', kolon: [{ b: 'Ürün', d: u => esc(u.ad), x: u => u.ad },
        { b: 'Miktar', s: 'sag', d: u => `${sayi(u.miktar)} ${esc(u.birim)}`, x: u => u.miktar }, { b: 'Birim', gizli: 1, x: u => u.birim }, { b: 'İade', s: 'sag', d: u => u.iade ? `${sayi(u.iade)} ${esc(u.birim)}` : '—', x: u => u.iade },
        { b: 'Son işlem', d: u => tarih(u.son) }, { b: 'KDV hariç', s: 'sag', d: u => para(u.net), x: u => u.net, t: 1 }, { b: 'KDV dahil', s: 'sag', d: u => para(u.toplam), x: u => u.toplam, t: 1 }] },
      { ad: 'Aylara göre', satir: cpAylik(fat, iade), bos: 'Bu dönemde kayıt yok.', kolon: [{ b: 'Ay', d: r => `${AYLAR_TR[+r.ay.slice(5) - 1]} ${r.ay.slice(0, 4)}` }, { b: 'Fatura', s: 'sag', d: r => r.adet, x: r => r.adet },
        { b: 'Tutar', s: 'sag', d: r => para(r.tutar), x: r => r.tutar, t: 1 }, { b: 'İade', s: 'sag', d: r => r.iade ? para(r.iade) : '—', x: r => r.iade, t: 1 }, { b: 'Net', s: 'sag', d: r => `<b>${para(r.net)}</b>`, x: r => r.net, t: 1 }] }];
  },
});
const CARI_BOLUM = {
  satis: cpBelgeListe('Satış faturaları', b => satisFaturaMi(b.tur), 'satis_fatura', CP_FAT(false)),
  siparis: cpBelgeListe('Siparişler', b => b.tur === 'satis_siparis', 'satis_siparis', CP_BELGE('Teslim')),
  iade: cpBelgeListe('Satıştan iadeler', b => b.tur === 'satis_iade', 'satis_iade', CP_BELGE('')),
  teklif: cpBelgeListe('Teklifler', b => b.tur === 'teklif', 'teklif', CP_BELGE('Geçerlilik')),
  alis: cpBelgeListe('Alış faturaları', b => b.tur === 'alis_fatura', 'alis_fatura', CP_FAT(true)),
  asiparis: cpBelgeListe('Tedarikçi siparişleri', b => b.tur === 'alis_siparis', 'alis_siparis', CP_BELGE('Teslim')),
  aiade: cpBelgeListe('Alıştan iadeler', b => b.tur === 'alis_iade', 'alis_iade', CP_BELGE('')),
  odeme: { ad: 'Tahsilat ve ödemeler', tablolar: v => [{ bos: 'Bu dönemde tahsilat ya da ödeme yok.', satir: v.hareketler.filter(r => r.kaynak !== 'belge').reverse().map(r => ({ ...r, _a: `${r.kaynak}:${r.kaynak_id}` })),
    kolon: [{ b: 'Tarih', d: r => tarih(r.tarih) }, { b: 'İşlem', d: r => esc(r.aciklama), x: r => r.aciklama },
      { b: 'Cari ödedi / alacak', s: 'sag', d: r => r.alacak ? `<b class="pozitif">${para(r.alacak)}</b>` : '', x: r => r.alacak || null, t: 'alacak' },
      { b: 'Biz ödedik / borç', s: 'sag', d: r => r.borc ? `<b class="negatif">${para(r.borc)}</b>` : '', x: r => r.borc || null, t: 'borc' }] }] },
  cek: { ad: 'Çek / senet' },  // ekranı sayfaCekler çizer (işlem düğmeleriyle)
  r_satis: cpTicaretRapor(false), r_alis: cpTicaretRapor(true),
  r_teklif: { ad: 'Teklif raporu', rapor: 1, tablolar: v => {
    const t = v.belgeler.filter(b => b.tur === 'teklif'), g = k => t.filter(b => b.durum === k), n = g('kabul').length, k = n + g('red').length;
    v.kutular = [['mavi', 'fatura', 'Verilen teklif', cpTop(t, 'genel_toplam'), `${t.length} teklif`], ['yesil', 'onay', 'Kabul edilen', cpTop(g('kabul'), 'genel_toplam'), `${n} teklif${k ? ` · sonuçlananların %${Math.round(n / k * 100)}'i` : ''}`],
      ['turuncu', 'takvim', 'Cevap bekleyen', cpTop(g('beklemede'), 'genel_toplam'), `${g('beklemede').length} teklif`], ['kirmizi', 'iptal', 'Reddedilen', cpTop(g('red'), 'genel_toplam'), `${g('red').length} teklif`]];
    return [{ ad: 'Teklifler', bos: 'Bu dönemde teklif yok.', kolon: CP_BELGE('Geçerlilik'), satir: t.map(b => ({ ...b, _a: 'belge:' + b.id })) }];
  } },
  r_cek: { ad: 'Çek / senet raporu', rapor: 1, dtarih: 'vade', tablolar: (v, c) => {
    const al = v.cekler.filter(k => k.cari_id === c.id && k.yon === 'alinan'), ve = v.cekler.filter(k => k.cari_id === c.id && k.yon === 'verilen'), bekle = k => k.durum === 'portfoyde' || k.durum === 'tahsilde';
    v.kutular = [['mavi', 'cek', 'Alınan', cpTop(al, 'tutar'), `${al.length} çek / senet`], ['turuncu', 'takvim', 'Tahsili beklenen', cpTop(al.filter(bekle), 'tutar'), `${al.filter(bekle).length} çek / senet`],
      ['kirmizi', 'iptal', 'Karşılıksız', cpTop(al.filter(k => k.durum === 'karsiliksiz'), 'tutar'), `${al.filter(k => k.durum === 'karsiliksiz').length} çek / senet`],
      ['mor', 'odeme', 'Verilen', cpTop(ve, 'tutar'), `ödenecek ${para(cpTop(ve.filter(k => k.durum === 'portfoyde'), 'tutar'))}`]];
    const gr = {};
    for (const k of v.cekler) { const ad = [cekYon(k, c), k.tur === 'cek' ? 'Çek' : 'Senet', cekDurumAd(k)], r = gr[ad] ||= { ad, adet: 0, tutar: 0 }; r.adet++; r.tutar = r2(r.tutar + k.tutar); }
    return [{ ad: 'Durumuna göre', bos: 'Bu dönemde kayıt yok.', satir: Object.values(gr), kolon: [{ b: 'Yönü', d: r => r.ad[0] }, { b: 'Tür', d: r => r.ad[1] }, { b: 'Durum', d: r => r.ad[2] }, { b: 'Adet', s: 'sag', d: r => r.adet, x: r => r.adet },
        { b: 'Tutar', s: 'sag', d: r => para(r.tutar), x: r => r.tutar, t: 1 }] },
      { ad: 'Vadesini bekleyenler', bos: 'Bekleyen çek ya da senet yok.', kolon: CP_CEK(c), satir: v.cekler.filter(k => k.cari_id === c.id && bekle(k)).map(k => ({ ...k, _a: 'cek:' + k.id })).sort((x, y) => x.vade.localeCompare(y.vade)) }];
  } },
};
/* Uçtan uca renkli başlık: solda geri düğmesi, ortada nerede olduğumuz, sağda yeni işlem ya da cari adı */
const serit = (renk, geri, geriYazi, baslik, sag = '', sinif = '') => `<div class="serit ci-${renk} ${sinif}"><a class="serit-geri" href="${geri}">← ${geriYazi}</a><h1>${esc(baslik.toLocaleUpperCase('tr'))}</h1><div class="serit-sag">${sag}</div></div>`;
const BOLUM_RENK = p => p === 'ekstre' ? 'mor' : p === 'odeme' ? 'yesil' : /cek/.test(p) ? 'turkuaz' : /teklif/.test(p) ? 'turuncu' : /^(alis|asiparis|aiade|r_alis)$/.test(p) ? 'lacivert' : 'mavi';
const cpDuz = h => { const el = document.createElement('div'); el.innerHTML = h ?? ''; return el.textContent.replace(/\s+/g, ' ').trim(); };
function cpTablo(t, ekran) {
  const kol = t.kolon.filter(k => !k.gizli), tt = k => k.t ? `<b>${para(r2(t.satir.reduce((a, r) => a + (+k.x(r) || 0), 0)))}</b>` : '';
  if (!t.satir.length) return `<div class="bos">${esc(t.bos)}</div>`;
  const git = ekran && t.satir.some(r => r._a);
  return `<table class="cp-tablo"><thead><tr>${kol.map(k => `<th class="${k.s || ''}"${!ekran && k.s ? ' style="text-align:right"' : ''}>${k.b}</th>`).join('')}${git ? '<th></th>' : ''}</tr></thead>
    <tbody>${t.satir.map(r => `<tr${git ? ` class="tik" data-onizle="${r._a}" title="İçeriğini görmek için tıklayın"` : ''}>${kol.map(k => `<td class="${k.s || ''}"${!ekran && k.s ? ' style="text-align:right"' : ''}>${k.d(r) ?? ''}</td>`).join('')}${git ? '<td class="sag"><button class="kucuk satir-git">Git</button></td>' : ''}</tr>`).join('')}</tbody>
    ${kol.some(k => k.t) ? `<tfoot><tr>${kol.map((k, n) => `<td class="${k.s || ''}"${!ekran && k.s ? ' style="text-align:right"' : ''}>${n ? tt(k) : t.satir.length + ' kayıt'}</td>`).join('')}${git ? '<td></td>' : ''}</tr></tfoot>` : ''}</table>`;
}
async function cpExcel(ad, c, kolon, satir, bilgi = []) {
  const sayisal = k => satir.some(r => typeof (k.x && k.x(r)) === 'number');
  const r = await POST('excel', { kolonlar: kolon.map(k => [k.b, sayisal(k) ? 'sayi' : 'metin']), satirlar: satir.map(x => kolon.map(k => k.x ? k.x(x) ?? null : cpDuz(k.d(x)))),
    aciklama: [`${ad} — ${c.unvan}`, `Düzenleme: ${tarih(bugun())}`, ...bilgi] });
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.veri), h => h.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const l = document.createElement('a'); l.href = url; l.download = `${ad} - ${c.unvan}.xlsx`.replace(/[\\/:*?"<>|]/g, ' '); l.click(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function cariBolum(p, c, ham, git, q) {
  if (p === 'cek') return sayfaCekler(q, { kok: $('#cp'), c });
  const B = CARI_BOLUM[p], { bas, bit } = ham, ici = t => (!bas || t >= bas) && (!bit || t <= bit);
  const v = { bas, bit, kutular: [], belgeler: ham.belgeler.filter(b => ici(b.tarih)), cekler: ham.cekler.filter(k => ici(k[B.dtarih || 'tarih'])), hareketler: ham.e.hareketler.filter(r => ici(r.tarih)) };
  const kok = $('#cp'), tablolar = await B.tablolar(v, c);
  if (!document.contains(kok)) return;
  const yazdirilir = tablolar.some(t => t.satir.length);
  const sag = B.yeni ? `<a class="serit-yeni" href="#/belge/yeni/${B.yeni}?cari=${c.id}">+ Yeni ${esc({ teklif: 'teklif', satis_siparis: 'sipariş', alis_siparis: 'sipariş', satis_iade: 'iade', alis_iade: 'iade' }[B.yeni] || 'fatura')}</a>`
    : p === 'odeme' ? `<button class="serit-yeni" data-ikonlu id="cp_para">+ ${c.tip === 'tedarikci' ? 'Ödeme yap' : 'Tahsilat al'}</button>` : '';
  kok.innerHTML = `${serit(BOLUM_RENK(p), `#/cari/${c.id}`, 'Cari sayfası', B.ad, sag)}<div class="kart cp-kart">
    <div class="arac cp-arac"><label>${B.dtarih === 'vade' ? 'Vade: başlangıç' : 'Başlangıç'}</label><input type="date" id="cp_bas" value="${esc(bas)}"><label>Bitiş</label><input type="date" id="cp_bit" value="${esc(bit)}">
      <button class="kucuk" id="cp_buay">Bu ay</button><button class="kucuk" id="cp_buyil">Bu yıl</button><button class="kucuk" id="cp_tumu">Tümü</button>
      <span class="cp-sag">${yazdirilir ? '<button class="kucuk" id="cp_excel">Excel</button><button class="kucuk" id="cp_yazdir">Yazdır / Gönder</button>' : ''}</span></div>
    ${v.kutular.length ? `<div class="ozetler cp-ozet">${v.kutular.map(([r, i, ad, t, alt]) => ozetR(r, i, ad, para(t), esc(alt))).join('')}</div>` : ''}
    ${tablolar.map(t => `${t.ad ? `<h3 class="cp-ara">${t.ad}</h3>` : ''}<div class="tablo-kutu">${cpTablo(t, true)}</div>`).join('')}</div>`;
  if ($('#cp_para')) $('#cp_para').onclick = () => $(`[data-eski="${c.tip === 'tedarikci' ? 'odeme' : 'tahsilat'}"]`).click();
  const ac = (b2, s2) => { location.hash = `#/cari/${c.id}?p=${p}&bas=${b2}&bit=${s2}`; }, ayBas = bugun().slice(0, 8) + '01';
  $('#cp_bas').onchange = $('#cp_bit').onchange = () => ac($('#cp_bas').value, $('#cp_bit').value);
  // Vadeye göre süzülen çek bölümlerinde "bu ay / bu yıl" dönemin sonunu da kapsar
  const aySon = (() => { const n = new Date(+bugun().slice(0, 4), +bugun().slice(5, 7), 0); return bugun().slice(0, 8) + String(n.getDate()).padStart(2, '0'); })();
  $('#cp_buay').onclick = () => ac(ayBas, aySon);
  $('#cp_buyil').onclick = () => ac(bugun().slice(0, 4) + '-01-01', bugun().slice(0, 4) + '-12-31');
  $('#cp_tumu').onclick = () => ac('', '');
  $$('tr[data-onizle]', kok).forEach(tr => tr.addEventListener('click', ev => {
    const a = tr.dataset.onizle;
    if (ev.target.closest('.satir-git')) { git(a); return; }
    satirOnizle(tr, a, () => git(a));
  }));
  if (!yazdirilir) return;
  const donem = donemYazi({ bas, bit });
  $('#cp_yazdir').onclick = async () => {
    const a = await GET('ayarlar');
    const govde = () => firmaUst(a, B.ad, [`Dönem: ${donem}`, `Düzenleme: ${tarih(bugun())}`]) + cariKutu('CARİ', c, a)
      + (v.kutular.length ? `<table><tbody>${v.kutular.map(k => `<tr><td>${k[2]} <small>(${esc(k[4])})</small></td><td style="text-align:right"><b>${para(k[3])}</b></td></tr>`).join('')}</tbody></table>` : '')
      + tablolar.map(t => (t.ad ? `<h3 style="margin:14px 0 4px">${t.ad}</h3>` : '') + cpTablo(t, false)).join('') + altBilgi(a);
    const metin = [`${B.ad} — ${c.unvan}`, donem, '', ...v.kutular.map(k => `${k[2]}: ${para(k[3])} (${k[4]})`), ...tablolar.flatMap(t => ['', t.ad || '', ...t.satir.slice(0, 60).map(r => t.kolon.filter(k => !k.gizli).map(k => cpDuz(k.d(r))).filter(Boolean).join(' | '))]), '', imza(a)].join('\n').replace(/\n{3,}/g, '\n\n');
    gonderModal({ baslik: `${B.ad} — ${c.unvan}`, konu: `${B.ad} - ${a.firma_unvan || ''}`, metin, eposta: c.eposta, eposta2: c.eposta2, telefon: c.telefon, govde });
  };
  $('#cp_excel').onclick = () => dene(async () => {
    // Bir dosyada tek tablo: raporlarda ilk (asıl) tablo
    const t = tablolar.find(x => x.satir.length);
    await cpExcel(B.ad, c, t.kolon, t.satir, [`Dönem: ${donem}`, ...v.kutular.map(k => `${k[2]}: ${para(k[3])} (${k[4]})`)]);
  });
}

/* Cari ekstresi görünüm ayarları: yükseklik kademesi, yazı boyutu, tam ekran (hatırlanır) */
const EKSTRE_BOYUT = [260, 420, 640, 0];  // piksel; 0 = sınırsız (tüm liste)
function dugmeYazisi(btn, yazi) {
  const t = [...btn.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).pop();
  if (t) t.textContent = ' ' + yazi; else btn.append(yazi);
}
function ekstreGorunumu() {
  const kart = $('#ekstre_kart'), kutu = $('#ekstre_kutu');
  if (!kart) return;
  let boyut = localStorage.getItem('ekstre_boyut') === null ? 1 : +localStorage.getItem('ekstre_boyut');
  let yazi = +(localStorage.getItem('ekstre_yazi') || 13);
  const cariNo = (location.hash.match(/cari\/(\d+)/) || [])[1] || '';
  let tam = !!cariNo && sessionStorage.getItem('ekstre_tam') === cariNo;  // tam ekran yalnız bu caride kalır
  const uygula = () => {
    localStorage.setItem('ekstre_boyut', boyut); localStorage.setItem('ekstre_yazi', yazi); sessionStorage.setItem('ekstre_tam', tam ? cariNo : '');
    kart.classList.toggle('tam-ekran', tam);
    kutu.style.maxHeight = tam || !EKSTRE_BOYUT[boyut] ? 'none' : EKSTRE_BOYUT[boyut] + 'px';
    kart.style.setProperty('--ekstre-yazi', yazi + 'px');
    dugmeYazisi($('#e_tam'), tam ? 'Tam ekrandan çık' : 'Tam ekran');
    $('#e_kucult').disabled = tam || boyut === 0;
    $('#e_buyut').disabled = tam || boyut === EKSTRE_BOYUT.length - 1;
    $('#e_yazi_k').disabled = yazi <= 11; $('#e_yazi_b').disabled = yazi >= 17;
    kutu.scrollTop = kutu.scrollHeight;  // en son hareket görünsün
  };
  $('#e_kucult').onclick = () => { boyut = Math.max(0, boyut - 1); uygula(); };
  $('#e_buyut').onclick = () => { boyut = Math.min(EKSTRE_BOYUT.length - 1, boyut + 1); uygula(); };
  $('#e_yazi_k').onclick = () => { yazi = Math.max(11, yazi - 1); uygula(); };
  $('#e_yazi_b').onclick = () => { yazi = Math.min(17, yazi + 1); uygula(); };
  $('#e_tam').onclick = () => { tam = !tam; uygula(); };
  kart.ekstreTamKapat = () => { if (tam) { tam = false; uygula(); } };
  uygula();
}
// Esc: açık pencere yoksa tam ekran ekstreden çık
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || $('.modal-arka')) return;
  const k = $('#ekstre_kart.tam-ekran'); if (k && k.ekstreTamKapat) k.ekstreTamKapat();
});

// ------------------------------------------------------------------ Ürünler
async function sayfaUrunler() {
  const urunler = (await GET('urunler')).sort((a, b) => trSirala(a.ad, b.ad));
  const aktifler = urunler.filter(u => u.aktif);
  const kritikSay = aktifler.filter(u => u.kritik_stok && u.stok <= u.kritik_stok && u.stok >= 0).length, eksiSay = aktifler.filter(u => u.stok < 0).length;
  const deger = aktifler.reduce((t, u) => t + Math.max(+u.stok || 0, 0) * (+u.alis_fiyat || 0), 0);
  const depoSay = new Set(aktifler.map(u => (u.depo || '').trim()).filter(Boolean)).size;
  const kutu = (renk, ikon, ad, dg, alt, ek = '') => `<div class="ckt ckt-${renk}" ${ek}><span class="ckt-ikon">${ikonSvg(ikon)}</span><div><small>${ad}</small><b>${dg}</b><small>${alt}</small></div></div>`;
  icerik().innerHTML = `
    <div class="ur-ust"><div class="ur-dugmeler"><button class="ana" id="yeni">+ Yeni ürün</button><button id="stok">Stok giriş / çıkış / sayım</button><button id="excel">Excel'den aktar</button></div>
      <div class="ur-ad">Ürünler ve stoklar</div></div>
    <div class="cari-kutular ur-kutular">
      ${kutu('mavi', 'stok', 'Ürün çeşidi', sayi(aktifler.length), `${urunler.length - aktifler.length} pasif${depoSay ? ` · ${depoSay} depo` : ''}`)}
      ${Y('maliyet') ? kutu('mor', 'grafik', 'Stok değeri', para(deger), 'alış fiyatıyla') : ''}
      ${kutu(kritikSay ? 'turuncu' : 'yesil', 'onay', 'Kritik stok', sayi(kritikSay), kritikSay ? 'görmek için tıklayın' : 'sorun yok', 'data-kritik-git title="Yalnız kritik stoktakileri göster"')}
      ${kutu(eksiSay ? 'kirmizi' : 'yesil', 'iptal', 'Eksi stok', sayi(eksiSay), eksiSay ? 'sayım gerekebilir' : 'sorun yok')}
    </div>
    <div class="arac"><input class="ara" id="ara" placeholder="Ürün adı veya kodu ile ara…">
      <label class="onay"><input type="checkbox" id="pasif"> Pasifleri de göster</label>
      <label class="onay"><input type="checkbox" id="kritik"> Yalnız kritik stok</label>
      ${siralaSecimi('urunler', [['ad', 'Ada göre (A→Z)'], ['yeni', 'Son eklenen önce'], ['eski', 'İlk eklenen önce'], ['stok', 'Stoğu az olan önce']])}</div>
    <div id="liste"></div>`;
  const ciz = () => {
    const ara = $('#ara').value.trim(), pasif = $('#pasif').checked, kritik = $('#kritik').checked, sira = siralamaOku();
    const f = urunler.filter(u => (pasif || u.aktif) && (!kritik || (u.kritik_stok && u.stok <= u.kritik_stok)) &&
      aramaUyar(ara, u.ad, u.kod));
    f.sort(SIRA[sira] || (sira === 'stok' ? (a, b) => a.stok - b.stok : (a, b) => trSirala(a.ad, b.ad)));
    $('#liste').innerHTML = tablo([
      { b: 'Ürün', d: u => `<span class="ur-satir">${u.foto_ek_id ? `<img class="ur-resim" src="/api/ek/${u.foto_ek_id}" alt="" loading="lazy">` : `<span class="ur-resim ur-bos">${ikonSvg('stok')}</span>`}
        <span><b>${esc(u.ad)}</b>${u.aktif ? '' : ' ' + etiket('pasif')}<small>${[u.kod, u.birim].filter(Boolean).map(esc).join(' · ')}</small></span></span>` },
      { b: 'Alış', s: 'sag', d: u => para(u.alis_fiyat) },
      { b: 'Satış', s: 'sag', d: u => para(u.satis_fiyat) },
      { b: 'KDV', s: 'sag', d: u => '%' + sayi(u.kdv_orani) },
      { b: 'Stok', s: 'sag', d: u => `<span class="ur-stok ${u.stok < 0 ? 'eksi' : u.kritik_stok && u.stok <= u.kritik_stok ? 'kritik' : ''}">${sayi(u.stok)} <small>${esc(u.birim || '')}</small></span>` },
      { b: 'Depo', d: u => u.depo ? `<span class="ur-depo">${esc(u.depo)}</span>` : '<small class="soluk">—</small>' },
      { b: '', s: 'sag satir-islem', d: u => `<button class="kucuk" type="button" data-udz="${u.id}" title="Bu ekrandan çıkmadan stok kartını düzenle">Düzenle</button> <a class="btn kucuk satir-git" href="#/urun/${u.id}" title="Stok kartının içine git">Karta git</a>` },
    ], f, { link: u => '#/urun/' + u.id, bos: 'Ürün bulunamadı.' });
    $('#liste table')?.classList.add('ur-tablo');
    linkleriBagla();
    $$('[data-udz]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const u = await GET('urunler/' + b.dataset.udz);
      if (await urunFormu(u)) { bildir('Ürün güncellendi.'); yenile(); }
    });
  };
  ['ara', 'pasif', 'kritik', 'sirala'].forEach(id => $('#' + id).addEventListener('input', ciz));
  $('[data-kritik-git]').onclick = () => { $('#kritik').checked = !$('#kritik').checked; ciz(); };
  $('#yeni').onclick = async () => { const u = await urunFormu(); if (u && u.id) { bildir('Ürün eklendi.'); yenile(); } };
  $('#excel').onclick = () => excelAktar('urun');
  $('#stok').onclick = async () => { if (await stokFormu()) { bildir('Stok güncellendi.'); yenile(); } };
  ciz();
}

// ------------------------------------------------------------------ Depolar
const DEPO_RENK = ['turkuaz', 'mavi', 'mor', 'turuncu', 'yesil', 'lacivert', 'pembe', 'kirmizi'];
function depoFormu(dp = {}) {
  return formModal({
    baslik: dp.id ? 'Depoyu düzenle' : 'Yeni depo', degerler: dp,
    alanlar: [
      { ad: 'ad', etiket: 'Depo adı', zorunlu: true, tam: true, ipucu: 'Ör. Ana depo, Dükkân, Arka depo' },
      { ad: 'sorumlu', etiket: 'Sorumlu kişi' },
      { ad: 'adres', etiket: 'Adres / yeri' },
      { ad: 'notlar', etiket: 'Not', tip: 'textarea', tam: true },
    ],
    kaydet: x => dp.id ? PUT('depolar/' + dp.id, x) : POST('depolar', x),
    bilgi: dp.id ? `Depo silinirse bağlı ${dp.urun_say || 0} ürün deposuz kalır; ürünler ve stokları silinmez.` : undefined,
    sil: dp.id ? () => DEL('depolar/' + dp.id) : null,
  });
}
async function depoyaUrunBagla(dp, urunler) {
  const secili = new Set(urunler.filter(u => u.depo === dp.ad).map(u => u.id));
  const liste = urunler.filter(u => u.aktif || secili.has(u.id)).sort((a, b) => trSirala(a.ad, b.ad));
  const m = modalAc({
    baslik: `${dp.ad}: ürün bağla`, genis: true,
    govde: `<p class="soluk" style="margin-top:0">İşaretlediğiniz ürünler bu depoya bağlanır. Başka depodaki bir ürünü işaretlerseniz bu depoya taşınır.</p>
      <input class="ara" id="db_ara" placeholder="Ürün ara…" style="width:100%;margin-bottom:8px">
      <div class="db-liste">${liste.map(u => `<label class="db-satir" data-ad="${esc((u.ad + ' ' + (u.kod || '')).toLocaleLowerCase('tr'))}"><input type="checkbox" value="${u.id}" ${secili.has(u.id) ? 'checked' : ''}>
        <b>${esc(u.ad)}</b><small>${sayi(u.stok)} ${esc(u.birim || '')}</small>${u.depo && u.depo !== dp.ad ? `<em>şu an: ${esc(u.depo)}</em>` : ''}</label>`).join('') || '<div class="bos">Ürün yok.</div>'}</div>`,
    dugmeler: [{ metin: 'Vazgeç', tikla: k => k() }, { metin: 'Kaydet', sinif: 'ana', tikla: async (k, el) => {
      const isaretli = new Set($$('.db-liste input:checked', el).map(x => +x.value));
      const ekle = [...isaretli].filter(id => !secili.has(id)), cikar = [...secili].filter(id => !isaretli.has(id));
      if (!ekle.length && !cikar.length) { k(); return; }
      await dene(() => POST(`depolar/${dp.id}/bagla`, { ekle, cikar }));
      k(); bildir(`${dp.ad}: ${ekle.length} ürün bağlandı${cikar.length ? `, ${cikar.length} ürün çıkarıldı` : ''}.`); yenile();
    } }],
  });
  $('#db_ara', m.arka).oninput = e => { const a = e.target.value.trim().toLocaleLowerCase('tr'); $$('.db-satir', m.arka).forEach(r => { r.hidden = a && !r.dataset.ad.includes(a); }); };
  setTimeout(() => $('#db_ara', m.arka).focus(), 100);
}
async function sayfaDepolar() {
  const [depolar, urunler] = await Promise.all([GET('depolar'), GET('urunler')]);
  const aktif = urunler.filter(u => u.aktif), deposuz = aktif.filter(u => !u.depo);
  const yaz = Y('stok', 2);
  const urunCip = u => `<a class="dp-urun" href="#/urun/${u.id}" title="Stok kartına git">${esc(u.ad)} <small class="${u.stok < 0 ? 'negatif' : ''}">${sayi(u.stok)} ${esc(u.birim || '')}</small></a>`;
  icerik().innerHTML = `
    <div class="ur-ust"><div class="ur-dugmeler">${yaz ? '<button class="ana" id="dp_yeni">+ Yeni depo</button>' : ''}<a class="btn" href="#/urunler">Ürünler ve stoklar</a></div>
      <div class="ur-ad">Depolar</div></div>
    <p class="soluk dp-bilgi">Depo ekleyin, sonra <b>Ürün bağla</b> ile hangi ürünün hangi depoda durduğunu seçin. Stok kartında da "Bağlı bulunduğu depo" kutusundan seçebilirsiniz.</p>
    <div class="dp-izgara">
      ${depolar.map((dp, i) => {
        const ic = aktif.filter(u => u.depo === dp.ad);
        return `<div class="dp-kart ui-${DEPO_RENK[i % DEPO_RENK.length]}">
          <div class="dp-bas"><span class="dp-ikon">${ikonSvg('ev')}</span><div><b>${esc(dp.ad)}</b><small>${[dp.sorumlu, dp.adres].filter(Boolean).map(esc).join(' · ') || 'bilgi girilmemiş'}</small></div><span class="dp-say">${ic.length}<small>ürün</small></span></div>
          ${dp.notlar ? `<div class="dp-not">📝 ${esc(dp.notlar)}</div>` : ''}
          <div class="dp-urunler">${ic.slice(0, 12).map(urunCip).join('') || '<small class="soluk">Henüz ürün bağlanmadı.</small>'}${ic.length > 12 ? `<small class="soluk">+${ic.length - 12} ürün daha</small>` : ''}</div>
          ${yaz ? `<div class="dp-dugme"><button class="kucuk t-yesil" data-dp-bagla="${dp.id}">📦 Ürün bağla</button><button class="kucuk" data-dp-duzenle="${dp.id}">Düzenle</button></div>` : ''}
        </div>`;
      }).join('')}
      ${depolar.length ? '' : `<div class="kart dp-bos"><b>Henüz depo yok.</b><p class="soluk">${yaz ? '"+ Yeni depo" ile ilk deponuzu ekleyin.' : 'Depo eklemek için stok yetkisi gerekir.'}</p></div>`}
      <div class="dp-kart dp-deposuz"><div class="dp-bas"><span class="dp-ikon">${ikonSvg('stok')}</span><div><b>Deposu belirtilmemiş</b><small>Bu ürünler bir depoya bağlı değil</small></div><span class="dp-say">${deposuz.length}<small>ürün</small></span></div>
        <div class="dp-urunler">${deposuz.slice(0, 20).map(urunCip).join('') || '<small class="soluk">Bütün ürünler bir depoya bağlı. 👍</small>'}${deposuz.length > 20 ? `<small class="soluk">+${deposuz.length - 20} ürün daha</small>` : ''}</div></div>
    </div>`;
  const bul = id => depolar.find(x => String(x.id) === String(id));
  if ($('#dp_yeni')) $('#dp_yeni').onclick = async () => { const r = await depoFormu(); if (r && r.id) { bildir('Depo eklendi. Şimdi "Ürün bağla" ile ürünleri seçebilirsiniz.'); yenile(); } };
  $$('[data-dp-duzenle]').forEach(b => b.onclick = async () => { const r = await depoFormu(bul(b.dataset.dpDuzenle)); if (r) { bildir(r === 'silindi' ? 'Depo silindi.' : 'Depo güncellendi.'); yenile(); } });
  $$('[data-dp-bagla]').forEach(b => b.onclick = () => depoyaUrunBagla(bul(b.dataset.dpBagla), urunler));
}

async function sayfaUrun(id) {
  const [u, hareketler] = await Promise.all([GET('urunler/' + id), GET('stok_hareketleri?urun_id=' + id)]);
  const TUR = { giris: 'Giriş', cikis: 'Çıkış', sayim: 'Sayım' };
  const kritik = u.kritik_stok && u.stok <= u.kritik_stok, son = hareketler[0];
  const girdi = hareketler.filter(h => h.miktar > 0).reduce((t, h) => t + h.miktar, 0), cikti = hareketler.filter(h => h.miktar < 0).reduce((t, h) => t - h.miktar, 0);
  const yok = '<i>girilmemiş</i>';
  icerik().innerHTML = `
    <a class="geri" href="#/urunler">← Ürünler ve stoklar</a>
    <div class="cari-kimlik ck-yeni urun-kimlik">
      <button class="ck-foto" id="u_foto" title="Görseli değiştirmek için düzenleyin"><span class="ck-foto-ic">${u.foto_ek_id ? `<img src="/api/ek/${u.foto_ek_id}" alt="${esc(u.ad)}">` : `<span class="uk-bos">${ikonSvg('stok')}</span>`}</span><span class="ck-foto-ipucu">📷</span></button>
      <div class="ck-bilgi">
        <h1>${esc(u.ad)} <span class="ck-tip uk-tip">Stok kartı</span>${u.aktif ? '' : etiket('pasif')}<button type="button" class="ck-duzenle" id="duzenle" title="Ürün bilgilerini düzenle">Düzenle</button></h1>
        <div class="ck-cipler">
          ${ckCip('liste', 'lacivert', 'Ürün kodu', esc(u.kod || '') || yok)}
          ${ckCip('stok', 'turkuaz', 'Birim', esc(u.birim || 'Adet') + (u.birim2 && +u.birim2_oran ? ` <small>· 1 ${esc(u.birim)} = ${sayi(u.birim2_oran)} ${esc(u.birim2)}</small>` : ''))}
          ${ckCip('vergi', 'mor', 'KDV oranı', '%' + sayi(u.kdv_orani))}
          ${ckCip('konum', 'turuncu', 'Bağlı bulunduğu depo', esc(u.depo || '') || yok)}
          ${ckCip('onay', kritik ? 'kirmizi' : 'yesil', 'Kritik stok', u.kritik_stok ? sayi(u.kritik_stok) + ' ' + esc(u.birim || '') : yok)}
          ${ckCip('takvim', 'mavi', 'Kayıt tarihi', zaman(u.olusturma) || '—')}
        </div>
      </div>
      <div class="ck-not"><div class="ck-not-ic">${u.notlar ? '📝 ' + esc(u.notlar) : son ? `Son hareket: <b>${tarih(son.tarih)}</b> · ${son.belge_id ? `${TUR_AD[son.belge_tur]} ${esc(son.belge_no || '')}` : TUR[son.tur] || son.tur} <b class="${son.miktar < 0 ? 'negatif' : 'pozitif'}">${son.miktar > 0 ? '+' : ''}${sayi(son.miktar)}</b>` : 'Henüz stok hareketi yok.'}</div>
        <div class="ck-not-dugme"><button class="kucuk t-yesil" id="stok">📦 Stok hareketi</button><button class="kucuk" id="sayim">Sayım yap</button></div></div>
      <div class="cari-kutular">
        <div class="ckt ${u.stok < 0 ? 'ckt-kirmizi' : kritik ? 'ckt-turuncu' : 'ckt-yesil'}"><span class="ckt-ikon">${ikonSvg('stok')}</span><div><small>Mevcut stok</small><b>${sayi(u.stok)} ${esc(u.birim || '')}</b><small>${u.stok < 0 ? 'eksi stok, sayım gerekebilir' : kritik ? 'kritik seviyede' : `giren ${sayi(girdi)} · çıkan ${sayi(cikti)}`}</small></div></div>
        <div class="ckt ckt-mavi"><span class="ckt-ikon">${ikonSvg('fatura')}</span><div><small>Satış fiyatı (KDV hariç)</small><b>${para(u.satis_fiyat)}</b><small>KDV dahil ${para((+u.satis_fiyat || 0) * (1 + (+u.kdv_orani || 0) / 100))}</small></div></div>
        ${Y('maliyet') ? `<div class="ckt ckt-mor"><span class="ckt-ikon">${ikonSvg('kamyon' in IKON ? 'kamyon' : 'banka')}</span><div><small>Alış fiyatı</small><b>${para(u.alis_fiyat)}</b><small>ortalama maliyet ${u.ort_maliyet != null ? para(u.ort_maliyet) : 'bilinmiyor'}${u.son_alis != null ? ` · son alış ${para(u.son_alis)}` : ''}</small></div></div>
        <div class="ckt ckt-turuncu"><span class="ckt-ikon">${ikonSvg('grafik')}</span><div><small>Stok değeri</small><b>${u.ort_maliyet != null ? para(Math.max(u.stok, 0) * u.ort_maliyet) : '—'}</b><small>ortalama maliyetle</small></div></div>` : ''}
      </div>
    </div>
    <div class="cari-liste uk-liste"><div class="kart"><h2>Stok hareketleri <small>(${hareketler.length})</small></h2>${tablo([
      { b: 'Tarih', d: s => tarih(s.tarih) },
      { b: 'İşlem', d: s => s.belge_id ? `${TUR_AD[s.belge_tur]} <b>${esc(s.belge_no)}</b> · ${esc(s.cari_unvan)}` : `${TUR[s.tur] || s.tur} ${s.aciklama ? '· ' + esc(s.aciklama) : ''}${s.birim_maliyet ? ` <small class="soluk">· birim maliyet ${para(s.birim_maliyet)}</small>` : ''}` },
      { b: 'Miktar', s: 'sag', d: s => `<b class="${s.miktar < 0 ? 'negatif' : 'pozitif'}">${s.miktar > 0 ? '+' : ''}${sayi(s.miktar)}</b> <small class="soluk">${esc(u.birim || '')}</small>` },
      { b: '', s: 'sag', d: s => s.belge_id ? '' : `<button class="kucuk tehlike" data-sil="${s.id}">Sil</button>` },
    ], hareketler, { link: s => s.belge_id ? '#/belge/' + s.belge_id : null, bos: 'Henüz stok hareketi yok.' })}</div></div>`;
  $('#u_foto').onclick = () => $('#duzenle').click();
  $('#sayim').onclick = async () => { if (await stokFormu(u.id, 'sayim')) yenile(); };
  $('#duzenle').onclick = async () => { const r = await urunFormu(u); if (r === 'silindi') location.hash = '#/urunler'; else if (r) yenile(); };
  $('#stok').onclick = async () => { if (await stokFormu(u.id)) yenile(); };
  $$('[data-sil]').forEach(b => b.onclick = async () => { if (await eminMisin('Stok hareketi silinsin mi?')) { await dene(() => DEL('stok_hareketleri/' + b.dataset.sil)); yenile(); } });
  linkleriBagla();
}

// ------------------------------------------------------------------ Excel'den aktarım (tur: 'urun' | 'cari')
async function excelAktar(tur) {
  const urun = tur === 'urun';
  const { son } = await dene(() => GET('aktarim/son?tur=' + tur));
  let dosya = null, sonuc = null, surum = 0;
  const m = modalAc({
    baslik: urun ? "Excel'den stok aktar" : "Excel'den cari aktar", genis: 'cok', sinif: 'excel-modal',
    govde: `<div class="ex-adim"><a class="btn" href="/api/aktarim/liste?tur=${tur}" download>1. Listeyi indir</a>
        <span class="soluk">2. ${urun ? 'Sayılan miktarı ve alış fiyatını yazıp kaydedin' : 'Eski (programda olmayan) bakiyeyi yazıp kaydedin'}</span>
        <label class="btn">3. Dosya seç<input type="file" id="ex_dosya" accept=".xlsx" hidden></label><b id="ex_ad"></b></div>
      <div id="ex_govde"><div class="bilgi">${urun ? 'Önce eksik alış faturalarınızı girin. Sayımı <b>ana birimle</b> yazın. Kaydetmeden önce sonuçları göreceksiniz.'
        : 'Programdaki faturaları devreden bakiyeye <b>katmayın</b>, iki kez sayılır. Kaydetmeden önce sonuçları göreceksiniz.'}</div></div>
      ${son ? `<div class="ex-son"><span class="soluk">Son aktarım: ${zaman(son.zaman)} · ${son.sayi} kayıt · ${esc(son.dosya || '')}</span> <button class="kucuk" id="ex_geri">Geri al</button></div>` : ''}`,
    dugmeler: [{ metin: 'Vazgeç', tikla: k => k() }, { metin: 'Aktar', sinif: 'ana', tikla: async (k, el) => {
      const b = $('footer .ana', el);
      if (!sonuc || b.disabled) return;
      b.disabled = true;
      try {
        const r = await POST('aktarim', { tur, ad: dosya.ad, veri: dosya.veri, imza: sonuc.imza });
        k(); bildir(`${r.sayi} kayıt aktarıldı. Geri almak için yine "Excel'den aktar"a basın.`, false, 6000); yenile();
      } catch (e) { b.disabled = false; bildir(e.message, true); }
    } }],
  });
  const el = m.arka, aktar = $('footer .ana', el);
  aktar.hidden = true;
  const geri = $('#ex_geri', el);
  if (geri) geri.onclick = async () => {
    if (!await eminMisin(`Son aktarım (${son.sayi} kayıt) geri alınsın mı?`, { evet: 'Evet, geri al' })) return;
    const r = await dene(() => POST(`aktarim/${son.id}/geri-al`, {}));
    m.kapat(); yenile();
    bildir(r.kalan.length ? `Geri alındı. İşlem gördüğü için silinmeyenler: ${r.kalan.join(', ')}` : 'Aktarım geri alındı.', false, 6000);
  };
  const sec = async f => {
    const bu = ++surum;
    sonuc = null; aktar.hidden = true;
    $('#ex_ad', el).textContent = f.name;
    $('#ex_govde', el).innerHTML = '<div class="bos">Okunuyor…</div>';
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('Yalnız .xlsx dosyası okunur. Excel\'de "Farklı kaydet" ile .xlsx seçin.');
      if (f.size > 10 * 1024 * 1024) throw new Error("Dosya 10 MB'tan büyük olamaz.");
      const d = { ad: f.name, veri: await dosyaOku(f) };
      const r = await POST('aktarim/onizle', { tur, ...d });
      if (bu !== surum) return;
      dosya = d; sonuc = r;
      $('#ex_govde', el).innerHTML = excelOnizleme(r, urun);
      const n = r.plan.filter(p => p.islem === 'yeni' || p.islem === 'guncelle').length;
      aktar.hidden = !n; aktar.textContent = `${n} kaydı aktar`;
    } catch (e) {
      if (bu !== surum) return;
      const mesaj = e.message || 'Dosya okunamadı. Excel\'de açıksa kapatıp yeniden seçin.';
      $('#ex_govde', el).innerHTML = `<div class="uyari-kutu">${esc(mesaj)}</div>`; bildir(mesaj, true);
    }
  };
  // Aynı dosya düzeltilip yeniden seçilebilsin diye her seçimde sıfırlanır
  $('#ex_dosya', el).onchange = e => { const f = e.target.files[0]; if (f) sec(f).finally(() => { e.target.value = ''; }); };
}
const EXCEL_ALAN = { kod: 'kod', alis_fiyat: 'alış fiyatı', satis_fiyat: 'satış fiyatı', kritik_stok: 'kritik stok', yetkili: 'yetkili', telefon: 'telefon', eposta: 'e-posta',
  adres: 'adres', vergi_dairesi: 'vergi dairesi', vergi_no: 'vergi no' };
function excelOnizleme(r, urun) {
  const say = t => r.plan.filter(p => p.islem === t).length;
  const rozet = (n, ad, renk) => n ? `<span class="etiket ${renk}">${n} ${ad}</span>` : '';
  const oncelik = { hata: 0, guncelle: 1, yeni: 2 };
  const satirlar = r.plan.filter(p => p.islem !== 'ayni' || p.uyari.length).sort((a, b) => (oncelik[a.islem] ?? 3) - (oncelik[b.islem] ?? 3) || a.satir - b.satir);
  const yap = p => {
    if (p.islem === 'hata') return `<span class="negatif">${esc(p.hata)} <b>Atlanır.</b></span>`;
    const l = [], si = p.stok_islem;
    if (p.islem === 'yeni') l.push(`<b>Yeni ${urun ? 'ürün' : 'cari'}</b>`);
    if (si) l.push(si.tur === 'giris' ? `Açılış <b>${sayi(si.miktar)}</b> (${tarih(si.tarih)})` : `Sayım farkı <b>${si.miktar > 0 ? '+' : ''}${sayi(si.miktar)}</b> (bugün)`);
    if (p.devir) l.push(`Devreden <b>${para(p.devir.tutar)}</b> ${p.devir.tur === 'borc' ? 'alacağımız' : 'borcumuz'}${p.devir.vade ? ' · vade ' + tarih(p.devir.vade) : ''}`);
    const dolan = Object.keys(p.dolan || {});
    if (dolan.length) l.push('Tamamlanan: ' + dolan.map(a => EXCEL_ALAN[a] || a).join(', '));
    if (p.islem === 'ayni') l.push('<span class="soluk">Değişiklik yok</span>');
    return l.join(' · ') + p.uyari.map(u => `<div class="ex-uyari">⚠ ${esc(u)}</div>`).join('');
  };
  const bak = v => v == null ? '' : v ? `${para(Math.abs(v))} <small class="soluk">${v > 0 ? 'alacağımız' : 'borcumuz'}</small>` : para(0);
  const kol = [{ b: 'Satır', d: p => `<span class="soluk">${p.satir}</span>` }, { b: urun ? 'Ürün' : 'Ünvan', d: p => `<b>${esc(p.ad || '—')}</b>` },
    ...(urun ? [
      { b: 'Programda', s: 'sag', d: p => p.islem === 'hata' ? '' : p.islem === 'yeni' ? 'yok' : `<span class="${p.stok < 0 ? 'negatif' : ''}">${sayi(p.stok)}</span> ${esc(p.birim)}` },
      { b: 'Sayılan', s: 'sag', d: p => p.sayilan == null ? '' : `${sayi(p.sayilan)} ${esc(p.birim)}` },
      { b: 'Alış fiyatı', s: 'sag', d: p => p.alis == null ? '' : para(p.alis) }]
      : [{ b: 'Şu anki bakiye', s: 'sag', d: p => p.islem === 'hata' ? '' : bak(p.bakiye) }, { b: 'Yeni bakiye', s: 'sag', d: p => bak(p.yeni_bakiye) }]),
    { b: 'Sonuç', d: yap }];
  const o = r.once, s = r.sonra, satir = (ad, a, b) => `<div><span class="soluk">${ad}</span> ${a} → <b>${b}</b></div>`;
  return `<div class="ex-rozet">${rozet(say('hata'), 'hatalı, atlanacak', 'kirmizi')}${rozet(say('guncelle'), 'güncellenecek', 'yesil')}${rozet(say('yeni'), 'yeni', 'mavi')}${rozet(say('ayni'), 'değişmeyen', '')}</div>
    ${o ? `<div class="ex-kar">${satir('Eksi stoklu ürün', o.eksi, s.eksi)}${satir('Maliyeti bilinmeyen satış', para(o.bilinmeyen), para(s.bilinmeyen))}${satir('Brüt kâr (bütün dönem)', para(o.brut_kar), para(s.brut_kar))}</div>` : ''}
    ${tablo(kol, satirlar, { bos: 'Değişecek kayıt yok.' })}`;
}

// ------------------------------------------------------------------ Belge listeleri
const BELGE_LISTE_AD = { teklif: 'Teklifler', hepsi: 'Siparişler', satis_siparis: 'Müşteri siparişleri', alis_siparis: 'Tedarikçi siparişleri',
  satis_fatura: 'Satış faturaları', perakende_fatura: 'Perakende satış fişleri', alis_fatura: 'Alış faturaları', satis_iade: 'Satıştan iadeler', alis_iade: 'Alıştan iadeler' };
/* Belgeyi sorup siler (kopyası Silinenler'de durur). Silindiyse true */
async function belgeSil(id) {
  const b = await dene(() => GET('belgeler/' + id));
  const etki = b.tur === 'teklif' ? '' : b.tur.endsWith('siparis') ? '' : carisizFis(b) ? ' Stoktan çıkan ürünler geri girer.' : ' Stoktan ve cari hesaptan çıkar.';
  const n = (b.odemeler || []).length;
  const odeme = n && perakendeIade(b) ? `\nGeri verilen para kasaya geri yazılır: ${b.odemeler.map(o => `${para(o.tutar)} (${o.hesap_ad || ''})`).join(', ')}.` : n && carisizFis(b) ? `\nFişin parası da çıkar: ${b.odemeler.map(o => `${o.yontem_ad} ${para(o.tutar)} (${o.hesap_ad || ''})`).join(', ')}.` : n ? `\nBu belgeden girilen ${satisFaturaMi(b.tur) ? 'tahsilat' : 'ödeme'} (${n}) silinmez, caride kalır.` : '';
  const neden = await silNedeni(`${TUR_AD[b.tur]} ${b.no} silinsin mi?${etki}${odeme}`);
  if (neden === null) return false;
  try { await DEL(`belgeler/${id}?neden=${encodeURIComponent(neden)}`); } catch (e) { bildir(e.message, true); return false; }
  bildir(`${b.no} silindi. "Silinenler" bölümünden geri alabilirsiniz.`);
  return true;
}
/* Aynı sayfada sekme olan listeler */
const BELGE_SEKME = [
  [['satis_fatura', 'Satış faturaları', 'yesil', 'fatura'], ['satis_iade', 'Satıştan iadeler', 'kirmizi', 'gerial']],
  [['alis_fatura', 'Alış faturaları', 'turuncu', 'fatura'], ['alis_iade', 'Alıştan iadeler', 'kirmizi', 'gerial']],
  [['hepsi', 'Tüm siparişler', 'lacivert', 'pano'], ['satis_siparis', 'Müşteri siparişleri', 'mor', 'pano'], ['alis_siparis', 'Tedarikçi siparişleri', 'turuncu', 'pano']],
];
async function sayfaBelgeler(grup, q = {}) {
  const sekme = grup === 'teklif' ? 'teklif' : (q.t || (grup === 'siparis' ? 'satis_siparis' : 'satis_fatura'));
  const bekleyen = grup === 'siparis' && q.g === 'bekleyen';
  const baslik = bekleyen ? 'Teslim bekleyen kalemler' : BELGE_LISTE_AD[sekme];
  // "Tüm siparişler": müşteri ve tedarikçi siparişleri birlikte; yeni belge düğmesi müşteri siparişi açar
  const yeniTur = sekme === 'hepsi' ? 'satis_siparis' : sekme;
  const turler = sekme === 'hepsi' ? ['satis_siparis', 'alis_siparis'] : [sekme];
  icerik().innerHTML = `<div class="ust"><h1>${baslik}</h1><div class="ust-dugmeler">${grup === 'siparis' ? (bekleyen ? `<a class="btn" href="#/belgeler/siparis?t=${sekme}" data-ikonlu>← Siparişler</a>`
      : `<a class="btn" href="#/belgeler/siparis?g=bekleyen&t=${sekme}">Teslim bekleyen kalemler</a>`) : ''}${(() => {
      // Yalnız açık sekmenin belgesi oluşturulur: alış faturalarında yalnız "Alış faturası oluştur" gibi
      const [ad, renk] = { satis_fatura: ['Satış faturası oluştur', 'r-yesil'], perakende_fatura: ['Perakende satış fişi oluştur', 'r-yesil'], alis_fatura: ['Alış faturası oluştur', 'r-turuncu'],
        satis_iade: ['Satıştan iade oluştur', 'r-kirmizi'], alis_iade: ['Alıştan iade oluştur', 'r-kirmizi'],
        satis_siparis: ['Müşteri siparişi oluştur', 'r-mor'], alis_siparis: ['Tedarikçi siparişi oluştur', 'r-turuncu'],
        teklif: ['Yeni teklif', ''] }[yeniTur] || ['Yeni ' + TUR_AD[yeniTur].toLocaleLowerCase('tr'), ''];
      return `<a class="btn ${renk ? 'renkli ' + renk : 'ana'}" href="#/belge/yeni/${yeniTur}">+ ${ad}</a>`;
    })()}
    <a class="btn" href="#/listeler?t=${LISTE_SIPARIS_ESLE[grup]}${grup === 'teklif' ? '' : '&on=' + yeniTur}">Liste yazdır</a></div></div><div id="govde"></div>`;
  menuIsaretle(sekme);
  const grupSekme = bekleyen ? null : BELGE_SEKME.find(g => g.some(([k]) => k === sekme));
  if (grupSekme) $('#icerik > .ust').insertAdjacentHTML('afterend', renkSekme(grupSekme.filter(([k]) => k === 'hepsi' || belgeGorur(k)), sekme, k => `#/belgeler/${grup}?t=${k}`));

  if (bekleyen) {
    const kalemler = (await Promise.all(turler.map(t => GET('rapor/acik-siparisler?tur=' + t)))).flat().sort((x, y) => String(x.tarih).localeCompare(String(y.tarih)));
    $('#govde').innerHTML = `<p class="soluk">Açık siparişlerde henüz teslim edilmemiş tüm kalemler. Satıra tıklayıp siparişten teslimat yapabilirsiniz.</p>` + tablo([
      { b: 'Sipariş', d: k => `<b>${esc(k.no)}</b> <small class="soluk">${tarih(k.tarih)}</small>` },
      { b: 'Cari', d: k => esc(k.cari_unvan) },
      { b: 'Ürün', d: k => esc(k.aciklama) },
      { b: 'Sipariş', s: 'sag', d: k => sayi(k.miktar) },
      { b: 'Teslim edilen', s: 'sag', d: k => sayi(k.teslim) },
      { b: 'Kalan', s: 'sag', d: k => `<b class="negatif">${sayi(k.kalan)}</b> ${esc(k.birim || '')}` },
      { b: 'Teslim tarihi', d: k => `<span class="${k.vade_tarihi && k.vade_tarihi < bugun() ? 'negatif' : ''}">${tarih(k.vade_tarihi)}</span>` },
    ], kalemler, { link: k => '#/belge/' + k.belge_id, bos: 'Teslim bekleyen kalem yok.' });
    $$('#govde .tablo-kutu').forEach(x => x.classList.add('dar-liste'));
    linkleriBagla();
    return;
  }

  const belgeler = (await Promise.all(turler.map(t => GET('belgeler?tur=' + t)))).flat();
  const durumlar = grup === 'teklif' ? ['beklemede', 'kabul', 'red'] : grup === 'siparis' ? ['acik', 'kismi', 'tamamlandi', 'iptal'] : null;
  const iadeListesi = iadeMi(sekme), resmiListesi = resmiVar({ tur: sekme });
  $('#govde').innerHTML = `${iadeListesi ? `<p class="soluk" style="margin-top:-6px">İade faturasını en kolay ilgili faturanın içindeki <b>${sekme === 'satis_iade' ? 'İade al' : 'İade et'}</b> düğmesiyle oluşturursunuz; kalemler ve miktarlar faturadan gelir.</p>` : ''}
    <div class="arac"><input class="ara" id="ara" placeholder="Belge no veya cari ile ara…">
    ${iadeListesi ? '<select id="durum" style="display:none"><option value=""></option></select>' : durumlar ? `<select id="durum"><option value="">Tüm durumlar</option>${durumlar.map(d => `<option value="${d}">${DURUM[d][0]}</option>`).join('')}</select>` :
      `<select id="durum"><option value="">Tümü</option><option value="acik">Ödenmemiş / kısmi</option><option value="gecikmis">Vadesi geçmiş</option><option value="kapali">Kapanmış</option></select>`}
    ${resmiListesi ? `<select id="resmi"><option value="">Resmî fatura: hepsi</option><option value="yok">${sekme === 'alis_fatura' ? 'Gelmedi' : 'Kesilmedi'}</option><option value="kismi">Kısmen</option><option value="tamam">${sekme === 'alis_fatura' ? 'Geldi' : 'Kesildi'}</option></select>` : ''}
    <input type="month" id="ay" title="Ay filtresi">
    <small class="soluk">Sıralamak için sütun başlığına tıklayın</small></div><div id="liste"></div>`;
  // Başlığa tıklayınca sıralama (bütün fatura, fiş, iade, teklif ve sipariş listelerinde):
  // No ve tarih: en yeni üstte · Cari: A→Z · Tutar ve kalan: büyükten küçüğe · Durum: A→Z. Aynı başlığa yeniden tıklamak tersine çevirir.
  const durumAdi = b => iadeListesi ? 'İade' : durumlar ? (DURUM[b.durum] || [b.durum || ''])[0] : (b.kalan <= 0.009 ? 'Kapandı' : b.kalan < b.genel_toplam - 0.009 ? 'Kısmi' : 'Açık');
  const SIRALAYICI = {
    no: (a, b) => String(b.no || '').localeCompare(String(a.no || ''), 'tr', { numeric: true }),
    tarih: (a, b) => String(b.tarih).localeCompare(String(a.tarih)) || String(b.olusturma || '').localeCompare(String(a.olusturma || '')) || b.id - a.id,
    cari: (a, b) => trSirala(a.cari_unvan, b.cari_unvan) || String(b.tarih).localeCompare(String(a.tarih)),
    tutar: (a, b) => b.genel_toplam - a.genel_toplam,
    kalan: (a, b) => b.kalan - a.kalan,
    durum: (a, b) => trSirala(durumAdi(a), durumAdi(b)),
  };
  const siraAnahtari = 'belge_liste_sira_' + sekme;
  let sira = JSON.parse(localStorage.getItem(siraAnahtari) || 'null') || { k: 'tarih', yon: 1 };
  const ciz = () => {
    const ara = $('#ara').value.trim(), durum = $('#durum').value, ay = $('#ay').value;
    const f = belgeler.filter(b => aramaUyar(ara, b.no, b.cari_unvan) &&
      (!ay || b.tarih.startsWith(ay)) && (!resmiListesi || !$('#resmi').value || resmiDurum(b) === $('#resmi').value) &&
      (!durum || (durumlar ? b.durum === durum :
        durum === 'acik' ? b.kalan > 0.009 : durum === 'kapali' ? b.kalan <= 0.009 : (b.kalan > 0.009 && b.vade_tarihi && b.vade_tarihi < bugun()))));
    f.sort((a, b) => sira.yon * (SIRALAYICI[sira.k] || SIRALAYICI.tarih)(a, b));
    const kol = [
      { b: '', s: 'ac-isaret', d: () => '+' },
      { b: 'No', k: 'no', d: b => `<b>${esc(b.no)}</b>${sekme === 'hepsi' ? ` <small class="soluk">${b.tur === 'alis_siparis' ? 'Tedarikçi' : 'Müşteri'}</small>` : ''}` },
      { b: 'Tarih', k: 'tarih', d: b => tarih(b.tarih) },
      { b: 'Cari', k: 'cari', d: b => esc(b.cari_unvan) },
      { b: 'Tutar', k: 'tutar', s: 'sag', d: b => para(b.genel_toplam) },
    ];
    if (iadeListesi) kol.push({ b: 'Durum', d: () => etiket('İade', 'turuncu') });
    else if (durumlar) kol.push({ b: 'Durum', k: 'durum', d: b => durumEtiket(b.durum) });
    else kol.push({ b: 'Kalan', k: 'kalan', s: 'sag', d: b => b.kalan > 0.009 ? para(b.kalan) : '' }, { b: 'Durum', k: 'durum', d: odemeEtiket });
    if (resmiListesi) kol.push({ b: 'R.Fat', s: 'orta', d: resmiRozet });
    kol.push({ b: '', s: 'sag satir-islem', d: b => `<a class="btn kucuk satir-git" href="#/belge/${b.id}">Git</a> <button class="kucuk cek-diger" type="button" data-bdiger="${b.id}" aria-haspopup="menu" aria-label="${esc(b.no)} diğer işlemler" data-ikonlu>Diğer ▾</button>` });
    $('#liste').innerHTML = tablo(kol, f, {
      link: b => 'B' + b.id, bos: 'Kayıt yok.', siralama: sira,
      alt: f.length ? [{}, { d: `${f.length} belge` }, {}, {}, { s: 'sag', d: para(f.reduce((s, b) => s + b.genel_toplam, 0)) }, ...(durumlar || iadeListesi ? [{}] : [{ s: 'sag', d: para(f.reduce((s, b) => s + Math.max(0, b.kalan), 0)) }, {}]), ...(resmiListesi ? [{}] : []), {}] : null,
    }).replace(/data-href="B(\d+)"/g, 'data-bid="$1" title="İçeriğini görmek için tıklayın"');
    // Satıra tıklayınca içerik altında açılır; belgeye "Git" ile gidilir
    $$('#liste tr[data-bid]').forEach(tr => tr.addEventListener('click', e => {
      if (e.target.closest('button, a')) return;
      satirOnizle(tr, 'belge:' + tr.dataset.bid, () => { location.hash = '#/belge/' + tr.dataset.bid; });
    }));
    $$('#liste [data-bdiger]').forEach(x => x.onclick = e => {
      e.stopPropagation();
      const bid = +x.dataset.bdiger;
      digerMenu(x, [
        ...(belgeYazar(sekme) ? [['Düzenle', () => { location.hash = `#/belge/${bid}/duzenle`; }]] : []),
        ['Yazdır / Gönder', async () => belgeGonder(await dene(() => GET('belgeler/' + bid)))],
        ...(!belgeYazar(sekme) ? [] : [['Sil', async () => { if (await belgeSil(bid)) { const k = belgeler.findIndex(b => b.id === bid); if (k >= 0) belgeler.splice(k, 1); ciz(); } }, 'tehlike']]),
      ]);
    });
    $$('#liste th[data-sira]').forEach(th => th.onclick = () => {
      sira = sira.k === th.dataset.sira ? { k: sira.k, yon: -sira.yon } : { k: th.dataset.sira, yon: 1 };
      localStorage.setItem(siraAnahtari, JSON.stringify(sira));
      ciz();
    });
    $$('#liste .tablo-kutu').forEach(x => x.classList.add('dar-liste'));
    linkleriBagla();
  };
  ['ara', 'durum', 'ay', ...(resmiListesi ? ['resmi'] : [])].forEach(id => $('#' + id).addEventListener('input', ciz));
  ciz();
}

// ------------------------------------------------------------------ Belge görüntüleme
/* Teslimatlar / iadeler: her belge bir satır; tıklayınca altında hangi üründen ne kadar teslim edildiği açılır.
   Sayfa değişmez; ilgili belgeye gitmek isteyen "Belgeyi aç" bağlantısını kullanır. */
function teslimatlarHtml(b, baslik) {
  const gruplar = [];
  b.teslimatlar.forEach(t => {
    let g = gruplar.find(x => x.belge_id === t.belge_id);
    if (!g) gruplar.push(g = { belge_id: t.belge_id, tur: t.tur, no: t.no, tarih: t.tarih, kalemler: [] });
    const k = b.kalemler.find(x => x.id === t.kaynak_kalem_id) || {};
    g.kalemler.push({ ad: k.aciklama || '', birim: k.birim || '', miktar: t.miktar });
  });
  gruplar.sort((x, y) => (x.tarih + x.belge_id > y.tarih + y.belge_id ? 1 : -1));
  return `<div class="kart teslimat-kart"><h2>${baslik} <small class="soluk">(${gruplar.length}) · ayrıntı için satıra tıklayın</small></h2>
    <table class="teslimat-liste"><thead><tr><th>#</th><th>Tarih</th><th>Belge</th><th>Ürünler</th><th></th></tr></thead><tbody>
    ${gruplar.map((g, i) => `<tr class="tsl-satir" data-tsl="${g.belge_id}"><td>${i + 1}</td><td>${tarih(g.tarih)}</td><td>${esc(TUR_AD[g.tur])} <b>${esc(g.no)}</b></td>
        <td class="soluk">${g.kalemler.length} kalem · ${esc(g.kalemler.map(k => k.ad).join(', ')).slice(0, 60)}</td><td class="tsl-ok">▸</td></tr>
      <tr class="tsl-detay" hidden><td></td><td colspan="4"><div class="tsl-ic">
        ${g.kalemler.map(k => `<div><span>${esc(k.ad)}</span><b>${sayi(k.miktar)} ${esc(k.birim)}</b></div>`).join('')}
        <a href="#/belge/${g.belge_id}" class="tsl-git">${esc(TUR_AD[g.tur])} ${esc(g.no)} belgesini aç ↗</a></div></td></tr>`).join('')}
    </tbody></table></div>`;
}
async function sayfaBelge(id, q = {}) {
  const b = await GET('belgeler/' + id);
  const grup = grupTur(b.tur);
  menuIsaretle(b.tur); document.body.dataset.bt = b.tur.startsWith('alis') ? 'a' : 's'; document.body.dataset.degismez = degistirir(b) ? '' : 1; document.body.dataset.gizli = b.genel_toplam == null ? 1 : '';
  const siparisMi = grup === 'siparis', teklifMi = grup === 'teklif', faturaMi = b.tur.endsWith('fatura'), iade = iadeMi(b.tur);
  const satisMi = !b.tur.startsWith('alis');
  const iadeEdilebilir = faturaMi && b.kalemler.some(k => k.kalan > 0.0001);
  const listeLink = `#/belgeler/${grup}${grup !== 'teklif' ? '?t=' + b.tur : ''}`;
  const tamamlandi = b.kalemler.every(k => k.kalan <= 0.0001);

  // Önde yalnız asıl iş, Yazdır ve Düzenle; kalanlar "Diğer ▾" menüsünde
  let anaDugmeler = '';
  if (teklifMi) {
    anaDugmeler = `<button class="ana" data-donustur="satis_siparis" ${tamamlandi ? 'disabled' : ''}>Siparişe çevir</button>
      <button data-donustur="satis_fatura" ${tamamlandi ? 'disabled' : ''}>Doğrudan faturala</button>
      ${b.durum === 'beklemede' ? '<button data-durum="red">Reddedildi</button>'
        : b.durum === 'red' ? '<button data-durum="beklemede" class="t-yesil">↺ Reddi kaldır, yeniden işleme al</button>'
        : '<button data-durum="beklemede">Bekliyor yap</button>'}`;
  } else if (siparisMi) {
    const hedef = b.tur === 'satis_siparis' ? 'satis_fatura' : 'alis_fatura';
    anaDugmeler = b.durum === 'iptal' ? '<button data-durum="ac">Siparişi yeniden aç</button>' :
      `${!tamamlandi ? `<button class="ana" data-donustur="${hedef}">${b.tur === 'satis_siparis' ? 'Teslim et / Faturala' : 'Teslim al / Faturala'}</button>` : ''}
       ${b.kalemler.some(k => k.kalan > 0.0001 || +k.iptal_miktar > 0) ? '<button id="vazgec" class="vazgec-btn">↩ Vazgeçilen ürün</button>' : ''}
       ${b.durum !== 'tamamlandi' ? '<button data-durum="iptal">Siparişi kapat</button>' : ''}`;
  } else if (faturaMi) {
    const al = Math.min(b.kalan, kendiKalan(b));
    anaDugmeler = (carisizFis(b) ? '' : al > 0.009 ? '' : b.bagli_odenen > 0.009 ? (fz => `<span class="fatura-alindi ${fz > 0.009 ? 'fazla' : ''}">${fz > 0.009 ? '⚠' : '✓'} ${para(b.bagli_odenen)} bu faturadan ${satisFaturaMi(b.tur) ? 'alındı' : 'ödendi'}${fz > 0.009 ? ` · ${para(fz)} fazla` : ''}</span>`)(r2(b.bagli_odenen - b.genel_toplam + (b.iade_toplam || 0))) : '')
      + (iadeEdilebilir ? `<button data-donustur="${satisFaturaMi(b.tur) ? 'satis_iade' : 'alis_iade'}">${satisFaturaMi(b.tur) ? 'İade al' : 'İade et'}</button>` : '');
  }

  // Akış satırı: Teklif → Sipariş → Fatura
  const akis = [];
  if (b.kaynak_belge_id) akis.push(`<a href="#/belge/${b.kaynak_belge_id}">${TUR_AD[b.kaynak_tur]} ${esc(b.kaynak_no)}</a>`);
  akis.push(`<b>${TUR_AD[b.tur]} ${esc(b.no)}</b>`);
  if (b.turetilen.length) akis.push(b.turetilen.map(d => `<a href="#/belge/${d.id}">${TUR_AD[d.tur]} ${esc(d.no)}</a>`).join(', '));

  const teslimKolonlari = siparisMi || (faturaMi && b.kalemler.some(k => k.aktarilan > 0));
  const kalemKolon = [
    { b: '#', s: 'orta soluk', d: k => k.sira },
    { b: 'Ürün / Açıklama', d: k => esc(k.aciklama) + (k.satir_notu ? `<br><small class="soluk">${esc(k.satir_notu)}</small>` : '') },
  ];
  const kilit = teklifMi ? (b.kilit || []) : [];
  const kilitAd = kilit.map(d => `${TUR_AD[d.tur]} ${d.no}`).join(', ');
  const vazgecVar = siparisMi && b.kalemler.some(k => +k.iptal_miktar > 0);
  if (vazgecVar) {
    kalemKolon.push(
      { b: 'Sipariş', s: 'sag', d: k => `${sayi(+k.miktar + +k.iptal_miktar)} ${esc(k.birim || '')}` },
      { b: 'Vazgeçilen', s: 'sag', d: k => +k.iptal_miktar > 0 ? `<b class="vazgec-sayi">−${sayi(k.iptal_miktar)}</b>` : '<span class="soluk">—</span>' },
      { b: satisMi ? 'Teslim edilen' : 'Teslim alınan', s: 'sag', d: k => sayi(k.aktarilan) },
      { b: 'Kalan', s: 'sag', d: k => k.kalan > 0.0001 ? `<b class="negatif">${sayi(k.kalan)}</b>` : '<span class="pozitif">✓</span>' },
      { b: '', d: k => `<div class="ilerleme"><span style="width:${+k.miktar > 0 ? Math.min(100, k.aktarilan / k.miktar * 100) : 100}%"></span></div>` },
    );
  } else if (teslimKolonlari) {
    const ad = teklifMi ? ['Teklif', 'Teslim edilen'] : faturaMi ? ['Fatura', 'İade edilen'] : ['Sipariş', satisMi ? 'Teslim edilen' : 'Teslim alınan'];
    kalemKolon.push(
      { b: ad[0], s: 'sag', d: k => `${sayi(k.miktar)} ${esc(k.birim || '')}` },
      { b: ad[1], s: 'sag', d: k => sayi(k.aktarilan) },
      { b: 'Kalan', s: 'sag', d: k => k.kalan > 0.0001 ? `<b class="negatif">${sayi(k.kalan)}</b>` : '<span class="pozitif">✓</span>' },
      { b: '', d: k => `<div class="ilerleme"><span style="width:${Math.min(100, k.aktarilan / k.miktar * 100)}%"></span></div>` },
    );
  } else {
    kalemKolon.push({ b: 'Miktar', s: 'sag', d: k => `${sayi(k.miktar)} ${esc(k.birim || '')}${k.birim2 ? `<br><small class="soluk">${esc(ikinciMiktar(k))}</small>` : ''}` });
  }
  kalemKolon.push(
    { b: 'Birim fiyat', s: 'sag', d: k => para(k.birim_fiyat) + (k.kdv_dahil ? '<br><small class="soluk">KDV dahil</small>' : '') },
    { b: 'İsk.', s: 'sag', d: k => k.iskonto_orani ? '%' + sayi(k.iskonto_orani) : '' },
    { b: 'KDV', s: 'sag', d: k => '%' + sayi(k.kdv_orani) },
    { b: 'Tutar', s: 'sag', d: k => para(k.toplam) },
  );

  const tarihEtiket = { teklif: 'Geçerlilik', siparis: 'Teslim tarihi', fatura: 'Vade' }[grup];
  // Bu belgenin carisi açık cariyse: geri bağlantısı cariye döner, ekran cari renginde kalır
  const ac = acikCari(), cariBaglam = ac && ac.id === b.cari_id;
  const cariDon = cariBaglam ? '#' + ac.adres : '#/cari/' + b.cari_id;
  const listeAd = BELGE_LISTE_AD[b.tur];
  icerik().innerHTML = `
    <div class="ed-ust bl-ust">${carisizFis(b) ? '' : `<a class="serit-geri" href="${cariDon}">← Cari sayfası</a>`}<a class="serit-geri" href="${listeLink}">← Tüm ${listeAd.toLocaleLowerCase('tr')}</a>
      <h1 class="ed-ad">${esc(TUR_AD[b.tur])} <small>${esc(b.no)}</small></h1></div>
    <div class="belge-arac">
      <div class="ba-ana">${anaDugmeler}
</div>
      <div class="ba-diger"><button class="t-silsade" id="sil">Sil</button><button id="evrak_btn" class="t-acik" title="Belgeye görsel / evrak ekle">📎 Evraklar</button>${iadeMi(b.tur) ? '' : '<button id="kopyala" class="t-acik" data-ikonlu title="Bu belgenin aynısını aynı ya da başka bir cariye hazırla">⧉ Kopyala</button>'}
        ${kilit.length ? `<button id="kilitli_duzenle" class="kilitli" title="Bu teklif ${esc(kilitAd)} belgesine çevrildi">🔒 Düzenle</button>`
          : `<a class="btn" href="#/belge/${b.id}/duzenle">Düzenle</a>`}<div class="acilir yz-menu"><button id="yazdir" class="acilir-dugme" aria-haspopup="menu">Yazdır / Gönder ▾</button>
          <div class="acilir-menu">${YZ_SECENEK(siparisMi).map(([k, h]) => `<button data-yz="${k}" data-ikonlu>${h}</button>`).join('')}</div></div></div>
    </div>
    ${teklifMi && b.durum === 'red' ? `<div class="red-bandi">Bu teklif <b>reddedildi</b> olarak işaretli. Müşteri vazgeçtiyse <b>"↺ Reddi kaldır, yeniden işleme al"</b> düğmesiyle teklifi yeniden açabilir, düzenleyebilir ve siparişe çevirebilirsiniz.</div>` : ''}
    ${siparisMi && b.durum !== 'iptal' && !tamamlandi ? `<div class="bilgi" style="background:#f3f7fc;border:1px solid #d8e5f5;border-radius:8px;padding:10px 14px;margin-bottom:14px">
      Bu siparişi parça parça teslim edebilirsiniz. <b>${b.tur === 'satis_siparis' ? 'Teslim et / Faturala' : 'Teslim al / Faturala'}</b> düğmesine basın, her kalem için bu sefer verilen miktarı yazın. Kalan miktar siparişte açık kalır.
      Müşteri bir üründen vazgeçtiyse miktarı düzenlemeyin; <b>↩ Vazgeçilen ürün</b> düğmesini kullanın, iz kalır.</div>` : ''}
    <div class="ed-iki bl-iki kb-renk-${teklifMi ? 'teklif' : siparisMi ? 'siparis' : iade ? 'iade' : satisMi ? 'satis' : 'alis'}">
    <div class="ed-sol">
      <section class="ed-pan ed-cari"><h2>${carisizFis(b) ? esc(b.cari_unvan) : `<a href="#/cari/${b.cari_id}" title="Cariyi aç">${esc(b.cari_unvan)}</a>`}</h2>${carisizFis(b) ? '<div hidden></div>' : `<div class="ed-ic"><div class="kb-cari-bilgi">${cariSatirlari({ adres: b.cari_adres, telefon: b.cari_telefon, vergi_dairesi: b.cari_vergi_dairesi, vergi_no: b.cari_vergi_no })}</div></div>`}</section>
      <section class="ed-pan"><h2>${{ teklif: 'Teklif', siparis: 'Sipariş' }[grup] || (carisizFis(b) ? 'Fiş' : iade ? 'İade' : 'Fatura')} bilgileri <span class="bl-durum">${b.durum ? durumEtiket(b.durum) : iade ? etiket('İade', 'turuncu') : odemeEtiket(b)}</span></h2><div class="ed-ic">
        <table class="bl-bilgi"><tbody>
          <tr><th>Belge no</th><td><b>${esc(b.no)}</b></td></tr>
          <tr><th>Tarih</th><td>${tarih(b.tarih)}</td></tr>
          ${carisizFis(b) ? '' : `<tr><th>${tarihEtiket}</th><td>${tarih(b.vade_tarihi) || '—'}</td></tr>`}
          <tr><th>Fiyatlar</th><td>${b.kalemler.every(k => k.kdv_dahil) ? 'KDV dahil' : b.kalemler.some(k => k.kdv_dahil) ? 'Satıra göre' : 'KDV hariç'}</td></tr>
          <tr><th>Kayıt</th><td>${zaman(b.olusturma) || '—'}</td></tr>
        </tbody></table>
        ${b.aciklama ? `<div class="bk-aciklama"><small>Açıklama</small>${esc(b.aciklama)}</div>` : ''}
        ${akis.length > 1 ? `<div class="bk-akis">${akis.join(' <span class="ok">→</span> ')}</div>` : ''}
        ${resmiBant(b)}
        <div id="evrak_serit"></div>
      </div></section>
    </div>
    <div class="bl-sag">
    <section class="ed-pan ed-urun"><h2>Ürünler</h2><div class="ed-ic">
    ${tablo(kalemKolon, b.kalemler)}
    <div class="toplam-yan">
    ${faturaMi && !carisizFis(b) && kendiKalan(b) > 0.009 ? `<button class="yesil toplam-tahsil" id="odeme3"><span>${satisFaturaMi(b.tur) ? 'Tahsilat yap' : 'Ödeme yap'}</span><small>cariye işlenir</small></button>` : ''}
    <div class="toplamlar">
      <div><span>Ara toplam</span><span>${para(b.ara_toplam)}</span></div>
      ${b.iskonto_toplam ? `<div><span>İskonto</span><span>-${para(b.iskonto_toplam)}</span></div>` : ''}
      ${kdvOranSatirlari(b.kalemler || [], k => k.kdv_tutari)}
      ${b.tevkifat_tutari > 0 ? `<div><span>Tevkif edilen KDV (${tevkifatYaz(b.tevkifat_orani)})</span><span>-${para(b.tevkifat_tutari)}</span></div>` : ''}
      <div class="genel"><span>Genel toplam</span><span>${para(b.genel_toplam)}</span></div>
      ${faturaMi && b.iade_toplam > 0 ? `<div><span>İade edilen</span><span>-${para(b.iade_toplam)}</span></div>` : ''}
      ${faturaMi ? `<div title="Carinin ödemeleri tarih sırasıyla en eski borçtan düşülür"><span>${satisFaturaMi(b.tur) ? 'Alınan' : 'Ödenen'}</span><span class="pozitif">${para(b.odenen)}</span></div>
        <div class="kalin"><span>Kalan</span><span class="${b.kalan > 0.009 ? 'negatif' : 'pozitif'}">${b.kalan > 0.009 ? para(b.kalan) : 'Kapandı ✓'}</span></div>${b.bagli_odenen > 0.009 && b.kalan > kendiKalan(b) + 0.009 ? '<small class="soluk acik-neden">Cari hesapta daha eski borç var; para önce onu kapattı.</small>' : ''}` : ''}
    </div></div>
    </div></section>
    ${iade ? `<div class="bilgi" style="background:#fdf6ea;border:1px solid #f1dcb4;border-radius:8px;padding:10px 14px;margin-top:14px">
      ${perakendeIade(b) ? ((b.odemeler || []).length ? `Ürünler stoka geri girdi. Geri verilen para: ${b.odemeler.map(o => `<b>${para(o.tutar)}</b> · ${esc(o.hesap_ad || '')}`).join(', ')}.` : '<b>Bu iadede geri verilen para kasadan düşülmemiş.</b> <button class="kucuk" id="iade_para">Geri verilen parayı kaydet</button>')
      : `Bu iade ${b.tur === 'satis_iade' ? 'müşterinin borcundan düşüldü ve ürünler stoka geri girdi' : 'tedarikçiye borcunuzdan düşüldü ve ürünler stoktan çıktı'}.
      Para ${b.tur === 'satis_iade' ? 'geri ödendiyse cari sayfasından <b>Ödeme yap</b>' : 'geri alındıysa cari sayfasından <b>Tahsilat al</b>'} ile kaydedin.`}</div>` : ''}
    ${b.teslimatlar.length && !teklifMi ? teslimatlarHtml(b, faturaMi ? 'İadeler' : 'Teslimatlar') : ''}
    ${(b.vazgecilenler || []).length ? `<div class="kart vazgec-kart"><h2>Vazgeçilenler <small class="soluk">(${b.vazgecilenler.length}) · siparişten düşülen ürünlerin izi</small></h2>
      <table class="teslimat-liste"><thead><tr><th>Zaman</th><th>Ürün</th><th>Değişiklik</th><th>Neden</th></tr></thead><tbody>
      ${b.vazgecilenler.map(v => { const k = b.kalemler.find(x => x.id === v.kalem_id) || {}, fark = r2(v.yeni - v.eski);
        return `<tr><td>${zaman(v.zaman)}</td><td>${esc(v.aciklama || k.aciklama || '')}</td>
          <td>${fark > 0 ? `<b class="vazgec-sayi">${sayi(fark)} ${esc(k.birim || '')} vazgeçildi</b>` : `<b class="pozitif">${sayi(-fark)} ${esc(k.birim || '')} geri alındı</b>`}</td>
          <td>${esc(v.neden || '')}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
    ${faturaMi && b.genel_toplam != null ? `<div class="kart" style="margin-top:20px"><h2>${carisizFis(b) ? 'Fişin ödemesi <small class="soluk">(değiştirmek için fişi düzenleyin)</small>' : `Bu faturadan girilen ${satisFaturaMi(b.tur) ? 'tahsilatlar' : 'ödemeler'} <small class="soluk">(cariye işlendi)</small>`}</h2>${tablo([
      { b: 'Tarih', d: o => tarih(o.tarih) },
      { b: 'Şekil', d: o => etiket(o.yontem_ad || '', o.sayilir === false ? 'kirmizi' : 'mavi') + (o.durum && o.durum !== 'portfoyde' ? ' ' + etiket((CEK_DURUM[o.durum] || [''])[0]) : '') },
      { b: 'Hesap / Ayrıntı', d: o => esc([o.hesap_ad, o.aciklama].filter(Boolean).join(' · ')) },
      { b: 'Tutar', s: 'sag', d: o => para(o.tutar) }], b.odemeler,
      { bos: 'Henüz ödeme kaydı yok.', link: o => `O${o.kaynak}-${o.id}` }).replace(/data-href="O(\w+)-(\d+)"/g, 'data-odeme="$1-$2"')}</div>` : ''}
    </div></div>`;

  $$('[data-tsl]').forEach(tr => tr.addEventListener('click', e => {
    if (e.target.closest('a')) return;  // "Belgeyi aç" bağlantısı kendi işini yapar
    const acik = tr.classList.toggle('acik');
    const detay = tr.nextElementSibling; detay.hidden = !acik;
  }));
  $$('[data-donustur]').forEach(btn => btn.onclick = () => donusturModal(b, btn.dataset.donustur));
  $$('[data-durum]').forEach(btn => btn.onclick = async () => {
    if (btn.dataset.durum === 'iptal' && !(await eminMisin('Sipariş kapatılsın mı? Kalan kalemler teslim edilmeyecek. Sipariş silinmez, sonra yeniden açabilirsiniz.', { evet: 'Evet, kapat' }))) return;
    await dene(() => POST(`belgeler/${b.id}/durum`, { durum: btn.dataset.durum })); yenile();
  });
  if ($('#rf_tik')) {
    const yeniResmi = async () => { const ok = await resmiPencere([b]); if (ok) bildir('Fatura bilgisi kaydedildi.'); yenile(); };
    $('#rf_tik').onchange = async e => {
      if (e.target.checked) return yeniResmi();
      const tek = (b.resmi || []).length === 1 ? b.resmi[0] : null;
      if (tek) { await resmiPencere([b], tek); yenile(); } else { bildir('Kaldırmak için yandaki fatura kaydına basın.', false, 5000); e.target.checked = true; }
    };
    if ($('#rf_ekle')) $('#rf_ekle').onclick = yeniResmi;
    $$('[data-rf]').forEach(x => x.onclick = async () => { if (await resmiPencere([b], b.resmi.find(f => f.id === +x.dataset.rf))) { bildir('Güncellendi.'); } yenile(); });
  }
  if ($('#kopyala')) $('#kopyala').onclick = () => belgeKopyala(b);
  ['#odeme', '#odeme2', '#odeme3'].forEach(s => { if ($(s)) $(s).onclick = () => tahsilatModal(b); });
  // Tahsilat / ödeme satırı: tıklayınca altında küçük ayrıntı açılır; "Aç / düzenle ↗" ile işleme gidilir
  $$('tr[data-odeme]').forEach(tr => tr.addEventListener('click', e => {
    if (e.target.closest('.onizle-satir')) return;
    const [kaynak, oid] = tr.dataset.odeme.split('-');
    const anahtar = (kaynak === 'hareket' || kaynak === 'fis' ? kaynak : 'cek') + ':' + oid;
    satirOnizle(tr, anahtar, async () => {
      let r = null;
      if (kaynak === 'hareket' && carisizFis(b)) { location.hash = `#/belge/${b.id}/duzenle`; return; }
      if (kaynak === 'hareket') r = await hareketDuzenle(await GET('hareketler/' + oid));
      else if (kaynak === 'fis') r = await cariFisFormu(null, await GET('cari_fisler/' + oid));
      else { const k = await GET('cekler/' + oid).catch(() => null); location.hash = k ? `#/cekler?yon=${k.yon}&cek=${k.id}` : '#/cekler?yon=' + (satisFaturaMi(b.tur) ? 'alinan' : 'verilen'); return; }
      if (r) yenile();
    });
  }));
  // Fatura yeni kaydedildiyse tahsilat penceresini hemen aç
  // Kayıttan hemen sonra "✓ Kaydedildi" penceresi: Yazdır · Tahsilat yap · Yeni belge seçenekleri
  if (q.kaydedildi === '1' || q.tahsilat === '1' || q.gonder === '1') {
    history.replaceState(null, '', '#/belge/' + b.id);
    kayitPenceresi(b);
  }
  acilirMenuler();
  $$('[data-yz]').forEach(x => x.onclick = () => { x.closest('.acilir').classList.remove('acik');
    belgeGonder(b, x.dataset.yz === 'teslim' ? { sablon: 'siparis_f', islem: 'yazdir' } : { islem: x.dataset.yz }); });
  $('#evrak_btn').onclick = () => evrakPenceresi('belge', b.id, `${TUR_AD[b.tur]} ${b.no}`, () => evrakSeridi('belge', b.id, $('#evrak_serit')));
  evrakSeridi('belge', b.id, $('#evrak_serit'));
  if ($('#teslim_durumu')) $('#teslim_durumu').onclick = () => belgeGonder(b, { sablon: 'siparis_f' });
  if ($('#vazgec')) $('#vazgec').onclick = () => vazgecModal(b);
  if ($('#kilitli_duzenle')) $('#kilitli_duzenle').onclick = () => {
    bildir(`Bu teklif ${kilitAd} belgesine çevrildi; teklif değiştirilemez. Değişikliği o belgede yapın.`, true);
    const bant = $('.kilit-bandi'); if (bant) { bant.scrollIntoView({ block: 'center', behavior: 'smooth' }); bant.classList.remove('salla'); void bant.offsetWidth; bant.classList.add('salla'); }
  };
  $('#sil').onclick = async () => { if (await belgeSil(b.id)) location.hash = cariBaglam ? cariDon : listeLink; };
  if (cariBaglam) { icerik().classList.add('cari-modu'); menuIsaretle(null); acikCariMenu(true); }
  linkleriBagla();
}

/* Siparişte vazgeçilen ürün: satır silinmez, vazgeçilen ayrı yazılır; sipariş sayfasında izi kalır. */
function vazgecModal(b) {
  const satirlar = b.kalemler.map(k => ({ k, ilk: r2(+k.miktar + +k.iptal_miktar), en: r2(+k.miktar + +k.iptal_miktar - +k.aktarilan) }));
  const govde = `<div class="bilgi">Müşteri bir üründen vazgeçtiyse <b>toplam vazgeçilen</b> miktarı yazın. Satır silinmez: sipariş, vazgeçilen, teslim edilen ve kalan ayrı görünür.
      Teslim edilmiş üründen vazgeçilemez (onun için iade kullanılır). Yanlış girdiyseniz sayıyı düşürün; geri alınmış olur.</div>
    <div class="tablo-kutu"><table><thead><tr><th>Ürün</th><th class="sag">Sipariş</th><th class="sag">Teslim edilen</th><th class="sag" style="width:130px">Vazgeçilen</th><th class="sag">Kalan</th></tr></thead><tbody>
    ${satirlar.map(({ k, ilk, en }) => `<tr><td>${esc(k.aciklama)}</td><td class="sag">${sayi(ilk)} ${esc(k.birim || '')}</td><td class="sag">${sayi(k.aktarilan)}</td>
      <td class="sag"><input type="text" inputmode="decimal" class="hesap" data-vz="${k.id}" data-en="${en}" data-ilk="${ilk}" data-tes="${k.aktarilan}"
        value="${sayiYaz(+k.iptal_miktar, 4)}" style="text-align:right" ${en <= 0.0001 ? 'disabled title="Tamamı teslim edildi"' : ''}></td>
      <td class="sag" data-vzkalan="${k.id}"><b>${sayi(k.kalan)}</b></td></tr>`).join('')}</tbody></table></div>
    <div class="alanlar" style="margin-top:12px"><div class="tam"><label>Neden (isteğe bağlı)</label><input id="vz_neden" placeholder="ör. müşteri 3 adedinden vazgeçti"></div></div>`;
  const m = modalAc({ baslik: `Vazgeçilen ürün: ${TUR_AD[b.tur]} ${b.no}`, govde, genis: true, dugmeler: [
    { metin: 'Kapat', tikla: k => k() },
    { metin: 'Kaydet', sinif: 'ana', tikla: async (kapat, el) => {
      const girdiler = $$('[data-vz]', el);
      const hatali = girdiler.find(i => { const v = hesapla(i.value); return Number.isNaN(v) || v < 0 || v > +i.dataset.en + 1e-9; });
      if (hatali) { bildir(`Vazgeçilen 0 ile ${sayi(+hatali.dataset.en)} arasında olmalı.`, true); hatali.focus(); return; }
      const kalemler = girdiler.map(i => ({ kalem_id: +i.dataset.vz, iptal: +hesapla(i.value) || 0 }));
      try { await POST(`belgeler/${b.id}/vazgec`, { kalemler, neden: $('#vz_neden', el).value }); kapat(); bildir('Vazgeçilen ürün kaydedildi.'); yenile(); }
      catch (e) { bildir(e.message, true); }
    } }] });
  m.arka.addEventListener('input', e => {
    const i = e.target.closest('[data-vz]'); if (!i) return;
    const v = +hesapla(i.value) || 0;
    $(`[data-vzkalan="${i.dataset.vz}"]`, m.arka).innerHTML = `<b>${sayi(Math.max(0, +i.dataset.ilk - v - +i.dataset.tes))}</b>`;
  });
}

/* Eski perakende iadede kasadan düşülmemiş para */
document.addEventListener('click', async e => {
  if (!e.target.closest('#iade_para')) return;
  const b = await GET('belgeler/' + (/#\/belge\/(\d+)/.exec(location.hash) || [])[1]);
  if (await iadeParaFormu(b)) { bildir('Geri verilen para kaydedildi.'); yenile(); }
});
async function iadeParaFormu(b) {
  const hesaplar = await hesapListesi();
  return formModal({ baslik: 'Geri verilen para', bilgi: `${esc(b.no)} iadesinin <b>${para(b.genel_toplam)}</b> tutarı seçtiğiniz hesaptan, ${tarih(b.tarih)} tarihiyle çıkar.`,
    alanlar: [{ ad: 'hesap_id', etiket: 'Para nereden geri verildi?', tip: 'select', secenekler: hesapSecenek(hesaplar), bosSecenek: 'Seçin…', zorunlu: true, tam: true }],
    kaydet: v => POST(`belgeler/${b.id}/iade-odeme`, { hesap_id: +v.hesap_id }) });
}

/* Teklif → sipariş/fatura, sipariş → fatura. Kalem kalem miktar seçilir (parça teslimat). */
async function donusturModal(b, hedef) {
  const paraIade = hedef === 'satis_iade' && b.cari_unvan === PERAKENDE_CARI, hesaplar = paraIade ? await hesapListesi() : [];
  const ilkHesap = paraIade && ((b.odemeler || []).find(o => o.hesap_id) || {}).hesap_id;
  const teslimMi = b.tur.endsWith('siparis'), iadeIslemi = iadeMi(hedef);
  const baslik = iadeIslemi ? (hedef === 'satis_iade' ? 'İade al (satıştan iade)' : 'İade et (alıştan iade)')
    : teslimMi ? (b.tur === 'satis_siparis' ? 'Teslim et / Faturala' : 'Teslim al / Faturala') : (hedef === 'satis_siparis' ? 'Siparişe çevir' : 'Faturaya çevir');
  const acik = b.kalemler.filter(k => k.kalan > 0.0001);
  const sutun = iadeIslemi ? ['Fatura', 'Önceden iade', 'İade edilebilir', 'İade miktarı']
    : teslimMi ? ['Sipariş', 'Önceden teslim', 'Kalan', 'Şimdi teslim'] : ['Teklif', 'Aktarılan', 'Kalan', 'Aktarılacak'];
  const govde = `<div class="bilgi">${iadeIslemi
    ? (hedef === 'satis_iade' ? 'Müşterinin geri getirdiği ürünlerin miktarını yazın; iade edilmeyen kaleme <b>0</b> bırakın. Kaydettiğinizde ürünler stoka girer, ' + (paraIade ? 'para seçtiğiniz hesaptan çıkar.' : 'tutar müşterinin borcundan düşer.')
      : 'Tedarikçiye geri gönderdiğiniz ürünlerin miktarını yazın; iade edilmeyen kaleme <b>0</b> bırakın. Kaydettiğinizde ürünler stoktan çıkar, tutar tedarikçiye borcunuzdan düşer.')
    : teslimMi
    ? 'Bu sefer teslim ettiğiniz miktarları yazın. Teslim etmediğiniz kaleme <b>0</b> yazın; kalan miktar siparişte açık kalır. Kaydettiğinizde fatura oluşur ve stok düşer.'
    : 'Müşterinin kabul ettiği kalemleri ve miktarları seçin. Almadığı kaleme <b>0</b> yazın.'}</div>
    <div class="alanlar" style="margin-bottom:12px"><div><label>Tarih</label><input type="date" id="d_tarih" value="${bugun()}"></div>
      ${iadeIslemi ? '<div><label>Not</label><input id="d_not" placeholder="ör. hasarlı geldi"></div>' + (paraIade ? `<div class="tam"><label>Para nereden geri verildi? *</label><select id="d_hesap"><option value="">Seçin…</option>${hesapSecenek(hesaplar).map(([v, t]) => `<option value="${v}" ${v === ilkHesap ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>` : '') : hedef.endsWith('fatura') ? `<div><label>Vade (isteğe bağlı)</label><input type="date" id="d_vade"></div>` : `<div><label>Teslim tarihi (isteğe bağlı)</label><input type="date" id="d_vade"></div>`}</div>
    <div class="tablo-kutu"><table class="sik-donustur"><thead><tr><th>Ürün</th>${sutun.map((s, i) => `<th class="sag"${i === 3 ? ' style="width:130px"' : ''}>${s}</th>`).join('')}</tr></thead>
    <tbody>${acik.map(k => `<tr><td>${esc(k.aciklama)} <small class="soluk">${sayi(k.miktar)} ${esc(k.birim || 'birim')} × ${iadeIslemi ? 'bu faturadaki fiyat ' : ''}${para(k.birim_fiyat)}${k.kdv_dahil ? ' (KDV dahil)' : ''}</small>
        ${iadeIslemi && k.urun_id ? `<br><a href="javascript:void 0" class="not-ac" data-gecmis="${k.urun_id}" data-ad="${esc(k.aciklama)}">Geçmiş fiyatlar ›</a>` : ''}</td>
      <td class="sag">${sayi(k.miktar)}</td><td class="sag">${sayi(k.aktarilan)}</td><td class="sag"><b>${sayi(k.kalan)}</b></td>
      <td class="sag"><input type="text" inputmode="decimal" class="hesap" data-kalem="${k.id}" data-kalan="${k.kalan}" value="${iadeIslemi ? '0' : sayiYaz(k.kalan, 4)}" style="text-align:right"></td></tr>`).join('')}</tbody></table></div>
    ${iadeIslemi ? '<div class="fiyat-gecmis" id="d_fiyat" style="margin-top:12px"><div class="soluk">Bir üründeki "Geçmiş fiyatlar" bağlantısına basınca bu ürünü bu cariye ve diğer carilere kaça verdiğiniz burada görünür.</div></div>' : ''}
    <div style="display:flex;gap:8px;margin-top:10px"><button class="kucuk" id="d_hepsi">Hepsini doldur</button><button class="kucuk" id="d_sifir">Hepsini sıfırla</button>
      <span style="margin-left:auto" class="kalin" id="d_toplam"></span></div>`;
  const m = modalAc({
    baslik, govde, genis: true, dugmeler: [
      { metin: 'Vazgeç', tikla: k => k() },
      { metin: iadeIslemi ? 'İade faturasını oluştur' : teslimMi ? 'Faturayı oluştur' : `${TUR_AD[hedef]} oluştur`, sinif: 'ana', tikla: async (kapat, el) => {
        const hatali = $$('[data-kalem]', el).find(i => Number.isNaN(hesapla(i.value)));
        if (hatali) { bildir('Geçersiz işlem. Örnek: 15*3 veya 25-12', true); hatali.focus(); return; }
        const kalemler = $$('[data-kalem]', el).map(i => ({ kalem_id: +i.dataset.kalem, miktar: +hesapla(i.value) || 0 }));
        if (!kalemler.some(k => k.miktar > 0)) { bildir('En az bir kaleme miktar girin.', true); return; }
        const fazla = $$('[data-kalem]', el).find(i => (+hesapla(i.value) || 0) > +i.dataset.kalan + 1e-9);
        if (fazla) { bildir('Kalan miktardan fazla girilemez.', true); fazla.focus(); return; }
        if (paraIade && !$('#d_hesap', el).value) { bildir('Paranın nereden geri verildiğini seçin.', true); hataIsaret($('#d_hesap', el).parentNode); return; }
        const hedefFatura = hedef === 'fatura' ? (b.tur === 'satis_siparis' ? 'satis_fatura' : 'alis_fatura') : hedef;
        if (!(await stokEksiUyari(hedefFatura, kalemler.map(x => ({ urun_id: (b.kalemler.find(k => k.id === x.kalem_id) || {}).urun_id, miktar: x.miktar }))))) return;
        if (hedefFatura === 'satis_fatura' && !(await limitUyari(b.cari_id, r2(kalemler.reduce((t, x) => { const k = b.kalemler.find(y => y.id === x.kalem_id); return t + k.toplam / k.miktar * x.miktar; }, 0))))) return;
        try {
          const yeni = await POST(`belgeler/${b.id}/donustur`, { hedef, kalemler, iade_hesap_id: paraIade ? +$('#d_hesap', el).value : undefined, tarih: $('#d_tarih', el).value,
            vade_tarihi: ($('#d_vade', el) || {}).value || null, aciklama: iadeIslemi ? (($('#d_not', el) || {}).value || `${b.no} faturasından iade`) : undefined });
          kapat(); bildir(`${TUR_AD[yeni.tur]} ${yeni.no} oluşturuldu.`);
          location.hash = '#/belge/' + yeni.id + '?kaydedildi=1';
        } catch (e) { bildir(e.message, true); }
      } },
    ],
  });
  const el = m.arka;
  const toplamGoster = () => {
    let t = 0;
    $$('[data-kalem]', el).forEach(i => {
      const k = b.kalemler.find(x => x.id === +i.dataset.kalem);
      t += k.toplam / k.miktar * (+hesapla(i.value) || 0);
    });
    $('#d_toplam', el).textContent = 'Tutar: ' + para(t);
  };
  $$('[data-kalem]', el).forEach(i => i.addEventListener('input', toplamGoster));
  $('#d_hepsi', el).onclick = () => { $$('[data-kalem]', el).forEach(i => { i.value = i.dataset.kalan; }); toplamGoster(); };
  $('#d_sifir', el).onclick = () => { $$('[data-kalem]', el).forEach(i => { i.value = 0; }); toplamGoster(); };
  toplamGoster();
  // İadede: ürünün bu cariye ve diğer carilere geçmiş fiyatları
  $$('[data-gecmis]', el).forEach(a => a.onclick = async () => {
    const yon = b.tur.startsWith('alis') ? 'alis' : 'satis';
    const r = await GET(`urun-fiyatlari?urun_id=${a.dataset.gecmis}&cari_id=${b.cari_id}&yon=${yon}`);
    $('#d_fiyat', el).innerHTML = fiyatGecmisiHtml(r, a.dataset.ad, yon === 'satis' ? 'verilen' : 'alınan', b.id);
  });
  const ilk = $('[data-kalem]', el); if (ilk) { ilk.focus(); ilk.select(); }
}
/* --- Çek ciro zinciri --- */
const ciroListesi = c => { try { return JSON.parse(c.cirolar || '[]'); } catch (e) { return []; } };
/* Keşideciden bize verene kadar zincir: Keşideci → ciranta 1 → … → (bize veren cari) [→ bizim ciro ettiğimiz] */
function ciroZinciriHtml(c, uzun = false) {
  const cirolar = ciroListesi(c);
  if (!c.kesideci && !cirolar.length && !c.ciro_cari_unvan) return '';
  const halka = [c.kesideci && `<span class="cz-kesideci" title="Keşideci">${esc(c.kesideci)}</span>`,
    ...cirolar.map(x => `<span title="Ciranta">${esc(x)}</span>`),
    c.yon === 'alinan' && c.cari_unvan && cirolar[cirolar.length - 1] !== c.cari_unvan ? `<span title="Bize veren">${esc(c.cari_unvan)}</span>` : '',
    c.ciro_cari_unvan ? `<span class="cz-biz" title="Bizim ciro ettiğimiz">${esc(c.ciro_cari_unvan)}</span>` : ''].filter(Boolean);
  return `<div class="ciro-zinciri ${uzun ? 'uzun' : ''}">${uzun ? '<small>Ciro zinciri</small>' : ''}${halka.join('<i>→</i>')}</div>`;
}

/* --- Toplu çek / senet bordrosu: adet, ilk vade ve aralık verilir; satırlar sıralanır, tek tek değiştirilebilir, tek seferde kaydedilir --- */
async function cekBordrosu({ yon = 'alinan', cari_id = '' } = {}) {
  const cariler = await cariListesi();
  return new Promise(coz => {
    let satirlar = [];
    const m = modalAc({
      baslik: 'Toplu çek / senet bordrosu', genis: 'cok',
      govde: `<div class="alanlar bordro-ust">
          <div><label>Yön</label><select id="bd_yon"><option value="alinan">Alınan (müşteriden)</option><option value="verilen">Verilen (tedarikçiye)</option></select></div>
          <div><label>Türü</label><select id="bd_tur"><option value="cek">Çek</option><option value="senet">Senet</option></select></div>
          <div class="tam"><label>Cari *</label><select id="bd_cari"><option value="">Seçin…</option>${cariSecenek(cariler).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('')}</select></div>
          <div><label>Adet</label><input id="bd_adet" type="number" min="0" max="120" value="0"></div>
          <div><label>İlk vade</label><input id="bd_vade" type="date" value="${gunEkle(bugun(), 30)}"></div>
          <div><label>Aralık</label><select id="bd_aralik"><option value="1a">Her ay</option><option value="2a">2 ayda bir</option><option value="3a">3 ayda bir</option>
            <option value="15g">15 günde bir</option><option value="7g">Haftada bir</option></select></div>
          <div><label>Tutar</label><input id="bd_tutar" class="hesap sayi" inputmode="decimal"></div>
          <div><label>Tutar şekli</label><select id="bd_tutar_sekli"><option value="her">Her çek bu tutar</option><option value="toplam">Toplamı eşit böl</option></select></div>
          <div><label>İlk çek / senet no</label><input id="bd_no" placeholder="ör. 1234501 (sırayla artar)"></div>
          <div><label>Banka / şube</label><input id="bd_banka"></div>
          <div><label>Alış / veriliş tarihi</label><input id="bd_tarih" type="date" value="${bugun()}"></div>
          <div class="tam"><label>Keşideci (çeki yazan; boşsa carinin kendisi)</label><input id="bd_kesideci"></div>
          <div class="tam"><label>Açıklama</label><input id="bd_aciklama"></div>
        </div>
        <div class="bordro-arac"><button class="t-mavi" id="bd_olustur">↓ Bordroyu oluştur</button><span class="soluk">Oluşan satırlarda vade, tutar ve numarayı tek tek değiştirebilirsiniz.</span>
          <label class="btn t-acik bd-evrak" title="Seçilen dosyalar bordrodaki her çeke eklenir">📎 Bütün çeklere evrak<input type="file" id="bd_ortak" multiple accept="${EVRAK_TURLERI}" hidden></label>
          <span id="bd_ortak_say" class="soluk"></span></div>
        <div id="bd_tablo"></div>`,
      dugmeler: [{ metin: 'Vazgeç', tikla: k => { k(); coz(null); } }, { metin: 'Kaydet ve cariye işle', sinif: 'ana', tikla: async () => { if (await kaydet()) m.kapat(); } }],
      kapaninca: () => coz(null),
    });
    const el = m.arka;
    $('#bd_yon', el).value = yon; if (cari_id) $('#bd_cari', el).value = cari_id;
    const ayEkle = (iso, n) => { const d = new Date(iso + 'T12:00:00'), gun = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
      d.setDate(Math.min(gun, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return d.toISOString().slice(0, 10); };
    const noArtir = (no, n) => { const mt = String(no || '').match(/^(.*?)(\d+)$/); if (!mt) return no ? `${no}-${n + 1}` : ''; const s2 = String(+mt[2] + n); return mt[1] + s2.padStart(mt[2].length, '0'); };
    const ciz = () => {
      const top = satirlar.reduce((t, x) => t + (+x.tutar || 0), 0);
      $('#bd_tablo', el).innerHTML = satirlar.length ? `<table class="bordro-tablo"><thead><tr><th>#</th><th>Vade</th><th>No</th><th>Banka</th><th class="sag">Tutar</th><th></th></tr></thead>
        <tbody>${satirlar.map((x, i) => `<tr data-i="${i}"><td>${i + 1}</td><td><input type="date" data-b="vade" value="${esc(x.vade)}"></td>
          <td><input data-b="no" value="${esc(x.no || '')}"></td><td><input data-b="banka" value="${esc(x.banka || '')}"></td>
          <td><input class="hesap sayi" inputmode="decimal" data-b="tutar" value="${sayiYaz(x.tutar, 2)}"></td>
          <td class="bd-islem"><label class="btn kucuk t-acik" title="Bu çeke evrak / resim ekle">📎${(x.dosyalar || []).length ? ` ${x.dosyalar.length}` : ''}<input type="file" data-dosya multiple accept="${EVRAK_TURLERI}" hidden></label>
            <button class="kucuk tehlike" data-sil>✕</button></td></tr>`).join('')}</tbody>
        <tfoot><tr><td></td><td>${satirlar.length} adet</td><td colspan="2" id="bd_ort">${ortalamaVadeYaz()}</td><td class="sag"><b id="bd_toplam">${para(top)}</b></td><td></td></tr></tfoot></table>` : '';
    };
    $('#bd_olustur', el).onclick = () => {
      const adet = Math.min(120, +$('#bd_adet', el).value || 0);
      if (adet < 1) { bildir('Önce kaç tane çek / senet olacağını (Adet) yazın.', true); $('#bd_adet', el).focus(); return; }
      const vade = $('#bd_vade', el).value, ar = $('#bd_aralik', el).value;
      const tutar = hesapla($('#bd_tutar', el).value) || 0, toplamMi = $('#bd_tutar_sekli', el).value === 'toplam';
      if (!vade) { bildir('İlk vadeyi seçin.', true); return; }
      const parca = toplamMi ? Math.floor(tutar / adet * 100) / 100 : tutar;
      satirlar = Array.from({ length: adet }, (_, i) => ({
        vade: ar.endsWith('a') ? ayEkle(vade, i * parseInt(ar)) : gunEkle(vade, i * parseInt(ar)),
        no: noArtir($('#bd_no', el).value.trim(), i), banka: $('#bd_banka', el).value.trim(),
        tutar: toplamMi && i === adet - 1 ? Math.round((tutar - parca * (adet - 1)) * 100) / 100 : parca,
      }));
      ciz();
    };
    $('#bd_tablo', el).addEventListener('input', e => {
      const tr = e.target.closest('tr[data-i]'); if (!tr || !e.target.dataset.b) return;
      const x = satirlar[+tr.dataset.i], b = e.target.dataset.b;
      x[b] = b === 'tutar' ? (hesapla(e.target.value) || 0) : e.target.value;
      $('#bd_toplam', el).textContent = para(satirlar.reduce((t, y) => t + (+y.tutar || 0), 0));
      $('#bd_ort', el).innerHTML = ortalamaVadeYaz();
    });
    // Satır evrakı: o çeke eklenecek dosyalar (kayıttan sonra yüklenir)
    $('#bd_tablo', el).addEventListener('change', e => {
      if (!e.target.matches('[data-dosya]')) return;
      const x = satirlar[+e.target.closest('tr').dataset.i];
      x.dosyalar = [...(x.dosyalar || []), ...e.target.files]; ciz();
    });
    let ortakDosyalar = [];
    $('#bd_ortak', el).onchange = e => { ortakDosyalar = [...ortakDosyalar, ...e.target.files];
      $('#bd_ortak_say', el).textContent = `${ortakDosyalar.length} dosya her çeke eklenecek`; };
    // Ortalama vade: tutara göre ağırlıklı (büyük çek ortalamayı daha çok etkiler)
    function ortalamaVadeYaz() {
      const gecerli = satirlar.filter(x => x.vade && +x.tutar > 0), top = gecerli.reduce((t, x) => t + +x.tutar, 0);
      if (!top) return '';
      const gun = d => Math.round((new Date(d + 'T12:00:00') - new Date(bugun() + 'T12:00:00')) / 864e5);
      const ort = Math.round(gecerli.reduce((t, x) => t + gun(x.vade) * +x.tutar, 0) / top);
      return `Ortalama vade: <b>${tarih(gunEkle(bugun(), ort))}</b> <small class="soluk">· bugünden ${ort} gün</small>`;
    }
    $('#bd_tablo', el).addEventListener('click', e => { const s2 = e.target.closest('[data-sil]'); if (!s2) return; satirlar.splice(+s2.closest('tr').dataset.i, 1); ciz(); });
    async function kaydet() {
      const cari = $('#bd_cari', el).value;
      if (!cari) { bildir('Cari seçin.', true); return false; }
      if (!satirlar.length) { bildir('Önce "Bordroyu oluştur" ile satırları oluşturun.', true); return false; }
      if (satirlar.some(x => !(+x.tutar > 0) || !x.vade)) { bildir('Her satırda vade ve sıfırdan büyük tutar olmalı.', true); return false; }
      try {
        const r = await POST('cekler/toplu', { yon: $('#bd_yon', el).value, tur: $('#bd_tur', el).value, cari_id: +cari, tarih: $('#bd_tarih', el).value,
          kesideci: $('#bd_kesideci', el).value.trim() || null, aciklama: $('#bd_aciklama', el).value.trim() || null, cekler: satirlar });
        // Evraklar: "bütün çeklere" seçilenler her çeke, satırda seçilenler o çeke yüklenir
        let yuklenen = 0;
        for (const [j, cek] of r.cekler.entries()) {
          for (const f of [...ortakDosyalar, ...(satirlar[j].dosyalar || [])]) {
            if (f.size > 20 * 1024 * 1024) continue;
            try { await POST('ekler', { kaynak: 'cek', kaynak_id: cek.id, ad: f.name, mime: f.type || 'application/octet-stream', veri: await dosyaOku(f) }); yuklenen++; }
            catch (e) { bildir(`${f.name}: ${e.message}`, true); }
          }
        }
        const cariAd = (cariler.find(c => String(c.id) === String(cari)) || {}).unvan || '';
        const turAd = $('#bd_tur', el).value === 'cek' ? 'çek' : 'senet', yonAd = $('#bd_yon', el).value;
        const ortYazi = ortalamaVadeYaz();
        setTimeout(() => topluKayitPenceresi({ adet: r.adet, toplam: r.toplam, turAd, yon: yonAd, cariId: +cari, cariAd, ortYazi, yuklenen, cekIdler: r.cekler.map(k => k.id),
          vadeler: satirlar.map(x => [x.vade, +x.tutar]) }), 360);
        coz(r); return true;
      } catch (e) { bildir(e.message, true); return false; }
    }
  });
}

/* --- Evraklar: kayda görsel / belge (teslim fişi, çek resmi, WhatsApp ekran görüntüsü…) yükleme ve görüntüleme --- */
const EVRAK_TURLERI = 'image/*,application/pdf,text/plain,.doc,.docx,.xls,.xlsx';
const dosyaOku = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
const boyutYaz = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const evrakKart = (e, sil = true) => `<div class="evrak" data-ek="${e.id}">
  ${e.mime.startsWith('image/') ? `<img src="/api/ek/${e.id}" alt="${esc(e.ad)}" loading="lazy">` : `<div class="evrak-dosya">${e.mime === 'application/pdf' ? 'PDF' : '📄'}</div>`}
  <div class="evrak-ad" title="${esc(e.ad)}">${esc(e.ad)}</div><small class="soluk">${boyutYaz(e.boyut || 0)} · ${tarih((e.olusturma || '').slice(0, 10))}</small>
  ${sil ? `<button class="kucuk tehlike evrak-sil" data-ek-sil="${e.id}" title="Evrakı sil">✕</button>` : ''}</div>`;
async function evrakYukle(kaynak, id, dosyalar) {
  let n = 0;
  for (const f of dosyalar) {
    if (f.size > 20 * 1024 * 1024) { bildir(`${f.name}: 20 MB'tan büyük, yüklenmedi.`, true); continue; }
    try { await POST('ekler', { kaynak, kaynak_id: id, ad: f.name, mime: f.type || 'application/octet-stream', veri: await dosyaOku(f) }); n++; }
    catch (e) { bildir(`${f.name}: ${e.message}`, true); }
  }
  if (n) bildir(`${n} evrak yüklendi.`);
}
function evrakGoster(e) {
  if (e.mime.startsWith('image/')) {
    modalAc({ baslik: e.ad, genis: 'cok', govde: `<div class="evrak-buyuk"><img src="/api/ek/${e.id}" alt="${esc(e.ad)}"></div>`,
      dugmeler: [{ metin: 'Yeni sekmede aç', tikla: k => { window.open('/api/ek/' + e.id, '_blank'); k(); } }, { metin: 'Kapat', tikla: k => k() }] });
  } else window.open('/api/ek/' + e.id, '_blank');
}
/* Kaydın altındaki küçük evrak şeridi (resimler küçük görünür, tıklayınca büyür) */
async function evrakSeridi(kaynak, id, kutu, kucuk = false) {
  if (!kutu) return;
  const ekler = await GET(`ekler?kaynak=${kaynak}&kaynak_id=${id}`).catch(() => []);
  kutu.innerHTML = ekler.length ? `<div class="${kucuk ? 'evrak-serit kucuk' : 'kart evrak-serit'}">${kucuk ? '' : `<h2>Evraklar <small class="soluk">(${ekler.length})</small></h2>`}
    <div class="evrak-izgara">${ekler.map(e => evrakKart(e, false)).join('')}</div></div>` : '';
  $$('[data-ek]', kutu).forEach(d => d.onclick = ev => { ev.stopPropagation(); evrakGoster(ekler.find(x => x.id === +d.dataset.ek)); });
}
/* Evrak penceresi: sürükle-bırak ya da "Dosya seç"; telefondan çekilen fotoğraf, PDF, WhatsApp ekran görüntüsü… */
async function evrakPenceresi(kaynak, id, baslik, sonra) {
  const m = modalAc({
    baslik: `Evraklar · ${baslik}`, genis: true,
    govde: `<label class="evrak-birak" id="ev_birak"><input type="file" id="ev_dosya" multiple accept="${EVRAK_TURLERI}" hidden>
        <b>📎 Görsel / evrak yükle</b><span>Dosyaları buraya sürükleyin ya da tıklayıp seçin</span>
        <small class="soluk">Çek resmi, teslim / tesellüm fişi, WhatsApp yazışması ekran görüntüsü, PDF… · en çok 20 MB</small></label>
      <div id="ev_liste" class="evrak-izgara"></div>`,
    dugmeler: [{ metin: 'Kapat', tikla: k => { k(); if (sonra) sonra(); } }],
    kapaninca: () => { if (sonra) sonra(); },
  });
  const el = m.arka;
  const ciz = async () => {
    const ekler = await GET(`ekler?kaynak=${kaynak}&kaynak_id=${id}`);
    $('#ev_liste', el).innerHTML = ekler.length ? ekler.map(e => evrakKart(e)).join('') : '<div class="soluk">Henüz evrak yok.</div>';
    $$('[data-ek]', el).forEach(d => d.onclick = ev => { if (ev.target.closest('[data-ek-sil]')) return; evrakGoster(ekler.find(x => x.id === +d.dataset.ek)); });
    $$('[data-ek-sil]', el).forEach(b => b.onclick = async ev => {
      ev.stopPropagation();
      if (!(await eminMisin('Bu evrak silinsin mi? Dosya kalıcı olarak silinir, geri alınamaz.', { evet: 'Evet, sil', kod: true }))) return;
      await dene(() => DEL('ekler/' + b.dataset.ekSil)); ciz();
    });
  };
  const yukle = async dosyalar => { if (!dosyalar.length) return; $('#ev_birak', el).classList.add('yukleniyor'); await evrakYukle(kaynak, id, dosyalar); $('#ev_birak', el).classList.remove('yukleniyor'); ciz(); };
  $('#ev_dosya', el).onchange = e => yukle([...e.target.files]);
  const birak = $('#ev_birak', el);
  ['dragenter', 'dragover'].forEach(t => birak.addEventListener(t, e => { e.preventDefault(); birak.classList.add('uzerinde'); }));
  ['dragleave', 'drop'].forEach(t => birak.addEventListener(t, e => { e.preventDefault(); birak.classList.remove('uzerinde'); }));
  birak.addEventListener('drop', e => yukle([...e.dataTransfer.files]));
  // Panodan yapıştır (ör. WhatsApp ekran görüntüsü kopyalanıp Ctrl+V)
  el.addEventListener('paste', e => { const f = [...(e.clipboardData || {}).files || []]; if (f.length) yukle(f); });
  ciz();
}

/* Fiyat geçmişi kutusu (iade penceresi): bu cariye / diğer carilere, KDV hariç ve iskonto sonrası */
function fiyatGecmisiHtml(r, ad, kim, buBelge) {
  const satirlar = (lst, cariGoster) => lst.length ? lst.slice(0, 6).map(x => `<div class="fg-satir" style="grid-template-columns:72px 1fr auto auto">
      <span>${tarih(x.tarih)}</span>${cariGoster ? `<span class="fg-cari">${esc(x.unvan)}</span>` : `<span>${esc(x.no)}${x.belge_id === buBelge ? ' <small class="soluk">(bu fatura)</small>' : ''}</span>`}
      <span class="soluk">${sayi(x.miktar)} ${esc(x.birim || '')}</span><b>${para(x.net_fiyat)}</b></div>`).join('') : '<div class="soluk">Kayıt yok.</div>';
  const ozet = Object.values(r.ozet || {})[0], buSon = (r.bu_cari || [])[0];
  return `<div class="fg-baslik"><b>${esc(ad)}</b> <small class="soluk">daha önce ${kim} fiyatlar (KDV hariç)</small></div>
    <div class="fs-kartlar fs-uc">${buSon ? `<div class="fs-kart fs-oncelik"><span>Bu cariye son</span><b>${para(buSon.net_fiyat)}</b><small>${tarih(buSon.tarih)}</small></div>` : ''}
      ${ozet ? `<div class="fs-kart"><span>En düşük</span><b>${para(ozet.en_az)}</b></div><div class="fs-kart"><span>Ortalama</span><b>${para(ozet.orta || ozet.ort)}</b><small>tipik fiyat</small></div>` : ''}</div>
    <details class="fs-bolum"><summary>Bu cariye verilen fiyatlar <small>(${(r.bu_cari || []).length})</small></summary>${satirlar(r.bu_cari, false)}</details>
    <details class="fs-bolum"><summary>Diğer carilere verilen fiyatlar <small>(${(r.diger || []).length})</small></summary>${satirlar(r.diger, true)}</details>`;
}
/* Birim birim özet: "Adet: 3 kez · ortalama … · en düşük … · en yüksek …" */
const fiyatOzetHtml = ozet => Object.entries(ozet || {}).map(([b, o]) =>
  `<div class="fg-ozet"><b>${esc(b || 'Birimsiz')}</b>: ${o.adet} kez · tipik <b>${para(o.orta || o.ort)}</b> · ortalama ${para(o.ort)} · en düşük ${para(o.en_az)} · en yüksek ${para(o.en_cok)}</div>`).join('');

// ------------------------------------------------------------------ Fatura tahsilatı / ödemesi
const ODEME_SEKILLERI = [['nakit', 'Nakit'], ['kart', 'Kredi kartı / POS'], ['havale', 'Havale / EFT'], ['cek', 'Çek'], ['senet', 'Senet'], ['virman', 'Virman']];
/* Faturayı bir ya da birden çok ödeme şekliyle kapatır (ör. bir kısmı nakit, kalanı çek). */
const alarmTutar = (girilen, borc, satis) => `<table class="alarm-tablo"><tbody><tr><td>Girilen tutar</td><td>${para(girilen)}</td></tr>
  <tr><td>${satis ? 'Carinin borcu (bu belge dahil)' : 'Borcumuz (bu belge dahil)'}</td><td>${para(borc)}</td></tr><tr class="alarm-fark"><td>FAZLA</td><td>${para(girilen - borc)}</td></tr></tbody></table>
  <p>Yanlış yazdıysanız geri dönüp düzeltin. Devam ederseniz fazlası ${satis ? 'carinin alacağına (avans)' : 'tedarikçide avans olarak'} yazılır.</p>`;
/* Faturanın kendi parasından alınmamış kısmı (tarih sırasından bağımsız): aynı fatura iki kez tahsil edilmesin */
const kendiKalan = b => r2(Math.max(0, (b.genel_toplam || 0) - (b.iade_toplam || 0) - (b.bagli_odenen || 0)));
const cariSayfasinda = id => location.hash.split('?')[0] === '#/cari/' + id;  // cari yalnız kendi sayfasından açılınca hazır gelir
/* b: fatura (tutarı hazır gelir). b yoksa cariden / ana sayfadan / kasadan: { tur: 'tahsilat' | 'odeme', cariId }. Kaydedilince kayıtları, vazgeçilince null verir. */
async function tahsilatModal(b, { yeniKayit, tur, cariId } = {}) {
  if (b) b = await GET('belgeler/' + b.id).catch(() => b);  // açık kalan sayfadaki eski tutarla ikinci kez alınmasın
  const satis = b ? satisFaturaMi(b.tur) : tur === 'tahsilat';
  let cid = b ? b.cari_id : +cariId || 0;
  const [hesaplar, cariler] = await Promise.all([hesapListesi(), cariListesi()]);
  if (!hesaplar.length) { bildir('Önce Kasa ve Banka ekranından bir hesap açın.', true); return null; }
  let cari = cid ? await GET('cariler/' + cid).catch(() => null) : null;
  const cariSabit = !b && cari && cariSayfasinda(cid);  // carinin sayfasından açıldı: cari yeniden sorulmaz
  let bitir; const bekle = new Promise(r => { bitir = r; });
  // Cari bakiye: + ise cari bize borçlu, - ise biz cariye borçluyuz. Satışta müşterinin, alışta bizim toplam borcumuz gösterilir
  const borcHesap = () => cari ? r2(satis ? cari.bakiye : -cari.bakiye) : null;
  let toplamBorc = borcHesap();
  // Önerilen tutar: bu faturadan henüz alınmayan; carinin borcu daha azsa borcun tamamı
  const kalanim = b ? kendiKalan(b) : 0, varsayilan = !b ? null : toplamBorc != null && toplamBorc > 0.009 && toplamBorc < kalanim ? toplamBorc : kalanim;
  const uygunHesap = y => uygunHesaplar(hesaplar, y, satis);  // kart: tahsilatta POS, ödemede kredi kartı
  const yeniSatir = tutar => ({ yontem: 'nakit', tutar, hesap_id: (uygunHesap('nakit')[0] || {}).id, no: '', banka: '', vade: gunEkle(bugun(), 30), hedef_cari_id: '', aciklama: '' });
  const S = [yeniSatir(varsayilan)];
  const ad = satis ? 'Tahsilat' : 'Ödeme';
  const borcKutu = () => toplamBorc == null ? '' : `<div class="ozet ozet-cari ${toplamBorc > 0.009 ? 'tutar-sec' : ''}" data-tutar="${toplamBorc > 0.009 ? toplamBorc : ''}" title="${toplamBorc > 0.009 ? `Tıklayın: bu tutar ${satis ? 'tahsilat' : 'ödeme'} tutarına yazılır` : ''}"><div class="e">${b ? 'Bu fatura dahil ' : ''}${satis ? (b ? 'toplam cari borcu' : 'Carinin toplam borcu') : (b ? 'tedarikçiye toplam borcumuz' : 'Cariye toplam borcumuz')}</div>
          <div class="d ${toplamBorc > 0.009 ? 'negatif' : 'pozitif'}" style="font-size:18px">${toplamBorc < -0.009 ? (satis ? 'Cari alacaklı: ' : 'Cari bize borçlu: ') + para(-toplamBorc) : para(toplamBorc)}</div>${toplamBorc > 0.009 ? '<small class="soluk">tıkla, tutara yaz</small>' : ''}</div>`;
  const m = modalAc({
    baslik: b ? `${ad}: ${TUR_AD[b.tur]} ${b.no} — ${b.cari_unvan}` : (satis ? 'Tahsilat al' : 'Ödeme yap') + (cariSabit ? ': ' + cari.unvan : ''), genis: true, kapaninca: () => bitir(null), sinif: 'kagit-modal ' + (satis ? 'km-tahsilat' : 'km-odeme'),
    govde: `${b || cariSabit ? '' : `<div class="alanlar" style="grid-template-columns:1fr;margin-bottom:10px"><div><label>Cari *</label><select id="t_cari"><option value="">Seçin…</option>${
        cariler.filter(c => c.unvan !== PERAKENDE_CARI).map(c => `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${esc(c.unvan)}</option>`).join('')}</select></div></div>`}
      <div class="izgara tahsil-iki" style="margin-bottom:12px" id="t_kutular">
        ${b ? `<div class="ozet tutar-sec" data-tutar="${b.genel_toplam}" title="Tıklayın: bu tutar ${satis ? 'tahsilat' : 'ödeme'} tutarına yazılır"><div class="e">Bu fatura tutarı</div><div class="d" style="font-size:18px">${para(b.genel_toplam)}</div><small class="soluk">tıkla, tutara yaz</small></div>` : ''}
        ${borcKutu()}</div>
      <div class="alanlar" style="grid-template-columns:200px 1fr;margin-bottom:10px"><div><label>Tarih</label><input type="date" id="t_tarih" value="${bugun()}"></div>
        <div><label>Açıklama</label><input id="t_aciklama" autocomplete="off"></div></div>
      <div id="t_satirlar"></div>
      <div style="display:flex;gap:10px;align-items:center;margin-top:10px"><button class="kucuk" id="t_ekle">+ Başka ödeme şekli ekle</button>
        <span style="margin-left:auto" id="t_ozet"></span></div>`,
    dugmeler: [
      // Yeni kesilen faturada "Şimdi değil" denirse yine de faturayı yazdır / gönder seçeneği gelsin
      { metin: b ? 'Şimdi değil' : 'Vazgeç', tikla: k => { k(); bitir(null); if (yeniKayit) belgeGonder(b, { kaydedildi: true }); } },
      { metin: satis ? 'Tahsilatı kaydet' : 'Ödemeyi kaydet', sinif: 'yesil', tikla: async (kapat, el) => {
        const dg = $('footer button:last-child', el); if (dg.disabled) return;
        if (!b && !cid) { bildir('Cari seçin.', true); $('#t_cari', el).focus(); hataIsaret($('#t_cari', el).closest('.alanlar > div')); return; }
        const aciklama = $('#t_aciklama', el).value.trim();
        const odemeler = S.map(s => ({ ...s, aciklama, tutar: hesapla(s.tutarYazi ?? s.tutar ?? '') }));
        const hatali = odemeler.findIndex(o => Number.isNaN(o.tutar) || !(o.tutar > 0));
        const yer = (n, a) => { const k = $(`#t_satirlar [data-i="${n}"] [data-a="${a}"]`, el), g = k && k.closest('div[style], .odeme-satir > div'); const o = g && $('.ara-girdi', g) || k; if (o) o.focus(); hataIsaret(g || k); };
        if (hatali >= 0) { bildir(`${hatali + 1}. satırda tutar geçersiz.`, true); yer(hatali, 'tutar'); return; }
        const bos = odemeler.findIndex(o => (o.yontem === 'virman' && !o.hedef_cari_id) || (['cek', 'senet'].includes(o.yontem) && !o.vade));
        if (bos >= 0) { const v = odemeler[bos].yontem === 'virman'; bildir(v ? (satis ? 'Borcu üstlenen cariyi seçin.' : 'Alacağı mahsup edilen cariyi seçin.') : 'Vadeyi girin.', true); yer(bos, v ? 'hedef_cari_id' : 'vade'); return; }
        const toplam = odemeler.reduce((t, o) => t + o.tutar, 0);
        if (b && toplamBorc != null && toplam > Math.max(toplamBorc, 0) + 0.009 && !(await alarmSor('Tutar borçtan fazla', alarmTutar(toplam, Math.max(toplamBorc, 0), satis), { devam: 'Evet, fazlası avans' }))) return;
        if (b && (b.bagli_odenen || 0) > 0.009 && toplam > kalanim + 0.009 && !(await alarmSor(satis ? 'Bu faturadan para alınmış' : 'Bu faturanın parası ödenmiş', `<table class="alarm-tablo"><tbody><tr><td>Fatura tutarı</td><td>${para(b.genel_toplam)}</td></tr>
          <tr><td>${satis ? 'Daha önce alınan' : 'Daha önce ödenen'}</td><td>${para(b.bagli_odenen)}</td></tr><tr><td>Şimdi girilen</td><td><b>${para(toplam)}</b></td></tr></tbody></table><p>${kalanim > 0.009 ? `Bu faturadan kalan yalnız <b>${para(kalanim)}</b>.` : 'Bu faturanın tamamı alınmış.'} Aynı parayı iki kez girmiyor musunuz?</p>`.replace('alınmış', satis ? 'alınmış' : 'ödenmiş'), { devam: satis ? 'Evet, ayrıca para aldım' : 'Evet, ayrıca ödedim' }))) return;
        if (!satis && !(await eksiKasaSor(odemeler.filter(o => ['nakit', 'havale'].includes(o.yontem)).map(o => ({ hesap_id: o.hesap_id, tutar: o.tutar }))))) return;
        dg.disabled = true;
        try {
          if (!b) {
            const { kayitlar } = await POST('cari-tahsilat', { tur, cari_id: cid, tarih: $('#t_tarih', el).value, aciklama, odemeler });
            kapat(); bitir({ kayitlar });
            const k = kayitlar[0];
            if (kayitlar.length === 1) ({ hareket: () => hareketKayitPenceresi(k, tur), cek: () => cekKayitPenceresi(k), fis: () => fisKayitPenceresi(k, cid) })[k.kaynak]();
            else {
              const c = cari || {}, kb = toplamBorc == null ? null : r2(toplamBorc - toplam), hAd = Object.fromEntries(hesaplar.map(h => [h.id, h.ad])), cAd = Object.fromEntries(cariler.map(x => [x.id, x.unvan]));
              const ayr = kayitlar.map(o => ({ ...o, hesap_ad: o.kaynak === 'hareket' ? hAd[o.hesap_id] : o.kaynak === 'cek' ? [o.no && 'No ' + o.no, o.banka, 'Vade ' + tarih(o.vade)].filter(Boolean).join(' · ') : cAd[o.cari_id === cid ? o.hedef_cari_id : o.cari_id] }));
              kayitTamam({ baslik: `${ad} kaydedildi`, satir: `<b>${esc(c.unvan || '')}</b>`, tutar: toplam,
                ek: ayr.map(o => `${esc(o.yontem_ad)}: <b>${para(o.tutar)}</b>${o.hesap_ad ? ' ' + esc(o.hesap_ad) : ''}`).join('<br>')
                  + (kb == null ? '' : '<br>' + (Math.abs(kb) < 0.01 ? 'Cari borcu kapandı ✓' : kb > 0 ? `Kalan borç: <b>${para(kb)}</b>` : `${satis ? 'Cari alacaklı' : 'Cari bize borçlu'}: <b>${para(-kb)}</b>`)), cariId: cid,
                yeni: { metin: satis ? 'Yeni tahsilat' : 'Yeni ödeme', fn: () => hareketFormu(tur, cariSayfasinda(cid) ? { cari_id: cid } : {}).then(r => { if (r) yenile(); }) },
                yazdir: () => tahsilatMakbuzuGonder({ cari_id: cid, tur: satis ? 'satis_fatura' : 'alis_fatura', cariden: true }, ayr) });
            }
            return;
          }
          const once = new Set(b.odemeler.map(o => o.kaynak + o.id));
          const sonra = await POST(`belgeler/${b.id}/tahsilat`, { tarih: $('#t_tarih', el).value, odemeler });
          kapat(); bitir({ kayitlar: sonra.odemeler }); bildir(`${ad} kaydedildi: ${para(toplam)}`); yenile();
          const yeniOdemeler = sonra.odemeler.filter(o => !once.has(o.kaynak + o.id));
          kayitTamam({ baslik: `${ad} kaydedildi`, satir: `<b>${esc(TUR_AD[sonra.tur])} ${esc(sonra.no)}</b> · ${esc(sonra.cari_unvan || '')}`, tutar: toplam,
            ek: toplamBorc == null ? '' : (() => { const k = r2(toplamBorc - toplam);
              return Math.abs(k) < 0.01 ? 'Cari borcu kapandı ✓' : k > 0 ? `Carinin kalan borcu: <b>${para(k)}</b>` : `${satis ? 'Cari alacaklı' : 'Tedarikçi bize borçlu'}: <b>${para(-k)}</b>`; })(), cariId: sonra.cari_id,
            evrak: () => evrakPenceresi('belge', sonra.id, `${TUR_AD[sonra.tur]} ${sonra.no}`),
            yazdir: () => tahsilatMakbuzuGonder(sonra, yeniOdemeler) });
        } catch (e) { bildir(e.message, true); dg.disabled = false; }
      } },
    ],
  });
  const el = m.arka;
  const satirCiz = () => {
    $('#t_satirlar', el).innerHTML = S.map((s, i) => {
      let ek = '';
      if (['nakit', 'kart', 'havale'].includes(s.yontem)) {
        ek = `<div><label>${s.yontem === 'nakit' ? 'Kasa' : s.yontem === 'kart' ? (satis ? 'POS cihazı' : 'Kredi kartı') : 'Banka hesabı'}</label>
          <select data-a="hesap_id">${hesapSecenek(uygunHesap(s.yontem)).map(([v, t]) => `<option value="${v}" ${String(v) === String(s.hesap_id) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
      } else if (s.yontem === 'cek' || s.yontem === 'senet') {
        ek = `<div><label>Vade *</label><input type="date" data-a="vade" value="${esc(s.vade)}"></div>
          <div><label>${s.yontem === 'cek' ? 'Çek' : 'Senet'} no</label><input data-a="no" value="${esc(s.no)}"></div>
          ${s.yontem === 'cek' ? `<div><label>Banka / şube</label><input data-a="banka" value="${esc(s.banka)}"></div>` : ''}`;
      } else {
        ek = `<div style="grid-column:span 2"><label>${satis ? 'Borcu üstlenen cari' : 'Alacağı mahsup edilen cari'}</label><select data-a="hedef_cari_id"><option value="">Seçin…</option>
          ${cariler.filter(c => c.id !== cid && (b || c.unvan !== PERAKENDE_CARI)).map(c => `<option value="${c.id}" ${String(c.id) === String(s.hedef_cari_id) ? 'selected' : ''}>${esc(c.unvan)}</option>`).join('')}</select></div>`;
      }
      return `<div class="odeme-satir" data-i="${i}">
        <div><label>Ödeme şekli</label><select data-a="yontem">${ODEME_SEKILLERI.map(([v, t]) => `<option value="${v}" ${v === s.yontem ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div><label>Tutar (₺)</label><input class="hesap" inputmode="decimal" data-a="tutar" value="${esc(s.tutarYazi ?? (s.tutar == null ? '' : sayiYaz(s.tutar, 2)))}"></div>
        ${ek}
        ${S.length > 1 ? `<button class="kucuk tehlike" data-sil title="Satırı kaldır">✕</button>` : ''}</div>`;
    }).join('');
    ozetCiz();
  };
  const ozetCiz = () => {
    const toplam = S.reduce((t, s) => t + (+hesapla(s.tutarYazi ?? s.tutar) || 0), 0);
    if (toplamBorc == null) { $('#t_ozet', el).innerHTML = `Girilen: <b>${para(toplam)}</b>`; return; }
    const sonra = r2(toplamBorc - toplam);
    $('#t_ozet', el).innerHTML = `Girilen: <b>${para(toplam)}</b> · ` + (Math.abs(sonra) < 0.01 ? '<span class="pozitif kalin">Cari borcu kapanıyor ✓</span>'
      : sonra > 0 ? `Sonra kalacak cari borcu: <b class="negatif">${para(sonra)}</b>` : `${satis ? 'Cari alacaklı kalır' : 'Tedarikçi bize borçlu kalır'}: <b>${para(-sonra)}</b>`);
  };
  const kutu = $('#t_satirlar', el);
  kutu.addEventListener('input', e => {
    const satir = e.target.closest('[data-i]'); if (!satir) return;
    const s = S[+satir.dataset.i], a = e.target.dataset.a;
    if (a === 'tutar') { s.tutarYazi = e.target.value; ozetCiz(); return; }
    s[a] = e.target.value;
    if (a === 'yontem') { s.hesap_id = (uygunHesap(s.yontem)[0] || {}).id; satirCiz(); }
  });
  kutu.addEventListener('click', e => {
    if (!e.target.closest('[data-sil]')) return;
    S.splice(+e.target.closest('[data-i]').dataset.i, 1); satirCiz();
  });
  $('#t_ekle', el).onclick = () => {
    const toplam = S.reduce((t, s) => t + (+hesapla(s.tutarYazi ?? s.tutar) || 0), 0);
    S.push(yeniSatir(b ? Math.max(0, r2(varsayilan - toplam)) : null));
    satirCiz();
  };
  // Üstteki kutuya tıklanınca tutar, en son yazılan ödeme satırına geçer (birden çok satır varsa diğerleri düşülür)
  let sonSatir = 0;
  ['focusin', 'input', 'click'].forEach(ol => $('#t_satirlar', el).addEventListener(ol, e => { const r = e.target.closest('[data-i]'); if (r) sonSatir = +r.dataset.i; }));
  el.addEventListener('click', ev => {
    const k = ev.target.closest('.tutar-sec'); if (!k) return;
    const hedef = +k.dataset.tutar; if (!(hedef > 0)) return;
    const i = Math.min(sonSatir, S.length - 1);
    const diger = S.reduce((t, s, n) => n === i ? t : t + (+hesapla(s.tutarYazi ?? s.tutar) || 0), 0);
    S[i].tutar = Math.max(0, r2(hedef - diger)); delete S[i].tutarYazi;
    satirCiz();
    const inp = $$('[data-a="tutar"]', el)[i]; if (inp) { inp.focus(); inp.select(); inp.classList.remove('tutar-yazildi'); void inp.offsetWidth; inp.classList.add('tutar-yazildi'); }
  });
  satirCiz();
  // Cari değişince borcu ve virman listesi yenilenir; yazılan tutarlar kalır
  const cs = $('#t_cari', el);
  if (cs) cs.addEventListener('change', async () => {
    const yeniId = +cs.value || 0; cid = yeniId;
    S.forEach(x => { if (+x.hedef_cari_id === cid) x.hedef_cari_id = ''; });
    cari = null; toplamBorc = null;
    const c = yeniId ? await GET('cariler/' + yeniId).catch(() => null) : null;
    if (cid !== yeniId) return;  // bu arada başka cari seçildi
    cari = c; toplamBorc = borcHesap(); $('#t_kutular', el).innerHTML = borcKutu(); satirCiz();
  });
  el.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.classList.contains('ara-girdi')) return;
    e.preventDefault(); $('footer button:last-child', el).click();
  });
  const ilk = $('[data-a="tutar"]', el);
  if (cs && !cid) setTimeout(() => cs.focus(), 60); else if (ilk) setTimeout(() => { ilk.focus(); ilk.select(); }, 60);
  return bekle;
}

// ------------------------------------------------------------------ Belge düzenleyici
/* Satır tutarı fiyatın girildiği türdedir: fiyat KDV hariçse tutar da hariç, dahilse dahil. */
const satirTutari = k => r2((+k.miktar || 0) * (+k.birim_fiyat || 0) * (1 - (+k.iskonto_orani || 0) / 100));

function kalemHesapla(k, varsayilanDahil) {
  const dahil = (k.kdv_dahil === undefined || k.kdv_dahil === null || k.kdv_dahil === '') ? !!+varsayilanDahil : !!+k.kdv_dahil;
  const miktar = +k.miktar || 0, fiyat = +k.birim_fiyat || 0, isk = +k.iskonto_orani || 0, kdv = +k.kdv_orani || 0;
  const brut = miktar * fiyat, iskT = brut * isk / 100, sonra = brut - iskT;
  let net, toplam, brutNet, iskNet;
  if (dahil) { const b = 1 + kdv / 100; toplam = sonra; net = sonra / b; brutNet = brut / b; iskNet = iskT / b; }
  else { net = sonra; toplam = net * (1 + kdv / 100); brutNet = brut; iskNet = iskT; }
  net = r2(net); toplam = r2(toplam);
  return { net, kdv: r2(toplam - net), toplam, brut: r2(brutNet), isk: r2(iskNet) };
}

/* Yazarken açılan öneri listesi (ürün arama) */
const ONERI = { kutu: null, input: null, liste: [], aktif: 0 };
function oneriKapat() { if (ONERI.kutu) ONERI.kutu.style.display = 'none'; ONERI.input = null; ONERI.liste = []; }
function oneriCiz() {
  ONERI.kutu.innerHTML = ONERI.liste.map((o, i) => `<div data-o="${i}" class="${i === ONERI.aktif ? 'aktif' : ''}">${o.html}</div>`).join('');
  const a = $('.aktif', ONERI.kutu); if (a) a.scrollIntoView({ block: 'nearest' });
}
function oneriAc(input, liste) {
  if (!ONERI.kutu) {
    ONERI.kutu = document.createElement('div');
    ONERI.kutu.className = 'oneri';
    document.body.appendChild(ONERI.kutu);
    ONERI.kutu.addEventListener('mousedown', e => {
      const el = e.target.closest('[data-o]'); if (!el) return;
      e.preventDefault(); oneriSec(+el.dataset.o);
    });
    icerik().addEventListener('scroll', oneriKapat);
    window.addEventListener('resize', oneriKapat);
  }
  if (!liste.length) return oneriKapat();
  ONERI.input = input; ONERI.liste = liste; ONERI.aktif = 0;
  const r = olcu(input);
  Object.assign(ONERI.kutu.style, { display: 'block', left: r.left + 'px', top: (r.bottom + 2) + 'px', minWidth: Math.max(r.width, 360) + 'px' });
  oneriCiz();
}
function oneriSec(i) { const o = ONERI.liste[i]; oneriKapat(); if (o) o.sec(); }
function oneriTus(e) {
  if (!ONERI.input || e.target !== ONERI.input) return false;
  if (e.key === 'ArrowDown') { ONERI.aktif = Math.min(ONERI.liste.length - 1, ONERI.aktif + 1); oneriCiz(); }
  else if (e.key === 'ArrowUp') { ONERI.aktif = Math.max(0, ONERI.aktif - 1); oneriCiz(); }
  else if (e.key === 'Enter') oneriSec(ONERI.aktif);
  else if (e.key === 'Escape') oneriKapat();
  else return false;
  e.preventDefault();
  return true;
}
function urunAra(urunler, metin, adet = 10) {
  const kelimeler = trKucuk(metin).split(/\s+/).filter(Boolean);
  if (!kelimeler.length) return [];
  const q = kelimeler.join(' ');
  return urunler
    .filter(u => aramaUyar(q, u.ad, u.kod))
    .sort((a, b) => aramaOnce(q, a.ad) - aramaOnce(q, b.ad) || trSirala(a.ad, b.ad))
    .slice(0, adet);
}

/* Belge kopyala: kayıt yapmaz; seçilen cari için dolu ve yeni bir belge ekranı açar (cari ekranı tek cariye bağlı kalır) */
async function belgeKopyala(b) {
  if (b.tur === 'perakende_fatura') { location.hash = `#/belge/yeni/perakende_fatura?kopya=${b.id}`; return; }
  const satis = !b.tur.startsWith('alis');
  const cariler = (await cariListesi()).filter(c => c.id !== b.cari_id).sort((x, y) => {
    const uy = c => (satis ? c.tip !== 'tedarikci' : c.tip !== 'musteri') ? 0 : 1; return uy(x) - uy(y) || trSirala(x.unvan, y.unvan); });
  const m = modalAc({
    baslik: `Belgeyi kopyala: ${TUR_AD[b.tur]} ${b.no}`,
    govde: `<div class="kopya-sec"><label class="onay"><input type="radio" name="kp_kime" value="baska" checked> <b>Başka cariye</b></label>
        <div class="kp-cari"><select name="cari_id" id="kp_cari"><option value="">Cari seçin…</option>${cariler.map(c => `<option value="${c.id}">${esc(c.unvan)}</option>`).join('')}</select>
          <button type="button" class="kucuk" id="kp_yeni">+ Yeni cari</button></div>
        <label class="onay"><input type="radio" name="kp_kime" value="ayni"> <b>Aynı cariye</b> <span class="soluk">(${esc(b.cari_unvan)})</span></label></div>
      <div class="kopya-sec" id="kp_fiyat_kutu"><small class="soluk">Fiyatlar</small>
        <label class="onay"><input type="radio" name="kp_fiyat" value="ayni" checked> Aynı fiyatlarla</label>
        <label class="onay"><input type="radio" name="kp_fiyat" value="son"> Seçilen cariye verilen son fiyatlarla <span class="soluk">(yoksa aynı fiyat)</span></label></div>
      <p class="soluk" style="font-size:12.5px;margin-bottom:0">Ürünler, miktarlar, iskonto, KDV ve açıklamalar gelir. Belge no, tarih, tahsilat, teslimat ve evrak gelmez. Siz Kaydet'e basana kadar kayıt oluşmaz.</p>`,
    dugmeler: [{ metin: 'Vazgeç', tikla: k => k() }, { metin: 'Kopyayı aç', sinif: 'ana', tikla: (k, el) => {
      const ayni = $('input[name=kp_kime]:checked', el).value === 'ayni', cid = ayni ? b.cari_id : +$('#kp_cari', el).value;
      if (!cid) { bildir('Hangi cariye kopyalanacağını seçin.', true); return; }
      const ad = ayni ? b.cari_unvan : ($('#kp_cari', el).selectedOptions[0] || {}).textContent || '';
      const fiyat = !ayni && $('input[name=kp_fiyat]:checked', el).value === 'son' ? '&fiyat=son' : '';
      k();
      acikCariAyarla({ id: cid, unvan: ad, adres: '/cari/' + cid }, true);
      location.hash = `#/belge/yeni/${b.tur}?cari=${cid}&kopya=${b.id}${fiyat}`;
    } }],
  });
  const el = m.arka;
  const gorun = () => { const ayni = $('input[name=kp_kime]:checked', el).value === 'ayni'; $('.kp-cari', el).hidden = ayni; $('#kp_fiyat_kutu', el).hidden = ayni; };
  $$('input[name=kp_kime]', el).forEach(r => r.onchange = gorun); gorun();
  $('#kp_yeni', el).onclick = async () => {
    const c = await cariFormu({ tip: satis ? 'musteri' : 'tedarikci' });
    if (c && c.id) { const sec = $('#kp_cari', el); sec.insertAdjacentHTML('beforeend', `<option value="${c.id}">${esc(c.unvan)}</option>`); sec.value = c.id; sec.dispatchEvent(new Event('change', { bubbles: true })); }
  };
}
async function belgeDuzenleyici(id, tur, q = {}) {
  const [cariler, urunlerHam, mevcut, hesaplarHam, kopyaHam] = await Promise.all([cariListesi(), GET('urunler'), id ? GET('belgeler/' + id) : null, hesapListesi(),
    !id && +q.kopya ? GET('belgeler/' + +q.kopya) : null]);
  tur = mevcut ? mevcut.tur : tur;
  if (!TUR_AD[tur]) throw new Error('Bilinmeyen belge türü');
  if (mevcut && (mevcut.kilit || []).length) {  // siparişe / faturaya çevrilmiş teklif düzenlenmez
    bildir(`Bu teklif ${mevcut.kilit.map(d => `${TUR_AD[d.tur]} ${d.no}`).join(', ')} belgesine çevrildi; değişikliği o belgede yapın.`, true);
    location.hash = '#/belge/' + id; return;
  }
  const grup = grupTur(tur);
  menuIsaretle(tur);
  const carisiz = tur === 'perakende_fatura' && (!mevcut || carisizFis(mevcut));
  const satisMi = !tur.startsWith('alis');
  const urunler = urunlerHam.filter(u => u.aktif).sort((a, b) => trSirala(a.ad, b.ad));
  const B = mevcut ? JSON.parse(JSON.stringify(mevcut)) : {
    tur, cari_id: (carisiz ? (cariler.find(c => c.unvan === PERAKENDE_CARI) || {}).id : q.cari) || '', tarih: bugun(), vade_tarihi: grup === 'teklif' ? gunEkle(bugun(), 15) : '', no: '', aciklama: '',
    kdv_dahil: +(localStorage.getItem('kdv_dahil_varsayilan') || 0), kalemler: [],
  };
  // Kopya: yalnız içerik gelir; kalem kimliği, kaynak bağlantısı, teslim ve ödeme bilgileri gelmez
  const kopya = kopyaHam && kopyaHam.tur === tur && !iadeMi(tur) ? kopyaHam : null;
  const kopyaBaska = kopya && String(kopya.cari_id) !== String(B.cari_id);
  if (kopya) {
    B.aciklama = kopya.aciklama || ''; B.kdv_dahil = kopya.kdv_dahil || 0;
    if (!kopyaBaska && +kopya.tevkifat_orani) B.tevkifat_orani = kopya.tevkifat_orani;
    B.kalemler = kopya.kalemler.filter(k => +k.miktar > 0).map(k => ({ urun_id: k.urun_id || '', aciklama: k.aciklama, miktar: k.miktar, birim: k.birim, birim_fiyat: k.birim_fiyat,
      iskonto_orani: k.iskonto_orani || 0, kdv_orani: k.kdv_orani, kdv_dahil: k.kdv_dahil, birim2: k.birim2, birim2_oran: k.birim2_oran, satir_notu: k.satir_notu }));
  }
  B.kalemler.forEach(k => { if (k.kdv_dahil === undefined || k.kdv_dahil === null) k.kdv_dahil = B.kdv_dahil; });
  const bosKalem = () => ({ urun_id: '', aciklama: '', miktar: 1, birim: 'Adet', birim_fiyat: 0, iskonto_orani: 0, kdv_orani: 0, kdv_dahil: B.kdv_dahil });
  if (!B.kalemler.length) B.kalemler.push(bosKalem());

  const vadeliMi = tur === 'satis_fatura' || tur === 'alis_fatura';
  const pesinVar = vadeliMi && !mevcut && Y(satisMi ? 'tahsilat' : 'odeme', 2);  // peşinat yalnız yeni faturada; kayıttan sonra "Tahsilat / Ödeme ekle" kullanılır
  let pesinCiz = null, rfCiz = null, rfDokunuldu = false, pesinOzet = () => '', rfOzet = () => '';
  // "Ödeme ve ekler" kapalı gelir; içine bir şey girildiyse başlığın altında özeti yazar
  const ekAc = ac => { const ic = $('#b_ek_ic'); if (!ic) return; ic.hidden = !ac; $('#b_ek').classList.toggle('acik', ac); $('#b_ek_ac').setAttribute('aria-expanded', ac); $('#b_ek_ac i').textContent = ac ? '−' : '+'; };
  const ekOzet = () => { const o = $('#b_ek_ozet'); if (o) o.textContent = [pesinOzet(), rfOzet(), YENI_EVRAK.length ? YENI_EVRAK.length + ' evrak' : ''].filter(Boolean).join(' · '); };
  const PESIN = [], YENI_EVRAK = [];
  const tarihEtiket = { teklif: 'Geçerlilik tarihi', siparis: 'Teslim tarihi', fatura: 'Vade tarihi' }[grup];
  const cariSirali = [...cariler].sort((a, b) => {
    const uy = c => (satisMi ? c.tip !== 'tedarikci' : c.tip !== 'musteri') ? 0 : 1;
    return uy(a) - uy(b) || trSirala(a.unvan, b.unvan);
  });
  // Açık carinin belgesi yazılıyorsa "Vazgeç" cariye döner ve ekran cari renginde kalır
  const ac = acikCari(), cariBaglam = ac && String(ac.id) === String(B.cari_id);
  const geri = mevcut ? '#/belge/' + mevcut.id : cariBaglam ? '#' + ac.adres : `#/belgeler/${grup}${grup !== 'teklif' ? '?t=' + tur : ''}`;
  icerik().innerHTML = `
    <div class="ed-ust"><h1 class="ed-ad">${mevcut ? `${esc(TUR_AD[tur])} düzenle <small>${esc(mevcut.no)}</small>` : `Yeni ${esc(TUR_AD[tur].toLocaleLowerCase('tr'))}`}</h1></div>
    ${kopya ? `<div class="kopya-bant">⧉ <b>Kopya hazırlandı</b> (${esc(kopya.no)}). Henüz kaydedilmedi; kontrol edip <b>Kaydet</b>'e basın.
      ${kopyaBaska && +kopya.tevkifat_orani ? ' <b>Tevkifat kopyalanmadı;</b> gerekiyorsa yeniden uygulayın.' : ''}<span id="b_kopya_fiyat"></span></div>` : ''}
    <!-- Solda cari ve belge bilgileri (iki ayrı pencere), sağda ürünler; Vazgeç ve Kaydet sağ altta sabit -->
    <div class="ed-iki kb-renk-${tur === 'teklif' ? 'teklif' : grup === 'siparis' ? 'siparis' : iadeMi(tur) ? 'iade' : satisMi ? 'satis' : 'alis'}">
    <div class="ed-sol">
      <section class="ed-pan ed-cari"><h2><span id="b_kilit_foto"></span><span id="b_kilit_ad">${carisiz ? 'Perakende müşteri' : satisMi ? 'Müşteri' : 'Tedarikçi'}</span></h2><div class="ed-ic"${carisiz ? ' hidden' : ''}>
        <div class="kb-cari"${carisiz ? ' style="display:none"' : ''}><select id="b_cari"><option value="">Seçin…</option>${cariSirali.map(c => `<option value="${c.id}" ${String(c.id) === String(B.cari_id) ? 'selected' : ''}>${esc(c.unvan)}</option>`).join('')}</select>
          <button id="b_yenicari" title="Yeni cari ekle">+</button></div>
        <div class="kb-cari-bilgi" id="b_cari_bilgi"${carisiz ? ' style="display:none"' : ''}></div>
      </div></section>
      <section class="ed-pan"><h2>${{ teklif: 'Teklif', siparis: 'Sipariş' }[grup] || (carisiz ? 'Fiş' : iadeMi(tur) ? 'İade' : 'Fatura')} bilgileri</h2><div class="ed-ic">
      <div class="kb-sag">
        <label>Belge no <input id="b_no" value="${esc(B.no || '')}" placeholder="Otomatik"></label>
        <label>Tarih <input type="date" id="b_tarih" value="${esc(B.tarih)}"></label>
        <label${carisiz ? ' style="display:none"' : ''}>${tarihEtiket.replace(' tarihi', '')} <input type="date" id="b_vade" value="${esc(B.vade_tarihi || '')}"></label>
        ${vadeliMi ? `<div class="vade-gun" title="Fatura tarihinden kaç gün sonra">${[7, 15, 30, 60].map(g => `<button type="button" data-vadegun="${g}" data-ikonlu>${g} gün</button>`).join('')}<button type="button" data-vadegun="" data-ikonlu>Vadesiz</button></div>` : ''}
      </div>
      <div class="kb-aciklama"><label>Açıklama <small class="soluk">(çıktıda görünür${tur === 'teklif' ? '; teklif mektubunda ayrı kutuda yer alır' : ''})</small></label>
        <textarea id="b_aciklama" rows="2" placeholder="${tur === 'teklif' ? 'Ör. Ölçüler yerinde alınmıştır; montaj fiyata dahil değildir.' : 'Açıklama / not'}">${esc(B.aciklama || '')}</textarea></div>
      ${carisiz ? '<div class="fatura-ek">' : ''}
        ${carisiz ? `<div class="pesin-kutu pr-kutu"><div class="pesin-bas"><b>Ödeme</b> <small class="soluk">nasıl alındı?</small></div>
          <div id="b_pr"></div><div class="pesin-alt"><button type="button" class="kucuk" id="b_pr_bol">+ Ödemeyi böl</button><span id="b_pr_ozet"></span></div></div>` : ''}
      ${carisiz ? '</div>' : ''}
      </div></section>
      <section class="ed-pan ed-ek" id="b_ek"${carisiz ? ' hidden' : ''}><button type="button" class="ed-ek-ac" id="b_ek_ac" data-ikonlu aria-expanded="false" aria-controls="b_ek_ic"><b>${pesinVar ? 'Ödeme ve ekler' : resmiVar({ tur }) ? 'Resmî fatura ve evrak' : 'Evrak ekle'}</b><i>+</i><span id="b_ek_ozet"></span></button><div class="ed-ic" id="b_ek_ic" hidden>
      <div class="fatura-ek">
        ${pesinVar ? `<div class="pesin-kutu ${satisMi ? '' : 'pk-alis'}"><div class="pesin-bas"><b>${satisMi ? 'Peşin alınan' : 'Peşin ödenen'}</b> <small class="soluk">isteğe bağlı · boşsa tamamı cariye yazılır</small></div>
          <div id="b_pesin"></div>
          <div class="pesin-alt"><button type="button" class="kucuk" id="b_pesin_ekle">+ Başka ödeme şekli</button><button type="button" class="kucuk" id="b_pesin_tam">Tamamı peşin</button><span id="b_pesin_ozet"></span></div></div>` : ''}
        <div class="yeni-evrak"><button type="button" class="kucuk" id="b_evrak" data-ikonlu>📎 Evrak ekle</button>
          <input type="file" id="b_evrak_dosya" multiple accept="${EVRAK_TURLERI}" hidden><span id="b_evrak_liste" class="soluk">teslim fişi, fotoğraf, PDF… kaydedince yüklenir</span></div>
      </div>
    ${resmiVar({ tur }) ? '<div class="resmi-bant resmi-yaz" id="b_rf_bant"></div>' : ''}
      </div></section>
    </div>
    <section class="ed-pan ed-urun"><h2>Ürünler</h2><div class="ed-ic">
    <div class="kalem-arac">
      <span class="ed-ekran"><button class="kucuk" id="b_ekran" title="Hangi sütun ve düğmelerin görüneceğini seçin">⚙ Ekranı düzenle</button>
        <div class="ekran-panel" id="b_ekran_panel" hidden></div></span>
      <span class="soluk ipucu ed-ipucu">Ürün adını yazın, liste açılır · kutulara <b>15*3</b> gibi işlem yazılabilir · tutarı yazınca birim fiyat hesaplanır</span>
      <span class="mini-secim cikti-sec ed-cikti" title="Yazdırırken satırların altında görünsün mü? (Ayarlar → Yazdırma seçeneklerinde de değişir)">Çıktıda göster:
        <label class="onay"><input type="checkbox" data-cikti="birim2"> 2. birim</label>
        <label class="onay"><input type="checkbox" data-cikti="satir_notu"> satır açıklaması</label>
        <label class="onay"><input type="checkbox" data-cikti="${tur === 'teklif' ? 'gorsel_teklif' : 'gorsel'}"> ürün görseli</label></span>
      <span class="mini-secim ed-kdv" title="Yeni satırlar bu seçimle açılır">Fiyatlar
        <button class="kucuk ${!B.kdv_dahil ? 'secili' : ''}" data-kdvdahil="0">KDV hariç</button><button class="kucuk ${B.kdv_dahil ? 'secili' : ''}" data-kdvdahil="1">KDV dahil</button>
        <a href="javascript:void 0" id="b_hepsine">tümüne uygula</a></span>
      <span class="mini-secim ed-kdv" title="Bütün satırların KDV oranını değiştirir">Tüm KDV'ler
        ${[0, 1, 10, 20].map(o => `<button class="kucuk" data-tumkdv="${o}">%${o}</button>`).join('')}</span>
    </div>
    <div class="tablo-kutu"><table class="kalemler"><colgroup id="b_kolonlar"></colgroup>
      <thead><tr><th class="no">#</th><th>Ürün / Açıklama</th>
      <th class="sag">Miktar</th><th>Birim</th><th class="sag">Birim fiyat</th><th class="c-kdvtur">KDV</th><th class="c-kdvoran">KDV %</th><th class="sag c-isk">İsk. %</th><th class="sag c-tutar">Tutar</th><th></th></tr></thead>
      <tbody id="b_kalemler"></tbody></table>
      <div style="padding:10px 16px"><button id="b_ekle">+ Satır ekle</button></div></div>
    <div class="toplam-alan">
      <div class="toplam-sag"><div class="toplamlar" id="b_toplam"></div>
        <div class="toplam-arac ed-toplam"><button id="b_iskonto" title="Toplam tutarı yazın, aradaki iskonto kalemlere oranlanır">Toplamdan iskonto</button>
          ${carisiz && !+B.tevkifat_orani ? '' : '<button id="b_tevkifat" title="KDV tevkifatı uygula">Tevkifat uygula</button>'}</div></div>
    </div>
    </div></section>
    </div>
    <div class="islemler sag-alt ed-alt"><a class="btn ed-vaz" data-ikonlu href="${geri}">← Vazgeç, geri dön</a><button class="ana" id="b_kaydet">Kaydet</button></div>
    <datalist id="birimler">${BIRIMLER.map(b => `<option value="${b}">`).join('')}</datalist>`;

  const urunEtiketi = k => {
    const u = urunlerHam.find(x => String(x.id) === String(k.urun_id));
    if (!u) return (k.aciklama || '').trim()
      ? `<span class="kayitsiz" title="Bu satır ürün kartına bağlı değil: stok tutulmaz, fiyat geçmişi ve uyarılar çalışmaz">⚠ Kayıtlı ürün değil</span><a href="javascript:void 0" class="not-ac" data-kartac>+ ürün kartı aç</a>`
      : '';
    const ipucu = `Ürün kartına bağlı${u.kod ? ' · Kod: ' + u.kod : ''} · Stok: ${sayi(u.stok)} ${u.birim || ''}`;
    // Bu fişteki miktarın 2. birim karşılığı (ör. 10 Rulo = 100 m²); 2. birimi yoksa tanımlama kısayolu
    return k.birim2 && +k.birim2_oran > 0
      ? `<span class="urun-bagli" data-b2ozet title="${esc(ipucu)}">✓ ${esc(sayi(k.miktar) + ' ' + (k.birim || ''))} = <b>${esc(ikinciMiktar(k))}</b></span>`
      : `<span class="urun-bagli" title="${esc(ipucu)}">✓ Ürün kartına bağlı</span>`
        + (u.birim2 ? '' : `<a href="javascript:void 0" class="not-ac" data-b2tanimla="${u.id}" title="Bu ürüne 2. birim (ör. m²) tanımla">+ 2. birim</a>`);
  };
  const satir = i => $(`#b_kalemler tr[data-i="${i}"]`);

  function satirCiz() {
    $('#b_kalemler').innerHTML = B.kalemler.map((k, i) => `<tr data-i="${i}">
      <td class="no tut" title="Tutup sürükleyin: satırın yeri değişir (klavyede Alt + ↑ / ↓)"><i aria-hidden="true">⠿</i>${i + 1}</td>
      <td class="urun-hucre"><input class="urun-ara" data-a="aciklama" value="${esc(k.aciklama || '')}" placeholder="Ürün adı yazın…" autocomplete="off"><div class="urun-meta"><span data-etiket>${urunEtiketi(k)}</span>${k._sonFiyat ? `<span class="kopya-fiyat">bu cariye son: ${para(k._sonFiyat.net_fiyat)} <small>(${tarih(k._sonFiyat.tarih)}, KDV hariç)</small> <a href="javascript:void 0" data-kopyafiyat>uygula</a></span>` : ''}${k.satir_notu || k._notAcik
          ? `<input class="satir-notu-ic" data-a="satir_notu" value="${esc(k.satir_notu || '')}" placeholder="açıklama yazın…" autocomplete="off" title="Satır açıklaması">`
          : `<a href="javascript:void 0" class="not-ac" data-notac>+ açıklama</a>`}</div></td>
      <td><input class="sayi hesap" inputmode="decimal" data-a="miktar" value="${sayiYaz(k.miktar, 4)}">
        ${k.birim2 && +k.birim2_oran > 0 ? `<div class="birim2" title="2. birim: buraya yazarsanız ana miktar hesaplanır (1 ${esc(k.birim || '')} = ${sayi(k.birim2_oran)} ${esc(k.birim2)})">
          <span>=</span><input class="sayi hesap" inputmode="decimal" data-a="miktar2" value="${sayiYaz(Math.round(k.miktar * k.birim2_oran * 1000) / 1000, 3)}"><span>${esc(k.birim2)}</span></div>
          <div class="birim2-not" data-b2not></div>` : '<div class="meta-bos"></div>'}
        ${grup === 'siparis' && k.id ? `<br><small class="soluk">${+k.iptal_miktar > 0 ? `vazgeçilen ${sayi(k.iptal_miktar)} · ` : ''}azaltmak için: Vazgeçilen ürün</small>`
          : k.aktarilan > 0 ? `<br><small class="soluk">en az ${sayi(k.aktarilan)}</small>` : ''}</td>
      <td><select data-a="birim" tabindex="-1" title="Birim ürün kartından gelir; değiştirmek için tıklayın">${birimSecenekleri(k.birim)}</select></td>
      <td><div class="fiyat-hucre"><input class="sayi hesap" inputmode="decimal" data-a="birim_fiyat" value="${sayiYaz(k.birim_fiyat, 4)}" title="F2: fiyat seç">
        <button class="fiyat-sec" data-fiyatsec tabindex="-1" title="Fiyat seç: bu cariye / diğer carilere verilen, tipik ve alış fiyatları (F2)" ${k.urun_id ? '' : 'disabled'}>₺</button></div></td>
      <td class="c-kdvtur"><select data-a="kdv_dahil"><option value="0" ${!+k.kdv_dahil ? 'selected' : ''}>Hariç</option><option value="1" ${+k.kdv_dahil ? 'selected' : ''}>Dahil</option></select></td>
      <td class="c-kdvoran"><select data-a="kdv_orani">${kdvSecenekleri(k.kdv_orani).map(o => `<option value="${o}" ${+k.kdv_orani === o ? 'selected' : ''}>%${sayi(o)}</option>`).join('')}<option value="elle">Elle yaz…</option></select></td>
      <td class="c-isk"><input class="sayi hesap" inputmode="decimal" data-a="iskonto_orani" value="${sayiYaz(k.iskonto_orani || 0, 4)}"></td>
      <td class="c-tutar"><input class="sayi hesap tutar" inputmode="decimal" data-a="tutar" value="${sayiYaz(satirTutari(k), 2)}" title="Tutarı yazarsanız birim fiyat hesaplanır"></td>
      <td><button class="kucuk tehlike" data-sil title="${grup === 'siparis' && k.id ? 'Siparişten satır silinmez; sipariş sayfasında Vazgeçilen ürün düğmesini kullanın' : k.id && !Y('sil', 2) ? 'Satır silmek için kaydederken yönetici onayı istenir' : 'Satırı sil'}" ${k.aktarilan > 0 || (grup === 'siparis' && k.id) ? 'disabled' : ''}>✕</button></td></tr>`).join('');
    B.kalemler.forEach((k, i) => { if (k.birim2) satirSayilari(i); });
    toplamCiz();
  }
  function toplamlar() {
    let ara = 0, isk = 0, kdv = 0, top = 0;
    B.kalemler.forEach(k => { const h = kalemHesapla(k, B.kdv_dahil); ara += h.brut; isk += h.isk; kdv += h.kdv; top += h.toplam; });
    const tev = r2(r2(kdv) * (+B.tevkifat_orani || 0));
    return { ara, isk, kdv, top, tev, genel: r2(top - tev) };
  }
  function toplamCiz() {
    const t = toplamlar();
    $('#b_toplam').innerHTML = `<div><span>Ara toplam (KDV hariç)</span><span>${para(t.ara)}</span></div>
      ${t.isk ? `<div><span>İskonto</span><span>-${para(t.isk)}</span></div>` : ''}
      ${kdvOranSatirlari(B.kalemler, k => kalemHesapla(k, B.kdv_dahil).kdv)}
      ${+B.tevkifat_orani ? `<div class="tevkifat-satir"><span>Tevkif edilen KDV (${tevkifatYaz(B.tevkifat_orani)})</span><span>-${para(t.tev)}</span></div>` : ''}
      <div class="genel"><span>Genel toplam</span><span>${para(t.genel)}</span></div>`;
    if (satisMi && !carisiz && !iadeMi(tur)) {
      const lc = cariler.find(x => String(x.id) === String($('#b_cari').value)), eskiT = mevcut && tur === 'satis_fatura' && lc && mevcut.cari_id === lc.id ? mevcut.genel_toplam : 0;
      if (lc) $('#b_toplam').insertAdjacentHTML('beforeend', limitYazi(lc, r2((+lc.bakiye || 0) + (+lc.risk_cek || 0) + t.genel - eskiT)));
    }
    const tb = $('#b_tevkifat'); if (tb) tb.textContent = +B.tevkifat_orani ? `Tevkifat: ${tevkifatYaz(B.tevkifat_orani)}` : 'Tevkifat uygula';
    const ib = $('#b_iskonto'); if (ib) ib.textContent = t.isk ? `İskonto: -${para(t.isk)}` : 'Toplamdan iskonto';
    if (pesinCiz) pesinCiz();
    if (rfCiz) rfCiz();
  }
  // Odaktaki kutuyu bozmadan satırdaki diğer sayıları güncelle
  function satirSayilari(i, haric) {
    const tr = satir(i), k = B.kalemler[i];
    if (!tr) return;
    if (haric !== 'tutar') $('[data-a="tutar"]', tr).value = sayiYaz(satirTutari(k), 2);
    if (haric !== 'birim_fiyat') $('[data-a="birim_fiyat"]', tr).value = sayiYaz(k.birim_fiyat, 4);
    if (haric !== 'miktar') { const m = $('[data-a="miktar"]', tr); if (m && document.activeElement !== m) m.value = sayiYaz(k.miktar, 4); }
    const m2 = $('[data-a="miktar2"]', tr);
    if (m2 && haric !== 'miktar2') m2.value = sayiYaz(Math.round(k.miktar * k.birim2_oran * 1000) / 1000, 3);
    const oz = $('[data-b2ozet]', tr);
    if (oz) oz.innerHTML = `✓ ${esc(sayi(k.miktar) + ' ' + (k.birim || ''))} = <b>${esc(ikinciMiktar(k))}</b>`;
    const not = $('[data-b2not]', tr);
    if (not) {
      const kusur = Math.abs(k.miktar - Math.round(k.miktar)) > 1e-6;
      not.innerHTML = kusur ? `<a href="javascript:void 0" data-yuvarla title="Miktarı yukarı yuvarla">↑ ${sayi(Math.ceil(k.miktar))} ${esc(k.birim || '')} yap</a>` : '';
      const b2 = $('.birim2', tr);
      if (b2) b2.title = `1 ${k.birim || ''} = ${sayi(k.birim2_oran)} ${k.birim2}` + (+k.birim_fiyat ? ` · ${k.birim2} fiyatı ${para(k.birim_fiyat / k.birim2_oran)}` : '');
    }
  }
  function urunSec(i, u) {
    const k = B.kalemler[i];
    const f = +(satisMi ? u.satis_fiyat : u.alis_fiyat) || 0;  // ürün kartındaki fiyatlar KDV hariç
    // KDV oranı stok kartından gelir; ekran düzeninde "KDV oranı stok kartından gelsin" kapatılırsa satırdaki oran değişmez
    const kartKdv = u.kdv_orani === null || u.kdv_orani === undefined || u.kdv_orani === '' ? 20 : +u.kdv_orani;
    Object.assign(k, { urun_id: u.id, aciklama: u.ad, birim: u.birim || 'Adet', kdv_orani: ekranGecici.kdvkart ? kartKdv : +(k.kdv_orani || 0),
      birim2: u.birim2 && +u.birim2_oran > 0 ? u.birim2 : null, birim2_oran: u.birim2 && +u.birim2_oran > 0 ? +u.birim2_oran : null });
    k.birim_fiyat = +k.kdv_dahil ? Math.round(f * (1 + k.kdv_orani / 100) * 10000) / 10000 : f;
    if (i === B.kalemler.length - 1) B.kalemler.push(bosKalem());
    satirCiz();
    const m = $('[data-a="miktar"]', satir(i)); m.focus(); m.select();
    sonFiyatiGetir(i, k.birim_fiyat);
  }
  // Bu cariye aynı birimde daha önce verilen son fiyat varsa satıra o gelir (kart fiyatı yerine); kullanıcı fiyatı değiştirdiyse dokunulmaz
  async function sonFiyatiGetir(i, kartFiyati) {
    const k = B.kalemler[i]; if (!k || !k.urun_id || !$('#b_cari').value) return;
    const r = await fiyatGetir(k.urun_id).catch(() => null);
    const buSon = r && (r.bu_cari || []).find(x => (x.birim || '') === (k.birim || ''));
    if (!buSon || B.kalemler[i] !== k || k.birim_fiyat !== kartFiyati) return;
    k.iskonto_orani = 0;
    k.birim_fiyat = +k.kdv_dahil ? Math.round(buSon.net_fiyat * (1 + (+k.kdv_orani || 0) / 100) * 10000) / 10000 : buSon.net_fiyat;
    k._onayliFiyat = fiyatAnahtar(k);
    const tr = satir(i); if (!tr) return;
    const aktif = document.activeElement;
    satirSayilari(i, aktif && aktif.dataset ? aktif.dataset.a : undefined); toplamCiz();
    const td = $('[data-a="birim_fiyat"]', tr).closest('td');
    $$('.fiyat-baloncuk', td).forEach(b => b.remove());
    td.insertAdjacentHTML('beforeend', `<div class="fiyat-baloncuk bilgi-balon">Son fiyat (${tarih(buSon.tarih)})</div>`);
    setTimeout(() => { const b = $('.fiyat-baloncuk', td); if (b) b.remove(); }, 2600);
  }
  async function yeniUrunOlarak(i, ad) {
    const u = await urunFormu({ ad });
    if (u && u.id) { urunlerHam.push(u); urunler.push(u); urunler.sort((a, b) => trSirala(a.ad, b.ad)); urunSec(i, u); bildir('Ürün eklendi.'); }
  }
  function oneriGoster(input, i) {
    const metin = input.value.trim();
    if (!metin) return oneriKapat();
    const liste = urunAra(urunler, metin).map(u => ({
      html: `${urunFotoKucuk(u)}<b>${esc(u.ad)}</b><span>${esc(u.kod || '')}</span><span>Stok: ${sayi(u.stok)} ${esc(u.birim || '')}</span><span>${para(satisMi ? u.satis_fiyat : u.alis_fiyat)}</span>`,
      sec: () => urunSec(i, u),
    }));
    if (!urunler.some(u => trKucuk(u.ad) === trKucuk(metin))) {
      liste.push({ html: `<span class="yeni-urun">+ “${esc(metin)}” adıyla yeni ürün kartı aç</span>`, sec: () => yeniUrunOlarak(i, metin) });
      liste.push({ html: `<span class="soluk">Ürün kartı olmadan serbest satır olarak bırak</span>`, sec: () => { const m = $('[data-a="miktar"]', satir(i)); m.focus(); m.select(); } });
    }
    oneriAc(input, liste);
  }

  const tbody = $('#b_kalemler');
  tbody.addEventListener('input', e => {
    const tr = e.target.closest('tr[data-i]'); if (!tr) return;
    const i = +tr.dataset.i, k = B.kalemler[i], a = e.target.dataset.a;
    if (!a) return;
    const deger = e.target.value;
    if (a === 'aciklama') {
      k.aciklama = deger;
      const bagli = urunlerHam.find(x => String(x.id) === String(k.urun_id));
      if (bagli && bagli.ad !== deger) { k.urun_id = ''; $('[data-etiket]', tr).innerHTML = ''; if (k.birim2) { k.birim2 = k.birim2_oran = null; const b2 = $('.birim2', tr); if (b2) { b2.remove(); $('[data-b2not]', tr).remove(); } } }
      oneriGoster(e.target, i);
      return;
    }
    if (a === 'birim') { k.birim = deger; return; }
    if (a === 'satir_notu') { k.satir_notu = deger; return; }
    if (a === 'kdv_orani' && deger === 'elle') { kdvElleSor(+k.kdv_orani || 0).then(o => { if (o !== null) k.kdv_orani = o; satirCiz(); }); return; }
    if (a === 'kdv_dahil' || a === 'kdv_orani') { k[a] = +deger; toplamCiz(); return; }
    const v = hesapla(deger);
    if (v === '' || Number.isNaN(v)) return;  // yazarken yarım işlem ("15*") olabilir; kontrol kutudan çıkınca yapılır
    e.target.classList.remove('hatali');
    if (a === 'miktar2') {
      k.miktar = Math.round(v / k.birim2_oran * 10000) / 10000;
      satirSayilari(i, 'miktar2');
    } else if (a === 'tutar') {
      const carpan = (+k.miktar || 0) * (1 - (+k.iskonto_orani || 0) / 100);
      if (carpan > 0) { k.birim_fiyat = Math.round(v / carpan * 1e6) / 1e6; satirSayilari(i, 'tutar'); }
    } else {
      k[a] = v;
      satirSayilari(i, a);
    }
    toplamCiz();
  });
  tbody.addEventListener('keydown', e => {
    if (oneriTus(e)) return;
    if (e.key === 'Enter' && e.target.matches('input')) {
      e.preventDefault();
      // Enter bir sonraki kutuya geçer; satır sonundaysa yeni satır açar
      const gorunur = x => x.offsetParent !== null;
      // Birim kutusu atlanır: birim ürün kartından gelir
      const kutular = $$('#b_kalemler input:not([disabled]), #b_kalemler select:not([data-a="birim"])').filter(gorunur);
      const sira = kutular.indexOf(e.target);
      const tr = e.target.closest('tr'), satirKutulari = $$('input:not([disabled]), select:not([data-a="birim"])', tr).filter(gorunur);
      if (satirKutulari[satirKutulari.length - 1] === e.target && +tr.dataset.i === B.kalemler.length - 1) { $('#b_ekle').click(); return; }
      const sonraki = kutular[sira + 1]; if (sonraki) { sonraki.focus(); if (sonraki.select) sonraki.select(); }
    }
  });
  tbody.addEventListener('focusout', e => {
    const tr = e.target.closest('tr[data-i]'); if (!tr) return;
    const i = +tr.dataset.i, a = e.target.dataset.a;
    if (a === 'aciklama') setTimeout(() => {
      if (ONERI.input === e.target) oneriKapat();
      const k = B.kalemler[i]; if (!k || k.urun_id || !satir(i)) return;
      const ayni = urunler.find(u => trKucuk(u.ad).trim() === trKucuk(k.aciklama).trim());
      if (ayni) {  // adı birebir tutan ürün kartı varsa sessizce bağla (fiyat yazılmışsa korunur)
        if (!(+k.birim_fiyat > 0)) { urunSec(i, ayni); return; }
        Object.assign(k, { urun_id: ayni.id, birim: k.birim || ayni.birim, birim2: ayni.birim2 && +ayni.birim2_oran > 0 ? ayni.birim2 : null, birim2_oran: +ayni.birim2_oran || null });
      }
      $('[data-etiket]', satir(i)).innerHTML = urunEtiketi(k);
      const fs = $('[data-fiyatsec]', satir(i)); if (fs) fs.disabled = !k.urun_id;
    }, 180);
    if (a === 'tutar' || a === 'birim_fiyat') satirSayilari(i);
  });
  tbody.addEventListener('click', async e => {
    const kartac = e.target.closest('[data-kartac]');
    if (kartac) { const i = +kartac.closest('tr').dataset.i; yeniUrunOlarak(i, B.kalemler[i].aciklama); return; }
    const b2t = e.target.closest('[data-b2tanimla]');
    if (b2t) {
      const i = +b2t.closest('tr').dataset.i, u = urunlerHam.find(x => String(x.id) === b2t.dataset.b2tanimla);
      urunFormu(u).then(y => {
        if (!y || !y.id) return;
        Object.assign(u, y);
        const k = B.kalemler[i];
        if (y.birim2 && +y.birim2_oran > 0) { k.birim2 = y.birim2; k.birim2_oran = +y.birim2_oran; }
        satirCiz();
      });
      return;
    }
    const notac = e.target.closest('[data-notac]');
    if (notac) { const i = +notac.closest('tr').dataset.i; B.kalemler[i]._notAcik = true; satirCiz(); $('[data-a="satir_notu"]', satir(i)).focus(); return; }
    const yuv = e.target.closest('[data-yuvarla]');
    if (yuv) { const i = +yuv.closest('tr').dataset.i; B.kalemler[i].miktar = Math.ceil(B.kalemler[i].miktar - 1e-9); satirSayilari(i); toplamCiz(); return; }
    if (!e.target.closest('[data-sil]')) return;
    const i = +e.target.closest('tr').dataset.i;
    if ((B.kalemler[i].aciklama || '').trim() && !(await eminMisin(`"${B.kalemler[i].aciklama}" satırı silinsin mi?`))) return;
    B.kalemler.splice(i, 1);
    if (!B.kalemler.length) B.kalemler.push(bosKalem());
    satirCiz();
  });
  // Satır taşıma: sıra numarasından tutup sürüklenir; ürün, fiyat, not ve sipariş bağı satırla birlikte gider
  function satirTasi(nereden, nereye) {
    if (nereye < 0 || nereye >= B.kalemler.length || nereden === nereye) return;
    if (document.activeElement && document.activeElement.closest('#b_kalemler')) document.activeElement.blur();  // yazılmakta olan değer kaybolmasın
    oneriKapat();
    B.kalemler.splice(nereye, 0, B.kalemler.splice(nereden, 1)[0]);
    satirCiz();
    satir(nereye).classList.add('tasindi');
  }
  $('#b_kalemler').addEventListener('pointerdown', e => {
    const tut = e.target.closest('td.tut'); if (!tut || e.button) return;
    const govde = $('#b_kalemler'), tr = tut.parentNode, bas = +tr.dataset.i, y0 = e.clientY; if (govde.children.length < 2) return;
    e.preventDefault();
    let hedef = null, surukle = false, y = y0, kare = 0;
    const isaret = () => {
      $$('tr', govde).forEach(x => x.classList.remove('hedef-ust', 'hedef-alt'));
      const l = [...govde.children], n = l.findIndex(x => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
      hedef = n < 0 ? l.length : n;                                  // hedef: hangi satırın önüne
      if (hedef === bas || hedef === bas + 1) { hedef = null; return; }
      if (hedef < l.length) l[hedef].classList.add('hedef-ust'); else l[l.length - 1].classList.add('hedef-alt');
    };
    const kaydir = () => {  // ekranın kenarına gelince sayfa kayar
      const k = icerik(), r = k.getBoundingClientRect(), pay = y < r.top + 50 ? -9 : y > r.bottom - 110 ? 9 : 0;
      if (pay) { k.scrollTop += pay; isaret(); }
      kare = requestAnimationFrame(kaydir);
    };
    const git = ev => { y = ev.clientY; if (!surukle) { if (Math.abs(y - y0) < 4) return; surukle = true; tr.classList.add('tasiniyor'); document.body.classList.add('satir-surukle'); kaydir(); } isaret(); };
    const bitir = tasi => {
      cancelAnimationFrame(kare); document.removeEventListener('pointermove', git); document.removeEventListener('pointerup', birak); document.removeEventListener('pointercancel', iptal); document.removeEventListener('keydown', esc2, true);
      document.body.classList.remove('satir-surukle'); $$('tr', govde).forEach(x => x.classList.remove('hedef-ust', 'hedef-alt', 'tasiniyor'));
      if (tasi && surukle && hedef !== null && document.contains(tr)) satirTasi(bas, hedef > bas ? hedef - 1 : hedef);
    };
    const birak = () => bitir(true), iptal = () => bitir(false), esc2 = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); bitir(false); } };
    document.addEventListener('pointermove', git); document.addEventListener('pointerup', birak); document.addEventListener('pointercancel', iptal); document.addEventListener('keydown', esc2, true);
  });
  $('#b_kalemler').addEventListener('keydown', e => {
    if (!e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const tr = e.target.closest('tr[data-i]'); if (!tr) return;
    e.preventDefault(); e.stopPropagation();
    const i = +tr.dataset.i, n = i + (e.key === 'ArrowUp' ? -1 : 1), a = e.target.dataset.a;
    if (n < 0 || n >= B.kalemler.length) return;
    satirTasi(i, n);
    const k = a && $(`[data-a="${a}"]`, satir(n)); if (k) k.focus();
  }, true);
  $('#b_ekle').onclick = () => { B.kalemler.push(bosKalem()); satirCiz(); $('.urun-ara', satir(B.kalemler.length - 1)).focus(); };
  // Küçük KDV dahil / hariç seçimi: yeni satırların varsayılanı; "tümüne uygula" bütün satırları çevirir
  $$('[data-kdvdahil]').forEach(btn => btn.onclick = () => {
    B.kdv_dahil = +btn.dataset.kdvdahil; localStorage.setItem('kdv_dahil_varsayilan', B.kdv_dahil);
    $$('[data-kdvdahil]').forEach(x => x.classList.toggle('secili', x === btn));
    toplamCiz();
  });
  $('#b_hepsine').onclick = () => {
    B.kalemler.forEach(k => { k.kdv_dahil = B.kdv_dahil; });
    satirCiz();
    bildir(`Bütün satırlar "KDV ${B.kdv_dahil ? 'dahil' : 'hariç'}" yapıldı. Girdiğiniz fiyatlar aynı kaldı, toplamlar yeniden hesaplandı.`);
  };
  // Tüm KDV'leri sıfırla / tek oran yap
  $$('[data-tumkdv]').forEach(btn => btn.onclick = () => {
    B.kalemler.forEach(k => { k.kdv_orani = +btn.dataset.tumkdv; });
    satirCiz();
    bildir(+btn.dataset.tumkdv === 0 ? 'Bütün KDV\'ler sıfırlandı (%0).' : `Bütün satırların KDV'si %${btn.dataset.tumkdv} yapıldı.`);
  });
  // Seçilen carinin bilgileri kâğıt faturadaki gibi adın altında görünür
  const cariBilgiCiz = () => {
    const c = cariler.find(x => String(x.id) === String($('#b_cari').value));
    $('#b_cari_bilgi').innerHTML = c ? cariSatirlari(c) : '<span class="soluk">Cari seçin</span>';
  };
  $('#b_cari').addEventListener('change', cariBilgiCiz);
  $('#b_ek_ac').onclick = () => ekAc($('#b_ek_ic').hidden);
  $('#b_cari').addEventListener('change', () => toplamCiz());
  cariBilgiCiz();
  // --- Cari kilidi: bir carinin içinden açılan belgede ekran tek cariye bağlıdır.
  // Ad, adresle aynı kutuda büyük durur; borç / çek kutuları yazma ekranında gösterilmez.
  const cariKilitli = !carisiz && !!B.cari_id && (!!q.cari || cariBaglam);
  if (cariKilitli) {
    const kb = $('.ed-iki');
    const kilitle = () => {
      const c = cariler.find(x => String(x.id) === String($('#b_cari').value));
      $('#b_kilit_ad').textContent = c ? c.unvan : '';
      $('#b_kilit_foto').innerHTML = c && c.foto_ek_id ? `<img class="kb-foto" src="/api/ek/${c.foto_ek_id}" alt="">` : '';
      kb.classList.add('cari-kilitli');
    };
    kilitle();
  }
  $('#b_yenicari').onclick = async () => {
    const c = await cariFormu({ tip: satisMi ? 'musteri' : 'tedarikci' });
    if (c && c.id) { cariler.push(c); const s = $('#b_cari'); s.insertAdjacentHTML('beforeend', `<option value="${c.id}">${esc(c.unvan)}</option>`); s.value = c.id; s.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  const govdeOku = () => ({
      tur, cari_id: $('#b_cari').value, tarih: $('#b_tarih').value, vade_tarihi: $('#b_vade').value || null,
      no: $('#b_no').value, aciklama: $('#b_aciklama').value, kdv_dahil: B.kdv_dahil,
      kalemler: B.kalemler.filter(k => (k.aciklama || '').trim() || k.urun_id).map(k => ({
        id: k.id, urun_id: k.urun_id || null, kaynak_kalem_id: k.kaynak_kalem_id || null, aciklama: k.aciklama, miktar: k.miktar,
        birim: k.birim, birim_fiyat: k.birim_fiyat, iskonto_orani: k.iskonto_orani || 0, kdv_orani: k.kdv_orani, kdv_dahil: +k.kdv_dahil ? 1 : 0,
        birim2: k.birim2 || null, birim2_oran: k.birim2_oran || null, satir_notu: (k.satir_notu || '').trim() || null,
        iptal_miktar: +k.iptal_miktar || 0,
      })),
      tevkifat_orani: +B.tevkifat_orani || 0,
  });
  // --- Resmî fatura(lar): tikle → no, tarih, tutar → Tamam. Birkaç fatura girilebilir; hepsi buradan düzeltilir, belgeyle birlikte kaydedilir
  const RF = mevcut ? (mevcut.resmi || []).map(f => ({ id: f.id, no: f.no || '', tarih: f.tarih, tutar: f.pay, cok: f.belge_sayisi > 1 })) : [];
  let rfAcik = null, rfTamam = !!(mevcut && mevcut.resmi_tamam);  // rfAcik: yazılan satır (null = kapalı, -1 = yeni, n = düzenlenen)
  if ($('#b_rf_bant')) {
    const bant = $('#b_rf_bant'), alis = tur === 'alis_fatura';
    const hedef = () => r2(toplamlar().genel - (mevcut ? mevcut.iade_toplam || 0 : 0)), toplam = () => r2(RF.reduce((t, f) => t + f.tutar, 0));
    let tutarElle = false, tarihElle = false;
    rfOzet = () => rfAcik !== null ? 'Resmî fatura: Tamam bekliyor' : RF.length ? `${alis ? 'Gelen fatura' : 'Resmî fatura'} ${RF.length > 1 ? RF.length + ' adet' : RF[0].no || para(RF[0].tutar)}${rfTamam || hedef() - toplam() <= .009 ? ' ✓' : ` · kalan ${para(r2(hedef() - toplam()))}`}` : '';
    const durumCiz = () => {
      ekOzet();
      const k = $('#b_rf_durum'); if (!k) return;
      const fark = r2(hedef() - toplam());
      k.innerHTML = !RF.length ? '' : rfTamam || fark <= .009 ? `<span class="pozitif">✓ ${alis ? 'Geldi' : 'Kesildi'}</span>${!rfTamam && fark < -.009 ? ` <small class="soluk">(belgeden ${para(-fark)} fazla)</small>` : ''}`
        : `<span class="rf-sari">Kısmen · kalan <b>${para(fark)}</b></span>`;
      const t = $('#b_rf_tam'); if (t) t.hidden = !(RF.length && (fark > .009 || rfTamam));
    };
    const ciz = () => {
      const f = rfAcik === null ? null : rfAcik === -1 ? { no: '', tarih: $('#b_tarih').value, tutar: Math.max(0, r2(hedef() - toplam())) } : RF[rfAcik];
      bant.innerHTML = `<label class="onay"><input type="checkbox" id="b_rf" ${RF.length || rfAcik !== null ? 'checked' : ''}> <b>${alis ? 'Tedarikçi faturası geldi' : 'Resmî faturası kesildi'}</b></label>
        ${RF.map((x, n) => n === rfAcik ? '' : `<span class="rf-cip">✓ ${esc(x.no || 'no yok')} · ${tarih(x.tarih)} · <b>${para(x.tutar)}</b>${x.cok ? ' <small class="soluk">(birkaç belgeye bağlı; fatura sayfasından düzeltilir)</small>'
          : ` <button type="button" class="kucuk" data-rfd="${n}" data-ikonlu>Düzenle</button><button type="button" class="kucuk tehlike" data-rfs="${n}" data-ikonlu title="Kaldır" aria-label="${esc(x.no || 'fatura')} kaldır">✕</button>`}</span>`).join('')}
        ${f ? `<span class="rf-yaz"><input id="b_rf_no" value="${esc(f.no)}" placeholder="Fatura no" aria-label="Fatura no" autocomplete="off"><input type="date" id="b_rf_tarih" value="${esc(f.tarih)}" aria-label="Fatura tarihi">
          <input id="b_rf_tutar" class="hesap" inputmode="decimal" value="${sayiYaz(f.tutar, 2)}" placeholder="Tutar" aria-label="Fatura tutarı"><button type="button" class="kucuk renkli r-yesil" id="b_rf_ok" data-ikonlu>✓ Tamam</button><button type="button" class="kucuk" id="b_rf_vaz" data-ikonlu>Vazgeç</button></span>`
          : RF.length ? '<button type="button" class="kucuk" id="b_rf_ek" data-ikonlu>+ Başka fatura</button>' : ''}
        <span id="b_rf_durum"></span><label class="onay" id="b_rf_tam" hidden><input type="checkbox" id="b_rf_tamam" ${rfTamam ? 'checked' : ''}> tamamı faturalandı say</label>`;
      $('#b_rf').onchange = e => {
        if (e.target.checked) { ac(-1); return; }
        if (RF.length) { e.target.checked = true; bildir('Kaldırmak için faturanın yanındaki ✕ işaretine basın.', false, 4500); return; }
        rfAcik = null; ciz();
      };
      $$('[data-rfd]', bant).forEach(x => x.onclick = () => ac(+x.dataset.rfd));
      $$('[data-rfs]', bant).forEach(x => x.onclick = async () => { const n = +x.dataset.rfs; if (!(await eminMisin(`${RF[n].no || 'Bu fatura'} bilgisi kaldırılsın mı?\nBelgeyi kaydedince silinir.`, { evet: 'Evet, kaldır' }))) return; RF.splice(n, 1); if (!RF.length) rfTamam = false; rfAcik = null; rfDokunuldu = true; ciz(); });
      if ($('#b_rf_ek')) $('#b_rf_ek').onclick = () => ac(-1);
      $('#b_rf_tamam').onchange = e => { rfTamam = e.target.checked; rfDokunuldu = true; durumCiz(); };
      if (f) {
        $('#b_rf_vaz').onclick = () => { rfAcik = null; ciz(); };
        $('#b_rf_ok').onclick = tamam;
        $('#b_rf_tutar').addEventListener('input', () => { tutarElle = true; }); $('#b_rf_tarih').addEventListener('input', () => { tarihElle = true; });
        $$('.rf-yaz input', bant).forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); tamam(); } if (e.key === 'Escape') { e.stopPropagation(); rfAcik = null; ciz(); } }));
      }
      durumCiz();
    };
    const ac = n => { ekAc(true); rfAcik = n; tutarElle = tarihElle = n !== -1; rfDokunuldu = true; ciz(); $('#b_rf_no').focus(); };
    const tamam = () => {
      const x = { no: $('#b_rf_no').value.trim(), tarih: $('#b_rf_tarih').value, tutar: r2(hesapla($('#b_rf_tutar').value)) };
      if (!x.tarih) { bildir('Fatura tarihini girin.', true); $('#b_rf_tarih').focus(); return; }
      if (!(hesapla($('#b_rf_tutar').value) > 0)) { bildir('Fatura tutarını girin.', true); $('#b_rf_tutar').focus(); return; }
      if (x.no && RF.some((f, n) => n !== rfAcik && trKucuk(f.no) === trKucuk(x.no))) { bildir('Bu fatura no zaten girilmiş.', true); $('#b_rf_no').focus(); return; }
      if (rfAcik === -1) RF.push(x); else Object.assign(RF[rfAcik], x);
      rfAcik = null; rfDokunuldu = true; ciz();
    };
    rfCiz = () => {
      if (rfAcik === -1) { if (!tutarElle) $('#b_rf_tutar').value = sayiYaz(Math.max(0, r2(hedef() - toplam())), 2); if (!tarihElle) $('#b_rf_tarih').value = $('#b_tarih').value; }
      durumCiz();
    };
    $('#b_tarih').addEventListener('change', () => rfCiz());
    ciz();
  }
  let pesinOku = () => [], prOku = () => [];
  $('#b_kaydet').onclick = async () => {
    if ($('#b_kalemler .hatali')) { bildir('Kırmızı kutudaki işlem geçersiz. Örnek: 15*3 veya 25-12', true); $('#b_kalemler .hatali').focus(); return; }
    const govde = govdeOku();
    if (!govde.cari_id && !carisiz) { bildir((satisMi ? 'Müşteri' : 'Tedarikçi') + ' seçin.', true); $('#b_cari').focus(); hataIsaret($('.ed-cari')); return; }
    if (!govde.kalemler.length) { bildir('En az bir kalem girin.', true); hataIsaret($('.ed-urun')); return; }
    if (carisiz) {
      const sf = B.kalemler.findIndex(k => ((k.aciklama || '').trim() || k.urun_id) && !(+k.birim_fiyat > 0));
      if (sf >= 0) { bildir(`"${B.kalemler[sf].aciklama}" için fiyat yazın; fiyat sıfır olamaz.`, true); const i = $('[data-a="birim_fiyat"]', satir(sf)); i.focus(); i.select(); hataIsaret(i.closest('td')); return; }
      if (!(toplamlar().genel > 0)) { bildir('Fiş toplamı sıfır olamaz.', true); hataIsaret($('.toplam-sag')); return; }
    }
    const pesinat = await pesinOku();
    if (!pesinat) return;
    if (carisiz && !prOku()) return;
    if (rfAcik !== null) { ekAc(true); bildir('Resmî fatura bilgisinde "✓ Tamam"a basın ya da Vazgeç deyin.', true); $('#b_rf_bant').scrollIntoView({ block: 'center' }); $('#b_rf_ok').classList.add('hata-salla'); $('#b_rf_no').focus(); return; }
    const btn = $('#b_kaydet'); btn.disabled = true;
    if (!(await kayitsizKontrol())) { btn.disabled = false; return; }
    if (tur === 'satis_fatura') {
      // Yeni yazılan ya da bu kez sıfırlanan satırlar sorulur; önceden bedelsiz kaydedilmiş satır her düzenlemede sorulmaz
      const eskiSifir = new Set(mevcut ? mevcut.kalemler.filter(k => !(+k.birim_fiyat > 0)).map(k => k.id) : []);
      const sfl = B.kalemler.map((k, n) => [k, n]).filter(([k]) => ((k.aciklama || '').trim() || k.urun_id) && !(+k.birim_fiyat > 0) && !(k.id && eskiSifir.has(k.id)));
      if (sfl.length && !(await dikkatSor('fiyatı sıfır ürün var', `<p>Aşağıdaki ${sfl.length > 1 ? 'ürünlerin' : 'ürünün'} fiyatı <b>0,00 ₺</b>. Bedelsiz mi veriyorsunuz?</p><ul>${sfl.map(([k]) => `<li><b>${esc(k.aciklama || '')}</b> · ${sayi(k.miktar)} ${esc(k.birim || '')}</li>`).join('')}</ul>`, { devam: 'Evet, bedelsiz kaydet', geri: 'Geri dön, fiyat yazayım' }))) {
        btn.disabled = false; const i = $('[data-a="birim_fiyat"]', satir(sfl[0][1])); if (i) { i.focus(); i.select(); hataIsaret(i.closest('td')); } return;
      }
    }
    if (!(await fiyatKontrol())) { btn.disabled = false; bildir('Kaydedilmedi. Kırmızı satırdaki fiyatı düzeltip yeniden Kaydet\'e basın.', false, 7000); return; }
    if (!(await stokEksiUyari(tur, govdeOku().kalemler, mevcut && STOK_DUSEN.includes(mevcut.tur) ? mevcut.kalemler : []))) { btn.disabled = false; bildir('Kaydedilmedi.', false, 4000); return; }
    if (tur === 'satis_fatura') {
      const pesin = pesinat.filter(x => !['cek', 'senet'].includes(x.yontem)).reduce((t, x) => t + x.tutar, 0), eskiTutar = mevcut && String(mevcut.cari_id) === String($('#b_cari').value) ? mevcut.genel_toplam : 0;
      if (!(await limitUyari($('#b_cari').value, r2(toplamlar().genel - pesin - eskiTutar)))) { btn.disabled = false; bildir('Kaydedilmedi.', false, 4000); return; }
    }
    try {
      // Uyarı pencerelerinde satırlar düzeltilmiş olabilir (ör. kayıtsız ürün bağlandı): veriyi yeniden oku
      const guncel = govdeOku();
      if (carisiz) { const o = prOku(); if (!o) { btn.disabled = false; return; } guncel.odemeler = o; }
      if (pesinat.length) guncel.pesinat = pesinat;
      if (resmiVar({ tur }) && (rfDokunuldu || RF.length)) { guncel.resmi_liste = RF; guncel.resmi_tamam = rfTamam; }
      const s = mevcut ? await PUT('belgeler/' + mevcut.id, guncel) : await POST('belgeler', guncel);
      AYRILMA_KONTROL = null;
      bildir(`${TUR_AD[s.tur]} ${s.no} kaydedildi.`);
      if (YENI_EVRAK.length) await evrakYukle('belge', s.id, YENI_EVRAK);  // belge kaydedildi; yüklenemeyen dosya ayrıca bildirilir
      // Her kayıttan sonra "✓ Kaydedildi" penceresi açılır (Yazdır · Tahsilat yap · Yeni belge)
      location.hash = '#/belge/' + s.id + '?kaydedildi=1';
    } catch (e) { bildir(e.message, true); btn.disabled = false; }
  };
  // --- Geçmiş fiyatlar (KDV hariç, iskonto sonrası): satış ya da alış yönünde, bu cariye / diğer carilere
  const fiyatOnbellek = {};
  const fiyatGetir = (urunId, yon = satisMi ? 'satis' : 'alis') => {
    const key = [urunId, yon, $('#b_cari').value].join(':');
    if (!fiyatOnbellek[key]) fiyatOnbellek[key] = GET(`urun-fiyatlari?urun_id=${urunId}&cari_id=${$('#b_cari').value || 0}&yon=${yon}&haric_belge=${mevcut ? mevcut.id : 0}`);
    return fiyatOnbellek[key];
  };
  // Aynı birimdeki en son fiyat (bu cari + diğerleri birlikte)
  const sonFiyat = (r, birim) => [...(r.bu_cari || []), ...(r.diger || [])].filter(x => (x.birim || '') === (birim || ''))
    .sort((a, b) => (b.tarih + b.belge_id > a.tarih + a.belge_id ? 1 : -1))[0];
  const yuzdeYaz = f => `${f < 0 ? '−' : '+'}%${sayi(Math.abs(Math.round(f)))}`;

  // --- Fiyat seç penceresi: satırdaki ₺ düğmesi ya da fiyat kutusunda F2
  async function fiyatSecPenceresi(i, yon = satisMi ? 'satis' : 'alis') {
    // Sade ve gizli: ilk bakışta yalnız "bu cariye son", "en düşük" ve "ortalama" görünür.
    // Listeler, alış / maliyet ve uyarılar kapalı bölümlerde; yalnız tıklanınca açılır (yandaki müşteri ekranı görebilir).
    const k = B.kalemler[i]; if (!k || !k.urun_id) { bildir('Fiyat geçmişi için önce ürün kartından ürün seçin.', true); return; }
    const u = urunlerHam.find(x => String(x.id) === String(k.urun_id)) || {};
    const birim = k.birim || '';
    const [r, alis] = await Promise.all([fiyatGetir(k.urun_id, yon), satisMi && Y('maliyet') ? fiyatGetir(k.urun_id, 'alis') : null]);
    const o = (r.ozet || {})[birim];
    const sonAlis = alis ? sonFiyat(alis, birim) : null;
    const buSon = (r.bu_cari || []).find(x => (x.birim || '') === birim);
    const kartFiyat = +(yon === 'satis' ? u.satis_fiyat : u.alis_fiyat) || 0;
    const satisGorunum = yon === 'satis';
    const ref = o && (o.orta || o.ort);
    const secDugme = (f, ad, ana) => `<button class="kucuk ${ana ? 'ana' : ''}" data-sec="${f}" data-ad="${esc(ad)}">Seç</button>`;
    // Bağlam uyarıları (maliyet içerebilir; kapalı bölümde durur)
    const uyarilar = [];
    if (satisGorunum && sonAlis && ref && sonAlis.net_fiyat >= ref)
      uyarilar.push(`Son alış fiyatı (<b>${para(sonAlis.net_fiyat)}</b>) tipik satış fiyatının (<b>${para(ref)}</b>) üstünde; tipik fiyattan satmak zarar ettirir.`);
    if (buSon && ref && Math.abs(buSon.net_fiyat - ref) / ref * 100 >= FIYAT_UYARI_ESIK)
      uyarilar.push(`Bu cariye verilen son fiyat tipik fiyattan ${yuzdeYaz((buSon.net_fiyat - ref) / ref * 100)} farklı.`);
    if (kartFiyat && ref && Math.abs(kartFiyat - ref) / ref * 100 >= FIYAT_UYARI_ESIK)
      uyarilar.push(`Ürün kartındaki fiyat (<b>${para(kartFiyat)}</b>) uygulanan fiyattan ${yuzdeYaz((kartFiyat - ref) / ref * 100)} farklı; kart güncel olmayabilir.`);
    if (satisGorunum && sonAlis && kartFiyat && kartFiyat < sonAlis.net_fiyat) uyarilar.push('Ürün kartındaki satış fiyatı son alış fiyatının altında.');
    if (o && o.en_cok > 0 && o.en_az > 0 && o.en_cok / o.en_az >= 3) uyarilar.push(`Geçmiş fiyatlar çok dağınık (${para(o.en_az)} – ${para(o.en_cok)}).`);

    const kart = (ad, f, alt, ana) => f > 0 ? `<div class="fs-kart ${ana ? 'fs-oncelik' : ''}"><span>${ad}</span><b>${para(f)}</b><small>${alt || ''}</small>${secDugme(f, ad, ana)}</div>` : '';
    const liste = (lst, cariGoster) => {
      const satirlar = (lst || []).slice(0, 12);
      return satirlar.length ? `<table class="fs-tablo"><tbody>${satirlar.map(x => {
        const ayni = (x.birim || '') === birim;
        return `<tr class="${ayni ? '' : 'soluk'}"><td>${tarih(x.tarih)}</td><td class="fs-ad">${cariGoster ? esc(x.unvan) : esc(x.no)}</td>
          <td class="sag">${sayi(x.miktar)} ${esc(x.birim || '')}</td><td class="sag"><b>${para(x.net_fiyat)}</b></td>
          <td class="sag">${ayni ? secDugme(x.net_fiyat, (cariGoster ? x.unvan : 'Bu cari') + ' ' + tarih(x.tarih)) : '<small>farklı birim</small>'}</td></tr>`;
      }).join('')}</tbody></table>` : '<div class="soluk bos-kucuk">Kayıt yok.</div>';
    };
    const say = lst => (lst || []).filter(x => (x.birim || '') === birim).length;
    const kim = satisMi ? ['Bu cariye verilen fiyatlar', 'Diğer carilere verilen fiyatlar'] : ['Bu cariden alınan fiyatlar', 'Diğer carilerden alınan fiyatlar'];
    const m = modalAc({
      baslik: `Fiyat seç · ${k.aciklama}`,
      govde: `${!satisGorunum && satisMi ? '<div class="fs-mod">Alış fiyatları gösteriliyor <a href="javascript:void 0" data-yon="satis">‹ satışlara dön</a></div>' : ''}
        <div class="fs-kartlar fs-uc">
          ${kart(satisMi ? 'Bu cariye son' : 'Bu cariden son', buSon && buSon.net_fiyat, buSon ? tarih(buSon.tarih) : 'bu cariye satış yok', true)}
          ${kart('En düşük', o && o.en_az, o ? `${o.adet} kayıt içinde` : '')}
          ${kart('Ortalama', ref, 'tipik fiyat')}
          ${!buSon && !o ? `<div class="soluk">Bu ürün için ${esc(birim)} biriminde geçmiş fiyat yok.</div>` : ''}
        </div>
        <details class="fs-bolum"><summary>${kim[0]} <small>(${say(r.bu_cari)})</small></summary>${liste(r.bu_cari, false)}</details>
        <details class="fs-bolum"><summary>${kim[1]} <small>(${say(r.diger)})</small></summary>${liste(r.diger, true)}</details>
        ${satisGorunum && satisMi ? `<details class="fs-bolum"><summary>Ek bilgiler</summary>
          ${sonAlis ? `<div class="fs-maliyet">Son alış: <b>${para(sonAlis.net_fiyat)}</b> <small class="soluk">${tarih(sonAlis.tarih)} · ${esc(sonAlis.unvan)}</small>
            ${[['Bu cariye son', buSon && buSon.net_fiyat], ['En düşük', o && o.en_az], ['Ortalama', ref]].filter(([, f]) => f > 0).map(([ad, f]) =>
              `<div>${ad}: <b class="${f < sonAlis.net_fiyat ? 'negatif' : 'pozitif'}">${f < sonAlis.net_fiyat ? 'zarar' : 'kâr'} ${yuzdeYaz((f - sonAlis.net_fiyat) / sonAlis.net_fiyat * 100)}</b></div>`).join('')}</div>`
            : '<div class="soluk bos-kucuk">Bu ürün için alış kaydı yok.</div>'}
          ${kartFiyat ? `<div class="fs-maliyet">Ürün kartı satış fiyatı: <b>${para(kartFiyat)}</b> ${secDugme(kartFiyat, 'Ürün kartı')}</div>` : ''}
          <a href="javascript:void 0" data-yon="alis">Bütün alış fiyatlarını göster ›</a></details>` : ''}
        ${uyarilar.length ? `<details class="fs-bolum fs-uyari"><summary>⚠ Dikkat edilecekler <small>(${uyarilar.length})</small></summary><ul>${uyarilar.map(x => `<li>${x}</li>`).join('')}</ul></details>` : ''}
        <div class="fs-elle"><label>Başka fiyat <input id="fs_elle" class="hesap sayi" inputmode="decimal" placeholder="ör. 120"></label>
          <button class="ana" id="fs_elle_sec">Kullan</button><span id="fs_elle_bilgi" class="soluk"></span></div>`,
      dugmeler: [{ metin: 'Vazgeç', tikla: kap => { kap(); geriDon(); } }],
      kapaninca: () => geriDon(),
    });
    function geriDon() { setTimeout(() => { const f = $('[data-a="birim_fiyat"]', satir(i)); if (f) { f.focus(); f.select(); } }, 250); }
    function sec(net, ad) {
      k.iskonto_orani = 0;
      k.birim_fiyat = +k.kdv_dahil ? Math.round(net * (1 + (+k.kdv_orani || 0) / 100) * 10000) / 10000 : net;
      k._onayliFiyat = fiyatAnahtar(k);
      const tr = satir(i); if (tr) $('[data-a="iskonto_orani"]', tr).value = '0';
      satirSayilari(i); toplamCiz();
      m.kapat(); geriDon();
      bildir(`${k.aciklama}: ${para(net)} yazıldı.`);
    }
    $$('[data-sec]', m.arka).forEach(b => b.onclick = () => sec(+b.dataset.sec, b.dataset.ad));
    $$('[data-yon]', m.arka).forEach(b => b.onclick = () => { m.kapat(); fiyatSecPenceresi(i, b.dataset.yon); });
    const elle = $('#fs_elle', m.arka);
    // Elle yazılan fiyat için yalnız tipik fiyata göre fark; maliyet bilgisi gösterilmez
    elle.addEventListener('input', () => { const v = hesapla(elle.value); $('#fs_elle_bilgi', m.arka).textContent = v > 0 && ref ? `tipik fiyata göre ${yuzdeYaz((v - ref) / ref * 100).replace('−', '-')}` : ''; });
    const elleSec = async () => {
      const v = hesapla(elle.value);
      if (!(v > 0)) { bildir('Geçerli bir fiyat yazın.', true); elle.focus(); return; }
      if (ref && Math.abs(v - ref) / ref * 100 >= FIYAT_UYARI_ESIK && !(await eminMisin(`${para(v)} tipik fiyattan çok farklı.\nYine de kullanılsın mı?`, { evet: 'Evet, kullan' }))) { elle.focus(); return; }
      if (satisGorunum && sonAlis && v < sonAlis.net_fiyat && !(await eminMisin(`${para(v)} maliyetin altında.\nYine de kullanılsın mı?`, { evet: 'Evet, kullan' }))) { elle.focus(); return; }
      sec(v, 'elle');
    };
    $('#fs_elle_sec', m.arka).onclick = elleSec;
    elle.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); elleSec(); } });
    // Enter ile "bu cariye son" fiyat seçilir: öncelikli Seç düğmesine odaklan
    setTimeout(() => { const ilk = $('.fs-oncelik [data-sec]', m.arka) || $('[data-sec]', m.arka) || elle; ilk.focus(); }, 80);
  }
  tbody.addEventListener('click', e => {
    const b = e.target.closest('[data-fiyatsec]'); if (!b) return;
    fiyatSecPenceresi(+b.closest('tr').dataset.i);
  });
  tbody.addEventListener('keydown', e => {
    if (e.key === 'F2' && e.target.dataset.a === 'birim_fiyat') { e.preventDefault(); fiyatSecPenceresi(+e.target.closest('tr').dataset.i); }
  });
  // --- Kayıtsız ürün denetimi: ürün kartına bağlı olmayan satır varsa kaydetmeden önce sor, benzer kayıtlı ürünü öner
  const benzerUrunler = metin => {
    const bul = urunAra(urunler, metin, 4);
    if (bul.length) return bul;
    const parcalar = trKucuk(metin).split(/[\s*×.,\/-]+/).filter(p => p.length >= 3);  // "p300" → "p30…" ile başlayanlar
    return urunler.filter(u => parcalar.some(p => trKucuk(u.ad).split(/\s+/).some(w => w.startsWith(p.slice(0, Math.max(3, p.length - 1)))))).slice(0, 4);
  };
  function kayitsizKontrol() {
    const satirlar = B.kalemler.map((k, i) => ({ k, i })).filter(({ k }) => !k.urun_id && (k.aciklama || '').trim());
    if (!satirlar.length) return Promise.resolve(true);
    return new Promise(coz => {
      let bitti = false;
      const son = sonuc => { if (!bitti) { bitti = true; coz(sonuc); } };
      const m = modalAc({
        baslik: 'Kayıtlı olmayan ürün',
        govde: `<div class="uyari-kutu">Aşağıdaki ${satirlar.length > 1 ? 'satırlar' : 'satır'} <b>ürün kartına bağlı değil</b>. Böyle kaydedilirse
            stok tutulmaz, fiyat geçmişi ve fiyat uyarıları çalışmaz. Yazım hatası olabilir; benzer kayıtlı ürünü seçin ya da yeni ürün kartı açın.</div>
          ${satirlar.map(({ k, i }) => {
            const benzer = benzerUrunler(k.aciklama);
            return `<div class="kayitsiz-satir" data-ks="${i}"><div><b>${i + 1}. satır:</b> “${esc(k.aciklama)}”</div>
              <div class="ks-secenek">${benzer.map(u => `<button class="kucuk" data-ks-urun="${u.id}">Bunu kullan: <b>${esc(u.ad)}</b></button>`).join('')}
                <button class="kucuk" data-ks-yeni>+ “${esc(k.aciklama)}” adıyla ürün kartı aç</button></div></div>`;
          }).join('')}`,
        dugmeler: [
          { metin: 'Geri dön', tikla: kap => { kap(); son(false); } },
          { metin: 'Serbest satır olarak kaydet', sinif: 'renkli r-turuncu', tikla: kap => { kap(); son(true); } },
        ],
        kapaninca: () => son(false),
      });
      const satirBitti = el => { el.classList.add('cozuldu'); el.querySelector('.ks-secenek').innerHTML = '<span class="pozitif">✓ Ürün kartına bağlandı</span>'; };
      const hepsiBitti = () => { if (satirlar.every(({ k }) => k.urun_id)) { m.kapat(); son(true); } };
      $$('[data-ks-urun]', m.arka).forEach(b => b.onclick = () => {
        const el = b.closest('[data-ks]'), i = +el.dataset.ks, k = B.kalemler[i], u = urunler.find(x => String(x.id) === b.dataset.ksUrun);
        const fiyat = +k.birim_fiyat || 0;
        urunSec(i, u);
        if (fiyat > 0) { k.birim_fiyat = fiyat; satirCiz(); }  // yazılan fiyat korunur
        satirBitti(el); hepsiBitti();
      });
      $$('[data-ks-yeni]', m.arka).forEach(b => b.onclick = async () => {
        const el = b.closest('[data-ks]'), i = +el.dataset.ks, k = B.kalemler[i];
        const fiyat = +k.birim_fiyat || 0;
        const u = await urunFormu({ ad: k.aciklama, birim: k.birim });
        if (u && u.id) {
          urunlerHam.push(u); urunler.push(u); urunler.sort((a, b2) => trSirala(a.ad, b2.ad)); urunSec(i, u);
          if (fiyat > 0) { k.birim_fiyat = fiyat; satirCiz(); }
          satirBitti(el); hepsiBitti();
        }
      });
    });
  }
  // --- Fiyat denetimi: yazılan fiyat ürünün tipik (ortanca) geçmiş fiyatından %50 ve fazla saparsa uyarı
  // Ortanca kullanılır: ürün 50 kez 100'den, 2 kez 1000'den satılmışsa tipik fiyat 100'dür; 1000 yazılırsa yine uyarılır
  const fiyatAnahtar = k => `${k.urun_id}|${k.birim || ''}|${r2(kalemHesapla(k, B.kdv_dahil).net / (+k.miktar || 1))}`;
  async function fiyatSapma(k) {
    if (!k.urun_id || !(+k.miktar > 0) || !(+k.birim_fiyat > 0)) return null;
    const [r, alis] = await Promise.all([fiyatGetir(k.urun_id).catch(() => null), satisMi && Y('maliyet') ? fiyatGetir(k.urun_id, 'alis').catch(() => null) : null]);
    const o = r && r.ozet && r.ozet[k.birim || ''];  // yalnız aynı birimdeki geçmiş fiyatlarla karşılaştırılır
    const ref = o && (o.orta || o.ort);
    const net = kalemHesapla(k, B.kdv_dahil).net / k.miktar;
    const sonAlis = alis ? sonFiyat(alis, k.birim) : null;
    const zarar = satisMi && !Y('maliyet') ? !!(await GET(`fiyat-kontrol?urun_id=${k.urun_id}&birim=${encodeURIComponent(k.birim || '')}&net=${net}`).catch(() => ({}))).altinda
      : !!(sonAlis && sonAlis.net_fiyat > 0 && net < sonAlis.net_fiyat - 0.005);  // satışta son alış fiyatının altı
    const fark = ref > 0 ? (net - ref) / ref * 100 : 0;
    const sapma = ref > 0 && Math.abs(fark) >= FIYAT_UYARI_ESIK;
    return sapma || zarar ? { k, net, o: o || { adet: 0, en_az: 0, en_cok: 0 }, ref: ref || 0, fark, sapma, zarar, maliyet: sonAlis && sonAlis.net_fiyat } : null;
  }
  const sapmaTablosu = sapmalar => `<table class="tablo sapma-tablo"><thead><tr><th>Ürün</th><th class="sag">Yazdığınız</th><th class="sag">Tipik fiyat</th><th class="sag">Geçmiş</th><th class="sag">Fark</th>
      ${sapmalar.some(x => x.maliyet) ? '<th class="sag">Son alış</th>' : ''}</tr></thead>
    <tbody>${sapmalar.map(x => `<tr><td><b>${esc(x.k.aciklama)}</b><small class="soluk">birim: ${esc(x.k.birim || '')}</small></td><td class="sag"><b>${para(x.net)}</b></td><td class="sag">${x.ref ? para(x.ref) : '—'}</td>
      <td class="sag"><small>${x.o.adet ? `${x.o.adet} kez · ${para(x.o.en_az)} – ${para(x.o.en_cok)}` : 'geçmiş yok'}</small></td>
      <td class="sag ${x.fark < 0 ? 'negatif' : 'pozitif'}">${x.sapma ? `<b>${x.fark < 0 ? '−' : '+'}%${sayi(Math.abs(Math.round(x.fark)))} ${x.fark < 0 ? 'düşük' : 'yüksek'}</b>` : ''}</td>
      ${sapmalar.some(y => y.maliyet) ? `<td class="sag">${x.maliyet ? para(x.maliyet) : ''}${x.zarar ? '<br><b class="negatif">altında: zarar</b>' : ''}</td>` : ''}</tr>`).join('')}</tbody></table>
    <p class="soluk" style="margin-bottom:0">Tipik fiyat: bu ürünün aynı birimdeki geçmiş faturalarının ortanca fiyatı (KDV hariç, iskonto sonrası). Birkaç farklı satış bu değeri değiştirmez.</p>`;
  // Fiyat yazılır yazılmaz (kutudan çıkınca) denetle
  let anlikAcik = false;
  // "Geri dön, düzelteyim": sapan satırlar kırmızı yanar, fiyat kutusunun altında ne beklendiği yazar; ilk satırın fiyatına gidilir
  function sapmaIsaretle(sapmalar) {
    let ilk = null;
    sapmalar.forEach(x => {
      const i = B.kalemler.indexOf(x.k), tr = satir(i); if (!tr) return;
      const kutu = $('[data-a="birim_fiyat"]', tr), td = kutu && kutu.closest('td'); if (!kutu) return;
      tr.classList.add('fiyat-hatali'); kutu.classList.add('fiyat-hatali-kutu');
      $$('.fiyat-ipucu', td).forEach(e => e.remove());
      const ne = [x.sapma ? `tipik ${para(x.ref)} · %${sayi(Math.abs(Math.round(x.fark)))} ${x.fark < 0 ? 'düşük' : 'yüksek'}` : '', x.zarar ? (x.maliyet ? `son alış ${para(x.maliyet)}` : 'son alışın altında') : ''].filter(Boolean).join(' · ');
      td.insertAdjacentHTML('beforeend', `<div class="fiyat-ipucu">↑ ${esc(ne)}</div>`);
      const temizle = () => { tr.classList.remove('fiyat-hatali'); kutu.classList.remove('fiyat-hatali-kutu'); $$('.fiyat-ipucu', td).forEach(e => e.remove()); };
      kutu.addEventListener('input', temizle, { once: true });
      if (!ilk) ilk = { tr, kutu };
    });
    if (ilk) setTimeout(() => { ilk.tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); ilk.kutu.focus(); ilk.kutu.select(); }, 250);
  }
  let fiyatSessiz = false;  // "Bu belgede artık sorma" seçilince bu belge kapanana kadar pencere yerine küçük uyarı
  // Sessiz uyarı: fiyat kutusu "tık tık tık" sallanır, üstünde el sallayan "Emin misin?" baloncuğu belirip kaybolur
  function fiyatBaloncuk(i, x) {
    const tr = satir(i); if (!tr) return;
    const td = $('[data-a="birim_fiyat"]', tr).closest('td'), kutu = $('[data-a="birim_fiyat"]', tr);
    $$('.fiyat-baloncuk', td).forEach(b => b.remove());
    const ne = x.zarar ? 'son alışın altında' : `tipikten %${sayi(Math.abs(Math.round(x.fark)))} ${x.fark < 0 ? 'düşük' : 'yüksek'}`;
    td.insertAdjacentHTML('beforeend', `<div class="fiyat-baloncuk"><span class="el">👋</span> Emin misin? <small>${esc(ne)}</small></div>`);
    kutu.classList.remove('tiktik'); void kutu.offsetWidth; kutu.classList.add('tiktik');
    setTimeout(() => { const b = $('.fiyat-baloncuk', td); if (b) b.remove(); kutu.classList.remove('tiktik'); }, 2600);
  }
  async function fiyatAnlikKontrol(i) {
    const k = B.kalemler[i]; if (!k || anlikAcik) return;
    const x = await fiyatSapma(k);
    if (!x || k._onayliFiyat === fiyatAnahtar(k)) return;
    if (fiyatSessiz) { fiyatBaloncuk(i, x); return; }
    anlikAcik = true;
    const bitir = () => {
      anlikAcik = false;
      if (k._onayliFiyat !== fiyatAnahtar(k)) setTimeout(() => { const f = $('[data-a="birim_fiyat"]', satir(i)); if (f) { f.focus(); f.select(); } }, 250);
    };
    modalAc({
      baslik: 'Fiyatı kontrol edin', genis: true,
      govde: `<div class="uyari-kutu"><b>Hata yapmış olabilirsiniz.</b> ${i + 1}. satırdaki <b>${esc(k.aciklama)}</b> için yazdığınız fiyat
          ${x.sapma ? `bu ürünün tipik fiyatından <b>%${sayi(Math.abs(Math.round(x.fark)))} ${x.fark < 0 ? 'düşük' : 'yüksek'}</b>` : ''}${x.sapma && x.zarar ? ' ve ' : ''}
          ${x.zarar ? `son alış fiyatının ${x.maliyet ? `(<b>${para(x.maliyet)}</b>) ` : ''}<b>altında; zararına satış</b> olur` : ''}. Lütfen kontrol edin.
          <br><small>Geçmiş fiyatlardan seçmek için fiyat kutusunun yanındaki <b>₺</b> düğmesine basın.</small></div>${sapmaTablosu([x])}`,
      dugmeler: [
        { metin: 'Bu belgede artık sorma', sinif: 'sessiz-dugme', tikla: kap => {
          fiyatSessiz = true; k._onayliFiyat = fiyatAnahtar(k); kap(); bitir();
          bildir('Bu belge kaydedilene kadar fiyat penceresi açılmayacak; yalnız fiyat kutusunda küçük bir "Emin misin?" uyarısı çıkacak.', false, 7000);
        } },
        { metin: 'Fiyatı düzelteyim', sinif: 'ana', tikla: kap => { kap(); anlikAcik = false; sapmaIsaretle([x]); } },
        { metin: 'Fiyat doğru, devam', sinif: 'renkli r-turuncu', tikla: kap => { k._onayliFiyat = fiyatAnahtar(k); kap(); bitir(); } },
      ],
      kapaninca: bitir,
    });
  }
  tbody.addEventListener('change', e => {
    const tr = e.target.closest('tr[data-i]'); if (!tr) return;
    if (['birim_fiyat', 'tutar', 'iskonto_orani', 'birim'].includes(e.target.dataset.a)) setTimeout(() => fiyatAnlikKontrol(+tr.dataset.i), 60);
  });
  // Kaydetmeden önce: onaylanmamış sapmalar toplu olarak bir kez daha sorulur
  async function fiyatKontrol() {
    if (fiyatSessiz) return true;  // kullanıcı bu belge için fiyat sorularını kapattı
    const sapmalar = [];
    for (const k of B.kalemler) {
      const x = await fiyatSapma(k);
      if (x && k._onayliFiyat !== fiyatAnahtar(k)) sapmalar.push(x);
    }
    if (!sapmalar.length) return true;
    return new Promise(coz => {
      modalAc({
        baslik: 'Dikkat: fiyat alışılmışın dışında', genis: true,
        govde: `<div class="uyari-kutu"><b>Emin misiniz?</b> Aşağıdaki ${sapmalar.length > 1 ? 'ürünlerin' : 'ürünün'} fiyatı tipik fiyatından
            belirgin biçimde ${sapmalar.every(x => x.fark < 0) ? 'düşük' : sapmalar.every(x => x.fark > 0) ? 'yüksek' : 'farklı'}. Hata yapmış olabilirsiniz; lütfen kontrol edin.</div>${sapmaTablosu(sapmalar)}`,
        dugmeler: [
          { metin: 'Geri dön, düzelteyim', sinif: 'ana', tikla: k => { k(); coz(false); sapmaIsaretle(sapmalar); } },
          { metin: 'Eminim, kaydet', sinif: 'renkli r-turuncu', tikla: k => { sapmalar.forEach(x => { x.k._onayliFiyat = fiyatAnahtar(x.k); }); k(); coz(true); } },
        ],
        kapaninca: () => coz(false),
      });
    });
  }
  // --- Tevkifat: KDV'nin bir kısmını alıcı öder; genel toplamdan düşer. Hazır oranlar ya da elle oran / tutar
  if ($('#b_tevkifat')) $('#b_tevkifat').onclick = () => {
    const kdv = toplamlar().kdv, mevcutOran = +B.tevkifat_orani || 0;
    const hazir = TEVKIFAT_ORANLARI.some(o => Math.abs(o - mevcutOran) < 1e-9);
    const m = modalAc({
      baslik: 'KDV tevkifatı',
      govde: `<p>Tevkifat oranını seçin. Tevkif edilen KDV genel toplamdan düşülür; cariye kalan tutar yansır.
          ${mevcutOran ? `<br>Şu an: <b>${tevkifatYaz(mevcutOran)}</b> · ${para(r2(kdv * mevcutOran))}` : ''}</p>
        <div class="tev-secenek">${TEVKIFAT_ORANLARI.map(o => `<button class="${Math.abs(mevcutOran - o) < 1e-9 ? 'ana' : ''}" data-tev="${o}">${tevkifatYaz(o)}</button>`).join('')}</div>
        <div class="tev-elle"><b>Elle giriş</b>
          <label>Oran <input id="tev_oran" placeholder="ör. 6/10, %60 veya 0,6" value="${mevcutOran && !hazir ? esc(tevkifatYaz(mevcutOran)) : ''}"></label>
          <span class="soluk">ya da</span>
          <label>Tevkif edilecek tutar <input id="tev_tutar" class="hesap sayi" inputmode="decimal" placeholder="ör. 150"></label>
          <button class="ana" id="tev_uygula">Uygula</button>
          <div id="tev_bilgi" class="soluk"></div></div>
        <p class="soluk" style="margin-bottom:0">Faturadaki KDV: ${para(kdv)}. Oranı faturadaki tevkifat koduna göre seçin; KDV'si %0 olan satırlarda tevkifat çıkmaz.</p>`,
      dugmeler: [{ metin: 'Kapat', tikla: k => k() }, ...(mevcutOran ? [{ metin: 'Tevkifatı kaldır', sinif: 'tehlike', tikla: k => { B.tevkifat_orani = 0; toplamCiz(); k(); bildir('Tevkifat kaldırıldı.'); } }] : [])],
    });
    const uygula = oran => {
      B.tevkifat_orani = Math.round(oran * 1e6) / 1e6; toplamCiz(); m.kapat();
      if (!toplamlar().kdv) bildir('Satırlarda KDV yok; tevkifat tutarı 0 çıkar. Önce KDV oranını verin.', true, 7000);
      else bildir(`Tevkifat uygulandı: ${tevkifatYaz(B.tevkifat_orani)} · ${para(toplamlar().tev)}.`);
    };
    $$('[data-tev]', m.arka).forEach(b => b.onclick = () => uygula(+b.dataset.tev));
    const elleOran = () => {
      const t = $('#tev_tutar', m.arka).value.trim();
      if (t) { const v = hesapla(t); return kdv > 0 && v > 0 ? v / kdv : NaN; }
      return oranOku($('#tev_oran', m.arka).value);
    };
    const bilgi = () => { const o = elleOran(); $('#tev_bilgi', m.arka).innerHTML = o > 0 && o <= 1 ? `= ${tevkifatYaz(o)} · tevkif edilen KDV <b>${para(r2(kdv * o))}</b>` : ''; };
    $('#tev_oran', m.arka).addEventListener('input', () => { $('#tev_tutar', m.arka).value = ''; bilgi(); });
    $('#tev_tutar', m.arka).addEventListener('input', () => { $('#tev_oran', m.arka).value = ''; bilgi(); });
    const elleUygula = () => {
      const o = elleOran();
      if (!(o > 0 && o <= 1)) { bildir($('#tev_tutar', m.arka).value.trim() ? `Tutar 0 ile KDV (${para(kdv)}) arasında olmalı.` : 'Oranı 6/10, %60 ya da 0,6 gibi yazın (en çok 10/10).', true); return; }
      uygula(o);
    };
    $('#tev_uygula', m.arka).onclick = elleUygula;
    $$('#tev_oran, #tev_tutar', m.arka).forEach(x => x.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); elleUygula(); } }));
    bilgi();
  };
  // --- Toplamdan iskonto: hedef genel toplamı yazın, aradaki fark satırlara oranlanır. Uygulanmışsa iptal edilebilir
  $('#b_iskonto').onclick = () => {
    const once = toplamlar();
    if (!(once.genel > 0)) { bildir('Önce kalemleri girin.', true); return; }
    const iskontoVar = B.kalemler.some(k => +k.iskonto_orani);
    const m = modalAc({
      baslik: 'Toplamdan iskonto',
      govde: `${iskontoVar ? `<div class="uyari-kutu">Bu belgede iskonto var: <b>${para(once.isk)}</b>${B._iskYedek ? ' (toplamdan iskonto ile)' : ''}.
            Kaldırmak için <b>İskontoyu iptal et</b>'e basın; yeni bir toplam yazarsanız iskonto onun üstüne uygulanır.</div>` : ''}
        <p>Şu anki genel toplam <b>${para(once.genel)}</b>. Müşteriden alınacak tutarı yazın; aradaki fark bütün satırlara tutarlarıyla orantılı iskonto olarak dağıtılır.</p>
        <label>Yeni genel toplam <input id="isk_hedef" class="hesap sayi" inputmode="decimal" placeholder="ör. 1000" style="font-size:18px"></label>
        <div id="isk_bilgi" class="soluk" style="margin-top:8px"></div>`,
      dugmeler: [{ metin: 'Vazgeç', tikla: k => k() },
        ...(iskontoVar ? [{ metin: 'İskontoyu iptal et', sinif: 'tehlike', tikla: k => { iptal(); k(); } }] : []),
        { metin: 'Uygula', sinif: 'ana', tikla: async k => { if (await uygula()) k(); } }],
    });
    const inp = $('#isk_hedef', m.arka);
    const goster = () => { const h = hesapla(inp.value); $('#isk_bilgi', m.arka).innerHTML = h > 0 && h < once.genel
      ? `İskonto: <b>${para(once.genel - h)}</b> (%${sayi(Math.round((1 - h / once.genel) * 10000) / 100)})` : ''; };
    inp.addEventListener('input', goster);
    inp.addEventListener('keydown', async e => { if (e.key === 'Enter') { e.preventDefault(); if (await uygula()) m.kapat(); } });
    setTimeout(() => inp.focus(), 50);
    // İptal: toplamdan iskontodan önceki satır iskontoları geri gelir; bilinmiyorsa (kaydedilmiş belge) hepsi sıfırlanır
    function iptal() {
      if (B._iskYedek) B._iskYedek.forEach(([k, v]) => { k.iskonto_orani = v; });
      else B.kalemler.forEach(k => { k.iskonto_orani = 0; });
      B._iskYedek = null;
      satirCiz();
      bildir(`İskonto kaldırıldı. Genel toplam ${para(toplamlar().genel)}. Kalıcı olması için Kaydet'e basın.`, false, 8000);
      kaydetVurgula();
    }
    async function uygula() {
      const hedef = hesapla(inp.value);
      if (!(hedef > 0) || hedef >= once.genel) { bildir('Yeni toplam sıfırdan büyük ve şu anki toplamdan küçük olmalı.', true); inp.focus(); return false; }
      const satirlar = B.kalemler.filter(k => (+k.miktar || 0) * (+k.birim_fiyat || 0) > 0);
      if (satirlar.some(k => +k.aktarilan > 0) && !(await eminMisin('Bazı satırlar başka belgelere aktarılmış.\nYine de iskonto uygulansın mı?', { evet: 'Evet, uygula' }))) return false;
      if (!B._iskYedek) B._iskYedek = B.kalemler.map(k => [k, +k.iskonto_orani || 0]);  // ilk durumu sakla (iptal için)
      const oran = hedef / once.genel;
      satirlar.forEach(k => { k.iskonto_orani = Math.round((100 - (100 - (+k.iskonto_orani || 0)) * oran) * 1e6) / 1e6; });
      // Kuruş farkını en büyük satırda kapat
      const buyuk = satirlar.reduce((a, b) => kalemHesapla(b, B.kdv_dahil).toplam > kalemHesapla(a, B.kdv_dahil).toplam ? b : a);
      for (let n = 0; n < 8; n++) {
        const fark = r2(hedef - toplamlar().genel); if (Math.abs(fark) < 0.005) break;
        const bt = kalemHesapla(buyuk, B.kdv_dahil).toplam; if (!(bt > 0)) break;
        const kat = (100 - buyuk.iskonto_orani) * (bt + fark) / bt;
        buyuk.iskonto_orani = Math.round((100 - kat) * 1e6) / 1e6;
      }
      satirCiz();
      const son = toplamlar().genel;
      bildir(`İskonto uygulandı: ${para(once.genel - son)}. Yeni genel toplam ${para(son)}. Kalıcı olması için Kaydet'e basın; geri almak için yine "İskonto" düğmesine basın.`, false, 8000);
      kaydetVurgula();
      return true;
    }
  };
  // --- Ekranı düzenle: seçimler önce yalnız bu ekranda denenir; "Kaydet" ile kalıcı olur, "Sıfırla" sade görünüme döner
  let ekranGecici = ekranDuzeni();
  const ekranSade = () => Object.fromEntries(EKRAN_SECENEKLERI.map(([key, , sade]) => [key, sade]));
  const ekranDegisti = () => JSON.stringify(ekranGecici) !== JSON.stringify(ekranDuzeni());
  const ekranUygula = () => {
    const d = ekranGecici, kok = icerik();
    $('.ed-iki').classList.toggle('ed-genis', !!(d.kdvtur || d.kdvoran || d.isk));  // sütun çoksa pencereler daha erken alt alta geçer
    EKRAN_SECENEKLERI.forEach(([key]) => kok.classList.toggle('ed-gizle-' + key, !d[key]));
    $('#b_kolonlar').innerHTML = '<col style="width:42px"><col><col style="width:96px"><col style="width:96px">'
      + `<col style="width:${d.fiyatsec ? 136 : 110}px">` + (d.kdvtur ? '<col style="width:90px">' : '') + (d.kdvoran ? '<col style="width:82px">' : '')
      + (d.isk ? '<col style="width:70px">' : '') + (d.tutar ? '<col style="width:120px">' : '') + '<col style="width:40px">';
    $('#b_ekran').classList.toggle('degisti', ekranDegisti());
  };
  const panel = $('#b_ekran_panel');
  const panelCiz = () => {
    const d = ekranGecici;
    panel.innerHTML = `<div class="ep-baslik"><b>Ekranı düzenle</b><small class="soluk">Kaydedince bütün fatura, teklif ve siparişler bu düzende açılır</small></div>
      <div class="ep-hazir"><button class="kucuk" data-ep-hazir="tam">Hepsini göster</button><button class="kucuk" data-ep-hazir="sade">Sade görünüm</button></div>
      ${EKRAN_GRUPLARI.map(([grup, keys]) => `<div class="ep-grup"><small>${grup}</small>${keys.map(key => {
        const [, ad, , ipucu] = EKRAN_SECENEKLERI.find(x => x[0] === key);
        return `<label class="onay" title="${esc(ipucu || '')}"><input type="checkbox" data-ep="${key}" ${d[key] ? 'checked' : ''}> ${esc(ad)}</label>`;
      }).join('')}</div>`).join('')}
      <div class="ep-durum ${ekranDegisti() ? 'degisti' : ''}">${ekranDegisti() ? '● Kaydedilmemiş değişiklik: şimdilik yalnız bu ekranda' : '✓ Kayıtlı düzen'}</div>
      <div class="ep-dugmeler"><button class="kucuk tehlike" data-ep-sifirla title="Kayıtlı düzeni siler, sade görünüme döner">Sıfırla</button>
        <button class="kucuk ana" data-ep-kaydet ${ekranDegisti() ? '' : 'disabled'}>Kaydet</button></div>
      <small class="soluk ep-not">ℹ️ <b>KDV:</b> Ürün seçilince KDV oranı <b>stok kartındaki orandan</b> gelir (ör. kartta %20 ise satır %20). Satırda elle değiştirebilirsiniz. Her ürün %0 gelsin isterseniz "KDV oranı stok kartından gelsin" kutusunu kaldırıp Kaydet'e basın. Oranı değiştirmek için stok kartını düzenleyin.</small>
      <small class="soluk ep-not">Gizli sütunlardaki değerler korunur ve hesaba katılır (ör. KDV oranı gizliyken satırların KDV'si değişmez).</small>`;
  };
  const panelKapat = () => { if (panel.hidden) return; panel.classList.add('kapaniyor'); setTimeout(() => { panel.hidden = true; panel.classList.remove('kapaniyor'); }, 180); };
  $('#b_ekran').onclick = e => { e.stopPropagation(); if (panel.hidden) { panelCiz(); panel.hidden = false; } else panelKapat(); };
  panel.addEventListener('click', e => e.stopPropagation());
  panel.addEventListener('change', e => {
    const c = e.target.closest('[data-ep]'); if (!c) return;
    ekranGecici = { ...ekranGecici, [c.dataset.ep]: c.checked ? 1 : 0 }; ekranUygula(); panelCiz();
  });
  panel.addEventListener('click', e => {
    const h = e.target.closest('[data-ep-hazir]');
    if (h) { ekranGecici = h.dataset.epHazir === 'tam' ? Object.fromEntries(EKRAN_SECENEKLERI.map(([key]) => [key, 1])) : ekranSade(); ekranUygula(); panelCiz(); return; }
    if (e.target.closest('[data-ep-kaydet]')) {
      ekranKaydet(ekranGecici); ekranUygula(); panelKapat();
      bildir('Ekran düzeni kaydedildi. Bütün fatura, teklif ve siparişler bu düzende açılacak.');
      return;
    }
    if (e.target.closest('[data-ep-sifirla]')) {
      localStorage.removeItem('ekran_duzeni'); ekranGecici = ekranSade(); ekranUygula(); panelCiz();
      bildir('Ekran düzeni sıfırlandı: sade görünüm.');
    }
  });
  document.addEventListener('click', function kapat(e) {
    if (!document.body.contains(panel)) { document.removeEventListener('click', kapat); return; }
    if (!panel.hidden && !e.target.closest('.ed-ekran')) panelKapat();
  });
  ekranUygula();
  // Kaydedilmemiş değişiklikle sayfadan çıkılırsa sor
  function kaydetVurgula() { const b = $('#b_kaydet'); b.classList.remove('vurgu'); void b.offsetWidth; b.classList.add('vurgu'); }
  satirCiz();
  // Kopya başka cariye: bu cariye daha önce verilen son fiyat farklıysa satırda gösterilir (ya da seçildiyse uygulanır)
  if (kopyaBaska) {
    const netFiyat = k => kalemHesapla(k, B.kdv_dahil).net / (+k.miktar || 1);
    const uygulaSon = (k, f) => { k.iskonto_orani = 0; k.birim_fiyat = +k.kdv_dahil ? Math.round(f.net_fiyat * (1 + (+k.kdv_orani || 0) / 100) * 10000) / 10000 : f.net_fiyat; k._sonFiyat = null; };  // fiyat onaylı sayılmaz: geçmişteki hatalı fiyat Kaydet'te yine uyarı versin
    (async () => {
      const sayfa = location.hash; let n = 0, yok = 0;
      await Promise.all(B.kalemler.filter(k => k.urun_id).map(async k => {
        const ilkFiyat = k.birim_fiyat, ilkIsk = k.iskonto_orani;
        const r = await fiyatGetir(k.urun_id).catch(() => null);
        const f = r && (r.bu_cari || []).find(x => (x.birim || '') === (k.birim || ''));
        if (!f) { yok++; return; }
        if (k.birim_fiyat !== ilkFiyat || k.iskonto_orani !== ilkIsk || Math.abs(netFiyat(k) - f.net_fiyat) < 0.01) return;
        n++; if (q.fiyat === 'son') uygulaSon(k, f); else k._sonFiyat = f;
      }));
      if (location.hash !== sayfa || !$('#b_kopya_fiyat')) return;
      const adet = B.kalemler.filter(k => k.urun_id || (k.aciklama || '').trim()).length;
      yok += B.kalemler.filter(k => !k.urun_id && (k.aciklama || '').trim()).length;
      $('#b_kopya_fiyat').innerHTML = q.fiyat === 'son' ? (!n ? (yok === adet ? ' Bu cari için bu ürünlerde geçmiş fatura fiyatı yok; fiyatlar kopyadaki gibi kaldı.' : ' Fiyatlar kopyadaki gibi kaldı (geçmiş fiyatı yok ya da aynı).')
          : ` ${n} satırda bu cariye verilen son fiyat kullanıldı${adet - n ? `; ${adet - n} satırda fiyat kopyadaki gibi kaldı` : ''}.`)
        : n ? ` <b>${n} satırda</b> bu cariye daha önce farklı fiyat verilmiş; satırın altında yazıyor.` : '';
      if (n) satirCiz();
    })();
    $('#b_kalemler').addEventListener('click', e => {
      const d = e.target.closest('[data-kopyafiyat]'); if (!d) return;
      const k = B.kalemler[+d.closest('tr').dataset.i]; if (k && k._sonFiyat) { uygulaSon(k, k._sonFiyat); satirCiz(); }
    });
  }
  const ilkHal = kopya ? '' : JSON.stringify(govdeOku());  // kopya kaydedilmeden çıkılırsa sorulsun
  AYRILMA_KONTROL = () => $('#b_kaydet') && (JSON.stringify(govdeOku()) !== ilkHal || YENI_EVRAK.length > 0 || rfDokunuldu || PESIN.some(x => String(x.tutarYazi || '').trim()));
  // --- Vade gün düğmeleri: fatura tarihinden itibaren; tarih değişirse seçili gün korunur
  if (vadeliMi) {
    let seciliGun = null;
    const vadeIsaretle = () => {
      const t = $('#b_tarih').value, v = $('#b_vade').value;
      const b = [7, 15, 30, 60].find(g => t && v === gunEkle(t, g));
      seciliGun = b || null;
      $$('[data-vadegun]').forEach(d => d.classList.toggle('secili', b ? +d.dataset.vadegun === b : !v && d.dataset.vadegun === ''));
    };
    $$('[data-vadegun]').forEach(d => d.onclick = () => { $('#b_vade').value = d.dataset.vadegun ? gunEkle($('#b_tarih').value || bugun(), +d.dataset.vadegun) : ''; vadeIsaretle(); });
    $('#b_vade').addEventListener('change', vadeIsaretle);
    $('#b_tarih').addEventListener('change', () => { if (seciliGun && $('#b_tarih').value) $('#b_vade').value = gunEkle($('#b_tarih').value, seciliGun); vadeIsaretle(); });
    vadeIsaretle();
  }
  // --- Kaydetmeden önce seçilen evraklar
  const evrakCiz = () => {
    ekOzet();
    $('#b_evrak_liste').innerHTML = YENI_EVRAK.length ? YENI_EVRAK.map((f, n) => `<span class="ye-cip" title="${esc(f.name)}">${esc(f.name)} <small>${boyutYaz(f.size)}</small><button type="button" data-yesil="${n}" title="Listeden çıkar" data-ikonlu>✕</button></span>`).join('')
      : 'teslim fişi, fotoğraf, PDF… kaydedince yüklenir';
    $$('[data-yesil]').forEach(d => d.onclick = () => { YENI_EVRAK.splice(+d.dataset.yesil, 1); evrakCiz(); });
  };
  $('#b_evrak').onclick = () => $('#b_evrak_dosya').click();
  $('#b_evrak_dosya').onchange = e => {
    for (const f of e.target.files) {
      if (f.size > 20 * 1024 * 1024) bildir(`${f.name}: 20 MB'tan büyük, eklenmedi.`, true);
      else YENI_EVRAK.push(f);
    }
    e.target.value = ''; evrakCiz();
  };
  // --- Peşin alınan / ödenen: birden çok ödeme şekli; cariye işlenir
  if (pesinVar) {
    const hesaplar = hesaplarHam;
    const YON = [['nakit', 'Nakit'], ['kart', 'Kart'], ['havale', 'Havale'], ['cek', 'Çek'], ['senet', 'Senet']];
    const yeniPesin = yontem => ({ yontem, tutarYazi: '', hesap_id: (uygunHesaplar(hesaplar, yontem, satisMi)[0] || {}).id, vade: gunEkle(bugun(), 30), no: '', banka: '' });
    const pesinTutar = x => { const y = String(x.tutarYazi || '').trim(); return y ? hesapla(y) : 0; };
    const pesinToplam = () => r2(PESIN.reduce((t, x) => t + (+pesinTutar(x) || 0), 0));
    const satirlariCiz = () => {
      $('#b_pesin').innerHTML = PESIN.map((x, n) => `<div class="pesin-satir" data-p="${n}">
        <select data-pa="yontem" title="Ödeme şekli">${YON.map(([v, ad]) => `<option value="${v}" ${x.yontem === v ? 'selected' : ''}>${ad}</option>`).join('')}</select>
        ${['cek', 'senet'].includes(x.yontem) ? `<input type="date" data-pa="vade" value="${esc(x.vade)}" title="Vade"><input data-pa="no" value="${esc(x.no)}" placeholder="No">${x.yontem === 'cek' ? `<input data-pa="banka" value="${esc(x.banka)}" placeholder="Banka">` : ''}`
          : `<select data-pa="hesap_id" title="Kasa / banka">${uygunHesaplar(hesaplar, x.yontem, satisMi).map(h => `<option value="${h.id}" ${h.id === x.hesap_id ? 'selected' : ''}>${esc(h.ad)}</option>`).join('')}</select>`}
        <input class="sayi hesap" inputmode="decimal" data-pa="tutarYazi" value="${esc(x.tutarYazi)}" placeholder="Tutar" title="Tutar">
        ${PESIN.length > 1 ? `<button type="button" class="kucuk tehlike" data-psil="${n}" title="Satırı çıkar" data-ikonlu>✕</button>` : ''}</div>`).join('');
      pesinCiz();
    };
    pesinOzet = () => { const t = pesinToplam(); return t > 0 ? `Peşin ${para(t)}` : ''; };
    pesinCiz = () => {
      ekOzet();
      const c = cariler.find(x => String(x.id) === String($('#b_cari').value));
      const genel = toplamlar().genel, p = pesinToplam(), kalan = r2(genel - p);
      const yeni = c ? r2((satisMi ? c.bakiye : -c.bakiye) + kalan) : null;
      const yaz = v => Math.abs(v) < 0.01 ? '0,00 ₺' : v > 0 ? `<span class="negatif">${para(v)}</span>` : `<span class="pozitif">${para(-v)} fazla</span>`;
      // Peşin girildiyse toplamın altında da görünür (pencere kapalıyken unutulmasın)
      $$('#b_toplam .pesin-top').forEach(x => x.remove());
      if (p > 0) { const g = $('#b_toplam .genel'); if (g) g.insertAdjacentHTML('afterend', `<div class="pesin-top"><span>${satisMi ? 'Peşin alınan' : 'Peşin ödenen'}</span><span>-${para(p)}</span></div><div class="pesin-top"><span>${satisMi ? 'Cariye kalan' : 'Tedarikçiye kalan'}</span><b>${yaz(kalan)}</b></div>`); }
      $('#b_pesin_ozet').innerHTML = `${satisMi ? 'Cariye kalan' : 'Tedarikçiye kalan'}: <b>${yaz(kalan)}</b>`
        + (yeni == null ? '' : `<small>Bu fatura dahil toplam ${satisMi ? 'cari borcu' : 'borcumuz'}: <b>${yeni < -0.009 ? (satisMi ? 'cari alacaklı ' : 'tedarikçi bize borçlu ') + para(-yeni) : para(Math.max(0, yeni))}</b></small>`);
    };
    PESIN.push(yeniPesin('nakit'));
    $('#b_pesin').addEventListener('input', e => {
      const r = e.target.closest('[data-p]'); if (!r || e.target.tagName === 'SELECT') return;
      PESIN[+r.dataset.p][e.target.dataset.pa] = e.target.value; pesinCiz();
    });
    $('#b_pesin').addEventListener('change', e => {
      const r = e.target.closest('[data-p]'); if (!r) return;
      const x = PESIN[+r.dataset.p], a = e.target.dataset.pa;
      x[a] = a === 'hesap_id' ? +e.target.value : e.target.value;
      if (a === 'yontem') { x.hesap_id = (uygunHesaplar(hesaplar, x.yontem, satisMi)[0] || {}).id; satirlariCiz(); } else pesinCiz();
    });
    $('#b_pesin').addEventListener('click', e => { const d = e.target.closest('[data-psil]'); if (d) { PESIN.splice(+d.dataset.psil, 1); satirlariCiz(); } });
    $('#b_pesin_ekle').onclick = () => { PESIN.push(yeniPesin(['nakit', 'kart', 'havale', 'cek', 'senet'].find(y => !PESIN.some(x => x.yontem === y)) || 'nakit')); satirlariCiz(); $('#b_pesin .pesin-satir:last-child [data-pa="tutarYazi"]').focus(); };
    $('#b_pesin_tam').onclick = () => { PESIN.splice(1); PESIN[0].tutarYazi = sayiYaz(toplamlar().genel, 2); satirlariCiz(); };
    $('#b_cari').addEventListener('change', () => pesinCiz());
    satirlariCiz();
    pesinOku = async () => {
      for (const [n, x] of PESIN.entries()) {
        if (!String(x.tutarYazi || '').trim()) continue;
        const t = pesinTutar(x), kutu = $(`#b_pesin [data-p="${n}"] [data-pa="tutarYazi"]`);
        if (!(t >= 0)) { ekAc(true); bildir('Peşin tutar geçersiz. Örnek: 15*3 veya 25-12', true); kutu.focus(); return null; }
        if (t > 0 && ['cek', 'senet'].includes(x.yontem) && !x.vade) { ekAc(true); bildir('Çek / senet vadesini girin.', true); return null; }
        if (t > 0 && !['cek', 'senet'].includes(x.yontem) && !x.hesap_id) { ekAc(true); bildir('Peşin için kasa / banka hesabı seçin.', true); return null; }
      }
      const c = cariler.find(x => String(x.id) === String($('#b_cari').value)), p = pesinToplam();
      const ust = r2(Math.max(0, (c ? (satisMi ? c.bakiye : -c.bakiye) : 0) + toplamlar().genel));
      if (p > ust + 0.009 && !(await alarmSor('Peşin tutar borçtan fazla', alarmTutar(p, ust, satisMi), { devam: 'Evet, fazlası avans' }))) { ekAc(true); return null; }
      return PESIN.filter(x => +pesinTutar(x) > 0).map(x => ({ yontem: x.yontem, tutar: r2(+pesinTutar(x)), hesap_id: x.hesap_id || null, vade: x.vade, no: x.no, banka: x.banka, aciklama: 'Peşin' }));
    };
  }
  // Perakende satış fişi: ödeme şekli zorunlu, hiçbiri seçili gelmez, bölünebilir. Boş tutar = kalanın tamamı (toplam değişince kendiliğinden değişir)
  if (carisiz) {
    const hesaplar = hesaplarHam.filter(h => h.aktif !== 0);
    const YON = [['nakit', 'Nakit'], ['kart', 'Kart'], ['havale', 'Havale']];
    const eski = mevcut ? (mevcut.odemeler || []).filter(o => o.kaynak === 'hareket') : [];
    const diger = mevcut ? r2((mevcut.odemeler || []).filter(o => o.kaynak !== 'hareket' && o.sayilir !== false).reduce((t, o) => t + o.tutar, 0)) : 0;
    // Ödeme toplamı fişle tutuyorsa son satır boş gelir (kalanı kendi alır); eskiden fazla / eksik girilmişse rakamlar açık görünür
    const tutuyor = mevcut && Math.abs(eski.reduce((t, o) => t + o.tutar, diger) - mevcut.genel_toplam) < 0.01;
    const PR = eski.length ? eski.map((o, n) => ({ yontem: o.yontem, hesap_id: o.hesap_id, yazi: tutuyor && n === eski.length - 1 ? '' : sayiYaz(o.tutar, 2) })) : [{ yontem: '', hesap_id: null, yazi: '' }];
    const secenek = x => { const l = uygunHesaplar(hesaplar, x.yontem, true), e = hesaplarHam.find(h => h.id === x.hesap_id); return e && !l.some(h => h.id === e.id) ? [...l, e] : l; };
    const hesapli = () => {
      const yazili = PR.reduce((t, x) => t + (String(x.yazi).trim() ? +hesapla(x.yazi) || 0 : 0), 0), bos = PR.filter(x => !String(x.yazi).trim());
      const kalan = r2(toplamlar().genel - diger - yazili);
      return { kalan, bos, tutar: x => String(x.yazi).trim() ? r2(+hesapla(x.yazi)) : bos[0] === x ? kalan : 0 };
    };
    const ozet = () => {
      const h = hesapli(), genel = toplamlar().genel;
      $$('#b_pr [data-pr]').forEach(r => { const x = PR[+r.dataset.pr], k = $('input', r); if (!String(x.yazi).trim()) k.placeholder = sayiYaz(Math.max(0, h.tutar(x)), 2) || '0'; });
      const fark = h.bos.length ? (h.kalan < -0.009 ? h.kalan : 0) : h.kalan;
      $('#b_pr_ozet').innerHTML = PR.some(x => !x.yontem) ? '<span class="negatif">Ödeme şeklini seçin</span>'
        : Math.abs(fark) > 0.009 ? `<span class="negatif">${fark > 0 ? 'Eksik' : 'Fazla'}: ${para(Math.abs(fark))}</span>` : `<span class="pozitif">✓ ${para(genel)} alındı</span>`;
    };
    const ciz = () => {
      $('#b_pr').innerHTML = PR.map((x, n) => `<div class="pesin-satir" data-pr="${n}">
        <span class="mini-secim pr-yon">${YON.map(([v, ad]) => `<button type="button" class="kucuk ${x.yontem === v ? 'secili' : ''}" data-y="${v}" aria-pressed="${x.yontem === v}" data-ikonlu>${ad}</button>`).join('')}</span>
        <select data-pa="hesap_id" title="Paranın gireceği kasa / POS / banka" ${x.yontem ? '' : 'disabled'}>${x.yontem ? secenek(x).map(h => `<option value="${h.id}" ${h.id === x.hesap_id ? 'selected' : ''}>${esc(h.ad)}</option>`).join('') : '<option>—</option>'}</select>
        ${PR.length > 1 || String(x.yazi).trim() ? `<input class="sayi hesap" inputmode="decimal" data-pa="tutarYazi" value="${esc(x.yazi)}" title="Boş bırakırsanız kalanın tamamı"><button type="button" class="kucuk tehlike" data-psil="${n}" title="Satırı çıkar" data-ikonlu ${PR.length > 1 ? '' : 'hidden'}>✕</button>` : '<input type="hidden">'}</div>`).join('');
      ozet();
    };
    pesinCiz = ozet;
    const ilkOdeme = JSON.stringify(PR);
    setTimeout(() => { const k = AYRILMA_KONTROL; if (k) AYRILMA_KONTROL = () => k() || ($('#b_pr') && JSON.stringify(PR) !== ilkOdeme); }, 0);
    $('#b_pr').addEventListener('click', e => {
      const r = e.target.closest('[data-pr]'); if (!r) return;
      const x = PR[+r.dataset.pr];
      if (e.target.dataset.y) { x.yontem = e.target.dataset.y; x.hesap_id = (uygunHesaplar(hesaplar, x.yontem, true)[0] || {}).id || null; ciz(); }
      else if (e.target.closest('[data-psil]')) { PR.splice(+r.dataset.pr, 1); if (PR.length === 1) PR[0].yazi = ''; ciz(); }
    });
    $('#b_pr').addEventListener('change', e => { const r = e.target.closest('[data-pr]'); if (r && e.target.tagName === 'SELECT') PR[+r.dataset.pr].hesap_id = +e.target.value; });
    $('#b_pr').addEventListener('input', e => { const r = e.target.closest('[data-pr]'); if (r && e.target.dataset.pa === 'tutarYazi') { PR[+r.dataset.pr].yazi = e.target.value; ozet(); } });
    $('#b_pr_bol').onclick = () => { PR.push({ yontem: '', hesap_id: null, yazi: '' }); ciz(); const i = $('#b_pr [data-pr="0"] [data-pa="tutarYazi"]'); if (i) i.focus(); };
    prOku = () => {
      const genel = toplamlar().genel, h = hesapli();
      if (genel < 0.01 && diger < 0.01) return [];
      const uyar = (m, n) => { bildir(m, true); const r = $(`#b_pr [data-pr="${n}"]`); if (r) { r.scrollIntoView({ block: 'center' }); ($('input:not([type=hidden])', r) || $('button', r)).focus(); } hataIsaret($('.pr-kutu')); return null; };
      const fark = t => { alarmSor('Ödeme fişle tutmuyor', `<table class="alarm-tablo"><tbody><tr><td>Girilen ödeme</td><td>${para(t)}</td></tr><tr><td>Fiş toplamı</td><td>${para(genel)}</td></tr>
        <tr class="alarm-fark"><td>${t > genel ? 'FAZLA' : 'EKSİK'}</td><td>${para(Math.abs(t - genel))}</td></tr></tbody></table><p>Fiş kaydedilmedi. Perakende fişte ödeme, fiş toplamına eşit olmalı.</p>`).then(() => { const i = $('#b_pr input:not([type=hidden])'); if (i) i.focus(); }); return null; };
      for (const [n, x] of PR.entries()) {
        if (!x.yontem) return uyar('Ödeme nasıl alındı? Nakit, Kart veya Havale seçin.', n);
        if (!x.hesap_id) return uyar('Paranın gireceği kasa / POS / banka hesabını seçin.', n);
        if (String(x.yazi).trim() && !(+hesapla(x.yazi) > 0)) return uyar('Ödeme tutarı geçersiz.', n);
        if (!(h.tutar(x) > 0)) return h.kalan < -0.009 ? fark(r2(genel - h.kalan)) : uyar('Boş ödeme satırı var; tutar yazın ya da satırı çıkarın.', n);
      }
      const t = r2(PR.reduce((a, x) => a + h.tutar(x), 0) + diger);
      if (Math.abs(t - genel) > 0.009) return fark(t);
      return PR.map(x => ({ yontem: x.yontem, hesap_id: x.hesap_id, tutar: h.tutar(x) }));
    };
    ciz();
  }
  // Çıktıda göster / gizle: genel yazdırma ayarına kaydedilir
  GET('ayarlar').then(a => $$('[data-cikti]').forEach(c => {
    c.checked = yg(a, c.dataset.cikti);
    c.onchange = async () => {
      await dene(() => PUT('ayarlar', { ['yazdir_g_' + c.dataset.cikti]: c.checked ? '1' : '0' }));
      bildir(`${c.dataset.cikti === 'birim2' ? '2. birim' : c.dataset.cikti.startsWith('gorsel') ? 'Ürün görselleri' : 'Satır açıklamaları'} çıktıda ${c.checked ? 'görünecek' : 'görünmeyecek'}.`);
    };
  }));
  if (cariBaglam) { icerik().classList.add('cari-modu'); menuIsaretle(null); acikCariMenu(true); }
  satirCiz();
}
/* Belge düzenleyici ekran seçenekleri: [anahtar, ad, sade görünümde açık mı, ipucu] */
const EKRAN_SECENEKLERI = [
  ['tutar', 'Tutar sütunu', 1, 'Satır toplamı; yazınca birim fiyat hesaplanır'],
  ['kdvoran', 'KDV % sütunu', 1, 'Her satırın KDV oranı'],
  ['kdvkart', 'KDV oranı stok kartından gelsin', 1, 'Ürün seçilince satırın KDV oranı stok kartındaki orandır; kapatırsanız %0 gelir'],
  ['kdvtur', 'KDV dahil / hariç sütunu', 0, 'Satırın fiyatı KDV dahil mi hariç mi'],
  ['isk', 'İskonto % sütunu', 0, 'Satır iskontosu'],
  ['fiyatsec', 'Fiyat seç (₺) düğmesi', 1, 'Geçmiş fiyatlardan seçme penceresi (F2 her zaman çalışır)'],
  ['meta', 'Satır altı bilgisi (2. birim, + açıklama)', 1, 'Ürün adının altındaki ince satır ve miktar altındaki 2. birim kutusu'],
  ['kdv', 'KDV hariç / dahil ve "Tüm KDV\'ler" düğmeleri', 0, 'Üst çubuktaki KDV düğmeleri'],
  ['cikti', '"Çıktıda göster" kutuları', 0, '2. birim ve satır açıklamasının çıktıda görünmesi'],
  ['ipucu', 'Kullanım ipucu yazısı', 0, 'Üst çubuktaki açıklama yazısı'],
  ['toplam', 'Toplamdan iskonto ve Tevkifat düğmeleri', 1, 'Toplamların altındaki düğmeler'],
];
const EKRAN_GRUPLARI = [['Satır sütunları', ['tutar', 'kdvoran', 'kdvtur', 'isk']], ['KDV', ['kdvkart']], ['Satır içi', ['fiyatsec', 'meta']],
  ['Üst çubuk', ['kdv', 'cikti', 'ipucu']], ['Alt kısım', ['toplam']]];
const ekranDuzeni = () => {
  let d = {}; try { d = JSON.parse(localStorage.getItem('ekran_duzeni') || '{}'); } catch (e) { d = {}; }
  if (Object.keys(d).length && d.kdvkart === undefined) { d.kdvkart = 1; d.kdvoran = 1; ekranKaydet(d); }  // 2026-11-26: KDV stok kartından
  return Object.fromEntries(EKRAN_SECENEKLERI.map(([key, , sade]) => [key, d[key] === undefined ? sade : +d[key]]));
};
const ekranKaydet = d => localStorage.setItem('ekran_duzeni', JSON.stringify(d));
const FIYAT_UYARI_ESIK = 50;  // tipik (ortanca) geçmiş fiyattan bu yüzde kadar sapan fiyat için uyarı (Taner: %50)
const TEVKIFAT_ORANLARI = [0.2, 0.3, 0.4, 0.5, 0.7, 0.9, 1];
/* 0,5 → "5/10"; onda bire tam bölünmeyen oran → "%62,5" */
const tevkifatYaz = o => { o = +o || 0; if (!o) return ''; const n = o * 10; return Math.abs(n - Math.round(n)) < 1e-6 ? `${Math.round(n)}/10` : `%${sayi(Math.round(o * 10000) / 100)}`; };
/* "6/10", "%60", "60", "0,6" → 0.6 */
function oranOku(t) {
  t = String(t || '').trim().replace(',', '.');
  if (!t) return NaN;
  const kesir = t.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (kesir) return +kesir[2] ? +kesir[1] / +kesir[2] : NaN;
  const yuzde = t.startsWith('%') || t.endsWith('%');
  const v = parseFloat(t.replace(/%/g, ''));
  if (Number.isNaN(v)) return NaN;
  return yuzde || v > 1 ? v / 100 : v;
}

// ------------------------------------------------------------------ Yazdırma ve gönderme
const YAZDIR_CSS = `body{font:13px/1.45 "Segoe UI",Arial,sans-serif;color:#111;margin:28px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:16px 0 6px}
table{width:100%;border-collapse:collapse;margin-top:14px}th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
th{background:#f2f2f2;font-size:12px}.s,.sag{text-align:right;white-space:nowrap}tfoot td{font-weight:700;background:#fafafa}
.ust{display:flex;justify-content:space-between;gap:30px;border-bottom:2px solid #111;padding-bottom:14px}.kutu{display:flex;justify-content:space-between;gap:30px;margin-top:16px}
.top{margin-left:auto;width:300px;margin-top:14px}.top div{display:flex;justify-content:space-between;padding:3px 0}.g{font-size:16px;font-weight:700;border-top:2px solid #111;margin-top:4px;padding-top:6px}
small,.soluk{color:#555}.not{margin-top:24px;font-size:12px;color:#333;white-space:pre-wrap}tr.alt td{font-size:12px;color:#444;border-bottom:none;padding-top:0;padding-bottom:3px}
.damga{border:3px solid #c62f2f;color:#c62f2f;font-size:20px;font-weight:800;padding:4px 14px;display:inline-block;transform:rotate(-4deg);margin:12px 0}
button,input,select,.arac,.sekmeler,.ilerleme{display:none!important}.kart{border:1px solid #ddd;border-radius:6px;padding:10px 14px;margin:0 0 14px}
.izgara,.izgara-2{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:12px}.ozet{border:1px solid #ddd;border-radius:6px;padding:8px 12px}.ozet .e{font-size:12px;color:#555}
.ozet .d{font-size:17px;font-weight:700}.etiket{font-size:11px;border:1px solid #aaa;border-radius:10px;padding:0 6px}.pozitif{color:#138a52}.negatif{color:#c62f2f}
.tablo-kutu{border:none}a{color:#111;text-decoration:none}.bos{color:#777;padding:8px}@page{size:A4;margin:12mm}@media print{body{margin:0}}
.imza{margin-top:46px}.imza>div{width:45%;line-height:2}.not.kutulu{border:1px solid #bbb;border-radius:4px;padding:8px 10px;font-size:12.5px}
table.sevk{margin-top:12px}table.sevk th{width:140px;background:#f7f7f7}.giris-metni{margin:16px 0 4px;line-height:1.6}
.kosullar{margin-top:18px;font-size:12.5px}.kosullar ul{margin:4px 0 0 18px;padding:0}.kapanis{margin-top:26px;line-height:1.6}
.ust>div:last-child{flex:none;white-space:nowrap}.f-blok{display:flex;gap:14px;align-items:flex-start}.f-logo{width:auto;height:62px;max-width:150px;object-fit:contain;flex:none}.f-unvan{font-size:20px}
.alt-bilgi{margin-top:18px;border-top:1px solid #ccc;padding-top:6px;font-size:11px;color:#555;text-align:center}
.yaziyla{text-align:right;font-style:italic;font-size:12px;margin-top:6px}.konu{margin-top:12px}.teklif-kapanis{margin-top:16px}.kosullar li{margin:1px 0}
.aciklama-kutu{margin-top:16px;border:1px solid #bbb;border-left:4px solid #777;border-radius:3px;padding:8px 12px}.aciklama-kutu>div{white-space:pre-wrap;margin-top:3px}
.urun-notu{font-size:.76em;color:#666;font-weight:400}.kod{color:#666}.imza.kase{margin-top:14px}.imza.kase>div{border:1px dashed #aaa;border-radius:4px;padding:8px 12px;min-height:80px;line-height:1.6}
.durum-ozet{display:flex;gap:10px;margin-top:14px}.durum-ozet>div{flex:1;border:1px solid #ccc;border-radius:4px;padding:6px 10px}
.durum-ozet small{display:block;color:#555;font-size:11px}.durum-ozet b{font-size:15px}.ilerleme-cubuk{display:block;height:6px;background:#e5e7eb;border-radius:3px;margin-top:4px;overflow:hidden}
.ilerleme-cubuk i{display:block;height:100%;background:#138a52}.tamam{color:#138a52;font-weight:600}.kalan-var{font-weight:700;color:#b45309}
table.teslimatlar td{font-size:12.5px}.liste-tablo td{font-size:12.5px;padding:4px 7px}.liste-tablo th{padding:5px 7px}.fis{max-width:300px;margin:0 auto;font-size:12.5px}.fis-firma{text-align:center;border-bottom:1px dashed #555;padding-bottom:6px}.fis-firma b{font-size:15px}
.fis-firma div{font-size:11px;color:#333}.fis-baslik{text-align:center;font-weight:700;letter-spacing:.08em;margin:8px 0 4px}.fis-bilgi{display:flex;justify-content:space-between;font-size:11.5px}
.fis-cari{font-size:12px;margin-top:4px}.fis-kalemler{border-top:1px dashed #555;border-bottom:1px dashed #555;margin:8px 0;padding:4px 0}.fis-kalem{padding:3px 0}
.fis-satir{display:flex;justify-content:space-between;color:#333}.fis-toplam div{display:flex;justify-content:space-between;padding:1px 0}
.fis-genel{font-size:16px;font-weight:700;border-top:1px solid #111;margin-top:3px;padding-top:4px}.fis-tesekkur{text-align:center;margin-top:12px;font-size:12px}
.fis-yasal{text-align:center;font-size:10px;color:#666;margin-top:4px}.kalem-tablo{page-break-inside:auto}.kalem-tablo tr{page-break-inside:avoid}thead{display:table-header-group}`;

/* --- Belge (teklif, sipariş, fatura) — yazdırma şablonları ---
   fatura: belgenin kendi adıyla standart çıktı · teklif: kurumsal teklif mektubu · proforma: proforma fatura
   teslim: teslim tesellüm fişi · irsaliye: fiyatsız sevk irsaliyesi */
const YAZDIR_SABLONLAR = [
  ['fatura', 'Standart (belgenin kendi adıyla)'],
  ['teklif', 'Teklif mektubu'],
  ['proforma', 'Proforma fatura'],
  ['teslim', 'Teslim tesellüm fişi'],
  ['irsaliye', 'Teslim fişi (fiyatsız)'],
  ['siparis', 'Teslimat takip fişi'],
  ['fis', 'Satış fişi (küçük)'],
];
const SABLON_ACIKLAMA = {
  fatura: 'Fatura, sipariş ve iade için belgenin kendi adıyla fiyatlı çıktı',
  teklif: 'Kurumsal fiyat teklifi: Sayın…, konu, giriş yazısı, açıklama kutusu, teklif şartları, kaşe / imza ve müşteri onayı',
  proforma: 'Ödeme öncesi proforma fatura: alıcı bilgisi, koşullar, banka bilgileri; fatura yerine geçmez notu',
  teslim: 'Ürün, miktar ve tutarlı; teslim eden / teslim alan imzalı',
  irsaliye: 'Fiyatsız: yalnız ürün, miktar ve birim; teslim adresi, araç / şoför alanlı',
  fis: 'Perakende satışlar için dar, sade fiş: ürün, miktar × fiyat, toplam ve teşekkür notu',
  siparis: 'Yalnız siparişlerde: siparişin ilk hali, teslim edilen ve kalan miktarlar ayrı sütunlarda; yapılan teslimatların dökümü',
};
const SABLON_BASLIK = { teklif: 'Fiyat Teklifi', proforma: 'Proforma Fatura', teslim: 'Teslim Tesellüm Fişi', irsaliye: 'Teslim Fişi', siparis: 'Teslimat Takip Fişi', fis: 'Satış Fişi' };
/* Çıktının sağ üstündeki başlık: Ayarlar → Yazdırma → Başlıklar'dan değiştirilebilir. Standart şablonda belgenin türüne göre */
const sablonBaslik = (a, k, b) => (k === 'fatura' || !SABLON_BASLIK[k])
  ? (a['yazdir_baslik_' + b.tur] || TUR_AD[b.tur]) : (a['yazdir_baslik_' + k] || SABLON_BASLIK[k]);
const siparisMi = tur => tur === 'satis_siparis' || tur === 'alis_siparis';
const YAZDIR_VARSAYILAN = {
  yazdir_teklif_konu: 'Fiyat teklifimiz hk.',
  yazdir_teklif_giris: 'Firmamıza göstermiş olduğunuz ilgi için teşekkür ederiz. Talebiniz doğrultusunda hazırlanan fiyat teklifimiz, ürün ve hizmet ayrıntılarıyla birlikte aşağıda bilgilerinize sunulmuştur.',
  yazdir_teklif_gecerlilik: 'Teklifimiz düzenlendiği tarihten itibaren 15 gün geçerlidir.',
  yazdir_teklif_odeme: 'Ödeme: sipariş onayında peşin veya havale / EFT.',
  yazdir_teklif_teslim: 'Teslim: sipariş onayından sonra stok durumuna göre en kısa sürede.',
  yazdir_teklif_nakliye: 'Nakliye ve montaj, aksi belirtilmedikçe fiyata dahil değildir.',
  yazdir_teklif_kapanis: 'Teklifimizin uygun bulunacağını umar, iyi çalışmalar dileriz. Onayınızı aldığımızda siparişinizin hazırlığına hemen başlayacağız.',
  yazdir_proforma_giris: 'Talebiniz üzerine düzenlenen proforma faturamız aşağıda bilgilerinize sunulmuştur. Ödemenin aşağıda belirtilen banka hesabımıza yapılmasının ardından ürünleriniz sevke hazırlanacaktır.',
  yazdir_proforma_gecerlilik: 'Bu proforma fatura düzenlendiği tarihten itibaren 15 gün geçerlidir.',
  yazdir_proforma_odeme: 'Ödeme: sevkiyat öncesi peşin, havale / EFT ile.',
  yazdir_proforma_teslim: 'Teslim: ödemeyi takiben stok durumuna göre en kısa sürede.',
  yazdir_teslim_not: 'Yukarıda cinsi, miktarı ve tutarı yazılı malları eksiksiz ve sağlam olarak teslim aldım.',
  yazdir_irsaliye_not: 'Malzemeler eksiksiz ve hasarsız teslim edilmiştir.',
};
const yazdirAyar = (a, k) => (a[k] !== undefined && a[k] !== null && a[k] !== '' ? a[k] : YAZDIR_VARSAYILAN[k] || '');

/* Görünüm seçenekleri (aç / kapa) — Ayarlar → Yazdırma seçenekleri. Değer '1' / '0' */
const YAZDIR_GORUNUM = [
  ['Üst bilgi', [
    ['logo', 'Logo', 1], ['firma', 'Firma bilgileri (adres, telefon, e-posta, web, vergi)', 1],
    ['cari_detay', 'Müşteri adresi, telefonu ve vergi bilgisi', 1], ['altbilgi', 'Sayfa altında firma iletişim şeridi', 1]]],
  ['Ürün tablosu', [
    ['satirno', 'Satır numarası (#)', 1], ['kod', 'Ürün kodu', 0], ['urun_notu', 'Ürün açıklaması (ürün kartındaki not)', 0],
    ['birim', 'Birim sütunu', 1], ['birim_fiyat', 'Birim fiyat', 1], ['kdv', 'KDV oranı sütunu', 1],
    ['kdv_dahil_isaret', 'Satırda "KDV dahil" işareti', 1], ['birim2', '2. birim karşılığı (ör. 10 Paket = 24 m²)', 0], ['satir_notu', 'Satır açıklamaları (ürünün altındaki not)', 0], ['gorsel_teklif', 'Ürün görselleri gözüksün: teklif ve proforma', 0], ['gorsel', 'Ürün görselleri gözüksün: fatura, sipariş, teslim fişi', 0], ['zebra', 'Satırları açık-koyu sırayla boya', 0]]],
  ['Toplamlar ve alt kısım', [
    ['kdv_dokum', 'KDV\'yi oranlara göre ayrı ayrı göster', 0], ['yaziyla', 'Toplamı yazıyla yaz ("Yalnız …")', 1],
    ['aciklama', 'Belgenin açıklaması', 1], ['iban', 'Banka / IBAN bilgisi', 1], ['alt_not', 'Ayarlardaki belge alt notu', 1],
    ['imza', 'Standart çıktıda kaşe / imza alanı', 0], ['imzagorsel', 'Yüklediğim imza / kaşe görselini bas (makbuz, teklif, proforma)', 1], ['yasal', '"İç kayıt amaçlıdır, e-Fatura yerine geçmez" notu', 1]]],
];
const YAZDIR_SAYFA = [
  ['iskonto', 'İskonto sütunu', [['oto', 'İskonto varsa göster'], ['1', 'Her zaman göster'], ['0', 'Gösterme']], 'oto'],
  ['yazi', 'Yazı boyutu', [['kucuk', 'Küçük (çok kalemli belgeler)'], ['normal', 'Normal'], ['buyuk', 'Büyük']], 'normal'],
  ['yazitipi', 'Yazı tipi', [['segoe', 'Modern (Segoe UI)'], ['arial', 'Sade (Arial)'], ['serif', 'Klasik (Times / Georgia)']], 'segoe'],
  ['renk', 'Başlık rengi', [['siyah', 'Siyah-beyaz'], ['lacivert', 'Lacivert'], ['bordo', 'Bordo'], ['yesil', 'Koyu yeşil']], 'siyah'],
  ['kenar', 'Kenar boşluğu', [['dar', 'Dar (8 mm)'], ['normal', 'Normal (12 mm)'], ['genis', 'Geniş (18 mm)']], 'normal'],
  ['yon', 'Sayfa yönü (A4)', [['dikey', 'Dikey'], ['yatay', 'Yatay']], 'dikey'],
];
const YG_VARSAYILAN = Object.fromEntries(YAZDIR_GORUNUM.flatMap(([, l]) => l.map(([k, , v]) => [k, v])));
const YS_VARSAYILAN = Object.fromEntries(YAZDIR_SAYFA.map(([k, , , v]) => [k, v]));
const yg = (a, k) => { const v = a['yazdir_g_' + k]; return v === undefined || v === null || v === '' ? !!YG_VARSAYILAN[k] : v === '1'; };
const ys = (a, k) => a['yazdir_s_' + k] || YS_VARSAYILAN[k];
const RENKLER = { siyah: '#111', lacivert: '#1C2B4A', bordo: '#7a1f2b', yesil: '#1d5e43' };

/* Ayarlara göre çıktı biçimi: yazı, renk, kenar, sayfa yönü (YAZDIR_CSS'in üstüne yazar) */
function yazdirStil(a) {
  const renk = RENKLER[ys(a, 'renk')] || '#111', renkli = ys(a, 'renk') !== 'siyah';
  const boy = { kucuk: 11.5, normal: 13, buyuk: 14.5 }[ys(a, 'yazi')] || 13;
  const font = { segoe: '"Segoe UI",Arial,sans-serif', arial: 'Arial,Helvetica,sans-serif', serif: 'Georgia,"Times New Roman",serif' }[ys(a, 'yazitipi')];
  const kenar = { dar: '8mm', normal: '12mm', genis: '18mm' }[ys(a, 'kenar')] || '12mm';
  const yatay = ys(a, 'yon') === 'yatay';
  return `<style>body{font-family:${font};font-size:${boy}px}@page{size:A4 ${yatay ? 'landscape' : 'portrait'};margin:${kenar}}
    .ust{border-bottom-color:${renk}}.ust h1,.f-unvan{color:${renk}}.g{border-top-color:${renk}}
    ${renkli ? `th{background:${renk};color:#fff}table.sevk th{background:#f2f4f7;color:#111}` : ''}
    tr.z td{background:#f6f7f9}
    ${yatay ? '@media screen{body{max-width:1060px!important}}' : ''}</style>`;
}

const logoAdres = a => /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(a.firma_logo || '') ? a.firma_logo : `${location.origin}/basit-defter-logo.svg`;
/* Firmanın IBAN'ları: [{ banka, iban }] (liste yoksa eski tek IBAN) */
function ibanlar(a) {
  try { const l = JSON.parse(a.firma_ibanlar || 'null'); if (Array.isArray(l)) return l.filter(x => x && x.iban); } catch (e) { /* eski kayıt */ }
  return a.firma_iban ? [{ iban: a.firma_iban, banka: a.firma_banka || '' }] : [];
}
const ibanHtml = a => ibanlar(a).length ? `<div class="not" style="white-space:normal"><b>IBAN:</b>${ibanlar(a).length > 1 ? '<br>' : ' '}${ibanlar(a).map(x => esc(x.iban) + (x.banka ? ' · ' + esc(x.banka) : '')).join('<br>')}</div>` : '';
const ibanMetin = a => ibanlar(a).map(x => `IBAN: ${x.iban}${x.banka ? ' (' + x.banka + ')' : ''}`).join('\n');
/* Ayarlarda yüklenen imza / kaşe görseli; yoksa boş yer kalır (elle imza) */
const imzaGorsel = a => yg(a, 'imzagorsel') && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(a.firma_imza || '') ? `<img src="${a.firma_imza}" alt="" style="max-height:56px;max-width:170px;object-fit:contain">` : '';
/* Makbuz ve dekontlar A5 (yatay: A4'ün yarısı) */
const A5 = '<style>@page{size:A5 landscape;margin:7mm}@media print{body{zoom:.86}}</style>';
function ibanYaz(v) { const t = String(v || '').replace(/\s+/g, '').toLocaleUpperCase('en'); return /^TR\d/.test(t) ? t.replace(/(.{4})(?=.)/g, '$1 ') : String(v || '').trim(); }
function ibanGecerli(v) {
  const t = String(v || '').replace(/\s+/g, '').toUpperCase(); if (!/^TR\d{24}$/.test(t)) return false;
  let k = 0; for (const h of (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, x => x.charCodeAt(0) - 55)) k = (k * 10 + +h) % 97;
  return k === 1;
}
function firmaUst(a, baslik, sag = []) {
  const logo = yg(a, 'logo') ? `<img class="f-logo" src="${logoAdres(a)}" alt="">` : '';
  const bilgi = yg(a, 'firma') ? `<div>${esc(a.firma_adres || '').replace(/\n/g, '<br>')}</div>
    <div>${[a.firma_telefon && 'Tel: ' + a.firma_telefon, a.firma_telefon2].filter(Boolean).map(esc).join(' · ')}</div>
    <div>${[a.firma_eposta, a.firma_web].filter(Boolean).map(esc).join(' · ')}</div>
    <div>${a.firma_vergi_dairesi || a.firma_vergi_no ? `V.D.: ${esc(a.firma_vergi_dairesi || '')} No: ${esc(a.firma_vergi_no || '')}` : ''}</div>` : '';
  return yazdirStil(a) + `<div class="ust"><div class="f-blok">${logo}<div><h1 class="f-unvan">${esc(a.firma_unvan || '')}</h1>${bilgi}</div></div>
    <div style="text-align:right"><h1>${esc(baslik.toLocaleUpperCase('tr'))}</h1>${sag.filter(Boolean).map(s => `<div>${s}</div>`).join('')}</div></div>`;
}
/* Sayfa altı iletişim şeridi */
const altBilgi = a => yg(a, 'altbilgi')
  ? `<div class="alt-bilgi">${[a.firma_unvan, (a.firma_adres || '').replace(/\n/g, ' '), a.firma_telefon, a.firma_eposta, a.firma_web].filter(Boolean).map(esc).join(' · ')}</div>` : '';
/* Yazdırma program içinde açılır: tarayıcıda yeni sekme açılmaz. Tam ekran önizleme gelir, yazıcı penceresi hemen açılır;
   yazdırma bitince "Kapat" ile programa dönülür. */
/* Taner: yazdırma ayrı sekmede açılsın; sekme kapanınca program açık kalsın. Sekme engellenirse eski program içi önizleme açılır. */
function yazdirSayfasi(baslik, govde) {
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(baslik)}</title><style>${YAZDIR_CSS}</style>
    <style>@media screen { html { background: #e9edf2; } body { background: #fff; max-width: 210mm; margin: 64px auto 16px; padding: 12mm; box-shadow: 0 4px 18px rgba(0,0,0,.18); }
      .ys-ust { position: fixed; top: 0; left: 0; right: 0; display: flex; gap: 10px; align-items: center; padding: 10px 16px; background: #1f2933; color: #fff; font: 14px system-ui, sans-serif; z-index: 9; }
      .ys-ust b { flex: 1; } .ys-ust button { font: 600 14px system-ui, sans-serif; padding: 7px 16px; border-radius: 8px; border: 0; cursor: pointer; }
      .ys-ust .y { background: #2f7de1; color: #fff; } .ys-ust .k { background: #e6eaef; color: #1f2933; } }
      @media print { .ys-ust { display: none !important; } }</style></head>
    <body><div class="ys-ust"><b>🖨 ${esc(baslik)}</b><span>Bu sekmeyi kapatınca program açık kalır.</span>
      <button class="y" onclick="window.print()">Yazdır</button><button class="k" onclick="window.close()">Sekmeyi kapat</button></div>
    ${govde}<script>window.addEventListener('load', () => setTimeout(() => window.print(), 300));<\/script></body></html>`;
}
/* Önizleme ayrı süreçte (başka adres, noopener) açılır: yazıcı penceresi açıkken program kilitlenmez */
async function yazdirAc(baslik, govde) {
  try {
    const r = await POST('yazdir', { html: yazdirSayfasi(baslik, govde) });
    const l = document.createElement('a');
    l.href = `http://${location.hostname === 'localhost' ? '127.0.0.1' : 'localhost'}:${location.port}${r.yol}`; l.target = '_blank'; l.rel = 'noopener noreferrer';
    document.body.appendChild(l); l.click(); l.remove();
    return;
  } catch (e) { /* sunucuya ulaşılamadıysa program içi önizleme */ }
  $$('.yazdir-ekran').forEach(x => x.remove());
  const d = document.createElement('div');
  d.className = 'yazdir-ekran';
  d.innerHTML = `<div class="ye-ust"><b>🖨 ${esc(baslik)}</b><span class="soluk">Yazıcı penceresi açılmazsa "Yazdır"a basın.</span>
      <button class="ana" data-ye="yazdir">Yazdır</button><button data-ye="kapat">Kapat (Esc)</button></div>
    <iframe title="Yazdırma önizlemesi"></iframe>`;
  document.body.appendChild(d);
  const f = $('iframe', d);
  const kapat = () => { d.remove(); document.removeEventListener('keydown', tus); };
  const tus = e => { if (e.key === 'Escape') kapat(); };
  document.addEventListener('keydown', tus);
  const bas = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { bildir('Yazdırılamadı: ' + e.message, true); } };
  $('[data-ye="yazdir"]', d).onclick = bas;
  $('[data-ye="kapat"]', d).onclick = kapat;
  f.onload = () => setTimeout(bas, 250);
  f.srcdoc = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(baslik)}</title><style>${YAZDIR_CSS}</style>
    <style>@media screen { html { background: #e9edf2; } body { background: #fff; max-width: 210mm; margin: 16px auto; padding: 12mm; box-shadow: 0 4px 18px rgba(0,0,0,.18); } }</style></head>
    <body>${govde}</body></html>`;
}
function cariKutu(etiketMetni, c, a = {}) {
  const detay = yg(a, 'cari_detay');
  return `<div class="kutu"><div class="cari-kutu"><small>${etiketMetni}</small><br><b>${esc(c.unvan || c.cari_unvan)}</b>${detay ? `<br>${esc(c.adres || c.cari_adres || '').replace(/\n/g, '<br>')}
    ${(c.telefon || c.cari_telefon) ? '<br>Tel: ' + esc(c.telefon || c.cari_telefon) : ''}
    ${(c.vergi_no || c.cari_vergi_no) ? `<br>V.D.: ${esc(c.vergi_dairesi || c.cari_vergi_dairesi || '')} No: ${esc(c.vergi_no || c.cari_vergi_no)}` : ''}` : ''}</div></div>`;
}
const damga = metin => metin ? `<div class="damga">${esc(metin)}</div>` : '';

/* Tutarı yazıyla: 3250,50 → "üç bin iki yüz elli Türk lirası elli kuruş" */
function yaziyla(tutar) {
  const bir = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
  const on = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
  const uc = n => [n >= 200 ? bir[Math.floor(n / 100)] : '', n >= 100 ? 'yüz' : '', on[Math.floor(n / 10) % 10], bir[n % 10]].filter(Boolean).join(' ');
  const sayiYazi = n => {
    if (!n) return 'sıfır';
    const olcek = ['', 'bin', 'milyon', 'milyar', 'trilyon'], parca = [];
    for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) {
      const g = n % 1000; if (!g) continue;
      parca.unshift(i === 1 && g === 1 ? 'bin' : [uc(g), olcek[i]].filter(Boolean).join(' '));
    }
    return parca.join(' ');
  };
  const t = Math.round(Math.abs(+tutar || 0) * 100), lira = Math.floor(t / 100), kurus = t % 100;
  return `${sayiYazi(lira)} Türk lirası${kurus ? ' ' + sayiYazi(kurus) + ' kuruş' : ''}`;
}

/* Ayarlarda kapatılmamış şablonlar; teklifte teklif mektubu, diğerlerinde ayarlardaki varsayılan en başta */
function acikSablonlar(a, tur, teslimVar = false) {
  // Teslimat takip fişi: siparişlerde ve tekliflerde (tekliften parça parça teslim de yapılıyor)
  const lst = YAZDIR_SABLONLAR.filter(([k]) => a['yazdir_' + k + '_acik'] !== '0' && (k !== 'siparis' || siparisMi(tur) || tur === 'teklif')
    && (k !== 'fis' || satisFaturaMi(tur)));
  // Teslimat yapılmışsa ilk açılan çıktı teslimat takip fişi olur (sipariş / teslim edilen / kalan); perakende fişte küçük fiş
  const v = tur === 'perakende_fatura' && lst.some(([k]) => k === 'fis') ? 'fis'
    : teslimVar && lst.some(([k]) => k === 'siparis') ? 'siparis'
    : tur === 'teklif' && lst.some(([k]) => k === 'teklif') ? 'teklif' : a.yazdir_varsayilan;
  return (lst.length ? lst : YAZDIR_SABLONLAR.slice(0, 1)).sort((x, y) => (y[0] === v) - (x[0] === v));
}
const imzaKutusu = (sol, sag) => `<div class="kutu imza"><div><b>${sol}</b><br>Ad Soyad:<br><br>İmza:</div><div style="text-align:right"><b>${sag}</b><br>Ad Soyad:<br><br>İmza / Tarih:</div></div>`;

function belgeGovde(b, a, damgaMetni, sablon = 'fatura') {
  const satis = !b.tur.startsWith('alis');
  const tarihEt = { teklif: 'Geçerlilik', satis_siparis: 'Teslim', alis_siparis: 'Teslim', satis_fatura: 'Vade', alis_fatura: 'Vade' }[b.tur] || 'Vade';
  // Sütunlar ayarlara göre açılır / kapanır
  const isk = ys(a, 'iskonto'), iskVar = isk === '1' || (isk === 'oto' && b.kalemler.some(k => +k.iskonto_orani));
  const S = { no: yg(a, 'satirno'), kod: yg(a, 'kod'), birim: yg(a, 'birim'), fiyat: yg(a, 'birim_fiyat'), isk: iskVar, kdv: yg(a, 'kdv') };
  const b2 = (k, m) => yg(a, 'birim2') && k.birim2 ? `<br><small>(${esc(ikinciMiktar(k, m))})</small>` : '';
  const gorselli = yg(a, b.tur === 'teklif' || sablon === 'proforma' ? 'gorsel_teklif' : 'gorsel');
  const urunHucre = k => `${gorselli && k._gorsel ? `<img class="u-gorsel" src="${k._gorsel}" alt="" style="width:44px;height:44px;object-fit:contain;vertical-align:middle;margin-right:8px;border-radius:4px">` : ''}${S.kod && k.urun_kod ? `<small class="kod">${esc(k.urun_kod)}</small> ` : ''}${esc(k.aciklama)}${yg(a, 'satir_notu') && k.satir_notu ? ` <small class="urun-notu">· ${esc(k.satir_notu)}</small>` : ''}${yg(a, 'urun_notu') && k.urun_notu ? ` <small class="urun-notu">· ${esc(k.urun_notu)}</small>` : ''}`;
  const kalemSatiri = (k, i, fiyatli) => `<tr class="${yg(a, 'zebra') && i % 2 ? 'z' : ''}">${S.no ? `<td>${k.sira || i + 1}</td>` : ''}<td>${urunHucre(k)}</td>
    <td class="s">${sayi(k.miktar)}${S.birim ? '' : ' ' + esc(k.birim || '')}${b2(k)}</td>${S.birim ? `<td>${esc(k.birim || '')}</td>` : ''}
    ${fiyatli ? `${S.fiyat ? `<td class="s">${para(k.birim_fiyat)}${k.kdv_dahil && yg(a, 'kdv_dahil_isaret') ? '<br><small>KDV dahil</small>' : ''}</td>` : ''}
    ${S.isk ? `<td class="s">${+k.iskonto_orani ? '%' + sayi(k.iskonto_orani) : ''}</td>` : ''}
    ${S.kdv ? `<td class="s">%${sayi(k.kdv_orani)}</td>` : ''}<td class="s">${para(k.toplam)}</td>` : ''}</tr>`;
  const basliklar = fiyatli => `<tr>${S.no ? '<th>#</th>' : ''}<th>Ürün / Açıklama</th><th class="s">Miktar</th>${S.birim ? '<th>Birim</th>' : ''}
    ${fiyatli ? `${S.fiyat ? '<th class="s">Birim fiyat</th>' : ''}${S.isk ? '<th class="s">İsk.</th>' : ''}${S.kdv ? '<th class="s">KDV</th>' : ''}<th class="s">Tutar</th>` : ''}</tr>`;
  const fiyatliTablo = `<table class="kalem-tablo"><thead>${basliklar(true)}</thead><tbody>${b.kalemler.map((k, i) => kalemSatiri(k, i, true)).join('')}</tbody></table>`;
  // KDV dökümü: oranlara göre matrah ve KDV
  const dokum = {};
  b.kalemler.forEach(k => { const o = +k.kdv_orani || 0; dokum[o] = dokum[o] || { m: 0, k: 0 }; dokum[o].m += +k.net_tutar || 0; dokum[o].k += +k.kdv_tutari || 0; });
  const kdvSatir = yg(a, 'kdv_dokum') && Object.keys(dokum).length
    ? Object.keys(dokum).sort((x, y) => x - y).map(o => `<div><span>KDV %${sayi(o)} <small>(matrah ${para(dokum[o].m)})</small></span><span>${para(dokum[o].k)}</span></div>`).join('')
    : kdvOranSatirlari(b.kalemler, k => k.kdv_tutari);
  const toplamlar = `<div class="top"><div><span>Ara toplam</span><span>${para(b.ara_toplam)}</span></div>${b.iskonto_toplam ? `<div><span>İskonto</span><span>-${para(b.iskonto_toplam)}</span></div>` : ''}
    ${kdvSatir}${b.tevkifat_tutari > 0 ? `<div><span>KDV dahil toplam</span><span>${para(b.genel_toplam + b.tevkifat_tutari)}</span></div>
      <div><span>Tevkif edilen KDV (${tevkifatYaz(b.tevkifat_orani)})</span><span>-${para(b.tevkifat_tutari)}</span></div>` : ''}
    <div class="g"><span>GENEL TOPLAM</span><span>${para(b.genel_toplam)}</span></div></div>`
    + (yg(a, 'yaziyla') ? `<div class="yaziyla">Yalnız: ${esc(yaziyla(b.genel_toplam))}</div>` : '');
  const notlar = yg(a, 'aciklama') && b.aciklama ? `<div class="not"><b>Açıklama:</b> ${esc(b.aciklama)}</div>` : '';
  const ibanVar = yg(a, 'iban') && ibanlar(a).length;
  const iban = ibanVar ? ibanHtml(a) : '';
  const altNot = yg(a, 'alt_not') && a.belge_notu ? `<div class="not">${esc(a.belge_notu)}</div>` : '';
  const yasal = metin => yg(a, 'yasal') ? `<div class="not"><small>${metin}</small></div>` : '';
  const kdvCumle = `Fiyatlarımıza KDV ${b.kalemler.some(k => k.kdv_dahil) ? 'satır bazında belirtildiği şekilde dahildir / eklenmiştir' : 'ayrıca eklenmiştir'}.`;
  const imzaliKapanis = (sol, sag) => `<div class="kutu imza kase"><div><b>${sol}</b><br>${esc(a.firma_unvan || '')}<br>${imzaGorsel(a) || '<br>'}${imzaGorsel(a) ? '<br>' : ''}Kaşe / İmza</div>
    <div style="text-align:right"><b>${sag}</b><br>${esc(b.cari_unvan || '')}<br><br>Kaşe / İmza / Tarih</div></div>`;

  if (sablon === 'teklif') {
    const gecerlilik = b.vade_tarihi ? `Teklifimiz ${tarih(b.vade_tarihi)} tarihine kadar geçerlidir.` : yazdirAyar(a, 'yazdir_teklif_gecerlilik');
    return firmaUst(a, sablonBaslik(a, 'teklif', b), [`Teklif no: <b>${esc(b.no)}</b>`, `Tarih: ${tarih(b.tarih)}`, b.vade_tarihi ? `Geçerlilik: ${tarih(b.vade_tarihi)}` : '']) + damga(damgaMetni)
      + cariKutu('SAYIN', b, a)
      + `<div class="konu"><b>Konu:</b> ${esc(yazdirAyar(a, 'yazdir_teklif_konu'))}</div>`
      + `<div class="giris-metni">Sayın <b>${esc(b.cari_unvan)}</b>,<br>${esc(yazdirAyar(a, 'yazdir_teklif_giris'))}</div>`
      + fiyatliTablo + toplamlar
      + (b.aciklama && yg(a, 'aciklama') ? `<div class="aciklama-kutu"><b>AÇIKLAMA</b><div>${esc(b.aciklama)}</div></div>` : '')
      + `<div class="kosullar"><b>Teklif şartları</b><ul><li>${esc(gecerlilik)}</li><li>${esc(yazdirAyar(a, 'yazdir_teklif_odeme'))}</li>
          <li>${esc(yazdirAyar(a, 'yazdir_teklif_teslim'))}</li><li>${esc(yazdirAyar(a, 'yazdir_teklif_nakliye'))}</li><li>${kdvCumle}</li></ul></div>`
      + iban + altNot
      + `<div class="kapanis teklif-kapanis">${esc(yazdirAyar(a, 'yazdir_teklif_kapanis'))}<br>Saygılarımızla,</div>`
      + imzaliKapanis('TEKLİFİ VEREN', 'MÜŞTERİ ONAYI') + altBilgi(a);
  }
  if (sablon === 'proforma') {
    const gecerlilik = b.vade_tarihi && b.tur === 'teklif' ? `Bu proforma fatura ${tarih(b.vade_tarihi)} tarihine kadar geçerlidir.` : yazdirAyar(a, 'yazdir_proforma_gecerlilik');
    const banka = ibanVar ? `<div class="aciklama-kutu"><b>BANKA BİLGİLERİ</b><div>Hesap sahibi: ${esc(a.firma_unvan || '')}${ibanlar(a).map(x => `<br>${x.banka ? esc(x.banka) + ' · ' : ''}IBAN: <b>${esc(x.iban)}</b>`).join('')}<br>Açıklama: ${esc(b.no)}</div></div>` : '';
    return firmaUst(a, sablonBaslik(a, 'proforma', b), [`Proforma no: <b>${esc(b.no)}</b>`, `Tarih: ${tarih(b.tarih)}`]) + damga(damgaMetni)
      + cariKutu('ALICI', b, a)
      + `<div class="giris-metni">Sayın <b>${esc(b.cari_unvan)}</b>,<br>${esc(yazdirAyar(a, 'yazdir_proforma_giris'))}</div>`
      + fiyatliTablo + toplamlar + notlar
      + `<div class="kosullar"><b>Koşullar</b><ul><li>${esc(gecerlilik)}</li><li>${esc(yazdirAyar(a, 'yazdir_proforma_odeme'))}</li>
          <li>${esc(yazdirAyar(a, 'yazdir_proforma_teslim'))}</li><li>${kdvCumle}</li></ul></div>`
      + banka + altNot
      + `<div class="kapanis">Saygılarımızla,</div>` + imzaliKapanis('DÜZENLEYEN', 'ALICI')
      + yasal('Bu belge proforma niteliğindedir; fatura yerine geçmez.') + altBilgi(a);
  }
  if (sablon === 'teslim') {
    return firmaUst(a, sablonBaslik(a, 'teslim', b), [`No: <b>${esc(b.no)}</b>`, `Tarih: ${tarih(b.tarih)}`]) + damga(damgaMetni)
      + cariKutu(satis ? 'TESLİM ALAN' : 'TESLİM EDEN', b, a) + fiyatliTablo + toplamlar + notlar
      + `<div class="not kutulu">${esc(yazdirAyar(a, 'yazdir_teslim_not'))}</div>` + imzaKutusu('TESLİM EDEN', 'TESLİM ALAN') + altBilgi(a);
  }
  if (sablon === 'irsaliye') {
    const toplamMiktar = b.kalemler.reduce((t, k) => t + (+k.miktar || 0), 0);
    return firmaUst(a, sablonBaslik(a, 'irsaliye', b), [`Fiş no: <b>${esc(b.no)}</b>`, `Düzenleme: ${tarih(bugun())}`, `Teslim tarihi: ${tarih(b.tarih)}`]) + damga(damgaMetni)
      + cariKutu(satis ? 'TESLİM ALAN (ALICI)' : 'GÖNDEREN', b, a)
      + `<table class="kalem-tablo"><thead>${basliklar(false)}</thead>
        <tbody>${b.kalemler.map((k, i) => kalemSatiri(k, i, false)).join('')}</tbody>
        <tfoot><tr>${S.no ? '<td></td>' : ''}<td>${b.kalemler.length} kalem</td><td class="s">${sayi(toplamMiktar)}</td>${S.birim ? '<td></td>' : ''}</tr></tfoot></table>`
      + `<table class="sevk"><tbody><tr><th>Teslim adresi</th><td>${esc(b.cari_adres || '')}</td></tr>
        <tr><th>Araç plakası</th><td>&nbsp;</td></tr><tr><th>Şoför</th><td>&nbsp;</td></tr></tbody></table>`
      + notlar + `<div class="not kutulu">${esc(yazdirAyar(a, 'yazdir_irsaliye_not'))}</div>` + imzaKutusu('TESLİM EDEN', 'TESLİM ALAN')
      + yasal('Bu belge iç kayıt amaçlıdır; resmî e-İrsaliye yerine geçmez.') + altBilgi(a);
  }
  if (sablon === 'siparis') return siparisTakipGovde(b, a, damgaMetni, S, urunHucre, b2);
  if (sablon === 'fis') {
    // Dar, sade satış fişi (tezgâh satışı): perakende müşteri adı yazılmaz
    const cari = b.cari_unvan && b.cari_unvan !== 'Perakende Müşteri' ? `<div class="fis-cari">Sayın ${esc(b.cari_unvan)}</div>` : '';
    return yazdirStil(a) + `<div class="fis">
      <div class="fis-firma"><b>${esc(a.firma_unvan || '')}</b>${[a.firma_adres, a.firma_telefon].filter(Boolean).map(x => `<div>${esc(x).replace(/\n/g, ' ')}</div>`).join('')}</div>
      <div class="fis-baslik">${esc(sablonBaslik(a, 'fis', b).toLocaleUpperCase('tr'))}</div>
      <div class="fis-bilgi"><span>No: ${esc(b.no)}</span><span>${tarih(b.tarih)}</span></div>${cari}${damga(damgaMetni)}
      <div class="fis-kalemler">${b.kalemler.map(k => `<div class="fis-kalem"><div>${esc(k.aciklama)}</div>
        <div class="fis-satir"><span>${sayi(k.miktar)} ${esc(k.birim || '')} × ${para(k.birim_fiyat)}</span><b>${para(k.toplam)}</b></div></div>`).join('')}</div>
      <div class="fis-toplam">${b.iskonto_toplam ? `<div><span>İskonto</span><span>-${para(b.iskonto_toplam)}</span></div>` : ''}
        ${b.kdv_toplam ? `<div><span>KDV</span><span>${para(b.kdv_toplam)}</span></div>` : ''}
        <div class="fis-genel"><span>TOPLAM</span><span>${para(b.genel_toplam)}</span></div>
        ${b.odenen > 0.009 ? `<div><span>Ödenen</span><span>${para(b.odenen)}</span></div>` : ''}
        ${b.kalan > 0.009 ? `<div><span>Kalan</span><span>${para(b.kalan)}</span></div>` : ''}</div>
      <div class="fis-tesekkur">Bizi tercih ettiğiniz için teşekkür ederiz.</div>
      ${yg(a, 'yasal') ? '<div class="fis-yasal">Bu fiş iç kayıt amaçlıdır; mali değeri yoktur.</div>' : ''}</div>`;
  }
  return firmaUst(a, sablonBaslik(a, 'fatura', b), [`No: <b>${esc(b.no)}</b>`, `Tarih: ${tarih(b.tarih)}`, b.vade_tarihi ? `${tarihEt}: ${tarih(b.vade_tarihi)}` : ''])
    + damga(damgaMetni)
    + cariKutu(satis ? 'SAYIN' : 'TEDARİKÇİ', b, a)
    + fiyatliTablo + toplamlar + notlar + iban + altNot
    + (yg(a, 'imza') ? imzaKutusu('DÜZENLEYEN', satis ? 'TESLİM ALAN' : 'TEDARİKÇİ') : '')
    + (b.tur.endsWith('fatura') || iadeMi(b.tur) ? yasal('Bu belge iç kayıt amaçlıdır; resmî e-Fatura/e-Arşiv yerine geçmez.') : '')
    + altBilgi(a);
}
function belgeMetni(b, a, sablon = 'fatura') {
  const fiyatsiz = sablon === 'irsaliye';
  const m2 = k => k.birim2 && yg(a, 'birim2') ? ` (${ikinciMiktar(k)})` : '';
  const satirlar = b.kalemler.slice(0, 30).map(k => fiyatsiz ? `- ${k.aciklama}: ${sayi(k.miktar)} ${k.birim || ''}${m2(k)}`
    : `- ${k.aciklama}: ${sayi(k.miktar)} ${k.birim || ''}${m2(k)} x ${para(k.birim_fiyat)}${k.kdv_dahil ? ' (KDV dahil)' : ''} = ${para(k.toplam)}`);
  if (b.kalemler.length > 30) satirlar.push(`… ve ${b.kalemler.length - 30} kalem daha`);
  const ad = sablonBaslik(a, sablon, b);
  const giris = { teklif: yazdirAyar(a, 'yazdir_teklif_giris'), proforma: yazdirAyar(a, 'yazdir_proforma_giris') }[sablon] || '';
  return [`Sayın ${b.cari_unvan},`, '', giris,
    `${ad} No: ${b.no} · Tarih: ${tarih(b.tarih)}`, '', ...satirlar, '',
    ...(fiyatsiz ? [] : [`Ara toplam: ${para(b.ara_toplam)}`, `KDV: ${para(b.kdv_toplam)}`,
      ...(b.tevkifat_tutari > 0 ? [`Tevkif edilen KDV (${tevkifatYaz(b.tevkifat_orani)}): -${para(b.tevkifat_tutari)}`] : []), `GENEL TOPLAM: ${para(b.genel_toplam)}`]),
    b.aciklama ? `\nAçıklama: ${b.aciklama}` : '', !fiyatsiz ? ibanMetin(a) : '', '', 'Saygılarımızla,', imza(a)].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const imza = a => [a.firma_unvan, a.firma_telefon].filter(Boolean).join(' · ');
async function yazdir(b) { const a = await GET('ayarlar'); yazdirAc(`${TUR_AD[b.tur]} ${b.no}`, belgeGovde(b, a)); }
async function belgeGonder(b, { kaydedildi, sablon, islem } = {}) {
  const a = await GET('ayarlar');
  if (yg(a, 'gorsel') || yg(a, 'gorsel_teklif')) await gorselYukle(b);
  if (b.tur === 'teklif') {
    // Teklifte "teslim" yalnız faturalanan miktardır; siparişe geçen miktar teslimat sayılmaz
    const g = {};
    (b.teslimatlar || []).filter(t => t.tur.endsWith('fatura')).forEach(t => {
      const k = b.kalemler.find(x => x.id === t.kaynak_kalem_id) || {};
      (g[t.belge_id] = g[t.belge_id] || { id: t.belge_id, no: t.no, tur: t.tur, tarih: t.tarih, kalemler: [] })
        .kalemler.push({ aciklama: k.aciklama || '', birim: k.birim || '', miktar: t.miktar });
    });
    b = { ...b, kalemler: b.kalemler.map(k => ({ ...k, aktarilan: +k.teslim || 0, kalan: Math.max(0, k.miktar - (+k.teslim || 0)) })),
      _teslimatlar: Object.values(g).sort((x, y) => (x.tarih + x.id > y.tarih + y.id ? 1 : -1)) };
  } else if (siparisMi(b.tur)) b = await teslimatlariYukle(b);
  const c = await GET('cariler/' + b.cari_id).catch(() => ({}));
  // Teslimat takip fişi iki seçenekle: fiyatsız (sahaya / müşteriye) ve fiyatlı
  const sablonlar = acikSablonlar(a, b.tur, (b.kalemler || []).some(k => +k.aktarilan > 0))
    .flatMap(s => s[0] === 'siparis' ? [['siparis_f', 'Teslimat takip fişi (fiyatsız)'], ['siparis', 'Teslimat takip fişi (fiyatlı)']] : [s]);
  const gercek = k => k === 'siparis_f' ? 'siparis' : k;
  // Ürün açıklaması (satır notu ve ürün kartı notu) çıktıda gösterilsin mi: pencerede seçilir
  const notVar = (b.kalemler || []).some(k => k.satir_notu || k.urun_notu);
  let notlu = yg(a, 'satir_notu') || yg(a, 'urun_notu');
  const aa = () => ({ ...a, yazdir_g_satir_notu: notlu ? '1' : '0', yazdir_g_urun_notu: notlu ? '1' : '0' });
  const gv = k => belgeGovde(k === 'siparis_f' ? { ...b, _fiyatsiz: true } : b, aa(), null, gercek(k));
  const ilk = sablon || sablonlar[0][0];
  gonderModal({
    baslik: `${TUR_AD[b.tur]} ${b.no}`, konu: `${TUR_AD[b.tur]} ${b.no} - ${a.firma_unvan || ''}`,
    metin: belgeMetni(b, a, gercek(ilk)), eposta: c.eposta, eposta2: c.eposta2, telefon: c.telefon, kaydedildi,
    govde: () => gv(ilk),
    formatlar: sablonlar.map(([k, ad]) => ({ k, ad, govde: () => gv(k), metin: () => belgeMetni(b, a, gercek(k)),
      baslik: `${sablonBaslik(a, gercek(k), b)} ${b.no}` })),
    secili: sablon, bakiye: c && c.id ? c : null,
    aciklama: notVar ? { deger: notlu, ayarla: v => { notlu = v; } } : null, islem,
  });
}

/* Belge kaydedilince açılan onay penceresi: Yazdır · Tahsilat yap · Yeni belge */
/* --- Ortak "Kaydedildi" penceresi: bütün belgelerde ve işlemlerde aynı düzen, aynı sıra, aynı renkler ---
   Düğme sırası hep aynıdır: Kapat · Yeni … · Tahsilat / Ödeme · Evrak ekle · (Bono) · Cariye git · Yazdır / Gönder. Olmayan adım atlanır. */
function ikonluAlt(m, tanimlar) {
  const f = $('footer', m.arka); f.classList.add('uyg-alt');
  $$('button', f).forEach((b, n) => { const [renk, ikon] = tanimlar[n] || ['gri', 'kapat']; b.dataset.ikonlu = '';
    const yazi = b.textContent; b.className = 'ud'; b.innerHTML = uygIkon(ikon, renk) + `<span>${esc(yazi)}</span>`; });
}
function kayitTamam({ baslik, satir, tutar, ek = '', vadeler, cariId, yeni, tahsilat, evrak, bono, yazdir, cevir, git }) {
  const d = [], t = [];
  const ekle = (metin, renk, ikon, fn) => { d.push({ metin, tikla: k => { k(); if (fn) fn(); } }); t.push([renk, ikon]); };
  ses('basari');
  if (cevir) ekle(cevir.metin, 'yesil', 'donustur', cevir.fn);
  ekle('Kapat', 'gri', 'kapat');
  if (yeni) ekle(yeni.metin, 'mavi', 'arti', yeni.fn);
  if (tahsilat) ekle(tahsilat.metin, 'yesil', 'tahsilat', tahsilat.fn);
  if (evrak) ekle('Evrak ekle', 'turuncu', 'atac', evrak);
  if (bono) ekle(bono.metin || 'Bono yazdır', 'mor', 'teklif', bono.fn);
  if (cariId && location.hash.split('?')[0] !== '#/cari/' + cariId) ekle('Cariye git', 'turkuaz', 'kisiler', () => { location.hash = '#/cari/' + cariId; });
  if (git) ekle(git.metin, 'mor', 'teslim', git.fn);
  if (yazdir) ekle('Yazdır / Gönder', 'lacivert', 'yazdir', yazdir);
  const m = modalAc({
    baslik: '✓ Kaydedildi', genis: true, sinif: 'kayit-penceresi',
    govde: `<div class="kayit-onay">
        <div class="onay-isaret"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="m15 27 7 7 15-16"/></svg></div>
        <h2>${esc(baslik)}</h2>
        <p>${satir || ''}${tutar != null ? `<br><span class="buyuk-tutar">${para(tutar)}</span>` : ''}${ek ? `<br><small>${ek}</small>` : ''}</p>
        ${vadeler ? `<div class="kayit-vadeler">${vadeler.map(([v, tt], k) => `<span style="animation-delay:${.35 + k * .05}s">${tarih(v)} · <b>${para(tt)}</b></span>`).join('')}</div>` : ''}
      </div>`,
    dugmeler: d,
  });
  ikonluAlt(m, t);
  if (cevir) $('footer button', m.arka).classList.add('ud-buyuk');
  return m;
}
function kayitPenceresi(b) {
  const ad = { satis_fatura: 'Faturanız', perakende_fatura: 'Satış fişiniz', alis_fatura: 'Alış faturanız', teklif: 'Teklifiniz', satis_siparis: 'Siparişiniz', alis_siparis: 'Siparişiniz',
    satis_iade: 'İade faturanız', alis_iade: 'İade faturanız' }[b.tur] || 'Belgeniz';
  const tahsilEdilebilir = b.tur.endsWith('fatura') && Math.min(b.kalan, kendiKalan(b)) > 0.009 && !carisizFis(b);
  const ac = acikCari(), yeniAdres = `#/belge/yeni/${b.tur}${ac && ac.id === b.cari_id ? '?cari=' + b.cari_id : ''}`;
  return kayitTamam({
    baslik: `${ad} kaydedildi`, satir: `<b>${esc(TUR_AD[b.tur])} ${esc(b.no)}</b> · ${esc(b.cari_unvan)}`, tutar: b.genel_toplam, cariId: carisizFis(b) || perakendeIade(b) ? null : b.cari_id,
    ek: carisizFis(b) ? (b.odemeler || []).map(o => `${esc(o.yontem_ad)}: <b>${para(o.tutar)}</b> ${esc(o.hesap_ad || '')}`).join(' · ') : b.bagli_odenen > 0.009 && b.tur !== 'perakende_fatura' ? `${satisFaturaMi(b.tur) ? 'Bu faturayla alınan' : 'Bu faturayla ödenen'}: <b>${para(b.bagli_odenen)}</b>` : '',
    yeni: { metin: `Yeni ${({ teklif: 'teklif', satis_siparis: 'sipariş', alis_siparis: 'sipariş', perakende_fatura: 'fiş' })[b.tur] || 'fatura'}`, fn: () => { location.hash = yeniAdres; } },
    tahsilat: tahsilEdilebilir && Y(satisFaturaMi(b.tur) ? 'tahsilat' : 'odeme', 2) ? { metin: satisFaturaMi(b.tur) ? 'Tahsilat yap' : 'Ödeme yap', fn: () => tahsilatModal(b) } : null,
    evrak: () => evrakPenceresi('belge', b.id, `${TUR_AD[b.tur]} ${b.no}`, () => evrakSeridi('belge', b.id, $('#evrak_serit'))),
    yazdir: () => belgeGonder(b),
    cevir: b.tur === 'teklif' && !(b.kilit || []).length && b.durum !== 'red' && (b.kalemler || []).some(k => k.kalan == null || k.kalan > 0.0001)
      ? { metin: 'Siparişe çevir', fn: () => donusturModal(b, 'satis_siparis') } : null,
    git: siparisMi(b.tur) ? { metin: 'Siparişe git', fn: () => { location.hash = '#/belge/' + b.id; window.scrollTo({ top: 0, behavior: 'smooth' }); } } : null,
  });
}
function topluKayitPenceresi({ adet, toplam, turAd, yon, cariId, cariAd, ortYazi, yuklenen, vadeler, cekIdler = [] }) {
  return kayitTamam({
    baslik: `${adet} ${turAd} kaydedildi`, satir: `<b>${yon === 'alinan' ? 'Alınan' : 'Verilen'} ${turAd} bordrosu</b> · ${esc(cariAd)}`, tutar: toplam,
    ek: [ortYazi, yuklenen ? `📎 ${yuklenen} evrak eklendi` : '', 'Cari hesabına işlendi.'].filter(Boolean).join('<br>'), vadeler, cariId,
    yeni: { metin: 'Yeni bordro', fn: () => cekBordrosu({ yon, cari_id: cariId }).then(r => { if (r) yenile(); }) },
    bono: turAd === 'senet' && cekIdler.length ? { metin: 'Bonoları yazdır', fn: async () => bonoYazdir(await Promise.all(cekIdler.map(id => GET('cekler/' + id)))) } : null,
    yazdir: cekIdler.length ? () => topluBordroGonder(cekIdler) : null,
  });
}
/* Toplu çek / senet bordrosu: aynı anda alınan / verilen bütün çekler tek belgede */
async function topluBordroGonder(cekIdler) {
  const [a, kl] = await Promise.all([GET('ayarlar'), Promise.all(cekIdler.map(id => GET('cekler/' + id)))]);
  const k0 = kl[0], c = await GET('cariler/' + k0.cari_id);
  const alinan = k0.yon === 'alinan', ad = kl.every(k => k.tur === 'senet') ? 'Senet' : kl.every(k => k.tur === 'cek') ? 'Çek' : 'Çek / Senet';
  const baslik = `${alinan ? 'Alınan' : 'Verilen'} ${ad} Bordrosu`;
  const toplam = kl.reduce((t, k) => t + k.tutar, 0);
  const govde = () => firmaUst(a, baslik, [`Tarih: ${tarih(k0.tarih)}`, `Adet: <b>${kl.length}</b>`])
    + cariKutu(alinan ? 'ALINDIĞI CARİ' : 'VERİLDİĞİ CARİ', c)
    + `<table><thead><tr><th>#</th><th>Tür</th><th>No</th><th>Banka / şube</th><th>Keşideci</th><th>Vade</th><th style="text-align:right">Tutar</th></tr></thead><tbody>
      ${kl.map((k, n) => `<tr><td>${n + 1}</td><td>${k.tur === 'senet' ? 'Senet' : 'Çek'}</td><td>${esc(k.no || '')}</td><td>${esc(k.banka || '')}</td><td>${esc(k.kesideci || '')}</td>
        <td>${tarih(k.vade)}</td><td style="text-align:right">${para(k.tutar)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th colspan="6" style="text-align:right">Toplam (${kl.length} adet)</th><th style="text-align:right;font-size:16px">${para(toplam)}</th></tr></tfoot></table>
      ${k0.aciklama ? `<p>Açıklama: ${esc(k0.aciklama)}</p>` : ''}
      <div class="kutu" style="margin-top:60px"><div>Teslim eden<br><br>İmza</div><div style="text-align:right">Teslim alan<br><br>İmza</div></div>`;
  const metin = [`Sayın ${c.unvan},`, '', alinan ? `${tarih(k0.tarih)} tarihinde toplam ${para(toplam)} tutarındaki ${kl.length} adet ${ad.toLocaleLowerCase('tr')} alınmıştır. Teşekkür ederiz.`
    : `Toplam ${para(toplam)} tutarındaki ${kl.length} adet ${ad.toLocaleLowerCase('tr')} tarafınıza verilmiştir.`, '', imza(a)].join('\n');
  gonderModal({ baslik, konu: `${baslik} - ${a.firma_unvan || ''}`, metin, eposta: c.eposta, eposta2: c.eposta2, telefon: c.telefon, govde, bakiye: c });
}
/* Tahsilat, ödeme, gelir, gider kaydı */
async function hareketKayitPenceresi(h, tur) {
  const k = await GET('hareketler/' + h.id).catch(() => h);
  // Tek kayıtta ad bilgileri gelmez: cari ve hesap adı ayrıca alınır
  if (k.cari_id && !k.cari_unvan) k.cari_unvan = ((await GET('cariler/' + k.cari_id).catch(() => null)) || {}).unvan;
  if (k.hesap_id && !k.hesap_ad) k.hesap_ad = ((await GET('hesaplar').catch(() => [])).find(x => x.id === k.hesap_id) || {}).ad;
  const ad = HAREKET_AD[k.tur || tur] || 'İşlem';
  kayitTamam({
    baslik: `${ad} kaydedildi`, satir: [k.cari_unvan && `<b>${esc(k.cari_unvan)}</b>`, k.hesap_ad && esc(k.hesap_ad), k.belge_no && 'Fatura ' + esc(k.belge_no)].filter(Boolean).join(' · ') || esc(k.aciklama || ''),
    tutar: k.tutar, ek: [ODEME_AD[k.yontem], k.aciklama].filter(Boolean).map(esc).join(' · '), cariId: k.cari_id,
    yeni: { metin: 'Yeni ' + ad.toLocaleLowerCase('tr'), fn: () => hareketFormu(tur, k.cari_id && cariSayfasinda(k.cari_id) ? { cari_id: k.cari_id } : {}).then(r => { if (r) yenile(); }) },
    evrak: () => evrakPenceresi('hareket', k.id, ad),
    yazdir: () => makbuzGonder(k),
  });
}
/* Borç / alacak fişi, virman */
async function fisKayitPenceresi(f0, buCari) {
  const f = await GET('cari_fisler/' + f0.id).catch(() => f0);
  const cariAdi = async id => id ? ((await GET('cariler/' + id).catch(() => null)) || {}).unvan : '';
  if (!f.cari_unvan) f.cari_unvan = await cariAdi(f.cari_id);
  if (f.hedef_cari_id && !f.hedef_cari_unvan) f.hedef_cari_unvan = await cariAdi(f.hedef_cari_id);
  const ad = { borc: 'Borç fişi', alacak: 'Alacak fişi', virman: 'Virman' }[f.tur] || 'Fiş';
  kayitTamam({
    baslik: `${ad} kaydedildi`, satir: `<b>${esc(f.cari_unvan || '')}</b>${f.hedef_cari_unvan ? ' → <b>' + esc(f.hedef_cari_unvan) + '</b>' : ''}`, tutar: f.tutar, ek: esc(f.aciklama || ''), cariId: buCari || f.cari_id,
    yeni: { metin: 'Yeni fiş', fn: () => cariFisFormu(f.tur, { cari_id: buCari || f.cari_id }).then(r => { if (r) yenile(); }) },
    evrak: () => evrakPenceresi('fis', f.id, ad),
    yazdir: () => fisGonder(f),
  });
}
/* Çek / senet kaydı ve çek işlemleri (tahsil, ciro, karşılıksız, iade) */
async function cekKayitPenceresi(k0, islem) {
  const k = await GET('cekler/' + k0.id).catch(() => k0);
  const ad = k.tur === 'senet' ? 'Senet' : 'Çek';
  const baslik = islem ? { tahsil: `${ad} tahsil edildi`, ode: `${ad} ödendi`, ciro: `${ad} ciro edildi`, karsiliksiz: `${ad} karşılıksız işlendi`, iade: `${ad} iade edildi`, tahsile_gonder: `${ad} bankaya tahsile gönderildi` }[islem] : `${ad} kaydedildi`;
  let cariAd = k.cari_unvan;
  if (!cariAd && k.cari_id) cariAd = ((await GET('cariler/' + k.cari_id).catch(() => null)) || {}).unvan;
  kayitTamam({
    baslik, satir: `<b>${k.yon === 'alinan' ? 'Alınan' : 'Verilen'} ${ad.toLocaleLowerCase('tr')}</b> · ${esc(cariAd || '')}`, tutar: k.tutar,
    ek: [k.no && 'No ' + esc(k.no), esc(k.banka || ''), 'Vade ' + tarih(k.vade)].filter(Boolean).join(' · '), cariId: k.cari_id,
    yeni: islem ? null : { metin: 'Yeni ' + ad.toLocaleLowerCase('tr'), fn: () => cekFormu({ yon: k.yon, tur: k.tur, cari_id: k.cari_id }).then(r => { if (r) yenile(); }) },
    evrak: () => evrakPenceresi('cek', k.id, `${ad} ${k.no || ''}`),
    bono: k.tur === 'senet' && !islem ? { fn: () => bonoYazdir([k]) } : null,
    yazdir: () => cekGonder(k, { islem }),
  });
}

/* Kritik işlem onayı: kırmızı-beyaz yanıp sönen, sirenli büyük uyarı. Onay için düğmeye 3 saniye basılı tutulur. */
function sirenliOnay({ baslik, govde, dugme = 'Evet, geri al' }) {
  return new Promise(coz => {
    let bitti = false;
    const son = v => { if (bitti) return; bitti = true; coz(v); };
    const m = modalAc({
      baslik, genis: true,
      govde: `<div class="siren-govde"><div class="siren-isiklar"><span class="siren-lamba sol"></span><span class="siren-ikon">🚨</span><span class="siren-lamba sag"></span></div>
        <h2>DİKKAT! Kritik işlem</h2>${govde}
        <p class="siren-not">Emin değilseniz <b>Vazgeç</b> deyin. Onaylamak için kırmızı düğmeye <b>3 saniye basılı tutun</b>.</p></div>`,
      dugmeler: [{ metin: 'Vazgeç', sinif: 'ana', tikla: k => { k(); son(false); } }, { metin: dugme, sinif: 'siren-dugme', tikla: () => {} }],
      kapaninca: () => son(false),
    });
    m.arka.classList.add('siren-arka');
    const d = $('.siren-dugme', m.arka);
    d.innerHTML = `<span class="siren-dolgu"></span><span class="siren-yazi">🔒 ${esc(dugme)} (basılı tutun)</span>`;
    let zam = null;
    const basla = e => { e.preventDefault(); d.classList.add('basiliyor');
      zam = setTimeout(() => { d.classList.remove('basiliyor'); d.classList.add('tamam'); m.kapat(); son(true); }, 3000); };
    const birak = () => { if (zam) { clearTimeout(zam); zam = null; } if (!d.classList.contains('tamam')) d.classList.remove('basiliyor'); };
    d.addEventListener('pointerdown', basla); ['pointerup', 'pointerleave', 'pointercancel'].forEach(o => d.addEventListener(o, birak));
    d.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) basla(e); });
    d.addEventListener('keyup', birak);
  });
}
function cekGeriAlOnay(c) {
  const ad = c.tur === 'senet' ? 'senet' : 'çek', t = `<b>${para(c.tutar)}</b>`;
  const satir = (kim, ne) => `<div class="siren-etki"><b>${esc(kim)}</b><span>${ne}</span></div>`;
  let etki = '';
  if (c.durum === 'ciro_edildi') etki = satir(c.ciro_cari_unvan || 'Ciro edilen cari', `Bu caride ${t} tutarındaki ciro kaydı <b>silinir</b>, <b>bakiyesi değişir</b>.`)
    + satir(c.cari_unvan, `${ad[0].toLocaleUpperCase('tr') + ad.slice(1)} yeniden bu cariden alınmış hâliyle <b>portföye döner</b> (alındığı kayıt aynen kalır).`);
  else if (c.durum === 'tahsil_edildi' || c.durum === 'odendi') etki = satir(c.hesap_ad || 'Kasa / banka', `${t} tutarındaki ${c.durum === 'odendi' ? 'ödeme' : 'tahsilat'} hareketi <b>silinir</b>, hesap bakiyesi değişir.`)
    + satir(c.cari_unvan, `${ad[0].toLocaleUpperCase('tr') + ad.slice(1)} yeniden portföye döner.`);
  else if (c.durum === 'tahsilde') etki = satir(c.hesap_ad || 'Banka', `${ad[0].toLocaleUpperCase('tr') + ad.slice(1)} bankadan geri alınmış sayılır ve <b>portföye döner</b>. Cari ve banka bakiyesi değişmez.`);
  else etki = satir(c.cari_unvan, `${t} tutarındaki ${c.durum === 'karsiliksiz' ? 'karşılıksız' : 'iade'} kaydı <b>silinir</b>, <b>bakiyesi değişir</b>.`);
  return sirenliOnay({
    baslik: `${ad[0].toLocaleUpperCase('tr') + ad.slice(1)} işlemini geri al`,
    govde: `<p class="siren-ozet">${esc(c.no ? 'No ' + c.no + ' · ' : '')}${esc(c.banka || '')} · Vade ${tarih(c.vade)} · ${para(c.tutar)} · <b>${esc((CEK_DURUM[c.durum] || [''])[0])}</b></p>
      <div class="siren-etkiler"><small>Bu işlem şu hesapları değiştirir:</small>${etki}</div>`,
  });
}

/* --- Cari ekstresi --- */
const bakiyeYon = b => Math.abs(b) < 0.005 ? '' : (b > 0 ? ' (B)' : ' (A)');
function ekstreDetay(r) {
  const d = r.detay; if (!d) return '';
  if (r.kaynak === 'hareket') return [HAREKET_AD[d.tur], d.hesap_ad, d.belge_no ? 'Fatura ' + d.belge_no : '', d.aciklama].filter(Boolean).join(' · ');
  if (r.kaynak === 'cek') return [d.tur === 'cek' ? 'Çek' : 'Senet', d.no ? 'No ' + d.no : '', d.banka, 'Vade ' + tarih(d.vade), (CEK_DURUM[d.durum] || [''])[0]].filter(Boolean).join(' · ');
  return '';
}
function ekstreTablo(e, detay, sayfada) {
  const bak = b => sayfada ? bakiyeHtml(b) : para(Math.abs(b)) + bakiyeYon(b);
  const ek = sayfada ? '<td></td>' : '', yay = sayfada ? 5 : 4;  // ekranda en sağda "Git" sütunu
  let h = `<table class="ekstre"><thead><tr><th>Tarih</th><th>İşlem</th><th class="sag">Borç</th><th class="sag">Alacak</th><th class="sag">Bakiye</th>${sayfada ? '<th></th>' : ''}</tr></thead><tbody>`;
  if (e.bas) h += `<tr><td>${tarih(e.bas)}</td><td><i>Önceki dönemden devir</i></td><td></td><td></td><td class="sag">${bak(e.devir)}</td>${ek}</tr>`;
  for (const r of e.hareketler) {
    const git = r.kaynak === 'belge' ? `#/belge/${r.kaynak_id}` : r.kaynak === 'cek' ? `cek:${r.kaynak_id}` : `${r.kaynak}:${r.kaynak_id}`;
    h += `<tr${sayfada ? ` class="tik" data-git="${git}" title="Ayrıntıyı görmek için tıklayın"` : ''}><td>${tarih(r.tarih)}</td><td>${esc(r.aciklama)}${r.belge && r.belge.vade_tarihi ? ` <small class="soluk">· Vade ${tarih(r.belge.vade_tarihi)}</small>` : ''}</td>
      <td class="sag">${r.borc ? para(r.borc) : ''}</td><td class="sag">${r.alacak ? para(r.alacak) : ''}</td><td class="sag">${bak(r.bakiye)}</td>
      ${sayfada ? `<td class="sag"><button class="kucuk satir-git" title="İşleme git">Git</button></td>` : ''}</tr>`;
    if (!detay) continue;
    for (const k of r.kalemler || []) {
      h += `<tr class="alt"><td></td><td colspan="${yay}">↳ ${esc(k.aciklama)} — ${sayi(k.miktar)} ${esc(k.birim || '')} × ${para(k.birim_fiyat)}${k.kdv_dahil ? ' (KDV dahil)' : ''}${k.iskonto_orani ? ` · isk. %${sayi(k.iskonto_orani)}` : ''} · KDV %${sayi(k.kdv_orani)} = <b>${para(k.toplam)}</b></td></tr>`;
    }
    if (r.belge) h += `<tr class="alt"><td></td><td colspan="${yay}">Ara toplam ${para(r.belge.ara_toplam)} · KDV ${para(r.belge.kdv_toplam)} · Genel toplam <b>${para(r.belge.genel_toplam)}</b></td></tr>`;
    const dm = ekstreDetay(r);
    if (dm) h += `<tr class="alt"><td></td><td colspan="${yay}">↳ ${esc(dm)}</td></tr>`;
  }
  if (!e.hareketler.length) h += `<tr><td colspan="${yay + 1}" class="soluk">Bu dönemde hareket yok.</td></tr>`;
  return h + `</tbody><tfoot><tr><td></td><td>Dönem toplamı</td><td class="sag">${para(e.toplam_borc)}</td><td class="sag">${para(e.toplam_alacak)}</td><td class="sag">${bak(e.son_bakiye)}</td>${ek}</tr></tfoot></table>`;
}
const donemYazi = e => e.bas || e.bit ? `${e.bas ? tarih(e.bas) : 'Başlangıç'} – ${e.bit ? tarih(e.bit) : tarih(bugun())}` : 'Tüm hareketler';
function ekstreGovde(e, detay, a) {
  return firmaUst(a, detay ? 'Detaylı Cari Hesap Ekstresi' : 'Cari Hesap Ekstresi', [`Dönem: ${donemYazi(e)}`, `Düzenleme: ${tarih(bugun())}`])
    + cariKutu('SAYIN', e.cari) + ekstreTablo(e, detay, false)
    + `<div class="top"><div class="g"><span>${e.son_bakiye >= 0 ? 'BORÇ BAKİYENİZ' : 'ALACAK BAKİYENİZ'}</span><span>${para(Math.abs(e.son_bakiye))}</span></div></div>
    <div class="not"><small>(B): borç bakiyesi, (A): alacak bakiyesi. Kayıtlarımızla mutabık değilseniz lütfen bize bildiriniz.</small></div>
    ${ibanHtml(a)}`;
}
function ekstreMetni(e, detay, a) {
  const satir = r => `${tarih(r.tarih)} ${r.aciklama}: ${r.borc ? '+' + para(r.borc) : '-' + para(r.alacak)}`;
  const lst = [];
  for (const r of e.hareketler.slice(-40)) {
    lst.push(satir(r));
    if (detay) {
      for (const k of r.kalemler || []) lst.push(`   · ${k.aciklama}: ${sayi(k.miktar)} ${k.birim || ''} x ${para(k.birim_fiyat)} = ${para(k.toplam)}`);
      const dm = ekstreDetay(r); if (dm) lst.push(`   · ${dm}`);
    }
  }
  return [`Sayın ${e.cari.unvan},`, '', `${donemYazi(e)} dönemi hesap ekstreniz:`, e.bas ? `Devir: ${para(Math.abs(e.devir))}${bakiyeYon(e.devir)}` : '',
    ...lst, e.hareketler.length > 40 ? `(son 40 hareket gösterildi)` : '', '',
    `${e.son_bakiye >= 0 ? 'Borç bakiyeniz' : 'Alacak bakiyeniz'}: ${para(Math.abs(e.son_bakiye))}`,
    ibanMetin(a), '', imza(a)].join('\n').replace(/\n{3,}/g, '\n\n');
}
async function ekstreGonder(cariId, bas, bit, detay) {
  const [e, a] = await Promise.all([GET(`cariler/${cariId}/ekstre?bas=${bas || ''}&bit=${bit || ''}&detay=${detay ? 1 : 0}`), GET('ayarlar')]);
  gonderModal({
    baslik: `${detay ? 'Detaylı ekstre' : 'Ekstre'} — ${e.cari.unvan}`, konu: `Hesap ekstresi - ${a.firma_unvan || ''}`,
    metin: ekstreMetni(e, detay, a), eposta: e.cari.eposta, eposta2: e.cari.eposta2, telefon: e.cari.telefon,
    govde: () => ekstreGovde(e, detay, a),
    secenekler: { bas, bit, detay, yenile: (b2, s2, d2) => ekstreGonder(cariId, b2, s2, d2) },
  });
}

/* --- Mutabakat mektubu: "kayıtlarımıza göre bakiyeniz şu; mutabık mısınız?" --- */
async function mutabakatGonder(cariId) {
  const [c, a] = await Promise.all([GET('cariler/' + cariId), GET('ayarlar')]);
  const b = r2(c.bakiye), tarihi = tarih(bugun());
  const durum = Math.abs(b) < 0.01 ? 'bakiyesizdir (sıfır)' : b > 0 ? `<b>${para(b)} BORÇ</b> bakiyesi vermektedir (firmamıza borçlusunuz)` : `<b>${para(-b)} ALACAK</b> bakiyesi vermektedir (firmamızdan alacaklısınız)`;
  const govde = () => firmaUst(a, 'MUTABAKAT MEKTUBU', [`Tarih: <b>${tarihi}</b>`])
    + cariKutu('SAYIN', c, { yazdir_g_cari_detay: 1 })
    + `<p style="margin:18px 0 10px;line-height:1.7">Firmamız kayıtlarına göre <b>${tarihi}</b> tarihi itibarıyla cari hesabınız ${durum}.</p>
      <table><tbody><tr><th>Bakiye</th><td class="s" style="font-size:18px"><b>${para(Math.abs(b))}</b> ${Math.abs(b) < 0.01 ? '' : b > 0 ? '(Borç)' : '(Alacak)'}</td></tr>
        <tr><th>Yazıyla</th><td>${esc(yaziyla(Math.abs(b)))}</td></tr></tbody></table>
      <p style="margin:14px 0;line-height:1.7">Kayıtlarınızla karşılaştırarak mutabık olup olmadığınızı aşağıdaki bölümü doldurup imzalayarak
        <b>bir ay içinde</b> bize yazılı olarak bildirmenizi rica ederiz. Mutabık değilseniz lütfen hesap ekstrenizi de gönderiniz. Kanundan ve sözleşmeden doğan haklarımız saklıdır.</p>
      <div style="border:1px solid #999;border-radius:6px;padding:12px 16px;margin:14px 0;line-height:2">
        <b>CARİ FİRMA BEYANI</b><br>☐ Yukarıdaki bakiye ile <b>mutabıkız</b>.<br>
        ☐ <b>Mutabık değiliz.</b> Kayıtlarımıza göre bakiye: ................................................ TL (Borç / Alacak)</div>`
    + imzaKutusu(esc(a.firma_unvan || 'Firmamız'), 'Cari firma (kaşe / imza)');
  const metin = [`Sayın ${c.unvan},`, '', `Firmamız kayıtlarına göre ${tarihi} tarihi itibarıyla cari hesabınız `
    + (Math.abs(b) < 0.01 ? 'bakiyesizdir.' : b > 0 ? `${para(b)} BORÇ bakiyesi vermektedir.` : `${para(-b)} ALACAK bakiyesi vermektedir.`),
    'Kayıtlarınızla mutabık olup olmadığınızı bir ay içinde yazılı olarak bildirmenizi rica ederiz.', '', 'Saygılarımızla,', imza(a)].join('\n');
  gonderModal({ baslik: `Mutabakat mektubu — ${c.unvan}`, konu: `Mutabakat mektubu - ${a.firma_unvan || ''}`, metin, eposta: c.eposta, eposta2: c.eposta2, telefon: c.telefon, govde });
}

/* --- Tahsilat / ödeme makbuzu --- */
async function makbuzGonder(h, { kaydedildi } = {}) {
  if (!h.hesap_ad) {
    const hs = await GET('hesaplar');
    h = { ...h, hesap_ad: (hs.find(x => x.id === h.hesap_id) || {}).ad, hedef_hesap_ad: (hs.find(x => x.id === h.hedef_hesap_id) || {}).ad };
  }
  if (h.belge_id && !h.belge_no) h.belge_no = (await GET('belgeler/' + h.belge_id).catch(() => ({}))).no;
  const [a, c] = await Promise.all([GET('ayarlar'), h.cari_id ? GET('cariler/' + h.cari_id) : Promise.resolve(null)]);
  const ad = { tahsilat: 'Tahsilat Makbuzu', odeme: 'Ödeme Makbuzu', gelir: 'Gelir Fişi', gider: 'Gider Fişi', virman: 'Virman Fişi' }[h.tur] || 'Fiş';
  const yon = ['tahsilat', 'odeme'].includes(h.tur) ? h.tur : '';
  const govde = () => makbuzKagidi(a, { baslik: ad, no: String(h.id), gun: h.tarih, c, yon,
    satirlar: [yon ? [ODEME_AD[h.yontem] || 'Nakit', !h.yontem || h.yontem === 'nakit' ? '' : h.hesap_ad, h.tutar] : [HAREKET_AD[h.tur] || ad, [h.hesap_ad, h.hedef_hesap_ad].filter(Boolean).join(' → '), h.tutar]],
    bilgi: [h.belge_no && ['Fatura no', h.belge_no], h.kategori && ['Kategori', h.kategori], h.aciklama && ['Açıklama', h.aciklama]].filter(Boolean) });
  const metin = [c ? `Sayın ${c.unvan},` : '', '', h.tur === 'tahsilat' ? `${tarih(h.tarih)} tarihinde ${para(h.tutar)} tutarındaki ödemeniz alınmıştır. Teşekkür ederiz.`
    : `${tarih(h.tarih)} tarihinde ${para(h.tutar)} tutarında ödeme yapılmıştır.`, h.belge_no ? `Fatura: ${h.belge_no}` : '', h.aciklama ? `Açıklama: ${h.aciklama}` : '',
    c ? `Güncel ${c.bakiye >= 0 ? 'borç' : 'alacak'} bakiyeniz: ${para(Math.abs(c.bakiye))}` : '', '', imza(a)].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  gonderModal({ baslik: `${ad} #${h.id}`, konu: `${ad} - ${a.firma_unvan || ''}`, metin, eposta: c && c.eposta, eposta2: c && c.eposta2, telefon: c && c.telefon, govde, kaydedildi, bakiye: c });
}

/* Tahsilat / ödeme makbuzu kâğıdı. satirlar: [[ödeme şekli, ayrıntı, tutar]], bilgi: [[ad, değer]], yon: 'tahsilat' | 'odeme' | '' (gelir / gider / hesap virmanı fişi) */
function makbuzKagidi(a, { baslik, no, gun, c, yon, satirlar, bilgi = [], alt = '', cumle }) {
  const toplam = r2(satirlar.reduce((t, x) => t + x[2], 0)), renk = ys(a, 'renk') === 'siyah' ? '#1c2b4a' : RENKLER[ys(a, 'renk')];
  const detayVar = satirlar.some(x => x[1]);
  const soz = cumle || (yon === 'tahsilat' ? 'Aşağıda dökümü bulunan tutar, hesabınıza mahsuben <b>tarafımızca tahsil edilmiştir.</b>' : yon === 'odeme' ? 'Aşağıda dökümü bulunan tutar, hesabınıza mahsuben <b>tarafınıza ödenmiştir.</b>' : '');
  const logo = yg(a, 'logo') ? `<img src="${logoAdres(a)}" alt="">` : '';
  const firma = yg(a, 'firma') ? `<p>${[esc(a.firma_adres || '').replace(/\n/g, ' '), [a.firma_telefon, a.firma_telefon2].filter(Boolean).map(t => 'Tel: ' + esc(t)).join(' · '), [a.firma_eposta, a.firma_web].filter(Boolean).map(esc).join(' · '),
    a.firma_vergi_dairesi || a.firma_vergi_no ? `Vergi dairesi / no: ${esc([a.firma_vergi_dairesi, a.firma_vergi_no].filter(Boolean).join(' / '))}` : ''].filter(Boolean).join('<br>')}</p>` : '';
  return yazdirStil(a) + `<style>@page{size:A5 landscape;margin:7mm}@media print{.mk{zoom:${Math.max(.66, Math.min(.9, 490 / (515 + 25 * satirlar.length))).toFixed(2)}}}
    .mk{border:1.5px solid ${renk};outline:1px solid ${renk};outline-offset:2px;margin:3px;color:#1a1a1a;font-size:12px;line-height:1.35}
    .mk-ust{display:flex;justify-content:space-between;gap:18px;padding:10px 14px 8px;border-bottom:1.5px solid ${renk}}
    .mk-firma{display:flex;gap:11px;align-items:flex-start}.mk-firma img{height:50px;width:auto;max-width:120px;object-fit:contain;flex:none}.mk-firma h2{margin:0 0 1px;font-size:15.5px;color:${renk}}.mk-firma p{margin:0;font-size:10px;line-height:1.4;color:#444}
    .mk-no{flex:none;text-align:right}.mk-no h1{font-family:Georgia,"Times New Roman",serif;font-size:18px;letter-spacing:.05em;margin:0 0 5px;color:${renk};white-space:nowrap}
    .mk .mk-no table{width:auto;margin:0 0 0 auto;border-collapse:collapse}.mk-no td{border:1px solid #b9bfc9;padding:2px 8px;font-size:11px;text-align:left}.mk-no td:first-child{color:#555}
    .mk-ic{padding:9px 14px 10px}.mk small{font-size:9px;letter-spacing:.1em;color:#666;display:block}.mk-sayin b{font-size:14px}.mk-sayin p{margin:1px 0 0;font-size:10.5px;line-height:1.4;color:#333}
    .mk-soz{margin:7px 0 0;font-size:12px}
    .mk .mk-tablo{width:100%;border-collapse:collapse;margin-top:6px}.mk .mk-tablo th{background:none;color:${renk};border-top:1px solid ${renk};border-bottom:1px solid ${renk};font-size:10px;letter-spacing:.04em;text-transform:uppercase;padding:4px 6px}
    .mk .mk-tablo td{border-bottom:1px solid #d9dde3;padding:4px 6px;font-size:12px}.mk .mk-tablo th.s,.mk .mk-tablo td.s{text-align:right}
    .mk-toplam{display:flex;align-items:stretch;margin-top:8px;border:1.2px solid ${renk};break-inside:avoid}.mk-yazi{flex:1;padding:5px 10px}
    .mk-yazi b{font-family:Georgia,"Times New Roman",serif;font-style:italic;font-size:13px}.mk-tutar{flex:none;min-width:150px;padding:5px 12px;border-left:1.2px solid ${renk};text-align:right}.mk-tutar b{font-size:18px;color:${renk};white-space:nowrap}
    .mk .mk-bilgi{margin-top:6px;font-size:11px;color:#333}.mk-bilgi span{margin-right:16px}.mk-bilgi i{font-style:normal;color:#666}
    .mk-tesekkur{margin:9px 0 0;text-align:center;font-family:Georgia,"Times New Roman",serif;font-style:italic;font-size:13px;color:${renk}}
    .mk-imza{display:flex;justify-content:space-between;gap:40px;margin-top:10px;break-inside:avoid}.mk-imza>div{width:40%;text-align:center;font-size:11px}.mk-imza b{display:block;font-size:10px;letter-spacing:.1em;color:#555}.mk-imza span{display:block;min-height:15px}
    .mk-imza .mk-yer{height:50px;display:flex;align-items:center;justify-content:center}.mk-imza i{display:block;border-top:1px solid #333;padding-top:2px;font-style:normal;font-size:9.5px;color:#666}</style>
  <div class="mk"><div class="mk-ust"><div class="mk-firma">${logo}<div><h2>${esc(a.firma_unvan || '')}</h2>${firma}</div></div>
      <div class="mk-no"><h1>${esc(baslik.toLocaleUpperCase('tr'))}</h1><table><tbody>${no ? `<tr><td>Makbuz no</td><td><b>${esc(no)}</b></td></tr>` : ''}<tr><td>Tarih</td><td><b>${tarih(gun)}</b></td></tr></tbody></table></div></div>
    <div class="mk-ic">${c ? `<div class="mk-sayin"><small>SAYIN</small><b>${esc(c.unvan)}</b>${yg(a, 'cari_detay') ? `<p>${[c.adres && esc(c.adres).replace(/\n/g, ' '), c.telefon && 'Tel: ' + esc(c.telefon), (c.vergi_dairesi || c.vergi_no) && 'Vergi dairesi / no: ' + esc([c.vergi_dairesi, c.vergi_no].filter(Boolean).join(' / '))].filter(Boolean).join(' · ')}</p>` : ''}</div>` : ''}
      ${soz ? `<p class="mk-soz">${soz}</p>` : ''}
      <table class="mk-tablo"><thead><tr><th>${yon ? 'Ödeme şekli' : 'İşlem'}</th>${detayVar ? '<th>Ayrıntı</th>' : ''}<th class="s">Tutar</th></tr></thead><tbody>
        ${satirlar.map(([ad, ay, t]) => `<tr><td>${esc(ad)}</td>${detayVar ? `<td>${esc(ay || '')}</td>` : ''}<td class="s">${para(t)}</td></tr>`).join('')}</tbody></table>
      <div class="mk-toplam"><div class="mk-yazi"><small>YALNIZ</small><b>${esc(bonoYaziyla(toplam))}</b></div><div class="mk-tutar"><small>TOPLAM</small><b>${para(toplam)}</b></div></div>
      ${bilgi.length ? `<div class="mk-bilgi">${bilgi.map(([e, v]) => `<span><i>${esc(e)}:</i> ${esc(v)}</span>`).join('')}</div>` : ''}${alt}
      ${yon === 'tahsilat' ? '<p class="mk-tesekkur">Ödemeniz için teşekkür ederiz.</p>' : ''}
      <div class="mk-imza"><div><b>TESLİM EDEN</b><span>${yon === 'tahsilat' && c ? esc(c.unvan) : yon === 'odeme' ? esc(a.firma_unvan || '') : ''}</span><div class="mk-yer">${yon === 'odeme' ? imzaGorsel(a) : ''}</div><i>Ad Soyad · İmza</i></div>
        <div><b>TESLİM ALAN</b><span>${yon === 'odeme' && c ? esc(c.unvan) : yon === 'tahsilat' ? esc(a.firma_unvan || '') : ''}</span><div class="mk-yer">${yon === 'tahsilat' ? imzaGorsel(a) : ''}</div><i>Ad Soyad · İmza / Kaşe</i></div></div></div></div>`;
}
/* --- Çek / senet bordrosu --- */
async function cekGonder(k, { kaydedildi, islem } = {}) {
  const [a, c, hs] = await Promise.all([GET('ayarlar'), GET('cariler/' + k.cari_id), GET('hesaplar')]);
  const ciro = k.ciro_cari_id ? await GET('cariler/' + k.ciro_cari_id).catch(() => null) : null;
  const alinan = k.yon === 'alinan', ad = k.tur === 'senet' ? 'Senet' : 'Çek';
  const islemAd = { tahsil: `${ad} Tahsil Dekontu`, ode: `${ad} Ödeme Dekontu`, ciro: `${ad} Ciro Bordrosu`, karsiliksiz: `Karşılıksız ${ad} Dekontu`, iade: `${ad} İade Dekontu`, tahsile_gonder: `${ad} Tahsile Verme Bordrosu` }[islem];
  const baslik = islemAd || `${alinan ? 'Alınan' : 'Verilen'} ${ad} Bordrosu`;
  const hesap = (hs.find(h => h.id === k.hesap_id) || {}).ad;
  const satir = (e, d) => d ? `<tr><th>${e}</th><td>${d}</td></tr>` : '';
  const govde = () => !islem ? makbuzKagidi(a, { baslik: alinan ? `${ad} Tahsilat Makbuzu` : `${ad} Ödeme Makbuzu`, no: String(k.id), gun: k.tarih, c, yon: alinan ? 'tahsilat' : 'odeme',
      cumle: alinan ? `Aşağıda bilgileri yazılı ${ad.toLocaleLowerCase('tr')}, hesabınıza mahsuben <b>tarafımızca teslim alınmıştır.</b>` : `Aşağıda bilgileri yazılı ${ad.toLocaleLowerCase('tr')}, hesabınıza mahsuben <b>tarafınıza teslim edilmiştir.</b>`,
      satirlar: [[ad, [k.no && 'No ' + k.no, k.banka, 'Vade ' + tarih(k.vade)].filter(Boolean).join(' · '), k.tutar]],
      bilgi: [k.kesideci && ['Keşideci', k.kesideci], k.aciklama && ['Açıklama', k.aciklama]].filter(Boolean) })
    : firmaUst(a, baslik, [`No: <b>${esc(k.no || String(k.id))}</b>`, `Tarih: ${tarih(k.islem_tarihi || k.tarih)}`]) + A5
    + cariKutu(alinan ? 'ALINDIĞI CARİ' : 'VERİLDİĞİ CARİ', c)
    + `<table><tbody>${satir('Tür', ad)}${satir(`${ad} no`, esc(k.no || ''))}${satir('Banka / şube', esc(k.banka || ''))}
      ${satir('Vade', '<b>' + tarih(k.vade) + '</b>')}${satir('Tutar', `<b style="font-size:18px">${para(k.tutar)}</b>`)}
      ${satir('Durum', esc(k.durum === 'portfoyde' ? (alinan ? 'Portföyde' : 'Ödenecek') : (CEK_DURUM[k.durum] || [''])[0]))}
      ${k.durum === 'tahsilde' ? satir('Tahsile verilen banka', esc(hesap || '')) : ''}
      ${satir('Ciro edilen', esc(ciro ? ciro.unvan : ''))}${satir('Hesap', esc(hesap || ''))}${satir('Açıklama', esc(k.aciklama || ''))}</tbody></table>
      <div class="kutu" style="margin-top:60px"><div>Teslim eden<br><br>İmza</div><div style="text-align:right">Teslim alan<br><br>İmza</div></div>`;
  const ayrinti = [k.no && `No ${k.no}`, k.banka, `vade ${tarih(k.vade)}`].filter(Boolean).join(', ');
  const cumle = islem === 'tahsile_gonder' ? `${para(k.tutar)} tutarındaki ${ad.toLocaleLowerCase('tr')} (${ayrinti}) tahsil için bankaya verilmiştir.` : islem === 'ciro' ? `${para(k.tutar)} tutarındaki ${ad.toLocaleLowerCase('tr')} (${ayrinti}) ${ciro ? ciro.unvan + ' adına ' : ''}ciro edilmiştir.`
    : islem === 'karsiliksiz' ? `${para(k.tutar)} tutarındaki ${ad.toLocaleLowerCase('tr')} (${ayrinti}) karşılıksız çıkmıştır; tutar hesabınıza borç olarak yansıtılmıştır.`
    : islem === 'iade' ? `${para(k.tutar)} tutarındaki ${ad.toLocaleLowerCase('tr')} (${ayrinti}) iade edilmiştir.`
    : alinan ? `${tarih(k.tarih)} tarihinde ${para(k.tutar)} tutarındaki ${k.tur === 'senet' ? 'senediniz' : 'çekiniz'} (${ayrinti}) alınmıştır. Teşekkür ederiz.`
    : `${para(k.tutar)} tutarındaki ${ad.toLocaleLowerCase('tr')} (${ayrinti}) tarafınıza verilmiştir.`;
  const metin = [`Sayın ${c.unvan},`, '', cumle, '', `Güncel ${c.bakiye >= 0 ? 'borç' : 'alacak'} bakiyeniz: ${para(Math.abs(c.bakiye))}`, '', imza(a)].join('\n');
  gonderModal({ baslik: `${baslik} ${k.no || ''}`.trim(), konu: `${baslik} - ${a.firma_unvan || ''}`, metin, eposta: c.eposta, eposta2: c.eposta2, telefon: c.telefon, govde, kaydedildi, bakiye: c });  // yalnız belgenin gönderildiği carinin bakiyesi
}

/* --- Borç / alacak / virman dekontu --- */
async function fisGonder(f, { kaydedildi } = {}) {
  const [a, c] = await Promise.all([GET('ayarlar'), GET('cariler/' + f.cari_id)]);
  const h = f.hedef_cari_id ? await GET('cariler/' + f.hedef_cari_id).catch(() => null) : null;
  const baslik = { borc: 'Borç Dekontu', alacak: 'Alacak Dekontu', virman: 'Virman Dekontu' }[f.tur] || 'Dekont';
  const govde = () => firmaUst(a, baslik, [`No: <b>${f.id}</b>`, `Tarih: ${tarih(f.tarih)}`]) + A5
    + (f.tur === 'virman'
      ? `<div class="kutu"><div><small>HESABINDAN AKTARILAN</small><br><b>${esc(c.unvan)}</b></div><div style="text-align:right"><small>HESABINA AKTARILAN</small><br><b>${esc(h ? h.unvan : '')}</b></div></div>`
      : cariKutu('SAYIN', c))
    + `<table><tbody><tr><th>Tutar</th><td class="s" style="font-size:18px"><b>${para(f.tutar)}</b></td></tr><tr><th>Yalnız</th><td class="s"><i>${esc(bonoYaziyla(f.tutar))}</i></td></tr>
      ${f.aciklama ? `<tr><th>Açıklama</th><td>${esc(f.aciklama)}</td></tr>` : ''}</tbody></table>`;
  const cumle = f.tur === 'borc' ? `hesabınıza ${para(f.tutar)} borç kaydedilmiştir.` : f.tur === 'alacak' ? `hesabınıza ${para(f.tutar)} alacak kaydedilmiştir.`
    : `hesabınızdan ${para(f.tutar)} tutar ${h ? h.unvan + ' hesabına' : ''} aktarılmıştır.`;
  const metin = [`Sayın ${c.unvan},`, '', `${tarih(f.tarih)} tarihinde ${cumle}`, f.aciklama ? `Açıklama: ${f.aciklama}` : '',
    `Güncel ${c.bakiye >= 0 ? 'borç' : 'alacak'} bakiyeniz: ${para(Math.abs(c.bakiye))}`, '', imza(a)].join('\n').replace(/\n{3,}/g, '\n\n');
  gonderModal({ baslik: `${baslik} #${f.id}`, konu: `${baslik} - ${a.firma_unvan || ''}`, metin, eposta: c.eposta, eposta2: c.eposta2, telefon: c.telefon, govde, kaydedildi, bakiye: [c, h] });
}

/* --- Faturadan yapılan (birden çok şekilli) tahsilat / ödeme makbuzu --- */
async function tahsilatMakbuzuGonder(b, odemeler, { kaydedildi } = {}) {
  const [a, c] = await Promise.all([GET('ayarlar'), GET('cariler/' + b.cari_id)]);
  const satis = satisFaturaMi(b.tur), cariden = b.cariden, ad = satis ? 'Tahsilat Makbuzu' : 'Ödeme Makbuzu';
  const toplam = odemeler.reduce((t, o) => t + o.tutar, 0);
  const govde = () => makbuzKagidi(a, { baslik: ad, no: odemeler[0] ? String(odemeler[0].id) : '', gun: odemeler[0] ? odemeler[0].tarih : bugun(), c, yon: satis ? 'tahsilat' : 'odeme',
    satirlar: odemeler.map(o => [o.yontem_ad, [o.kaynak === 'hareket' && o.yontem === 'nakit' ? '' : o.hesap_ad, cariden ? '' : o.aciklama].filter(Boolean).join(' · '), o.tutar]),
    bilgi: [!cariden && ['Fatura no', b.no], !cariden && ['Fatura toplamı', para(b.genel_toplam)], !cariden && ['Faturadan kalan', para(b.kalan)], cariden && odemeler[0] && odemeler[0].aciklama && ['Açıklama', odemeler[0].aciklama]].filter(Boolean) });
  const metin = [`Sayın ${c.unvan},`, '', `${cariden ? '' : b.no + ' numaralı faturanız için '}${satis ? 'yaptığınız' : 'yapılan'} ${para(toplam)} tutarındaki ödeme ${satis ? 'alınmıştır' : 'gerçekleştirilmiştir'}:`,
    ...odemeler.map(o => `- ${o.yontem_ad}: ${para(o.tutar)}${o.aciklama && o.kaynak === 'cek' ? ' (' + o.aciklama + ')' : ''}`), '',
    cariden ? 'Teşekkür ederiz.' : b.kalan > 0.009 ? `Faturadan kalan: ${para(b.kalan)}` : 'Fatura tamamen kapanmıştır. Teşekkür ederiz.', '', imza(a)].join('\n');
  gonderModal({ baslik: cariden ? ad : `${ad} — ${b.no}`, konu: `${ad} - ${a.firma_unvan || ''}`, metin, eposta: c.eposta, eposta2: c.eposta2, telefon: c.telefon, govde, kaydedildi, bakiye: c });
}

/* --- Rapor / liste sayfaları: ekrandaki içeriği yazdır --- */
async function sayfaGonder(baslik, el, metinBasi = '') {
  const a = await GET('ayarlar');
  const kopya = el.cloneNode(true);
  $$('button, input, select, .arac, .sekmeler, .rk-ikon', kopya).forEach(x => x.remove());
  // Mesaj metni: başlıklar, özet kutuları ve tablo satırları okunur biçimde
  const temiz = x => x.textContent.replace(/\s+/g, ' ').trim();
  const satirlar = $$('h2, .ozet, tr', kopya).map(x => {
    if (x.matches('h2')) return '\n' + temiz(x).toLocaleUpperCase('tr');
    if (x.matches('.ozet')) return [...x.children].map(temiz).filter(Boolean).join(': ');
    return [...x.children].map(temiz).filter(Boolean).join(' | ');
  }).filter(Boolean);
  const metin = ((metinBasi ? metinBasi + '\n\n' : '') + baslik + '\n' + satirlar.join('\n')).replace(/\n{3,}/g, '\n\n').trim().slice(0, 3000) + '\n\n' + imza(a);
  gonderModal({ baslik, konu: `${baslik} - ${a.firma_unvan || ''}`, metin, govde: () => firmaUst(a, baslik, [`Tarih: ${tarih(bugun())}`]) + kopya.innerHTML });
}

/* --- Ortak gönderme penceresi --- */
function telefonDuzelt(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '9' + d;
  else if (d.length === 10 && d.startsWith('5')) d = '90' + d;
  return d;
}
function whatsappAc(tel) {
  const no = telefonDuzelt(tel);
  if (!/^\d{11,15}$/.test(no)) { bildir('Bu numara WhatsApp için eksik ya da hatalı. Düzenle\'den kontrol edin.', true); return; }
  window.open('https://wa.me/' + no, '_blank', 'noopener');
}
/* Cariye serbest e-posta: adres, konu, mesaj, dosya. Hesap ayarlı değilse Gmail'in yazma sayfası açılır. */
async function epostaYaz(c, adres) {
  const a = await GET('ayarlar'), hazir = a.smtp_hazir, adresler = [...new Set([adres, c.eposta, c.eposta2].filter(Boolean))], D = [];
  const m = modalAc({
    baslik: `Mail gönder · ${c.unvan}`, genis: true, sinif: 'eposta-yaz',
    govde: `<div class="ey-form"><div><label for="ey_kime">Kime</label><input id="ey_kime" value="${esc(adres)}" inputmode="email" autocomplete="off">
        ${adresler.length > 1 ? `<div class="mini-secim" style="margin-top:5px">${adresler.map(x => `<button type="button" class="kucuk" data-ey="${esc(x)}" data-ikonlu>${esc(x)}</button>`).join('')}</div>` : ''}</div>
      <div><label for="ey_konu">Konu</label><input id="ey_konu" autocomplete="off"></div>
      <div><label for="ey_metin">Mesaj</label><textarea id="ey_metin" rows="9">${esc(`Sayın ${c.unvan},\n\n\n\n${imza(a)}`)}</textarea></div>
      ${hazir ? `<div class="ey-ek"><button type="button" class="kucuk" id="ey_ekle" data-ikonlu>📎 Dosya ekle</button><input type="file" id="ey_dosya" multiple hidden><span id="ey_liste" class="soluk">resim, PDF, Excel… toplam en çok 18 MB</span></div>
        <small class="soluk">Gönderen: <b>${esc(a.smtp_kullanici)}</b></small>`
      : `<div class="bilgi">Programdan doğrudan göndermek için bir kez <a href="#/ayarlar" id="ey_ayar">Ayarlar → E-posta hesabı</a> doldurulmalı. Şimdilik <b>Gmail'de aç</b> ile yazdıklarınız Gmail'e taşınır; dosyayı orada eklersiniz.</div>`}</div>`,
    dugmeler: [{ metin: 'Vazgeç', tikla: k => k() },
      { metin: hazir ? 'Gönder' : "Gmail'de aç", sinif: 'ana', tikla: async (k, el) => {
        const dg = $('footer button:last-child', el); if (dg.disabled) return;
        const kime = $('#ey_kime', el).value.trim(), konu = $('#ey_konu', el).value.trim(), metin = $('#ey_metin', el).value;
        if (!/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(kime)) { bildir('Geçerli bir e-posta adresi yazın.', true); $('#ey_kime', el).focus(); return; }
        if (!hazir) { window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(kime)}&su=${encodeURIComponent(konu)}&body=${encodeURIComponent(metin)}`, '_blank', 'noopener'); k(); return; }
        if (!konu) { bildir('Konu yazın.', true); $('#ey_konu', el).focus(); return; }
        dg.disabled = true; bildir('Gönderiliyor…');
        try {
          const ekler = await Promise.all(D.map(async f => ({ ad: f.name, mime: f.type || '', veri: await dosyaOku(f) })));
          const r = await POST('eposta-yaz', { kime, konu, metin, ekler });
          k(); bildir(`E-posta gönderildi: ${r.kime}${r.ek ? ` (${r.ek} dosya)` : ''}`, false, 8000);
        } catch (e) { bildir(e.message, true); dg.disabled = false; }
      } }],
  });
  const el = m.arka;
  $$('[data-ey]', el).forEach(x => x.onclick = () => { $('#ey_kime', el).value = x.dataset.ey; });
  if ($('#ey_ayar', el)) $('#ey_ayar', el).onclick = () => m.kapat();
  if (hazir) {
    const ciz = () => {
      $('#ey_liste', el).innerHTML = D.length ? D.map((f, n) => `<span class="ye-cip" title="${esc(f.name)}">${esc(f.name)} <small>${boyutYaz(f.size)}</small><button type="button" data-eysil="${n}" title="Çıkar" data-ikonlu>✕</button></span>`).join('') : 'resim, PDF, Excel… toplam en çok 18 MB';
      $$('[data-eysil]', el).forEach(x => x.onclick = () => { D.splice(+x.dataset.eysil, 1); ciz(); });
    };
    $('#ey_ekle', el).onclick = () => $('#ey_dosya', el).click();
    $('#ey_dosya', el).onchange = e => {
      for (const f of e.target.files) { if (D.reduce((t, x) => t + x.size, f.size) > 18 * 1024 * 1024) bildir(`${f.name}: toplam 18 MB'ı geçiyor, eklenmedi.`, true); else D.push(f); }
      e.target.value = ''; ciz();
    };
  }
  setTimeout(() => $('#ey_konu', el).focus(), 60);
}
/* Programın her yerindeki "Yazdır / Gönder" düğmesi önce küçük menü açar: Yazdır (önizleme), WhatsApp, E-posta, PDF */
let SIRADAKI_ISLEM = null, YZ_GEC = false;
/* Yazdır / Gönder menüsünün renkli logoları */
const PDF_LOGO = '<svg class="yz-logo" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h9l5 5v15H6z" fill="#e5322d"/><path d="M15 2v5h5" fill="#f59a96"/><text x="13" y="17.5" text-anchor="middle" font-size="6.4" font-weight="800" fill="#fff" font-family="Arial">PDF</text></svg>';
const YZ_SECENEK = siparis => [['yazdir', `<span class="yz-ik yz-yazdir">${ikonSvg('yazdir')}</span>Yazdır (önizleme)`], ...(siparis ? [['teslim', `<span class="yz-ik yz-teslim">${ikonSvg('teslim')}</span>Teslim durumu yazdır`]] : []),
  ['wp', `<span class="yz-ik yz-wp">${ikonSvg('whatsapp')}</span>WhatsApp ile gönder`], ['ep', `<span class="yz-ik yz-ep">${ikonSvg('eposta')}</span>E-posta ile gönder`], ['pdf', `<span class="yz-ik yz-pdf">${PDF_LOGO}</span>PDF indir`]];
document.addEventListener('click', e => {
  const b = e.target.closest('button, a.btn');
  if (!b || YZ_GEC || b.id === 'yazdir' || b.closest('.acilir-menu, .cek-menu')) return;
  if (!/^Yazdır \/ Gönder|^Makbuz \/ Gönder/.test(b.textContent.trim())) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const calis = islem => { SIRADAKI_ISLEM = { islem, t: Date.now() }; YZ_GEC = true; try { b.click(); } finally { YZ_GEC = false; } };
  digerMenu(b, YZ_SECENEK(false).map(([k, h]) => [h, () => calis(k)]), 'yz-yuzer');
}, true);
function gonderModal(ayar) { return gonderModalAc(ayar).catch(e => bildir(e.message, true)); }
/* Çıktıya eklenen güncel bakiye kutusu (yalnız "Bakiyeli" seçilince) */
function bakiyeBlok(cariler) {
  return `<div style="margin-top:18px;border:1.5px solid #222;border-radius:6px;padding:8px 12px;display:flex;flex-direction:column;gap:3px">
    <small style="color:#555">GÜNCEL CARİ BAKİYE · ${tarih(bugun())}</small>
    ${cariler.map(c => `<div style="display:flex;justify-content:space-between;gap:20px"><span>${esc(c.unvan || '')}</span>
      <b>${para(Math.abs(c.bakiye || 0))} ${Math.abs(c.bakiye || 0) < 0.005 ? '' : c.bakiye > 0 ? 'borç' : 'alacak'}</b></div>`).join('')}</div>`;
}
/* Mesaj metni: bakiyesizde bakiye satırları çıkarılır, bakiyelide yoksa eklenir */
function bakiyeMetni(metin, cariler) {
  const satirlar = String(metin || '').split('\n').filter(x => !/bakiye/i.test(x));
  if (cariler.length) {
    const ek = cariler.map(c => `${cariler.length > 1 ? c.unvan + ' ' : 'Güncel '}${c.bakiye >= 0 ? 'borç' : 'alacak'} bakiye${cariler.length > 1 ? 'si' : 'niz'}: ${para(Math.abs(c.bakiye || 0))}`);
    const yer = satirlar.findIndex((x, n) => n > 1 && x.trim() === '');
    satirlar.splice(yer > 0 ? yer : satirlar.length, 0, '', ...ek);
  }
  return satirlar.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/* Yazdır penceresinde "E-posta gönder" / "WhatsApp gönder": ilgili alan açılır (tekrar basınca kapanır) */
function gonderModu(el, mod) {
  const g = $('#g_gonder', el), acik = !g.hidden && g.classList.contains('mod-' + mod);
  g.hidden = acik; g.classList.remove('mod-ep', 'mod-wp'); if (acik) return;
  g.classList.add('mod-' + mod);
  setTimeout(() => { g.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); $(mod === 'ep' ? '#g_eposta' : '#g_tel', el).focus(); }, 60);
}
/* PDF'e çevrilecek tam HTML belgesi (yazdırma penceresiyle aynı görünüm) */
function pdfBelgesi(baslik, govde) {
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(baslik)}</title><style>${YAZDIR_CSS}</style></head><body>${govde}</body></html>`;
}
/* Ekranda kâğıt gibi görünen önizleme (yazdırırken aynı belge basılır) */
const ONIZLEME_CSS = '@media screen{html{background:#dfe4ea}body{background:#fff;max-width:760px;margin:18px auto;padding:34px 38px;box-shadow:0 6px 24px rgba(0,0,0,.18);border-radius:2px}}';
function onizlemeBelgesi(baslik, govde) {
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(baslik)}</title><style>${YAZDIR_CSS}${ONIZLEME_CSS}</style></head><body>${govde}</body></html>`;
}

/* Yazdır / Gönder: önce belgenin PDF görünümü gelir; altta Yazdır, PDF indir; e-posta ve WhatsApp açılır bölümde.
   formatlar: [{k, ad, govde(), metin(), baslik}] — belgelerde şablon seçimi (fatura, teslim fişi, irsaliye, proforma) */
async function gonderModalAc({ baslik, konu, metin, eposta, eposta2, telefon, govde, secenekler, kaydedildi, formatlar, secili, bakiye, aciklama, islem }) {
  if (!islem && SIRADAKI_ISLEM && Date.now() - SIRADAKI_ISLEM.t < 20000) islem = SIRADAKI_ISLEM.islem;
  SIRADAKI_ISLEM = null;
  const a = await GET('ayarlar');
  const s = secenekler;
  let aktif = formatlar ? (formatlar.find(f => f.k === secili) || formatlar[0]) : null;
  // Cari bakiyesi çıktıda yalnız istenirse görünür; pencere her açıldığında "Bakiyesiz" seçili gelir
  let bakiyeli = false;
  const bakiyeler = bakiye ? (Array.isArray(bakiye) ? bakiye : [bakiye]).filter(Boolean) : [];
  const gBaslik = () => aktif ? aktif.baslik : baslik;
  const gGovde = () => (aktif ? aktif.govde() : govde()) + (bakiyeli && bakiyeler.length ? bakiyeBlok(bakiyeler) : '');
  const hamMetin = () => aktif && aktif.metin ? aktif.metin() : metin;
  const gMetin = () => bakiyeMetni(hamMetin(), bakiyeli ? bakiyeler : []);
  const ust = (kaydedildi ? `<div class="kaydedildi">${ikonSvg('onay')}<div><b>Kaydedildi.</b> Belge aşağıda; yazdırabilir, PDF olarak indirebilir ya da gönderebilirsiniz.</div></div>` : '')
    + (s ? `<div class="g-secenek">
        <label>Başlangıç <input type="date" id="g_bas" value="${esc(s.bas || '')}"></label>
        <label>Bitiş <input type="date" id="g_bit" value="${esc(s.bit || '')}"></label>
        ${s.detaysiz ? '' : `<label class="onay"><input type="radio" name="g_tur" value="0" ${!s.detay ? 'checked' : ''}> Normal ekstre</label>
        <label class="onay"><input type="radio" name="g_tur" value="1" ${s.detay ? 'checked' : ''}> Detaylı ekstre</label>`}</div>` : '')
    + (bakiyeler.length ? `<div class="g-sablon g-bakiye"><span>Cari bakiyesi:</span><button class="kucuk secili" data-bak="0" data-ikonlu>Bakiyesiz</button>
        <button class="kucuk" data-bak="1" data-ikonlu>Bakiyeli</button><small class="soluk">Bakiyeli seçilirse çıktının altına ve mesaja güncel bakiye eklenir.</small></div>` : '')
    + (aciklama ? `<div class="g-sablon g-bakiye"><span>Ürün açıklaması:</span><button class="kucuk ${aciklama.deger ? '' : 'secili'}" data-ack="0">Gösterme</button>
        <button class="kucuk ${aciklama.deger ? 'secili' : ''}" data-ack="1">Göster</button><small class="soluk">Göster seçilirse ürün adının yanında küçük yazıyla çıkar.</small></div>` : '')
    + (formatlar && formatlar.length > 1 ? `<div class="g-sablon"><span>Yazdırma şablonu:</span>${formatlar.map(f =>
      `<button class="kucuk ${f === aktif ? 'secili' : ''}" data-sablon="${f.k}">${esc(f.ad)}</button>`).join('')}</div>` : '');
  const smtpBilgi = a.smtp_hazir
    ? `E-posta <b>${esc(a.smtp_kullanici)}</b> hesabından PDF ekli gider.`
    : `PDF'li e-posta için <a href="#/ayarlar" id="g_ayar">Ayarlar → E-posta hesabı</a> bölümünü bir kez doldurun.`;
  const pdfAl = yol => POST(yol, { baslik: gBaslik(), html: pdfBelgesi(gBaslik(), gGovde()) });
  const indir = adres => { const l = document.createElement('a'); l.href = adres; l.download = ''; document.body.appendChild(l); l.click(); l.remove(); };
  const mesgul = async (btn, yazi, fn) => {
    const eski = btn.innerHTML; btn.disabled = true; btn.textContent = yazi;  // ikon da geri gelsin diye innerHTML saklanır
    try { return await fn(); } catch (e) { bildir(e.message, true); } finally { btn.disabled = false; btn.innerHTML = eski; }
  };
  const m = modalAc({
    baslik: 'Yazdır / Gönder: ' + baslik, genis: 'cok',
    govde: ust + `<iframe class="onizleme-cerceve" id="g_onizleme" title="Belge önizlemesi"></iframe>
      <div class="gonder-alani" id="g_gonder" hidden>
        <h3 class="g-baslik g-ep">${uygIkon('eposta', 'mavi', true)} E-posta ile gönder</h3>
        <h3 class="g-baslik g-wp">${uygIkon('whatsapp', 'yesil', true)} WhatsApp ile gönder</h3>
        <div class="alanlar" style="margin-top:10px">
          <div class="tam g-ep"><label>E-posta adresi</label><input id="g_eposta" value="${esc(eposta || eposta2 || '')}" list="g_eposta_l" placeholder="ornek@firma.com"><datalist id="g_eposta_l">${[eposta, eposta2].filter(Boolean).map(x => `<option value="${esc(x)}">`).join('')}</datalist>
            ${eposta && eposta2 ? `<div class="mini-secim" style="margin-top:5px">${[eposta, eposta2].map(x => `<button type="button" class="kucuk" data-ep-sec="${esc(x)}" data-ikonlu>${esc(x)}</button>`).join('')}</div>` : ''}</div>
          <div class="tam g-wp"><label>WhatsApp telefonu</label><input id="g_tel" value="${esc(telefon || '')}" placeholder="05xx xxx xx xx"></div>
          <div class="tam g-wp"><label>Ne gönderilsin?</label><div class="g-sablon g-wp-tur"><button type="button" class="kucuk ${localStorage.getItem('wp_tur') === 'pdf' ? '' : 'secili'}" data-wptur="resim">🖼 Resim (önizlemedeki gibi)</button><button type="button" class="kucuk ${localStorage.getItem('wp_tur') === 'pdf' ? 'secili' : ''}" data-wptur="pdf">📄 PDF dosyası</button></div></div>
          <div class="tam"><label>Mesaj</label><textarea id="g_metin" style="min-height:120px;font-family:inherit">${esc(gMetin())}</textarea></div></div>
        <div class="g-gonder-dugmeler">
          <button class="g-wp g-wp-dugme" id="g_wp" data-ikonlu>${ikonSvg('whatsapp')} WhatsApp'ta gönder</button>
          ${a.smtp_hazir ? `<button class="g-ep g-ep-dugme" id="g_ep" data-ikonlu>${ikonSvg('eposta')} E-postayı gönder (PDF ekli)</button>` : `<button class="g-ep g-ep-dugme" id="g_gmail" data-ikonlu>${ikonSvg('eposta')} Gmail'de aç (PDF eklenmez)</button>`}
          <small class="soluk g-ep">${smtpBilgi}</small>
          <small class="soluk g-wp">Resim ya da PDF panoya kopyalanır; WhatsApp sohbetine <b>Ctrl+V</b> ile yapıştırıp gönderin.</small></div>
      </div>`,
    dugmeler: [
      { metin: 'Kapat', tikla: k => k() },
      { metin: 'PDF indir', tikla: (k, el) => mesgul($$('footer button', el)[1], 'Hazırlanıyor…', async () => {
        const r = await pdfAl('pdf'); indir(r.adres); bildir('PDF indirildi: ' + r.ad);
      }) },
      { metin: 'E-posta gönder', tikla: (k, el) => gonderModu(el, 'ep') },
      { metin: 'WhatsApp gönder', tikla: (k, el) => gonderModu(el, 'wp') },
      { metin: 'Yazdır', sinif: 'ana', tikla: () => yazdirAc(gBaslik(), gGovde()) },  // ayrı sekmede açılır; program arkada açık kalır (Taner 26.11)
    ],
  });
  ikonluAlt(m, [['gri', 'kapat'], ['kirmizi', 'indir'], ['mavi', 'eposta'], ['yesil', 'whatsapp'], ['lacivert', 'yazdir']]);
  const el = m.arka, cerceve = $('#g_onizleme', el);
  const ciz = () => { cerceve.srcdoc = onizlemeBelgesi(gBaslik(), gGovde()); };
  ciz();
  if (islem) el.classList.add('gm-' + islem);  // menüden açıldı: yalnız seçilen iş görünür
  if (islem === 'yazdir') $('header span', el).textContent = 'Yazdır: ' + baslik;
  if (islem === 'wp' || islem === 'ep') setTimeout(() => gonderModu(el, islem), 150);
  if (islem === 'pdf') pdfAl('pdf').then(r => { indir(r.adres); bildir('PDF indirildi: ' + r.ad); m.kapat(); }).catch(e => bildir(e.message, true));
  $$('[data-sablon]', el).forEach(btn => btn.onclick = () => {
    aktif = formatlar.find(f => f.k === btn.dataset.sablon);
    $$('[data-sablon]', el).forEach(x => x.classList.toggle('secili', x === btn));
    if (aktif.metin) $('#g_metin', el).value = gMetin();
    ciz();
  });
  $$('[data-ack]', el).forEach(btn => btn.onclick = () => {
    aciklama.ayarla(btn.dataset.ack === '1');
    $$('[data-ack]', el).forEach(x => x.classList.toggle('secili', x === btn));
    ciz();
  });
  $$('[data-bak]', el).forEach(btn => btn.onclick = () => {
    bakiyeli = btn.dataset.bak === '1';
    $$('[data-bak]', el).forEach(x => x.classList.toggle('secili', x === btn));
    $('#g_metin', el).value = gMetin();
    ciz();
  });
  $('#g_wp', el).onclick = e => {
    const w = window.open('about:blank', '_blank');  // pencere hemen açılır ki tarayıcı engellemesin
    mesgul(e.currentTarget, 'Hazırlanıyor…', async () => {
      const resim = localStorage.getItem('wp_tur') !== 'pdf';
      const r = await POST('whatsapp-hazirla', { baslik: gBaslik(), html: pdfBelgesi(gBaslik(), gGovde()), resim });
      const adres = `https://wa.me/${telefonDuzelt($('#g_tel', el).value)}?text=${encodeURIComponent($('#g_metin', el).value)}`;
      if (w) w.location.href = adres; else window.open(adres, '_blank');
      if (r.panoda) bildir(r.resim ? 'Belgenin resmi panoya kopyalandı. WhatsApp sohbetinde Ctrl+V basıp gönderin.' : 'PDF panoya kopyalandı. WhatsApp sohbetinde Ctrl+V basıp gönderin.', false, 12000);
      else { indir(r.adres); bildir('PDF panoya kopyalanamadı, indirildi. WhatsApp\'ta ataş simgesiyle ekleyin.', true); }
    }).then(() => {}, () => { if (w) w.close(); });
  };
  if ($('#g_ep', el)) $('#g_ep', el).onclick = e => mesgul(e.currentTarget, 'Gönderiliyor…', async () => {
    const kime = $('#g_eposta', el).value.trim();
    if (!kime) { bildir('E-posta adresi yazın.', true); $('#g_eposta', el).focus(); return; }
    const r = await POST('eposta-gonder', { kime, konu: konu || gBaslik(), metin: $('#g_metin', el).value, baslik: gBaslik(), html: pdfBelgesi(gBaslik(), gGovde()) });
    bildir(`E-posta gönderildi: ${r.kime} (${r.ad})`, false, 8000);
  });
  $$('[data-ep-sec]', el).forEach(x => x.onclick = () => { $('#g_eposta', el).value = x.dataset.epSec; });
  $$('[data-wptur]', el).forEach(x => x.onclick = () => { localStorage.setItem('wp_tur', x.dataset.wptur); $$('[data-wptur]', el).forEach(y => y.classList.toggle('secili', y === x)); });
  if ($('#g_gmail', el)) $('#g_gmail', el).onclick = () => window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent($('#g_eposta', el).value)}&su=${encodeURIComponent(konu || gBaslik())}&body=${encodeURIComponent($('#g_metin', el).value)}`, '_blank');
  const ayarLink = $('#g_ayar', el); if (ayarLink) ayarLink.addEventListener('click', () => m.kapat());
  if (s) {
    const degisti = () => { m.kapat(); s.yenile($('#g_bas', el).value, $('#g_bit', el).value, ($('input[name=g_tur]:checked', el) || {}).value === '1'); };
    ['#g_bas', '#g_bit'].forEach(x => $(x, el).addEventListener('change', degisti));
    $$('input[name=g_tur]', el).forEach(x => x.addEventListener('change', degisti));
  }
}

/* --- Borç / alacak fişi ve cari virman --- */
const FIS_AD = { borc: 'Borç fişi', alacak: 'Alacak fişi', virman: 'Cari virman' };
async function cariFisFormu(tur, on = {}) {
  const cariler = await cariListesi();
  tur = on.tur || tur;
  const d = { tarih: bugun(), ...on };
  let alanlar, bilgi, buCari;
  if (tur === 'virman') {
    // Pencere tek cariden bakar: bu cari borçlansın / alacaklansın + diğer cari. Kayıtta cari_id = alacaklanan, hedef_cari_id = borçlanan.
    const sayfada = +(/^#\/cari\/(\d+)/.exec(location.hash) || [])[1];
    buCari = on.id && sayfada === on.hedef_cari_id ? on.hedef_cari_id : on.cari_id;
    d.yon = !on.id ? '' : buCari === on.hedef_cari_id ? 'borc' : 'alacak';
    d.diger_cari_id = !on.id ? '' : d.yon === 'borc' ? on.cari_id : on.hedef_cari_id;
    if (!on.id) d.vade = bugun();
    alanlar = [
      { ad: 'yon', etiket: 'İşlem tipi', tip: 'select', secenekler: [['borc', 'Bu cari borçlansın'], ['alacak', 'Bu cari alacaklansın']], zorunlu: true, bosSecenek: 'Seçin…', tam: true },
      { ad: 'tarih', etiket: 'İşlem tarihi', tip: 'date', zorunlu: true }, { ad: 'vade', etiket: 'Vade tarihi', tip: 'date' },
      { ad: 'diger_cari_id', etiket: 'Diğer cari', tip: 'select', secenekler: cariSecenek(cariler.filter(c => c.id !== buCari && (c.unvan !== PERAKENDE_CARI || c.id === d.diger_cari_id))), zorunlu: true, bosSecenek: 'Seçin…', tam: true },
      { ad: 'tutar', etiket: 'Tutar (₺)', tip: 'para', zorunlu: true, tam: true },
      { ad: 'aciklama', etiket: 'Açıklama', tip: 'textarea', tam: true }];
  } else {
    bilgi = '<b>Borç fişi</b> carinin borcunu artırır (ör. açılış bakiyesi, fatura dışı borçlandırma). <b>Alacak fişi</b> carinin borcunu azaltır ya da bizim ona borcumuzu artırır.';
    alanlar = [
      { ad: 'tur', etiket: 'Fiş türü', tip: 'select', secenekler: [['borc', 'Borç fişi (cari borçlanır)'], ['alacak', 'Alacak fişi (cari alacaklanır)']] },
      { ad: 'cari_id', etiket: 'Cari', tip: 'select', secenekler: cariSecenek(cariler), zorunlu: true, bosSecenek: 'Seçin…' },
      { ad: 'tutar', etiket: 'Tutar (₺)', tip: 'para', zorunlu: true }, { ad: 'tarih', etiket: 'Tarih', tip: 'date', zorunlu: true },
      { ad: 'aciklama', etiket: 'Açıklama', tam: true, ipucu: 'Örn: Açılış bakiyesi, fiyat farkı, yuvarlama' }];
    d.tur = tur;
  }
  const sonuc = await formModal({
    baslik: (on.id ? 'Düzenle: ' : '') + (tur === 'virman' ? 'Cari virman' : 'Borç / Alacak fişi'), bilgi, alanlar, degerler: d, sinif: 'kagit-modal ' + (tur === 'virman' ? 'km-virman' : 'km-fis'),
    kaydet: v => {
      if (tur === 'virman') {
        const borc = v.yon === 'borc';
        v = { tur: 'virman', cari_id: borc ? +v.diger_cari_id : buCari, hedef_cari_id: borc ? buCari : +v.diger_cari_id, tutar: v.tutar, tarih: v.tarih, vade: v.vade || null, aciklama: v.aciklama || '' };
      }
      return on.id ? PUT('cari_fisler/' + on.id, v) : POST('cari_fisler', v);
    },
    hazirla: tur !== 'virman' ? null : el => {
      // Seçimin altında tek satır: diğer cariye ne olacağı
      const tip = $('[name="yon"]', el), not = document.createElement('small'); not.className = 'virman-not'; tip.parentNode.appendChild(not);
      const ciz = () => { not.textContent = { borc: 'Seçilen diğer cari alacaklanacak.', alacak: 'Seçilen diğer cari borçlanacak.' }[tip.value] || ''; };
      tip.addEventListener('change', ciz); ciz();
    },
    iptal: on.id ? neden => DEL(`cari_fisler/${on.id}?neden=${encodeURIComponent(neden)}`) : null,
    ekDugmeler: on.id ? [{ metin: 'Yazdır / Gönder', tikla: () => fisGonder(on) }, { metin: '📎 Evraklar', tikla: () => evrakPenceresi('fis', on.id, 'Fiş') }] : [],
  });
  if (sonuc && sonuc.id) fisKayitPenceresi(sonuc, buCari);
  return sonuc;
}

/* --- Silinenler arşivi --- */
const KAYNAK_AD = { belge: 'Belge', hareket: 'Para hareketi', cari_fis: 'Cari fiş', cek: 'Çek / senet' };
const kayitAdi = s => s.kaynak === 'belge' ? TUR_AD[s.kayit_tur] : s.kaynak === 'hareket' ? HAREKET_AD[s.kayit_tur] : s.kaynak === 'cari_fis' ? FIS_AD[s.kayit_tur] : (s.kayit_tur === 'senet' ? 'Senet' : 'Çek');
async function sayfaSilinenler(q = {}) {
  const liste = await GET('silinenler' + (q.k ? '?kaynak=' + q.k : ''));
  icerik().innerHTML = `<div class="ust"><h1>Silinenler</h1></div>
    <p class="soluk" style="margin-top:-8px">Sildiğiniz faturalar ve fişler burada saklanır. Açıp yazdırabilir veya geri alabilirsiniz.</p>
    ${renkSekme([['', 'Tümü', 'lacivert', 'arsiv'], ['belge', 'Belge', 'mavi', 'fatura'], ['hareket', 'Para hareketi', 'yesil', 'tahsilat'], ['cari_fis', 'Cari fiş', 'mor', 'fis'], ['cek', 'Çek / senet', 'turuncu', 'cek']], q.k || '', k => '#/silinenler' + (k ? '?k=' + k : ''))}
    ${tablo([
      { b: 'Silinme zamanı', d: s => zaman(s.zaman) },
      { b: 'Tür', d: s => esc(kayitAdi(s) || s.kaynak) },
      { b: 'No', d: s => `<b>${esc(s.no || '')}</b>` },
      { b: 'Cari', d: s => esc(s.cari_unvan || '') },
      { b: 'Belge tarihi', d: s => tarih(s.tarih) },
      { b: 'Tutar', s: 'sag', d: s => s.tutar != null ? para(s.tutar) : '' },
      { b: 'Neden', d: s => `<small>${esc(s.neden || '')}</small>` },
    ], liste, { bos: 'Arşiv boş.', link: s => 'S' + s.id }).replace(/data-href="S(\d+)"/g, 'data-sid="$1"')}`;
  $$('tr[data-sid]').forEach(tr => tr.addEventListener('click', () => silinenGoster(+tr.dataset.sid)));
}
async function silinenGoster(sid) {
  const [s, a] = await Promise.all([GET('silinenler/' + sid), GET('ayarlar')]);
  const v = s.veri, ad = kayitAdi(s);
  const cevrildi = s.islem === 'cevirme', damgaMetni = `${cevrildi ? 'FATURAYA ÇEVRİLDİ' : 'SİLİNDİ'} · ${zaman(s.zaman)}`;
  let govde;
  if (s.kaynak === 'belge') govde = belgeGovde(v, a, damgaMetni);
  else {
    const satir = (k, d) => d ? `<tr><th>${k}</th><td>${d}</td></tr>` : '';
    govde = firmaUst(a, ad, [v.no ? `No: ${esc(v.no)}` : '', `Tarih: ${tarih(v.tarih)}`]) + damga(damgaMetni) + `<table><tbody>
      ${satir('Cari', esc(v.cari_unvan || ''))}${satir('Aktarılan cari', esc(v.hedef_cari_unvan || ''))}${satir('Hesap', esc(v.hesap_ad || ''))}
      ${satir('Tutar', '<b>' + para(v.tutar) + '</b>')}${satir('Kategori', esc(v.kategori || ''))}${satir('Vade', tarih(v.vade))}${satir('Banka', esc(v.banka || ''))}
      ${satir('Açıklama', esc(v.aciklama || ''))}</tbody></table>`;
  }
  govde += s.neden ? `<div class="not"><b>${cevrildi ? 'Açıklama' : 'Silme nedeni'}:</b> ${esc(s.neden)}</div>` : '';
  modalAc({
    baslik: `${ad} ${s.no || ''} — ${cevrildi ? 'faturaya çevrildi' : 'silindi'}`, genis: true,
    govde: `<div class="onizleme">${govde}</div>`,
    dugmeler: [
      { metin: 'Kapat', tikla: k => k() },
      { metin: 'Yazdır', tikla: () => yazdirAc(`${ad} ${s.no || ''} (silindi)`, govde) },
      ...(s.islem === 'cevirme' ? [{ metin: 'Faturaya git', sinif: 'ana', tikla: k => { k(); location.hash = '#/belge/' + v.cevrilen_id; } }] : [{ metin: 'Geri al', sinif: 'ana', tikla: async k => {
        if (!(await eminMisin('Bu kayıt geri alınıp tekrar hesaplara işlensin mi?', { evet: 'Evet, geri al', kod: true, baslik: 'Geri alma onayı' }))) return;
        try {
          const r = await POST(`silinenler/${sid}/geri-al`);
          k(); bildir(r.not || 'Kayıt geri alındı.');
          if (r.kaynak === 'belge') location.hash = '#/belge/' + r.id; else yenile();
        } catch (e) { bildir(e.message, true); }
      } }]),
    ],
  });
}

/* --- Yedek: dış klasör, şifreli e-posta, geri yükleme --- */
const yedekZaman = s => !s ? 'yok' : `${String(s).slice(0, 10) === bugun() ? 'bugün' : String(s).slice(0, 10) === gunEkle(bugun(), -1) ? 'dün' : tarih(s)} ${String(s).slice(11, 16)}`;
async function yedekKarti() {
  const k = $('#yd'); if (!k) return;
  const [y, on, a] = await Promise.all([GET('yedek/durum'), GET('yedek/oneriler').catch(() => []), GET('ayarlar')]);
  if (!document.contains(k)) return;
  const satir = (durum, ad, yazi) => `<div class="yd-satir yd-${durum}"><b>${durum === 'iyi' ? '✓' : durum === 'kotu' ? '⚠' : '–'} ${ad}</b><span>${yazi}</span></div>`;
  k.innerHTML = `${satir(y.ic ? 'iyi' : 'yok', 'Program klasörü', y.ic ? `${yedekZaman(y.ic)} · 2 saatte bir kendiliğinden` : 'henüz yok')}
    ${satir(y.klasor ? (y.klasor_hata ? 'kotu' : 'iyi') : 'yok', 'Dış klasör', y.klasor ? `${esc(y.klasor)} · son: ${yedekZaman(y.klasor_son)}${y.klasor_hata ? `<br><span class="negatif">${esc(y.klasor_hata)}</span>` : ''}${y.ayni_disk ? '<br><span class="rf-sari">Bu klasör programla aynı diskte. Disk bozulursa yedek de gider; USB ya da bulut klasörü seçin.</span>' : ''}` : 'seçilmedi')}
    ${satir(y.ep_acik ? (y.ep_hata ? 'kotu' : 'iyi') : 'yok', 'E-posta (şifreli)', y.ep_acik ? `${esc(y.ep_adres)} · son: ${yedekZaman(y.ep_son)}${y.ep_hata ? `<br><span class="negatif">${esc(y.ep_hata)}</span>` : ''}` : 'kapalı')}
    <h3 class="yd-bas">1. Dış klasör <small class="soluk">her gün bir yedek, son 30 gün</small></h3>
    <div class="yd-form"><input id="yd_klasor" value="${esc(y.klasor)}" placeholder="USB, OneDrive ya da Google Drive klasörü" aria-label="Yedek klasörü"><button type="button" id="yd_sec">Klasör seç</button><button type="button" class="ana" id="yd_kaydet">Kaydet ve yedekle</button>${y.klasor ? '<button type="button" id="yd_kapat">Kapat</button>' : ''}</div>
    ${on.length ? `<div class="mini-secim yd-oneri">${on.map(x => `<button type="button" class="kucuk" data-yd="${esc(x.yol)}" data-ikonlu>${esc(x.ad)}</button>`).join('')}</div>` : ''}
    <h3 class="yd-bas">2. Şifreli e-posta <small class="soluk">her gün kendi adresinize</small></h3>
    ${a.smtp_hazir ? `<div class="yd-form"><input id="yd_adres" value="${esc(y.ep_adres || a.smtp_kullanici || '')}" inputmode="email" placeholder="E-posta adresiniz" aria-label="E-posta"><input id="yd_p1" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="${y.parola_var ? 'Yedek parolası (değişmeyecekse boş)' : 'Yedek parolası (en az 8)'}" aria-label="Yedek parolası"><input id="yd_p2" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="Parola tekrar" aria-label="Parola tekrar"><button type="button" class="ana" id="yd_ep">${y.ep_acik ? 'Kaydet' : 'Aç'}</button>${y.ep_acik ? '<button type="button" id="yd_epk">Kapat</button>' : ''}</div>
      <small class="soluk"><b>Parolayı unutmayın:</b> unutulursa e-postadaki yedek hiçbir şekilde açılamaz. Parola saklanmaz.</small>`
    : '<p class="soluk" style="margin:0">Önce yukarıdaki <b>E-posta hesabı</b> bölümünü doldurun.</p>'}
    <div class="islemler yd-alt" style="justify-content:flex-start"><button id="yd_simdi" ${y.kurulu ? '' : 'disabled'}>Şimdi yedekle</button><a class="btn" href="/api/yedek">Yedeği indir</a><button id="yd_geri">Yedekten geri yükle</button></div>
    <small class="soluk">Yedekte bütün kayıtlar ve evraklar olur. E-posta hesabınızın şifresi yedeğe yazılmaz. İndirilen ve klasördeki yedek şifresizdir; güvendiğiniz yere koyun.</small>`;
  const is = async (b, yazi, fn) => { const eski = b.textContent; b.disabled = true; b.textContent = yazi; try { await fn(); } catch (e) { bildir(e.message, true); } if (document.contains(b)) { b.disabled = false; b.textContent = eski; } };
  $$('[data-yd]', k).forEach(x => x.onclick = () => { $('#yd_klasor').value = x.dataset.yd; });
  $('#yd_sec').onclick = e => is(e.currentTarget, 'Pencere açıldı…', async () => { const r = await POST('yedek/klasor-sec', {}); if (r.klasor) $('#yd_klasor').value = r.klasor; });
  $('#yd_kaydet').onclick = e => is(e.currentTarget, 'Yedekleniyor…', async () => { if (!$('#yd_klasor').value.trim()) { bildir('Klasör seçin.', true); hataIsaret($('#yd_klasor')); return; } await POST('yedek/klasor', { klasor: $('#yd_klasor').value }); bildir('Yedek alındı. Her gün bu klasöre de yedeklenecek.', false, 6000); yedekKarti(); });
  if ($('#yd_kapat')) $('#yd_kapat').onclick = async () => { if (!(await eminMisin('Dış klasöre yedek kapatılsın mı?\nKlasördeki yedekler silinmez.', { evet: 'Evet, kapat' }))) return; await dene(() => POST('yedek/klasor', { klasor: '' })); yedekKarti(); };
  if ($('#yd_ep')) $('#yd_ep').onclick = e => is(e.currentTarget, 'Kaydediliyor…', async () => { await POST('yedek/eposta', { acik: 1, adres: $('#yd_adres').value, parola: $('#yd_p1').value, parola2: $('#yd_p2').value }); bildir('Şifreli e-posta yedeği açıldı. Denemek için "Şimdi yedekle"ye basın.', false, 7000); yedekKarti(); });
  if ($('#yd_epk')) $('#yd_epk').onclick = async () => { await dene(() => POST('yedek/eposta', { acik: 0 })); yedekKarti(); };
  $('#yd_simdi').onclick = e => is(e.currentTarget, 'Yedekleniyor…', async () => {
    const r = (await POST('yedek/simdi', {})).sonuc, ad = { klasor: 'Klasör', eposta: 'E-posta' }, h = Object.entries(r).filter(x => x[1]);
    if (h.length) bildir(h.map(([y2, m]) => `${ad[y2]}: ${m}`).join('\n'), true); else bildir(`Yedek alındı: ${Object.keys(r).map(x => ad[x]).join(', ')}`);
    yedekKarti();
  });
  $('#yd_geri').onclick = yedekGeriPenceresi;
}
async function yedekGeriPenceresi() {
  const [liste, gd] = await Promise.all([GET('yedek/liste'), GET('giris').catch(() => ({}))]);
  let secim = null;
  const m = modalAc({
    baslik: 'Yedekten geri yükle', genis: true,
    govde: `<div id="yg_1"><p style="margin-top:0">Yedeği seçin. Seçince önce <b>içindekiler</b> gösterilir, hemen yüklenmez.</p>
        <label class="btn">Dosya seç (.zip, .tnry, .db)<input type="file" id="yg_dosya" accept=".zip,.tnry,.db" hidden></label>
        <div class="tablo-kutu yg-liste" style="margin-top:10px"><table><thead><tr><th>Yedek</th><th>Yeri</th><th>Zaman</th><th class="sag">Boyut</th></tr></thead><tbody>
        ${liste.map((x, n) => `<tr class="tik" data-yg="${n}"><td><b>${esc(x.ad)}</b></td><td>${x.yer === 'program' ? 'Program klasörü' : 'Dış klasör'}</td><td>${zaman(x.zaman)}</td><td class="sag">${boyutYaz(x.boyut)}</td></tr>`).join('') || '<tr><td colspan="4" class="soluk">Listede yedek yok; dosya seçin.</td></tr>'}</tbody></table></div></div>
      <div id="yg_2" hidden></div>`,
    dugmeler: [{ metin: 'Vazgeç', tikla: k => k() }, { metin: 'Geri yükle', sinif: 'tehlike', tikla: async (k, el) => {
      const dg = $('footer button:last-child', el); if (!secim || dg.disabled) return;
      const sifre = $('#yg_sifre', el) ? $('#yg_sifre', el).value : '';
      if (gd.acik && !sifre) { bildir('Giriş şifrenizi yazın.', true); hataIsaret($('#yg_sifre', el)); return; }
      if (!(await eminMisin('Şimdiki bütün kayıtların yerine yedektekiler gelecek.\nŞimdiki hâlin yedeği önce alınır; isterseniz ona geri dönersiniz.', { evet: 'Evet, geri yükle', kod: true }))) return;
      dg.disabled = true; dg.textContent = 'Yükleniyor…';
      try {
        const r = await POST('yedek/geri', { ...secim, sifre });
        k(); cariOnbellekSifirla();
        await new Promise(c => { const x = modalAc({ baslik: 'Geri yüklendi', govde: `<p><b>${r.cari}</b> cari, <b>${r.belge}</b> belge, <b>${r.urun}</b> ürün geri geldi.${r.eksik_evrak ? `<br><span class="negatif">${r.eksik_evrak} evrak dosyası bulunamadı.</span>` : ''}</p><p class="soluk">Önceki hâl: ${esc(r.onceki)} (Yedekten geri yükle listesinde)</p>`, kapaninca: c, dugmeler: [{ metin: 'Tamam', sinif: 'ana', tikla: kk => { kk(); c(); } }] }); });
        location.hash = '#/'; location.reload();
      } catch (e) { bildir(e.message, true); dg.disabled = false; dg.textContent = 'Geri yükle'; if (/şifresi yanlış/.test(e.message)) hataIsaret($('#yg_sifre', el)); }
    } }],
  });
  const el = m.arka, dg = $('footer button:last-child', el); dg.hidden = true;
  const incele = async (g, ad) => {
    const kutu = $('#yg_2', el); $('#yg_1', el).hidden = true; kutu.hidden = false; dg.hidden = true; secim = null;
    const geri = '<button type="button" class="kucuk" id="yg_geri">← Başka yedek seç</button>', bagla = () => { $('#yg_geri', el).onclick = () => { kutu.hidden = true; $('#yg_1', el).hidden = false; dg.hidden = true; secim = null; }; };
    kutu.innerHTML = `${geri}<p class="soluk">Okunuyor…</p>`; bagla();
    try {
      const r = await POST('yedek/incele', g), st = (a, x, y) => `<tr><td>${a}</td><td class="sag">${x}</td><td class="sag"><b>${y}</b></td></tr>`;
      kutu.innerHTML = `${geri}<p><b>${esc(ad)}</b>${r.zaman ? ` · alındığı zaman ${zaman(r.zaman)}` : ''}</p>
        <table><thead><tr><th></th><th class="sag">Şimdi programda</th><th class="sag">Yedekte</th></tr></thead><tbody>${st('Cari', r.simdi.cari, r.yedek.cari)}${st('Belge', r.simdi.belge, r.yedek.belge)}${st('Ürün', r.simdi.urun, r.yedek.urun)}${st('Para hareketi', r.simdi.hareket, r.yedek.hareket)}${st('Son belge kaydı', zaman(r.simdi.son) || '—', zaman(r.yedek.son) || '—')}</tbody></table>
        ${r.yedek.belge < r.simdi.belge ? `<div class="uyari-kutu" style="margin-top:10px">Yedekte <b>${r.simdi.belge - r.yedek.belge} belge daha az</b> var. Geri yüklerseniz sonradan girdikleriniz programdan kalkar.</div>` : ''}
        <p class="soluk">Giriş şifreniz ve e-posta hesabınız değişmez.</p>${gd.acik ? '<label>Giriş şifreniz <input id="yg_sifre" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off"></label>' : ''}`;
      bagla(); secim = g; dg.hidden = false;
    } catch (e) {
      if (e.message === 'PAROLA' || /Parola yanlış/.test(e.message)) {
        kutu.innerHTML = `${geri}<p><b>${esc(ad)}</b> şifreli. Yedek parolasını yazın.</p>${e.message === 'PAROLA' ? '' : `<p class="negatif">${esc(e.message)}</p>`}<div class="yd-form"><input id="yg_parola" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off" aria-label="Yedek parolası"><button type="button" class="ana" id="yg_ac">Aç</button></div>`;
        bagla(); $('#yg_ac', el).onclick = () => incele({ ...g, parola: $('#yg_parola', el).value }, ad); $('#yg_parola', el).onkeydown = ev => { if (ev.key === 'Enter') $('#yg_ac', el).click(); }; $('#yg_parola', el).focus();
      } else { kutu.innerHTML = `${geri}<p class="negatif">${esc(e.message)}</p>`; bagla(); }
    }
  };
  $$('[data-yg]', el).forEach(t => t.onclick = () => { const x = liste[+t.dataset.yg]; incele({ yer: x.yer, ad: x.ad }, x.ad); });
  $('#yg_dosya', el).onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 300 * 1024 * 1024) { bildir('Dosya 300 MB\'tan büyük.', true); return; } incele({ veri: await dosyaOku(f) }, f.name); };
}

/* Silmeden önce sorar; vazgeçilirse null, onaylanırsa neden (boş olabilir) döner */
async function silNedeni(mesaj) {
  const r = await eminMisin((mesaj ? mesaj + '\n' : '') + '"Silinenler" bölümünden geri alabilirsiniz.', { evet: 'Evet, sil', neden: true, kod: true });
  return r ? r.neden : null;
}

// ------------------------------------------------------------------ Kasa ve banka
/* Hesap türleri: kasa · banka · pos (bankaya bağlı POS cihazı, kartla tahsilat) · kredi_karti (firma kartı, kartla ödeme) */
async function hesapFormu(h = {}, tur) {
  tur = h.tur || tur || 'kasa';
  const bankalar = (await GET('hesaplar')).filter(x => x.tur === 'banka' && x.id !== h.id);
  const bankaSec = { ad: 'bagli_hesap_id', etiket: tur === 'pos' ? 'Bağlı olduğu banka *' : 'Bağlı olduğu banka', tip: 'select',
    secenekler: bankalar.map(b => [b.id, b.ad]), bosSecenek: tur === 'pos' ? 'Seçin…' : '— (bağımsız)' };
  const alanlar = {
    kasa: [{ ad: 'ad', etiket: 'Kasa adı', zorunlu: true, tam: true, ipucu: 'Örn: Merkez Kasa, Şube Kasası' },
      { ad: 'acilis_bakiye', etiket: 'Açılış bakiyesi (₺)', tip: 'para' }],
    banka: [{ ad: 'ad', etiket: 'Hesap adı', zorunlu: true, tam: true, ipucu: 'Örn: Ziraat Bankası TL Hesabı' },
      { ad: 'banka', etiket: 'Banka / şube' }, { ad: 'iban', etiket: 'IBAN' },
      { ad: 'acilis_bakiye', etiket: 'Açılış bakiyesi (₺)', tip: 'para' }],
    pos: [{ ad: 'ad', etiket: 'POS adı', zorunlu: true, tam: true, ipucu: 'Örn: Ziraat POS, Garanti Sanal POS' },
      bankaSec, { ad: 'kart_no', etiket: 'Terminal / üye işyeri no' },
      { ad: 'acilis_bakiye', etiket: 'Açılış bakiyesi (₺)', tip: 'para', ipucu: 'Bankaya henüz geçmemiş POS tutarı' }],
    kredi_karti: [{ ad: 'ad', etiket: 'Kart adı', zorunlu: true, tam: true, ipucu: 'Örn: Ziraat Bankkart, Garanti Bonus' },
      bankaSec, { ad: 'kart_no', etiket: 'Kartın son 4 hanesi' },
      { ad: 'acilis_bakiye', etiket: 'Açılış bakiyesi (₺)', tip: 'para', ipucu: 'Karttaki mevcut borcu eksi (−) olarak yazın' }],
  }[tur];
  const ad = { kasa: 'kasa', banka: 'banka hesabı', pos: 'POS cihazı', kredi_karti: 'kredi kartı' }[tur];
  return formModal({
    baslik: h.id ? `Düzenle: ${h.ad}` : `Yeni ${ad}`, degerler: { ...h, tur },
    alanlar: [...alanlar, { ad: 'aktif', etiket: 'Aktif (seçim listelerinde görünsün)', tip: 'checkbox', varsayilan: 1, tam: true }],
    bilgi: tur === 'pos' ? 'Kartla yapılan tahsilatlarda bu POS seçilir; daha sonra "Raporlar → Kasa / Banka / POS" ile hangi POS\'tan ne kadar çekildiğini görürsünüz. POS\'taki parayı bankaya geçince "Hesaplar arası aktar" ile bankaya aktarabilirsiniz.'
      : tur === 'kredi_karti' ? 'Tedarikçiye kartla ödeme yaparken bu kart seçilir. Kart ekstresini ödediğinizde bankadan karta "Hesaplar arası aktar" yapın.' : null,
    kaydet: d => { d.tur = tur; return h.id ? PUT('hesaplar/' + h.id, d) : POST('hesaplar', d); },
    sil: h.id ? () => DEL('hesaplar/' + h.id) : null,
  });
}
function hareketKolonlari(hesapGoster = true) {
  return [
    { b: 'Tarih', d: h => tarih(h.tarih) },
    { b: 'İşlem', d: h => etiket(HAREKET_AD[h.tur] || h.tur, ['tahsilat', 'gelir', 'cek_tahsil', 'kredi_giris'].includes(h.tur) ? 'yesil' : h.tur === 'virman' ? 'mavi' : 'kirmizi') },
    { b: 'Açıklama', d: h => esc([h.cari_unvan, h.kategori, h.belge_no, h.aciklama].filter(Boolean).join(' · ')) },
    ...(hesapGoster ? [{ b: 'Hesap', d: h => esc(h.hesap_ad) + (h.tur === 'virman' ? ' → ' + esc(h.hedef_hesap_ad) : '') }] : []),
    { b: 'Tutar', s: 'sag', d: h => `<b class="${['tahsilat', 'gelir', 'cek_tahsil', 'kredi_giris'].includes(h.tur) ? 'pozitif' : h.tur === 'virman' ? '' : 'negatif'}">${para(h.tutar)}</b>` },
  ];
}
function hareketSatirlariniBagla(liste) {
  $$('tr[data-hid]').forEach(tr => tr.addEventListener('click', async () => {
    const h = liste.find(x => String(x.id) === tr.dataset.hid);
    if (h && await hareketDuzenle(h)) yenile();
  }));
}
function hareketTablosu(liste, hesapGoster, bos) {
  const html = tablo(hareketKolonlari(hesapGoster), liste, { bos, link: h => 'H' + h.id });
  return html.replace(/data-href="H(\d+)"/g, 'data-hid="$1"');
}

async function sayfaKasa() {
  const [hesaplar, son] = await Promise.all([GET('hesaplar'), GET('hareketler?limit=50')]);
  const tur = t => hesaplar.filter(h => h.tur === t);
  const kart = (h, kucuk) => `<a class="hesap-kart ${kucuk ? 'kucuk' : ''} hk-${h.tur}" href="#/hesap/${h.id}" style="${h.aktif ? '' : 'opacity:.55'}">
      <span class="hk-ikon">${ikonSvg({ kasa: 'tahsilat', banka: 'banka', pos: 'cek', kredi_karti: 'cek' }[h.tur])}</span>
      <span class="hk-ad"><small>${esc(HESAP_TUR[h.tur] || h.tur)}${h.kart_no ? ' · ' + (h.tur === 'kredi_karti' ? '**** ' : 'No ') + esc(h.kart_no) : ''}${h.aktif ? '' : ' · pasif'}</small>${esc(h.ad)}
        ${h.iban ? `<small>${esc(h.iban)}</small>` : ''}</span>
      <b class="${h.bakiye < 0 ? 'negatif' : ''}">${para(h.bakiye)}</b></a>`;
  const bankaKutusu = b => {
    const alt = hesaplar.filter(h => h.bagli_hesap_id === b.id);
    return `<div class="banka-kutu">${kart(b)}
      <div class="banka-alt">${alt.map(h => kart(h, true)).join('') || '<small class="soluk">Bu bankaya bağlı POS ya da kart yok.</small>'}
        <div class="banka-alt-dugme"><button class="kucuk" data-pos="${b.id}">+ POS ekle</button><button class="kucuk" data-kk="${b.id}">+ Kredi kartı ekle</button></div></div></div>`;
  };
  const bagimsiz = hesaplar.filter(h => ['pos', 'kredi_karti'].includes(h.tur) && !h.bagli_hesap_id);
  const toplam = t => para(tur(t).filter(h => h.aktif).reduce((s, h) => s + h.bakiye, 0));
  icerik().innerHTML = `
    <div class="ust"><h1>Kasa ve Banka</h1>
      <a class="btn renkli r-mor" href="#/gun-sonu">Gün sonu</a><button id="virman">Hesaplar arası aktar</button>
      <button id="odeme" class="renkli r-turuncu">Ödeme yap</button><button class="renkli r-yesil" id="tahsilat">Tahsilat al</button></div>
    <div class="izgara">
      ${ozetR('yesil', 'tahsilat', 'Kasalar toplamı', toplam('kasa'))}${ozetR('mavi', 'banka', 'Bankalar toplamı', toplam('banka'))}
      ${ozetR('mor', 'cek', "POS'ta bekleyen", toplam('pos'))}${ozetR('turuncu', 'cek', 'Kredi kartları', toplam('kredi_karti'))}
    </div>
    <div class="izgara-2">
      <div class="kart"><h2>Kasalar <span class="sag-ic"><button class="kucuk" id="yeni_kasa">+ Yeni kasa</button></span></h2>
        <div class="hesap-liste">${tur('kasa').map(h => kart(h)).join('') || '<div class="bos">Kasa yok.</div>'}</div></div>
      <div class="kart"><h2>Bankalar, POS ve kredi kartları <span class="sag-ic"><button class="kucuk" id="yeni_banka">+ Yeni banka hesabı</button></span></h2>
        <div class="hesap-liste">${tur('banka').map(bankaKutusu).join('') || '<div class="bos">Banka hesabı yok. Önce banka hesabını ekleyin, sonra altına POS ve kredi kartlarını tanımlayın.</div>'}
        ${bagimsiz.length ? `<div class="banka-kutu"><small class="soluk">Bankaya bağlı olmayanlar</small><div class="banka-alt">${bagimsiz.map(h => kart(h, true)).join('')}</div></div>` : ''}</div></div>
    </div>
    <div class="kart dar-liste"><h2>Son hareketler <span class="sag-ic"><a class="btn kucuk" href="#/raporlar?r=hesap">Dönem raporu</a></span></h2>${hareketTablosu(son, true, 'Henüz para hareketi yok.')}</div>`;
  $('#yeni_kasa').onclick = async () => { if (await hesapFormu({}, 'kasa')) yenile(); };
  $('#yeni_banka').onclick = async () => { if (await hesapFormu({}, 'banka')) yenile(); };
  $$('[data-pos]').forEach(b => b.onclick = async () => { if (await hesapFormu({ bagli_hesap_id: +b.dataset.pos }, 'pos')) yenile(); });
  $$('[data-kk]').forEach(b => b.onclick = async () => { if (await hesapFormu({ bagli_hesap_id: +b.dataset.kk }, 'kredi_karti')) yenile(); });
  for (const t of ['virman', 'odeme', 'tahsilat']) $('#' + t).onclick = async () => { if (await hareketFormu(t)) { bildir('Kaydedildi.'); yenile(); } };
  hareketSatirlariniBagla(son);
}

async function sayfaHesap(id, q = {}) {
  const bas = q.bas || '', bit = q.bit || '';
  const e = await GET(`hesaplar/${id}/ekstre?bas=${bas}&bit=${bit}`);
  const h = e.hesap, ters = [...e.hareketler].reverse();
  const tumHesaplar = await GET('hesaplar');
  const bagli = tumHesaplar.find(x => x.id === h.bagli_hesap_id);
  const git = (b, s) => { location.hash = `#/hesap/${id}?bas=${b || ''}&bit=${s || ''}`; };
  icerik().innerHTML = `
    <a class="geri" href="#/kasa">← Kasa ve Banka</a>
    <div class="ust"><h1>${esc(h.ad)} <small>${esc(HESAP_TUR[h.tur] || '')}${h.kart_no ? ' · ' + esc(h.kart_no) : ''}${h.iban ? ' · ' + esc(h.iban) : ''}${bagli ? ' · ' + esc(bagli.ad) : ''}</small></h1>
      <button id="h_gonder">Yazdır / Gönder</button><button id="duzenle">Düzenle</button></div>
    <div class="izgara">${ozetR('mavi', 'banka', 'Güncel bakiye', para(h.bakiye))}${ozetR('yesil', 'tahsilat', 'Dönem girişi', para(e.toplam_giris))}
      ${ozetR('kirmizi', 'odeme', 'Dönem çıkışı', para(e.toplam_cikis))}${ozetR('lacivert', 'liste', 'Hareket sayısı', e.hareketler.length)}</div>
    <div class="kart dar-liste"><h2>Hesap hareketleri</h2>
      <div class="arac"><label style="margin:0">Başlangıç</label><input type="date" id="h_bas" value="${esc(bas)}">
        <label style="margin:0">Bitiş</label><input type="date" id="h_bit" value="${esc(bit)}">
        <button class="kucuk" id="h_buay">Bu ay</button><button class="kucuk" id="h_tumu">Tümü</button></div>
      ${tablo([
      { b: 'Tarih', d: r => tarih(r.tarih) },
      { b: 'İşlem', d: r => esc(HAREKET_AD[r.tur] || r.tur) + (r.yontem ? ` <small class="soluk">${esc({ nakit: 'nakit', kart: 'kart', havale: 'havale' }[r.yontem] || '')}</small>` : '') },
      { b: 'Açıklama', d: r => esc([r.cari_unvan, r.kategori, r.aciklama].filter(Boolean).join(' · ')) },
      { b: 'Giriş', s: 'sag', d: r => r.giris ? `<span class="pozitif">${para(r.giris)}</span>` : '' },
      { b: 'Çıkış', s: 'sag', d: r => r.cikis ? `<span class="negatif">${para(r.cikis)}</span>` : '' },
      { b: 'Bakiye', s: 'sag', d: r => `<b>${para(r.bakiye)}</b>` },
    ], ters, { bos: 'Bu dönemde hareket yok.', link: r => 'H' + r.hareket_id,
      alt: ters.length ? [{ d: e.bas ? `Devir: ${para(e.devir)}` : '' }, {}, { d: 'Dönem toplamı' }, { s: 'sag', d: para(e.toplam_giris) }, { s: 'sag', d: para(e.toplam_cikis) }, {}] : null })
      .replace(/data-href="H(\d+)"/g, 'data-hid="$1"')}</div>`;
  $('#h_bas').onchange = $('#h_bit').onchange = () => git($('#h_bas').value, $('#h_bit').value);
  $('#h_buay').onclick = () => git(bugun().slice(0, 8) + '01', bugun());
  $('#h_tumu').onclick = () => git('', '');
  $('#duzenle').onclick = async () => { const r = await hesapFormu(h); if (r === 'silindi') location.hash = '#/kasa'; else if (r) yenile(); };
  $('#h_gonder').onclick = () => sayfaGonder(`${h.ad} hesap dökümü`, icerik());
  $$('tr[data-hid]').forEach(tr => tr.addEventListener('click', async () => {
    if (await hareketDuzenle(await GET('hareketler/' + tr.dataset.hid))) yenile();
  }));
}

// ------------------------------------------------------------------ Gelir / Gider
async function sayfaGelirGider(q = {}) {
  const ay = q.ay || bugun().slice(0, 7);
  const [y, m] = ay.split('-').map(Number);
  const bit = new Date(y, m, 0).getDate();
  const liste = await GET(`hareketler?tur=gelir,gider&bas=${ay}-01&bit=${ay}-${String(bit).padStart(2, '0')}`);
  const ozet = {};
  liste.forEach(h => { const k = `${h.tur}|${h.kategori || 'Diğer'}`; ozet[k] = (ozet[k] || 0) + h.tutar; });
  const gider = liste.filter(h => h.tur === 'gider').reduce((s, h) => s + h.tutar, 0);
  const gelir = liste.filter(h => h.tur === 'gelir').reduce((s, h) => s + h.tutar, 0);
  icerik().innerHTML = `
    <div class="ust"><h1>Gelir / Gider</h1><input type="month" id="ay" value="${ay}" style="width:auto">
      <button id="gg_gonder">Yazdır / Gönder</button><button id="gelir" class="renkli r-yesil">+ Gelir</button><button class="renkli r-kirmizi" id="gider">+ Gider</button></div>
    <p class="soluk" style="margin-top:-8px">Kira, elektrik, maaş gibi fatura dışı giderler ve diğer gelirler. Mal alış/satışı için fatura kullanın.</p>
    <div class="kart gt-kart" id="gt_kart"><span class="soluk">Gider tanımları yükleniyor…</span></div>
    <div class="izgara">${ozetR('kirmizi', 'odeme', 'Bu ay gider', para(gider))}${ozetR('yesil', 'tahsilat', 'Bu ay diğer gelir', para(gelir))}
      ${ozetR(gelir - gider < 0 ? 'turuncu' : 'mavi', 'grafik', 'Fark (gelir − gider)', para(gelir - gider))}</div>
    <div class="izgara-2 dar-liste"><div class="kart"><h2>Kategorilere göre</h2>${tablo([
      { b: 'Kategori', d: r => esc(r[0].split('|')[1]) }, { b: 'Tür', d: r => r[0].startsWith('gider') ? etiket('Gider', 'kirmizi') : etiket('Gelir', 'yesil') },
      { b: 'Tutar', s: 'sag', d: r => para(r[1]) }], Object.entries(ozet).sort((a, b) => b[1] - a[1]), { bos: 'Bu ay kayıt yok.' })}</div>
    <div class="kart"><h2>Kayıtlar</h2>${hareketTablosu(liste, true, 'Bu ay kayıt yok.')}</div></div>`;
  $('#ay').onchange = e => { location.hash = '#/gelir-gider?ay=' + e.target.value; };
  giderTanimlariCiz(ay, liste);
  $('#gelir').onclick = async () => { if (await hareketFormu('gelir')) yenile(); };
  $('#gider').onclick = async () => { if (await hareketFormu('gider')) yenile(); };
  $('#gg_gonder').onclick = () => sayfaGonder(`Gelir / Gider ${ay}`, icerik());
  hareketSatirlariniBagla(liste);
}

/* Gider tanımları: kira, elektrik gibi sık giderler bir kez tanımlanır; "Gider olarak işle" ile gider kaydı açılır (tutar, hesap, cari hazır gelir) */
async function giderTanimFormu(g = {}) {
  const [hesaplar, cariler] = await Promise.all([hesapListesi(), cariListesi()]);
  return formModal({
    baslik: g.id ? 'Gider tanımını düzenle' : 'Yeni gider tanımı', degerler: { aktif: 1, kdv_orani: 0, ...g },
    bilgi: 'Bir kez tanımlayın; Gelir / Gider sayfasında "Gider olarak işle" ile her ay tek tuşla gider kaydı açılır. Gider ekle penceresinde de listenin başında çıkar.',
    alanlar: [
      { ad: 'ad', etiket: 'Gider adı', zorunlu: true, tam: true, ipucu: 'Ör. Dükkân kirası, Elektrik, Muhasebeci ücreti, Forklift yakıtı' },
      { ad: 'tutar', etiket: 'Her seferki tutar (₺)', tip: 'para', ipucu: 'Değişken giderse boş bırakın; işlerken yazarsınız.' },
      { ad: 'kdv_orani', etiket: 'İçindeki KDV %', tip: 'select', secenekler: [[0, 'KDV yok / bilmiyorum'], [20, '%20'], [10, '%10'], [1, '%1']] },
      { ad: 'hesap_id', etiket: 'Genelde ödendiği hesap', tip: 'select', secenekler: hesapSecenek(hesaplar), bosSecenek: '— her seferinde seçerim —' },
      { ad: 'cari_id', etiket: 'Ödenen kişi / firma (isteğe bağlı)', tip: 'select', secenekler: cariSecenek(cariler), bosSecenek: '—' },
      { ad: 'aciklama', etiket: 'Açıklama', tam: true },
      { ad: 'aktif', etiket: 'Kullanımda (listede görünsün)', tip: 'checkbox', tam: true },
    ],
    kaydet: x => g.id ? PUT('gider_tanimlari/' + g.id, x) : POST('gider_tanimlari', x),
    sil: g.id ? () => DEL('gider_tanimlari/' + g.id) : null,
  });
}
async function giderOlarakIsle(g) {
  const tutar = +g.tutar || 0, oran = +g.kdv_orani || 0;
  const on = { kategori: g.ad, aciklama: g.aciklama || '' };
  if (tutar) on.tutar = tutar;
  if (tutar && oran) on.kdv_tutari = Math.round(tutar * oran / (100 + oran) * 100) / 100;
  if (g.hesap_id) on.hesap_id = g.hesap_id;
  if (g.cari_id) on.cari_id = g.cari_id;
  const r = await hareketFormu('gider', on);
  if (r) bildir(`${g.ad} gider olarak işlendi.`);
  return r;
}
async function giderTanimlariCiz(ay, liste) {
  const kutu = $('#gt_kart'); if (!kutu) return;
  let tanimlar = [];
  try { tanimlar = await GET('gider_tanimlari'); } catch (e) { kutu.remove(); return; }
  const yaz = Y('odeme', 2), aktif = tanimlar.filter(g => g.aktif);
  const buAy = ad => liste.filter(h => h.tur === 'gider' && h.kategori === ad);
  kutu.innerHTML = `<div class="gt-bas"><h2>Gider tanımlarım <small>(${aktif.length})</small></h2>
      ${yaz ? '<button class="kucuk" id="gt_yeni">+ Gider tanımı</button>' : ''}${tanimlar.length > aktif.length ? `<label class="onay gt-pasif"><input type="checkbox" id="gt_pasif"> Kullanılmayanlar (${tanimlar.length - aktif.length})</label>` : ''}</div>
    ${tanimlar.length ? `<div class="gt-izgara">${tanimlar.map(g => {
      const ic = buAy(g.ad), top = ic.reduce((t, h) => t + h.tutar, 0);
      return `<div class="gt-oge ${ic.length ? 'islendi' : ''}" ${g.aktif ? '' : 'data-pasif hidden'}>
        <div class="gt-ust"><b>${esc(g.ad)}</b>${g.aktif ? '' : etiket('pasif')}<span class="gt-tutar">${+g.tutar ? para(g.tutar) : '<small>tutar her sefer</small>'}</span></div>
        <small class="soluk">${[g.hesap_ad, g.cari_unvan, +g.kdv_orani ? 'KDV %' + sayi(g.kdv_orani) : ''].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</small>
        <div class="gt-durum">${ic.length ? `✓ Bu ay işlendi: <b>${para(top)}</b>${ic.length > 1 ? ` (${ic.length} kez)` : ''}` : g.son_tarih ? `Son: ${tarih(g.son_tarih)} · ${para(g.son_tutar)}` : 'Henüz işlenmedi'}</div>
        ${yaz ? `<div class="gt-dugme"><button class="kucuk renkli r-kirmizi" data-gt-isle="${g.id}">Gider olarak işle</button><button class="kucuk" data-gt-duzenle="${g.id}">Düzenle</button></div>` : ''}
      </div>`;
    }).join('')}</div>` : `<p class="soluk" style="margin:4px 0 0">Kira, elektrik, muhasebeci gibi sık ödediğiniz giderleri bir kez tanımlayın; her ay tek tuşla gider olarak işleyin.${yaz ? ' <b>"+ Gider tanımı"</b>na basın.' : ''}</p>`}`;
  const bul = id => tanimlar.find(x => String(x.id) === String(id));
  if ($('#gt_yeni')) $('#gt_yeni').onclick = async () => { const r = await giderTanimFormu(); if (r && r.id) { bildir('Gider tanımı eklendi.'); yenile(); } };
  if ($('#gt_pasif')) $('#gt_pasif').onchange = e => $$('[data-pasif]', kutu).forEach(x => { x.hidden = !e.target.checked; });
  $$('[data-gt-isle]', kutu).forEach(b => b.onclick = async () => { if (await giderOlarakIsle(bul(b.dataset.gtIsle))) yenile(); });
  $$('[data-gt-duzenle]', kutu).forEach(b => b.onclick = async () => { const r = await giderTanimFormu(bul(b.dataset.gtDuzenle)); if (r) { bildir(r === 'silindi' ? 'Gider tanımı silindi. Daha önce işlenen giderler duruyor.' : 'Gider tanımı güncellendi.'); yenile(); } });
}

// ------------------------------------------------------------------ Çek / Senet
async function cekFormu(c = {}) {
  const cariler = await cariListesi();
  const sonuc = await formModal({
    baslik: c.id ? 'Çek / senet düzenle' : 'Yeni çek / senet',
    alanlar: [
      { ad: 'yon', etiket: 'Yön', tip: 'select', secenekler: [['alinan', 'Alınan (müşteriden)'], ['verilen', 'Verilen (tedarikçiye)']] },
      { ad: 'tur', etiket: 'Türü', tip: 'select', secenekler: [['cek', 'Çek'], ['senet', 'Senet']] },
      { ad: 'cari_id', etiket: 'Cari', tip: 'select', secenekler: cariSecenek(cariler), zorunlu: true, bosSecenek: 'Seçin…', tam: true },
      { ad: 'tutar', etiket: 'Tutar (₺)', tip: 'para', zorunlu: true },
      { ad: 'vade', etiket: 'Vade tarihi', tip: 'date', zorunlu: true },
      { ad: 'no', etiket: 'Çek / senet no' },
      { ad: 'banka', etiket: 'Banka / şube' },
      { ad: 'tarih', etiket: 'Alış / veriliş tarihi', tip: 'date', zorunlu: true },
      { ad: 'aciklama', etiket: 'Açıklama' },
      { ad: 'kesideci', etiket: 'Keşideci (çeki yazan / asıl borçlu)', tam: true, ipucu: 'Çek bu carinin kendi çeki değilse çeki ilk yazan kişi ya da firma' },
      { ad: 'ciro_metin', etiket: 'Ciro zinciri (arkadaki cirolar, her satıra bir ciranta: keşideciden bize verene doğru)', tip: 'textarea', tam: true,
        ipucu: 'Ör.  1. satır: Ahmet Yapı  ·  2. satır: Mehmet İnşaat  ·  son satır: Yalçın Ticaret (bize veren)' },
    ],
    bilgi: c.id ? null : 'Kaydettiğinizde cari bakiyesi hemen güncellenir (alınan çek tahsilat, verilen çek ödeme sayılır). Kasa/banka ise çek tahsil edilince ya da ödenince değişir.',
    degerler: { tarih: bugun(), yon: 'alinan', tur: 'cek', ...c, ciro_metin: ciroListesi(c).join('\n') },
    kaydet: d => {
      // Ciro zinciri: satır satır isimler → liste
      d.cirolar = JSON.stringify(String(d.ciro_metin || '').split(/\n+/).map(x => x.trim()).filter(Boolean));
      delete d.ciro_metin;
      return c.id ? PUT('cekler/' + c.id, d) : POST('cekler', d);
    },
    iptal: c.id ? neden => DEL(`cekler/${c.id}?neden=${encodeURIComponent(neden)}`) : null,
    ekDugmeler: c.id ? [...(c.tur === 'senet' ? [{ metin: '📜 Bono yazdır', tikla: () => bonoYazdir([c]) }] : []), { metin: 'Yazdır / Gönder', tikla: () => cekGonder(c) }, { metin: '📎 Evrak / görsel', tikla: () => evrakPenceresi('cek', c.id, `${c.tur === 'senet' ? 'Senet' : 'Çek'} ${c.no || ''}`) }] : [],
  });
  if (sonuc && sonuc.id) cekKayitPenceresi(sonuc);
  return sonuc;
}
async function cekIslem(c, islem) {
  const [hesaplar, cariler] = await Promise.all([hesapListesi(), cariListesi()]);
  const ad = c.tur === 'cek' ? 'Çek' : 'Senet';
  const alanlar = [{ ad: 'tarih', etiket: 'İşlem tarihi', tip: 'date', zorunlu: true }];
  // Çek / senet parası yalnız kasaya ya da bankaya girer / çıkar: POS ve kredi kartı hesapları listede yer almaz
  const paraHesap = hesaplar.filter(h => (islem === 'tahsile_gonder' ? h.tur === 'banka' : ['kasa', 'banka'].includes(h.tur)) && h.aktif !== 0);
  if (islem === 'tahsil' || islem === 'ode') alanlar.push({ ad: 'hesap_id', etiket: islem === 'tahsil' ? 'Paranın girdiği hesap' : 'Paranın çıktığı hesap', tip: 'select', secenekler: hesapSecenek(paraHesap), zorunlu: true });
  if (islem === 'tahsile_gonder') {
    if (!paraHesap.length) { bildir('Önce Kasa ve Banka bölümünden bir banka hesabı tanımlayın.', true); return null; }
    alanlar.push({ ad: 'hesap_id', etiket: 'Hangi bankaya verildi?', tip: 'select', secenekler: hesapSecenek(paraHesap), zorunlu: true });
  }
  if (islem === 'ciro') alanlar.push({ ad: 'ciro_cari_id', etiket: 'Kime ciro edildi', tip: 'select', secenekler: cariSecenek(cariler.filter(x => x.id !== c.cari_id)), zorunlu: true, bosSecenek: 'Seçin…' });
  const baslik = { tahsil: `${ad} tahsil edildi`, ode: `${ad} ödendi`, ciro: `${ad} ciro et`, karsiliksiz: `${ad} karşılıksız çıktı`, iade: `${ad} iade`, tahsile_gonder: `${ad} bankaya tahsile gönder` }[islem];
  const bilgi = { karsiliksiz: 'Tutar müşterinin borcuna geri eklenir.', iade: 'Tutar cari bakiyesine geri yansır.', ciro: 'Seçtiğiniz tedarikçiye ödeme yapılmış sayılır.',
    tahsile_gonder: `${ad} portföyden (kasamızdan) çıkar, "Bankada (tahsilde)" bölümüne geçer. Para hesaba geçince o bölümden "Tahsil" deyin. Cari bakiyesi ve banka bakiyesi şimdi değişmez.` }[islem];
  const sonuc = await formModal({
    baslik, bilgi, alanlar, degerler: { tarih: islem === 'tahsil' || islem === 'ode' ? (c.vade < bugun() ? c.vade : bugun()) : bugun(),
      hesap_id: (c.durum === 'tahsilde' && paraHesap.some(h => h.id === c.hesap_id) ? c.hesap_id : null) || paraHesap[0]?.id },
    kaydetMetni: 'Onayla', kaydet: async d => {
      if (islem === 'ode' && !(await eksiKasaSor([{ hesap_id: d.hesap_id, tutar: c.tutar }]))) { const e = new Error(''); e.sessiz = true; throw e; }
      return POST(`cekler/${c.id}/islem`, { islem, ...d }); },
  });
  if (sonuc && sonuc.id) cekKayitPenceresi(sonuc, islem);
  return sonuc;
}
/* ------------------------------------------------------------------ Personel: kart, maaş hak edişi, avans, ödeme, işten çıkış */
const PH_AD = { hakedis: 'Maaş hak edişi', prim: 'Prim / mesai', odeme: 'Maaş ödemesi', avans: 'Avans', kesinti: 'Kesinti' };
const calismaSuresi = (gir, cik) => {
  if (!gir) return '';
  const a = new Date(gir + 'T00:00:00'), b = new Date((cik || bugun()) + 'T00:00:00');
  let ay = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth(); if (b.getDate() < a.getDate()) ay--;
  if (ay < 1) return `${Math.max(0, Math.round((b - a) / 864e5))} gün`;
  return [Math.floor(ay / 12) ? Math.floor(ay / 12) + ' yıl' : '', ay % 12 ? ay % 12 + ' ay' : ''].filter(Boolean).join(' ');
};
const pBakiye = b => Math.abs(b) < 0.01 ? '<span class="pozitif">Hesap kapalı</span>'
  : b > 0 ? `<b class="negatif">${para(b)}</b> <small class="soluk">ona borcumuz</small>` : `<b class="pozitif">${para(-b)}</b> <small class="soluk">avans alacağımız</small>`;
const PERSONEL_ALANLAR = [
  { ad: 'ad', etiket: 'Ad soyad', zorunlu: true, tam: true },
  { ad: 'gorev', etiket: 'Görevi', ipucu: 'ör. şoför, depo, satış' },
  { ad: 'telefon', etiket: 'Telefon' },
  { ad: 'giris_tarihi', etiket: 'İşe giriş tarihi', tip: 'date' },
  { ad: 'maas', etiket: 'Net maaş (aylık)', tip: 'para' },
  { ad: 'maas_gunu', etiket: 'Maaş günü (ayın kaçı)', tip: 'sayi', varsayilan: 1, ipucu: '1–28 arası. O gün maaş hak edişi kendiliğinden yazılır.' },
  { ad: 'sigortali', etiket: 'Sigortalı', tip: 'checkbox', varsayilan: 1 },
  { ad: 'tc', etiket: 'TC kimlik no (isteğe bağlı)' },
  { ad: 'iban', etiket: 'IBAN (isteğe bağlı)' },
  { ad: 'adres', etiket: 'Adres', tam: true },
  { ad: 'notlar', etiket: 'Not', tip: 'textarea', tam: true },
];
function personelFormu(pr = {}) {
  const alanlar = pr.id ? PERSONEL_ALANLAR : [...PERSONEL_ALANLAR, { ad: 'acilis', etiket: 'Devreden bakiye (isteğe bağlı)', tip: 'para',
    ipucu: 'Programa geçerken ona borcunuz varsa yazın; sizden avans almışsa eksi (-) yazın. Maaşlar bu aydan itibaren yazılır.', tam: true }];
  return formModal({
    baslik: pr.id ? 'Personeli düzenle' : 'Yeni personel', alanlar, degerler: pr,
    kaydet: d => pr.id ? PUT('personel/' + pr.id, d) : POST('personel', d),
    sil: pr.id && !(pr.hareketler || []).some(x => x.tur === 'odeme' || x.tur === 'avans') ? () => DEL('personel/' + pr.id) : null,
  });
}
async function personelIslem(pr, tur) {
  const hesaplar = await hesapListesi();
  const para_ = tur === 'odeme' || tur === 'avans';
  const oneri = tur === 'odeme' ? Math.max(0, r2(pr.bakiye)) : '';
  return new Promise(resolve => {
    const m = modalAc({
      baslik: `${PH_AD[tur]}: ${pr.ad}`, sinif: tur === 'avans' || tur === 'odeme' ? 'km-odeme' : '',
      govde: `<div class="bilgi" style="margin-bottom:10px">Güncel durum: ${pBakiye(pr.bakiye)}${tur === 'avans' ? '<br><small>Avans, hesabından düşer; sonraki maaş ödemesinde daha az ödersiniz.</small>' : ''}
          ${tur === 'kesinti' ? '<br><small>Kesinti, ona olan borcumuzu azaltır (ör. kırılan malzeme, ücretsiz izin).</small>' : ''}${tur === 'prim' ? '<br><small>Prim / mesai, ona olan borcumuzu artırır; ödeyince "Maaş öde" ile kapatın.</small>' : ''}</div>
        <div class="alanlar" style="grid-template-columns:1fr 1fr">
          <div><label>Tarih</label><input type="date" id="pi_tarih" value="${bugun()}"></div>
          <div><label>Tutar</label><input id="pi_tutar" class="hesap" inputmode="decimal" value="${oneri ? sayiYaz(oneri, 2) : ''}"></div>
          ${para_ ? `<div style="grid-column:1/-1"><label>Paranın çıktığı hesap</label><select id="pi_hesap">${hesaplar.filter(h => h.tur !== 'pos').map(h => `<option value="${h.id}">${esc(h.ad)} (${HESAP_TUR[h.tur] || h.tur} · ${para(h.bakiye)})</option>`).join('')}</select></div>` : ''}
          <div style="grid-column:1/-1"><label>Açıklama</label><input id="pi_aciklama" placeholder="${tur === 'avans' ? 'ör. bayram avansı' : tur === 'prim' ? 'ör. 8 saat mesai' : ''}"></div></div>
        ${tur === 'odeme' && pr.bakiye > 0.009 ? `<button class="kucuk" id="pi_hepsi" style="margin-top:8px">Borcun tamamı: ${para(pr.bakiye)}</button>` : ''}`,
      dugmeler: [
        { metin: 'Vazgeç', tikla: k => { k(); resolve(null); } },
        { metin: 'Kaydet', sinif: para_ ? 'yesil' : 'ana', tikla: async (k, el) => {
          const tutar = hesapla($('#pi_tutar', el).value);
          if (!(tutar > 0)) { bildir('Tutar yazın.', true); $('#pi_tutar', el).focus(); return; }
          if (para_ && !(await eksiKasaSor([{ hesap_id: $('#pi_hesap', el).value, tutar }]))) return;
          try { const r = await POST(`personel/${pr.id}/islem`, { tur, tarih: $('#pi_tarih', el).value, tutar, hesap_id: para_ ? $('#pi_hesap', el).value : null, aciklama: $('#pi_aciklama', el).value });
            k(); bildir(`${PH_AD[tur]} kaydedildi.`); resolve(r); } catch (e) { bildir(e.message, true); }
        } },
      ],
      kapaninca: () => resolve(null),
    });
    const hepsi = $('#pi_hepsi', m.arka); if (hepsi) hepsi.onclick = () => { $('#pi_tutar', m.arka).value = sayiYaz(pr.bakiye, 2); };
    setTimeout(() => { const t = $('#pi_tutar', m.arka); t.focus(); t.select(); }, 50);
  });
}
async function personelCikis(pr) {
  const hesaplar = await hesapListesi();
  return new Promise(resolve => {
    const m = modalAc({
      baslik: `İşten çıkış: ${pr.ad}`, genis: true,
      govde: `<div class="alanlar" style="grid-template-columns:1fr 1fr">
          <div><label>Çıkış tarihi (son çalıştığı gün)</label><input type="date" id="pc_tarih" value="${bugun()}"></div>
          <div><label>Ek ödeme (tazminat, izin ücreti vb.) — isteğe bağlı</label><input id="pc_ek" class="hesap" inputmode="decimal" placeholder="0"></div></div>
        <div id="pc_hesap" class="pc-hesap"></div>
        <div class="alanlar" style="grid-template-columns:auto 1fr;align-items:end;margin-top:10px">
          <label class="onay"><input type="checkbox" id="pc_ode"> Hesaplaşmayı şimdi öde</label>
          <div><select id="pc_hesap_sec">${hesaplar.filter(h => h.tur !== 'pos').map(h => `<option value="${h.id}">${esc(h.ad)} (${para(h.bakiye)})</option>`).join('')}</select></div></div>
        <p class="soluk" style="font-size:12px;margin-bottom:0">Kıdem ve ihbar tazminatını program hesaplamaz; muhasebecinizin hesapladığı tutarı "Ek ödeme"ye yazın. Çıkıştan sonra maaş yazılmaz; personel listede soluk görünür, kayıtları silinmez.</p>`,
      dugmeler: [
        { metin: 'Vazgeç', tikla: k => { k(); resolve(null); } },
        { metin: 'İşten çıkışı kaydet', sinif: 'tehlike', tikla: async (k, el) => {
          try { const r = await POST(`personel/${pr.id}/cikis`, { tarih: $('#pc_tarih', el).value, ek_odeme: hesapla($('#pc_ek', el).value) || 0,
              ode: $('#pc_ode', el).checked, hesap_id: $('#pc_hesap_sec', el).value });
            k(); bildir('İşten çıkış kaydedildi.'); resolve(r); } catch (e) { bildir(e.message, true); }
        } },
      ],
      kapaninca: () => resolve(null),
    });
    const el = m.arka;
    const hesapla_ = async () => {
      const t = $('#pc_tarih', el).value; if (!t) return;
      const h = await GET(`personel/${pr.id}/cikis?tarih=${t}`).catch(() => null); if (!h) return;
      const ek = hesapla($('#pc_ek', el).value) || 0, sonuc = r2(h.sonuc + ek);
      $('#pc_hesap', el).innerHTML = `<table class="tablo"><tbody>
        <tr><td>Şu anki hesap</td><td class="sag">${pBakiye(h.bakiye)}</td></tr>
        <tr><td>Çıkış ayının maaşı (${tarih(t)} itibarıyla, 30 gün esası)</td><td class="sag">${para(h.kist)}${h.yazili_hakedis ? ` <small class="soluk">(yazılmış ${para(h.yazili_hakedis)} düzeltilir)</small>` : ''}</td></tr>
        ${ek ? `<tr><td>Ek ödeme</td><td class="sag">${para(ek)}</td></tr>` : ''}
        <tr class="kalin"><td>${sonuc >= 0 ? 'Personele ödenecek' : 'Personelden alınacak (fazla avans)'}</td><td class="sag" style="font-size:17px"><b class="${sonuc >= 0 ? 'negatif' : 'pozitif'}">${para(Math.abs(sonuc))}</b></td></tr></tbody></table>`;
    };
    $('#pc_tarih', el).addEventListener('change', hesapla_); $('#pc_ek', el).addEventListener('input', hesapla_);
    hesapla_();
  });
}
async function personelTopluOde() {
  const [lst, hesaplar] = await Promise.all([GET('personel'), hesapListesi()]);
  const borclu = lst.filter(x => x.bakiye > 0.009);
  if (!borclu.length) { bildir('Maaşı ödenmemiş personel yok.'); return null; }
  return new Promise(resolve => {
    modalAc({
      baslik: 'Maaşları öde (toplu)', genis: true, sinif: 'km-odeme',
      govde: `<div class="alanlar" style="grid-template-columns:1fr 1fr;margin-bottom:10px"><div><label>Ödeme tarihi</label><input type="date" id="tp_tarih" value="${bugun()}"></div>
          <div><label>Paranın çıktığı hesap</label><select id="tp_hesap">${hesaplar.filter(h => h.tur !== 'pos').map(h => `<option value="${h.id}">${esc(h.ad)} (${para(h.bakiye)})</option>`).join('')}</select></div></div>
        <table class="tablo"><thead><tr><th></th><th>Personel</th><th class="sag">Ona borcumuz</th><th class="sag" style="width:150px">Ödenecek</th></tr></thead><tbody>
        ${borclu.map(x => `<tr><td><input type="checkbox" data-tp="${x.id}" checked></td><td><b>${esc(x.ad)}</b> <small class="soluk">${esc(x.gorev || '')}</small></td>
          <td class="sag">${para(x.bakiye)}</td><td class="sag"><input class="hesap" inputmode="decimal" data-tpt="${x.id}" value="${sayiYaz(x.bakiye, 2)}" style="text-align:right"></td></tr>`).join('')}</tbody></table>
        <div style="text-align:right;margin-top:8px" id="tp_toplam"></div>`,
      dugmeler: [
        { metin: 'Vazgeç', tikla: k => { k(); resolve(null); } },
        { metin: 'Seçilenleri öde', sinif: 'yesil', tikla: async (k, el) => {
          const secim = $$('[data-tp]', el).filter(c => c.checked).map(c => ({ id: +c.dataset.tp, tutar: hesapla($(`[data-tpt="${c.dataset.tp}"]`, el).value) })).filter(x => x.tutar > 0);
          if (!secim.length) { bildir('Ödenecek personel seçin.', true); return; }
          try {
            for (const x of secim) await POST(`personel/${x.id}/islem`, { tur: 'odeme', tarih: $('#tp_tarih', el).value, tutar: x.tutar, hesap_id: $('#tp_hesap', el).value, aciklama: 'Toplu maaş ödemesi' });
            k(); bildir(`${secim.length} personelin maaşı kaydedildi.`); resolve(true);
          } catch (e) { bildir(e.message, true); }
        } },
      ],
      kapaninca: () => resolve(null),
    });
    const el = document.querySelector('#modal-kok .modal-arka:last-child');
    const top = () => { $('#tp_toplam', el).innerHTML = 'Toplam: <b>' + para($$('[data-tp]', el).filter(c => c.checked).reduce((t, c) => t + (hesapla($(`[data-tpt="${c.dataset.tp}"]`, el).value) || 0), 0)) + '</b>'; };
    el.addEventListener('input', top); el.addEventListener('change', top); top();
  });
}
/* Personel ekstresi: tarih aralığında hak ediş / ödeme / avans, yürüyen bakiye; önceki dönem devir olarak gelir */
async function personelEkstre(id, bas = '', bit = '') {
  const [pr, a] = await Promise.all([GET('personel/' + id), GET('ayarlar')]);
  const isaret = x => (x.tur === 'hakedis' || x.tur === 'prim' ? 1 : -1) * (x.tutar || 0);
  const tum = pr.hareketler.filter(x => x.tutar).slice().sort((x, y) => x.tarih.localeCompare(y.tarih) || x.id - y.id);
  const devir = r2(tum.filter(x => bas && x.tarih < bas).reduce((t, x) => t + isaret(x), 0));
  const lst = tum.filter(x => (!bas || x.tarih >= bas) && (!bit || x.tarih <= bit));
  let yuru = devir;
  const satirlar = lst.map(x => { yuru = r2(yuru + isaret(x)); return { ...x, bakiye: yuru }; });
  const hak = lst.filter(x => isaret(x) > 0).reduce((t, x) => t + x.tutar, 0), dus = lst.filter(x => isaret(x) < 0).reduce((t, x) => t + x.tutar, 0);
  const bakYaz = b => Math.abs(b) < 0.01 ? '0,00 ₺' : b > 0 ? `${para(b)} (ona borç)` : `${para(-b)} (avans alacak)`;
  const donem = bas || bit ? `${bas ? tarih(bas) : 'başlangıç'} – ${bit ? tarih(bit) : tarih(bugun())}` : `Tüm hareketler (${tarih(bugun())} itibarıyla)`;
  const govde = () => firmaUst(a, 'PERSONEL HESAP EKSTRESİ', [`Dönem: <b>${donem}</b>`])
    + `<div class="kutu"><div class="cari-kutu"><small>PERSONEL</small><br><b>${esc(pr.ad)}</b>${pr.gorev ? ` · ${esc(pr.gorev)}` : ''}
        ${pr.giris_tarihi ? `<br>İşe giriş: ${tarih(pr.giris_tarihi)}` : ''}${pr.cikis_tarihi ? ` · Çıkış: ${tarih(pr.cikis_tarihi)}` : ''}<br>Net maaş: ${para(pr.maas)} · ayın ${pr.maas_gunu}'i
        ${pr.iban ? `<br>IBAN: ${esc(pr.iban)}` : ''}</div></div>`
    + `<table><thead><tr><th>Tarih</th><th>İşlem</th><th>Açıklama</th><th class="s">Hak etti</th><th class="s">Ödendi / düşüldü</th><th class="s">Bakiye</th></tr></thead><tbody>
      ${bas ? `<tr><td>${tarih(bas)}</td><td colspan="4"><i>Önceki dönemden devir</i></td><td class="s">${bakYaz(devir)}</td></tr>` : ''}
      ${satirlar.map(x => `<tr><td>${tarih(x.tarih)}</td><td>${PH_AD[x.tur]}</td><td>${esc(x.aciklama || '')}</td>
        <td class="s">${isaret(x) > 0 ? para(x.tutar) : ''}</td><td class="s">${isaret(x) < 0 ? para(x.tutar) : ''}</td><td class="s">${bakYaz(x.bakiye)}</td></tr>`).join('')
        || '<tr><td colspan="6"><i>Bu dönemde hareket yok.</i></td></tr>'}
      </tbody><tfoot><tr><th colspan="3">Dönem toplamı</th><th class="s">${para(hak)}</th><th class="s">${para(dus)}</th><th class="s">${bakYaz(yuru)}</th></tr></tfoot></table>
      <p style="margin-top:12px"><b>Sonuç:</b> ${Math.abs(yuru) < 0.01 ? 'Hesap kapalıdır.' : yuru > 0 ? `Personele <b>${para(yuru)}</b> ödenecek.` : `Personelden <b>${para(-yuru)}</b> avans alacağımız var.`}</p>`
    + imzaKutusu(esc(a.firma_unvan || 'İşveren'), 'Personel');
  const metin = [`Sayın ${pr.ad},`, '', `${donem} dönemi hesap özetiniz:`, `Hak ediş (maaş, prim): ${para(hak)}`, `Ödenen / düşülen (ödeme, avans, kesinti): ${para(dus)}`,
    Math.abs(yuru) < 0.01 ? 'Hesabınız kapalıdır.' : yuru > 0 ? `Size ödenecek: ${para(yuru)}` : `Avans borcunuz: ${para(-yuru)}`, '', imza(a)].join('\n');
  gonderModal({ baslik: `Personel ekstresi — ${pr.ad}`, konu: `Hesap ekstresi - ${a.firma_unvan || ''}`, metin, telefon: pr.telefon, govde,
    secenekler: { bas, bit, detaysiz: true, yenile: (b2, s2) => personelEkstre(id, b2, s2) } });
}

async function sayfaPersonel(q = {}) {
  const lst = await GET('personel');
  const ayrilanGoster = q.a === '1';
  const aktif = lst.filter(x => !x.cikis_tarihi), ayrilan = lst.filter(x => x.cikis_tarihi);
  const borc = aktif.concat(ayrilan).reduce((t, x) => t + Math.max(0, x.bakiye), 0), avans = lst.reduce((t, x) => t + Math.max(0, -x.bakiye), 0);
  icerik().innerHTML = `<div class="ust"><h1>Personel</h1><button class="renkli r-yesil" id="p_toplu">Maaşları öde</button><button class="ana" id="p_yeni">+ Yeni personel</button></div>
    <div class="izgara" style="margin-bottom:12px">
      ${ozetR('mavi', 'kisiler', 'Çalışan', `${aktif.length} kişi`, `aylık net maaş toplamı ${para(aktif.reduce((t, x) => t + (x.maas || 0), 0))}`)}
      ${ozetR('kirmizi', 'odeme', 'Ödenmemiş maaş (borcumuz)', para(borc))}${ozetR('yesil', 'tahsilat', 'Verilen avans (alacağımız)', para(avans))}</div>
    ${tablo([
      { b: 'Personel', d: x => `<b>${esc(x.ad)}</b>${x.gorev ? ` <small class="soluk">${esc(x.gorev)}</small>` : ''}${x.cikis_tarihi ? ' <span class="etiket">Ayrıldı</span>' : ''}` },
      { b: 'İşe giriş', d: x => x.giris_tarihi ? `${tarih(x.giris_tarihi)} <small class="soluk">· ${calismaSuresi(x.giris_tarihi, x.cikis_tarihi)}</small>` : '<span class="soluk">—</span>' },
      { b: 'Maaş', s: 'sag', d: x => `${para(x.maas)} <small class="soluk">ayın ${x.maas_gunu}'i</small>` },
      { b: 'Durum', s: 'sag', d: x => pBakiye(x.bakiye) },
      { b: '', s: 'sag', d: x => x.cikis_tarihi ? '' : `<button class="kucuk t-turuncu" data-pav="${x.id}">Avans ver</button> <button class="kucuk yesil" data-pod="${x.id}">Maaş öde</button>` },
    ], aktif.concat(ayrilanGoster ? ayrilan : []), { bos: 'Henüz personel yok. "+ Yeni personel" ile ekleyin.', link: x => '#/personel/' + x.id })}
    ${ayrilan.length ? `<p style="margin-top:8px"><a href="#/personel${ayrilanGoster ? '' : '?a=1'}">${ayrilanGoster ? 'Ayrılanları gizle' : `İşten ayrılanları göster (${ayrilan.length})`}</a></p>` : ''}`;
  linkleriBagla();
  $('#p_yeni').onclick = async () => { const r = await personelFormu(); if (r && r.id) location.hash = '#/personel/' + r.id; };
  $('#p_toplu').onclick = async () => { if (await personelTopluOde()) yenile(); };
  $$('[data-pav],[data-pod]').forEach(b => b.onclick = async e => { e.stopPropagation();
    const pr = lst.find(x => x.id === +(b.dataset.pav || b.dataset.pod)); if (await personelIslem(pr, b.dataset.pav ? 'avans' : 'odeme')) yenile(); });
}
async function sayfaPersonelKart(id) {
  const pr = await GET('personel/' + id);
  const cikti = !!pr.cikis_tarihi;
  icerik().innerHTML = `<a class="geri" href="#/personel">← Personel</a>
    <div class="cari-kimlik personel-kimlik"><div class="ck-foto"><span class="ck-foto-ic">${UYG_OZEL.yetkili ? `<svg class="ikon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">${UYG_OZEL.yetkili}</svg>` : ''}</span></div>
      <div class="ck-bilgi"><h1>${esc(pr.ad)} ${cikti ? '<span class="ck-tip">Ayrıldı</span>' : `<span class="ck-tip ckt-tip-musteri">${esc(pr.gorev || 'Personel')}</span>`}</h1>
        <div class="ck-cipler">
          ${pr.telefon ? ckCip('cep', 'wp', 'Telefon', esc(pr.telefon)) : ''}
          ${pr.giris_tarihi ? ckCip('takvim', 'turkuaz', 'İşe giriş', `${tarih(pr.giris_tarihi)} · ${calismaSuresi(pr.giris_tarihi, pr.cikis_tarihi)}`) : ''}
          ${cikti ? ckCip('takvim', 'turuncu', 'Çıkış', tarih(pr.cikis_tarihi)) : ''}
          ${ckCip('kasa', 'mor', 'Net maaş', `${para(pr.maas)} · ayın ${pr.maas_gunu}'i`)}
          ${ckCip('vergi', 'lacivert', 'Sigorta', pr.sigortali ? 'Sigortalı' : 'Sigortasız')}
          ${pr.tc ? ckCip('yetkili', 'turkuaz', 'TC', esc(pr.tc)) : ''}${pr.iban ? ckCip('banka', 'mavi', 'IBAN', esc(pr.iban)) : ''}
          ${pr.adres ? ckCip('konum', 'turuncu', 'Adres', esc(pr.adres), true) : ''}</div></div>
      <div class="ck-not"><div class="ck-not-ic"><b>Durum:</b> ${pBakiye(pr.bakiye)}${pr.notlar ? `<br><small>${esc(pr.notlar)}</small>` : ''}</div></div></div>
    <div class="cari-cubuk uyg-cubuk">
      ${cikti ? `<button class="uyg" id="p_geri">${uygIkon('gerial', 'gri')}<span>Çıkışı geri al</span></button>` : `
      <button class="uyg" data-pis="avans">${uygIkon('odeme', 'turuncu')}<span>Avans ver</span></button>
      <button class="uyg" data-pis="odeme">${uygIkon('tahsilat', 'yesil')}<span>Maaş öde</span></button>
      <button class="uyg" data-pis="prim">${uygIkon('arti', 'mavi')}<span>Prim / mesai</span></button>
      <button class="uyg" data-pis="kesinti">${uygIkon('iptal', 'kirmizi')}<span>Kesinti</span></button>`}
      ${pr.bakiye > 0.009 && cikti ? `<button class="uyg" data-pis="odeme">${uygIkon('tahsilat', 'yesil')}<span>Kalanı öde</span></button>` : ''}
      <button class="uyg" id="p_ekstre">${uygIkon('rapor', 'mor')}<span>Ekstre</span></button>
      <button class="uyg" id="p_duz">${uygIkon('duzenle', 'mavi')}<span>Düzenle</span></button>
      ${cikti ? '' : `<button class="uyg" id="p_cik">${uygIkon('kapat', 'kirmizi')}<span>İşten çıkış</span></button>`}</div>
    <div class="kart"><h2>Hesap hareketleri <small class="soluk">(maaş her ay ${pr.maas_gunu}. gün kendiliğinden yazılır)</small></h2>
    ${tablo([
      { b: 'Tarih', d: x => tarih(x.tarih) },
      { b: 'İşlem', d: x => `<span class="etiket ${x.tur === 'hakedis' || x.tur === 'prim' ? 'mavi' : x.tur === 'kesinti' ? 'kirmizi' : 'yesil'}">${PH_AD[x.tur]}</span>` },
      { b: 'Açıklama', d: x => esc([x.aciklama, x.hesap_ad].filter(Boolean).join(' · ')) },
      { b: 'Hak etti', s: 'sag', d: x => x.tur === 'hakedis' || x.tur === 'prim' ? (x.tutar ? para(x.tutar) : '<span class="soluk">iptal</span>') : '' },
      { b: 'Ödendi / düşüldü', s: 'sag', d: x => x.tur !== 'hakedis' && x.tur !== 'prim' ? para(x.tutar) : '' },
      { b: '', s: 'sag', d: x => x.tutar ? `<button class="kucuk tehlike" data-phsil="${x.id}" title="${x.tur === 'hakedis' ? 'Bu ayın maaşını iptal et (ör. ücretsiz izin)' : 'Kaydı sil'}">${x.tur === 'hakedis' ? 'İptal' : 'Sil'}</button>` : '' },
    ], pr.hareketler, { bos: 'Henüz hareket yok. Maaş günü gelince hak ediş kendiliğinden yazılır.' })}</div>`;
  $$('[data-pis]').forEach(b => b.onclick = async () => { if (await personelIslem(pr, b.dataset.pis)) yenile(); });
  $('#p_ekstre').onclick = () => personelEkstre(pr.id);
  $('#p_duz').onclick = async () => { const r = await personelFormu(pr); if (r === 'silindi') location.hash = '#/personel'; else if (r) yenile(); };
  if ($('#p_cik')) $('#p_cik').onclick = async () => { if (await personelCikis(pr)) yenile(); };
  if ($('#p_geri')) $('#p_geri').onclick = async () => { if (await eminMisin('İşten çıkış geri alınsın mı? Personel yeniden çalışan olur, maaşları yazılmaya devam eder.', { evet: 'Evet, geri al' })) { await dene(() => POST(`personel/${pr.id}/geri-al-cikis`, {})); yenile(); } };
  $$('[data-phsil]').forEach(b => b.onclick = async () => {
    const x = pr.hareketler.find(h => h.id === +b.dataset.phsil);
    if (!(await eminMisin(x.tur === 'hakedis' ? 'Bu ayın maaş hak edişi iptal edilsin mi? (ör. ücretsiz izin)' : `${PH_AD[x.tur]} kaydı silinsin mi?${x.hareket_id ? ' Kasadan / bankadan çıkan para geri girer.' : ''}`, { kod: true, evet: 'Evet' }))) return;
    await dene(() => DEL('personel-hareket/' + x.id)); yenile(); });
}

/* ------------------------------------------------------------------ Krediler: taksit planı, ödeme, yaklaşan taksitler */
const ayEkleT = (t, n) => { const d = new Date(t + 'T00:00:00'); const g = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(g, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function sayfaKrediler() {
  const lst = await GET('krediler');
  const kalan = lst.reduce((t, k) => t + k.kalan, 0);
  const ay = bugun().slice(0, 7);
  const buAy = lst.flatMap(k => k.taksitler).filter(t => !t.odeme_tarihi && t.vade.slice(0, 7) <= ay);
  icerik().innerHTML = `<div class="ust"><h1>Krediler</h1><button class="ana" id="k_yeni">+ Yeni kredi</button></div>
    <div class="izgara" style="margin-bottom:14px">
      ${ozetR('kirmizi', 'banka', 'Toplam kalan kredi borcu', para(kalan))}${ozetR('turuncu', 'takvim', 'Bu ay (ve geciken) ödenecek', para(buAy.reduce((t, x) => t + x.tutar, 0)), `${buAy.length} taksit`)}
      ${ozetR('mor', 'liste', 'Kredi sayısı', `${lst.filter(k => k.kalan > 0.009).length} açık · ${lst.length} toplam`)}</div>
    <p class="soluk" style="font-size:12.5px;margin:-4px 0 12px">Ödenen taksit, seçilen kasadan / bankadan çıkar; gider sayılmaz (kâr raporunu etkilemez). Yaklaşan taksitler ana sayfadaki "Önümüzdeki 30 gün" kutusunda görünür.</p>
    ${lst.length ? lst.map(k => `<details class="kart kredi-kart" ${k.kalan > 0.009 ? 'open' : ''}><summary>
        <span class="kr-ad"><b>${esc(k.ad)}</b> <small class="soluk">${esc([k.banka, k.hesap_ad && 'ödeme: ' + k.hesap_ad].filter(Boolean).join(' · '))}</small></span>
        <span class="kr-ilerleme"><span style="width:${k.taksitler.length ? k.odenen_sayi / k.taksitler.length * 100 : 0}%"></span></span>
        <span class="kr-ozet">${k.odenen_sayi}/${k.taksitler.length} taksit · kalan <b class="negatif">${para(k.kalan)}</b>${k.sonraki ? ` · sonraki ${tarih(k.sonraki.vade)}` : ' · <b class="pozitif">bitti ✓</b>'}</span></summary>
      <table class="tablo kr-tablo"><thead><tr><th>#</th><th>Vade</th><th class="sag">Tutar</th><th>Durum</th><th></th></tr></thead><tbody>
      ${k.taksitler.map(t => `<tr><td>${t.sira}</td><td class="${!t.odeme_tarihi && t.vade < bugun() ? 'negatif kalin' : ''}">${tarih(t.vade)}</td><td class="sag"><b>${para(t.tutar)}</b></td>
        <td>${t.odeme_tarihi ? `<span class="etiket yesil">Ödendi ${tarih(t.odeme_tarihi)}</span> <small class="soluk">${esc(t.hesap_ad || '')}</small>`
          : t.vade < bugun() ? '<span class="etiket kirmizi">Gecikti</span>' : '<span class="etiket">Bekliyor</span>'}</td>
        <td class="sag">${t.odeme_tarihi ? `<button class="kucuk" data-tgeri="${t.id}">Geri al</button>`
          : `<button class="kucuk yesil" data-tode="${t.id}" data-k="${k.id}">Öde</button> <button class="kucuk" data-tduz="${t.id}" data-k="${k.id}">Düzenle</button> <button class="kucuk tehlike" data-tsil="${t.id}" data-k="${k.id}">Sil</button>`}</td></tr>`).join('')}
      </tbody></table>
      <div style="text-align:right;margin-top:6px"><button class="kucuk" data-tekle="${k.id}">+ Taksit ekle</button> ${k.odenen_sayi ? '' : `<button class="kucuk tehlike" data-ksil="${k.id}">Krediyi sil</button>`}</div></details>`).join('')
      : '<div class="kart"><div class="bos">Henüz kredi yok. "+ Yeni kredi" ile taksit planını girin; taksitler ana sayfada vaktinde görünür.</div></div>'}`;
  $('#k_yeni').onclick = async () => { if (await krediFormu()) yenile(); };
  const bul = (kid, tid) => (lst.find(k => k.id === kid) || { taksitler: [] }).taksitler.find(t => t.id === tid);
  $$('[data-tode]').forEach(b => b.onclick = async () => { const k = lst.find(x => x.id === +b.dataset.k); if (await taksitOde(k, bul(k.id, +b.dataset.tode))) yenile(); });
  $$('[data-tduz]').forEach(b => b.onclick = async () => { if (await taksitDuzenle(bul(+b.dataset.k, +b.dataset.tduz))) yenile(); });
  $$('[data-tsil]').forEach(b => b.onclick = async () => { const t = bul(+b.dataset.k, +b.dataset.tsil);
    if (!(await eminMisin(`${t.sira}. taksit (${tarih(t.vade)} · ${para(t.tutar)}) silinsin mi?\nKalan kredi borcu bu kadar azalır. Kasadan ya da bankadan para çıkmaz.`, { kod: true }))) return;
    await dene(() => DEL('kredi-taksit/' + t.id)); bildir('Taksit silindi.'); yenile(); });
  $$('[data-tekle]').forEach(b => b.onclick = async () => { const k = lst.find(x => x.id === +b.dataset.tekle), son = k.taksitler[k.taksitler.length - 1];
    const n = k.taksitler.length, ayNo = x => +x.vade.slice(0, 4) * 12 + +x.vade.slice(5, 7) - 1, ara = n > 1 ? Math.max(1, ayNo(son) - ayNo(k.taksitler[n - 2])) : 1;  // taksit aralığı kaç aysa o kadar sonra
    const ay2 = ayNo(son) + ara, y = Math.floor(ay2 / 12), a = ay2 % 12, v = new Date(y, a, Math.min(+son.vade.slice(8, 10), new Date(y, a + 1, 0).getDate()));
    const r = await formModal({ baslik: 'Taksit ekle: ' + k.ad, alanlar: [{ ad: 'vade', etiket: 'Vade', tip: 'date', zorunlu: true }, { ad: 'tutar', etiket: 'Tutar', tip: 'para', zorunlu: true }],
      degerler: { vade: `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`, tutar: son.tutar }, kaydet: d => POST(`krediler/${k.id}/taksit`, d) });
    if (r) { bildir('Taksit eklendi.'); yenile(); } });
  $$('[data-tgeri]').forEach(b => b.onclick = async () => {
    if (!(await eminMisin('Taksit ödemesi geri alınsın mı? Hesaptan çıkan para geri girer, taksit yeniden "bekliyor" olur.', { evet: 'Evet, geri al' }))) return;
    await dene(() => POST(`kredi-taksit/${b.dataset.tgeri}/geri-al`, {})); yenile(); });
  $$('[data-ksil]').forEach(b => b.onclick = async () => {
    if (!(await eminMisin('Kredi ve tüm taksit planı silinsin mi?', { kod: true }))) return;
    await dene(() => DEL('krediler/' + b.dataset.ksil)); yenile(); });
}
async function krediFormu() {
  const hesaplar = (await hesapListesi()).filter(h => h.tur === 'banka' || h.tur === 'kasa');
  return new Promise(resolve => {
    let plan = [];
    const m = modalAc({
      baslik: 'Yeni kredi', genis: true,
      govde: `<div class="alanlar" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div style="grid-column:span 2"><label>Kredi adı</label><input id="kr_ad" placeholder="ör. Ziraat işletme kredisi"></div>
        <div><label>Banka</label><input id="kr_banka" placeholder="ör. Ziraat Bankası"></div>
        <div><label>Taksitlerin ödeneceği hesap</label><select id="kr_hesap"><option value="">— seçin —</option>${hesaplar.map(h => `<option value="${h.id}">${esc(h.ad)}</option>`).join('')}</select></div>
        <div><label>Taksit tutarı</label><input id="kr_taksit" class="hesap" inputmode="decimal"></div>
        <div><label>Taksit sayısı</label><input id="kr_sayi" inputmode="numeric" value="12"></div>
        <div><label>İlk taksit tarihi</label><input type="date" id="kr_ilk" value="${ayEkleT(bugun(), 1)}"></div>
        <div><label>Aralık</label><select id="kr_aralik"><option value="1">Her ay</option><option value="3">3 ayda bir</option><option value="6">6 ayda bir</option></select></div>
        <div><label>Çekilen tutar (isteğe bağlı)</label><input id="kr_anapara" class="hesap" inputmode="decimal"></div>
        <div style="grid-column:1/-1"><label class="onay"><input type="checkbox" id="kr_giris"> Çekilen para seçilen hesaba <b>şimdi</b> girsin (yeni kullandığım kredi)</label>
          <small class="soluk">Eski bir krediyi girerken işaretlemeyin; para zaten hesabınızda.</small></div></div>
        <div id="kr_plan" style="margin-top:10px"></div>`,
      dugmeler: [
        { metin: 'Vazgeç', tikla: k => { k(); resolve(null); } },
        { metin: 'Krediyi kaydet', sinif: 'ana', tikla: async (kapat, el) => {
          const govde = { ad: $('#kr_ad', el).value.trim(), banka: $('#kr_banka', el).value.trim(), hesap_id: $('#kr_hesap', el).value || null,
            anapara: hesapla($('#kr_anapara', el).value) || 0, giris: $('#kr_giris', el).checked, taksitler: plan };
          if (!govde.ad) { bildir('Kredi adını yazın.', true); $('#kr_ad', el).focus(); return; }
          if (!plan.length) { bildir('Taksit tutarı ve sayısını girin.', true); $('#kr_taksit', el).focus(); return; }
          if (govde.giris && !govde.hesap_id) { bildir('Paranın gireceği hesabı seçin.', true); return; }
          try { const r = await POST('krediler', govde); kapat(); bildir('Kredi kaydedildi.'); resolve(r); } catch (e) { bildir(e.message, true); }
        } },
      ],
      kapaninca: () => resolve(null),
    });
    const el = m.arka;
    const planCiz = () => {
      const tutar = hesapla($('#kr_taksit', el).value) || 0, sayi_ = Math.min(360, parseInt($('#kr_sayi', el).value) || 0);
      const ilk = $('#kr_ilk', el).value, aralik = +$('#kr_aralik', el).value;
      plan = tutar > 0 && sayi_ > 0 && ilk ? Array.from({ length: sayi_ }, (_, i) => ({ vade: ayEkleT(ilk, i * aralik), tutar })) : [];
      $('#kr_plan', el).innerHTML = plan.length ? `<b>Taksit planı</b> <small class="soluk">(${plan.length} taksit · toplam ${para(plan.reduce((t, x) => t + x.tutar, 0))}; kayıttan sonra her taksit ayrıca düzenlenebilir)</small>
        <div class="kr-plan">${plan.map((t, i) => `<span>${i + 1}. ${tarih(t.vade)} · <b>${para(t.tutar)}</b></span>`).join('')}</div>` : '<small class="soluk">Taksit tutarı ve sayısını yazınca plan burada görünür.</small>';
    };
    ['#kr_taksit', '#kr_sayi', '#kr_ilk', '#kr_aralik'].forEach(q => { $(q, el).addEventListener('input', planCiz); $(q, el).addEventListener('change', planCiz); });
    planCiz(); setTimeout(() => $('#kr_ad', el).focus(), 50);
  });
}
async function taksitOde(k, t) {
  const hesaplar = await hesapListesi();
  return new Promise(resolve => {
    modalAc({
      baslik: `Taksit öde: ${k.ad} · ${t.sira}. taksit`,
      govde: `<div class="alanlar" style="grid-template-columns:1fr 1fr">
        <div><label>Ödeme tarihi</label><input type="date" id="to_tarih" value="${bugun()}"></div>
        <div><label>Tutar</label><input id="to_tutar" class="hesap" inputmode="decimal" value="${sayiYaz(t.tutar, 2)}"></div>
        <div style="grid-column:1/-1"><label>Paranın çıktığı hesap</label><select id="to_hesap">${hesaplar.map(h => `<option value="${h.id}" ${h.id === k.hesap_id ? 'selected' : ''}>${esc(h.ad)} (${HESAP_TUR[h.tur] || h.tur} · ${para(h.bakiye)})</option>`).join('')}</select></div></div>`,
      dugmeler: [
        { metin: 'Vazgeç', tikla: kp => { kp(); resolve(null); } },
        { metin: 'Ödendi olarak kaydet', sinif: 'yesil', tikla: async (kp, el) => {
          if (!(await eksiKasaSor([{ hesap_id: $('#to_hesap', el).value, tutar: hesapla($('#to_tutar', el).value) }]))) return;
          try { const r = await POST(`kredi-taksit/${t.id}/ode`, { tarih: $('#to_tarih', el).value, tutar: hesapla($('#to_tutar', el).value), hesap_id: $('#to_hesap', el).value });
            kp(); bildir('Taksit ödemesi kaydedildi.'); resolve(r); } catch (e) { bildir(e.message, true); }
        } },
      ],
      kapaninca: () => resolve(null),
    });
  });
}
async function taksitDuzenle(t) {
  return new Promise(resolve => {
    modalAc({
      baslik: `Taksiti düzenle: ${t.sira}. taksit`,
      govde: `<div class="alanlar" style="grid-template-columns:1fr 1fr"><div><label>Vade</label><input type="date" id="td_vade" value="${t.vade}"></div>
        <div><label>Tutar</label><input id="td_tutar" class="hesap" inputmode="decimal" value="${sayiYaz(t.tutar, 2)}"></div></div>`,
      dugmeler: [
        { metin: 'Vazgeç', tikla: kp => { kp(); resolve(null); } },
        { metin: 'Kaydet', sinif: 'ana', tikla: async (kp, el) => {
          try { const r = await PUT(`kredi-taksit/${t.id}`, { vade: $('#td_vade', el).value, tutar: hesapla($('#td_tutar', el).value) }); kp(); resolve(r); } catch (e) { bildir(e.message, true); }
        } },
      ],
      kapaninca: () => resolve(null),
    });
  });
}

/* Açık "Diğer ▾" menülerini kapatır; gövdeye taşınmış menüyü satırına geri koyar, satırı kalmadıysa kaldırır */
function cekMenuKapat() {
  $$('.cek-menu').forEach(m => {
    m.hidden = true;
    if (m.parentElement === document.body) { if (m._td && m._td.isConnected) m._td.appendChild(m); else m.remove(); }
  });
}
function cekMenuDinle() {
  if (window.CEK_MENU_KAPAT) return;
  window.CEK_MENU_KAPAT = true;
  document.addEventListener('click', cekMenuKapat); document.addEventListener('scroll', cekMenuKapat, true); window.addEventListener('hashchange', cekMenuKapat);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') cekMenuKapat(); });
}
function cekMenuYer(menu, ac) {
  const r = olcu(ac), h = menu.offsetHeight, y = innerHeight / ZOOM();
  menu.style.left = Math.max(8, r.right - menu.offsetWidth) + 'px'; menu.style.top = (r.bottom + h + 8 > y ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
}
/* Liste satırındaki "Diğer ▾": ogeler = [[yazı, iş, sınıf]] */
function digerMenu(dugme, ogeler, ekSinif = '') {
  const acikti = dugme.getAttribute('aria-expanded') === 'true';
  cekMenuKapat(); $$('[data-bdiger][aria-expanded]').forEach(x => x.removeAttribute('aria-expanded'));
  if (acikti) return;
  cekMenuDinle();
  const m = document.createElement('div'); m.className = 'cek-menu diger-menu ' + ekSinif;
  ogeler.forEach(([yazi, is, sinif]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'kucuk ' + (sinif || ''); if (/^</.test(yazi)) { b.innerHTML = yazi; b.dataset.ikonlu = ''; } else b.textContent = yazi;
    b.onclick = e => { e.stopPropagation(); cekMenuKapat(); dugme.removeAttribute('aria-expanded'); is(); };
    m.appendChild(b);
  });
  document.body.appendChild(m); dugme.setAttribute('aria-expanded', 'true'); ikonla();
  cekMenuYer(m, dugme);
}
document.addEventListener('click', () => $$('[data-bdiger][aria-expanded]').forEach(x => x.removeAttribute('aria-expanded')));
/* gom = { kok, c }: cari sayfasının içinde, yalnız o carinin kayıtları. Genel sayfada gom yok. */
async function sayfaCekler(q = {}, gom = null) {
  if (!gom && q.cari) { location.replace(`#/cari/${+q.cari}?p=cek&yon=${q.yon || 'alinan'}${q.tur ? '&tur=' + q.tur : ''}`); return; }
  const gc = gom && gom.c;
  const hepsi = gom ? await GET('cekler?cari_id=' + gc.id) : null, ciroVar = gom && hepsi.some(k => k.cari_id !== gc.id);
  // yon 'ciro': başka carinin çeki olup bu cariye ciro edilenler (yalnız cari içinde)
  const yonler = gom ? ['alinan', 'verilen', ...(ciroVar ? ['ciro'] : [])] : ['alinan', 'verilen'];
  const yon = yonler.includes(q.yon) ? q.yon : gom ? (hepsi.some(k => k.cari_id === gc.id && k.yon === 'alinan') ? 'alinan' : hepsi.some(k => k.cari_id === gc.id && k.yon === 'verilen') ? 'verilen' : ciroVar ? 'ciro' : gc.tip === 'tedarikci' ? 'verilen' : 'alinan') : 'alinan';
  let turSec = q.tur !== undefined ? q.tur : gom ? '' : (localStorage.getItem('cek_tur') || '');
  const liste = gom ? hepsi.filter(k => yon === 'ciro' ? k.cari_id !== gc.id : k.cari_id === gc.id && k.yon === yon) : await GET('cekler?yon=' + yon);
  const YON_AD = { alinan: 'Alınan', verilen: 'Verilen', ciro: 'Bu cariye ciro' }, kok = gom ? gom.kok : icerik();
  if (gom && !document.contains(kok)) return;
  kok.innerHTML = `
    ${gom ? serit('turkuaz', `#/cari/${gc.id}`, 'Cari sayfası', 'Çek / Senet', '<button class="serit-yeni" data-ikonlu id="yeni">+ Yeni çek / senet</button>') + '<div class="kart cp-kart">' : `
    <div class="ust"><h1>Çek / Senet</h1><a class="btn" href="#/listeler?t=cekler">Liste yazdır</a><button id="c_gonder">Yazdır / Gönder</button>
      <button class="renkli r-mor" id="toplu">Toplu çek / senet bordrosu</button><button class="ana" id="yeni">+ Yeni çek / senet</button></div>
    <div class="sekmeler"><a href="#/cekler?yon=alinan" class="${yon === 'alinan' ? 'aktif' : ''}">Alınan (müşteri)</a><a href="#/cekler?yon=verilen" class="${yon === 'verilen' ? 'aktif' : ''}">Verilen (tedarikçi)</a></div>
    <div class="cek-ozet" id="cek_ozet"></div>`}
    <div class="arac">${gom ? `<span class="mini-secim cek-tur cek-yon" title="Alınan mı, verilen mi?">${yonler.map(y => `<button class="kucuk ${yon === y ? 'secili' : ''}" data-cyon="${y}" data-ikonlu>${YON_AD[y]}</button>`).join('')}</span>` : ''}
      <span class="mini-secim cek-tur" title="Listede ne görünsün?">${[['', 'Hepsi'], ['cek', 'Çekler'], ['senet', 'Senetler']].map(([k, ad2]) =>
        `<button class="kucuk ${turSec === k ? 'secili' : ''}" data-ctur="${k}" data-ikonlu>${ad2}</button>`).join('')}</span>
      <select id="durum" aria-label="Durum"><option value="portfoyde">${yon === 'verilen' ? 'Ödenecekler' : 'Portföydekiler (elimizde)'}</option><option value="">${gom ? 'Bütün durumlar' : 'Tümü'}</option>
      ${Object.entries(CEK_DURUM).filter(([k]) => k !== 'portfoyde' && (yon !== 'verilen' || k !== 'tahsilde')).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
      ${siralaSecimi('cekler', [['vade', 'Vadeye göre'], ['yeni', 'Son eklenen önce'], ['eski', 'İlk eklenen önce'], ['tutar', 'Tutara göre']])}
      ${gom ? '<span class="cp-sag"><button class="kucuk" id="c_excel">Excel</button><button class="kucuk" id="c_gonder">Yazdır / Gönder</button></span>' : ''}</div>
    ${gom ? '<div class="cek-ozet" id="cek_ozet"></div>' : ''}
    <div id="liste" class="cek-tablo"></div>${gom ? '</div>' : ''}`;
  // Cari içinde süzgeç adreste tutulur: işlemden sonra ya da geri dönünce aynı görünüm gelir
  const adres = (y = yon, d = $('#durum').value) => `#/cari/${gc && gc.id}?p=cek&yon=${y}&tur=${turSec}&d=${d}`;
  const adresle = () => { if (!gom) return; history.replaceState(null, '', adres()); SON_ADRES = location.hash; acikCariAyarla({ id: gc.id, unvan: gc.unvan, adres: location.hash.slice(1) }, true); };
  let gorunen = [];
  const ciz = () => {
    const d = $('#durum').value, sira = siralamaOku(), ctur = turSec;
    const turde = liste.filter(c => !ctur || c.tur === ctur);
    const f = turde.filter(c => !d || c.durum === d);
    // Üstte özet: elimizdekiler ve bankaya tahsile verilenler (tıklayınca o bölüm açılır)
    const ozetKutu = (k, ikon, renk, ad2, alt) => { const l = turde.filter(c => c.durum === k);
      return `<button class="cek-ozet-kutu ${d === k ? 'secili' : ''}" data-ozet="${k}" data-ikonlu>${uygIkon(ikon, renk)}<span><small>${ad2}</small><b>${para(l.reduce((t, c) => t + c.tutar, 0))}</b><em>${l.length} adet · ${alt}</em></span></button>`; };
    $('#cek_ozet').innerHTML = yon === 'ciro' ? '' : yon === 'alinan'
      ? ozetKutu('portfoyde', 'kasa', 'mavi', 'Portföydekiler', 'elimizde, kasamızda') + ozetKutu('tahsilde', 'banka', 'turuncu', 'Bankaya tahsile gönderilenler', 'bankada, tahsil bekliyor')
        + ozetKutu('ciro_edildi', 'kisiler', 'mor', 'Ciro edilenler', 'tedarikçiye verildi') + ozetKutu('tahsil_edildi', 'tahsilat', 'yesil', 'Tahsil edilenler', 'parası alındı')
      : ozetKutu('portfoyde', 'odeme', 'kirmizi', 'Ödenecekler', 'vadesi bekleniyor') + ozetKutu('odendi', 'onay', 'yesil', 'Ödenenler', 'kapandı');
    $$('[data-ozet]').forEach(b => b.onclick = () => { $('#durum').value = gom && d === b.dataset.ozet ? '' : b.dataset.ozet; ciz(); adresle(); });
    f.sort(SIRA[sira] || (sira === 'tutar' ? (a, b) => b.tutar - a.tutar : (a, b) => a.vade.localeCompare(b.vade) || a.id - b.id));
    $('#liste').innerHTML = tablo([
      { b: 'Vade', d: c => `<b class="${['portfoyde', 'tahsilde'].includes(c.durum) && c.vade < bugun() ? 'negatif' : ''}">${tarih(c.vade)}</b>` },
      { b: 'Tür', d: c => c.tur === 'cek' ? 'Çek' : 'Senet' },
      ...(gom && yon !== 'ciro' ? [] : [{ b: 'Cari', d: c => `<span class="ct-kes" title="${esc(c.cari_unvan)}">${esc(c.cari_unvan)}</span>` + (c.ciro_cari_unvan ? `<small class="soluk ct-kes">→ ${esc(c.ciro_cari_unvan)}</small>` : '') }]),
      { b: 'No / Banka', d: c => esc([c.no, c.banka].filter(Boolean).join(' · ')) + ciroZinciriHtml(c) },
      { b: 'Tutar', s: 'sag', d: c => `<b>${para(c.tutar)}</b>` },
      { b: 'Eklendi', d: c => `<small class="soluk" title="${esc(zaman(c.olusturma))}">${tarih(String(c.olusturma || '').slice(0, 10))}</small>` },
      { b: 'Durum', d: c => etiket(...(c.durum === 'portfoyde' && c.yon === 'verilen' ? ['Ödenecek', 'mavi'] : CEK_DURUM[c.durum])) + (gom && yon !== 'ciro' && c.ciro_cari_unvan ? `<small class="soluk ct-kes" title="${esc(c.ciro_cari_unvan)}">→ ${esc(c.ciro_cari_unvan)}</small>` : '') + (c.hesap_ad ? `<br><small class="soluk">${esc(c.hesap_ad)}</small>` : '') },
      { b: '', s: 'sag', d: c => (c.durum === 'portfoyde'
        ? (c.yon === 'alinan'
          ? `<button class="kucuk yesil" data-i="tahsil" data-id="${c.id}">Tahsil</button> <button class="kucuk t-turuncu" data-i="tahsile_gonder" data-id="${c.id}" title="Bankaya tahsile gönder">Bankaya ver</button> <button class="kucuk" data-i="ciro" data-id="${c.id}">Ciro</button> <button class="kucuk" data-i="karsiliksiz" data-id="${c.id}">Karşılıksız</button> <button class="kucuk" data-i="iade" data-id="${c.id}">İade</button> <button class="kucuk" data-i="duzenle" data-id="${c.id}">Düzenle</button>`
          : `<button class="kucuk yesil" data-i="ode" data-id="${c.id}">Ödendi</button> <button class="kucuk" data-i="iade" data-id="${c.id}">İade</button> <button class="kucuk" data-i="duzenle" data-id="${c.id}">Düzenle</button>`)
        : c.durum === 'tahsilde'
          ? `<button class="kucuk yesil" data-i="tahsil" data-id="${c.id}">Tahsil</button> <button class="kucuk" data-i="karsiliksiz" data-id="${c.id}">Karşılıksız</button> <button class="kucuk" data-i="geri_al" data-id="${c.id}" title="Bankadan geri al, portföye döndür">Portföye al</button>`
          : `<button class="kucuk" data-i="geri_al" data-id="${c.id}">Geri al</button>`) + (c.tur === 'senet' ? ` <button class="kucuk t-mor" data-i="bono" data-id="${c.id}" title="TTK'ya uygun bono çıktısı">📜 Bono</button>` : '') + ` <button class="kucuk" data-i="yazdir" data-id="${c.id}">Yazdır</button> <button class="kucuk" data-i="evrak" data-id="${c.id}" title="Çekin görseli / evrakları">📎</button>` },
    ], f, { bos: 'Kayıt yok.', alt: f.length ? [{ d: f.length + ' adet' }, {}, ...(gom && yon !== 'ciro' ? [] : [{}]), {}, { s: 'sag', d: para(f.reduce((s, c) => s + c.tutar, 0)) }, {}, {}, {}] : null });
    // Satırda ilk iki işlem görünür; kalanlar "Diğer ▾" menüsünde (ekranda sabit konumlu, tablo kesmez)
    $$('#liste tbody tr').forEach(tr => {
      const td = tr.lastElementChild, d = [...td.querySelectorAll('button[data-i]')];
      if (d.length < 4) return;
      const menu = document.createElement('div'); menu.className = 'cek-menu'; menu.hidden = true;
      d.slice(2).forEach(x => menu.appendChild(x));
      $$('[data-i="evrak"]', menu).forEach(x => { x.textContent = '📎 Evraklar'; });
      const ac = document.createElement('button'); ac.className = 'kucuk cek-diger'; ac.type = 'button'; ac.textContent = 'Diğer ▾'; ac.setAttribute('data-ikonlu', '');
      [...td.childNodes].forEach(n => { if (n.nodeType === 3) n.remove(); });
      td.append(ac, menu);
      ac.onclick = e => {
        e.stopPropagation(); const acik = !menu.hidden; cekMenuKapat(); if (acik) return;
        menu._td = td; document.body.appendChild(menu); menu.hidden = false;  // gövdeye taşınır: animasyonlu sayfanın içinde konumu kayıyordu
 const r = olcu(ac), h = menu.offsetHeight, y = innerHeight / ZOOM();
        menu.style.left = Math.max(8, r.right - menu.offsetWidth) + 'px'; menu.style.top = (r.bottom + h + 8 > y ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
      };
    });
    cekMenuDinle();
    gorunen = f;
    $$('#liste [data-i], .cek-menu [data-i]').forEach(b => b.onclick = async () => {
      const c = liste.find(x => x.id === +b.dataset.id), i = b.dataset.i;
      let ok;
      if (i === 'yazdir') { cekGonder(c); return; }
      if (i === 'bono') { bonoYazdir([c]); return; }
      if (i === 'evrak') { evrakPenceresi('cek', c.id, `${c.tur === 'senet' ? 'Senet' : 'Çek'} ${c.no || ''} · ${c.cari_unvan}`); return; }
      if (i === 'duzenle') ok = await cekFormu(c);
      else if (i === 'geri_al') {
        if (c.durum === 'tahsilde' ? !(await eminMisin('Bu çek / senet bankadan geri alınıp portföye döndürülsün mü?\nCari ve banka bakiyesi değişmez.', { evet: 'Evet, geri al' })) : !(await cekGeriAlOnay(c))) return;
        ok = await dene(() => POST(`cekler/${c.id}/islem`, { islem: 'geri_al' }));
      }
      else ok = await cekIslem(c, i);
      if (ok) { bildir('Kaydedildi.'); yenile(); }
    });
  };
  $('#durum').onchange = () => { ciz(); adresle(); };
  $$('[data-cyon]').forEach(b => b.onclick = () => { location.hash = adres(b.dataset.cyon, ''); });
  if (gom) $('#durum').value = '';
  $('#sirala').onchange = ciz;
  $$('[data-ctur]').forEach(b => b.onclick = () => { turSec = b.dataset.ctur; if (!gom && q.tur === undefined) localStorage.setItem('cek_tur', b.dataset.ctur); $$('[data-ctur]').forEach(x => x.classList.toggle('secili', x === b)); ciz(); adresle(); });
  if (q.d && [...$('#durum').options].some(o => o.value === q.d)) $('#durum').value = q.d;
  // Cari ekstresinden "Git" ile gelindiyse: o çek, durumu ne olursa olsun listede bulunup vurgulanır
  const hedefCek = q.cek ? liste.find(c => c.id === +q.cek) : null;
  if (hedefCek) { $('#durum').value = hedefCek.durum; if ((turSec || hedefCek.tur) !== hedefCek.tur) { turSec = ''; if (!gom) localStorage.removeItem('cek_tur'); $$('[data-ctur]').forEach(x => x.classList.toggle('secili', !x.dataset.ctur)); } }
  $('#yeni').onclick = async () => { if (await cekFormu(gom ? { yon: yon === 'verilen' ? 'verilen' : 'alinan', cari_id: gc.id } : { yon })) yenile(); };
  if ($('#toplu')) $('#toplu').onclick = async () => { if (await cekBordrosu({ yon })) yenile(); };
  $('#c_gonder').onclick = () => sayfaGonder((gom ? `${gc.unvan} · ` : '') + (yon === 'ciro' ? 'Ciro edilen çek / senet listesi' : yon === 'alinan' ? 'Alınan çek / senet listesi' : 'Verilen çek / senet listesi'), $('#liste'));
  if (gom) $('#c_excel').onclick = () => gorunen.length ? dene(() => cpExcel('Çek senet listesi', gc, CP_CEK(gc), gorunen)) : bildir('Listede kayıt yok.', true);
  ciz();
  if (hedefCek) {
    const dg = $(`#liste [data-id="${hedefCek.id}"]`), tr = dg && dg.closest('tr');
    if (tr) { tr.classList.add('vurgulu-satir'); setTimeout(() => tr.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80); }
  }
}

// ------------------------------------------------------------------ Raporlar
const RAPOR_SEK = [['karzarar', 'Kâr / Zarar', 'yesil', 'grafik'], ['hesap', 'Kasa / Banka / POS', 'mavi', 'banka'], ['kdv', 'KDV özeti', 'mor', 'rapor'], ['stok', 'Stok değeri', 'turuncu', 'stok'],
  ['cari', 'Cari bakiyeler', 'turkuaz', 'kisiler'], ['listeler', 'Liste çıktıları', 'lacivert', 'liste']];
const raporGit = k => k === 'listeler' ? '#/listeler' : '#/raporlar?r=' + k;
async function sayfaRaporlar(q = {}) {
  const sekme = q.r || 'karzarar';
  const SEK = RAPOR_SEK;
  icerik().innerHTML = `<div class="ust"><h1>Raporlar ve listeler</h1><button id="r_gonder">Yazdır / Gönder</button></div>
    ${renkSekme(SEK, sekme, raporGit)}<div id="rapor"></div>`;
  const el = $('#rapor');
  $('#r_gonder').onclick = () => sayfaGonder((SEK.find(s => s[0] === sekme) || [, 'Rapor'])[1] + ' raporu', el);
  if (sekme === 'karzarar') {
    const bas = q.bas || bugun().slice(0, 8) + '01', bit = q.bit || bugun();
    const r = await GET(`rapor/kar-zarar?bas=${bas}&bit=${bit}`);
    const satir = (ad, v, sinif = '') => `<tr><td class="${sinif}">${ad}</td><td class="sag ${sinif}">${para(v)}</td></tr>`;
    el.innerHTML = `<div class="arac"><label style="margin:0">Başlangıç</label><input type="date" id="bas" value="${bas}"><label style="margin:0">Bitiş</label><input type="date" id="bit" value="${bit}">
      <button id="bu-ay">Bu ay</button><button id="bu-yil">Bu yıl</button></div>
      <div class="izgara-2"><div class="kart"><h2>Dönem sonucu (KDV hariç)</h2><table>
        ${satir('Net satışlar', r.net_satis)}
        ${r.bilinmeyen_satis ? `<tr><td class="negatif">Maliyeti bilinmeyen satışlar <small>(kâra katılmadı, aşağıda)</small></td><td class="sag negatif">${para(-r.bilinmeyen_satis)}</td></tr>` : ''}
        ${satir('Satılan malın maliyeti (ortalama alış)', -r.tahmini_maliyet)}${satir('Brüt kâr', r.brut_kar, 'kalin')}
        ${satir('Giderler', -r.gider_toplam)}${satir('Diğer gelirler', r.gelir_toplam)}
        <tr><td class="kalin" style="font-size:17px">Net kâr / zarar</td><td class="sag kalin ${r.net_kar < 0 ? 'negatif' : 'pozitif'}" style="font-size:17px">${para(r.net_kar)}</td></tr></table>
        <p class="soluk" style="font-size:13px">Maliyet, alış faturalarından hesaplanan <b>ağırlıklı ortalama alış fiyatı</b> × satılan miktardır (KDV hariç, iskonto düşülmüş).
          Alış faturası olmayan üründe ürün kartındaki alış fiyatı kullanılır.${r.kart_disi_satis ? ` Ürün kartına bağlı olmayan satırlar (${para(r.kart_disi_satis)}) maliyetsiz sayıldı.` : ''}</p>
        ${(r.bilinmeyen_urunler || []).length ? `<div class="uyari-kutu" style="margin-top:10px"><b>Maliyeti bilinmeyen satışlar: ${para(r.bilinmeyen_satis)}</b><br>
          <small>Bu ürünlerin alış faturası yok ve kartında alış fiyatı boş. Ürüne tıklayıp alış fiyatını girin ya da alış faturasını kaydedin; rapor kendiliğinden düzelir.</small>
          ${tablo([{ b: 'Ürün', d: x => `<b>${esc(x.ad)}</b>` }, { b: 'Satılan', s: 'sag', d: x => sayi(x.miktar) }, { b: 'Satış tutarı', s: 'sag', d: x => para(x.tutar) }],
            r.bilinmeyen_urunler, { link: x => '#/urun/' + x.urun_id })}</div>` : ''}
        <h2 style="margin-top:18px">Basit nakit bakışı</h2><table>${satir('Satışlar', r.net_satis)}${satir('Alışlar', -r.net_alis)}${satir('Giderler', -r.gider_toplam)}${satir('Diğer gelirler', r.gelir_toplam)}
        ${satir('Sonuç', r.nakit_sonuc, 'kalin')}</table></div>
      <div class="kart"><h2>Giderler</h2>${tablo([{ b: 'Kategori', d: g => esc(g.kategori) }, { b: 'Tutar', s: 'sag', d: g => para(g.tutar) }], r.giderler, { bos: 'Gider yok.' })}
        <h2 style="margin-top:18px">Diğer gelirler</h2>${tablo([{ b: 'Kategori', d: g => esc(g.kategori) }, { b: 'Tutar', s: 'sag', d: g => para(g.tutar) }], r.gelirler, { bos: 'Gelir yok.' })}</div></div>`;
    const git = (b, e) => { location.hash = `#/raporlar?r=karzarar&bas=${b}&bit=${e}`; };
    linkleriBagla(el);
    $('#bas').onchange = $('#bit').onchange = () => git($('#bas').value, $('#bit').value);
    $('#bu-ay').onclick = () => git(bugun().slice(0, 8) + '01', bugun());
    $('#bu-yil').onclick = () => git(bugun().slice(0, 5) + '01-01', bugun());
  } else if (sekme === 'hesap') {
    // Hangi kasaya / bankaya / POS'a / karta hangi dönemde ne kadar girip çıktığı
    const bas = q.bas || bugun().slice(0, 8) + '01', bit = q.bit || bugun();
    const r = await GET(`rapor/hesaplar?bas=${bas}&bit=${bit}`);
    const grup = (t, baslik) => {
      const lst = r.hesaplar.filter(h => h.tur === t);
      if (!lst.length) return '';
      return `<div class="kart"><h2>${baslik}</h2>${tablo([
        { b: 'Hesap', d: h => `<b>${esc(h.ad)}</b>${h.bagli_hesap_ad ? `<br><small class="soluk">${esc(h.bagli_hesap_ad)}</small>` : ''}${h.kart_no ? ` <small class="soluk">· ${esc(h.kart_no)}</small>` : ''}` },
        { b: 'İşlem sayısı', s: 'sag', d: h => h.adet },
        { b: t === 'pos' ? 'Çekilen (giriş)' : 'Giriş', s: 'sag', d: h => `<span class="pozitif">${para(h.giris)}</span>` },
        { b: t === 'kredi_karti' ? 'Harcanan (çıkış)' : 'Çıkış', s: 'sag', d: h => `<span class="negatif">${para(h.cikis)}</span>` },
        { b: 'Güncel bakiye', s: 'sag', d: h => `<b>${para(h.bakiye)}</b>` },
      ], lst, { link: h => `#/hesap/${h.id}?bas=${bas}&bit=${bit}`,
        alt: [{ d: 'Toplam' }, { s: 'sag', d: lst.reduce((s, h) => s + h.adet, 0) }, { s: 'sag', d: para(lst.reduce((s, h) => s + h.giris, 0)) }, { s: 'sag', d: para(lst.reduce((s, h) => s + h.cikis, 0)) }, {}] })}</div>`;
    };
    el.innerHTML = `<div class="arac"><label style="margin:0">Başlangıç</label><input type="date" id="bas" value="${bas}"><label style="margin:0">Bitiş</label><input type="date" id="bit" value="${bit}">
      <button id="bu-ay">Bu ay</button><button id="bu-yil">Bu yıl</button><small class="soluk">Satıra tıklayınca o hesabın bu dönemdeki hareketleri açılır.</small></div>
      ${grup('pos', 'POS cihazları — kartla tahsilatlar')}${grup('kredi_karti', 'Kredi kartları — kartla ödemeler')}${grup('banka', 'Banka hesapları')}${grup('kasa', 'Kasalar')}`;
    const git = (b, e) => { location.hash = `#/raporlar?r=hesap&bas=${b}&bit=${e}`; };
    $('#bas').onchange = $('#bit').onchange = () => git($('#bas').value, $('#bit').value);
    $('#bu-ay').onclick = () => git(bugun().slice(0, 8) + '01', bugun());
    $('#bu-yil').onclick = () => git(bugun().slice(0, 5) + '01-01', bugun());
    linkleriBagla(el);
  } else if (sekme === 'kdv') {
    const yil = q.yil || bugun().slice(0, 4);
    const r = await GET('rapor/kdv?yil=' + yil);
    const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const top = k => r.aylar.reduce((s, a) => s + a[k], 0);
    el.innerHTML = `<div class="arac"><label style="margin:0">Yıl</label><input type="number" id="yil" value="${yil}" style="width:100px"></div>
      <div class="kart"><h2>Aylık KDV</h2>${tablo([
        { b: 'Ay', d: a => AY[+a.ay.slice(5) - 1] },
        { b: 'Hesaplanan (satış)', s: 'sag', d: a => para(a.hesaplanan) },
        { b: 'İndirilecek (alış)', s: 'sag', d: a => para(a.indirilecek_alis) },
        { b: 'İndirilecek (gider)', s: 'sag', d: a => para(a.indirilecek_gider) },
        { b: 'Fark', s: 'sag', d: a => `<b class="${a.fark > 0 ? 'negatif' : 'pozitif'}">${para(a.fark)}</b>` },
      ], r.aylar, { alt: [{ d: 'Toplam' }, { s: 'sag', d: para(top('hesaplanan')) }, { s: 'sag', d: para(top('indirilecek_alis')) }, { s: 'sag', d: para(top('indirilecek_gider')) }, { s: 'sag', d: para(top('fark')) }] })}
      <p class="soluk" style="font-size:13px">Fark pozitifse ödenecek, negatifse devreden KDV'dir. Bu tablo iç takip içindir; beyanname için muhasebecinizin kayıtlarını esas alın.</p></div>
      <div class="kart"><h2>Oranlara göre (${yil})</h2>${tablo([
        { b: 'KDV oranı', d: o => '%' + sayi(o.oran) }, { b: 'Satış matrahı', s: 'sag', d: o => para(o.satis_matrah) }, { b: 'Satış KDV', s: 'sag', d: o => para(o.satis_kdv) },
        { b: 'Alış matrahı', s: 'sag', d: o => para(o.alis_matrah) }, { b: 'Alış KDV', s: 'sag', d: o => para(o.alis_kdv) }], r.oranlar, { bos: 'Bu yıl fatura yok.' })}</div>`;
    $('#yil').onchange = e => { location.hash = '#/raporlar?r=kdv&yil=' + e.target.value; };
  } else if (sekme === 'stok') {
    const r = await GET('rapor/stok');
    const lst = r.urunler.filter(u => u.aktif).sort((a, b) => trSirala(a.ad, b.ad));
    el.innerHTML = `<div class="izgara">${ozetR('turuncu', 'stok', 'Stok değeri (ortalama maliyetle)', para(r.alis_toplam))}${ozetR('yesil', 'grafik', 'Stok değeri (satış fiyatıyla)', para(r.satis_toplam))}</div>
      ${tablo([{ b: 'Ürün', d: u => esc(u.ad) }, { b: 'Stok', s: 'sag', d: u => `${sayi(u.stok)} ${esc(u.birim || '')}` },
        { b: 'Ortalama maliyet', s: 'sag', d: u => u.ort_maliyet != null ? para(u.ort_maliyet) : '<span class="negatif">bilinmiyor</span>' },
        { b: 'Son alış', s: 'sag', d: u => u.son_alis != null ? para(u.son_alis) : '<span class="soluk">—</span>' },
        { b: 'Maliyet değeri', s: 'sag', d: u => para(u.alis_deger) }, { b: 'Satış değeri', s: 'sag', d: u => para(u.satis_deger) }],
        lst, { link: u => '#/urun/' + u.id })}`;
    linkleriBagla(el);
  } else {
    const cariler = (await cariListesi()).filter(c => Math.abs(c.bakiye) > 0.005).sort((a, b) => b.bakiye - a.bakiye);
    const al = cariler.filter(c => c.bakiye > 0), bo = cariler.filter(c => c.bakiye < 0);
    const kol = [{ b: 'Cari', d: c => esc(c.unvan) }, { b: 'Telefon', d: c => esc(c.telefon) }, { b: 'Tutar', s: 'sag', d: c => `<b>${para(Math.abs(c.bakiye))}</b>` }];
    el.innerHTML = `<div class="izgara-2"><div class="kart"><h2>Alacaklarımız <span class="sag-ic pozitif">${para(al.reduce((s, c) => s + c.bakiye, 0))}</span></h2>${tablo(kol, al, { link: c => '#/cari/' + c.id, bos: 'Alacak yok.' })}</div>
      <div class="kart"><h2>Borçlarımız <span class="sag-ic negatif">${para(-bo.reduce((s, c) => s + c.bakiye, 0))}</span></h2>${tablo(kol, bo.reverse(), { link: c => '#/cari/' + c.id, bos: 'Borç yok.' })}</div></div>`;
    linkleriBagla(el);
  }
}

// ------------------------------------------------------------------ Ayarlar
/* --- Teslimat takip fişi: siparişin ilk hali, teslim edilen ve kalan; yapılan teslimatların dökümü --- */
async function teslimatlariYukle(b) {
  const kalemIdler = new Set(b.kalemler.map(k => k.id));
  const belgeler = await Promise.all((b.turetilen || []).map(d => GET('belgeler/' + d.id).catch(() => null)));
  const teslimatlar = belgeler.filter(Boolean).map(d => ({
    id: d.id, no: d.no, tur: d.tur, tarih: d.tarih,
    kalemler: d.kalemler.filter(k => kalemIdler.has(k.kaynak_kalem_id)),
  })).filter(d => d.kalemler.length).sort((x, y) => (x.tarih + x.id > y.tarih + y.id ? 1 : -1));
  return { ...b, _teslimatlar: teslimatlar };
}
function siparisTakipGovde(b, a, damgaMetni, S, urunHucre, b2 = () => '') {
  const tes = b._teslimatlar || [];
  const vz = b.kalemler.some(k => +k.iptal_miktar > 0);
  const top = b.kalemler.reduce((t, k) => ({ i: t.i + (+k.iptal_miktar || 0), s: t.s + (+k.miktar || 0), t: t.t + (+k.aktarilan || 0), k: t.k + Math.max(0, +k.kalan || 0),
    kt: t.kt + Math.max(0, +k.kalan || 0) * (+k.birim_fiyat || 0) }), { i: 0, s: 0, t: 0, k: 0, kt: 0 });
  const oran = top.s ? Math.min(100, Math.round(top.t / top.s * 100)) : 0;
  const durumAd = (DURUM[b.durum] || [b.durum || ''])[0];
  const fiyat = S.fiyat && !b._fiyatsiz;
  const satirlar = b.kalemler.map((k, i) => {
    const kalan = Math.max(0, +k.kalan || 0), bitti = kalan < 1e-9;
    return `<tr class="${yg(a, 'zebra') && i % 2 ? 'z' : ''}">${S.no ? `<td>${k.sira || i + 1}</td>` : ''}<td>${urunHucre(k)}</td><td>${esc(k.birim || '')}</td>
      <td class="s">${sayi(+k.miktar + (+k.iptal_miktar || 0))}${b2(k)}</td>${vz ? `<td class="s">${+k.iptal_miktar > 0 ? '−' + sayi(k.iptal_miktar) : ''}</td>` : ''}<td class="s">${sayi(k.aktarilan || 0)}${+k.aktarilan ? b2(k, k.aktarilan) : ''}</td>
      <td class="s ${bitti ? 'tamam' : 'kalan-var'}">${bitti ? '✓ Tamam' : sayi(kalan) + b2(k, kalan)}</td>
      ${fiyat ? `<td class="s">${para(k.birim_fiyat)}</td><td class="s">${bitti ? '' : para(kalan * (+k.birim_fiyat || 0))}</td>` : ''}</tr>`;
  }).join('');
  const teslimatListesi = tes.length ? `<h2>Yapılan teslimatlar</h2><table class="teslimatlar"><thead><tr><th>#</th><th>Tarih</th><th>Belge</th><th>Teslim edilenler</th></tr></thead><tbody>
      ${tes.map((d, i) => `<tr><td>${i + 1}</td><td>${tarih(d.tarih)}</td><td>${esc(TUR_AD[d.tur])} ${esc(d.no)}</td>
        <td>${d.kalemler.map(k => `${esc(k.aciklama)}: <b>${sayi(k.miktar)} ${esc(k.birim || '')}</b>${yg(a, 'birim2') && k.birim2 ? ` (${esc(ikinciMiktar(k))})` : ''}`).join('<br>')}</td></tr>`).join('')}</tbody></table>`
    : '<p class="soluk" style="margin-top:14px">Bu siparişten henüz teslimat yapılmadı.</p>';
  const ad = b.tur === 'teklif' ? 'Teklif' : 'Sipariş';
  return firmaUst(a, sablonBaslik(a, 'siparis', b), [`${ad} no: <b>${esc(b.no)}</b>`, `${ad} tarihi: ${tarih(b.tarih)}`,
      b.vade_tarihi ? `Teslim tarihi: ${tarih(b.vade_tarihi)}` : '', `Düzenleme: ${tarih(bugun())}`]) + damga(damgaMetni)
    + cariKutu(b.tur === 'alis_siparis' ? 'TEDARİKÇİ' : 'MÜŞTERİ', b, a)
    + `<div class="durum-ozet"><div><small>Durum</small><b>${esc(durumAd)}</b></div><div><small>Teslim edilen</small><b>%${oran}</b>
        <span class="ilerleme-cubuk"><i style="width:${oran}%"></i></span></div><div><small>Teslimat sayısı</small><b>${tes.length}</b></div>
        <div><small>Kalan kalem</small><b>${b.kalemler.filter(k => (+k.kalan || 0) > 1e-9).length} / ${b.kalemler.length}</b></div></div>`
    + `<table class="kalem-tablo"><thead><tr>${S.no ? '<th>#</th>' : ''}<th>Ürün / Açıklama</th><th>Birim</th><th class="s">${ad} miktarı</th>${vz ? '<th class="s">Vazgeçilen</th>' : ''}<th class="s">Teslim edilen</th><th class="s">Kalan</th>
        ${fiyat ? '<th class="s">Birim fiyat</th><th class="s">Kalan tutar<br><small>KDV hariç</small></th>' : ''}</tr></thead><tbody>${satirlar}</tbody>
        <tfoot><tr>${S.no ? '<td></td>' : ''}<td>${b.kalemler.length} kalem</td><td></td><td class="s">${sayi(top.s + top.i)}</td>${vz ? `<td class="s">−${sayi(top.i)}</td>` : ''}<td class="s">${sayi(top.t)}</td><td class="s">${sayi(top.k)}</td>
        ${fiyat ? `<td></td><td class="s">${para(top.kt)}</td>` : ''}</tr></tfoot></table>`
    + teslimatListesi
    + (yg(a, 'aciklama') && b.aciklama ? `<div class="not"><b>Açıklama:</b> ${esc(b.aciklama)}</div>` : '')
    + (top.k > 1e-9 ? `<div class="not kutulu">Kalan ürünler sipariş koşullarına göre teslim edilecektir.</div>` : `<div class="not kutulu">Siparişin tamamı teslim edilmiştir.</div>`)
    + imzaKutusu('TESLİM EDEN', 'TESLİM ALAN') + altBilgi(a);
}

/* ------------------------------------------------------------------ Liste çıktıları
   Cari, fatura, teklif, sipariş ve çek / senet listelerini süzüp yazdırma */
const LISTE_TURLERI = {
  cariler: { ad: 'Cari listesi', ikon: 'kisiler',
    gruplar: [['tip', 'Cari türü', Object.entries(CARI_TIP)],
      ['bakiye', 'Bakiye', [['borclu', 'Borçlu olanlar (bize borçlu)'], ['alacakli', 'Alacaklı olanlar (biz borçluyuz)'], ['sifir', 'Bakiyesi sıfır olanlar']]]],
    tarihAd: 'Eklenme tarihi',
    siralar: [['unvan', 'Ünvana göre (A-Z)'], ['bakiye', 'Bakiyeye göre (büyükten küçüğe)'], ['tarih', 'Eklenme tarihine göre (yeni önce)']] },
  faturalar: { ad: 'Fatura listesi', ikon: 'fatura',
    gruplar: [['tur', 'Fatura türü', [['satis_fatura', 'Satış faturaları'], ['perakende_fatura', 'Perakende satış fişleri'], ['alis_fatura', 'Alış faturaları'], ['satis_iade', 'Satıştan iadeler'], ['alis_iade', 'Alıştan iadeler']], ['satis_fatura']],
      ['odeme', 'Ödeme durumu', [['acik', 'Hiç ödenmemiş'], ['kismi', 'Kısmen ödenmiş'], ['kapali', 'Tamamen ödenmiş']]]],
    tarihAd: 'Fatura tarihi',
    siralar: [['tarih', 'Tarihe göre (eski önce)'], ['tarih_t', 'Tarihe göre (yeni önce)'], ['cari', 'Cariye göre'], ['tutar', 'Tutara göre'], ['kalan', 'Kalana göre']] },
  teklifler: { ad: 'Teklif listesi', ikon: 'fis',
    gruplar: [['durum', 'Teklif durumu', [['beklemede', 'Bekleyenler'], ['kabul', 'Kabul edilenler (onaylanan)'], ['red', 'Reddedilenler']]]],
    tarihAd: 'Teklif tarihi',
    siralar: [['tarih', 'Tarihe göre (eski önce)'], ['tarih_t', 'Tarihe göre (yeni önce)'], ['cari', 'Cariye göre'], ['tutar', 'Tutara göre']] },
  siparisler: { ad: 'Sipariş listesi', ikon: 'pano',
    gruplar: [['tur', 'Sipariş türü', [['satis_siparis', 'Müşteri siparişleri'], ['alis_siparis', 'Tedarikçiye verilen siparişler']], ['satis_siparis']],
      ['durum', 'Teslim durumu', [['acik', 'Hiç teslim edilmemiş (açık)'], ['kismi', 'Yarım kalan (kısmi teslim)'], ['tamamlandi', 'Tamamı teslim edilmiş'], ['iptal', 'Kapatılan']]]],
    tarihAd: 'Sipariş tarihi',
    siralar: [['tarih', 'Tarihe göre (eski önce)'], ['tarih_t', 'Tarihe göre (yeni önce)'], ['teslim', 'Teslim tarihine göre'], ['cari', 'Cariye göre'], ['tutar', 'Tutara göre']] },
  cekler: { ad: 'Çek / senet listesi', ikon: 'cek',
    gruplar: [['yon', 'Yön', [['alinan', 'Alınan (müşteriden)'], ['verilen', 'Verilen (tedarikçiye)']]],
      ['ctur', 'Tür', [['cek', 'Çek'], ['senet', 'Senet']]],
      ['durum', 'Durum', Object.entries(CEK_DURUM).map(([k, v]) => [k, v[0]])]],
    tarihAd: 'Vade tarihi',
    siralar: [['vade', 'Vadeye göre (yakın önce)'], ['cari', 'Cariye göre'], ['tutar', 'Tutara göre']] },
};
const LISTE_SIPARIS_ESLE = { teklif: 'teklifler', siparis: 'siparisler', fatura: 'faturalar' };

async function sayfaListeler(q = {}) {
  const tur = LISTE_TURLERI[q.t] ? q.t : 'faturalar';
  const L = LISTE_TURLERI[tur];
  const on = (q.on || '').split(',').filter(Boolean);  // ön seçim (ör. listeden gelirken fatura türü)
  icerik().innerHTML = `<div class="ust"><h1>Raporlar ve listeler</h1></div>${renkSekme(RAPOR_SEK, 'listeler', raporGit)}
    <p class="soluk" style="margin-top:-8px">Ne listelenecekse seçin, süzün ve <b>Yazdır / PDF</b> ile masaya dağıtılacak çıktıyı alın. Hiçbir kutu işaretli değilse hepsi listelenir.</p>
    <div class="liste-turleri">${Object.entries(LISTE_TURLERI).map(([k, v]) =>
      `<a class="liste-tur ${k === tur ? 'secili' : ''}" href="#/listeler?t=${k}">${ikonSvg(v.ikon)}<span>${v.ad}</span></a>`).join('')}</div>
    <div class="kart liste-suzgec">
      ${L.gruplar.map(([g, ad, sec, vars]) => `<div class="ls-grup"><b>${ad}</b>${sec.map(([v, t]) =>
        `<label class="onay"><input type="checkbox" data-g="${g}" value="${v}" ${(on.includes(v) || (!on.length && vars && vars.includes(v))) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>`).join('')}
      <div class="ls-grup"><b>${L.tarihAd}</b>
        <div class="ls-tarih"><input type="date" id="l_bas" value="${esc(q.bas || '')}"><span>–</span><input type="date" id="l_bit" value="${esc(q.bit || '')}"></div>
        <div class="ls-hizli">${[['bu_ay', 'Bu ay'], ['gecen_ay', 'Geçen ay'], ['bu_yil', 'Bu yıl'], ['hepsi', 'Tüm zamanlar']].map(([k, t]) =>
          `<button class="kucuk" data-hizli="${k}">${t}</button>`).join('')}</div>
        <b style="margin-top:8px">Sıralama</b><select id="l_sira">${L.siralar.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
        <label class="onay"><input type="checkbox" id="l_toplam" checked> Toplam satırı</label></div>
    </div>
    <div class="ust" style="margin-bottom:8px"><h2 id="l_baslik" style="margin:0;flex:1"></h2>
      <button class="ana" id="l_yazdir">Yazdır / PDF</button></div>
    <div class="kart" id="l_sonuc" style="padding:0;overflow:auto"></div>`;

  const ay = (d, n) => { const t = new Date(d.getFullYear(), d.getMonth() + n, 1); return t; };
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  $$('[data-hizli]').forEach(b => b.onclick = () => {
    const n = new Date(), k = b.dataset.hizli;
    const [bas, bit] = k === 'bu_ay' ? [ay(n, 0), new Date(n.getFullYear(), n.getMonth() + 1, 0)]
      : k === 'gecen_ay' ? [ay(n, -1), new Date(n.getFullYear(), n.getMonth(), 0)]
      : k === 'bu_yil' ? [new Date(n.getFullYear(), 0, 1), new Date(n.getFullYear(), 11, 31)] : [null, null];
    $('#l_bas').value = bas ? iso(bas) : ''; $('#l_bit').value = bit ? iso(bit) : ''; yenile();
  });

  let veri = [];
  const secili = g => $$(`[data-g="${g}"]:checked`).map(c => c.value);
  const tarihIci = t => { const b = $('#l_bas').value, e = $('#l_bit').value; t = (t || '').slice(0, 10); return (!b || t >= b) && (!e || t <= e); };
  const odemeDurum = f => f.kalan <= 0.009 ? 'kapali' : (f.kalan < f.genel_toplam - 0.009 ? 'kismi' : 'acik');
  const ozetMetin = () => {
    const p = L.gruplar.map(([g, ad, sec]) => { const s = secili(g); return s.length && s.length < sec.length ? `${ad}: ${sec.filter(([v]) => s.includes(v)).map(x => x[1]).join(', ')}` : ''; }).filter(Boolean);
    const b = $('#l_bas').value, e = $('#l_bit').value;
    if (b || e) p.push(`${L.tarihAd}: ${b ? tarih(b) : '…'} – ${e ? tarih(e) : '…'}`);
    return p;
  };

  async function yukle() {
    if (tur === 'cariler') veri = await GET('cariler');
    else if (tur === 'cekler') veri = await GET('cekler');
    else {
      const turlar = { faturalar: 'satis_fatura,perakende_fatura,alis_fatura,satis_iade,alis_iade', teklifler: 'teklif', siparisler: 'satis_siparis,alis_siparis' }[tur];
      veri = await GET('belgeler?tur=' + turlar);
    }
    yenile();
  }
  function suz() {
    let r = veri.slice();
    const g = Object.fromEntries(L.gruplar.map(([k]) => [k, secili(k)]));
    if (tur === 'cariler') {
      if (g.tip.length) r = r.filter(c => g.tip.includes(c.tip));
      if (g.bakiye.length) r = r.filter(c => g.bakiye.includes(Math.abs(c.bakiye) < 0.005 ? 'sifir' : c.bakiye > 0 ? 'borclu' : 'alacakli'));
      r = r.filter(c => tarihIci(c.olusturma));
    } else if (tur === 'cekler') {
      if (g.yon.length) r = r.filter(c => g.yon.includes(c.yon));
      if (g.ctur.length) r = r.filter(c => g.ctur.includes(c.tur));
      if (g.durum.length) r = r.filter(c => g.durum.includes(c.durum));
      r = r.filter(c => tarihIci(c.vade));
    } else {
      if (g.tur && g.tur.length) r = r.filter(b => g.tur.includes(b.tur));
      if (g.durum && g.durum.length) r = r.filter(b => g.durum.includes(b.durum));
      if (g.odeme && g.odeme.length) r = r.filter(b => g.odeme.includes(odemeDurum(b)));
      r = r.filter(b => tarihIci(b.tarih));
    }
    const sira = $('#l_sira').value, tr = (x, y) => String(x || '').localeCompare(String(y || ''), 'tr');
    const fn = {
      unvan: (x, y) => tr(x.unvan, y.unvan), bakiye: (x, y) => y.bakiye - x.bakiye, tarih: tur === 'cariler' ? (x, y) => tr(y.olusturma, x.olusturma) : (x, y) => tr(x.tarih + x.no, y.tarih + y.no),
      tarih_t: (x, y) => tr(y.tarih + y.no, x.tarih + x.no), cari: (x, y) => tr(x.cari_unvan, y.cari_unvan), tutar: (x, y) => (y.genel_toplam ?? y.tutar) - (x.genel_toplam ?? x.tutar),
      kalan: (x, y) => y.kalan - x.kalan, teslim: (x, y) => tr(x.vade_tarihi || '9999', y.vade_tarihi || '9999'), vade: (x, y) => tr(x.vade, y.vade),
    }[sira];
    return fn ? r.sort(fn) : r;
  }
  function tabloHtml(r) {
    const toplamVar = $('#l_toplam').checked;
    const t = (alanlar, satir, alt) => `<table class="liste-tablo"><thead><tr><th>#</th>${alanlar.map(([b, s]) => `<th class="${s ? 's' : ''}">${b}</th>`).join('')}</tr></thead>
      <tbody>${r.length ? r.map((x, i) => `<tr><td>${i + 1}</td>${satir(x).map((h, j) => `<td class="${alanlar[j][1] ? 's' : ''}">${h}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${alanlar.length + 1}" class="bos">Seçime uyan kayıt yok.</td></tr>`}</tbody>
      ${toplamVar && r.length && alt ? `<tfoot><tr><td></td>${alt.map((h, j) => `<td class="${alanlar[j][1] ? 's' : ''}">${h}</td>`).join('')}</tr></tfoot>` : ''}</table>`;
    const top = k => r.reduce((s, x) => s + (+x[k] || 0), 0);
    if (tur === 'cariler') return t([['Ünvan'], ['Telefon'], ['Tür'], ['Eklenme'], ['Bakiye', 1]],
      c => [esc(c.unvan), esc([c.telefon, c.telefon2, c.is_telefonu].filter(Boolean).join(' / ')), esc(CARI_TIP[c.tip] || ''), tarih((c.olusturma || '').slice(0, 10)),
        para(Math.abs(c.bakiye)) + bakiyeYon(c.bakiye)],
      [`${r.length} cari`, '', '', '', para(Math.abs(top('bakiye'))) + bakiyeYon(top('bakiye'))]);
    if (tur === 'cekler') return t([['Vade'], ['Tür'], ['No / Banka'], ['Cari'], ['Durum'], ['Tutar', 1]],
      c => [tarih(c.vade), (c.tur === 'cek' ? 'Çek' : 'Senet') + ' · ' + (c.yon === 'alinan' ? 'Alınan' : 'Verilen'), esc([c.no, c.banka].filter(Boolean).join(' · ')),
        esc(c.cari_unvan) + (c.ciro_cari_unvan ? `<br><small>Ciro: ${esc(c.ciro_cari_unvan)}</small>` : ''),
        esc(c.durum === 'portfoyde' && c.yon === 'verilen' ? 'Ödenecek' : (CEK_DURUM[c.durum] || [c.durum])[0]), para(c.tutar)],
      [`${r.length} kayıt`, '', '', '', '', para(top('tutar'))]);
    if (tur === 'faturalar') return t([['Tarih'], ['No'], ['Tür'], ['Cari'], ['Vade'], ['Toplam', 1], ['Ödenen', 1], ['Kalan', 1]],
      b => [tarih(b.tarih), esc(b.no), esc(TUR_AD[b.tur].replace(' Faturası', '')), esc(b.cari_unvan), b.vade_tarihi ? tarih(b.vade_tarihi) : '',
        para(b.genel_toplam), para(b.odenen + (b.iade_toplam || 0)), para(b.kalan)],
      [`${r.length} fatura`, '', '', '', '', para(top('genel_toplam')), para(top('odenen') + top('iade_toplam')), para(top('kalan'))]);
    if (tur === 'teklifler') return t([['Tarih'], ['No'], ['Cari'], ['Geçerlilik'], ['Durum'], ['Toplam', 1]],
      b => [tarih(b.tarih), esc(b.no), esc(b.cari_unvan), b.vade_tarihi ? tarih(b.vade_tarihi) : '', esc((DURUM[b.durum] || [b.durum || ''])[0]), para(b.genel_toplam)],
      [`${r.length} teklif`, '', '', '', '', para(top('genel_toplam'))]);
    return t([['Tarih'], ['No'], ['Tür'], ['Cari'], ['Teslim tarihi'], ['Durum'], ['Toplam', 1]],
      b => [tarih(b.tarih), esc(b.no), b.tur === 'satis_siparis' ? 'Müşteri' : 'Tedarikçi', esc(b.cari_unvan), b.vade_tarihi ? tarih(b.vade_tarihi) : '',
        esc((DURUM[b.durum] || [b.durum || ''])[0]), para(b.genel_toplam)],
      [`${r.length} sipariş`, '', '', '', '', '', para(top('genel_toplam'))]);
  }
  function yenile() {
    const r = suz();
    $('#l_baslik').innerHTML = `${esc(L.ad)} <small class="soluk" style="font-weight:400">${r.length} kayıt${ozetMetin().length ? ' · ' + esc(ozetMetin().join(' · ')) : ''}</small>`;
    $('#l_sonuc').innerHTML = tabloHtml(r);
  }
  $$('.liste-suzgec input, .liste-suzgec select').forEach(x => x.addEventListener('change', yenile));
  $('#l_yazdir').onclick = async () => {
    const a = await GET('ayarlar'), r = suz();
    const baslik = L.ad.replace(' listesi', ' Listesi').replace('Çek / senet', 'Çek / Senet');
    const govde = () => firmaUst(a, baslik, [`Tarih: ${tarih(bugun())}`, `${r.length} kayıt`])
      + (ozetMetin().length ? `<div class="not" style="margin-top:10px"><b>Süzgeç:</b> ${esc(ozetMetin().join(' · '))}</div>` : '')
      + tabloHtml(r) + altBilgi(a);
    const metin = [baslik, ...ozetMetin(), '', ...$$('#l_sonuc tbody tr').slice(0, 60).map(tr => [...tr.children].map(td => td.textContent.trim()).filter(Boolean).join(' | ')), '', imza(a)].join('\n');
    gonderModal({ baslik, konu: `${baslik} - ${a.firma_unvan || ''}`, metin, govde });
  };
  await yukle();
}

async function sayfaAyarlar(q = {}) {
  const gd = await GET('giris').catch(() => ({}));
  const a = await GET('ayarlar');
  const alanlar = [
    { ad: 'firma_unvan', etiket: 'Firma ünvanı', tam: true },
    { ad: 'firma_telefon', etiket: 'Telefon' }, { ad: 'firma_telefon2', etiket: 'İkinci telefon / GSM' },
    { ad: 'firma_eposta', etiket: 'E-posta' }, { ad: 'firma_web', etiket: 'Web sitesi' },
    { ad: 'firma_vergi_dairesi', etiket: 'Vergi dairesi' }, { ad: 'firma_vergi_no', etiket: 'Vergi no' },
    { ad: 'firma_sehir', etiket: 'Şehir', ipucu: 'Senet / bonoda ödeme ve düzenleme yeri boşsa bu şehir yazılır.' },
    { ad: 'firma_adres', etiket: 'Adres', tip: 'textarea', tam: true },
    { ad: 'belge_notu', etiket: 'Belge alt notu (ör. teklif şartları)', tip: 'textarea', tam: true },
  ];
  const SEK = [['firma', 'Firma', 'mavi', 'ev'], ['yazdirma', 'Yazdırma', 'mor', 'yazdir'], ['eposta', 'E-posta', 'turuncu', 'eposta'], ['gorunum', 'Görünüm', 'turkuaz', 'ayar'], ['sifre', 'Şifre ve yedek', 'yesil', 'arsiv'], ['kullanici', 'Kullanıcılar', 'kirmizi', 'kisiler'], ['kisayol', 'Kısayollar', 'turuncu', 'liste'], ['hakkinda', 'Hakkında', 'lacivert', 'soru']];
  const ilkSekme = { yedek: 'sifre', bildirimler: 'gorunum' }[q.b] || (SEK.some(x => x[0] === q.b) ? q.b : 'firma');
  setTimeout(async () => {  // Hakkında: kabul bilgisi
    const ksa = $('#ks_ayar'); if (ksa) ksEditor(ksa);
    const b = $('#hk_oku'); if (!b) return; b.onclick = sartlarOku;
    try { const d = await GET('sartlar'); $('#hk_kabul').innerHTML = d.kabul ? `Kullanım şartları (sürüm ${esc(d.kabul.surum)}) <b>${zaman(d.kabul.tarih)}</b> tarihinde kabul edildi.` : ''; } catch (e) { /* sessiz */ }
  }, 0);
  icerik().innerHTML = `<div class="ust"><h1>Ayarlar</h1></div>${renkSekme(SEK, ilkSekme, k => '#/ayarlar?b=' + k)}
    <div class="kart" data-sek="firma"><h2>Firma bilgileri</h2><p class="soluk" style="margin-top:-6px">Yazdırılan teklif, sipariş ve faturaların üst kısmında görünür.</p>
      <div id="form">${formHtml(alanlar, a)}</div>
      <h3 class="fa-baslik">IBAN'lar <small class="soluk">(teklif, proforma, fatura ve ekstrede görünür; en çok 10)</small></h3>
      <div id="fa_iban"></div><button type="button" class="kucuk" id="fa_iban_ekle">+ IBAN ekle</button>
      <h3 class="fa-baslik">Logo ve imza</h3>
      <div class="fa-gorseller" id="fa_gorseller"></div>
      <div class="islemler"><button class="ana" id="kaydet">Kaydet</button></div></div>
    <div class="kart" id="yazdirma" data-sek="yazdirma"><h2>Yazdırma seçenekleri <small class="soluk" style="font-weight:400">(A4 çıktının görünümü; her değişiklik sağdaki örnekte hemen görünür)</small></h2>
      <div class="yz-duzen"><div>
        <div class="yz-grup"><h3>Şablonlar <small class="soluk" style="font-weight:400">(Yazdır penceresinde görünenler)</small></h3>
          ${YAZDIR_SABLONLAR.map(([k, ad]) => `<label class="onay sablon-sec"><input type="checkbox" data-yz-acik="${k}" ${a['yazdir_' + k + '_acik'] !== '0' ? 'checked' : ''}>
            <span><b>${esc(ad)}</b><br><small class="soluk">${SABLON_ACIKLAMA[k]}</small></span></label>`).join('')}
          <div class="yz-satir"><span>İlk açılan şablon</span><select name="yazdir_varsayilan" data-yz-s>${YAZDIR_SABLONLAR.map(([k, ad]) =>
            `<option value="${k}" ${(a.yazdir_varsayilan || 'fatura') === k ? 'selected' : ''}>${esc(ad)}</option>`).join('')}</select></div>
          <small class="soluk">Teklifler her zaman "Teklif mektubu" ile açılır (açıksa).</small></div>
        ${YAZDIR_GORUNUM.map(([grup, lst]) => `<div class="yz-grup"><h3>${grup}</h3>${lst.map(([k, ad]) =>
          `<label class="onay"><input type="checkbox" data-yz-g="${k}" ${yg(a, k) ? 'checked' : ''}> ${esc(ad)}</label>`).join('')}</div>`).join('')}
        <div class="yz-grup"><h3>Sayfa düzeni (A4)</h3>${YAZDIR_SAYFA.map(([k, ad, sec]) =>
          `<div class="yz-satir"><span>${ad}</span><select name="yazdir_s_${k}" data-yz-s>${sec.map(([v, t]) => `<option value="${v}" ${ys(a, k) === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`).join('')}</div>
        <details class="yz-grup" id="yz_basliklar"><summary><b>Başlıklar</b> <small class="soluk">(çıktının sağ üstünde yazan ad; boş bırakılırsa varsayılan)</small></summary>
          ${[...YAZDIR_SABLONLAR.filter(([k]) => k !== 'fatura').map(([k, ad]) => ['yazdir_baslik_' + k, ad, SABLON_BASLIK[k]]),
             ...Object.entries(TUR_AD).map(([k, ad]) => ['yazdir_baslik_' + k, 'Standart: ' + ad, ad])].map(([n, ad, v]) =>
            `<div class="yz-satir"><span>${esc(ad)}</span><input name="${n}" data-yz-s value="${esc(a[n] || '')}" placeholder="${esc(v)}"></div>`).join('')}</details>
        <details class="yz-grup" id="yz_metinler"><summary><b>Metinler</b> <small class="soluk">(teklif, proforma, teslim ve irsaliye yazıları)</small></summary>
          <div id="yz_form" style="margin-top:10px">${formHtml([
            { ad: 'yazdir_teklif_konu', etiket: 'Teklif: konu satırı', tam: true },
            { ad: 'yazdir_teklif_giris', etiket: 'Teklif: giriş yazısı', tip: 'textarea', tam: true },
            { ad: 'yazdir_teklif_gecerlilik', etiket: 'Teklif: geçerlilik (belgede geçerlilik tarihi yoksa)', tam: true },
            { ad: 'yazdir_teklif_odeme', etiket: 'Teklif: ödeme şartı', tam: true },
            { ad: 'yazdir_teklif_teslim', etiket: 'Teklif: teslim şartı', tam: true },
            { ad: 'yazdir_teklif_nakliye', etiket: 'Teklif: nakliye / montaj', tam: true },
            { ad: 'yazdir_teklif_kapanis', etiket: 'Teklif: kapanış yazısı', tip: 'textarea', tam: true },
            { ad: 'yazdir_proforma_giris', etiket: 'Proforma: giriş yazısı', tip: 'textarea', tam: true },
            { ad: 'yazdir_proforma_gecerlilik', etiket: 'Proforma: geçerlilik', tam: true },
            { ad: 'yazdir_proforma_odeme', etiket: 'Proforma: ödeme koşulu', tam: true },
            { ad: 'yazdir_proforma_teslim', etiket: 'Proforma: teslim koşulu', tam: true },
            { ad: 'yazdir_teslim_not', etiket: 'Teslim tesellüm fişi alt notu', tam: true },
            { ad: 'yazdir_irsaliye_not', etiket: 'Sevk irsaliyesi alt notu', tam: true },
          ], Object.fromEntries(Object.keys(YAZDIR_VARSAYILAN).map(k => [k, yazdirAyar(a, k)])))}</div></details>
        <div class="islemler"><button class="ana" id="yz_kaydet">Kaydet</button><button id="yz_sifirla">Hepsini varsayılana döndür</button></div>
      </div><div>
        <div class="yz-onizle-sec">${YAZDIR_SABLONLAR.map(([k, ad], i) => `<button class="kucuk ${i === 1 ? 'secili' : ''}" data-yz-onizle="${k}">${esc(ad)}</button>`).join('')}</div>
        <iframe class="onizleme-cerceve" id="yz_onizleme" title="Yazdırma örneği"></iframe>
        <small class="soluk">Örnek belge; firma bilgileri "Firma" sekmesinden gelir.</small>
      </div></div></div>
    <div class="kart" data-sek="eposta"><h2>E-posta hesabı <small class="soluk" style="font-weight:400">(fatura, ekstre ve makbuzları PDF ekli göndermek için)</small></h2>
      <div class="bilgi" style="background:#f3f7fc;border:1px solid #d8e5f5;border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:14px">
        <b>Gmail için:</b> Normal şifreniz çalışmaz, bir kez "uygulama şifresi" almanız gerekir.
        <ol style="margin:6px 0 0;padding-left:20px">
          <li>Google Hesabı → <b>Güvenlik</b> → <b>2 Adımlı Doğrulama</b>'yı açın (açıksa geçin).</li>
          <li>Aynı sayfada arama kutusuna <b>Uygulama şifreleri</b> yazın, bir ad verin (ör. "Ön muhasebe") ve <b>Oluştur</b>'a basın.</li>
          <li>Çıkan 16 harfli şifreyi aşağıdaki <b>Uygulama şifresi</b> kutusuna yapıştırın, Kaydet ve sonra Deneme e-postası gönder'e basın.</li>
        </ol>
        <small class="soluk">Şifre yalnız bu bilgisayarda, programın veri dosyasında saklanır ve ekranda gösterilmez. Gmail dışı hesaplarda sunucu ve port bilgisini e-posta sağlayıcınızdan alın.</small>
      </div>
      <div id="smtp">${formHtml(SMTP_ALANLAR, { smtp_sunucu: 'smtp.gmail.com', smtp_port: '465', smtp_guvenlik: 'ssl', smtp_gonderen: a.firma_unvan, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v)) })}</div>
      <div class="islemler"><button class="ana" id="smtp_kaydet">Kaydet</button><button id="smtp_dene">Deneme e-postası gönder</button>
        <span class="soluk" style="align-self:center">${a.smtp_hazir ? '✓ Hesap ayarlı: ' + esc(a.smtp_kullanici) : 'Henüz ayarlanmadı'}</span></div></div>
    <div class="kart" id="bildirimler" data-sek="gorunum"><h2>Hatırlatma bildirimi ve döviz bandı</h2>
      <label class="onay ayar-onay"><input type="checkbox" id="ay_alarm" ${localStorage.getItem('alarm_kapali') === '1' ? '' : 'checked'}>
        <span><b>Üstte bildirim zilini göster</b><br><small class="soluk">Zile basınca bildirimler yandan açılır, yeniden basınca kapanır. Kapatırsanız zil görünmez; hatırlatmalar yine Hatırlatmalar sayfasında ve ana sayfada görünür.</small></span></label>
      <label class="onay ayar-onay"><input type="checkbox" id="ay_finans" ${localStorage.getItem('finans_gizli') === '1' ? '' : 'checked'}>
        <span><b>Döviz kuru ve ekonomi haberleri bandını göster</b><br><small class="soluk">Bandı tutup istediğiniz yere taşıyabilirsiniz; çift tıklayınca üst ortaya döner.</small></span></label>
      <label class="onay ayar-onay"><input type="checkbox" id="ay_ses" ${localStorage.getItem('ses_kapali') === '1' ? '' : 'checked'}>
        <span><b>Sesler açık</b><br><small class="soluk">Kayıtta olumlu ses, uyarılarda dikkat sesi, hatada "dıt dıt" sesi çalar; hatalı alan sallanır.</small></span></label>
      <div class="islemler"><button id="ay_finans_yer">Bandı üst ortaya geri al</button></div></div>
    <div class="kart" id="gorunum" data-sek="gorunum"><h2>Görünüm · sayfalar arası geçiş</h2>
      <p class="soluk" style="margin-top:-6px">Bir sayfadan diğerine geçerken hangi animasyon olsun? Seçtiğiniz hemen uygulanır; "Dene" ile görebilirsiniz.</p>
      <div class="gecis-secim">${Object.entries(GECIS_EFEKTLERI).map(([k, v]) => `<label class="gecis-kart ${(localStorage.getItem('sayfa_gecisi') || 'yumusak') === k ? 'secili' : ''}">
        <input type="radio" name="sayfa_gecisi" value="${k}" ${(localStorage.getItem('sayfa_gecisi') || 'yumusak') === k ? 'checked' : ''}> <span>${esc(v.ad)}</span>
        <button class="kucuk" data-gecis-dene="${k}">Dene</button></label>`).join('')}</div></div>
    <div class="kart" id="ay_sifre" data-sek="sifre"><h2>Giriş şifresi</h2><p>${gd.acik ? `Program açılırken ve 20 dakika dokunulmayınca şifre sorulur.${gd.ilk ? ' Şifreniz hâlâ ilk şifre: <b>1923</b>.' : ''}` : 'Şifre kapalı; bu bilgisayarı açan herkes programa girebilir.'}
      <br><small class="soluk">Şifre programa girişi korur; veri dosyasının kendisini şifrelemez. Bilgisayarın Windows şifresi de açık olsun.</small></p>
      <div class="islemler" style="justify-content:flex-start"><button class="ana" onclick="sifreDegistir()">Şifreyi değiştir</button><button onclick="sifreAcKapa(${!gd.acik})">${gd.acik ? 'Şifreyi kapat' : 'Şifreyi aç'}</button></div></div>
    <div class="kart" id="yedek" data-sek="sifre"><h2>Yedek</h2><div id="yd"><span class="soluk">Yükleniyor…</span></div></div>
    <div class="kart" data-sek="kisayol"><h2>Ana sayfa kısayolları <small class="soluk" style="font-weight:400">(sağ üstteki renkli kutular; bu tarayıcıda, giren kullanıcıya göre saklanır)</small></h2><div id="ks_ayar"></div></div>
    <div class="kart hk-kart" data-sek="hakkinda"><div class="hk-bas"><img src="/basit-defter-logo.svg" alt=""><div><h2>Basit Defter</h2>
        <p>Muhasebe bilmeden kullanılan, sade bir ön muhasebe programı.</p><small class="soluk" id="hk_bilgi">Geliştiren: Taner Gören · Ücretsizdir, ticari amaç gütmez.</small><small class="hk-bayrak"><img src="/tr-bayrak.svg" alt="Türk bayrağı"> Türkiye'de geliştirildi</small><span class="hk-surum">GELİŞTİRME SÜRÜMÜ</span></div></div>
      <div class="bilgi uyari-kutu" style="margin-bottom:10px"><b>Geliştirme sürümü:</b> Basit Defter henüz geliştirme aşamasındadır ve hata içerebilir; önemli kayıtlarınızı ayrıca başka yerde de tutun ve düzenli yedek alın.</div>
      <div class="bilgi">Program <b>iç kayıt</b> içindir; resmî e-Fatura, e-Arşiv, beyanname ya da mali müşavir hizmeti yerine geçmez. Program "olduğu gibi" verilir; kullanımdan doğan sorumluluk kullanıcıya aittir.</div>
      <p class="hk-github">Resmî sayfa: ${GITHUB_ADRESI ? `<a href="${GITHUB_ADRESI}" target="_blank" rel="noopener">${esc(GITHUB_ADRESI)}</a>` : '<span class="soluk">GitHub sayfası henüz yayımlanmadı.</span>'}</p>
      <p id="hk_kabul" class="soluk"></p><button type="button" class="ana" id="hk_oku">Kullanım şartlarını oku</button></div>
    <div class="kart" data-sek="kullanici" id="kl_kart"></div><div class="kart" data-sek="kullanici" id="gl_kart"></div>`;
  // Sekme değişince sayfa yeniden yüklenmez: yazılıp kaydedilmeyenler kaybolmaz
  const sekmeAc = k => {
    $$('#icerik [data-sek]').forEach(x => { x.hidden = x.dataset.sek !== k; });
    $$('#icerik > .renk-sekme a').forEach((x, n) => { const bu = SEK[n][0] === k; x.classList.toggle('aktif', bu); if (bu) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  };
  $$('#icerik > .renk-sekme a').forEach((x, n) => x.onclick = e => { e.preventDefault(); e.stopPropagation(); sekmeAc(SEK[n][0]); history.replaceState(null, '', '#/ayarlar?b=' + SEK[n][0]); });
  sekmeAc(ilkSekme);
  yedekKarti(); kullaniciKarti(); gunlukKarti();
  // IBAN satırları
  let IB = ibanlar(a).map(x => ({ ...x })); if (!IB.length) IB = [{ banka: '', iban: '' }];
  const ibanOku = () => { IB = $$('#fa_iban .fa-iban').map(x => ({ banka: $('[data-ib=banka]', x).value.trim(), iban: ibanYaz($('[data-ib=iban]', x).value) })); };
  const ibanNot = x => { const v = $('[data-ib=iban]', x).value.trim(); $('.fa-uyari', x).textContent = v && !ibanGecerli(v) ? 'Bu IBAN eksik ya da yanlış görünüyor, kontrol edin.' : ''; };
  const ibanCiz = () => {
    $('#fa_iban').innerHTML = IB.map(x => `<div class="fa-iban"><input data-ib="banka" value="${esc(x.banka || '')}" placeholder="Banka adı / şube" aria-label="Banka adı / şube"><input data-ib="iban" value="${esc(ibanYaz(x.iban))}" placeholder="TR.. .... .... .... .... .... .." aria-label="IBAN">
      <button type="button" class="kucuk tehlike" data-ib-sil title="Bu IBAN'ı kaldır" aria-label="Bu IBAN'ı kaldır">✕</button><small class="fa-uyari"></small></div>`).join('');
    $('#fa_iban_ekle').hidden = IB.length >= 10;
    $$('#fa_iban .fa-iban').forEach((x, n) => {
      ibanNot(x);
      $('[data-ib=iban]', x).onblur = e => { e.target.value = ibanYaz(e.target.value); ibanNot(x); };
      $('[data-ib-sil]', x).onclick = () => { ibanOku(); IB.splice(n, 1); if (!IB.length) IB = [{ banka: '', iban: '' }]; ibanCiz(); yzCiz(); };
    });
  };
  ibanCiz();
  $('#fa_iban').addEventListener('input', () => yzCiz());
  $('#fa_iban_ekle').onclick = () => { ibanOku(); IB.push({ banka: '', iban: '' }); ibanCiz(); $$('#fa_iban [data-ib=banka]').pop().focus(); };
  // Logo ve imza / kaşe görseli: küçültülüp ayarlarda saklanır
  const GOR = { firma_logo: a.firma_logo || '', firma_imza: a.firma_imza || '' };
  const gorCiz = () => {
    $('#fa_gorseller').innerHTML = [['firma_logo', 'Firma logosu', 'Çıktıların üstünde ve ana sayfada görünür. PNG ya da JPG.'], ['firma_imza', 'İmza / kaşe', 'Makbuz, teklif ve proformada imza yerine basılır. Boş bırakırsanız o yer boş çıkar, elle imzalarsınız.']].map(([k, ad, not]) =>
      `<div class="fa-gorsel"><b>${ad}</b><label class="fa-kutu" title="Seçmek için tıklayın ya da sürükleyin"><input type="file" accept="image/png,image/jpeg,image/webp" hidden data-fa="${k}">${GOR[k] ? `<img src="${esc(GOR[k])}" alt="">` : '<span>📷<br>Görsel seç</span>'}</label>
        <small class="soluk">${not}</small>${GOR[k] ? `<button type="button" class="kucuk tehlike" data-fa-sil="${k}">Kaldır</button>` : ''}</div>`).join('');
    const sec = async (k, f) => { if (!f) return; try { GOR[k] = await gorselKucult(f, k === 'firma_logo' ? 480 : 520); gorCiz(); yzCiz(); bildir('Görsel eklendi; kalıcı olması için Kaydet\'e basın.'); } catch (e) { bildir(e.message, true); } };
    $$('[data-fa]').forEach(x => { x.onchange = e => sec(x.dataset.fa, e.target.files[0]); const kt = x.closest('.fa-kutu'); kt.ondragover = e => e.preventDefault(); kt.ondrop = e => { e.preventDefault(); sec(x.dataset.fa, e.dataTransfer.files[0]); }; });
    $$('[data-fa-sil]').forEach(x => x.onclick = () => { GOR[x.dataset.faSil] = ''; gorCiz(); yzCiz(); });
  };
  gorCiz();
  const firmaEk = () => { ibanOku(); return { firma_ibanlar: JSON.stringify(IB.filter(x => x.iban)), ...GOR }; };
  $('#kaydet').onclick = async () => { await dene(() => PUT('ayarlar', { ...formOku($('#form'), alanlar), ...firmaEk() })); bildir('Ayarlar kaydedildi.'); firmaAdi(); };
  $('#ay_alarm').onchange = e => { if (e.target.checked) { localStorage.removeItem('alarm_kapali'); localStorage.removeItem('alarm_kapat_imza'); } else localStorage.setItem('alarm_kapali', '1');
    alarmGuncelle(); bildir(e.target.checked ? 'Hatırlatma bildirimi açıldı.' : 'Hatırlatma bildirimi kapatıldı.'); };
  $('#ay_ses').onchange = e => { if (e.target.checked) { localStorage.removeItem('ses_kapali'); bildir('Sesler açıldı. Kaydedildi sesi böyle.'); } else { localStorage.setItem('ses_kapali', '1'); bildir('Sesler kapatıldı.'); } };
  $('#ay_finans').onchange = e => { (e.target.checked ? $('#finans_ac') : $('#fn_gizle')).click(); };
  $('#ay_finans_yer').onclick = () => { localStorage.removeItem('finans_konum'); $('#finans').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); bildir('Bant üst ortaya alındı.'); };
  // Sayfa geçişi: seçilen hemen kaydedilir; "Dene" o efektle ana sayfaya gidip geri döner
  $$('input[name=sayfa_gecisi]').forEach(r => r.onchange = () => {
    localStorage.setItem('sayfa_gecisi', r.value);
    $$('.gecis-kart').forEach(k => k.classList.toggle('secili', k.contains(r)));
    bildir(`Sayfa geçişi: ${GECIS_EFEKTLERI[r.value].ad}`);
  });
  $$('[data-gecis-dene]').forEach(b => b.onclick = e => {
    e.preventDefault();
    const eski = localStorage.getItem('sayfa_gecisi');
    localStorage.setItem('sayfa_gecisi', b.dataset.gecisDene);
    location.hash = '#/';
    setTimeout(() => { location.hash = '#/ayarlar?b=gorunum'; setTimeout(() => { if (eski) localStorage.setItem('sayfa_gecisi', eski); else localStorage.removeItem('sayfa_gecisi'); }, 1500); }, 1600);
  });
  // Yazdırma seçenekleri: şablonlar, görünüm (aç/kapa), sayfa düzeni ve metinler — sağda canlı örnek
  const yzOku = () => {
    const d = {};
    $$('[data-yz-acik]').forEach(c => { d['yazdir_' + c.dataset.yzAcik + '_acik'] = c.checked ? '1' : '0'; });
    $$('[data-yz-g]').forEach(c => { d['yazdir_g_' + c.dataset.yzG] = c.checked ? '1' : '0'; });
    $$('[data-yz-s]').forEach(i => { d[i.name] = i.value; });
    $$('#yz_form [name]').forEach(i => { d[i.name] = i.value; });
    return d;
  };
  let yzSablon = 'teklif';
  const ornekBelge = tur => ({ tur, no: { teklif: 'TK-ÖRNEK', satis_siparis: 'SS-ÖRNEK' }[tur] || 'SF-ÖRNEK', tarih: bugun(), vade_tarihi: gunEkle(bugun(), 15), cari_unvan: 'Örnek Yapı Ltd. Şti.',
    cari_adres: 'Atatürk Cad. No:1, Merkez', cari_telefon: '0 (500) 000 00 00', cari_vergi_dairesi: 'Merkez', cari_vergi_no: '1234567890',
    aciklama: 'Ölçüler yerinde alınmıştır. Nakliye şehir merkezi için ücretsizdir.', ara_toplam: 3000, iskonto_toplam: 0, kdv_toplam: 560, genel_toplam: 3560,
    kalemler: [
      { sira: 1, urun_kod: 'OSB-9', aciklama: 'OSB 9 mm 122x244', urun_notu: 'Su itici, E1 sınıfı', satir_notu: 'Çatı katı için, kenarları kesilecek', miktar: 10, birim: 'Plaka', birim_fiyat: 200, kdv_orani: 20, net_tutar: 2000, kdv_tutari: 400, toplam: 2400 },
      { sira: 2, urun_kod: 'MBR-3', aciklama: 'Su yalıtım membranı 3 mm', urun_notu: '10 m² rulo', miktar: 4, birim: 'Rulo', birim2: 'm²', birim2_oran: 10, birim_fiyat: 150, kdv_orani: 20, net_tutar: 600, kdv_tutari: 120, toplam: 720 },
      { sira: 3, urun_kod: 'ISC', aciklama: 'Montaj işçiliği', urun_notu: '', miktar: 1, birim: 'Hizmet', birim_fiyat: 400, kdv_orani: 10, net_tutar: 400, kdv_tutari: 40, toplam: 440 }] });
  const yzCiz = () => {
    let firma = {}; try { firma = formOku($('#form'), alanlar); } catch (e) { /* yarım form */ }
    const ayar = { ...a, ...firma, ...firmaEk(), ...yzOku() };
    const b = ornekBelge(yzSablon === 'teklif' ? 'teklif' : yzSablon === 'siparis' ? 'satis_siparis' : 'satis_fatura');
    if (yzSablon === 'siparis') {
      b.durum = 'kismi';
      [[6, 4], [4, 0], [0, 1]].forEach(([t, k], i) => { b.kalemler[i].aktarilan = t; b.kalemler[i].kalan = k; });
      b._teslimatlar = [{ no: 'SF-ÖRNEK-1', tur: 'satis_fatura', tarih: gunEkle(bugun(), -6), kalemler: [{ aciklama: 'OSB 9 mm 122x244', miktar: 6, birim: 'Plaka' }, { aciklama: 'Su yalıtım membranı 3 mm', miktar: 4, birim: 'Rulo' }] }];
    }
    $('#yz_onizleme').srcdoc = onizlemeBelgesi('Örnek', belgeGovde(b, ayar, null, yzSablon));
  };
  $('#yazdirma').addEventListener('change', yzCiz);
  $('#yazdirma').addEventListener('input', e => { if (e.target.closest('#yz_form, #yz_basliklar')) yzCiz(); });
  $('#form').addEventListener('input', yzCiz);
  $$('[data-yz-onizle]').forEach(btn => btn.onclick = e => {
    e.preventDefault(); yzSablon = btn.dataset.yzOnizle;
    $$('[data-yz-onizle]').forEach(x => x.classList.toggle('secili', x === btn)); yzCiz();
  });
  yzCiz();
  $('#yz_kaydet').onclick = async () => {
    const d = yzOku();
    if (!YAZDIR_SABLONLAR.some(([k]) => d['yazdir_' + k + '_acik'] === '1')) { bildir('En az bir şablon açık kalmalı.', true); return; }
    await dene(() => PUT('ayarlar', d)); bildir('Yazdırma seçenekleri kaydedildi.');
  };
  $('#yz_sifirla').onclick = () => {
    Object.entries(YAZDIR_VARSAYILAN).forEach(([k, v]) => { const i = $(`#yz_form [name="${k}"]`); if (i) i.value = v; });
    $$('[data-yz-g]').forEach(c => { c.checked = !!YG_VARSAYILAN[c.dataset.yzG]; });
    $$('[data-yz-s]').forEach(i => { const k = i.name.replace('yazdir_s_', ''); i.value = i.name === 'yazdir_varsayilan' ? 'fatura' : i.name.startsWith('yazdir_baslik_') ? '' : YS_VARSAYILAN[k]; });
    $$('[data-yz-acik]').forEach(c => { c.checked = true; });
    yzCiz(); bildir('Varsayılana döndü; kalıcı olması için Kaydet\'e basın.');
  };
  $('#smtp_kaydet').onclick = async () => { await dene(() => PUT('ayarlar', formOku($('#smtp'), SMTP_ALANLAR))); bildir('E-posta hesabı kaydedildi.'); yenile(); };
  $('#smtp_dene').onclick = async e => {
    const btn = e.currentTarget, eski = btn.innerHTML; btn.disabled = true; btn.textContent = 'Gönderiliyor…';
    try {
      await PUT('ayarlar', formOku($('#smtp'), SMTP_ALANLAR));
      const r = await POST('eposta-test');
      bildir(`Deneme e-postası gönderildi: ${r.kime}. Gelen kutunuzu kontrol edin.`, false, 8000);
    } catch (err) { bildir(err.message, true, 10000); } finally { btn.disabled = false; btn.innerHTML = eski; }
  };
}
/* Nasıl yaparım?: hiç bilmeyene göre; [grup adı, [{ ad, ikon, renk, nedir, adim, sonuc, ipucu, ayrica, git, gitAd }]] */
const REHBER = [
  ["Başlarken", [
    {"ad": "Programı ilk kez kullanıyorum, nereden başlayayım?", "ikon": "soru", "renk": "lacivert", "nedir": "Program; kime ne sattığınızı, kimden ne aldığınızı, kimin size ne kadar borcu olduğunu ve kasada ne kadar para bulunduğunu tutar.", "adim": ["<b>Ayarlar → Firma</b> sekmesinde firma adınızı, telefonunuzu, IBAN'ınızı ve logonuzu girin.", "<b>Kasa ve Banka</b>da kasanızı ve banka hesaplarınızı açın.", "<b>Ürünler ve stoklar</b>da sattığınız ürünleri ekleyin.", "<b>Müşteri / Tedarikçi</b>de müşterilerinizi ekleyin.", "Artık ana sayfadaki renkli düğmelerle satış, tahsilat ve alış girebilirsiniz."], "sonuc": "", "ipucu": ["Yanlış yapmaktan korkmayın: sildiğiniz fatura ve para kayıtları <b>Silinenler</b>den geri alınır.", "Listelerde bir satıra tıklayınca içeriği altında açılır. Sayfasına gitmek için <b>Git</b>e basın."], "ayrica": ["Müşteri ve ürün listeniz Excel'deyse tek tek yazmayın: ilgili sayfada <b>Excel'den aktar</b>a basın."], "git": "#/ayarlar", "gitAd": "Ayarlar"},
    {"ad": "Bu kelimeler ne demek?", "ikon": "soru", "renk": "lacivert", "nedir": "Programda sık geçen kelimelerin kısa açıklaması.", "adim": ["<b>Cari:</b> Alışveriş yaptığınız kişi ya da firma (müşteri veya tedarikçi).", "<b>Tahsilat:</b> Müşteriden para almak. <b>Ödeme:</b> Tedarikçiye para vermek.", "<b>Borç bakiyesi:</b> Carinin size borcu. <b>Alacak bakiyesi:</b> Sizin cariye borcunuz.", "<b>Vade:</b> Paranın ödeneceği son gün.", "<b>Ekstre:</b> Bir carinin bütün hareketlerini gösteren döküm.", "<b>Virman:</b> Bir carideki tutarı başka bir carinin hesabına geçirmek.", "<b>Portföy:</b> Elinizde duran, henüz parası alınmamış çek ve senetler.", "<b>Ciro:</b> Müşteriden aldığınız çeki tedarikçiye vermek."], "sonuc": "", "ipucu": [], "ayrica": [], "git": "#/", "gitAd": "Ana sayfa"},
    {"ad": "Yeni müşteri ya da tedarikçi eklemek", "ikon": "kisiler", "renk": "turkuaz", "nedir": "Bir kişiyle veresiye çalışmak için önce cari kartını açarsınız.", "adim": ["Sol menüde <b>Müşteri / Tedarikçi</b>ye basın.", "Sağ üstte <b>Yeni cari</b>ye basın.", "Ünvanı yazın. Telefon, adres, vergi dairesi ve vergi numarasını da yazarsanız çıktılarda görünür.", "<b>Kaydet</b>e basın."], "sonuc": "Carinin kendi sayfası açılır; bundan sonra bütün satışları, ödemeleri ve evrakları orada toplanır.", "ipucu": ["Aynı kişi hem müşteri hem tedarikçiyse türünü <b>Müşteri + Tedarikçi</b> seçin; iki kart açmayın.", "Borç limiti yazarsanız, limit aşılınca program sizi uyarır."], "ayrica": ["Kartın solundaki resme tıklayıp firmanın logosunu ya da fotoğrafını koyabilirsiniz.", "Telefona tıklayınca WhatsApp, e-postaya tıklayınca mail açılır."], "git": "#/cariler", "gitAd": "Müşteri / Tedarikçi"},
    {"ad": "Yeni ürün eklemek", "ikon": "stok", "renk": "turuncu", "nedir": "Sattığınız malları bir kez tanımlarsınız; faturada adını yazınca kendiliğinden gelir.", "adim": ["Sol menüde <b>Ürünler ve stoklar</b>a basın.", "Yeni ürün düğmesine basın.", "Adını, birimini (adet, m², plaka…), alış ve satış fiyatını yazın.", "<b>Kaydet</b>e basın."], "sonuc": "", "ipucu": ["Kritik stok yazarsanız, ürün azalınca kırmızı görünür.", "Paketle alıp metrekareyle satıyorsanız ikinci birimi doldurun; program karşılığını gösterir."], "ayrica": ["Ürüne resim ekleyip teklifte göstertebilirsiniz. Görünmesi için Ayarlar → Yazdırma'dan açın."], "git": "#/urunler", "gitAd": "Ürünler ve stoklar"}
  ]],
  ["Satış", [
    {"ad": "Satış faturası kesmek (veresiye ya da peşin)", "ikon": "fatura", "renk": "mavi", "nedir": "Adı belli bir müşteriye mal sattığınızda kullanılır. Bu, programın iç kaydıdır; resmî e-Fatura yerine geçmez.", "adim": ["Ana sayfada <b>Satış faturası</b>na basın.", "Müşterinin adını yazmaya başlayın, listeden seçin.", "Ürünler bölümünde ürünün adını yazın, listeden seçin.", "Miktarı ve fiyatı girin. Alt satıra geçip başka ürün ekleyebilirsiniz.", "Müşteri para verdiyse <b>Ödeme ve ekler</b>i açıp peşin alınan tutarı yazın. Vermediyse boş bırakın.", "<b>Kaydet</b>e basın."], "sonuc": "Ürünler stoktan düşer, tutar müşterinin borcuna yazılır. Peşin aldığınız para kasaya girer ve borçtan düşer.", "ipucu": ["Fiyat kutusundayken <b>F2</b>'ye basın: bu müşteriye ve diğerlerine daha önce kaçtan sattığınızı görürsünüz.", "Tutar kutularına işlem yazabilirsiniz: <b>15*3</b> yazınca 45 olur.", "Vade için <b>30 gün</b> düğmesine basmanız yeter; günü geçince program hatırlatır."], "ayrica": ["Faturayı yazdırıp müşteriye imzalatın, imzalı kâğıdın fotoğrafını faturaya ekleyin (bkz. \"İmzalı belgeyi saklamak\").", "Resmî faturasını kestiğinizde programda işaretleyin (bkz. \"Resmî fatura takibi\").", "Aynı faturayı bir daha keseceksiniz: <b>Kopyala</b>ya basın, baştan yazmayın."], "git": "#/belge/yeni/satis_fatura", "gitAd": "Satış faturası aç"},
    {"ad": "İmzalı belgeyi saklamak: \"Ben almadım\" diyene kanıt", "ikon": "arsiv", "renk": "yesil", "nedir": "Malı teslim ederken imzalattığınız kâğıdı programa yüklersiniz. Aylar sonra anlaşmazlık çıkarsa birkaç tıkla bulursunuz.", "adim": ["Satış faturasını ya da siparişi açın, <b>Yazdır / Gönder</b>e basın.", "<b>Teslim tesellüm fişi</b> şablonunu seçip yazdırın.", "Malı teslim ederken müşteriye imzalatın (ıslak imza).", "İmzalı kâğıdın telefonla fotoğrafını çekip bilgisayara aktarın ya da tarayın.", "Aynı faturayı açın, <b>Evraklar</b>a basın. Dosyayı pencereye sürükleyin ya da tıklayıp seçin."], "sonuc": "Fotoğraf o faturanın içinde kalır. Faturayı açan, imzalı kâğıdı altında görür.", "ipucu": ["WhatsApp'tan gelen resmi kopyalayıp Evraklar penceresinde <b>Ctrl+V</b> ile yapıştırabilirsiniz.", "Bir faturaya birden çok evrak eklenir: imzalı fiş, yazışma ekran görüntüsü, PDF…", "Fotoğrafı malı teslim ettiğiniz gün yükleyin; sonra aranmaz.", "Islak imzalı kâğıdın aslını da atmayın, dosyalayın."], "ayrica": ["Müşteri \"ben bunu almadım\" derse: müşterinin sayfasında ekstreyi açın, o satıra tıklayın. Altta evrak çıkar; resme tıklayınca büyür.", "Göndermek için resmi büyütüp <b>Yeni sekmede aç</b>a basın, sağ tıkla kopyalayın ve WhatsApp'a yapıştırın. E-postada <b>Dosya ekle</b>yi kullanın.", "Çek, senet ve tahsilat kayıtlarına da aynı şekilde evrak eklenir."], "git": "#/belgeler/fatura?t=satis_fatura", "gitAd": "Satışlar"},
    {"ad": "Resmî fatura takibi: kesildi mi, kesilmedi mi?", "ikon": "fatura", "renk": "lacivert", "nedir": "Resmî faturayı başka yerde (e-Fatura, muhasebeci) kesersiniz. Program hangi satışa kesildiğini, hangisinin unutulduğunu takip eder.", "adim": ["Satış faturasını açın.", "<b>Resmî faturası kesildi</b> satırında <b>Fatura bilgisi gir</b>e basın.", "Fatura tarihini ve tutarını yazın. Numara isteğe bağlıdır.", "<b>Kaydet</b>e basın."], "sonuc": "Listede <b>R.Fat</b> sütununda ✓ çıkar. ☐ kesilmemiş, ◐ bir kısmı kesilmiş demektir. Borç, kasa ve stok değişmez.", "ipucu": ["Satışın üstünden 5 gün geçince işaret sararır, 7 günü geçince kırmızı olur.", "Satışlar listesinde üstteki süzgeçten <b>Kesilmedi</b>yi seçin: faturası unutulan bütün satışlar gelir.", "Aylık işiniz bitince bu listeyi boşaltmayı alışkanlık edinin."], "ayrica": ["Birkaç satışa tek fatura kestiyseniz: müşterinin sayfasında <b>Satış → Resmî fatura no gir</b>, satışları işaretleyin.", "Tutar farklıysa \"tamamı faturalandı say\" kutusunu işaretleyebilirsiniz.", "Kesilen faturanın PDF'ini <b>Evraklar</b>a ekleyin.", "Alışlarda da aynı: <b>Tedarikçi faturası geldi</b> işaretlenir."], "git": "#/belgeler/fatura?t=satis_fatura", "gitAd": "Satışlar"},
    {"ad": "Adını almadan peşin satış (perakende)", "ikon": "fis", "renk": "yesil", "nedir": "Dükkâna gelip parasını verip giden müşteri için. Cari kart açmanız gerekmez.", "adim": ["Ana sayfada <b>Perakende</b>ye basın.", "Ürünleri, miktarı ve fiyatı yazın.", "<b>Ödeme</b> bölümünde paranın nasıl alındığını seçin.", "<b>Kaydet</b>e basın."], "sonuc": "Para kasaya ya da POS'a girer, ürünler stoktan düşer, kimseye borç yazılmaz.", "ipucu": ["Bir kısmı nakit bir kısmı kartsa <b>Ödemeyi böl</b>e basın.", "Ödeme toplamı fiş toplamına eşit olmalı; değilse program kaydetmez."], "ayrica": ["Küçük fiş çıktısı için yazdırırken <b>Satış fişi (küçük)</b> seçin.", "Veresiye verecekseniz perakende değil, cari kart açıp satış faturası kullanın."], "git": "#/belge/yeni/perakende_fatura", "gitAd": "Perakende fiş aç"},
    {"ad": "Teklif verip satışa çevirmek", "ikon": "fis", "renk": "mor", "nedir": "Müşteriye fiyat verirsiniz. Kabul ederse tek düğmeyle siparişe ya da faturaya döner.", "adim": ["Ana sayfada <b>Teklif</b>e basın; müşteriyi ve ürünleri yazıp kaydedin.", "<b>Yazdır / Gönder</b> ile PDF, WhatsApp ya da e-posta olarak gönderin.", "Müşteri kabul edince teklifi açın.", "<b>Siparişe çevir</b> (mal sonra gidecekse) ya da <b>Doğrudan faturala</b> (hemen teslimse) düğmesine basın."], "sonuc": "Ürünler ve fiyatlar kendiliğinden gelir. Teklif borç yazmaz, stok düşürmez.", "ipucu": ["Müşteri vazgeçerse reddedildi yapın; fikri değişirse reddi kaldırabilirsiniz."], "ayrica": ["Teklif mektubunun yazılarını Ayarlar → Yazdırma → Metinler'den değiştirebilirsiniz.", "Çıktıda imza / kaşenizin basılması için Ayarlar → Firma'dan görselini yükleyin."], "git": "#/belgeler/teklif", "gitAd": "Teklifler"},
    {"ad": "Sipariş alıp parça parça teslim etmek", "ikon": "pano", "renk": "mor", "nedir": "Müşteri 800 kiremit istedi ama bugün 500 gidiyor. Kalanı program tutar.", "adim": ["Müşterinin sayfasında <b>Satış → Sipariş al</b>a basın, ürünleri yazıp kaydedin.", "Mal gidince siparişi açın, <b>Teslim et / Faturala</b>ya basın.", "Bu sefer giden miktarı yazın. Gitmeyen ürüne <b>0</b> yazın.", "<b>Kaydet</b>in. Kalanı için aynı işlemi tekrarlayın."], "sonuc": "Her teslimatta fatura oluşur, stok düşer. Siparişte kalan miktar görünür.", "ipucu": ["Müşteri miktarı artırırsa aynı siparişi düzenleyin; yeni sipariş açmayın.", "Siparişler sayfasında <b>Teslim bekleyen kalemler</b> gidecek bütün malları gösterir."], "ayrica": ["<b>Teslim durumu yazdır</b> ile \"ne kadar gitti, ne kadar kaldı\" kâğıdı verin ve imzalatın.", "Müşteri bir üründen vazgeçerse <b>Vazgeçilen ürün</b>ü kullanın."], "git": "#/belgeler/siparis?t=hepsi", "gitAd": "Siparişler"},
    {"ad": "İade almak ya da iade etmek", "ikon": "gerial", "renk": "kirmizi", "nedir": "Müşteri malı geri getirdiğinde ya da siz tedarikçiye geri verdiğinizde.", "adim": ["<b>Satışlar</b> ya da <b>Alışlar</b> listesinden faturayı açın.", "<b>İade al</b> (satış) ya da <b>İade et</b> (alış) düğmesine basın.", "İade edilen miktarı yazın; iade edilmeyene <b>0</b> yazın.", "Kaydedin."], "sonuc": "Stok düzelir, müşterinin borcu iade kadar azalır.", "ipucu": ["Parayı da geri verdiyseniz ayrıca müşterinin sayfasından <b>Ödeme yap</b> girin.", "Perakende iadede program paranın nereden verildiğini sorar, ayrıca ödeme girmeyin."], "ayrica": [], "git": "#/belgeler/fatura?t=satis_fatura", "gitAd": "Satışlar"}
  ]],
  ["Para", [
    {"ad": "Müşteriden para almak (tahsilat)", "ikon": "tahsilat", "renk": "yesil", "nedir": "Müşteri borcuna karşılık para, çek ya da senet verdiğinde.", "adim": ["Ana sayfada <b>Tahsilat</b>a basın, müşteriyi seçin. (Müşterinin sayfasında <b>Tahsilat / Ödeme</b>den açarsanız müşteri hazır gelir.)", "Ödeme şeklini seçin: nakit, kart, havale, çek, senet ya da virman.", "Tutarı yazın. Borç kutusuna tıklarsanız borcun tamamı yazılır.", "Bir kısmı nakit bir kısmı çekse <b>Başka ödeme şekli ekle</b>ye basın.", "<b>Tahsilatı kaydet</b>e basın."], "sonuc": "Para kasaya ya da bankaya girer, müşterinin borcu azalır. Çek ve senet portföye girer.", "ipucu": ["Kaydetmeden önce alttaki \"Sonra kalacak borç\" yazısına bakın; fazla sıfır yazdıysanız hemen anlarsınız.", "Borçtan fazla alınan para müşterinin avansı olur, kaybolmaz.", "Tahsilatlar en eski borçtan başlayarak düşülür."], "ayrica": ["Kayıttan sonra <b>Yazdır / Gönder</b> ile A5 makbuz verin; tutar yazıyla da yazılır.", "İmzalı makbuzun fotoğrafını <b>Evrak ekle</b> ile saklayın."], "git": "#/", "gitAd": "Ana sayfa"},
    {"ad": "Tedarikçiye para ödemek", "ikon": "odeme", "renk": "turuncu", "nedir": "Mal aldığınız firmaya borcunuzu öderken.", "adim": ["Ana sayfada <b>Ödeme</b>ye basın, tedarikçiyi seçin.", "Ödeme şeklini ve tutarı yazın.", "<b>Ödemeyi kaydet</b>e basın."], "sonuc": "Para kasadan ya da bankadan çıkar, borcunuz azalır.", "ipucu": ["Müşteriden aldığınız çeki tedarikçiye verecekseniz buradan yazmayın; Çek / Senet sayfasında o çekte <b>Ciro</b>yu kullanın."], "ayrica": [], "git": "#/", "gitAd": "Ana sayfa"},
    {"ad": "Kira, elektrik, yakıt gibi gider yazmak", "ikon": "grafik", "renk": "kirmizi", "nedir": "Mal alışı olmayan masraflar. Kâr / zarar hesabına girer.", "adim": ["Ana sayfada <b>Gider</b>e basın.", "Kategoriyi (kira, elektrik…) seçin ya da yazın.", "Tutarı ve paranın çıktığı hesabı seçip kaydedin."], "sonuc": "", "ipucu": ["Faturalı giderse içindeki KDV'yi de yazın; KDV özetinde indirilir.", "Maaş ve avansı buradan değil, <b>Personel</b> sayfasından verin."], "ayrica": [], "git": "#/gelir-gider", "gitAd": "Gelir / Gider"},
    {"ad": "Akşam kasayı kapatmak (gün sonu)", "ikon": "takvim", "renk": "mor", "nedir": "Günün satışını ödeme şekline göre görür, kasadaki parayı sayar, programdaki rakamla karşılaştırırsınız.", "adim": ["Sol menüde <b>Gün sonu</b>na basın.", "Bugünkü satış, nakit, kart ve veresiye kutularına bakın.", "Kasadaki parayı sayıp <b>Saydığınız para</b> kutusuna yazın.", "Fark varsa nedenini nota yazın, <b>Kasayı kapat</b>a basın."], "sonuc": "Gün sonu kaydedilir; altta önceki günlerin farkları listelenir. Kasa bakiyesi değişmez.", "ipucu": ["<b>Yazdır (A5)</b> ile gün sonu kâğıdını kasayı teslim edene imzalatın.", "Kapattıktan sonra o güne kayıt girilirse ekranda uyarı çıkar; yeniden sayıp kapatın."], "ayrica": [], "git": "#/gun-sonu", "gitAd": "Gün sonu"},
    {"ad": "Kasadan bankaya para yatırmak", "ikon": "banka", "renk": "mavi", "nedir": "Kendi hesaplarınız arasında para taşırken. Gelir ya da gider sayılmaz.", "adim": ["Sol menüde <b>Kasa ve Banka</b>ya basın.", "Hesaplar arası aktarma düğmesine basın.", "Çıkan hesabı, giren hesabı ve tutarı yazıp kaydedin."], "sonuc": "", "ipucu": ["POS'taki para bankanıza geçince de bunu kullanın: çıkan POS, giren banka."], "ayrica": [], "git": "#/kasa", "gitAd": "Kasa ve Banka"},
    {"ad": "Bir carinin borcunu başka cariye geçirmek (virman)", "ikon": "donustur", "renk": "turkuaz", "nedir": "Ali'nin size borcu var, Veli \"onun borcunu ben öderim\" dedi. Para hareketi olmadan borç yer değiştirir.", "adim": ["Carinin sayfasını açın.", "<b>Tahsilat / Ödeme → Virman</b>a basın.", "İşlem tipini seçin: bu cari borçlansın ya da alacaklansın.", "Diğer cariyi ve tutarı yazıp kaydedin."], "sonuc": "", "ipucu": ["Seçtiğiniz işlemin altında diğer cariye ne olacağı yazar; okumadan kaydetmeyin."], "ayrica": [], "git": "#/cariler", "gitAd": "Müşteri / Tedarikçi"}
  ]],
  ["Alış ve stok", [
    {"ad": "Alış faturası girmek", "ikon": "stok", "renk": "turuncu", "nedir": "Tedarikçiden mal aldığınızda.", "adim": ["Ana sayfada <b>Alış faturası</b>na basın ve tedarikçiyi seçin.", "Gelen ürünleri, miktarı ve alış fiyatını yazın.", "Parasını verdiyseniz <b>Ödeme ve ekler</b>de peşin ödeneni yazın.", "<b>Kaydet</b>e basın."], "sonuc": "Stok artar, tedarikçiye borcunuz yazılır, kâr hesabı bu fiyatı kullanır.", "ipucu": ["Alışı girilmeyen ürünün kârı hesaplanamaz; alışları geciktirmeyin."], "ayrica": ["Tedarikçinin faturasının fotoğrafını <b>Evraklar</b>a ekleyin.", "Resmî faturası gelince <b>Tedarikçi faturası geldi</b>yi işaretleyin."], "git": "#/belge/yeni/alis_fatura", "gitAd": "Alış faturası aç"},
    {"ad": "Stok saymak ya da fire düşmek", "ikon": "stok", "renk": "lacivert", "nedir": "Raftaki mal ile programdaki sayı tutmuyorsa.", "adim": ["<b>Ürünler ve stoklar</b>da <b>Stok giriş / çıkış / sayım</b>a basın.", "Ürünü seçin.", "<b>Sayım</b>ı seçip rafta saydığınız miktarı yazın. Kırılan, bozulan için <b>Çıkış</b>ı seçin.", "Kaydedin."], "sonuc": "", "ipucu": ["Satış ve alışta stok kendiliğinden değişir; onlar için burayı kullanmayın.", "Açıklamaya nedenini yazın (fire, kayıp, açılış)."], "ayrica": [], "git": "#/urunler", "gitAd": "Ürünler ve stoklar"}
  ]],
  ["Çek, senet ve kredi", [
    {"ad": "Çek ya da senet almak", "ikon": "cek", "renk": "turkuaz", "nedir": "Müşteri para yerine çek veya senet verdiğinde.", "adim": ["Tahsilat penceresinde ödeme şeklini <b>Çek</b> ya da <b>Senet</b> seçin.", "Vadeyi, numarayı ve tutarı yazıp kaydedin.", "Günü gelince <b>Çek / Senet</b> sayfasında o satırda <b>Tahsil</b>e basın."], "sonuc": "Müşterinin borcu hemen azalır. Para, siz <b>Tahsil</b>e basınca kasaya ya da bankaya girer.", "ipucu": ["Çeki bankaya verdiyseniz <b>Bankaya ver</b>e, para gelince <b>Tahsil</b>e basın.", "Karşılıksız çıkarsa <b>Diğer → Karşılıksız</b>: tutar müşterinin borcuna geri yazılır.", "Çekin ön ve arka yüzünün fotoğrafını <b>Diğer → Evraklar</b>a ekleyin."], "ayrica": ["Çok sayıda çek geldiyse müşterinin sayfasında <b>Çek / Senet → Toplu bordro</b> ile hepsini bir kerede girin.", "Senedi bono olarak yazdırıp imzalatabilirsiniz: satırda <b>Bono</b>."], "git": "#/cekler", "gitAd": "Çek / Senet"},
    {"ad": "Kredi taksitlerini takip etmek", "ikon": "banka", "renk": "mor", "nedir": "Bankadan kullandığınız kredinin taksitleri.", "adim": ["<b>Krediler</b>e girip krediyi ekleyin.", "Taksit günü gelince taksitte öde düğmesine basın."], "sonuc": "Para bankadan çıkar, kalan borç azalır. Yaklaşan taksitler hatırlatılır.", "ipucu": [], "ayrica": [], "git": "#/krediler", "gitAd": "Krediler"}
  ]],
  ["Takip", [
    {"ad": "Müşteriye hesap ekstresi vermek", "ikon": "rapor", "renk": "mor", "nedir": "Müşteri \"ne kadar borcum var, nereden geldi?\" dediğinde.", "adim": ["Müşterinin sayfasını açın.", "<b>Ekstre → Ekstreyi göster</b>e basın, tarihi seçin.", "Ürünleri de görsün istiyorsanız <b>Detaylı</b>yı işaretleyin.", "<b>Yazdır / Gönder</b>e basın: yazdırın, WhatsApp ya da e-posta ile gönderin."], "sonuc": "", "ipucu": ["Ekstrede bir satıra tıklayınca içindeki ürünler ve <b>imzalı evrakı</b> altında açılır. Telefonda konuşurken bakmak için birebir."], "ayrica": ["Yıl sonunda <b>Ekstre → Mutabakat mektubu</b> ile karşılıklı hesabı yazılı onaylatın."], "git": "#/cariler", "gitAd": "Müşteri / Tedarikçi"},
    {"ad": "Müşteriyi arayıp ödeme sözünü takip etmek", "ikon": "takvim", "renk": "yesil", "nedir": "Kiminle ne konuştuğunuzu yazarsınız; söz verdiği gün program size hatırlatır.", "adim": ["Müşterinin sayfasında <b>Görüşme kaydet</b>e basın.", "Ne konuştuğunuzu yazın.", "Ödeme sözü verdiyse gününü ve tutarını yazıp kaydedin."], "sonuc": "Program bir gün önce ve o gün hatırlatır. Ödeme gelmezse sonraki günlerde de uyarır.", "ipucu": ["\"Geçen ay da söz vermiştiniz\" diyebilmek için her görüşmeyi kaydedin."], "ayrica": [], "git": "#/hatirlatmalar", "gitAd": "Hatırlatmalar"},
    {"ad": "Kâr mı ettim, zarar mı?", "ikon": "grafik", "renk": "yesil", "nedir": "Seçtiğiniz dönemde kazandığınız para.", "adim": ["<b>Raporlar ve listeler</b>e girin.", "<b>Kâr / Zarar</b> sekmesinde tarihleri seçin."], "sonuc": "", "ipucu": ["Alış fiyatı bilinmeyen ürünler kâra katılmaz, ayrıca gösterilir. Doğru sonuç için alışları ve giderleri girin."], "ayrica": ["<b>Liste çıktıları</b> sekmesinden fatura, çek, cari listesi yazdırabilirsiniz."], "git": "#/raporlar", "gitAd": "Raporlar"},
    {"ad": "Personel maaşı ve avans", "ikon": "kisiler", "renk": "mavi", "nedir": "Çalışanların maaş, avans ve prim hesabı.", "adim": ["<b>Personel</b>e girip <b>Yeni personel</b> ekleyin, maaşını yazın.", "Avans verdiyseniz satırda <b>Avans ver</b>e basın.", "Maaş günü <b>Maaş öde</b>ye basın."], "sonuc": "Verilen avans maaştan düşülmüş görünür, para kasadan çıkar.", "ipucu": [], "ayrica": [], "git": "#/personel", "gitAd": "Personel"}
  ]],
  ["Düzeltme ve güvenlik", [
    {"ad": "Yanlış kaydı düzeltmek, silmek, geri almak", "ikon": "arsiv", "renk": "lacivert", "nedir": "Hata herkeste olur; program geri dönmenize izin verir.", "adim": ["Listede satırdaki <b>Diğer</b>e basın: <b>Düzenle</b> ya da <b>Sil</b>.", "Yanlışlıkla sildiyseniz <b>Silinenler</b>i açın.", "Kaydı bulup <b>Geri al</b>a basın."], "sonuc": "Kayıt eski yerine döner; stok ve hesaplar da düzelir.", "ipucu": ["Silerken nedenini yazın; aylar sonra neden sildiğinizi hatırlarsınız.", "Evrak silinirse geri gelmez, dikkat edin."], "ayrica": [], "git": "#/silinenler", "gitAd": "Silinenler"},
    {"ad": "Çalışana kullanıcı açmak ve yetki vermek", "ikon": "kisiler", "renk": "kirmizi", "nedir": "Her çalışan kendi adı ve şifresiyle girer, yalnız izin verdiğiniz yerleri görür. Bunu yalnız yönetici yapar.", "adim": ["<b>Ayarlar → Şifre ve yedek</b>te önce kendi yönetici şifrenizi belirleyin.", "<b>Ayarlar → Kullanıcılar</b> sekmesinde <b>Yeni kullanıcı</b>ya basın.", "Adını ve ilk şifresini yazın, görevini seçin (Muhasebe, Satış, Depo, Yalnız bakar).", "İsterseniz kutuları tek tek değiştirin; altta göreceği menü görünür.", "<b>Kaydet</b>e basın."], "sonuc": "Giriş ekranında adı çıkar. İlk girişte kendi şifresini koyar.", "ipucu": ["İşten ayrılanı silmeyin, <b>Kullanıcıyı kapat</b>a basın; girdiği kayıtlar durur.", "Şifresini unutana aynı yerden yeni şifre verin.", "Masadan kalkarken kilide basın; yoksa başkası sizin adınıza işlem yapar."], "ayrica": ["<b>İşlem geçmişi</b>nde kimin ne zaman ne yaptığını görürsünüz."], "git": "#/ayarlar?b=kullanici", "gitAd": "Kullanıcılar"},
    {"ad": "Yedek almak", "ikon": "arsiv", "renk": "yesil", "nedir": "Bilgisayar bozulursa kayıtlarınız kaybolmasın.", "adim": ["<b>Ayarlar → Şifre ve yedek</b> sekmesine girin.", "Dış klasör olarak bir USB ya da bulut klasörü seçin.", "<b>Kaydet</b>in. Program her gün kendiliğinden yedek alır."], "sonuc": "", "ipucu": ["Yedek aynı bilgisayardaysa bilgisayarla birlikte gider; mutlaka dışarıda bir kopya olsun.", "E-posta yedeğinin parolasını unutmayın; unutulursa açılamaz."], "ayrica": ["Masadan kalkarken sol üstteki kilide basın; program şifre ister."], "git": "#/ayarlar?b=yedek", "gitAd": "Yedek"}
  ]],
];
async function sayfaRehber() {
  const liste = (baslik, sinif, l) => l.length ? `<div class="rh-kutu ${sinif}"><b>${baslik}</b><ul>${l.map(x => `<li>${x}</li>`).join('')}</ul></div>` : '';
  icerik().innerHTML = `<div class="ust"><h1>Nasıl yaparım?</h1></div>
    <p class="soluk" style="margin-top:-6px">Bir başlığa tıklayın: ne işe yaradığını, adım adım nasıl yapıldığını ve ipuçlarını okuyun.</p>
    <div class="arac"><input class="ara" id="rh_ara" placeholder="Ne yapmak istiyorsunuz? Ör. iade, imza, çek"></div>
    ${REHBER.map(([g, l]) => `<section class="rh-grup"><h2>${g}</h2><div class="rehber">${l.map(x => `<details class="rh ui-${x.renk}"><summary><span class="rh-ikon">${ikonSvg(x.ikon)}</span><b>${x.ad}</b></summary>
      <div class="rh-ic"><p class="rh-nedir">${x.nedir}</p><ol>${x.adim.map(a => `<li>${a}</li>`).join('')}</ol>
      ${x.sonuc ? `<div class="rh-kutu rh-sonuc"><b>Ne olur?</b><p>${x.sonuc}</p></div>` : ''}${liste('İpucu', 'rh-ipucu', x.ipucu)}${liste('Şunu da yapabilirsiniz', 'rh-ayrica', x.ayrica)}
      <a class="btn renkli r-mavi" href="${x.git}" data-ikonlu>${x.gitAd} →</a></div></details>`).join('')}</div></section>`).join('')}
    <p class="soluk" id="rh_yok" hidden>Bu konuda bir anlatım yok.</p>`;
  $('#rh_ara').oninput = e => {
    let n = 0;
    $$('.rh').forEach(x => { const uy = aramaUyar(e.target.value, x.textContent); x.hidden = !uy; n += uy ? 1 : 0; });
    $$('.rh-grup').forEach(g => { g.hidden = !$$('.rh', g).some(x => !x.hidden); });
    $('#rh_yok').hidden = n > 0;
  };
}
/* --- Kullanıcılar (yalnız yönetici) --- */
const YETKI_YAZI = { 1: ['Göremez', 'Görür'], 2: ['Göremez', 'Görür', 'Yapar'], 3: ['Yapamaz', null, 'Yapar'], 4: ['Yapamaz', 'Yalnız bugün kendi girdiğini', 'Yapar'] };
async function kullaniciKarti() {
  const el = $('#kl_kart'); if (!el) return;
  const d = await GET('kullanicilar'); if (!document.contains(el)) return;
  const rolAd = r => (d.roller.find(x => x[0] === r) || [, r])[1], basHf = a => esc(basHarf(a));
  el.innerHTML = `<div class="kl-ust"><h2>Kullanıcılar</h2><button class="ana" id="kl_yeni">+ Yeni kullanıcı</button></div>
    <p class="soluk" style="margin-top:-4px">Her kişi kendi adı ve şifresiyle girer, yalnız izin verdiğiniz yerleri görür. Ayrılan kişi silinmez, kapatılır; girdiği kayıtlar durur.</p>
    ${d.hazir ? '' : '<div class="uyari-kutu">Kullanıcı eklemeden önce <b>Şifre ve yedek</b> sekmesinden kendi yönetici şifrenizi belirleyin. Yoksa herkes ilk şifreyle yönetici olarak girebilir.</div>'}
    <div class="kl-liste"><div class="kl-satir"><span class="kl-av">${basHf(d.yonetici_ad)}</span><span class="kl-ad"><b>${esc(d.yonetici_ad)}</b><small>Ana yönetici · her şeyi yapar</small></span><button class="kucuk" id="kl_yad">Adını değiştir</button></div>
    ${d.liste.map(k => `<div class="kl-satir ${k.aktif ? '' : 'kapali'}"><span class="kl-av">${basHf(k.ad)}</span><span class="kl-ad"><b>${esc(k.ad)}</b><small>${esc(rolAd(k.rol))}${k.aktif ? '' : ' · kapalı, giremez'}${k.aktif && k.ilk ? ' · henüz kendi şifresini koymadı' : ''}${k.son_giris ? ' · son giriş ' + zaman(k.son_giris) : ''}</small></span>
      <button class="kucuk" data-kl="${k.id}">Düzenle</button></div>`).join('')}</div>`;
  $('#kl_yeni').onclick = async () => { if (!d.hazir) { bildir('Önce kendi yönetici şifrenizi belirleyin.', true); return; } if (await kullaniciFormu(d)) { bildir('Kullanıcı eklendi. İlk girişte kendi şifresini koyacak.'); KULLANICI_VAR = true; benAyarla(BEN); kullaniciKarti(); gunlukKarti(); } };
  $('#kl_yad').onclick = async () => { const r = await formModal({ baslik: 'Yönetici adı', alanlar: [{ ad: 'ad', etiket: 'Adınız', zorunlu: true, tam: true }], degerler: { ad: d.yonetici_ad }, kaydet: v => PUT('kullanicilar/yonetici', v) }); if (r) { if (BEN && BEN.id === 0) { BEN.ad = r.yonetici_ad; benAyarla(BEN); } kullaniciKarti(); } };
  $$('[data-kl]', el).forEach(b => b.onclick = async () => { if (await kullaniciFormu(d, d.liste.find(x => x.id === +b.dataset.kl))) { bildir('Kaydedildi.'); kullaniciKarti(); gunlukKarti(); } });
}
function kullaniciFormu(d, k = null) {
  return new Promise(resolve => {
    let rol = k ? k.rol : 'satis', y = { ...(k ? k.y : d.roller.find(r => r[0] === 'satis')[2]) };
    const m = modalAc({
      baslik: k ? k.ad : 'Yeni kullanıcı', genis: true, kapaninca: () => resolve(null),
      govde: `<div class="alanlar"><div><label for="kf_ad">Ad soyad *</label><input id="kf_ad" value="${esc(k ? k.ad : '')}" autocomplete="off"></div>
        <div><label for="kf_s">${k ? 'Yeni şifre ver (boşsa değişmez)' : 'İlk şifre * (en az 4)'}</label><input id="kf_s" type="text" class="gizli-sifre" autocomplete="off" spellcheck="false" autocapitalize="off"><small class="soluk">Girince kendi şifresini koyar.</small></div></div>
        <h3 class="fa-baslik">Görevi</h3><div class="kf-rol" id="kf_rol"></div>
        <h3 class="fa-baslik">Neyi görür, neyi yapar</h3><div class="kf-yetki" id="kf_y"></div>
        <h3 class="fa-baslik">Göreceği menü</h3><div class="kf-menu" id="kf_menu"></div>`,
      dugmeler: [...(k ? [{ metin: k.aktif ? 'Kullanıcıyı kapat' : 'Kullanıcıyı aç', sinif: k.aktif ? 'tehlike' : '', tikla: async kp => {
          if (k.aktif && !(await eminMisin(`${k.ad} programa giremesin mi?\nGirdiği kayıtlar silinmez.`, { evet: 'Evet, kapat', kod: true }))) return;
          try { await PUT('kullanicilar/' + k.id, { aktif: k.aktif ? 0 : 1 }); kp(); resolve(true); } catch (e) { bildir(e.message, true); } } }] : []),
        { metin: 'Vazgeç', tikla: kp => { kp(); resolve(null); } },
        { metin: 'Kaydet', sinif: 'ana', tikla: async (kp, el) => {
          const ad = $('#kf_ad', el).value.trim(), sifre = $('#kf_s', el).value;
          if (!ad) { bildir('Ad soyad yazın.', true); hataIsaret($('#kf_ad', el)); return; }
          if (!k && sifre.length < 4 || sifre && sifre.length < 4) { bildir('Şifre en az 4 karakter olmalı.', true); hataIsaret($('#kf_s', el)); return; }
          const g = { ad, kullanici_adi: ad, rol, y, ...(sifre ? { sifre } : {}) };
          try { await (k ? PUT('kullanicilar/' + k.id, g) : POST('kullanicilar', g)); kp(); resolve(true); } catch (e) { bildir(e.message, true); } } }],
    });
    const el = m.arka;
    const ciz = () => {
      $('#kf_rol', el).innerHTML = d.roller.map(([r, ad]) => `<button type="button" class="${r === rol ? 'secili' : ''}" data-r="${r}" data-ikonlu>${esc(ad)}</button>`).join('');
      $$('[data-r]', el).forEach(b => b.onclick = () => { rol = b.dataset.r; y = { ...d.roller.find(r => r[0] === rol)[2] }; ciz(); });
      const yon = rol === 'yonetici';
      // Birbirini gerektirenler: alış yazan alış fiyatını, para işi gören tutarları görür
      if (y.alis === 2) y.maliyet = 1;
      const fiyatSart = y.maliyet || y.satis === 2 || y.alis === 2 || y.tahsilat || y.odeme || y.kasa || y.personel; if (fiyatSart) y.fiyat = 1;
      $('#kf_y', el).innerHTML = d.kutular.map(([a, ad, tip]) => `<label class="kf-kutu"><span>${esc(ad)}</span><select data-y="${a}" ${yon || (a === 'maliyet' && y.alis === 2) || (a === 'fiyat' && fiyatSart) ? 'disabled' : ''}>${YETKI_YAZI[tip].map((t, n) => t ? `<option value="${n}" ${y[a] === n ? 'selected' : ''}>${t}</option>` : '').join('')}</select></label>`).join('');
      $$('[data-y]', el).forEach(x => x.onchange = () => { y[x.dataset.y] = +x.value; ciz(); });
      const eski = BEN; BEN = { rol, y };
      const gor = Object.fromEntries($$('#menu nav a[data-m]').map(a => [a.dataset.m, !MENU_YETKI[a.dataset.m] || MENU_YETKI[a.dataset.m]()])); BEN = eski;
      $('#kf_menu', el).innerHTML = $$('#menu nav a[data-m]').map(a => `<span class="${gor[a.dataset.m] ? '' : 'yok'}">${esc(a.childNodes[a.childNodes.length - 1].nodeType === 3 ? a.childNodes[a.childNodes.length - 1].textContent : [...a.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(''))}</span>`).join('');
    };
    ciz();
  });
}
async function gunlukKarti() {
  const el = $('#gl_kart'); if (!el) return;
  const d = await GET('kullanicilar').catch(() => null); if (!d || !document.contains(el)) return;
  el.innerHTML = `<h2>İşlem geçmişi <small class="soluk" style="font-weight:400">(kim, ne zaman, ne yaptı)</small></h2>
    <div class="arac"><input class="ara" id="gl_ara" placeholder="Ara: belge no, cari…"><select id="gl_k"><option value="">Herkes</option><option value="0">${esc(d.yonetici_ad)}</option>${d.liste.map(k => `<option value="${k.id}">${esc(k.ad)}</option>`).join('')}</select>
      <input type="date" id="gl_bas" aria-label="Başlangıç"><input type="date" id="gl_bit" aria-label="Bitiş"></div><div id="gl_liste"></div>`;
  let sira = 0;
  const ciz = async () => {
    const n = ++sira, l = await GET('gunluk?' + new URLSearchParams({ ara: $('#gl_ara').value.trim(), kullanici: $('#gl_k').value, bas: $('#gl_bas').value, bit: $('#gl_bit').value })).catch(() => []);
    if (n !== sira || !$('#gl_liste')) return;
    $('#gl_liste').innerHTML = tablo([{ b: 'Zaman', d: x => zaman(x.zaman) }, { b: 'Kim', d: x => `<b>${esc(x.kullanici || '')}</b>` }, { b: 'İşlem', d: x => esc(x.islem) }, { b: 'Ayrıntı', d: x => esc(x.ozet || '') },
      { b: '', s: 'sag', d: x => x.silindi ? `<a class="btn kucuk" href="#/silinenler" title="Bu kayıt sonradan silindi">Silinenler</a>` : /^#\/(belge|cari)\/\d+$/.test(x.git || '') ? `<a class="btn kucuk satir-git" href="${x.git}">Git</a>` : '' }], l, { bos: 'Kayıt yok. Bu bölüm bugünden sonra yapılanları gösterir.' });
  };
  ['gl_ara', 'gl_k', 'gl_bas', 'gl_bit'].forEach(id => { let z; $('#' + id).addEventListener('input', () => { clearTimeout(z); z = setTimeout(ciz, 250); }); });
  ciz();
}
/* --- Gün sonu: bugünkü satış, kasaya giren / çıkan, akşam sayılan para --- */
const YONTEM_AD = { nakit: 'Nakit', kart: 'Kart (POS)', havale: 'Havale / EFT', cek: 'Çek / senet' };
async function sayfaGunSonu(q = {}) {
  const r = await GET(`gun-sonu?tarih=${q.tarih || bugun()}${q.kasa ? '&hesap_id=' + q.kasa : ''}`);
  const g = r.kapanis, ad = YONTEM_AD, toplam = o => r2(Object.values(o).reduce((t, x) => t + x, 0));
  const kutu = (renk, ik, baslik, deger, alt) => ozetR(renk, ik, baslik, para(deger), alt);
  const satir = (a, b, sinif = '') => `<div class="gs-satir ${sinif}"><span>${a}</span><b>${b}</b></div>`;
  icerik().innerHTML = `<div class="ust"><h1>Gün sonu</h1>
      <input type="date" id="gs_tarih" value="${r.tarih}" max="${bugun()}" aria-label="Tarih" style="width:auto">
      ${r.kasalar.length > 1 ? `<select id="gs_kasa" style="width:auto" aria-label="Kasa">${r.kasalar.map(k => `<option value="${k.id}" ${k.id === r.kasa.id ? 'selected' : ''}>${esc(k.ad)}</option>`).join('')}</select>` : ''}
      <button id="gs_yazdir">Yazdır (A5)</button></div>
    ${g ? `<div class="gs-kapali ${Math.abs(g.fark) < 0.005 ? 'tuttu' : 'fark'}">${ikonSvg('onay')}<div><b>Bu günün kasası kapatıldı</b> · ${esc(g.kullanici || '')} · ${zaman(g.olusturma)}<br>
      Sayılan ${para(g.sayilan)} · ${Math.abs(g.fark) < 0.005 ? 'kasa tuttu' : `fark <b>${g.fark > 0 ? '+' : ''}${para(g.fark)}</b>`}${g.notu ? ' · ' + esc(g.notu) : ''}
      ${Math.abs(g.beklenen - r.beklenen) > 0.005 ? `<br><span class="negatif">Kapatıldıktan sonra kayıt değişti: olması gereken artık ${para(r.beklenen)}. Yeniden sayıp kapatın.</span>` : ''}</div></div>` : ''}
    <div class="izgara">${kutu('mavi', 'grafik', 'Satış', r.satis, r.iade ? 'iade ' + para(r.iade) : 'fatura + perakende')}
      ${['nakit', 'kart', 'havale', 'cek'].filter(k => r.pesin[k] || k !== 'cek').map(k => kutu(k === 'nakit' ? 'yesil' : k === 'kart' ? 'mor' : 'turkuaz', k === 'nakit' ? 'tahsilat' : 'banka', ad[k], r.pesin[k] || 0, 'satışta alınan')).join('')}
      ${kutu('turuncu', 'kisiler', 'Veresiye', r.veresiye, 'cariye borç yazıldı')}</div>
    <div class="izgara-2">
      <div class="kart"><h2>${esc(r.kasa.ad)}</h2>
        ${satir('Sabah kasada', para(r.acilis))}${satir('+ Kasaya giren', para(r.giris), 'pozitif')}${satir('− Kasadan çıkan', para(r.cikis), 'negatif')}
        ${satir('Akşam kasada olması gereken', para(r.beklenen), 'gs-buyuk')}
        <div class="gs-say"><label for="gs_sayilan">Saydığınız para</label><input id="gs_sayilan" class="hesap" inputmode="decimal" value="${g && Math.abs(g.beklenen - r.beklenen) < 0.005 ? esc(sayiYaz(g.sayilan, 2)) : ''}" autocomplete="off">
          <div id="gs_fark" class="gs-fark" aria-live="polite"></div>
          <label for="gs_not">Not <small class="soluk">(fark varsa nedeni)</small></label><input id="gs_not" value="${esc(g ? g.notu || '' : '')}" placeholder="ör. 100 ₺ bozuk para Mehmet'e verildi">
          <button class="ana" id="gs_kapat">${g ? 'Yeniden kapat' : 'Kasayı kapat'}</button></div></div>
      <div class="kart"><h2>Bugün önceki borçlardan alınan</h2>
        ${Object.keys(r.tahsilat).length ? Object.entries(r.tahsilat).map(([k, v]) => satir(ad[k] || k, para(v))).join('') + satir('Toplam', para(toplam(r.tahsilat)), 'gs-buyuk') : '<div class="bos">Bugün eski borçtan tahsilat yok.</div>'}</div></div>
    <div class="kart"><h2>Kasa hareketleri <small class="soluk" style="font-weight:400">(${r.hareketler.length})</small></h2>
      ${tablo([{ b: 'İşlem', d: x => esc(x.ad) }, { b: 'Cari / açıklama', d: x => esc([x.cari_unvan, x.kategori, x.aciklama].filter(Boolean).join(' · ')) },
        { b: 'Giren', s: 'sag', d: x => x.giris ? `<span class="pozitif">${para(x.giris)}</span>` : '' }, { b: 'Çıkan', s: 'sag', d: x => x.cikis ? `<span class="negatif">${para(x.cikis)}</span>` : '' }],
        r.hareketler, { bos: 'Bu gün kasada hareket yok.' })}</div>
    ${r.gecmis.length ? `<div class="kart"><h2>Önceki gün sonları</h2>${tablo([{ b: 'Tarih', d: x => `<a href="#/gun-sonu?tarih=${x.tarih}&kasa=${x.hesap_id}">${tarih(x.tarih)}</a>` }, { b: 'Kasa', d: x => esc(x.kasa_ad) },
        { b: 'Olması gereken', s: 'sag', d: x => para(x.beklenen) }, { b: 'Sayılan', s: 'sag', d: x => para(x.sayilan) },
        { b: 'Fark', s: 'sag', d: x => Math.abs(x.fark) < 0.005 ? '<span class="pozitif">tuttu</span>' : `<b class="${x.fark < 0 ? 'negatif' : 'pozitif'}">${x.fark > 0 ? '+' : ''}${para(x.fark)}</b>` },
        { b: 'Kapatan', d: x => esc(x.kullanici || '') }, { b: 'Not', d: x => `<small>${esc(x.notu || '')}</small>` }], r.gecmis)}</div>` : ''}`;
  const git = (t, k) => { location.hash = `#/gun-sonu?tarih=${t}${k ? '&kasa=' + k : ''}`; };
  $('#gs_tarih').onchange = e => git(e.target.value || bugun(), $('#gs_kasa') && $('#gs_kasa').value);
  if ($('#gs_kasa')) $('#gs_kasa').onchange = e => git($('#gs_tarih').value, e.target.value);
  const farkCiz = () => {
    const v = $('#gs_sayilan').value.trim(), s = hesapla(v), f = $('#gs_fark');
    if (!v || Number.isNaN(s)) { f.className = 'gs-fark'; f.textContent = ''; return; }
    const fk = r2(s - r.beklenen);
    f.className = 'gs-fark ' + (Math.abs(fk) < 0.005 ? 'tuttu' : 'fark');
    f.textContent = Math.abs(fk) < 0.005 ? 'Kasa tuttu ✓' : `Kasa ${para(Math.abs(fk))} ${fk < 0 ? 'eksik' : 'fazla'}. Nedenini nota yazıp kapatabilirsiniz.`;
  };
  $('#gs_sayilan').addEventListener('input', farkCiz); farkCiz();
  $('#gs_kapat').onclick = async () => {
    const s = hesapla($('#gs_sayilan').value);
    if (!$('#gs_sayilan').value.trim() || Number.isNaN(s)) { bildir('Saydığınız parayı yazın.', true); hataIsaret($('#gs_sayilan')); $('#gs_sayilan').focus(); return; }
    const fk = r2(s - r.beklenen);
    if (Math.abs(fk) >= 0.005 && !$('#gs_not').value.trim() && !(await dikkatSor('kasada fark var', `<div class="uyari-kutu">Kasa <b>${para(Math.abs(fk))} ${fk < 0 ? 'eksik' : 'fazla'}</b>. Nedenini nota yazmanız iyi olur.</div>`, { devam: 'Notsuz kapat', geri: 'Not yazayım' }))) { $('#gs_not').focus(); return; }
    await dene(() => POST('gun-sonu', { tarih: r.tarih, hesap_id: r.kasa.id, sayilan: s, notu: $('#gs_not').value }));
    bildir(Math.abs(fk) < 0.005 ? 'Kasa kapatıldı. Kasa tuttu.' : 'Kasa kapatıldı, fark kaydedildi.'); yenile();
  };
  $('#gs_sayilan').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#gs_not').focus(); } });
  $('#gs_yazdir').onclick = async () => {
    const a = await GET('ayarlar'), sayi = hesapla($('#gs_sayilan').value), sayildi = $('#gs_sayilan').value.trim() && !Number.isNaN(sayi);
    const sat = (x, y) => `<tr><td>${x}</td><td class="s">${y}</td></tr>`;
    const govde = A5 + firmaUst(a, 'Gün Sonu', [`Tarih: <b>${tarih(r.tarih)}</b>`, esc(r.kasa.ad)])
      + `<h2>Satış</h2><table><tbody>${sat('Satış toplamı', para(r.satis))}${r.iade ? sat('Satıştan iade', para(r.iade)) : ''}
        ${Object.entries(r.pesin).map(([k, v]) => sat('Satışta alınan · ' + (ad[k] || k), para(v))).join('')}${sat('Veresiye', para(r.veresiye))}</tbody></table>
        ${Object.keys(r.tahsilat).length ? `<h2>Eski borçtan tahsilat</h2><table><tbody>${Object.entries(r.tahsilat).map(([k, v]) => sat(ad[k] || k, para(v))).join('')}</tbody></table>` : ''}
        <h2>Kasa</h2><table><tbody>${sat('Sabah kasada', para(r.acilis))}${sat('+ Giren', para(r.giris))}${sat('− Çıkan', para(r.cikis))}
        <tr><td><b>Olması gereken</b></td><td class="s"><b>${para(r.beklenen)}</b></td></tr>
        ${sayildi ? sat('Sayılan', para(sayi)) + sat('Fark', Math.abs(sayi - r.beklenen) < 0.005 ? 'tuttu' : para(r2(sayi - r.beklenen))) : sat('Sayılan', '……………………')}</tbody></table>
        ${$('#gs_not').value.trim() ? `<div class="not">Not: ${esc($('#gs_not').value.trim())}</div>` : ''}
        <div class="kutu imza"><div>Kasayı teslim eden<br><br>İmza</div><div style="text-align:right">Kasayı teslim alan<br><br>İmza</div></div>`;
    gonderModal({ baslik: `Gün sonu ${tarih(r.tarih)}`, konu: `Gün sonu ${tarih(r.tarih)} - ${a.firma_unvan || ''}`, metin: `Gün sonu ${tarih(r.tarih)}\nSatış: ${para(r.satis)}\nKasada olması gereken: ${para(r.beklenen)}`, govde: () => govde });
  };
}
/* --- Eksi kasa / banka uyarısı: kasada olmayan para çıkarken sorar, durdurmaz. cikislar: [{ hesap_id, tutar }]. Devam: true --- */
async function eksiKasaSor(cikislar) {
  const l = (cikislar || []).filter(x => x && +x.hesap_id && +x.tutar > 0);
  if (!l.length) return true;
  const hs = await GET('hesaplar').catch(() => []);
  const top = {}; l.forEach(x => { top[+x.hesap_id] = r2((top[+x.hesap_id] || 0) + +x.tutar); });
  const eksi = Object.entries(top).map(([id, t]) => ({ h: hs.find(h => h.id === +id), t })).filter(x => x.h && ['kasa', 'banka'].includes(x.h.tur) && x.h.bakiye != null && x.h.bakiye - x.t < -0.005);
  if (!eksi.length) return true;
  return dikkatSor(eksi.length > 1 ? 'hesaplar eksiye düşecek' : `${eksi[0].h.ad} eksiye düşecek`,
    `${eksi.map(x => `<table class="alarm-tablo eksi-kasa"><tbody><tr><td>${esc(x.h.ad)} şu an</td><td>${para(x.h.bakiye)}</td></tr><tr><td>Bu çıkış</td><td>${para(x.t)}</td></tr>
      <tr class="alarm-fark"><td>Sonra</td><td>${para(r2(x.h.bakiye - x.t))}</td></tr></tbody></table>`).join('')}
    <p>${eksi.some(x => x.h.tur === 'kasa') ? 'Kasada olmayan para çıkamaz. Ödeme bankadan mı yapıldı, ya da önce bir tahsilat mı girilmedi?' : 'Banka hesabı eksiye düşecek (ek hesap kullanılıyorsa doğru olabilir).'}</p>`,
    { devam: 'Yine de kaydet', geri: 'Geri dön, düzelteyim' });
}
const SMTP_ALANLAR = [
  { ad: 'smtp_kullanici', etiket: 'E-posta adresiniz', ipucu: 'Örn: isminiz@gmail.com' },
  { ad: 'smtp_sifre', etiket: 'Uygulama şifresi', tip: 'password' },
  { ad: 'smtp_gonderen', etiket: 'Gönderen adı', ipucu: 'Alıcının gördüğü ad' },
  { ad: 'smtp_sunucu', etiket: 'SMTP sunucu' },
  { ad: 'smtp_port', etiket: 'Port' },
  { ad: 'smtp_guvenlik', etiket: 'Güvenlik', tip: 'select', secenekler: [['ssl', 'SSL (port 465)'], ['starttls', 'STARTTLS (port 587)']] },
];

async function firmaAdi() { try { const a = await GET('ayarlar'); $('#firma-adi').textContent = a.firma_unvan || ''; } catch (e) { /* sessiz */ } }

// Hesap makinesi kutuları: çıkınca ya da Enter'a basınca işlemin sonucunu yaz
document.addEventListener('focusout', e => { if (e.target.classList && e.target.classList.contains('hesap')) hesapUygula(e.target); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('hesap')) hesapUygula(e.target); }, true);

// ------------------------------------------------------------------ Aranabilir seçim kutusu
/* Cari seçilen bütün açılır listeleri (cari_id, hedef_cari_id, ciro_cari_id, #b_cari …) yazarak aranabilir yapar.
   Asıl <select> gizli kalır; değeri okuyan/yazan kod aynen çalışır. */
function aramaliSecimler() {
  $$('select:not([data-aranabilir])').forEach(sel => {
    const anahtar = sel.name || sel.id || sel.dataset.a || '';
    if (!/cari/.test(anahtar) && sel.dataset.ara === undefined) return;
    aramaliSecim(sel);
  });
}
function aramaliSecim(sel) {
  sel.dataset.aranabilir = '1';
  const kutu = document.createElement('div');
  kutu.className = 'ara-secim';
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'ara-girdi'; inp.autocomplete = 'off'; inp.placeholder = 'Yazarak arayın…';
  if (sel.id) inp.dataset.secimIcin = sel.id;
  sel.parentNode.insertBefore(kutu, sel);
  kutu.append(inp, sel);
  sel.style.display = 'none';
  const secili = () => { const o = sel.options[sel.selectedIndex]; return o && o.value ? o.textContent : ''; };
  inp.value = secili();
  const sec = o => {
    sel.value = o.value; inp.value = o.textContent;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const ac = () => {
    const metin = inp.value === secili() ? '' : inp.value;
    const kelimeler = trKucuk(metin).split(/\s+/).filter(Boolean);
    const liste = [...sel.options].filter(o => o.value && aramaUyar(kelimeler.join(' '), o.textContent)).sort((x, y) => kelimeler.length ? aramaOnce(metin, x.textContent) - aramaOnce(metin, y.textContent) : 0).slice(0, 80)
      .map(o => ({ html: `<b>${esc(o.textContent)}</b>`, sec: () => sec(o) }));
    if (!liste.length) liste.push({ html: '<span class="soluk">Eşleşen kayıt yok</span>', sec: () => {} });
    oneriAc(inp, liste);
  };
  inp.addEventListener('focus', () => { inp.select(); if (!secili()) ac(); });
  inp.addEventListener('click', ac);
  inp.addEventListener('input', ac);
  inp.addEventListener('keydown', e => oneriTus(e));
  inp.addEventListener('blur', () => setTimeout(() => { if (ONERI.input === inp) oneriKapat(); inp.value = secili(); }, 150));
  sel.addEventListener('change', () => { inp.value = secili(); });
  sel.focus = () => inp.focus();  // "cari seçin" uyarısında imleç arama kutusuna gelsin
}

// ------------------------------------------------------------------ İkonlar
/* Programın içine gömülü çizgisel ikonlar (internet gerekmez). 24x24, çizgi kalınlığı 2. */
const IKON = {
  soru: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-1 .6-1.5 1.1-1.5 2.2"/><path d="M12 17.2v.1"/>',
  arti: '<path d="M12 5v14M5 12h14"/>',
  kaydet: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><path d="M8 21v-7h8v7"/>',
  yazdir: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  gonder: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  duzenle: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  iptal: '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
  sil: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/><path d="M10 11v6M14 11v6"/>',
  tahsilat: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="14.5" r="1.2"/>',
  odeme: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  virman: '<path d="M4 7h16l-4-4"/><path d="M20 17H4l4 4"/>',
  fis: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 17h6M9 9h2"/>',
  indir: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/>',
  eposta: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  whatsapp: '<path d="M21 12a9 9 0 0 1-13.4 7.9L3 21l1.2-4.4A9 9 0 1 1 21 12z"/><path d="M9 9.5c.3 2.3 2.2 4.2 4.5 4.5"/>',
  onay: '<path d="m5 12 5 5L20 7"/>',
  teslim: '<path d="M2 6h12v10H2z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="6.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
  gerial: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  donustur: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  kapat: '<path d="M18 6 6 18M6 6l12 12"/>',
  stok: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  takvim: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  liste: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  ev: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  pano: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2"/><path d="M9 11h6M9 15h4"/>',
  fatura: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  kisiler: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14a6 6 0 0 1 3.5 6"/>',
  banka: '<path d="m3 9 9-5 9 5"/><path d="M5 9v9M9.5 9v9M14.5 9v9M19 9v9M3 20h18"/>',
  grafik: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  cek: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 14h6M15 10h3"/>',
  rapor: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  arsiv: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9"/><path d="M10 13h4"/>',
  ayar: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  daralt: '<path d="m7 4 5 5 5-5"/><path d="m7 20 5-5 5 5"/>',
  genislet: '<path d="m7 9 5-5 5 5"/><path d="m7 15 5 5 5-5"/>',
  tamekran: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
};
const ikonSvg = ad => `<svg class="ikon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IKON[ad] || ''}</svg>`;

/* Düğme yazısına göre ikon (yukarıdan aşağı ilk eşleşen kazanır) */
const DUGME_IKON = [
  [/^\+/, 'arti'],
  [/whatsapp/i, 'whatsapp'],
  [/e-posta|gmail/i, 'eposta'],
  [/indir/i, 'indir'],
  [/gönder/i, 'gonder'],
  [/yazdır/i, 'yazdir'],
  [/tahsil/i, 'tahsilat'],
  [/ödeme|ödendi/i, 'odeme'],
  [/virman|aktar|ciro/i, 'virman'],
  [/borç \/ alacak|fişi/i, 'fis'],
  [/teslim/i, 'teslim'],
  [/çevir|faturala/i, 'donustur'],
  [/geri al|yeniden aç|bekliyor yap|sıfırla|^iade$/i, 'gerial'],
  [/iptal|reddedildi|karşılıksız/i, 'iptal'],
  [/^sil$/i, 'sil'],
  [/düzenle/i, 'duzenle'],
  [/kaydet/i, 'kaydet'],
  [/onayla|doldur|uygula|tamamla/i, 'onay'],
  [/^git$|^aç$/i, 'donustur'],
  [/^daralt$/i, 'daralt'],
  [/^genişlet$/i, 'genislet'],
  [/tam ekran/i, 'tamekran'],
  [/kapat|vazgeç|şimdi değil/i, 'kapat'],
  [/stok/i, 'stok'],
  [/bu yıl|bu ay/i, 'takvim'],
  [/^tümü$/i, 'liste'],
  [/^\+|yeni|ekle/i, 'arti'],
  [/fatura|teklif|sipariş/i, 'fis'],
];
const MENU_IKON = { panel: 'ev', teklif: 'fis', siparis: 'pano', fatura: 'fatura', cariler: 'kisiler', urunler: 'stok', depolar: 'ev', kasa: 'banka',
  'gelir-gider': 'grafik', cekler: 'cek', krediler: 'banka', personel: 'kisiler', raporlar: 'rapor', silinenler: 'arsiv', ayarlar: 'ayar', hatirlatmalar: 'takvim', yazdirma: 'yazdir', listeler: 'liste', rehber: 'soru', 'gun-sonu': 'takvim',
  siparisler: 'pano', satis_siparis: 'pano', alis_siparis: 'pano', satis_fatura: 'fatura', perakende_fatura: 'fis', alis_fatura: 'fatura', satis_iade: 'gerial', alis_iade: 'gerial' };

/* Renk teması: düğmenin yazısına göre anlamlı renk (renk sınıfı verilmemiş düğmelerde).
   Tahsilat yeşil · ödeme turuncu · kaydet / uygula mavi · yazdır / gönder / makbuz mor · WhatsApp yeşil
   iptal / sil kırmızı zemin beyaz yazı · düzenle açık mavi · vazgeç / kapat gri */
const DUGME_RENK = [
  [/whatsapp/i, 't-wp'],
  [/iptal et|^sil$|^✕$|kaldır|reddedildi|karşılıksız|siparişi iptal|sıfırla/i, 't-kirmizi'],
  [/tahsil/i, 't-yesil'],
  [/ödeme yap|^ödeme$|ödeme ekle|ödeme al/i, 't-turuncu'],
  [/yazdır|gönder|makbuz|pdf|e-posta|gmail|ekstre/i, 't-mor'],
  [/kaydet|^uygula$|onayla|^seç$|kullan$|^tamam/i, 't-mavi'],
  [/düzenle/i, 't-acik'],
  [/vazgeç|kapat|şimdi değil|geri dön/i, 't-gri'],
];
const RENKSIZ = ['ana', 'renkli', 'yesil', 'secili', 'fiyat-sec', 'modal-kapat', 'sessiz-dugme'];
function renklendir(b, yazi) {
  if ([...b.classList].some(c => RENKSIZ.includes(c) || c.startsWith('t-') || c.startsWith('r-'))) return;
  if (b.closest('.sekmeler, .mini-secim, .fs-yon, .tev-secenek, .g-sablon, .yz-onizle-sec, .ls-hizli, .ep-hazir, .liste-turleri')) return;  // seçim düğmeleri sade kalır
  const e = DUGME_RENK.find(([rx]) => rx.test(yazi));
  if (e) b.classList.add(e[1]);
  else if (b.classList.contains('tehlike')) b.classList.add('t-kirmizi');
}
function ikonla() {
  menuGruplari();
  $$('#menu nav a:not([data-ikonlu])').forEach(a => { a.dataset.ikonlu = ''; if (MENU_IKON[a.dataset.m]) a.insertAdjacentHTML('afterbegin', ikonSvg(MENU_IKON[a.dataset.m])); });
  $$('button:not([data-ikonlu]), a.btn:not([data-ikonlu])').forEach(b => {
    b.dataset.ikonlu = '';
    const yazi = b.textContent.trim();
    renklendir(b, yazi.toLocaleLowerCase('tr'));
    if (!yazi || yazi.length < 2 || b.querySelector('svg')) return;  // ✕ gibi sembol düğmelere dokunma
    const kucuk = yazi.toLocaleLowerCase('tr');  // "İptal" → "iptal" (Türkçe İ/ı doğru eşleşsin)
    const e = DUGME_IKON.find(([rx]) => rx.test(kucuk));
    if (!e) return;
    if (e[1] === 'arti') {  // "+ Yeni cari" → ikon zaten artı; yazıdaki "+" işaretini kaldır
      const ilk = [...b.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
      if (ilk) ilk.textContent = ilk.textContent.replace(/^\s*\+\s*/, '');
    }
    b.insertAdjacentHTML('afterbegin', ikonSvg(e[1]));
  });
}
let ikonBekliyor = false;
new MutationObserver(() => {
  if (ikonBekliyor) return;
  ikonBekliyor = true;
  requestAnimationFrame(() => { ikonBekliyor = false; ikonla(); aramaliSecimler(); });
}).observe(document.body, { childList: true, subtree: true });

/* --- Üst orta: canlı döviz kuru (3 saniyede bir sıradaki) ve altında akan ekonomi haberleri. Gizlenip açılabilir. --- */
const FN_BAYRAK = { USD: '🇺🇸', EUR: '🇪🇺', GBP: '🇬🇧', BTC: '₿', ALTIN: '🟡' };
function finansBaslat() {
  if ($('#finans')) return;
  document.body.insertAdjacentHTML('beforeend', `<div id="finans" hidden title="Sürükleyerek istediğiniz yere taşıyın · çift tıklayınca üst ortaya döner">
      <div class="fn-ust"><span class="fn-canli"><i></i>CANLI</span><div class="fn-kur" id="fn_kur"><span class="soluk">Kurlar yükleniyor…</span></div></div>
      <div class="fn-haber"><span class="fn-etiket">EKONOMİ</span><div class="kayan"><span id="fn_haber">Haberler yükleniyor…</span></div></div>
      <button class="fn-gizle" id="fn_gizle" data-ikonlu title="Bandı gizle">✕</button>
    </div>
    <button id="finans_ac" data-ikonlu hidden title="Döviz kuru ve ekonomi haberleri bandını göster">💱 Kurlar</button>`);
  let veri = { kurlar: [], haberler: [] }, sira = 0, cevirici = null;
  const ondalik = k => k === 'BTC' ? 0 : k === 'ALTIN' ? 2 : 4;
  const yaz = (v, k) => v == null ? '—' : v.toLocaleString('tr-TR', { minimumFractionDigits: ondalik(k), maximumFractionDigits: ondalik(k) });
  const goster = () => {
    const l = veri.kurlar; if (!l.length) return;
    const k = l[sira % l.length]; sira++;
    const d = k.degisim, yon = d > 0 ? 'yukari' : d < 0 ? 'asagi' : '';
    const el = $('#fn_kur');
    el.innerHTML = `<div class="fn-satir">
      <span class="fn-kod">${FN_BAYRAK[k.kod] || ''} ${esc(k.kod === 'ALTIN' ? 'GRAM' : k.kod)}</span><span class="fn-ad">${esc(k.ad)}</span>
      <span class="fn-deger"><small>Alış</small><b>${yaz(k.alis, k.kod)}</b></span><span class="fn-deger"><small>Satış</small><b>${yaz(k.satis, k.kod)}</b></span>
      <span class="fn-degisim ${yon}">${d == null ? '' : `${d > 0 ? '▲' : d < 0 ? '▼' : '■'} %${Math.abs(d).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`}</span></div>`;
  };
  const getir = async () => {
    try {
      veri = await GET('finans');
      $('#fn_haber').textContent = veri.haberler.length ? veri.haberler.join('   ◆   ') : 'Ekonomi haberleri şu an alınamadı (internet bağlantısını kontrol edin).';
      if (!veri.kurlar.length) $('#fn_kur').innerHTML = '<span class="soluk">Kurlar alınamadı · internet yok mu?</span>';
      else if (!cevirici) { goster(); cevirici = setInterval(goster, 3000); }
    } catch (e) { /* sessizce yeniden denenir */ }
  };
  const uygula = () => {
    const gizli = localStorage.getItem('finans_gizli') === '1';
    $('#finans').hidden = gizli; $('#finans_ac').hidden = !gizli;
    document.body.classList.toggle('finans-acik', !gizli);
  };
  $('#fn_gizle').onclick = () => { localStorage.setItem('finans_gizli', '1'); uygula(); };
  $('#finans_ac').onclick = () => { localStorage.removeItem('finans_gizli'); uygula(); };
  // Sürükle-bırak: bant tutulup istenen yere taşınır, yeri hatırlanır. Çift tıklayınca üst ortaya döner.
  const fn = $('#finans');
  const yerlestir = () => {
    let k = null; try { k = JSON.parse(localStorage.getItem('finans_konum') || 'null'); } catch (e) { /* bozuksa varsayılan */ }
    if (!k) { fn.style.left = ''; fn.style.top = ''; fn.classList.remove('tasindi'); }
    else {
      const z = ZOOM(), x = Math.min(Math.max(0, k.x), innerWidth / z - fn.offsetWidth), y = Math.min(Math.max(0, k.y), innerHeight / z - fn.offsetHeight);
      fn.style.left = x + 'px'; fn.style.top = y + 'px'; fn.classList.add('tasindi');
    }
    document.body.classList.toggle('finans-ustte', !k || k.y < 34);
  };
  fn.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const z = ZOOM(), r = olcu(fn), dx = e.clientX / z - r.left, dy = e.clientY / z - r.top;
    fn.setPointerCapture(e.pointerId); fn.classList.add('suruklen');
    const tasi = ev => {
      const x = Math.min(Math.max(0, ev.clientX / z - dx), innerWidth / z - r.width), y = Math.min(Math.max(0, ev.clientY / z - dy), innerHeight / z - r.height);
      fn.style.left = x + 'px'; fn.style.top = y + 'px'; fn.classList.add('tasindi');
    };
    const birak = () => {
      fn.removeEventListener('pointermove', tasi); fn.removeEventListener('pointerup', birak); fn.classList.remove('suruklen');
      const r2 = olcu(fn); localStorage.setItem('finans_konum', JSON.stringify({ x: Math.round(r2.left), y: Math.round(r2.top) })); yerlestir();
    };
    fn.addEventListener('pointermove', tasi); fn.addEventListener('pointerup', birak);
  });
  fn.addEventListener('dblclick', e => { if (e.target.closest('button')) return; localStorage.removeItem('finans_konum'); yerlestir(); });
  addEventListener('resize', yerlestir);
  uygula(); yerlestir(); getir(); setInterval(getir, 60 * 1000);
}

/* Belge düzenlerken kaydedilmemiş değişiklik varsa sayfadan çıkmadan önce sorulur */
let AYRILMA_SORUYOR = false;
function ayrilmaSor(hedef) {
  if (AYRILMA_SORUYOR) return;
  AYRILMA_SORUYOR = true; oneriKapat(); ses('dikkat');
  const ad = ($('.ed-ad') || {}).textContent || 'Bu belge';
  const m = modalAc({
    baslik: 'Kaydedilmemiş değişiklik var', sinif: 'emin-modal ayril-modal',
    govde: `<div class="emin-ic"><div class="emin-isaret">!</div><div><p><b>${esc(ad.trim())}</b> henüz kaydedilmedi.</p><p>Çıkarsanız yazdıklarınız silinir.</p></div></div>`,
    kapaninca: () => { AYRILMA_SORUYOR = false; },
    dugmeler: [
      { metin: 'Kaydetmeden çık', sinif: 'tehlike', tikla: k => { k(); AYRILMA_SORUYOR = false; AYRILMA_KONTROL = null; location.replace(hedef); } },
      { metin: 'Kaydet', tikla: k => { k(); AYRILMA_SORUYOR = false; const b = $('#b_kaydet'); if (b) b.click(); } },
      { metin: 'Sayfada kal', sinif: 'ana', tikla: k => { k(); AYRILMA_SORUYOR = false; } },
    ],
  });
  m.arka.setAttribute('role', 'alertdialog');
  setTimeout(() => { const b = $('footer button:last-child', m.arka); if (b) b.focus(); }, 40);  // yanlışlıkla Enter'a basılırsa sayfada kalır
}
window.addEventListener('hashchange', () => {
  if (AYRILMA_KONTROL && AYRILMA_KONTROL()) {
    // Adres hemen geri alınır, soru program içi pencerede sorulur
    const hedef = location.hash || '#/';
    history.replaceState(null, '', SON_ADRES); ayrilmaSor(hedef); return;
  }
  AYRILMA_KONTROL = null; SON_ADRES = location.hash;
  oneriKapat(); yonlendir();
});
window.addEventListener('beforeunload', e => { if (AYRILMA_KONTROL && AYRILMA_KONTROL()) { e.preventDefault(); e.returnValue = ''; } });
ikonla();
(async () => {
  const d = await fetch('/api/giris').then(r => r.json()).catch(() => ({ acik: false }));
  KULLANICI_VAR = (d.kullanicilar || []).length > 1; benAyarla(d.ben); if (d.ben) setTimeout(() => bildirimGoster(), 1500);
  if (d.acik) { const r = await fetch('/api/kategoriler').catch(() => null); if (r && r.status === 401) await girisEkrani(); else GIRIS_ACIK = true; }
  $('#kilitle').onclick = kilitle;
  await sartlarKontrol();  // kullanım şartları kabul edilmeden program açılmaz
  firmaAdi();
  finansBaslat();
  yonlendir();
  demoSeridi();
})();
/* Kullanım şartları: ilk açılışta (ve metnin yeni sürümünde) okunup kabul edilmeden program kullanılamaz */
async function sartlarKontrol() {
  let d;
  try { d = await fetch('/api/sartlar').then(r => r.json()); } catch (e) { return; }
  if (!d || d.gecerli || d.html === undefined) return;
  await new Promise(bitti => {
    const k = document.createElement('div'); k.id = 'sartlar_ekran';
    k.innerHTML = `<div class="sk-kart">
      <div class="sk-bas"><img src="/basit-defter-logo.svg" alt=""><div><b>Basit Defter'e hoş geldiniz</b><small>Basit Defter ücretsiz bir iç kayıt programıdır ve <b>henüz geliştirme aşamasındadır; hata içerebilir.</b> Resmî muhasebe, e-Fatura ya da mali müşavirin yerine geçmez; "olduğu gibi" verilir ve kendi riskinizle kullanılır.${d.demo ? ' <b>Bu demo sürümdür; 30 gün çalışır ve içindeki örnek veriler hayalîdir.</b>' : ''}</small><small>Lütfen aşağıdaki Kullanım Şartları'nın tamamını okuyun. Üç kutunun üçünü de işaretlemeden program açılmaz.</small></div></div>
      <div class="sk-metin" tabindex="0">${d.html}</div>
      <div class="sk-onaylar">${(d.onaylar || []).map((o, i) => `<label class="onay sk-onay"><input type="checkbox" data-sk-onay="${i}" disabled> <span><b>${i + 1}.</b> ${esc(o)}</span></label>`).join('')}</div>
      <small class="soluk sk-ipucu">Onay kutuları, metnin sonuna kadar kaydırınca açılır. Programı kullanmak için ${(d.onaylar || []).length} kutunun hepsini işaretleyin.</small>
      <div class="sk-dugmeler"><button type="button" class="tehlike" id="sk_hayir">Kabul etmiyorum, çık</button><button type="button" class="ana" id="sk_evet" disabled>Kabul ediyorum, devam et</button></div>
      <small class="soluk sk-surum">Bu şartları her zaman Ayarlar → Hakkında bölümünden yeniden okuyabilirsiniz.</small></div>${IMZA_HTML}`;
    document.body.appendChild(k);
    const metin = $('.sk-metin', k), onaylar = $$('[data-sk-onay]', k), evet = $('#sk_evet', k);
    const sonaGeldi = () => { if (metin.scrollTop + metin.clientHeight >= metin.scrollHeight - 24) { onaylar.forEach(x => { x.disabled = false; }); $('.sk-ipucu', k).textContent = 'Programı kullanmak için ' + onaylar.length + ' kutunun hepsini işaretleyin.'; } };
    metin.addEventListener('scroll', sonaGeldi); setTimeout(sonaGeldi, 300);
    onaylar.forEach(x => x.onchange = () => { evet.disabled = !onaylar.every(y => y.checked); x.closest('label').classList.toggle('isaretli', x.checked); });
    evet.onclick = async () => {
      try { await POST('sartlar/kabul', { surum: d.surum, onaylar: onaylar.map(x => x.checked) }); } catch (e) { bildir(e.message, true); return; }
      k.remove(); bitti();
    };
    $('#sk_hayir', k).onclick = () => {
      $('.sk-kart', k).innerHTML = `<div class="sk-bas"><img src="/basit-defter-logo.svg" alt=""><div><b>Program açılmadı</b><small>Kullanım şartları kabul edilmeden Basit Defter kullanılamaz. Bu pencereyi kapatabilirsiniz.</small></div></div>
        <div class="sk-dugmeler"><button type="button" class="ana" onclick="location.reload()">Şartları yeniden oku</button></div>`;
    };
  });
}
async function sartlarOku() {
  const d = await GET('sartlar');
  modalAc({ baslik: 'Kullanım şartları', genis: 'cok', govde: `<div class="sk-metin sk-okuma">${d.html}</div>
    <p class="soluk" style="margin-bottom:0">Sürüm ${esc(d.surum)}${d.kabul ? ` · ${zaman(d.kabul.tarih)} tarihinde kabul edildi${d.kabul.kim ? ' (' + esc(d.kabul.kim) + ')' : ''}` : ''}</p>`,
    dugmeler: [{ metin: 'Yazdır', tikla: () => yazdirAc('Kullanım şartları', `<div class="sartlar-cikti">${d.html}</div>`) }, { metin: 'Kapat', sinif: 'ana', tikla: k => k() }] });
}
/* Demo sürümü: altta küçük şerit; kayıtların ne zamana kadar duracağı ve "Baştan başlat" */
async function demoSeridi() {
  const d = await fetch('/api/demo').then(r => r.json()).catch(() => ({}));
  if (!d.demo) return;
  document.body.classList.add('demo-kipi');
  const rozet = $('#surum_rozet'); if (rozet) rozet.textContent = 'DEMO · GELİŞTİRME SÜRÜMÜ';
  const s = document.createElement('div'); s.id = 'demo_serit';
  // Sol menüde, logonun (ve bildirim zilinin) altında durur; sayfadaki düğmelerin üstüne binmez
  s.innerHTML = `<div class="ds-ust"><b>DEMO</b><span>${d.kalan_gun} gün kaldı</span></div>
    <small>Kayıtlarınız <b>${tarih(d.bitis)}</b> tarihine kadar saklanır, sonra örnek verilerle baştan başlar.</small>
    <button class="kucuk" id="demo_sifirla">↺ Baştan başlat</button>`;
  const yer = $('#menu #zil') || $('#menu .logo');
  if (yer) yer.insertAdjacentElement('afterend', s); else document.body.appendChild(s);
  $('#demo_sifirla', s).onclick = async () => {
    if (!await eminMisin('Demo baştan başlasın mı? Sizin girdiğiniz bütün kayıtlar silinir, örnek veriler geri gelir.', { evet: 'Evet, baştan başlat', baslik: 'Demoyu baştan başlat' })) return;
    await dene(() => POST('demo/sifirla', {}));
    bildir('Demo baştan başladı.'); setTimeout(() => location.reload(), 600);
  };
}

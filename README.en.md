<p align="center">
  <img src="docs/gorseller/kapak.png" alt="Basit Defter" width="100%">
</p>

<h1 align="center">Basit Defter</h1>

<p align="center"><b>Simple bookkeeping for small shopkeepers, in plain Turkish. No accounting knowledge needed.</b><br>
Free · Works offline · Your data stays on your own computer</p>

<p align="center"><a href="https://github.com/tanergoren-lgtm/basit-defter/releases/latest/download/BasitDefter.zip"><b>⬇ Download the program (Windows, single file, no installation)</b></a> &nbsp;·&nbsp; <a href="https://drive.google.com/file/d/1_H4rpa-rke6cOBkMtgvmPRvgwPJb-vha/view?usp=drivesdk"><b>Demo with sample data</b></a></p>

<p align="center"><a href="README.md">Türkçe</a> · English</p>

> **Development version:** Basit Defter is still under development, not a finished (stable) release, and may contain bugs; do not rely on it as your only record, and back up regularly.

---

**Basit Defter** ("Simple Ledger") is a free, desktop pre-accounting program for small shops and businesses in Türkiye. It was built by a shopkeeper for shopkeepers: short screens, plain words, no "debit/credit/journal" jargon. It answers the everyday questions: *who owes me how much, whom do I owe, and how much cash should be in the till?*

> **Note:** The program's interface is in **Turkish only**. It follows Turkish business practice (cheques and promissory notes, KDV/VAT rates, withholding). It is an **internal record-keeping tool**; it does **not** replace official e-Invoice (e-Fatura / e-Arşiv), tax filings or a certified accountant.

![Home screen](docs/ekran-goruntuleri/01-ana-sayfa.png)

## Why Basit Defter?

- **No accounting knowledge needed:** the screen says "who owes me how much", not "debit / credit".
- **One click for everyday work:** coloured shortcuts for sales invoice, collection, quote and purchase; you choose which ones appear.
- **Your data stays with you:** works offline, no account, nothing is sent anywhere.
- **No installation, no fees:** download one file and double-click. Free, no subscription, no ads.
- **Born in a real shop:** designed from the daily needs of a timber merchant's own shop.

![Basit Defter tour](docs/gorseller/basit-defter-tur.gif)

| | |
|---|---|
| ![Shortcut bar](docs/ekran-goruntuleri/17-kisayol-cubugu.png) Shortcut bar and "More" menu | ![Edit shortcuts](docs/ekran-goruntuleri/18-kisayol-ayarlari.png) Edit your shortcuts |
| ![Print / send](docs/ekran-goruntuleri/19-yazdir-gonder.png) Print, PDF, WhatsApp | ![Help](docs/ekran-goruntuleri/16-nasil-yaparim.png) Built-in "How do I…?" guide |

## What it does

- **Customer credit book (veresiye):** balances, overdue amounts and payment promises for every customer and supplier at a glance, with reminders.
- **Quote → order → partial delivery:** turn an accepted quote into an order with one click and deliver it piece by piece; the program tracks what is still to be delivered and paid.
- **Sales and purchases:** invoices update stock automatically. VAT rates come from the product card; totals show VAT per rate.
- **Payments:** cash, card, bank transfer, cheque and promissory note, or any mix of them.
- **Cheques and notes:** portfolio, endorsement, bank deposit, bounced cheques, due dates.
- **Stock and warehouses:** product cards with photos, warehouses, stock counts.
- **Cash and end of day:** count the till in the evening, the program tells you what it should be.
- **Recurring expenses:** define rent, electricity etc. once, post them each month with one click.
- **Documents:** print, PDF, e-mail, or send to WhatsApp as an image with one click.
- **Safety features:** password, confirmation code on delete, undo for deleted records, automatic daily backup attempts (keeping your own external backups is still your responsibility).
- **Built-in "How do I…?" guide.**

## Screenshots

| | |
|---|---|
| ![Customer card](docs/ekran-goruntuleri/02-cari-karti.png) Customer card | ![Order](docs/ekran-goruntuleri/05-siparis-parca-parca-teslim.png) Order with partial deliveries |
| ![Invoice](docs/ekran-goruntuleri/06-satis-faturasi.png) Sales invoice | ![Products](docs/ekran-goruntuleri/08-urunler-ve-stoklar.png) Products and stock |
| ![Stock card](docs/ekran-goruntuleri/09-stok-karti.png) Stock card | ![Login](docs/ekran-goruntuleri/00-giris-ekrani.png) Login screen |

All company names, people, phone numbers, addresses, tax numbers and e-mail addresses in the screenshots are **fictitious**.

## Installation (Windows)

1. Download [BasitDefter.zip](https://github.com/tanergoren-lgtm/basit-defter/releases/latest/download/BasitDefter.zip) and unzip it.
2. Put **BasitDefter.exe** in any folder and double-click it. No installation is needed.
3. If Windows shows "Windows protected your PC", click "More info → Run anyway" (the program is not code-signed).
4. The program opens in your browser. First password: **1923**; you are asked to set your own right away.

Your data stays on your computer in `%LOCALAPPDATA%\BasitDefter`. To update, download the new exe from [Releases](https://github.com/tanergoren-lgtm/basit-defter/releases/latest) and replace the old one; your records stay.

From source: install [Python 3](https://www.python.org/downloads/), download this repository (**Code → Download ZIP**), unzip it and double-click `Baslat.bat`. No extra packages are needed. On first start you are asked to read and accept the terms of use (in Turkish).

## License and terms

Basit Defter is **free of charge** (the developer has no commercial purpose; you may use it in your own business), provided **"as is"** without any warranty. It is **source-available, not open source**: you may use it free of charge in your own business and share the unmodified original for free, but you may not sell it, rename it or distribute modified versions. See [LISANS.md](LISANS.md) (includes a short English summary) and [KULLANIM-SARTLARI.md](KULLANIM-SARTLARI.md).

<p align="center"><sub>Official page: <a href="https://github.com/tanergoren-lgtm/basit-defter">github.com/tanergoren-lgtm/basit-defter</a></sub></p>

<p align="center"><sub>Basit Defter · Developed by Taner Gören · <img src="static/tr-bayrak.svg" width="16" alt=""> Made in Türkiye</sub></p>

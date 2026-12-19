# Modul Informatika — Sirajuddin Sudirman, S.Pd., M.Pd.

Web statis responsif (Laptop & HP, mendukung PWA / Add to Home Screen & akses offline) untuk **Modul Pembelajaran Mendalam Informatika Fase D** lengkap **Kelas VII, Kelas VIII, dan Kelas IX** (Semester Genap 2026/2027).

## Fitur Utama
- **Lengkap 3 Kelas (Kelas VII, VIII, IX)** — PROTA, PROMES, ATP, Jadwal Mengajar, Agenda Mengajar, Analisis Pekan Efektif, Peta Kendali & KKTP, serta seluruh Pertemuan RPM & LKPD.
- **Responsif Laptop & HP** — tabel rapi penuh di laptop dan kartu terpisah modern di HP tanpa scroll ke samping.
- **PWA (Add to Home Screen & Offline)** — dapat dipasang ke layar utama HP setelah di-publish ke GitHub Pages dan tetap bisa dibuka saat offline.
- **Progres Mengajar & Sinkronisasi Online (Laptop ↔ HP)** — tandai pertemuan *Selesai Diajarkan* dari halaman RPM atau Agenda Mengajar; satu blok langsung berubah warna, progres otomatis terhitung di Beranda, dan dapat disinkronkan secara online antar perangkat.
- **Mode Terang & Gelap** — palet lembut *Ice, Fresh Water, Plaster, Linen*.

## Menjalankan Secara Lokal
```bash
cd modul-digital
python3 -m http.server 8000
```
Buka `http://localhost:8000` di browser.

## Push ke GitHub & Aktifkan GitHub Pages
```bash
cd modul-digital
git init
git add .
git commit -m "Rilis Modul Informatika Kelas 7, 8, dan 9"
git branch -M main
git remote add origin https://github.com/<username>/<nama-repo>.git
git push -u origin main
```
Di GitHub: **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
Setelah situs live, buka di Chrome/Safari HP lalu pilih **Add to Home Screen** (Tambahkan ke Layar Utama).

## Cara Mengaktifkan Sinkronisasi Progres Online (Laptop ↔ HP)
1. Buka [Firebase Console](https://console.firebase.google.com/) (gratis dengan akun Google), buat proyek baru, lalu aktifkan **Build → Realtime Database → Create Database** (pilih lokasi *Singapore / asia-southeast1*, mulai dalam *Test mode* atau atur aturan baca/tulis pada path `modul-progress`).
2. Salin URL database Anda (contoh: `https://nama-proyek-default-rtdb.asia-southeast1.firebasedatabase.app/`).
3. Di aplikasi Modul Informatika (baik di Laptop maupun HP), klik ikon **Awan (Sinkronisasi)** di kanan atas → tempel URL tersebut → klik **Simpan & Sinkronkan**. Mulai saat itu, setiap penanda *Selesai Diajarkan* di Laptop langsung sinkron ke HP dan sebaliknya.

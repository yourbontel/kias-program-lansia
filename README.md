# KIAS — Program Agama Lansia 3 Bulan (Manhaj Salaf)

Website **Program Agama Lansia 3 Bulan (Manhaj Salaf)** terdiri dari:

- **Landing Page Peserta Lansia (`index.html` / `/kiasprogramlansia.html`)**: Halaman ringkas dan ramah lansia berisi manfaat program, rujukan kitab, alur kelas 60 menit, dan peta kurikulum 36 sesi (tampilan baca saja).
- **Halaman Koordinasi Asatidzah (`/koordinasi.html`)**: Halaman rapat koordinasi dan pengenalan program untuk para *asatidzah*, dilengkapi Mode Slide 11 layar penuh, kalender visual + tanggal merah Indonesia 2026–2027 (SKB 3 Menteri), akses Google Drive modul pengajar, ekspor jadwal WhatsApp, dan tautan presentasi mengajar Bulan 1.
  - **Mode Baca Asatidzah & Akses Superadmin (`/api/auth`)**: Para asatidzah dapat langsung membaca jadwal, kalender, dan menjalankan presentasi tanpa login. Fitur ubah data (kelola daftar ustadz, atur tanggal/jam, penugasan per pelajaran, reset penugasan) serta panel **Kelola & Upload Presentasi** terkunci hingga login **Superadmin**.
- **Slide Presentasi Mengajar Bulan 1 (`/sesi-1.html` – `/sesi-12.html`)**: 12 dek presentasi interaktif ramah lansia (`sesi-deck.css`, `sesi-deck.js`) berisi `[Dalil Pokok — Tampil di Layar]` berhuruf besar (Arab, Latin, Arti, Sumber), praktik/talaqqi, serta **Catatan Pengajar** terpisah (`[Pengayaan Lisan Pengajar]`) yang dapat dibuka sebagai panel maupun jendela popup tersinkron agar tidak ikut ter-share di Zoom.
- **Upload Presentasi Sendiri (`/presentasi.html`, `/api/presentations`, `/api/presentations-upload`)**: Superadmin dapat mengunggah file presentasi custom (PDF, PowerPoint `.pptx`/`.ppt`, HTML hingga 50 MB ke **Vercel Blob Storage**) atau menautkan link Google Slides / Canva untuk Sesi 1–36.

## Konfigurasi Akun Superadmin (Vercel Environment Variables)

Kredensial Superadmin disimpan secara aman di server melalui Environment Variables Vercel:

- `SUPERADMIN_USERNAME` — Username untuk login Superadmin (misal: `superadmin`)
- `SUPERADMIN_PASSWORD` — Password Superadmin (simpan sebagai **Secret** di Vercel)
- `SESSION_SECRET` — Kunci acak minimal 32 karakter untuk menandatangani cookie sesi `HttpOnly`

Contoh penambahan via Vercel CLI:

```bash
vercel env add SUPERADMIN_USERNAME production,preview
vercel env add SUPERADMIN_PASSWORD production,preview --type secret
vercel env add SESSION_SECRET production,preview --type secret
```

Setelah menambahkan environment variables, lakukan deploy ulang (`vercel --prod`).

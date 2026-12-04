# Test Report — LOVE CAM

Tanggal uji: 4 Desember 2026

## Hasil yang berhasil diuji

- JavaScript lolos `node --check app.js`.
- `index.html` berhasil diparse.
- Browser Chromium berhasil memuat halaman dan menjalankan demo interaktif.
- Tombol Try Demo, kelima pilihan mode (Auto, Rain, Love, Fireworks, Laser), dan tombol Stop berfungsi.
- Shortcut keyboard `1`–`4`, `A`, dan `ESC` berfungsi.
- Switch Hand Skeleton, Gesture Labels, dan Mirror Camera bisa diubah.
- Tombol Save Photo menghasilkan unduhan PNG.
- Pengujian koordinat landmark sintetis berhasil mengenali Open Palm, Pinch, Thumbs Up, dan Rock Sign.
- Tampilan mobile 390 px tidak memiliki horizontal overflow.
- Jalur penanganan izin kamera ditolak menampilkan pesan error dan tombol coba lagi.
- Tidak ada JavaScript page error atau console error pada sesi smoke test demo terakhir.

## Batas pengujian

Kamera fisik dan pengunduhan model AI eksternal tidak tersedia di lingkungan uji ini. Karena itu, alur webcam sebenarnya, performa FPS pada perangkat pengguna, dan hasil segmentation/outline dari model MediaPipe belum dapat diuji di sini. Saat dijalankan, browser perlu mengunduh `@mediapipe/tasks-vision` serta model hand landmarker; model segmentasi tubuh dimuat saat Laser Show digunakan. Sambungan internet dibutuhkan untuk pemuatan pertama model tersebut.

Demo menggunakan gambar orang sintetis dan landmark tangan sintetis. Demo memeriksa tampilan serta alur kontrol, bukan akurasi kamera nyata.

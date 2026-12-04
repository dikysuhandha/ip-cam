# LOVE CAM — Live AR Studio

Aplikasi kamera interaktif berbasis HTML, CSS, dan JavaScript yang dibuat berdasarkan video referensi. Versi ini berjalan di browser desktop/mobile yang mendukung kamera, WebAssembly, dan modul JavaScript.

## Fitur

- Kamera depan dengan tampilan mirror.
- Pelacakan hingga 4 tangan menggunakan MediaPipe Hand Landmarker.
- Garis kerangka tangan dan titik landmark berwarna hijau.
- Label gestur dan panel status FPS/jumlah tangan.
- Efek Story Rain, Love Hearts, Fireworks, dan Laser Show.
- Mode otomatis: telapak terbuka → Rain, pinch → Love, jempol ke atas → Fireworks, rock sign → Laser Show.
- Kontrol manual, tombol simpan foto, dan pengaturan overlay.
- Try Demo untuk melihat animasi UI tanpa kamera.

## Menjalankan di Windows + VS Code

1. Ekstrak folder `LOVE-CAM`.
2. Buka VS Code → **File → Open Folder...** → pilih folder `LOVE-CAM`.
3. Pasang ekstensi **Live Server** jika belum ada.
4. Klik kanan `index.html` → **Open with Live Server**.
5. Browser akan terbuka pada alamat localhost. Tekan **START CAMERA** dan pilih **Allow** saat browser meminta izin kamera.
6. Pastikan koneksi internet aktif saat pertama kali memuat model AI MediaPipe. Setelah model termuat, tracking berjalan di perangkat.

> Jangan membuka `index.html` dengan double-click (`file://`). Akses kamera browser membutuhkan secure context, seperti `localhost` atau HTTPS.

## Gestur

| Gestur | Efek |
|---|---|
| Telapak terbuka | Story Rain |
| Pinch (ujung ibu jari dan telunjuk berdekatan) | Love Hearts |
| Jempol ke atas | Fireworks |
| Rock sign (telunjuk + kelingking) | Laser Show |
| Tombol keyboard `1`–`4` | Rain, Love, Fireworks, Laser |
| Tombol `A` | Kembali ke Auto Gestures |
| `ESC` | Matikan kamera |

Klasifikasi gestur memakai posisi landmark 2D, sehingga hasil dapat dipengaruhi sudut tangan, orientasi telapak, pencahayaan, dan jarak dari kamera. Tombol mode manual tetap tersedia bila gestur tidak terbaca.

## Privasi

Akses kamera hanya dimulai setelah pengguna menekan **START CAMERA**. Video diproses di browser oleh MediaPipe; aplikasi tidak memiliki kode untuk mengunggah atau menyimpan stream kamera. Tombol **SAVE PHOTO** hanya membuat unduhan lokal ketika ditekan. MediaPipe dapat mengirim metrik penggunaan SDK sesuai dokumentasi/ketentuan Google.

## Struktur folder

```text
LOVE-CAM/
├── index.html
├── style.css
├── app.js
├── README.md
└── tests/
    └── smoke-test.mjs
```

## Teknologi

- HTML5 Canvas + CSS3 + JavaScript ES Modules
- MediaPipe Tasks Vision `@mediapipe/tasks-vision@1.3.0`
- Model `hand_landmarker.task` dari Google MediaPipe Model Hub

Dependensi MediaPipe dan model AI dimuat dari CDN saat kamera dimulai; tidak perlu instalasi npm. Versi paket dikunci pada `1.3.0` agar perilakunya tidak berubah otomatis.

## Catatan referensi

Urutan efek diadaptasi dari klip yang diberikan: tampilan webcam, garis landmark tangan hijau dan label gestur, hujan, hati mengambang, kembang api, serta laser/neon outline. Klip tidak memperlihatkan aturan gestur atau source code secara utuh, jadi pemetaan gestur di versi ini merupakan implementasi yang paling masuk akal dari gerakan yang terlihat.

Dokumentasi resmi:
- MediaPipe Hand Landmarker: https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker
- MediaPipe Image Segmenter: https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter
- MediaPipe Web setup: https://developers.google.com/edge/mediapipe/solutions/setup_web

# Berkas

Kumpulan alat gambar dan PDF **100% lokal di browser** memakai WebAssembly (WASM) + Web Worker. File tidak pernah diunggah ke server mana pun — aman untuk dokumen pribadi dan siap deploy statis di Vercel.

## Fitur

### Gambar (Anti-Blur WASM)
- **Compress Anti-Blur** — pilih otomatis atau manual: **PNG Tajam** (UPNG + OxiPNG untuk teks/screenshot), **PNG Lossless** (OxiPNG), **WebP Tajam** (Sharp YUV), **WebP Lossless**, atau **MozJPEG** (dengan opsi 4:4:4 agar teks berwarna tidak meluber). Dilengkapi pratinjau perbandingan *Before/After* + zoom 2×.
- **Resize** — ubah dimensi piksel atau persentase dengan pilihan output PNG Lossless / WebP / MozJPEG.
- **Convert** — konversi antar JPG, PNG, dan WEBP dengan opsi lossless.

### PDF (Ghostscript WASM + pdf-lib lokal)
- **Kompres PDF** — mesin **Ghostscript WASM** langsung di browser (preset *Seimbang*, *Tajam / Print*, *Ekstrem*, dan *Struktur saja*). Teks & garis tetap vektor 100% original (tidak diraster/blur), hanya gambar internal dan font yang dioptimalkan.
- **Gabungkan** — satukan beberapa PDF dengan pengurutan naik/turun.
- **Pisahkan** — ekspor rentang halaman (`1-3, 5`) menjadi PDF terpisah.
- **Hapus halaman** — buang halaman tertentu dan simpan sisanya.
- **Watermark** — tambahkan watermark teks vektor.
- **PDF → Gambar** — ekspor halaman PDF ke PNG/JPG (150–300 DPI) via Ghostscript WASM.

## Menjalankan lokal

```bash
npm install
npm run dev
```

Build produksi (siap deploy statis ke Vercel):

```bash
npm run build
npm run preview
```

## Teknologi

- Svelte 5 + Vite + TypeScript
- `@wasmedia/wghostscript` (Ghostscript WASM) & `pdf-lib` (dibundle lokal tanpa CDN)
- `@jsquash/jpeg` (MozJPEG), `@jsquash/webp`, `@jsquash/oxipng`, `upng-js`

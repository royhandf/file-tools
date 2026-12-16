# FilePop

Alat gambar dan PDF di browser. File diproses oleh Web Worker di perangkat pengguna, bukan di server. Font Golos Text dan M PLUS Rounded 1c disajikan lokal, dengan lisensi di `public/fonts`.

## Fitur

- Gambar: kompresi otomatis atau manual, target ukuran, perbandingan dan zoom, ubah ukuran, konversi JPG, PNG dan WebP. Gunakan PNG atau WebP lossless untuk mempertahankan detail. Pengurangan dimensi saat kompresi perlu izin.
- PDF: kompresi, gabung, pisah, hapus halaman, watermark teks dan ekspor ke PNG/JPG. Kualitas hasil pindai bisa berubah saat dikompres. Optimasi struktur tidak mengompres ulang gambar dan tidak selalu menghasilkan file lebih kecil.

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

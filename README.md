# Berkas

Berkas adalah kumpulan alat sederhana untuk mengolah gambar dan PDF langsung di browser. File tetap berada di perangkat pengguna dan tidak diunggah ke server aplikasi.

## Fitur

### Gambar
- **Compress** - kompres gambar dengan kualitas manual atau target ukuran 100 KB, 200 KB, dan 500 KB. Jika target sulit dicapai, dimensi gambar diturunkan bertahap.
- **Resize** - ubah dimensi berdasarkan piksel atau persentase, dengan opsi mempertahankan rasio aspek.
- **Convert to** - konversi gambar ke JPG, PNG, atau WEBP.

### PDF
- **Gabungkan** - satukan beberapa PDF sesuai urutan file yang dipilih.
- **Pisahkan** - ekspor rentang halaman sebagai file PDF terpisah. Contoh rentang: `1-3, 5`.
- **Kompres** - simpan ulang dan optimalkan struktur PDF. Pengurangan ukuran bergantung pada isi PDF dan tidak selalu terjadi.
- **Hapus halaman** - buang satu atau beberapa halaman berdasarkan nomor/rentang.
- **Watermark** - tambahkan watermark teks dengan pengaturan posisi, warna, transparansi, dan rotasi.

## Menjalankan lokal

Tidak memerlukan instalasi dependency untuk halaman gambar. PDF menggunakan PDF-lib dari CDN, sehingga fitur PDF memerlukan koneksi internet saat halaman dimuat.

Jalankan server statis dari folder project, misalnya:

```bash
python -m http.server 8000
```

Buka `http://localhost:8000`.

## Catatan

- Mendukung browser modern yang menyediakan Canvas API dan `toBlob`.
- GIF diproses sebagai frame pertama saat diubah.
- Mengonversi gambar transparan ke JPG akan mengisi latar transparan dengan warna putih.
- Kompres PDF saat ini mengoptimalkan struktur penyimpanan menggunakan PDF-lib, bukan mengompres ulang gambar yang tertanam.
- Semua pekerjaan gambar dilakukan lokal. Pemrosesan PDF juga dilakukan lokal setelah library PDF-lib dimuat dari CDN.

## Teknologi

- HTML, CSS, dan JavaScript tanpa framework
- Canvas API untuk pengolahan gambar
- [PDF-lib](https://pdf-lib.js.org/) untuk manipulasi PDF

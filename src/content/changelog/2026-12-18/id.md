---
date: 2026-12-18
time: "16:40"
title: "Menambahkan halaman changelog"
description: "Merilis halaman Changelog untuk mencatat pembaruan dan perubahan situs."
type: feature
tags: ["site", "changelog"]
lang: id
---

## Ditambahkan

- Menambahkan halaman daftar `/changelog/` yang menampilkan catatan pembaruan dari terbaru ke terlama
- Setiap entri changelog memiliki halaman detail sendiri dan mendukung konten panjang serta daftar isi (TOC)
- Menambahkan kartu entri Changelog di halaman "Lainnya"

## Catatan

- Ditulis dalam Markdown, mendukung satu berkas maupun bundel direktori (aset seperti gambar dapat diletakkan bersama entri)
- Dukungan multibahasa: berkas `<lang>.md` dalam direktori yang sama otomatis dikelompokkan sebagai satu entri

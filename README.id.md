# @djong/cron

[![npm](https://img.shields.io/npm/v/%40djong%2Fcron?style=flat-square&color=CB3837)](https://www.npmjs.com/package/@djong/cron)

[English](./README.md)

Pustaka parser, penjelas jadwal, dan penjadwal tugas cron berbasis zona waktu IANA tanpa dependensi eksternal untuk Node.js (`>=22.0.0`). Menggunakan `Intl.DateTimeFormat` bawaan JavaScript untuk seluruh perhitungan zona waktu.

## Fitur

- Nol dependensi runtime maupun development.
- Mendukung ekspresi cron 5-kolom (`menit jam tanggal bulan hari`) dan 6-kolom (`detik menit jam tanggal bulan hari`).
- Mendukung wildcard (`*`), rentang (`1-5`), langkah (`*/15`, `10-50/5`), daftar (`1,15,30`), nama bulan (`JAN`-`DEC`), nama hari (`SUN`-`SAT`, `0` dan `7` keduanya Minggu), serta makro (`@yearly`, `@annually`, `@monthly`, `@weekly`, `@daily`, `@midnight`, `@hourly`).
- Validasi sintaks ketat dengan pesan kesalahan yang jelas.
- Perhitungan zona waktu IANA (`UTC`, `Asia/Jakarta`, `America/New_York`, dan lainnya) termasuk transisi Daylight Saving Time menggunakan `Intl.DateTimeFormat`.
- Deskripsi jadwal yang mudah dibaca manusia dalam Bahasa Indonesia (`id`) dan Bahasa Inggris (`en`).
- `CronScheduler` dengan nama tugas, proteksi tumpang tindih (`allowOverlap: false` secara bawaan), jitter, retry dengan backoff eksponensial, batas konkurensi, jeda/lanjut (`pause`/`resume`), pemicu manual (`triggerNow`), penghentian aman (`stop`), dan metrik eksekusi.
- Dilengkapi deklarasi tipe TypeScript lengkap.

## Instalasi

Instal dari [npm](https://www.npmjs.com/package/@djong/cron):

```bash
npm install @djong/cron
```

## Penggunaan Cepat

```js
import {
  validateCron,
  nextRun,
  nextRuns,
  matches,
  describeCron,
} from '@djong/cron';

const check = validateCron('0 9 * * MON-FRI');
console.log(check.valid); // true

const next = nextRun('0 9 * * MON-FRI', { tz: 'Asia/Jakarta' });
const upcoming = nextRuns('*/15 * * * *', 3, { tz: 'Asia/Jakarta' });

const isMatch = matches('0 9 * * *', next, { tz: 'Asia/Jakarta' });

console.log(describeCron('0 9 * * 1-5', { locale: 'id' }));
// "Pukul 09:00, Senin sampai Jumat"

console.log(describeCron('0 9 * * 1-5', { locale: 'en' }));
// "At 09:00, Monday through Friday"
```

## Penggunaan Scheduler

```js
import { CronScheduler } from '@djong/cron';

const scheduler = new CronScheduler({
  tz: 'Asia/Jakarta',
  concurrency: 2,
  onError(err, ctx) {
    console.error(`Tugas ${ctx.name} gagal pada percobaan ke-${ctx.attempt}:`, err);
  },
});

scheduler.schedule(
  'laporan-harian',
  '0 8 * * MON-FRI',
  async (ctx) => {
    console.log(`Menjalankan ${ctx.name} (percobaan ${ctx.attempt})`);
  },
  {
    allowOverlap: false,
    jitterMs: 500,
    retries: 3,
    retryDelayMs: 1000,
  }
);

scheduler.pause('laporan-harian');
scheduler.resume('laporan-harian');
await scheduler.triggerNow('laporan-harian');

console.log(scheduler.metrics('laporan-harian'));
console.log(scheduler.metrics());

// Penghentian aman (menunggu tugas yang sedang berjalan selesai)
await scheduler.stop();
```

## Ringkasan API

- `parseCron(expression)`: Mengurai ekspresi cron 5-kolom, 6-kolom, atau makro.
- `validateCron(expression)`: Mengembalikan `{ valid: true, parsed }` atau `{ valid: false, error }`.
- `nextRun(exprOrParsed, { tz, from })`: Menghitung waktu eksekusi berikutnya setelah `from`.
- `nextRuns(exprOrParsed, count, { tz, from })`: Menghitung sejumlah `count` waktu eksekusi berikutnya.
- `matches(exprOrParsed, date, { tz })`: Memeriksa apakah `date` cocok dengan ekspresi cron pada zona waktu `tz`.
- `describeCron(expression, { locale })`: Menghasilkan deskripsi jadwal dalam `'en'` atau `'id'`.
- `CronScheduler`: Penjadwal tugas dengan metode `schedule`, `remove`, `pause`, `resume`, `triggerNow`, `start`, `stop`, `list`, dan `metrics`.

## Pengujian

```bash
npm test
```

## Lisensi

MIT

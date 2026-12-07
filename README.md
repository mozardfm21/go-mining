# ⛏️ Go Mining — Mini App Telegram (Airdrop Mining $GOMINING)

Aplikasi mini (Telegram Mini App) bertema tambang emas: user menambang **poin
$GOMINING**, membangun stasiun tambang, menyelesaikan misi, mengundang teman
(komisi 5%), dan menarik poin menjadi reward token GOMINING asli di TON —
dibayar **manual oleh pemilik** dari wallet-nya sendiri.

Struktur alur "mining + bangun stasiun + level/liga" mengikuti pola umum
aplikasi mining sejenis, tetapi **tema tambang emas, nama, teks, tata letak,
dan visual di sini karya orisinal** (clean-room: pola saja, tidak menyalin
aset/teks aplikasi lain).

Paket ini **zero-dependency**: hanya Node.js bawaan (http, crypto, fs, fetch).
Satu proses `server.js` melayani frontend + API. `bot.js` adalah bot pintu
masuk (long polling). Penyimpanan berupa file JSON (`data/db.json`, tulis
atomik) — cukup untuk skala kecil/menengah awal.

---

## 1. Isi paket

```
server.js          Server HTTP + seluruh API & logika game (server-side semua)
bot.js             Bot Telegram: /start (tombol Web App), /stats (pemilik), /help
public/index.html  Frontend Mini App (satu file, 6 tab + layar Profil/Misi/Pengaturan)
package.json       npm start = server, npm run bot = bot
.env.example       Contoh konfigurasi (salin jadi .env / set di dashboard hosting)
data/db.json       Database JSON (dibuat otomatis; JANGAN di-commit)
```

## 2. Alur aplikasi (6 tab)

| Tab | Isi |
| --- | --- |
| **Beranda** | Saldo aplikasi, kartu mining (status Aktif/Jeda, hasil belum diklaim, tombol Klaim), chip Per Jam / Per Hari / Boost / Liga, kartu **Streak 30 hari**, kartu **Level Berikutnya** (dari saldo on-chain), pintu **Pusat Misi**, pintasan Stasiun Tambang & Peti Alat. Header: lonceng pemberitahuan + chip profil. |
| **Mining** | Visual koin & lorong tambang animasi, rincian kecepatan (dasar × beliung × alat × level), storage, Start/Klaim, riwayat mining (dari ledger). |
| **Tambang** | Stasiun: upgrade **Beliung** (+10% kecepatan/lv), **Gudang** (+50% storage/lv), **Kereta Tambang** (+5% bonus/lv). **Koleksi Alat** dari peti (boost permanen menumpuk). **Peti Alat** 0,5 poin → 1 alat acak. |
| **Pasar** | Harga pasar GOMINING/TON dari DexScreener (cache 60 detik) + tombol eksternal **Beli di STON.fi** dan **DexScreener**. Info saja — tidak ada swap/form beli di dalam app. |
| **Teman** | Komisi **5%** dari klaim mining teman terverifikasi (otomatis, tercatat di ledger "komisi"), statistik Diundang/Aktif/Dihasilkan, link undangan + tombol bagikan, daftar kru + status aktif, riwayat komisi. |
| **Dompet** | Wallet TON tersimpan + saldo on-chain (GOMINING & GRAM via tonapi), **verifikasi wallet**, Saldo Aplikasi, **Withdraw** (min 10), dan **Riwayat** (ledger lengkap). |

Layar tambahan: **Profil** (dari chip profil: level/liga, statistik, lencana 5
liga, koleksi, streak, tautan Dompet/Pengaturan/Bantuan) dan **Pengaturan**
(Tugas & Hadiah, Bahasa: Indonesia, status Dompet, Dukungan, Syarat, Privasi —
halaman teks statis).

## 3. Ekonomi (semua di CONFIG `server.js`)

- Mining dasar **0,5 GOMINING/hari**, storage **0,5** (penuh ±24 jam). Saat
  penuh status menjadi **Jeda** — klaim untuk lanjut. Klaim memindahkan hasil
  ke saldo; sesi lanjut otomatis bila storage belum penuh.
- **Boost mining** = Beliung (upgrade) × Alat (peti) × Level (on-chain).
- **Streak 30 hari** (pengganti check-in): klaim 1×/hari (Asia/Jakarta),
  hadiah hari ke-1..30 ada di array `STREAK_REWARDS` (0,05 → 1,5). Putus
  sehari → mulai lagi dari hari ke-1. Hadiah dikali pengali bonus
  (Kereta × Alat bonus).
- **Misi**: sosial (klaim mandiri v1) + tonggak (progress otomatis dari data
  server): verifikasi wallet +0,1; undang 3/10/25 teman aktif
  +0,25/+1/+2,5; capai Level 2 +0,2; withdraw pertama +0,2.
- **Referral**: undangan dapat **+0,1** bonus selamat datang; pengundang
  dapat **komisi 5%** dari setiap klaim mining teman yang terverifikasi
  (bukan bonus flat lagi).
- **Upgrade** = penampung poin (points sink): biaya naik level = 0,5 × level
  tujuan. Beliung maks 20, Gudang maks 20, Kereta maks 10.
- **Peti Alat** 0,5 poin: Beliung Besi (+2% kecepatan), Lampu Tambang
  (+2% bonus), Kipas Lorong & Gerobak (+5% storage) — permanen & menumpuk.
- **Level dari kepemilikan on-chain**: ambang saldo GOMINING di wallet user
  (via tonapi): L1 0+, L2 1+, L3 5+, L4 10+, L5 25+, L6 50+, L7 100+,
  L8 250+, L9 500+, L10 1000+. Liga: Perunggu (1–2), Perak (3–4), Emas (5–6),
  Platina (7–8), Legenda (9–10). Boost **+2% per level di atas 1**.
  tonapi gagal/di mode demo → level dari data terakhir yang diketahui (0).

## 4. Verifikasi wallet (WAJIB sebelum mining)

1. User menyimpan alamat wallet TON di tab Dompet.
2. App menampilkan instruksi: kirim **tepat 0,08 GRAM** (koin native TON)
   dari wallet tersebut ke **VERIFY_WALLET** dengan komentar unik
   **`GM-<id telegram user>`**.
3. Tombol **Cek Verifikasi** → `POST /api/verify/check`: server memeriksa
   transaksi masuk di tonapi.io (pengirim = wallet user, jumlah ≥ 0,08 TON,
   komentar cocok). Ketemu → `verified = true` + hash transaksi disimpan.
   tonapi tidak terjangkau → pesan "coba lagi", **tidak pernah auto-approve**.
4. Di **mode demo** ada tombol **Simulasi Verifikasi** (berlabel jelas).
5. `POST /api/mining/start` menolak user belum terverifikasi.

`VERIFY_WALLET` default (bisa dioverride lewat env):

```
UQDX__R9Z__kIXezmxyoZpFTZXQUiP1mk8iLDaqncwL2QLRX
```

## 5. Withdraw & payout (manual v1)

- `POST /api/withdraw` — syarat: terverifikasi + wallet tersimpan + jumlah
  ≥ **10**. Saldo langsung terpotong, dibuat record payout `pending`,
  tercatat di ledger.
- Pemilik membayar **manual dari wallet-nya sendiri** (tidak ada integrasi
  on-chain di app), lalu menandai lunas:
  `GET /api/admin/payouts`, `POST /api/admin/payouts/:id/paid`.
- Token reward (informatif saja):
  `EQD0laik0FgHV8aNfRhebi8GDG2rpDyKGXem0MBfya_Ew1-8` (jetton GOMINING di TON).
  **Poin aplikasi ≠ token** — tidak ada janji kurs/nilai tukar.

## 6. Ledger (buku kas)

Setiap perubahan saldo menulis entri ledger (tipe: `mining`, `streak`,
`misi`, `komisi`, `sambutan`, `withdraw`, `upgrade`, `peti`). Ledger
menopang Riwayat di Dompet, Riwayat Mining, Riwayat Komisi, dan endpoint
admin `GET /api/admin/ledger`.

## 7. Panel pemilik (admin)

Hanya untuk ID Telegram di env `ADMIN_TG_ID`:

| Endpoint | Fungsi |
| --- | --- |
| `GET /api/admin/users` | Semua user (username, bergabung, saldo, total ditambang, referral, komisi, alamat TON, verified, level/liga, saldo on-chain, upgrade, jumlah alat, streak) + total agregat + payout terbaru |
| `GET /api/admin/payouts` | Daftar payout (pending & lunas) |
| `POST /api/admin/payouts/:id/paid` | Tandai payout lunas (setelah dibayar manual) |
| `GET /api/admin/ledger` | Ledger global (opsional `?user=<id>`) |
| `GET /api/admin/export` | CSV user untuk bayar reward: telegram_id, username, first_name, balance, total_mined, referrals, ton_address, verified, level, joined_at |
| `GET /api/admin/export-payouts` | CSV payout |

Bot juga punya `/stats` khusus pemilik (total user, terverifikasi, saldo,
payout menunggu).

## 8. Menjalankan

### Demo lokal (tanpa bot)
```bash
node server.js            # atau: npm start
# buka http://localhost:8080  -> MODE DEMO otomatis (banner kuning)
```
Di mode demo, auth memakai user demo (ID acak tersimpan di browser) dan
verifikasi bisa disimulasikan. Bila server tidak terjangkau sama sekali,
frontend jatuh ke demo lokal penuh (localStorage).

### Produksi (dengan bot sendiri)
1. Chat **@BotFather** → `/newbot` → ikuti langkah → dapat **token**.
2. Siapkan hosting HTTPS (lihat §9), set environment:
   `BOT_TOKEN`, `BOT_USERNAME`, `WEBAPP_URL`, `ADMIN_TG_ID`, `VERIFY_WALLET`
   (opsional), `PORT` (biasanya dari platform).
3. Jalankan `node server.js` dan `node bot.js` (dua proses).
4. Di BotFather: `/newapp` **atau** set menu button ke URL Web App kamu
   (`/setmenubutton` di bot, atau Bot Settings → Menu Button) — arahkan ke
   `WEBAPP_URL`. Alternatif: tombol Web App dari bot (`/start`) sudah cukup.
5. Buka bot kamu → `/start` → tekan **⛏️ Buka Go Mining**.

## 9. Hosting gratis (satu layanan untuk server.js)

`server.js` melayani frontend + API sekaligus, jadi cukup **satu** layanan:

- **Render** (Web Service, free tier): Build `npm install` (tidak ada
  dependensi), Start `node server.js`. Disk gratis tidak persisten —
  untuk data awet pakai Render Disk (berbayar) atau pindah ke VPS.
- **Railway**: deploy repo, start `node server.js`, tambah Volume untuk
  folder `data/` bila ingin persisten.
- **Fly.io**: `fly launch` (Dockerfile sederhana node:20), pasang volume di
  `/app/data`.

Bot (`bot.js`) bisa jalan di layanan yang sama sebagai proses kedua /
worker, atau di VPS murah. Catatan free tier: layanan bisa "tidur" saat
idle — bot long polling akan terbangun lagi saat ada trafik.

## 10. Catatan jujur v1

- Misi sosial (gabung channel, follow X) bersifat **klaim mandiri** —
  belum ada verifikasi API ke Telegram/X. Misi tonggak terverifikasi server.
- Verifikasi on-chain membaca **50 event terakhir** VERIFY_WALLET di tonapi;
  bila volume transaksi sangat tinggi, jendela ini bisa perlu diperbesar.
- Saldo on-chain disegarkan maks tiap 60 detik per user; kegagalan tonapi
  memakai data terakhir (level tidak pernah naik karena data karangan).
- Harga Pasar bergantung DexScreener; bila pair tidak ditemukan/jaringan
  gagal, tab menampilkan pesan + tautan pasar tetap berfungsi.
- JSON store satu proses: aman untuk skala awal; untuk user banyak,
  migrasi ke SQLite/Postgres adalah langkah berikutnya.
- Upgrade yang dibeli **di tengah sesi mining** berlaku untuk hitungan
  akumulasi sesi berjalan (penyederhanaan v1).
- Tidak ada integrasi on-chain untuk pembayaran apa pun di dalam app:
  verifikasi hanya **membaca** blockchain; payout selalu manual oleh pemilik.

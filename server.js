'use strict';
/*
 * ORBIT — server Mini App Telegram (airdrop mining $ORB)
 * Zero dependency: hanya modul bawaan Node.js (http, crypto, fs, path) + fetch bawaan.
 * Satu server melayani frontend statis (public/) + API JSON.
 *
 * Alur aplikasi: Beranda • Mining • Tambang (stasiun + alat + peti) • Pasar •
 * Teman (komisi 5%) • Dompet (wallet, verifikasi, withdraw, riwayat).
 * Struktur "mining + bangun stasiun" adalah pola umum aplikasi mining;
 * tema tambang emas, nama, teks, dan visual di sini karya orisinal.
 *
 * Mode:
 *  - Mode Telegram : BOT_TOKEN terisi -> initData divalidasi kriptografis.
 *  - Mode DEMO     : BOT_TOKEN kosong -> auth demo + verifikasi bisa disimulasikan.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ============================== KONFIGURASI ============================== */
const CONFIG = {
  COIN: 'ORB',
  // Jetton ORB asli di TON. INFORMATIF SAJA: app ini TIDAK pernah mint /
  // transfer token on-chain. Reward & withdraw dibayar MANUAL oleh pemilik
  // dari wallet-nya sendiri (lihat payouts + export CSV).
  REWARD_TOKEN: 'EQAYGX0ca5msjBUxEBFuyi0k6X4hYhpfavg5Jip1974m_umJ',

  /* --- Mining --- */
  RATE_PER_DAY: 500,                 // 500 ORB per hari (sebelum boost)
  RATE_PER_HOUR: 500 / 24,
  STORAGE_CAP: 500,                  // storage penuh ±24 jam (sebelum boost)

  /* --- Streak harian: perjalanan 30 hari (pengganti check-in lama) --- */
  STREAK_REWARDS: [
    8, 12, 20, 32, 48, 68, 125, 80, 95, 112,
    132, 155, 180, 300, 210, 240, 275, 310, 350, 400,
    600, 475, 525, 575, 650, 725, 800, 1200, 1000, 1500,
  ],
  STREAK_MILESTONES: [3, 5, 7, 10, 12, 14, 21, 28, 30], // hari milestone (ditandai ◇ di UI)

  /* --- Referral: komisi 5% dari klaim mining teman TERVERIFIKASI --- */
  COMMISSION_RATE: 0.05,
  REFERRAL_WELCOME_BONUS: 100,       // undangan +100 bonus selamat datang

  /* --- Misi (Pusat Misi) --- */
  MISSIONS: [
    { id: 'join_channel',   title: 'Gabung channel Telegram', desc: 'Gabung channel pengumuman ORBIT.',            reward: 100,  link: 'https://t.me/orbitmining_1',           kind: 'self', cat: 'sosial',  target: 1 },
    { id: 'verify_wallet',  title: 'Verifikasi wallet',       desc: 'Selesaikan verifikasi wallet TON kamu.',            reward: 100,  link: null,                      kind: 'auto', cat: 'tonggak', target: 1 },
    { id: 'invite_3',       title: 'Undang 3 teman aktif',    desc: '3 teman bergabung & terverifikasi lewat link kamu.', reward: 250, link: null,                     kind: 'auto', cat: 'tonggak', target: 3 },
    { id: 'invite_10',      title: 'Undang 10 teman aktif',   desc: '10 teman bergabung & terverifikasi.',               reward: 1000, link: null,                      kind: 'auto', cat: 'tonggak', target: 10 },
    { id: 'invite_25',      title: 'Undang 25 teman aktif',   desc: '25 teman bergabung & terverifikasi.',               reward: 2500, link: null,                      kind: 'auto', cat: 'tonggak', target: 25 },
    { id: 'reach_level2',   title: 'Capai Level 2',           desc: 'Pegang minimal 116 ORB on-chain di wallet kamu.', reward: 200, link: null,                     kind: 'auto', cat: 'tonggak', target: 2 },
    { id: 'first_withdraw', title: 'Withdraw pertama',        desc: 'Lakukan penarikan pertamamu (min 10.000).',         reward: 200,  link: null,                      kind: 'auto', cat: 'tonggak', target: 1 },
  ],

  /* --- Withdraw --- */
  MIN_WITHDRAW: 10000,
  WITHDRAW_FEE_RATE: 0.05,           // fee penarikan 5% (diterima 95%)
  WITHDRAW_HOLD_RATE: 0.25,
  WITHDRAW_COOLDOWN_MS: 48 * 3600 * 1000, // jeda 48 jam antar penarikan          // wajib hold on-chain $ORB >= 25% jumlah penarikan

  /* --- NFT ORBIT (in-app, tercatat di db — BUKAN koleksi NFT on-chain) --- */
  NFT_SUPPLY: 100,                   // hanya 100 slot, #1..#100, 1 per akun
  NFT_PRICE_NANO: 5000000000,        // harga mint tepat 5 GRAM (nano), dibayar ke VERIFY_WALLET
  NFT_PRICE_LABEL: '5 GRAM',
  NFT_MIN_WITHDRAW: 5000,            // benefit holder: min withdraw 5.000 ORB
  NFT_WITHDRAW_FEE_RATE: 0.015,      // benefit holder: fee withdraw 1,5% (hold 25% tetap berlaku)
  NFT_RATE_MULT: 1.25,               // benefit holder: rate mining +25% (L1: 500 -> 625 ORB/hari)

  /* --- Promosi misi berbayar: user promosikan channel/bot-nya sendiri --- */
  PROMO_PRICE_NANO: 200000000,       // tepat 0,2 GRAM (nano), dibayar ke VERIFY_WALLET
  PROMO_PRICE_LABEL: '0.2 GRAM',
  PROMO_REWARD: 200,                 // reward tetap misi promosi: pengklaim dapat 200 ORB

  /* --- Iklan berhadiah Adsgram (tab Missions -> Watch Ads) ---
     Block ID diisi pemilik di Panel Owner (db.settings.adsgramBlockId);
     selama kosong, kartu iklan tampil "Coming soon" & klaim ditolak. */
  AD_REWARD: 10,                     // reward tetap per iklan selesai (ORB)
  AD_LIMIT: 10,                      // maks iklan per user per jendela 24 jam bergulir
  AD_WINDOW_MS: 24 * 3600 * 1000,    // jendela bergulir sejak klaim iklan pertama
  AD_MIN_INTERVAL_MS: 20 * 1000,     // jeda minimum antar klaim (anti-abuse)

  /* --- Verifikasi wallet (anti-bot) --- */
  VERIFY_WALLET: process.env.VERIFY_WALLET || 'UQDX__R9Z__kIXezmxyoZpFTZXQUiP1mk8iLDaqncwL2QLRX',
  VERIFY_AMOUNT_NANO: 50000000,      // tepat 0,05 GRAM/TON (nano)
  VERIFY_AMOUNT_LABEL: '0,05 GRAM',

  /* --- Upgrade stasiun (penampung poin / points sink) --- */
  UPGRADES: {
    pickaxe: { name: 'Beliung',        max: 20, perLevel: 0.10 }, // +10% kecepatan / level
    storage: { name: 'Gudang',         max: 20, perLevel: 0.50 }, // +50% storage / level
    cart:    { name: 'Kereta Tambang', max: 10, perLevel: 0.05 }, // +5% semua bonus / level
  },
  upgradeCost: nextLevel => 500 * nextLevel,

  /* --- Alat dari Peti (boost permanen, menumpuk per jumlah) --- */
  EQUIPMENT: {
    beliung_besi:  { name: 'Beliung Besi',   icon: '⛏️', kind: 'rate',    per: 0.02 }, // +2% kecepatan
    lampu_tambang: { name: 'Lampu Tambang',  icon: '🔦', kind: 'bonus',   per: 0.02 }, // +2% bonus
    kipas_lorong:  { name: 'Kipas Lorong',   icon: '🌀', kind: 'storage', per: 0.05 }, // +5% storage
    gerobak:       { name: 'Gerobak Tambang', icon: '🛒', kind: 'storage', per: 0.05 }, // +5% storage
  },
  CRATE_COST: 500,
  CRATE_ITEMS: ['beliung_besi', 'lampu_tambang', 'kipas_lorong', 'gerobak'],

  /* --- Level mining 1..500 dari kepemilikan ORB on-chain (5 liga x 100) --- */
  LEVEL_MAX: 500,
  LEVEL_L2_HOLD: 116,                // hold on-chain untuk Level 2 (angka yana)
  LEVEL_HOLD_GROWTH: 1.025,          // ambang hold naik x1,025 per level
  LEVEL_BASE_RATE: 500,              // ORB/hari di Level 1 (angka yana)
  LEVEL_RATE_EXP: 0.15,              // rate(L) = 500 * L^0,15 (naik, melandai)
  LEAGUES: [                          // liga berdasarkan level
    { name: 'Perunggu', min: 1, max: 100 }, { name: 'Perak', min: 101, max: 200 },
    { name: 'Emas', min: 201, max: 300 }, { name: 'Platina', min: 301, max: 400 },
    { name: 'Legenda', min: 401, max: 500 },
  ],
};
/* ========================================================================= */

const PORT = parseInt(process.env.PORT || '8080', 10);
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const BOT_USERNAME = process.env.BOT_USERNAME || '';
const ADMIN_TG_ID = process.env.ADMIN_TG_ID || '';
const CHANNEL_ID = process.env.CHANNEL_ID || ''; // @username atau -100... — misi join_channel disembunyikan bila kosong
const DEMO_MODE = !BOT_TOKEN;
const TG_API_BASE = (process.env.TG_API_BASE || 'https://api.telegram.org').replace(/\/+$/, '');
const MYMEMORY_BASE = (process.env.MYMEMORY_BASE || 'https://api.mymemory.translated.net').replace(/\/+$/, '');
const MYMEMORY_EMAIL = process.env.MYMEMORY_EMAIL || ''; // opsional: menaikkan kuota harian MyMemory
const GOOGLE_TRANSLATE_BASE = (process.env.GOOGLE_TRANSLATE_BASE || 'https://translate.googleapis.com').replace(/\/+$/, '');
const ANNOUNCE_DELAY_MS = Math.max(0, parseInt(process.env.ANNOUNCE_DELAY_MS || '50', 10) || 0); // pacing DM broadcast (~20/dtk, aman dari limit Telegram)
const SUPPORTED_LANGS = ['en', 'id', 'ru', 'hi', 'bn', 'pl', 'pt', 'es', 'de', 'fr'];
function normLang(l) { return SUPPORTED_LANGS.includes(l) ? l : 'en'; }
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;

/* ------------------------------ Penyimpanan ------------------------------ */
let db = { users: {}, sessions: {}, payouts: [], ledger: [], nftMints: [], nftReview: [], customMissions: [], promoRequests: [], announcements: [], settings: { adsgramBlockId: '', adsTotalClaims: 0 }, meta: { economyV2: true } };
function loadDb() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (parsed && parsed.users && parsed.sessions) {
      db = {
        users: parsed.users, sessions: parsed.sessions,
        payouts: Array.isArray(parsed.payouts) ? parsed.payouts : [],
        ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
        nftMints: Array.isArray(parsed.nftMints) ? parsed.nftMints : [],
        nftReview: Array.isArray(parsed.nftReview) ? parsed.nftReview : [],
        customMissions: Array.isArray(parsed.customMissions) ? parsed.customMissions : [],
        promoRequests: Array.isArray(parsed.promoRequests) ? parsed.promoRequests : [],
        announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
        settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : { adsgramBlockId: '', adsTotalClaims: 0 },
        meta: parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {},
      };
      migrateEconomyV2();
    }
  } catch (_) { /* mulai kosong */ }
  // Broadcast yang terputus restart ditandai interrupted (tidak dilanjut
  // otomatis agar tidak ada DM dobel); pemilik bisa kirim ulang manual.
  (db.announcements || []).forEach(a => { if (a.status === 'sending') { a.status = 'interrupted'; a.finishedAt = a.finishedAt || Date.now(); } });
  if (!db.settings || typeof db.settings !== 'object') db.settings = { adsgramBlockId: '', adsTotalClaims: 0 };
  if (typeof db.settings.adsgramBlockId !== 'string') db.settings.adsgramBlockId = '';
  if (!isFinite(db.settings.adsTotalClaims)) db.settings.adsTotalClaims = 0;
  maybeResetOnBoot();
  // Misi "Post on X" (diminta pemilik 14 Des 2026): reward 100 ORB,
  // teks postingan siap salin, {ref} otomatis jadi link referral user.
  // Sekali seed saja (flag meta) — kalau pemilik menghapusnya, tidak balik.
  if (!db.meta.seededPostXMission) {
    db.meta.seededPostXMission = true;
    if (!(db.customMissions || []).some(m => m.id === 'cm_post_x_orb')) {
      db.customMissions = db.customMissions || [];
      db.customMissions.push({
        id: 'cm_post_x_orb',
        title: 'Post on X about ORBIT',
        desc: 'Copy the ready-made post below (your own referral link is already inside), post it on X, then claim your reward.',
        reward: 200,
        link: 'https://x.com/compose/post',
        buttonLabel: 'Post on X',
        postText: '🚀 Mining $ORB every day on ORBIT — 500 ORB/day straight from my phone, no hardware needed! ⛏️\n\nJoin with my link and start earning:\n{ref}\n\n#ORBIT #ORB #TON #CryptoMining',
        active: true, claimCount: 0, createdAt: Date.now(),
        channelId: null, channelUsername: null, channelTitle: null,
        botIsAdmin: false, autoVerify: true, verifyKind: 'xpost', botStatus: null,
      });
    }
    saveDb();
  }
  const px = (db.customMissions || []).find(m => m.id === 'cm_post_x_orb');
  if (px && (px.verifyKind !== 'xpost' || px.reward !== 200)) { px.verifyKind = 'xpost'; px.autoVerify = true; px.reward = 200; saveDb(); }
  Object.values(db.users).forEach(ensureUserDefaults);
}
function saveDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, DB_FILE);
}
/* Migrasi ekonomi v2 (11 Des 2026): mining 0,5 -> 500/hari, semua saldo &
   riwayat lama diskala x1000 TEPAT SEKALI (flag meta.economyV2 di db.json).
   Idempoten: flag ditulis bersama data hasil migrasi dalam satu saveDb()
   atomik (tmp+rename), jadi redeploy/restart tidak pernah mengulang. */
function migrateEconomyV2() {
  if (db.meta && db.meta.economyV2) return;
  const K = 1000;
  Object.values(db.users).forEach(u => {
    u.balance = round4((u.balance || 0) * K);
    u.totalMined = round4((u.totalMined || 0) * K);
    u.commissionEarnings = round4((u.commissionEarnings || 0) * K);
  });
  db.payouts.forEach(p => {
    p.amount = round4((p.amount || 0) * K);
    if (p.fee == null) p.fee = 0;
    if (p.net == null) p.net = p.amount;
    if (p.holdRequired === undefined) p.holdRequired = null;
    if (p.onchainHold === undefined) p.onchainHold = null;
  });
  db.ledger.forEach(e => { e.amount = round4((e.amount || 0) * K); });
  db.meta = { ...(db.meta || {}), economyV2: true, economyV2At: Date.now() };
  saveDb();
  console.log('Migrasi ekonomi v2 selesai: saldo lama x1000 (sekali jalan).');
}
/* Reset total semua user (keputusan yana 11 Des 2026: user era Go Mining
   dihapus, semua daftar ulang dari nol). Dua jalur, sama-sama backup dulu:
   1. Boot: env RESET_ALL_ON_BOOT=<nilai unik> — jalan SEKALI per nilai
      (meta.resetDone menyimpan nilai terakhir; boot ulang dengan nilai
      sama dilewati, nilai baru = reset lagi).
   2. Panel Owner: POST /api/admin/reset-all (admin + ketik "RESET").
   Backup JSON utuh ditulis ke DATA_DIR/backups/ SEBELUM penghapusan;
   kalau backup gagal, exception menghentikan proses (fail closed —
   tidak ada penghapusan tanpa backup). Hak admin berasal dari env
   ADMIN_TG_ID, jadi pemilik tetap bisa masuk panel setelah daftar ulang. */
function wipeAllUserData(reason, metaPatch) {
  const counts = {
    users: Object.keys(db.users).length,
    sessions: Object.keys(db.sessions).length,
    payouts: db.payouts.length,
    ledger: db.ledger.length,
    nftMints: db.nftMints.length,
    nftReview: db.nftReview.length,
  };
  const backupDir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, 'db-backup-' + stamp + '.json');
  fs.writeFileSync(backupPath, JSON.stringify(db, null, 1));
  // meta dipertahankan (flag migrasi economyV2 dll.) agar migrasi lama
  // tidak jalan ulang di data baru; semua data user dihapus total.
  const meta = { ...(db.meta || {}), economyV2: true, ...(metaPatch || {}) };
  // Misi kustom buatan pemilik dipertahankan (konten promosi, bukan data
  // user); klaim user ikut terhapus bersama users, jadi user baru bisa
  // mengklaimnya lagi dari awal.
  db = { users: {}, sessions: {}, payouts: [], ledger: [], nftMints: [], nftReview: [], customMissions: db.customMissions || [], promoRequests: [], announcements: [], settings: { adsgramBlockId: adsBlockId(), adsTotalClaims: 0 }, meta };
  saveDb();
  console.log('⚠️  RESET TOTAL SEMUA USER (' + reason + ')');
  console.log('    Backup: ' + backupPath);
  console.log('    Terhapus: ' + counts.users + ' user, ' + counts.sessions + ' sesi, ' +
    counts.payouts + ' payout, ' + counts.ledger + ' ledger, ' +
    counts.nftMints + ' mint NFT, ' + counts.nftReview + ' review NFT.');
  return { backupPath, counts };
}
function maybeResetOnBoot() {
  const flag = process.env.RESET_ALL_ON_BOOT;
  if (!flag) return;
  if (db.meta && db.meta.resetDone === flag) {
    console.log('RESET_ALL_ON_BOOT="' + flag + '" sudah pernah dijalankan (meta.resetDone sama) — reset dilewati.');
    return;
  }
  wipeAllUserData('RESET_ALL_ON_BOOT=' + flag, { resetDone: flag, resetAt: Date.now() });
}
function ensureUserDefaults(u) {
  if (u.tonAddress === undefined) u.tonAddress = '';
  if (u.verified === undefined) u.verified = false;
  if (u.verifyTx === undefined) u.verifyTx = null;
  if (u.verifiedAt === undefined) u.verifiedAt = null;
  if (!u.upgrades) u.upgrades = { pickaxe: 0, storage: 0, cart: 0 };
  ['pickaxe', 'storage', 'cart'].forEach(k => { if (u.upgrades[k] === undefined) u.upgrades[k] = 0; });
  if (!u.inventory) u.inventory = {};
  Object.keys(CONFIG.EQUIPMENT).forEach(k => { if (u.inventory[k] === undefined) u.inventory[k] = 0; });
  if (!u.onchain) u.onchain = { gomining: 0, gram: null, fetchedAt: 0 };
  if (u.streakDay === undefined) u.streakDay = 0;
  if (u.lastStreakDate === undefined) u.lastStreakDate = null;
  if (u.commissionEarnings === undefined) u.commissionEarnings = 0;
  if (u.banned === undefined) u.banned = false;
  if (u.banReason === undefined) u.banReason = '';
  if (u.bannedAt === undefined) u.bannedAt = null;
  if (u.nft === undefined) u.nft = null; // { number, mintedAt, tx } bila sudah mint NFT ORBIT
  if (!u.tasksClaimed) u.tasksClaimed = {};
  if (!u.customClaimed) u.customClaimed = {}; // { missionId: timestamp } misi kustom pemilik
  if (!Array.isArray(u.adClaims)) u.adClaims = []; // [timestamp klaim iklan Adsgram] jendela 24 jam bergulir
  u.lang = normLang(u.lang); // bahasa aplikasi pilihan user (sinkron dari frontend; default Inggris)
  return u;
}
loadDb();

/* --------------------------------- Util ---------------------------------- */
const TZ = 'Asia/Jakarta';
const dtf = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
function jakartaDate(ts) { return dtf.format(new Date(ts)); }
function round4(n) { return Math.round(n * 10000) / 10000; }
/* key+params: label ledger dirender frontend sesuai bahasa user (note = fallback/admin). */
function addLedger(userId, type, amount, note, key, params) {
  const entry = {
    id: 'lg_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
    userId, type, amount: round4(amount), note: note || '', createdAt: Date.now(),
  };
  if (key) { entry.key = key; entry.params = params || {}; }
  db.ledger.push(entry);
  if (db.ledger.length > 20000) db.ledger = db.ledger.slice(-20000);
}
function ledgerOf(userId, type, limit) {
  return db.ledger
    .filter(e => e.userId === userId && (!type || e.type === type))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit || 50);
}

/* ------------------------- Level & boost (server-side) ------------------------- */
/* Rumus level (monoton, dihitung — bukan tabel 500 baris):
   hold(L)  = 0 untuk L1; 116 * 1,025^(L-2) untuk L>=2  (L500 ≈ 25,5 jt ORB)
   rate(L)  = 500 * L^0,15 ORB/hari                      (L2=555, L500≈1.270)
   Kapasitas storage = rate harian level user (skala mengikuti rate). */
function holdForLevel(lvl) {
  if (lvl <= 1) return 0;
  return Math.round(CONFIG.LEVEL_L2_HOLD * Math.pow(CONFIG.LEVEL_HOLD_GROWTH, lvl - 2));
}
function rateForLevel(lvl) {
  return Math.round(CONFIG.LEVEL_BASE_RATE * Math.pow(lvl, CONFIG.LEVEL_RATE_EXP));
}
function levelForHold(b) {
  if (!(b >= CONFIG.LEVEL_L2_HOLD)) return 1;
  let lvl = 2 + Math.floor(Math.log(b / CONFIG.LEVEL_L2_HOLD) / Math.log(CONFIG.LEVEL_HOLD_GROWTH));
  lvl = Math.max(1, Math.min(CONFIG.LEVEL_MAX, lvl));
  while (lvl < CONFIG.LEVEL_MAX && holdForLevel(lvl + 1) <= b) lvl++;
  while (lvl > 1 && holdForLevel(lvl) > b) lvl--;
  return lvl;
}
function leagueForLevel(lvl) {
  return CONFIG.LEAGUES.find(l => lvl >= l.min && lvl <= l.max) || CONFIG.LEAGUES[0];
}
function holdingsLevel(user) {
  const b = (user.onchain && user.onchain.gomining) || 0;
  const lvl = levelForHold(b);
  const cur = holdForLevel(lvl);
  const next = lvl < CONFIG.LEVEL_MAX ? holdForLevel(lvl + 1) : null;
  const rate = rateForLevel(lvl);
  return {
    level: lvl, league: leagueForLevel(lvl).name, balance: round4(b),
    threshold: cur, nextThreshold: next,
    ratePerDay: rate,
    mult: Math.round((rate / CONFIG.LEVEL_BASE_RATE) * 1000) / 1000,
    progress: next ? Math.round(Math.min(1, Math.max(0, (b - cur) / (next - cur))) * 1000) / 1000 : 1,
  };
}
function equipMult(user, kind) {
  let m = 1;
  for (const [id, it] of Object.entries(CONFIG.EQUIPMENT)) {
    if (it.kind === kind) m += it.per * (user.inventory[id] || 0);
  }
  return m;
}
function pickaxeMult(user) { return 1 + CONFIG.UPGRADES.pickaxe.perLevel * user.upgrades.pickaxe; }
function storageUpgradeMult(user) { return 1 + CONFIG.UPGRADES.storage.perLevel * user.upgrades.storage; }
function cartMult(user) { return 1 + CONFIG.UPGRADES.cart.perLevel * user.upgrades.cart; }
function nftRateMult(user) { return isNftHolder(user) ? CONFIG.NFT_RATE_MULT : 1; } // holder NFT: +25% rate (isNftHolder dideklarasikan di bawah, ter-hoist)
function effRate(user) { return rateForLevel(holdingsLevel(user).level) / 24 * pickaxeMult(user) * equipMult(user, 'rate') * nftRateMult(user); }
function effCap(user) { return rateForLevel(holdingsLevel(user).level) * storageUpgradeMult(user) * equipMult(user, 'storage') * nftRateMult(user); } // cap storage ikut skala rate efektif
function bonusMult(user) { return cartMult(user) * equipMult(user, 'bonus'); }

function accrued(user, now) {
  if (!user.miningStartedAt) return 0;
  const hours = (now - user.miningStartedAt) / 3600000;
  if (hours <= 0) return 0;
  return Math.min(effCap(user), hours * effRate(user));
}
function referralsOf(userId) { return Object.values(db.users).filter(u => u.referredBy === String(userId)); }
function activeFriendsOf(userId) { return referralsOf(userId).filter(u => u.verified); }
function verifyCommentFor(user) { return 'ORBIT Verification #' + user.id; }
function verifyCommentsAccepted(user) { return [verifyCommentFor(user), 'GM-' + user.id]; }
function nftCommentFor(user) { return 'ORBIT Mint NFT #' + user.id; }
function nftCommentsAccepted(user) { return [nftCommentFor(user), 'ORB-NFT-' + user.id]; }
function nftMintedCount() { return db.nftMints.length; }
function isNftHolder(user) { return !!(user && user.nft && user.nft.number); }
/* Syarat withdraw efektif per user: holder NFT dapat min lebih kecil + fee lebih murah. */
function withdrawTerms(user) {
  return isNftHolder(user)
    ? { minWithdraw: CONFIG.NFT_MIN_WITHDRAW, feeRate: CONFIG.NFT_WITHDRAW_FEE_RATE, holdRate: CONFIG.WITHDRAW_HOLD_RATE, nftHolder: true }
    : { minWithdraw: CONFIG.MIN_WITHDRAW, feeRate: CONFIG.WITHDRAW_FEE_RATE, holdRate: CONFIG.WITHDRAW_HOLD_RATE, nftHolder: false };
}
/* Tetapkan nomor NFT berikutnya. Sinkron (tanpa await) setelah pembayaran
   terkonfirmasi -> atomik di proses Node tunggal: tidak bisa oversell >100
   dan tidak bisa dobel per akun. Pembayaran yang datang saat sudah habis
   dicatat di nftReview untuk ditinjau pemilik (tidak diberi nomor). */
function assignNft(user, tx) {
  if (isNftHolder(user)) return { status: 'owned', number: user.nft.number };
  if (tx && db.nftMints.some(m => m.tx === tx)) return { status: 'tx_used' };
  if (nftMintedCount() >= CONFIG.NFT_SUPPLY) {
    if (!db.nftReview.some(r => r.userId === user.id && r.tx === tx)) {
      db.nftReview.push({ userId: user.id, username: user.username || '', tonAddress: user.tonAddress || '', tx: tx || null, paidAt: Date.now(), reason: 'sold_out' });
    }
    return { status: 'sold_out' };
  }
  const number = db.nftMints.reduce((mx, m) => Math.max(mx, m.number || 0), 0) + 1;
  const rec = { number, userId: user.id, username: user.username || '', tonAddress: user.tonAddress || '', tx: tx || null, mintedAt: Date.now() };
  db.nftMints.push(rec);
  user.nft = { number, mintedAt: rec.mintedAt, tx: rec.tx };
  addLedger(user.id, 'nft', 0, 'Mint NFT ORBIT #' + number + ' (' + CONFIG.NFT_PRICE_LABEL + ')', 'nft', { num: number, price: CONFIG.NFT_PRICE_LABEL });
  return { status: 'minted', number };
}
function notifyNftMint(user, number) {
  if (ADMIN_TG_ID && String(ADMIN_TG_ID) !== String(user.id)) {
    notifyTelegram(ADMIN_TG_ID,
      '🖼️ *NFT ORBIT minted!*\n\n' +
      '#' + number + ' / ' + CONFIG.NFT_SUPPLY + ' — ' + displayName(user) + ' (' + user.id + ')\n' +
      'Wallet: ' + (user.tonAddress || '-') + '\n' +
      'Terjual: ' + nftMintedCount() + '/' + CONFIG.NFT_SUPPLY);
  }
}

function createUser(tgUser, startParam) {
  const id = String(tgUser.id);
  const now = Date.now();
  const user = ensureUserDefaults({
    id,
    username: tgUser.username || '',
    firstName: tgUser.first_name || tgUser.firstName || '',
    joinedAt: now, lastActiveAt: now,
    balance: 0, totalMined: 0, miningStartedAt: null,
    referredBy: null, commissionEarnings: 0, banned: false, bannedAt: null,
    tonAddress: '', verified: false, verifyTx: null, verifiedAt: null,
    upgrades: { pickaxe: 0, storage: 0, cart: 0 },
    inventory: {}, onchain: { gomining: 0, gram: null, fetchedAt: 0 },
    streakDay: 0, lastStreakDate: null, tasksClaimed: {},
    lang: normLang(String(tgUser.language_code || '').slice(0, 2).toLowerCase()),
  });
  if (startParam && typeof startParam === 'string' && startParam.startsWith('ref_')) {
    const inviterId = startParam.slice(4);
    if (inviterId && inviterId !== id && db.users[inviterId]) {
      user.referredBy = inviterId;
      user.balance += CONFIG.REFERRAL_WELCOME_BONUS;
      addLedger(id, 'sambutan', CONFIG.REFERRAL_WELCOME_BONUS, 'Bonus selamat datang dari undangan teman', 'welcome');
      const inviter = db.users[inviterId];
      const totalRefs = referralsOf(inviterId).length + 1;
      notifyTelegram(inviterId,
        '🎉 *New referral joined!*\n\n' +
        displayName(user) + ' just joined ORBIT via your invite link.\n' +
        '👥 Total referrals: ' + totalRefs + '\n\n' +
        'Once they verify their wallet, they count as an active friend — and you earn 5% commission from their mining claims. ⛏️');
      if (ADMIN_TG_ID && String(ADMIN_TG_ID) !== String(inviterId)) {
        notifyTelegram(ADMIN_TG_ID,
          '👥 *Referral baru*\n\n' +
          displayName(user) + ' gabung lewat link ' + (inviter ? displayName(inviter) : inviterId) + '.');
      }
    }
  }
  db.users[id] = user;
  return user;
}
function getOrCreateUser(tgUser, startParam) {
  const id = String(tgUser.id);
  let user = db.users[id];
  if (!user) user = createUser(tgUser, startParam);
  else {
    ensureUserDefaults(user);
    if (tgUser.username) user.username = tgUser.username;
    if (tgUser.first_name || tgUser.firstName) user.firstName = tgUser.first_name || tgUser.firstName;
  }
  user.lastActiveAt = Date.now();
  return user;
}

/* ------------------------- Validasi initData Telegram ------------------------- */
function validateInitData(initData) {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dataCheckString = [...params.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const calc = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');
  const a = Buffer.from(calc, 'utf8');
  const b = Buffer.from(hash, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const authDate = parseInt(params.get('auth_date') || '0', 10);
  if (!authDate || (Date.now() / 1000 - authDate) > 86400) return null;
  let user = null;
  try { user = JSON.parse(params.get('user') || 'null'); } catch (_) {}
  if (!user || user.id == null) return null;
  return { user, startParam: params.get('start_param') || null };
}

/* --------------------------------- TON ----------------------------------- */
function isValidTonAddress(addr) {
  if (typeof addr !== 'string') return false;
  const s = addr.trim();
  if (/^(EQ|UQ)[A-Za-z0-9_-]{46}$/.test(s)) return true;
  if (/^-?\d+:[0-9a-fA-F]{64}$/.test(s)) return true;
  return false;
}
function tonToRaw(addr) {
  if (typeof addr !== 'string') return null;
  const s = addr.trim();
  const m = s.match(/^(-?\d+):([0-9a-fA-F]{64})$/);
  if (m) return m[1] + ':' + m[2].toLowerCase();
  try {
    const buf = Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (buf.length !== 36) return null;
    const wc = buf[1] === 0xff ? '-1' : String(buf[1]);
    return wc + ':' + buf.subarray(2, 34).toString('hex');
  } catch (_) { return null; }
}
async function fetchJson(url, timeoutMs) {
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs || 5000) });
  return r;
}
// Segarkan saldo on-chain (ORB + GRAM) dari tonapi, maks tiap 60 detik.
// Kegagalan jaringan -> pakai data terakhir yang diketahui (tidak pernah mengarang).
async function refreshOnchain(user) {
  if (DEMO_MODE || !user.tonAddress) return;
  const now = Date.now();
  if (user.onchain && user.onchain.fetchedAt && now - user.onchain.fetchedAt < 60000) return;
  const raw = tonToRaw(user.tonAddress);
  if (!raw) return;
  try {
    const [jr, ar] = await Promise.all([
      fetchJson(`https://tonapi.io/v2/accounts/${raw}/jettons/${encodeURIComponent(CONFIG.REWARD_TOKEN)}/balance`, 4000).catch(() => null),
      fetchJson(`https://tonapi.io/v2/accounts/${raw}`, 4000).catch(() => null),
    ]);
    let gomi = user.onchain.gomining || 0;
    let gram = user.onchain.gram;
    if (jr && jr.ok) { const j = await jr.json().catch(() => null); if (j && j.balance != null) gomi = parseInt(j.balance, 10) / 1e9; }
    else if (jr && jr.status === 404) gomi = 0;
    if (ar && ar.ok) { const a = await ar.json().catch(() => null); if (a && a.balance != null) gram = parseInt(a.balance, 10) / 1e9; }
    user.onchain = {
      gomining: Math.round(gomi * 1e6) / 1e6,
      gram: gram == null ? null : Math.round(gram * 1e6) / 1e6,
      fetchedAt: now,
    };
  } catch (_) { /* pakai data terakhir */ }
}
// Cari transfer verifikasi masuk ke VERIFY_WALLET. 'retry' = jangan pernah auto-approve.
async function checkVerificationOnChain(user) {
  const codes = verifyCommentsAccepted(user);
  const myRaw = tonToRaw(user.tonAddress);
  if (!myRaw) return { status: 'notfound' };
  let resp;
  try {
    resp = await fetchJson(`https://tonapi.io/v2/accounts/${encodeURIComponent(CONFIG.VERIFY_WALLET)}/events?limit=50`, 6000);
  } catch (_) { return { status: 'retry' }; }
  if (!resp || !resp.ok) return { status: 'retry' };
  let data = null;
  try { data = await resp.json(); } catch (_) { return { status: 'retry' }; }
  if (!data || !Array.isArray(data.events)) return { status: 'retry' };
  for (const ev of data.events) {
    for (const a of (ev.actions || [])) {
      if (a.type !== 'TonTransfer' || a.status !== 'ok') continue;
      const t = a.TonTransfer || {};
      if (parseInt(t.amount || '0', 10) < CONFIG.VERIFY_AMOUNT_NANO) continue;
      if (!codes.includes(String(t.comment || '').trim())) continue;
      const senderRaw = t.sender && t.sender.address ? tonToRaw(t.sender.address) : null;
      if (senderRaw && senderRaw === myRaw) return { status: 'found', tx: ev.event_id || null };
    }
  }
  return { status: 'notfound' };
}

// Cari pembayaran mint NFT (5 GRAM + komentar ORB-NFT-<id>) masuk ke VERIFY_WALLET
// dari wallet terkunci/terhubung user. 'retry' = jangan pernah auto-approve.
async function checkNftPaymentOnChain(user) {
  const codes = nftCommentsAccepted(user);
  const myRaw = tonToRaw(user.tonAddress);
  if (!myRaw) return { status: 'notfound' };
  let resp;
  try {
    resp = await fetchJson(`https://tonapi.io/v2/accounts/${encodeURIComponent(CONFIG.VERIFY_WALLET)}/events?limit=50`, 6000);
  } catch (_) { return { status: 'retry' }; }
  if (!resp || !resp.ok) return { status: 'retry' };
  let data = null;
  try { data = await resp.json(); } catch (_) { return { status: 'retry' }; }
  if (!data || !Array.isArray(data.events)) return { status: 'retry' };
  for (const ev of data.events) {
    for (const a of (ev.actions || [])) {
      if (a.type !== 'TonTransfer' || a.status !== 'ok') continue;
      const t = a.TonTransfer || {};
      if (parseInt(t.amount || '0', 10) < CONFIG.NFT_PRICE_NANO) continue;
      if (!codes.includes(String(t.comment || '').trim())) continue;
      const senderRaw = t.sender && t.sender.address ? tonToRaw(t.sender.address) : null;
      if (senderRaw && senderRaw === myRaw) return { status: 'found', tx: ev.event_id || null };
    }
  }
  return { status: 'notfound' };
}

// Cari pembayaran promosi misi (0,2 GRAM + komentar unik request) masuk ke
// VERIFY_WALLET dari wallet terhubung user. 'retry' = jangan auto-approve.
async function checkPromoPaymentOnChain(user, request) {
  const myRaw = tonToRaw(user.tonAddress);
  if (!myRaw) return { status: 'notfound' };
  let resp;
  try {
    resp = await fetchJson(`https://tonapi.io/v2/accounts/${encodeURIComponent(CONFIG.VERIFY_WALLET)}/events?limit=50`, 6000);
  } catch (_) { return { status: 'retry' }; }
  if (!resp || !resp.ok) return { status: 'retry' };
  let data = null;
  try { data = await resp.json(); } catch (_) { return { status: 'retry' }; }
  if (!data || !Array.isArray(data.events)) return { status: 'retry' };
  for (const ev of data.events) {
    for (const a of (ev.actions || [])) {
      if (a.type !== 'TonTransfer' || a.status !== 'ok') continue;
      const t = a.TonTransfer || {};
      if (parseInt(t.amount || '0', 10) < CONFIG.PROMO_PRICE_NANO) continue;
      if (String(t.comment || '').trim() !== request.comment) continue;
      const senderRaw = t.sender && t.sender.address ? tonToRaw(t.sender.address) : null;
      if (senderRaw && senderRaw === myRaw) return { status: 'found', tx: ev.event_id || null };
    }
  }
  return { status: 'notfound' };
}

/* --------------------------------- Pasar --------------------------------- */
let marketCache = { at: 0, data: null };
async function getMarket() {
  if (marketCache.data && Date.now() - marketCache.at < 60000) return marketCache.data;
  try {
    const r = await fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${CONFIG.REWARD_TOKEN}`, 5000);
    if (!r.ok) throw new Error('dex');
    const j = await r.json();
    const pairs = (j.pairs || []).filter(p => p.chainId === 'ton');
    if (!pairs.length) throw new Error('nopair');
    pairs.sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0));
    const p = pairs[0];
    const data = {
      ok: true,
      priceUsd: p.priceUsd || null,
      priceNative: p.priceNative || null,
      change24h: p.priceChange ? p.priceChange.h24 : null,
      liquidityUsd: p.liquidity ? p.liquidity.usd : null,
      volume24h: p.volume ? p.volume.h24 : null,
      pairLabel: ((p.baseToken && p.baseToken.symbol) || 'ORB') + '/' + ((p.quoteToken && p.quoteToken.symbol) || 'TON'),
      dexUrl: p.url || null,
      fetchedAt: Date.now(),
    };
    marketCache = { at: Date.now(), data };
    return data;
  } catch (_) {
    if (marketCache.data) return { ...marketCache.data, stale: true };
    return { ok: false, code: 'MARKET_UNAVAILABLE', error: 'Harga pasar belum bisa dimuat. Coba lagi sebentar ya.' };
  }
}

/* ------------------------------- State API -------------------------------- */
function inviteLinkFor(user) {
  const uname = BOT_USERNAME || 'orbitmining_bot';
  return `https://t.me/${uname}?start=ref_${user.id}`;
}
function streakNext(user, now) {
  const today = jakartaDate(now);
  if (user.lastStreakDate === today) return { claimedToday: true, nextDay: user.streakDay };
  const yesterday = jakartaDate(now - 86400000);
  const nextDay = user.lastStreakDate === yesterday ? (user.streakDay >= 30 ? 1 : user.streakDay + 1) : 1;
  return { claimedToday: false, nextDay };
}
function missionProgress(user, m) {
  if (m.kind === 'self') return user.tasksClaimed[m.id] ? 1 : 0;
  switch (m.id) {
    case 'verify_wallet': return user.verified ? 1 : 0;
    case 'invite_3': case 'invite_10': case 'invite_25': return activeFriendsOf(user.id).length;
    case 'reach_level2': return holdingsLevel(user).level;
    case 'first_withdraw': return db.payouts.some(p => p.userId === user.id) ? 1 : 0;
    default: return 0;
  }
}
/* Misi join_channel hanya ditawarkan bila CHANNEL_ID terisi (bisa diverifikasi). */
function visibleMissions() {
  return CONFIG.MISSIONS.filter(m => m.id !== 'join_channel' || !!CHANNEL_ID);
}
function missionLink(m) {
  if (m.id === 'join_channel' && CHANNEL_ID.startsWith('@')) return 'https://t.me/' + CHANNEL_ID.slice(1);
  return m.link;
}
/* ---------------- Bot API Telegram (verifikasi join channel) ----------------
   Bot TIDAK bisa menjadikan dirinya admin — pemilik channel harus
   menambahkan bot sebagai admin secara manual. Bila bot admin di channel
   misi, klaim diverifikasi otomatis via getChatMember (auto-approve);
   bila tidak, misi berjalan honor-system seperti sebelumnya. */
async function tgApi(method, params) {
  if (!BOT_TOKEN) return null;
  try {
    const qs = params ? '?' + new URLSearchParams(params).toString() : '';
    const r = await fetch(TG_API_BASE + '/bot' + BOT_TOKEN + '/' + method + qs,
      { signal: AbortSignal.timeout(6000) });
    return await r.json().catch(() => null);
  } catch (e) { return null; }
}
let botInfoCache = null; // { id, username, at }
async function getBotInfo() {
  if (botInfoCache && Date.now() - botInfoCache.at < 3600000) return botInfoCache;
  const j = await tgApi('getMe');
  if (j && j.ok && j.result) {
    botInfoCache = { id: j.result.id, username: j.result.username || BOT_USERNAME || 'orbitmining_bot', at: Date.now() };
    return botInfoCache;
  }
  return { id: null, username: BOT_USERNAME || 'orbitmining_bot' };
}
function botUsername() {
  return (botInfoCache && botInfoCache.username) || BOT_USERNAME || 'orbitmining_bot';
}
/* Klasifikasi link t.me: channel publik (@username), bot (…bot),
   invite link privat (+hash / joinchat), atau lainnya. */
function parseTgLink(link) {
  const m = String(link || '').trim().match(/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([^/?#]+)/i);
  if (!m) return { kind: 'other', username: null };
  const seg = m[1];
  if (seg.startsWith('+') || seg.toLowerCase() === 'joinchat') return { kind: 'invite', username: null };
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(seg)) return { kind: 'other', username: null };
  if (/bot$/i.test(seg)) return { kind: 'bot', username: seg };
  return { kind: 'channel', username: seg };
}
/* Deteksi status verifikasi sebuah link misi. Hasil disimpan di
   request/misi: { channelId, channelUsername, channelTitle, botIsAdmin,
   autoVerify, verifyKind: 'channel'|'bot'|'invite'|'honor', botStatus }.
   Tidak pernah melempar error: channel privat / username invalid /
   Bot API gagal -> autoVerify=false (honor-system), pengajuan tetap jalan. */
async function detectChannelMission(link) {
  const parsed = parseTgLink(link);
  const out = {
    channelId: null, channelUsername: parsed.username || null, channelTitle: null,
    botIsAdmin: false, autoVerify: false, verifyKind: 'honor', botStatus: null,
    checkedAt: Date.now(),
  };
  if (parsed.kind === 'bot') { out.verifyKind = 'bot'; return out; }
  if (parsed.kind === 'invite') { out.verifyKind = 'invite'; return out; }
  if (parsed.kind !== 'channel') return out;
  out.verifyKind = 'channel';
  if (!BOT_TOKEN) return out; // mode demo: tidak bisa cek, honor-system
  const chat = await tgApi('getChat', { chat_id: '@' + parsed.username });
  if (!chat || !chat.ok || !chat.result) {
    out.checkError = chat && chat.description ? String(chat.description).slice(0, 120) : 'check_failed';
    return out;
  }
  const c = chat.result;
  out.channelId = c.id;
  out.channelTitle = c.title || null;
  if (c.type === 'private') { out.verifyKind = c.is_bot ? 'bot' : 'honor'; out.channelId = null; return out; }
  const me = await getBotInfo();
  if (me.id) {
    const m = await tgApi('getChatMember', { chat_id: c.id, user_id: me.id });
    if (m && m.ok && m.result) {
      out.botStatus = m.result.status;
      out.botIsAdmin = m.result.status === 'administrator' || m.result.status === 'creator';
    } else if (m && !m.ok) {
      out.botStatus = 'not_member';
    }
  }
  out.autoVerify = !!(out.channelId && out.botIsAdmin);
  return out;
}
/* Verifikasi join untuk klaim misi auto-verify.
   { ok:true } = boleh klaim (termasuk fallback honor bila bot kehilangan
   admin / Bot API bermasalah — jangan hukum semua user).
   { ok:false } = user terbukti belum join channel. */
/* Verifikasi misi Post on X: user tempel link postingannya; server ambil
   isi postingan via oEmbed resmi X (fallback api.fxtwitter.com), lalu cek
   teksnya mengandung link referral user sendiri. Satu link postingan
   hanya bisa dipakai sekali (db.xPostClaims). */
async function verifyXPost(user, rawUrl) {
  const url = String(rawUrl || '').trim();
  const m = url.match(/^https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/i);
  if (!m) return { ok: false, code: 'X_POST_LINK_INVALID', error: 'Link postingan X tidak valid. Tempel link postinganmu, contoh: https://x.com/username/status/123456789' };
  const statusId = m[2];
  if (!db.xPostClaims) db.xPostClaims = {};
  if (db.xPostClaims[statusId]) return { ok: false, code: 'X_POST_ALREADY_USED', error: 'Link postingan ini sudah pernah dipakai untuk klaim.' };
  let text = '';
  try {
    const r = await fetch('https://api.fxtwitter.com/' + m[1] + '/status/' + statusId, { signal: AbortSignal.timeout(8000) });
    if (r.ok) {
      const j = await r.json();
      const tw = j.tweet || {};
      const facets = (tw.raw_text && tw.raw_text.facets) || [];
      text = String(tw.text || '') + ' ' + facets.map(f => f.expanded_url || f.original || '').join(' ');
      if (!tw.text) text = '';
    }
  } catch (_) {}
  if (!text.trim()) {
    try {
      const r = await fetch('https://publish.twitter.com/oembed?url=' + encodeURIComponent('https://x.com/' + m[1] + '/status/' + statusId), { signal: AbortSignal.timeout(8000) });
      if (r.ok) { const j = await r.json(); text = String(j.html || ''); }
    } catch (_) {}
  }
  if (!text) return { ok: false, code: 'X_POST_NOT_FOUND', error: 'Postingan tidak ditemukan atau akunnya privat. Pastikan postingan publik, lalu coba lagi.' };
  const plain = text.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&');
  const ref = inviteLinkFor(user);
  const refShort = 'ref_' + user.id;
  if (!plain.includes(ref) && !plain.includes(refShort)) {
    return { ok: false, code: 'X_POST_NO_REF', error: 'Postinganmu belum mengandung link referral kamu sendiri. Salin teks misi apa adanya, posting, lalu tempel linknya di sini.' };
  }
  return { ok: true, statusId, author: m[1] };
}
async function verifyMissionJoin(custom, user) {
  if (!custom.autoVerify || !custom.channelId || !BOT_TOKEN) return { ok: true, mode: 'honor' };
  const me = await getBotInfo();
  if (me.id) {
    const bm = await tgApi('getChatMember', { chat_id: custom.channelId, user_id: me.id });
    if (bm && bm.ok && bm.result) {
      const st = bm.result.status;
      if (st !== 'administrator' && st !== 'creator') {
        console.log('Misi ' + custom.id + ': bot bukan admin lagi di channel ' + custom.channelId +
          ' (status ' + st + ') — klaim fallback honor-system.');
        custom.botIsAdmin = false; custom.autoVerify = false; custom.botStatus = st;
        saveDb();
        return { ok: true, mode: 'honor_fallback' };
      }
    } else if (bm && !bm.ok) {
      console.log('Misi ' + custom.id + ': bot tidak ditemukan di channel ' + custom.channelId +
        ' — klaim fallback honor-system.');
      custom.botIsAdmin = false; custom.autoVerify = false; custom.botStatus = 'not_member';
      saveDb();
      return { ok: true, mode: 'honor_fallback' };
    }
    // bm === null: jaringan Bot API gagal sesaat — lanjut cek user di bawah.
  }
  const m = await tgApi('getChatMember', { chat_id: custom.channelId, user_id: user.id });
  if (!m) {
    console.log('Misi ' + custom.id + ': cek keanggotaan gagal (jaringan) — klaim fallback honor-system.');
    return { ok: true, mode: 'honor_fallback' };
  }
  if (!m.ok) {
    const desc = String(m.description || '').toLowerCase();
    if (desc.includes('user not found') || desc.includes('member not found') || desc.includes('participant_id_invalid')) {
      return { ok: false, mode: 'auto' }; // bot admin: user memang bukan anggota
    }
    console.log('Misi ' + custom.id + ': getChatMember error "' + (m.description || '') + '" — klaim fallback honor-system.');
    return { ok: true, mode: 'honor_fallback' };
  }
  const st = m.result && m.result.status;
  if (st === 'creator' || st === 'administrator' || st === 'member') return { ok: true, mode: 'auto' };
  if (st === 'restricted') return { ok: m.result.is_member === true, mode: 'auto' };
  return { ok: false, mode: 'auto' }; // left / kicked
}
/* Cek keanggotaan channel Telegram via Bot API. true=anggota, false=bukan, null=gagal cek.
   Catatan: bot harus jadi admin channel agar getChatMember andal. */
async function checkChannelMembership(userId) {
  if (!BOT_TOKEN || !CHANNEL_ID) return null;
  const j = await tgApi('getChatMember', { chat_id: CHANNEL_ID, user_id: userId });
  if (!j || !j.ok || !j.result) return null;
  const st = j.result.status;
  if (st === 'creator' || st === 'administrator' || st === 'member') return true;
  if (st === 'restricted') return j.result.is_member === true;
  return false;
}
/* Kirim notifikasi via bot (fire-and-forget; kegagalan tidak mengganggu alur utama). */
function notifyTelegram(chatId, text) {
  if (!BOT_TOKEN || !chatId) return;
  try {
    fetch(TG_API_BASE + '/bot' + BOT_TOKEN + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'Markdown' }),
    }).catch(() => {});
  } catch (e) { /* abaikan */ }
}
/* ---------------- Announcement broadcast (Panel Owner) ----------------
   Pemilik menulis pengumuman sekali; tiap user menerima DM bot dalam
   bahasa aplikasi pilihannya (user.lang, sinkron dari frontend).
   Terjemahan via MyMemory (gratis, tanpa key), SEKALI per bahasa
   (bukan per user), hasil bisa diedit pemilik di preview sebelum kirim.
   Bahasa yang gagal diterjemahkan -> fallback teks asli. */
const ANNOUNCE_MAX_CHARS = 1000;
const ANNOUNCE_HEADER = {
  en: '📣 ORBIT Announcement', id: '📣 Pengumuman ORBIT', ru: '📣 Объявление ORBIT',
  hi: '📣 ORBIT घोषणा', bn: '📣 ORBIT ঘোষণা', pl: '📣 Ogłoszenie ORBIT',
  pt: '📣 Anúncio ORBIT', es: '📣 Anuncio de ORBIT', de: '📣 ORBIT-Ankündigung',
  fr: '📣 Annonce ORBIT',
};
function announceRecipients() {
  return Object.values(db.users).filter(u => !u.banned);
}
function announceRecipientInfo() {
  const byLang = {};
  SUPPORTED_LANGS.forEach(l => { byLang[l] = 0; });
  const recips = announceRecipients();
  recips.forEach(u => { byLang[normLang(u.lang)]++; });
  return { total: recips.length, byLang };
}
/* MyMemory membatasi ~500 karakter per query (anonim): teks dipecah
   per baris/kalimat <=450 karakter lalu digabung lagi. */
function chunkForTranslate(text) {
  const chunks = [];
  let cur = '';
  const push = () => { if (cur) { chunks.push(cur); cur = ''; } };
  String(text).split('\n').forEach((line, i, arr) => {
    const piece = line + (i < arr.length - 1 ? '\n' : '');
    if ((cur + piece).length <= 450) { cur += piece; return; }
    push();
    if (piece.length <= 450) { cur = piece; return; }
    // Baris sangat panjang: pecah per kalimat, lalu per kata bila perlu.
    piece.split(/(?<=[.!?])\s+/).forEach(sent => {
      const sp = sent + ' ';
      if ((cur + sp).length <= 450) { cur += sp; return; }
      push();
      if (sp.length <= 450) { cur = sp; return; }
      sp.split(' ').forEach(w => {
        if ((cur + w + ' ').length > 450) push();
        cur += w + ' ';
      });
    });
  });
  push();
  return chunks.length ? chunks : [String(text)];
}
async function translateChunkMyMemory(text, src, dst) {
  const url = MYMEMORY_BASE + '/get?q=' + encodeURIComponent(text) +
    '&langpair=' + encodeURIComponent(src + '|' + dst) +
    (MYMEMORY_EMAIL ? '&de=' + encodeURIComponent(MYMEMORY_EMAIL) : '');
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('mymemory_http_' + r.status);
  const j = await r.json();
  const status = String(j.responseStatus || '');
  const out = j.responseData && j.responseData.translatedText;
  if (status !== '200' || !out || typeof out !== 'string') throw new Error('mymemory_status_' + status);
  if (/MYMEMORY WARNING|INVALID (EMAIL|SOURCE|TARGET)|QUERY LENGTH LIMIT|YOU USED ALL AVAILABLE/i.test(out)) {
    throw new Error('mymemory_rejected');
  }
  return out;
}
/* Cadangan bila MyMemory gagal/kuota habis: endpoint publik Google
   Translate (gtx, tanpa key). Keduanya gagal -> caller fallback teks asli. */
async function translateChunkGoogle(text, src, dst) {
  const url = GOOGLE_TRANSLATE_BASE + '/translate_a/single?client=gtx&sl=' + encodeURIComponent(src) +
    '&tl=' + encodeURIComponent(dst) + '&dt=t&q=' + encodeURIComponent(text);
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('google_http_' + r.status);
  const j = await r.json().catch(() => null);
  if (!Array.isArray(j) || !Array.isArray(j[0])) throw new Error('google_bad_response');
  const out = j[0].map(seg => (seg && seg[0]) || '').join('');
  if (!out.trim()) throw new Error('google_empty');
  return out;
}
async function translateChunk(text, src, dst) {
  try {
    return await translateChunkMyMemory(text, src, dst);
  } catch (e1) {
    try {
      return await translateChunkGoogle(text, src, dst);
    } catch (e2) {
      throw new Error('mymemory:' + e1.message + ' google:' + e2.message);
    }
  }
}
async function translateText(text, src, dst) {
  if (src === dst) return text;
  const parts = [];
  for (const chunk of chunkForTranslate(text)) {
    parts.push(await translateChunk(chunk, src, dst));
  }
  return parts.join('').trim();
}
/* Terjemahkan ke semua bahasa yang punya penerima (+ bahasa sumber).
   Balas { translations, failedLangs }; bahasa gagal -> teks asli. */
async function buildTranslations(text, sourceLang, edited) {
  const info = announceRecipientInfo();
  const langs = SUPPORTED_LANGS.filter(l => l === sourceLang || info.byLang[l] > 0);
  const translations = {};
  const failedLangs = [];
  for (const l of langs) {
    if (edited && typeof edited[l] === 'string' && edited[l].trim()) {
      translations[l] = edited[l].trim().slice(0, 3500);
      continue;
    }
    if (l === sourceLang) { translations[l] = text; continue; }
    try {
      translations[l] = await translateText(text, sourceLang, l);
    } catch (e) {
      console.log('Announcement: terjemahan ' + sourceLang + '->' + l + ' gagal (' + e.message + ') — fallback teks asli.');
      translations[l] = text;
      failedLangs.push(l);
    }
  }
  return { translations, failedLangs };
}
function announcementTextFor(ann, lang) {
  const body = (ann.translations && ann.translations[lang]) || ann.text;
  return (ANNOUNCE_HEADER[lang] || ANNOUNCE_HEADER.en) + '\n\n' + body +
    (ann.linkUrl ? '\n\n' + ann.linkUrl : '');
}
/* Kirim satu DM broadcast (teks polos, tanpa parse_mode agar teks
   pemilik tidak rusak oleh Markdown). Balas { ok, status, retryAfter }. */
async function sendBotDm(chatId, text) {
  if (!BOT_TOKEN) return { ok: false, status: 0, description: 'no_bot_token' };
  try {
    const r = await fetch(TG_API_BASE + '/bot' + BOT_TOKEN + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: false }),
      signal: AbortSignal.timeout(10000),
    });
    const j = await r.json().catch(() => null);
    if (j && j.ok) return { ok: true, status: r.status };
    return {
      ok: false, status: r.status,
      description: (j && j.description) || ('http_' + r.status),
      retryAfter: j && j.parameters && j.parameters.retry_after ? Number(j.parameters.retry_after) : null,
    };
  } catch (e) {
    return { ok: false, status: 0, description: String(e && e.message || e).slice(0, 120) };
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let announceSendingId = null;
/* Loop pengiriman background: pacing antar-DM, 429 dicoba ulang sekali
   setelah retry_after, user yang memblokir bot dihitung gagal (tidak
   menghentikan broadcast). Progres disimpan berkala ke db. */
async function runAnnouncement(ann) {
  announceSendingId = ann.id;
  const recips = announceRecipients();
  ann.total = recips.length;
  try {
    for (let i = 0; i < recips.length; i++) {
      const u = recips[i];
      const lang = normLang(u.lang);
      let r = await sendBotDm(u.id, announcementTextFor(ann, lang));
      if (!r.ok && r.status === 429 && r.retryAfter) {
        await sleep(Math.min(r.retryAfter, 60) * 1000);
        r = await sendBotDm(u.id, announcementTextFor(ann, lang));
      }
      if (r.ok) ann.sent++; else ann.failed++;
      if (i % 20 === 19) saveDb();
      if (ANNOUNCE_DELAY_MS > 0 && i < recips.length - 1) await sleep(ANNOUNCE_DELAY_MS);
    }
    ann.status = 'done';
  } catch (e) {
    ann.status = 'interrupted';
    console.log('Announcement ' + ann.id + ' terputus: ' + (e && e.message));
  }
  ann.finishedAt = Date.now();
  announceSendingId = null;
  saveDb();
  console.log('📣 Announcement ' + ann.id + ' selesai: terkirim ' + ann.sent + '/' + ann.total + ', gagal ' + ann.failed + '.');
  if (ADMIN_TG_ID) {
    notifyTelegram(ADMIN_TG_ID,
      '📣 *Announcement selesai*\n\n' +
      'Terkirim: ' + ann.sent + ' dari ' + ann.total + ' user\n' +
      'Gagal: ' + ann.failed + (ann.failed ? ' (bot diblokir / tidak bisa dihubungi)' : '') +
      (ann.failedLangs && ann.failedLangs.length ? '\nTerjemahan gagal (pakai teks asli): ' + ann.failedLangs.join(', ') : ''));
  }
}
function announcementView(a) {
  return {
    id: a.id, text: a.text, sourceLang: a.sourceLang, linkUrl: a.linkUrl || '',
    status: a.status, total: a.total || 0, sent: a.sent || 0, failed: a.failed || 0,
    failedLangs: a.failedLangs || [], createdAt: a.createdAt, finishedAt: a.finishedAt || null,
  };
}
function parseAnnouncementInput(body) {
  body = body || {};
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return { error: 'Teks announcement wajib diisi.' };
  if (text.length > ANNOUNCE_MAX_CHARS) return { error: 'Teks announcement maksimal ' + ANNOUNCE_MAX_CHARS + ' karakter.' };
  const sourceLang = normLang(body.sourceLang);
  let linkUrl = typeof body.linkUrl === 'string' ? body.linkUrl.trim() : '';
  if (linkUrl && !/^https?:\/\/\S+$/.test(linkUrl)) return { error: 'Link harus diawali http:// atau https://.' };
  if (linkUrl.length > 500) return { error: 'Link terlalu panjang.' };
  return { text, sourceLang, linkUrl };
}
function displayName(u) {
  const n = (u.firstName || 'Miner') + (u.username ? ' (@' + u.username + ')' : '');
  return n.replace(/[*_`[\]]/g, '');
}
function missionState(user, m) {
  const progress = missionProgress(user, m);
  const claimed = !!user.tasksClaimed[m.id];
  const canClaim = !claimed && (m.kind === 'self' || progress >= m.target);
  return {
    id: m.id, title: m.title, desc: m.desc, reward: round4(m.reward * bonusMult(user)), baseReward: m.reward,
    link: missionLink(m), cat: m.cat, progress: Math.min(progress, m.target), target: m.target, claimed, canClaim,
  };
}
/* ---- Misi kustom buatan pemilik (Panel Owner → Manage Missions) ----
   Disimpan di db.customMissions: { id, title, desc, reward, link,
   buttonLabel, active, claimCount, createdAt }. Yang aktif tampil di tab
   Missions user bersama misi bawaan; klaim sekali per user (honor system:
   tombol Go membuka link, klaim dibuka frontend setelah jeda singkat). */
function customMissionState(user, m) {
  const claimed = !!(user.customClaimed && user.customClaimed[m.id]);
  return {
    id: m.id, custom: true, title: m.title, desc: m.desc || '',
    reward: round4(m.reward * bonusMult(user)), baseReward: m.reward,
    link: m.link || null, buttonLabel: m.buttonLabel || '',
    postText: m.postText ? String(m.postText).split('{ref}').join(inviteLinkFor(user)).split('{username}').join(user.username || '') : '',
    autoVerify: !!m.autoVerify, verifyKind: m.verifyKind || 'honor',
    cat: 'sosial', progress: claimed ? 1 : 0, target: 1, claimed, canClaim: !claimed,
  };
}
function adminMissionView(m) {
  return {
    id: m.id, title: m.title, desc: m.desc || '', reward: m.reward,
    link: m.link || '', buttonLabel: m.buttonLabel || '',
    postText: m.postText || '',
    active: m.active !== false, claimCount: m.claimCount || 0, createdAt: m.createdAt,
    channelId: m.channelId || null, channelUsername: m.channelUsername || null,
    channelTitle: m.channelTitle || null, botIsAdmin: !!m.botIsAdmin,
    autoVerify: !!m.autoVerify, verifyKind: m.verifyKind || 'honor',
    botStatus: m.botStatus || null,
    promoRequestId: m.promoRequestId || null, promotedBy: m.promotedBy || null,
  };
}
/* Validasi input misi kustom dari Panel Owner. Balas { error } atau
   { fields } berisi nilai bersih. partial=true untuk PATCH (field yang
   tidak dikirim tidak diubah). */
function parseMissionInput(body, partial) {
  body = body || {};
  const fields = {};
  const has = k => Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined;
  if (!partial || has('title')) {
    const title = String(body.title || '').trim().slice(0, 80);
    if (!title) return { error: 'Judul misi wajib diisi.' };
    fields.title = title;
  }
  if (!partial || has('desc')) fields.desc = String(body.desc || '').trim().slice(0, 300);
  if (!partial || has('reward')) {
    const reward = round4(Number(body.reward));
    if (!isFinite(reward) || reward <= 0) return { error: 'Reward harus angka lebih dari 0.' };
    if (reward > 10000000) return { error: 'Reward terlalu besar (maks 10.000.000 ORB).' };
    fields.reward = reward;
  }
  if (!partial || has('link')) {
    const link = String(body.link || '').trim().slice(0, 500);
    if (link && !/^(https?:\/\/|tg:\/\/)/i.test(link)) {
      return { error: 'Link harus diawali https://, http://, atau tg://.' };
    }
    fields.link = link;
  }
  if (!partial || has('buttonLabel')) fields.buttonLabel = String(body.buttonLabel || '').trim().slice(0, 24);
  if (!partial || has('postText')) fields.postText = String(body.postText || '').trim().slice(0, 500);
  if (has('active')) fields.active = !!body.active;
  return { fields };
}
/* ---- Promosi misi berbayar (0,2 GRAM) ----
   Alur: user submit (judul + link t.me) -> awaiting_payment -> bayar 0,2
   GRAM ke VERIFY_WALLET dgn komentar unik -> pending (DM pemilik) ->
   pemilik approve (jadi misi kustom aktif, reward bisa diubah) / reject.
   Satu request aktif (awaiting_payment/pending) per user. */
const PROMO_LINK_RE = /^https:\/\/t\.me\/[A-Za-z0-9_+][A-Za-z0-9_+\-]*(\?[A-Za-z0-9_=&\-]+)?$/;
function promoRequestView(r) {
  return {
    id: r.id, userId: r.userId, username: r.username || '', firstName: r.firstName || '',
    title: r.title, link: r.link, desc: r.desc || '',
    status: r.status, comment: r.comment, tx: r.tx || null,
    missionId: r.missionId || null, reward: r.reward != null ? r.reward : null,
    channelId: r.channelId || null, channelUsername: r.channelUsername || null,
    channelTitle: r.channelTitle || null, botIsAdmin: !!r.botIsAdmin,
    autoVerify: !!r.autoVerify, verifyKind: r.verifyKind || 'honor',
    botStatus: r.botStatus || null,
    createdAt: r.createdAt, paidAt: r.paidAt || null, decidedAt: r.decidedAt || null,
  };
}
function myPromoRequest(user) {
  const mine = (db.promoRequests || []).filter(r => String(r.userId) === String(user.id));
  if (!mine.length) return null;
  const active = mine.find(r => r.status === 'awaiting_payment' || r.status === 'pending');
  const r = active || mine.slice().sort((a, b) => b.createdAt - a.createdAt)[0];
  return promoRequestView(r);
}
function notifyPromoRequest(user, r) {
  if (ADMIN_TG_ID && String(ADMIN_TG_ID) !== String(user.id)) {
    notifyTelegram(ADMIN_TG_ID,
      '📣 *Promo misi baru (sudah bayar 0,2 GRAM)!*\n\n' +
      displayName(user) + ' (' + user.id + ')\n' +
      'Judul: ' + String(r.title).replace(/[*_`[\]]/g, '') + '\n' +
      'Link: ' + r.link + '\n' +
      (r.autoVerify ? '✅ Auto-verified: bot sudah admin di channel ini, join terverifikasi otomatis.\n'
        : 'ℹ️ Honor-system: bot belum admin di channel/bot ini.\n') +
      'Approve / reject di Panel Owner → Promo Requests.');
  }
}
/* ---- Iklan berhadiah Adsgram ----
   Reward dikreditkan server setelah frontend melaporkan iklan selesai
   (callback onReward / show() resolve). Server menegakkan limit 10 iklan
   per jendela 24 jam bergulir + jeda minimum 20 detik antar klaim.
   Tanpa Block ID (belum dikonfigurasi pemilik) klaim ditolak — tidak ada
   reward palsu; pengecualian hanya simulasi eksplisit di mode demo. */
function adsBlockId() {
  return String((db.settings && db.settings.adsgramBlockId) || '').trim();
}
function adsClaimsInWindow(user, now) {
  return (user.adClaims || []).filter(ts => isFinite(ts) && ts > now - CONFIG.AD_WINDOW_MS).sort((a, b) => a - b);
}
function adsState(user, now) {
  now = now || Date.now();
  const claims = adsClaimsInWindow(user, now);
  const used = claims.length;
  return {
    reward: CONFIG.AD_REWARD,
    limit: CONFIG.AD_LIMIT,
    usedToday: used,
    remaining: Math.max(0, CONFIG.AD_LIMIT - used),
    // Slot berikutnya bebas 24 jam setelah klaim tertua di jendela ini.
    resetAt: claims.length ? claims[0] + CONFIG.AD_WINDOW_MS : null,
    configured: !!adsBlockId(),
    blockId: adsBlockId(),
  };
}
function adsStats(now) {
  now = now || Date.now();
  let claimsToday = 0, uniqueToday = 0;
  Object.values(db.users).forEach(u => {
    const n = adsClaimsInWindow(u, now).length;
    claimsToday += n;
    if (n > 0) uniqueToday++;
  });
  return {
    blockId: adsBlockId(),
    configured: !!adsBlockId(),
    reward: CONFIG.AD_REWARD,
    limit: CONFIG.AD_LIMIT,
    totalClaims: (db.settings && db.settings.adsTotalClaims) || 0,
    claimsToday,
    uniqueUsersToday: uniqueToday,
  };
}
function upgradeState(user, type) {
  const def = CONFIG.UPGRADES[type];
  const level = user.upgrades[type];
  return { type, name: def.name, level, max: def.max, nextCost: level >= def.max ? null : CONFIG.upgradeCost(level + 1) };
}
function buildState(user) {
  const now = Date.now();
  const lvl = holdingsLevel(user);
  const cap = effCap(user);
  const rate = effRate(user);
  const storage = accrued(user, now);
  const streak = streakNext(user, now);
  const missions = (db.customMissions || []).filter(m => m.active !== false)
    .slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map(m => customMissionState(user, m))
    .concat(visibleMissions().map(m => missionState(user, m)));
  const claimableCount = missions.filter(m => m.canClaim).length;
  const refs = referralsOf(user.id);
  const myPayouts = db.payouts
    .filter(p => p.userId === user.id)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 10)
    .map(p => ({ id: p.id, amount: p.amount, fee: p.fee != null ? p.fee : 0, net: p.net != null ? p.net : p.amount, holdRequired: p.holdRequired != null ? p.holdRequired : null, onchainHold: p.onchainHold != null ? p.onchainHold : null, status: p.status, createdAt: p.createdAt, paidAt: p.paidAt }));
  const notices = [];
  notices.push({ kind: 'info', key: 'welcome' });
  if (!user.verified) notices.push({ kind: 'verify', key: 'verify' });
  const pendingPo = db.payouts.find(p => p.userId === user.id && p.status === 'pending');
  if (pendingPo) notices.push({ kind: 'payout', key: 'payout', vars: { amount: pendingPo.amount } });
  if (!streak.claimedToday) notices.push({ kind: 'streak', key: 'streak', vars: { day: streak.nextDay } });
  if (claimableCount > 0) notices.push({ kind: 'misi', key: 'misi', vars: { count: claimableCount } });
  (db.announcements || [])
    .filter(a => a.createdAt >= (user.joinedAt || 0) && now - a.createdAt < 14 * 86400000)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 3)
    .forEach(a => notices.push({ kind: 'announcement', key: 'announcement', text: announcementTextFor(a, normLang(user.lang)), createdAt: a.createdAt }));
  return {
    coin: CONFIG.COIN,
    serverNow: now,
    demoMode: DEMO_MODE,
    user: { id: user.id, username: user.username, firstName: user.firstName, joinedAt: user.joinedAt },
    balance: round4(user.balance),
    totalMined: round4(user.totalMined),
    level: lvl,
    boosts: {
      basePerDay: lvl.ratePerDay,
      ratePerHour: rate, ratePerDay: round4(rate * 24),
      pickaxeMult: Math.round(pickaxeMult(user) * 1000) / 1000,
      equipRateMult: Math.round(equipMult(user, 'rate') * 1000) / 1000,
      nftMult: Math.round(nftRateMult(user) * 1000) / 1000,
      levelMult: Math.round(lvl.mult * 1000) / 1000,
      bonusMult: Math.round(bonusMult(user) * 1000) / 1000,
      storageMult: Math.round(storageUpgradeMult(user) * equipMult(user, 'storage') * nftRateMult(user) * 1000) / 1000,
    },
    storage: round4(storage),
    storageCap: round4(cap),
    mining: !!user.miningStartedAt,
    miningStartedAt: user.miningStartedAt,
    storageFull: storage >= cap,
    miningStatus: !user.miningStartedAt ? 'belum' : (storage >= cap ? 'penuh' : 'aktif'),
    wallet: {
      address: user.tonAddress || '',
      connected: !!user.tonAddress,
      gomining: round4((user.onchain && user.onchain.gomining) || 0),
      gram: user.onchain && user.onchain.gram != null ? Math.round(user.onchain.gram * 1e6) / 1e6 : null,
      fetchedAt: (user.onchain && user.onchain.fetchedAt) || 0,
    },
    verified: !!user.verified,
    banned: !!user.banned,
    banReason: user.banned ? (user.banReason || '') : '',
    bannedAt: user.banned ? user.bannedAt : null,
    verifiedAt: user.verifiedAt,
    verifyTx: user.verifyTx,
    verifyWallet: CONFIG.VERIFY_WALLET,
    verifyAmountLabel: CONFIG.VERIFY_AMOUNT_LABEL,
    verifyComment: verifyCommentFor(user),
    streak: {
      day: user.streakDay,
      nextDay: streak.nextDay,
      claimedToday: streak.claimedToday,
      // Untuk grid Daily streak: hari yang sudah terklaim di siklus berjalan
      // & hari "sekarang" (terklaim hari ini, atau berikutnya yang bisa diklaim).
      claimedUpTo: streak.claimedToday ? user.streakDay : (streak.nextDay > 1 ? streak.nextDay - 1 : 0),
      currentDay: streak.claimedToday ? user.streakDay : streak.nextDay,
      nextReward: streak.claimedToday ? 0 : round4(CONFIG.STREAK_REWARDS[streak.nextDay - 1] * bonusMult(user)),
      rewards: CONFIG.STREAK_REWARDS,
      milestones: CONFIG.STREAK_MILESTONES,
    },
    tasks: missions,
    claimableCount,
    upgrades: { pickaxe: upgradeState(user, 'pickaxe'), storage: upgradeState(user, 'storage'), cart: upgradeState(user, 'cart') },
    inventory: Object.entries(CONFIG.EQUIPMENT).map(([id, it]) => ({
      id, name: it.name, icon: it.icon, kind: it.kind, per: it.per, count: user.inventory[id] || 0,
    })),
    equipCount: Object.values(user.inventory).reduce((s, n) => s + n, 0),
    crateCost: CONFIG.CRATE_COST,
    referralsCount: refs.length,
    activeFriends: refs.filter(u => u.verified).length,
    commissionEarnings: round4(user.commissionEarnings),
    commissionRate: CONFIG.COMMISSION_RATE,
    inviteLink: inviteLinkFor(user),
    minWithdraw: withdrawTerms(user).minWithdraw,
    withdrawFeeRate: withdrawTerms(user).feeRate,
    withdrawHoldRate: CONFIG.WITHDRAW_HOLD_RATE,
    withdrawNextAt: (() => { const last = db.payouts.filter(p => String(p.userId) === String(user.id)).sort((a,b)=>b.createdAt-a.createdAt)[0]; return last ? last.createdAt + CONFIG.WITHDRAW_COOLDOWN_MS : 0; })(),
    nftHolder: isNftHolder(user),
    nft: {
      supply: CONFIG.NFT_SUPPLY,
      minted: nftMintedCount(),
      remaining: Math.max(0, CONFIG.NFT_SUPPLY - nftMintedCount()),
      priceLabel: CONFIG.NFT_PRICE_LABEL,
      priceNano: CONFIG.NFT_PRICE_NANO,
      comment: nftCommentFor(user),
      owned: isNftHolder(user) ? { number: user.nft.number, mintedAt: user.nft.mintedAt } : null,
      holderMinWithdraw: CONFIG.NFT_MIN_WITHDRAW,
      holderFeeRate: CONFIG.NFT_WITHDRAW_FEE_RATE,
      holderRateMult: CONFIG.NFT_RATE_MULT,
    },
    promo: {
      botUsername: botUsername(),
      priceLabel: CONFIG.PROMO_PRICE_LABEL,
      priceNano: CONFIG.PROMO_PRICE_NANO,
      reward: CONFIG.PROMO_REWARD,
      myRequest: myPromoRequest(user),
    },
    ads: adsState(user, now),
    payouts: myPayouts,
    notices,
    totalUsers: Object.keys(db.users).length,
    isAdmin: !!ADMIN_TG_ID && String(user.id) === String(ADMIN_TG_ID),
  };
}
function publicUser(u, meId) {
  return {
    id: u.id, username: u.username, firstName: u.firstName,
    balance: round4(u.balance), totalMined: round4(u.totalMined),
    isMe: String(u.id) === String(meId), joinedAt: u.joinedAt,
  };
}
function payoutPublic(p) {
  const u = db.users[p.userId];
  return {
    id: p.id, userId: p.userId,
    username: u ? u.username : p.username || '', firstName: u ? u.firstName : '',
    amount: p.amount, fee: p.fee != null ? p.fee : 0, net: p.net != null ? p.net : p.amount,
    holdRequired: p.holdRequired != null ? p.holdRequired : null,
    onchainHold: p.onchainHold != null ? p.onchainHold : null,
    tonAddress: p.tonAddress,
    status: p.status, createdAt: p.createdAt, paidAt: p.paidAt,
  };
}

/* --------------------------------- HTTP ----------------------------------- */
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 1_000_000) { reject(new Error('Body terlalu besar')); req.destroy(); }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (_) { reject(new Error('JSON tidak valid')); }
    });
    req.on('error', reject);
  });
}
function authUser(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const sess = token && db.sessions[token];
  if (!sess) return null;
  const u = db.users[sess.userId];
  return u ? ensureUserDefaults(u) : null;
}
function requireAdmin(req, res) {
  const user = authUser(req);
  if (!user) { sendJson(res, 401, { error: 'Belum login.' }); return null; }
  if (!ADMIN_TG_ID || String(user.id) !== String(ADMIN_TG_ID)) {
    sendJson(res, 403, { error: 'Khusus pemilik.' });
    return null;
  }
  return user;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Tidak ditemukan'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store, no-cache, must-revalidate', 'Pragma': 'no-cache' });
    res.end(buf);
  });
}

async function handleApi(req, res, pathname) {
  /* ---- POST /api/auth ---- */
  if (req.method === 'POST' && pathname === '/api/auth') {
    const body = await readBody(req);
    let tgUser = null, startParam = null;
    if (body && body.demo === true) {
      if (!DEMO_MODE) return sendJson(res, 403, { error: 'Mode demo nonaktif (BOT_TOKEN terisi).', code: 'DEMO_DISABLED' });
      const d = body.demoUser || {};
      if (d.id == null) return sendJson(res, 400, { error: 'demoUser.id wajib diisi.' });
      tgUser = { id: d.id, username: d.username || 'demo', first_name: d.first_name || d.firstName || 'Demo' };
      startParam = body.startParam || null;
    } else if (body && typeof body.initData === 'string' && body.initData) {
      if (DEMO_MODE) return sendJson(res, 400, { error: 'Server mode demo: BOT_TOKEN belum diisi.', code: 'DEMO_SERVER_NO_TOKEN' });
      const v = validateInitData(body.initData);
      if (!v) return sendJson(res, 401, { error: 'initData tidak valid / kedaluwarsa.', code: 'INITDATA_INVALID' });
      tgUser = v.user;
      startParam = v.startParam || body.startParam || null;
    } else {
      return sendJson(res, 400, { error: 'Kirim initData (Telegram) atau {demo:true} (demo).' });
    }
    const isNewUser = !db.users[String(tgUser.id)];
    const user = getOrCreateUser(tgUser, startParam);
    if (body && SUPPORTED_LANGS.includes(body.lang)) user.lang = body.lang; // sinkron bahasa pilihan user
    console.log('AUTH user=' + tgUser.id + ' new=' + isNewUser + ' startParam=' + (startParam || '-') + ' referredBy=' + (user.referredBy || '-'));
    await refreshOnchain(user);
    const token = crypto.randomBytes(24).toString('hex');
    db.sessions[token] = { userId: user.id, createdAt: Date.now() };
    saveDb();
    return sendJson(res, 200, { token, state: buildState(user) });
  }

  const user = authUser(req);
  if (!user) return sendJson(res, 401, { error: 'Sesi tidak valid. Silakan login ulang.', code: 'SESSION_INVALID' });
  if (user.banned) {
    return sendJson(res, 403, { error: 'Akun kamu diblokir oleh pemilik.', code: 'BANNED', banned: true, state: buildState(user) });
  }
  user.lastActiveAt = Date.now();

  if (req.method === 'GET' && pathname === '/api/state') {
    await refreshOnchain(user);
    saveDb();
    return sendJson(res, 200, { state: buildState(user) });
  }

  if (req.method === 'POST' && pathname === '/api/lang') {
    const body = await readBody(req);
    if (!body || !SUPPORTED_LANGS.includes(body.lang)) {
      return sendJson(res, 400, { error: 'Bahasa tidak didukung.', code: 'LANG_UNSUPPORTED' });
    }
    user.lang = body.lang;
    saveDb();
    return sendJson(res, 200, { ok: true, lang: user.lang });
  }

  if (req.method === 'GET' && pathname === '/api/market') {
    return sendJson(res, 200, await getMarket());
  }

  if (req.method === 'GET' && pathname === '/api/history') {
    return sendJson(res, 200, { entries: ledgerOf(user.id, null, 50) });
  }

  if (req.method === 'POST' && pathname === '/api/wallet') {
    const body = await readBody(req);
    const addr = (body && typeof body.address === 'string') ? body.address.trim() : '';
    if (addr && !isValidTonAddress(addr)) {
      return sendJson(res, 400, { error: 'Format alamat TON tidak dikenal.', code: 'WALLET_ADDRESS_INVALID', state: buildState(user) });
    }
    // Wallet terkunci permanen setelah terverifikasi: alamat terverifikasi
    // terikat ke akun, percobaan ganti/hapus ditolak server.
    const boundAddr = user.verifiedAddress || (user.verified ? user.tonAddress : '');
    if (user.verified && boundAddr) {
      if (!addr || tonToRaw(addr) !== tonToRaw(boundAddr)) {
        return sendJson(res, 403, { error: 'Wallet sudah terkunci setelah verifikasi dan tidak bisa diganti.', code: 'WALLET_LOCKED', locked: true, state: buildState(user) });
      }
      return sendJson(res, 200, { ok: true, locked: true, tonAddress: user.tonAddress, state: buildState(user) });
    }
    user.tonAddress = addr;
    user.onchain = { gomining: 0, gram: null, fetchedAt: 0 };
    await refreshOnchain(user);
    saveDb();
    return sendJson(res, 200, { ok: true, tonAddress: user.tonAddress, state: buildState(user) });
  }

  /* ---- Verifikasi ---- */
  if (req.method === 'POST' && pathname === '/api/verify/check') {
    if (user.verified) return sendJson(res, 200, { ok: true, verified: true, state: buildState(user) });
    if (!user.tonAddress) return sendJson(res, 400, { error: 'Hubungkan wallet TON kamu dulu sebelum cek verifikasi.', code: 'CONNECT_WALLET_FIRST', state: buildState(user) });
    if (DEMO_MODE) return sendJson(res, 400, { error: 'Mode demo: gunakan tombol "Simulasi Verifikasi" ya.', code: 'DEMO_USE_SIMULATE', state: buildState(user) });
    const r = await checkVerificationOnChain(user);
    if (r.status === 'retry') return sendJson(res, 503, { error: 'Belum bisa memeriksa jaringan TON saat ini. Coba lagi sebentar ya.', code: 'TON_CHECK_RETRY', retry: true, state: buildState(user) });
    if (r.status === 'found') {
      user.verified = true;
      user.verifiedAddress = user.tonAddress;
      user.verifyTx = r.tx;
      user.verifiedAt = Date.now();
      saveDb();
      if (user.referredBy && db.users[user.referredBy]) {
        notifyTelegram(user.referredBy,
          '✅ *Referral verified!*\n\n' +
          displayName(user) + ' just verified their wallet — now an active friend.\n' +
          '💰 You now earn 5% commission from their mining claims.\n' +
          '👥 Active friends: ' + activeFriendsOf(user.referredBy).length);
      }
      return sendJson(res, 200, { ok: true, verified: true, tx: r.tx, state: buildState(user) });
    }
    return sendJson(res, 200, { ok: false, verified: false, code: 'VERIFY_NOT_FOUND', message: 'Transfer verifikasi belum ditemukan. Tunggu ±1 menit lalu coba lagi.', state: buildState(user) });
  }

  if (req.method === 'POST' && pathname === '/api/verify/simulate') {
    if (!DEMO_MODE) return sendJson(res, 403, { error: 'Simulasi verifikasi hanya tersedia di mode demo.', code: 'SIMULATE_DEMO_ONLY' });
    if (!user.tonAddress) return sendJson(res, 400, { error: 'Hubungkan wallet TON kamu dulu sebelum verifikasi.', code: 'CONNECT_WALLET_FIRST', state: buildState(user) });
    user.verified = true;
    user.verifiedAddress = user.tonAddress;
    user.verifyTx = 'demo-simulasi';
    user.verifiedAt = Date.now();
    saveDb();
    return sendJson(res, 200, { ok: true, verified: true, simulated: true, state: buildState(user) });
  }

  /* ---- Mint NFT ORBIT (wajib terverifikasi; 100 slot; 1 per akun) ---- */
  if (req.method === 'POST' && pathname === '/api/nft/check') {
    if (isNftHolder(user)) return sendJson(res, 200, { ok: true, owned: true, number: user.nft.number, state: buildState(user) });
    if (!user.verified) return sendJson(res, 403, { error: 'Selesaikan verifikasi wallet dulu sebelum mint NFT.', code: 'NFT_VERIFY_FIRST', state: buildState(user) });
    if (!user.tonAddress) return sendJson(res, 400, { error: 'Hubungkan wallet TON kamu dulu sebelum mint NFT.', code: 'CONNECT_WALLET_FIRST', state: buildState(user) });
    if (DEMO_MODE) return sendJson(res, 400, { error: 'Mode demo: gunakan tombol simulasi mint ya.', code: 'DEMO_USE_SIMULATE', state: buildState(user) });
    const r = await checkNftPaymentOnChain(user);
    if (r.status === 'retry') return sendJson(res, 503, { error: 'Belum bisa memeriksa jaringan TON saat ini. Coba lagi sebentar ya.', code: 'TON_CHECK_RETRY', retry: true, state: buildState(user) });
    if (r.status === 'found') {
      const a = assignNft(user, r.tx);
      saveDb();
      if (a.status === 'minted') {
        notifyNftMint(user, a.number);
        return sendJson(res, 200, { ok: true, minted: true, number: a.number, tx: r.tx, state: buildState(user) });
      }
      if (a.status === 'owned') return sendJson(res, 200, { ok: true, owned: true, number: a.number, state: buildState(user) });
      if (a.status === 'sold_out') {
        if (ADMIN_TG_ID) notifyTelegram(ADMIN_TG_ID, '⚠️ Pembayaran mint NFT masuk tapi slot sudah habis — perlu ditinjau/refund. User: ' + displayName(user) + ' (' + user.id + '), wallet: ' + user.tonAddress);
        return sendJson(res, 200, { ok: false, soldOut: true, code: 'NFT_SOLD_OUT_REVIEW', message: 'Maaf, 100 slot NFT sudah habis. Pembayaranmu tercatat dan akan ditinjau pemilik.', state: buildState(user) });
      }
      return sendJson(res, 400, { error: 'Pembayaran ini sudah pernah dipakai untuk mint.', code: 'PAYMENT_ALREADY_USED', state: buildState(user) });
    }
    const soldOut = nftMintedCount() >= CONFIG.NFT_SUPPLY;
    return sendJson(res, 200, { ok: false, soldOut, code: soldOut ? 'NFT_SOLD_OUT' : 'MINT_NOT_FOUND', message: soldOut ? 'Maaf, 100 slot NFT sudah habis.' : 'Pembayaran mint belum ditemukan. Tunggu ±1 menit lalu coba lagi.', state: buildState(user) });
  }

  if (req.method === 'POST' && pathname === '/api/nft/simulate') {
    if (!DEMO_MODE) return sendJson(res, 403, { error: 'Simulasi mint hanya tersedia di mode demo.', code: 'SIMULATE_DEMO_ONLY' });
    if (isNftHolder(user)) return sendJson(res, 200, { ok: true, owned: true, number: user.nft.number, state: buildState(user) });
    if (!user.verified) return sendJson(res, 403, { error: 'Selesaikan verifikasi wallet dulu sebelum mint NFT.', code: 'NFT_VERIFY_FIRST', state: buildState(user) });
    const a = assignNft(user, 'demo-simulasi-' + user.id);
    saveDb();
    if (a.status === 'minted') return sendJson(res, 200, { ok: true, minted: true, simulated: true, number: a.number, state: buildState(user) });
    if (a.status === 'sold_out') return sendJson(res, 200, { ok: false, soldOut: true, code: 'NFT_SOLD_OUT', message: 'Maaf, 100 slot NFT sudah habis.', state: buildState(user) });
    return sendJson(res, 400, { error: 'Mint gagal.', code: 'MINT_FAILED', state: buildState(user) });
  }

  /* ---- Cek link channel/bot: bot sudah admin? (auto-verify) ---- */
  if (req.method === 'POST' && pathname === '/api/missions/check-channel') {
    const body = await readBody(req);
    const link = String((body && body.link) || '').trim().slice(0, 500);
    if (!link) return sendJson(res, 400, { error: 'Link wajib diisi.', code: 'LINK_REQUIRED', state: buildState(user) });
    const det = await detectChannelMission(link);
    return sendJson(res, 200, { ok: true, botUsername: botUsername(), ...det });
  }

  /* ---- Promosi misi berbayar (0,2 GRAM, approve pemilik) ---- */
  if (req.method === 'POST' && pathname === '/api/promo/submit') {
    const body = await readBody(req);
    const title = String((body && body.title) || '').trim().slice(0, 80);
    const link = String((body && body.link) || '').trim().slice(0, 500);
    const desc = String((body && body.desc) || '').trim().slice(0, 300);
    if (!title) return sendJson(res, 400, { error: 'Judul promosi wajib diisi.', code: 'PROMO_TITLE_REQUIRED', state: buildState(user) });
    if (!PROMO_LINK_RE.test(link)) {
      return sendJson(res, 400, { error: 'Link harus URL channel/bot Telegram (https://t.me/…).', code: 'PROMO_LINK_INVALID', state: buildState(user) });
    }
    if (!db.promoRequests) db.promoRequests = [];
    const activeReq = db.promoRequests.find(r => String(r.userId) === String(user.id) &&
      (r.status === 'awaiting_payment' || r.status === 'pending'));
    if (activeReq) {
      return sendJson(res, 400, { error: 'Kamu masih punya pengajuan promosi yang berjalan. Tunggu sampai selesai dulu ya.', code: 'PROMO_ACTIVE_EXISTS', state: buildState(user) });
    }
    const det = await detectChannelMission(link);
    const request = {
      id: 'pr_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      userId: user.id, username: user.username || '', firstName: user.firstName || '',
      title, link, desc,
      channelId: det.channelId, channelUsername: det.channelUsername,
      channelTitle: det.channelTitle, botIsAdmin: det.botIsAdmin,
      autoVerify: det.autoVerify, verifyKind: det.verifyKind, botStatus: det.botStatus,
      comment: 'ORBIT Promo Mission #' + user.id + '-' + Date.now().toString(36),
      status: 'awaiting_payment', tx: null, missionId: null, reward: null,
      createdAt: Date.now(), paidAt: null, decidedAt: null,
    };
    db.promoRequests.push(request);
    saveDb();
    return sendJson(res, 200, { ok: true, request: promoRequestView(request), state: buildState(user) });
  }

  if (req.method === 'POST' && pathname === '/api/promo/check') {
    const request = (db.promoRequests || []).find(r => String(r.userId) === String(user.id) && r.status === 'awaiting_payment');
    if (!request) {
      const mine = myPromoRequest(user);
      if (mine && mine.status === 'pending') return sendJson(res, 200, { ok: true, pending: true, request: mine, state: buildState(user) });
      return sendJson(res, 400, { error: 'Tidak ada pengajuan promosi yang menunggu pembayaran.', code: 'PROMO_NO_PENDING', state: buildState(user) });
    }
    if (!user.tonAddress) return sendJson(res, 400, { error: 'Hubungkan wallet TON kamu dulu sebelum membayar promosi.', code: 'CONNECT_WALLET_FIRST', state: buildState(user) });
    if (DEMO_MODE) return sendJson(res, 400, { error: 'Mode demo: gunakan tombol simulasi pembayaran ya.', code: 'DEMO_USE_SIMULATE', state: buildState(user) });
    const r = await checkPromoPaymentOnChain(user, request);
    if (r.status === 'retry') return sendJson(res, 503, { error: 'Belum bisa memeriksa jaringan TON saat ini. Coba lagi sebentar ya.', code: 'TON_CHECK_RETRY', retry: true, state: buildState(user) });
    if (r.status === 'found') {
      if (r.tx && db.promoRequests.some(x => x.id !== request.id && x.tx === r.tx)) {
        return sendJson(res, 400, { error: 'Pembayaran ini sudah pernah dipakai.', code: 'PAYMENT_ALREADY_USED', state: buildState(user) });
      }
      request.status = 'pending';
      request.tx = r.tx;
      request.paidAt = Date.now();
      saveDb();
      notifyPromoRequest(user, request);
      return sendJson(res, 200, { ok: true, pending: true, request: promoRequestView(request), state: buildState(user) });
    }
    return sendJson(res, 200, { ok: false, code: 'PROMO_NOT_FOUND', message: 'Pembayaran promosi belum ditemukan. Tunggu ±1 menit lalu coba lagi.', state: buildState(user) });
  }

  if (req.method === 'POST' && pathname === '/api/promo/simulate') {
    if (!DEMO_MODE) return sendJson(res, 403, { error: 'Simulasi pembayaran hanya tersedia di mode demo.', code: 'SIMULATE_DEMO_ONLY' });
    const request = (db.promoRequests || []).find(r => String(r.userId) === String(user.id) && r.status === 'awaiting_payment');
    if (!request) return sendJson(res, 400, { error: 'Tidak ada pengajuan promosi yang menunggu pembayaran.', code: 'PROMO_NO_PENDING', state: buildState(user) });
    request.status = 'pending';
    request.tx = 'demo-simulasi-' + request.id;
    request.paidAt = Date.now();
    saveDb();
    notifyPromoRequest(user, request);
    return sendJson(res, 200, { ok: true, pending: true, simulated: true, request: promoRequestView(request), state: buildState(user) });
  }

  /* ---- Mining (wajib terverifikasi) ---- */
  if (req.method === 'POST' && pathname === '/api/mining/start') {
    if (!user.verified) {
      return sendJson(res, 403, { error: 'Akun belum terverifikasi. Hubungkan wallet TON lalu selesaikan verifikasi dulu ya — baru mining bisa dimulai.', code: 'NOT_VERIFIED_MINING', state: buildState(user) });
    }
    if (user.miningStartedAt) return sendJson(res, 400, { error: 'Mining sudah berjalan.', code: 'MINING_ALREADY_RUNNING', state: buildState(user) });
    user.miningStartedAt = Date.now();
    saveDb();
    return sendJson(res, 200, { ok: true, state: buildState(user) });
  }

  if (req.method === 'POST' && pathname === '/api/mining/claim') {
    const now = Date.now();
    const amount = accrued(user, now);
    if (!user.miningStartedAt || amount <= 0) {
      return sendJson(res, 400, { error: 'Belum ada hasil mining untuk diklaim.', code: 'NOTHING_TO_CLAIM', state: buildState(user) });
    }
    const credited = round4(amount);
    user.balance += credited;
    user.totalMined += credited;
    addLedger(user.id, 'mining', credited, 'Klaim hasil mining', 'mining');
    user.miningStartedAt = amount >= effCap(user) ? null : now;
    // Komisi 5% untuk pengundang, dari klaim teman yang TERVERIFIKASI.
    if (user.verified && user.referredBy) {
      const inviter = db.users[user.referredBy];
      if (inviter && !inviter.banned) {
        ensureUserDefaults(inviter);
        const comm = round4(credited * CONFIG.COMMISSION_RATE);
        if (comm > 0) {
          inviter.balance += comm;
          inviter.commissionEarnings += comm;
          addLedger(inviter.id, 'komisi', comm, 'Komisi 5% dari klaim ' + (user.firstName || user.username || ('ID ' + user.id)), 'commission', { name: user.firstName || user.username || ('ID ' + user.id) });
        }
      }
    }
    saveDb();
    return sendJson(res, 200, { ok: true, claimed: credited, state: buildState(user) });
  }

  /* ---- Streak harian (perjalanan 30 hari) ---- */
  if (req.method === 'POST' && pathname === '/api/streak/claim') {
    const now = Date.now();
    const info = streakNext(user, now);
    if (info.claimedToday) {
      return sendJson(res, 400, { error: 'Hadiah streak hari ini sudah diklaim. Besok lagi ya!', code: 'STREAK_ALREADY_CLAIMED', state: buildState(user) });
    }
    const reward = round4(CONFIG.STREAK_REWARDS[info.nextDay - 1] * bonusMult(user));
    user.streakDay = info.nextDay;
    user.lastStreakDate = jakartaDate(now);
    user.balance += reward;
    addLedger(user.id, 'streak', reward, 'Hadiah streak hari ke-' + info.nextDay, 'streak', { day: info.nextDay });
    saveDb();
    return sendJson(res, 200, { ok: true, reward, day: info.nextDay, state: buildState(user) });
  }

  /* ---- Iklan berhadiah Adsgram: klaim reward setelah iklan selesai ----
     User banned sudah tertahan gerbang banned di atas. */
  if (req.method === 'POST' && pathname === '/api/ads/claim') {
    const body = await readBody(req);
    const simulated = !!(body && body.simulated);
    if (simulated && !DEMO_MODE) {
      return sendJson(res, 400, { error: 'Simulasi iklan hanya tersedia di mode demo.', code: 'ADS_SIMULATE_DEMO_ONLY', state: buildState(user) });
    }
    if (!simulated && !adsBlockId()) {
      return sendJson(res, 400, { error: 'Iklan belum dikonfigurasi pemilik.', code: 'ADS_NOT_CONFIGURED', state: buildState(user) });
    }
    const now = Date.now();
    user.adClaims = adsClaimsInWindow(user, now); // pangkas klaim di luar jendela 24 jam
    if (user.adClaims.length >= CONFIG.AD_LIMIT) {
      return sendJson(res, 400, {
        error: 'Batas iklan hari ini sudah habis (' + CONFIG.AD_LIMIT + '/24 jam). Coba lagi nanti ya.',
        code: 'ADS_LIMIT_REACHED', params: { limit: CONFIG.AD_LIMIT }, state: buildState(user),
      });
    }
    const lastClaim = user.adClaims.length ? user.adClaims[user.adClaims.length - 1] : 0;
    const waitMs = lastClaim + CONFIG.AD_MIN_INTERVAL_MS - now;
    if (lastClaim && waitMs > 0) {
      return sendJson(res, 400, {
        error: 'Tunggu sebentar sebelum iklan berikutnya ya.',
        code: 'ADS_TOO_FAST', params: { s: Math.ceil(waitMs / 1000) }, state: buildState(user),
      });
    }
    const reward = CONFIG.AD_REWARD;
    user.adClaims.push(now);
    user.balance = round4(user.balance + reward);
    if (!db.settings) db.settings = { adsgramBlockId: '', adsTotalClaims: 0 };
    db.settings.adsTotalClaims = (db.settings.adsTotalClaims || 0) + 1;
    addLedger(user.id, 'ads', reward, 'Hadiah nonton iklan', 'ads');
    saveDb();
    return sendJson(res, 200, { ok: true, reward, state: buildState(user) });
  }

  /* ---- Misi ---- */
  if (req.method === 'POST' && pathname === '/api/tasks/claim') {
    const body = await readBody(req);
    const taskId = body && body.taskId;
    // Misi kustom buatan pemilik: aktif, sekali per user, kredit atomik
    // (user banned sudah tertahan gerbang banned di atas).
    const custom = (db.customMissions || []).find(m => m.id === taskId);
    if (custom) {
      if (custom.active === false) return sendJson(res, 400, { error: 'Misi ini sudah tidak aktif.', code: 'MISSION_INACTIVE', state: buildState(user) });
      if (!user.customClaimed) user.customClaimed = {};
      if (user.customClaimed[custom.id]) return sendJson(res, 400, { error: 'Misi ini sudah diklaim.', code: 'MISSION_ALREADY_CLAIMED', state: buildState(user) });
      // Misi channel auto-verify: join dicek server (auto-approve).
      // Bot kehilangan admin / Bot API gagal -> fallback honor-system.
      const joinCheck = await verifyMissionJoin(custom, user);
      if (!joinCheck.ok) {
        return sendJson(res, 400, {
          error: 'Kamu belum bergabung di channel misi ini. Gabung dulu, lalu klaim lagi.',
          code: 'NOT_MISSION_CHANNEL_MEMBER', state: buildState(user),
        });
      }
      if (custom.verifyKind === 'xpost') {
        const xv = await verifyXPost(user, body && body.proofUrl);
        if (!xv.ok) return sendJson(res, 400, { error: xv.error, code: xv.code || 'X_POST_NOT_VERIFIED', state: buildState(user) });
        if (!db.xPostClaims) db.xPostClaims = {};
        db.xPostClaims[xv.statusId] = { userId: user.id, missionId: custom.id, author: xv.author, at: Date.now() };
      }
      const reward = round4(custom.reward * bonusMult(user));
      user.customClaimed[custom.id] = Date.now();
      custom.claimCount = (custom.claimCount || 0) + 1;
      user.balance = round4(user.balance + reward);
      addLedger(user.id, 'misi', reward, 'Misi: ' + custom.title, 'mission_custom', { title: custom.title });
      saveDb();
      return sendJson(res, 200, { ok: true, reward, state: buildState(user) });
    }
    const mission = CONFIG.MISSIONS.find(m => m.id === taskId);
    if (!mission) return sendJson(res, 404, { error: 'Misi tidak ditemukan.', code: 'MISSION_NOT_FOUND' });
    if (user.tasksClaimed[mission.id]) return sendJson(res, 400, { error: 'Misi ini sudah diklaim.', code: 'MISSION_ALREADY_CLAIMED', state: buildState(user) });
    const ms = missionState(user, mission);
    if (!ms.canClaim) return sendJson(res, 400, { error: 'Syarat misi belum terpenuhi.', code: 'MISSION_REQUIREMENT_NOT_MET', state: buildState(user) });
    if (mission.id === 'join_channel') {
      if (!CHANNEL_ID) return sendJson(res, 400, { error: 'Misi channel belum dikonfigurasi.', code: 'CHANNEL_NOT_CONFIGURED', state: buildState(user) });
      const member = await checkChannelMembership(user.id);
      if (member === null) return sendJson(res, 503, { error: 'Pemeriksaan keanggotaan channel gagal. Coba lagi nanti.', code: 'CHANNEL_CHECK_FAILED', state: buildState(user) });
      if (!member) return sendJson(res, 400, { error: 'Kamu belum bergabung di channel Telegram ORBIT. Gabung dulu, lalu klaim lagi.', code: 'NOT_CHANNEL_MEMBER', state: buildState(user) });
    }
    const reward = round4(mission.reward * bonusMult(user));
    user.tasksClaimed[mission.id] = Date.now();
    user.balance += reward;
    addLedger(user.id, 'misi', reward, 'Misi: ' + mission.title, 'mission', { mission: mission.id });
    saveDb();
    return sendJson(res, 200, { ok: true, reward, state: buildState(user) });
  }

  /* ---- Upgrade stasiun ---- */
  if (req.method === 'POST' && pathname === '/api/upgrades/buy') {
    const body = await readBody(req);
    const type = body && body.type;
    const def = CONFIG.UPGRADES[type];
    if (!def) return sendJson(res, 400, { error: 'Jenis upgrade tidak dikenal.', code: 'UPGRADE_UNKNOWN', state: buildState(user) });
    const level = user.upgrades[type];
    if (level >= def.max) return sendJson(res, 400, { error: def.name + ' sudah level maksimal.', code: 'UPGRADE_MAX_LEVEL', params: { upgrade: type }, state: buildState(user) });
    const cost = CONFIG.upgradeCost(level + 1);
    if (user.balance < cost) {
      return sendJson(res, 400, { error: 'Saldo tidak cukup. Upgrade ' + def.name + ' ke level ' + (level + 1) + ' butuh ' + cost + ' $ORB.', code: 'INSUFFICIENT_BALANCE_UPGRADE', params: { upgrade: type, level: level + 1, cost }, state: buildState(user) });
    }
    user.balance = round4(user.balance - cost);
    user.upgrades[type] = level + 1;
    addLedger(user.id, 'upgrade', -cost, 'Upgrade ' + def.name + ' ke level ' + (level + 1), 'upgrade', { upgrade: type, level: level + 1 });
    saveDb();
    return sendJson(res, 200, { ok: true, type, newLevel: level + 1, cost, state: buildState(user) });
  }

  /* ---- Peti Alat ---- */
  if (req.method === 'POST' && pathname === '/api/crates/buy') {
    if (user.balance < CONFIG.CRATE_COST) {
      return sendJson(res, 400, { error: 'Saldo tidak cukup. Peti Alat berharga ' + CONFIG.CRATE_COST + ' $ORB.', code: 'INSUFFICIENT_BALANCE_CRATE', params: { cost: CONFIG.CRATE_COST }, state: buildState(user) });
    }
    user.balance = round4(user.balance - CONFIG.CRATE_COST);
    const itemId = CONFIG.CRATE_ITEMS[crypto.randomInt(CONFIG.CRATE_ITEMS.length)];
    user.inventory[itemId] = (user.inventory[itemId] || 0) + 1;
    addLedger(user.id, 'peti', -CONFIG.CRATE_COST, 'Buka Peti Alat: dapat ' + CONFIG.EQUIPMENT[itemId].name, 'crate', { item: itemId });
    saveDb();
    return sendJson(res, 200, { ok: true, item: { id: itemId, ...CONFIG.EQUIPMENT[itemId] }, state: buildState(user) });
  }

  /* ---- Withdraw (request — dibayar manual oleh pemilik) ---- */
  if (req.method === 'POST' && pathname === '/api/withdraw') {
    const body = await readBody(req);
    const amount = round4(Number(body && body.amount));
    if (!user.verified) return sendJson(res, 403, { error: 'Akun belum terverifikasi. Selesaikan verifikasi wallet dulu ya.', code: 'NOT_VERIFIED_WITHDRAW', state: buildState(user) });
    if (!user.tonAddress) return sendJson(res, 400, { error: 'Simpan alamat wallet TON dulu sebelum menarik.', code: 'CONNECT_WALLET_FIRST', state: buildState(user) });
    if (!isFinite(amount) || amount <= 0) return sendJson(res, 400, { error: 'Jumlah penarikan tidak valid.', code: 'WITHDRAW_AMOUNT_INVALID', state: buildState(user) });
    const lastPayout = db.payouts.filter(p => String(p.userId) === String(user.id)).sort((a,b)=>b.createdAt-a.createdAt)[0];
    if (lastPayout && Date.now() < lastPayout.createdAt + CONFIG.WITHDRAW_COOLDOWN_MS) {
      const remainMs = lastPayout.createdAt + CONFIG.WITHDRAW_COOLDOWN_MS - Date.now();
      return sendJson(res, 400, { error: 'Penarikan berikutnya bisa dilakukan setelah jeda 48 jam.', code: 'WITHDRAW_COOLDOWN', params: { hours: Math.ceil(remainMs/3600000) }, state: buildState(user) });
    }
    const terms = withdrawTerms(user);
    if (amount < terms.minWithdraw) return sendJson(res, 400, { error: 'Minimal penarikan ' + terms.minWithdraw + ' $ORB.', code: 'WITHDRAW_BELOW_MIN', params: { min: terms.minWithdraw }, state: buildState(user) });
    if (amount > user.balance) return sendJson(res, 400, { error: 'Saldo tidak cukup untuk penarikan ini.', code: 'INSUFFICIENT_BALANCE_WITHDRAW', state: buildState(user) });
    // Syarat hold: saldo on-chain $ORB di wallet terverifikasi >= 25% jumlah penarikan.
    await refreshOnchain(user);
    const onchainHold = round4((user.onchain && user.onchain.gomining) || 0);
    const holdRequired = round4(amount * CONFIG.WITHDRAW_HOLD_RATE);
    if (onchainHold < holdRequired) {
      return sendJson(res, 400, { error: 'Hold on-chain belum cukup: penarikan ' + amount + ' $ORB wajib hold minimal ' + holdRequired + ' $ORB on-chain (25%) di wallet kamu. Hold kamu saat ini ' + onchainHold + ' $ORB.', code: 'INSUFFICIENT_HOLD', params: { amount, required: holdRequired, hold: onchainHold }, state: buildState(user) });
    }
    const fee = round4(amount * terms.feeRate);
    const net = round4(amount - fee);
    user.balance = round4(user.balance - amount);
    const payout = {
      id: 'po_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      userId: user.id, username: user.username,
      amount, fee, net, feeRate: terms.feeRate, nftHolder: terms.nftHolder, holdRequired, onchainHold, tonAddress: user.tonAddress,
      status: 'pending', createdAt: Date.now(), paidAt: null,
    };
    db.payouts.push(payout);
    addLedger(user.id, 'withdraw', -amount, 'Penarikan ke wallet TON (fee ' + (terms.feeRate * 100) + '%: ' + fee + ' $ORB, diterima ' + net + ' $ORB; menunggu dibayar pemilik)', 'withdraw', { pct: Math.round(terms.feeRate * 1000) / 10, fee, net });
    saveDb();
    if (ADMIN_TG_ID) {
      const who = user.username ? '@' + user.username : (user.firstName || 'User');
      notifyTelegram(ADMIN_TG_ID,
        '💸 Withdrawal request baru!\n' +
        'User: ' + who + ' (' + user.id + ')\n' +
        'Kotor: ' + amount + ' $ORB • Fee ' + (terms.feeRate * 100) + '%: ' + fee + ' $ORB • Bersih dibayar: ' + net + ' $ORB' + (terms.nftHolder ? ' (holder NFT #' + user.nft.number + ')' : '') + '\n' +
        'Hold on-chain: ' + onchainHold + ' $ORB (syarat 25%: ' + holdRequired + ' $ORB)\n' +
        'Wallet: ' + user.tonAddress + '\n' +
        'Bayar manual ' + net + ' $ORB dari wallet payout, lalu tandai lunas di Panel Owner dalam aplikasi.');
    }
    return sendJson(res, 200, { ok: true, payout: payoutPublic(payout), state: buildState(user) });
  }

  if (req.method === 'GET' && pathname === '/api/friends') {
    const crew = referralsOf(user.id)
      .sort((a, b) => b.balance - a.balance)
      .map(u => {
        ensureUserDefaults(u);
        const pu = publicUser(u, user.id);
        pu.verified = !!u.verified;
        pu.level = holdingsLevel(u).level;
        pu.league = holdingsLevel(u).league;
        return pu;
      });
    return sendJson(res, 200, {
      friends: crew,
      referralsCount: crew.length,
      activeFriends: crew.filter(f => f.verified).length,
      commissionEarnings: round4(user.commissionEarnings),
      commissions: ledgerOf(user.id, 'komisi', 20),
      inviteLink: inviteLinkFor(user),
    });
  }

  if (req.method === 'GET' && pathname === '/api/leaderboard') {
    const sorted = Object.values(db.users).sort((a, b) => b.balance - a.balance);
    const rank = sorted.findIndex(u => u.id === user.id) + 1;
    return sendJson(res, 200, {
      top: sorted.slice(0, 50).map(u => publicUser(u, user.id)),
      myRank: rank, myBalance: round4(user.balance), totalUsers: sorted.length,
    });
  }

  /* ---- Admin (hanya ADMIN_TG_ID) ---- */
  if (req.method === 'GET' && pathname === '/api/admin/users') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const users = Object.values(db.users)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map(u => {
        ensureUserDefaults(u);
        const lvl = holdingsLevel(u);
        return {
          id: u.id, username: u.username, firstName: u.firstName,
          joinedAt: u.joinedAt, balance: round4(u.balance), totalMined: round4(u.totalMined),
          referrals: referralsOf(u.id).length, commissionEarnings: round4(u.commissionEarnings),
          tonAddress: u.tonAddress || '', verified: !!u.verified, banned: !!u.banned, banReason: u.banned ? (u.banReason || '') : '', bannedAt: u.banned ? u.bannedAt : null, nftNumber: isNftHolder(u) ? u.nft.number : null,
          level: lvl.level, league: lvl.league, onchainOrb: lvl.balance,
          upgrades: u.upgrades, equipCount: Object.values(u.inventory).reduce((s, n) => s + n, 0),
          streakDay: u.streakDay, lastActiveAt: u.lastActiveAt, lang: normLang(u.lang),
        };
      });
    const pending = db.payouts.filter(p => p.status === 'pending');
    const totals = {
      users: users.length,
      verifiedUsers: users.filter(u => u.verified).length,
      totalBalance: round4(users.reduce((s, u) => s + u.balance, 0)),
      totalMined: round4(users.reduce((s, u) => s + u.totalMined, 0)),
      usersWithWallet: users.filter(u => u.tonAddress).length,
      pendingPayouts: pending.length,
      pendingPayoutAmount: round4(pending.reduce((s, p) => s + p.amount, 0)),
      ledgerEntries: db.ledger.length,
      totalCommissions: round4(db.ledger.filter(e => e.type === 'komisi').reduce((s, e) => s + e.amount, 0)),
      nftMinted: nftMintedCount(), nftSupply: CONFIG.NFT_SUPPLY, nftReview: db.nftReview.length,
    };
    const nftHolders = db.nftMints.slice().sort((a, b) => a.number - b.number).map(m => {
      const hu = db.users[m.userId];
      return { number: m.number, userId: m.userId, username: hu ? hu.username : m.username || '', firstName: hu ? hu.firstName : '', tonAddress: m.tonAddress || '', mintedAt: m.mintedAt, tx: m.tx || null };
    });
    return sendJson(res, 200, { users, totals, nftHolders, nftReview: db.nftReview, customMissions: (db.customMissions || []).slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map(adminMissionView), promoRequests: (db.promoRequests || []).slice().sort((a, b) => b.createdAt - a.createdAt).map(promoRequestView), payouts: db.payouts.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 100).map(payoutPublic), ads: adsStats(), announce: { recipients: announceRecipientInfo(), sendingId: announceSendingId, recent: (db.announcements || []).slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 5).map(announcementView) } });
  }

  if (req.method === 'GET' && pathname === '/api/admin/payouts') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const list = db.payouts.slice().sort((a, b) => b.createdAt - a.createdAt).map(payoutPublic);
    return sendJson(res, 200, { payouts: list, pending: list.filter(p => p.status === 'pending') });
  }

  const paidMatch = pathname.match(/^\/api\/admin\/payouts\/([^/]+)\/paid$/);
  if (req.method === 'POST' && paidMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const payout = db.payouts.find(p => p.id === paidMatch[1]);
    if (!payout) return sendJson(res, 404, { error: 'Payout tidak ditemukan.' });
    if (payout.status === 'paid') return sendJson(res, 400, { error: 'Payout ini sudah ditandai lunas.' });
    payout.status = 'paid';
    payout.paidAt = Date.now();
    saveDb();
    return sendJson(res, 200, { ok: true, payout: payoutPublic(payout) });
  }

  const resetMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/reset-verification$/);
  if (req.method === 'POST' && resetMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const target = db.users[decodeURIComponent(resetMatch[1])];
    if (!target) return sendJson(res, 404, { error: 'User tidak ditemukan.' });
    target.verified = false;
    target.verifiedAt = null;
    target.verifyTx = null;
    target.verifiedAddress = '';
    target.tonAddress = '';
    target.onchain = { gomining: 0, gram: null, fetchedAt: 0 };
    saveDb();
    return sendJson(res, 200, { ok: true, id: target.id });
  }

  const banMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/ban$/);
  if (req.method === 'POST' && banMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const target = db.users[decodeURIComponent(banMatch[1])];
    if (!target) return sendJson(res, 404, { error: 'User tidak ditemukan.' });
    if (ADMIN_TG_ID && String(target.id) === String(ADMIN_TG_ID)) {
      return sendJson(res, 400, { error: 'Akun pemilik tidak bisa diblokir.' });
    }
    const body = await readBody(req);
    target.banned = !!(body && body.banned);
    target.bannedAt = target.banned ? Date.now() : null;
    target.banReason = target.banned ? String((body && body.reason) || '').trim().slice(0, 200) : '';
    saveDb();
    return sendJson(res, 200, { ok: true, id: target.id, banned: target.banned, banReason: target.banReason });
  }

  /* ---- Kelola misi kustom (Panel Owner → Manage Missions) ---- */
  /* ---- Pengaturan Adsgram (Panel Owner): Block ID + statistik iklan ---- */
  if (req.method === 'GET' && pathname === '/api/admin/ads') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return sendJson(res, 200, { ads: adsStats() });
  }

  if (req.method === 'POST' && pathname === '/api/admin/ads') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const blockId = String((body && body.blockId) || '').trim().slice(0, 64);
    // Format Block ID Adsgram: Reward = angka, Interstitial = int-xxx,
    // Task = task-xxx. Kosong = nonaktifkan iklan (Coming soon).
    if (blockId && !/^[A-Za-z0-9_-]+$/.test(blockId)) {
      return sendJson(res, 400, { error: 'Format Block ID tidak valid (hanya huruf, angka, - dan _).' });
    }
    if (!db.settings) db.settings = { adsgramBlockId: '', adsTotalClaims: 0 };
    db.settings.adsgramBlockId = blockId;
    saveDb();
    return sendJson(res, 200, { ok: true, ads: adsStats() });
  }

  /* ---- Kirim saldo ORB ke user (Panel Owner, bebas jumlah) ---- */
  if (req.method === 'POST' && pathname === '/api/admin/send-balance') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const target = String((body && body.target) || '').trim().replace(/^@/, '');
    const amount = round4(Number(body && body.amount));
    const note = String((body && body.note) || '').trim().slice(0, 200);
    if (!target) return sendJson(res, 400, { error: 'Isi username atau ID user tujuan.' });
    if (!isFinite(amount) || amount === 0) return sendJson(res, 400, { error: 'Jumlah ORB tidak valid.' });
    const user = db.users[target] || Object.values(db.users).find(u => u.username && u.username.toLowerCase() === target.toLowerCase());
    if (!user) return sendJson(res, 404, { error: 'User tidak ditemukan: ' + target });
    ensureUserDefaults(user);
    if (user.balance + amount < 0) return sendJson(res, 400, { error: 'Saldo user tidak cukup untuk dikurangi sebesar itu. Saldo sekarang: ' + round4(user.balance) + ' ORB.' });
    user.balance = round4(user.balance + amount);
    addLedger(user.id, 'owner_send', amount, note || 'Sent by owner');
    saveDb();
    const amtTxt = Math.abs(amount).toLocaleString('en-US');
    const dm = normLang(user.lang) === 'id'
      ? (amount > 0 ? '🎁 Kamu menerima *' + amtTxt + ' $ORB* dari owner ORBIT!' : 'ℹ️ Saldo ORBIT kamu disesuaikan owner sebesar *-' + amtTxt + ' $ORB*.') + (note ? '\nCatatan: ' + note : '') + '\nSaldo sekarang: *' + user.balance.toLocaleString('en-US') + ' $ORB*'
      : (amount > 0 ? '🎁 You received *' + amtTxt + ' $ORB* from the ORBIT owner!' : 'ℹ️ Your ORBIT balance was adjusted by the owner by *-' + amtTxt + ' $ORB*.') + (note ? '\nNote: ' + note : '') + '\nNew balance: *' + user.balance.toLocaleString('en-US') + ' $ORB*';
    notifyTelegram(user.id, dm);
    return sendJson(res, 200, { ok: true, userId: user.id, username: user.username || '', amount, balance: user.balance });
  }

  if (req.method === 'GET' && pathname === '/api/admin/missions') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return sendJson(res, 200, { missions: (db.customMissions || []).slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map(adminMissionView) });
  }

  if (req.method === 'POST' && pathname === '/api/admin/missions') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const parsed = parseMissionInput(body, false);
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });
    if (!db.customMissions) db.customMissions = [];
    const det = parsed.fields.link ? await detectChannelMission(parsed.fields.link)
      : { channelId: null, channelUsername: null, channelTitle: null, botIsAdmin: false, autoVerify: false, verifyKind: 'honor', botStatus: null };
    const mission = {
      id: 'cm_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      ...parsed.fields,
      channelId: det.channelId, channelUsername: det.channelUsername,
      channelTitle: det.channelTitle, botIsAdmin: det.botIsAdmin,
      autoVerify: det.autoVerify, verifyKind: det.verifyKind, botStatus: det.botStatus,
      active: parsed.fields.active !== false,
      claimCount: 0,
      createdAt: Date.now(),
    };
    db.customMissions.push(mission);
    saveDb();
    return sendJson(res, 200, { ok: true, mission: adminMissionView(mission) });
  }

  const missionMatch = pathname.match(/^\/api\/admin\/missions\/([^/]+)$/);
  if (missionMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const idx = (db.customMissions || []).findIndex(m => m.id === decodeURIComponent(missionMatch[1]));
    if (idx < 0) return sendJson(res, 404, { error: 'Misi tidak ditemukan.', code: 'MISSION_NOT_FOUND' });
    if (req.method === 'DELETE') {
      const removed = db.customMissions.splice(idx, 1)[0];
      saveDb();
      return sendJson(res, 200, { ok: true, id: removed.id });
    }
    const body = await readBody(req);
    const parsed = parseMissionInput(body, true);
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });
    const target = db.customMissions[idx];
    const linkChanged = parsed.fields.link !== undefined && parsed.fields.link !== (target.link || '');
    Object.assign(target, parsed.fields);
    if (linkChanged || (body && body.recheck)) {
      const det = target.link ? await detectChannelMission(target.link)
        : { channelId: null, channelUsername: null, channelTitle: null, botIsAdmin: false, autoVerify: false, verifyKind: 'honor', botStatus: null };
      target.channelId = det.channelId; target.channelUsername = det.channelUsername;
      target.channelTitle = det.channelTitle; target.botIsAdmin = det.botIsAdmin;
      target.autoVerify = det.autoVerify; target.verifyKind = det.verifyKind;
      target.botStatus = det.botStatus;
    }
    saveDb();
    return sendJson(res, 200, { ok: true, mission: adminMissionView(target) });
  }

  /* ---- Promo Requests (Panel Owner): approve jadi misi kustom aktif ---- */
  if (req.method === 'GET' && pathname === '/api/admin/promo-requests') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return sendJson(res, 200, { requests: (db.promoRequests || []).slice().sort((a, b) => b.createdAt - a.createdAt).map(promoRequestView) });
  }

  const promoMatch = pathname.match(/^\/api\/admin\/promo-requests\/([^/]+)\/(approve|reject)$/);
  if (req.method === 'POST' && promoMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const request = (db.promoRequests || []).find(r => r.id === decodeURIComponent(promoMatch[1]));
    if (!request) return sendJson(res, 404, { error: 'Pengajuan promosi tidak ditemukan.' });
    if (request.status !== 'pending') {
      return sendJson(res, 400, { error: 'Pengajuan ini sudah diputuskan (' + request.status + ').' });
    }
    const body = await readBody(req);
    if (promoMatch[2] === 'reject') {
      request.status = 'rejected';
      request.decidedAt = Date.now();
      saveDb();
      notifyTelegram(request.userId,
        '📣 *Promo misi ditolak*\n\nPengajuan "' + String(request.title).replace(/[*_`[\]]/g, '') + '" belum bisa kami tayangkan. Hubungi channel resmi ORBIT untuk info lebih lanjut.');
      return sendJson(res, 200, { ok: true, request: promoRequestView(request) });
    }
    const reward = CONFIG.PROMO_REWARD; // reward tetap 200 ORB untuk pengklaim misi promosi
    if (!db.customMissions) db.customMissions = [];
    // Deteksi ulang saat approve: pengaju mungkin baru menambahkan bot
    // sebagai admin setelah submit. Gagal cek -> pakai status tersimpan.
    const det = await detectChannelMission(request.link);
    const useDet = det.channelId || det.verifyKind === 'bot' ? det : {
      channelId: request.channelId || null, channelUsername: request.channelUsername || null,
      channelTitle: request.channelTitle || null, botIsAdmin: !!request.botIsAdmin,
      autoVerify: !!request.autoVerify, verifyKind: request.verifyKind || 'honor',
      botStatus: request.botStatus || null,
    };
    const mission = {
      id: 'cm_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      title: request.title, desc: request.desc || '', reward,
      link: request.link, buttonLabel: '', active: true, claimCount: 0,
      channelId: useDet.channelId, channelUsername: useDet.channelUsername,
      channelTitle: useDet.channelTitle, botIsAdmin: useDet.botIsAdmin,
      autoVerify: useDet.autoVerify, verifyKind: useDet.verifyKind, botStatus: useDet.botStatus,
      createdAt: Date.now(), promoRequestId: request.id, promotedBy: request.userId,
    };
    request.channelId = useDet.channelId; request.botIsAdmin = useDet.botIsAdmin;
    request.autoVerify = useDet.autoVerify; request.verifyKind = useDet.verifyKind;
    request.botStatus = useDet.botStatus;
    db.customMissions.push(mission);
    request.status = 'approved';
    request.missionId = mission.id;
    request.reward = reward;
    request.decidedAt = Date.now();
    saveDb();
    notifyTelegram(request.userId,
      '📣 *Promo misi kamu tayang!*\n\n"' + String(request.title).replace(/[*_`[\]]/g, '') + '" sekarang tampil sebagai misi di ORBIT dengan reward ' + reward + ' $ORB. Terima kasih!');
    return sendJson(res, 200, { ok: true, request: promoRequestView(request), mission: adminMissionView(mission) });
  }

  /* ---- Announcement broadcast (Panel Owner) ---- */
  if (req.method === 'POST' && pathname === '/api/admin/announce/preview') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const parsed = parseAnnouncementInput(body);
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });
    const { translations, failedLangs } = await buildTranslations(parsed.text, parsed.sourceLang, null);
    return sendJson(res, 200, {
      ok: true, sourceLang: parsed.sourceLang, translations, failedLangs,
      recipients: announceRecipientInfo(),
    });
  }

  if (req.method === 'POST' && pathname === '/api/admin/announce') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const parsed = parseAnnouncementInput(body);
    if (parsed.error) return sendJson(res, 400, { error: parsed.error });
    const clientId = typeof body.clientId === 'string' ? body.clientId.slice(0, 64) : '';
    if (clientId) {
      const existing = (db.announcements || []).find(a => a.clientId === clientId);
      if (existing) return sendJson(res, 200, { ok: true, duplicate: true, announcement: announcementView(existing) });
    }
    if (announceSendingId) {
      return sendJson(res, 409, { error: 'Announcement lain masih dikirim. Tunggu selesai dulu ya.' });
    }
    const edited = (body.translations && typeof body.translations === 'object') ? body.translations : null;
    const built = await buildTranslations(parsed.text, parsed.sourceLang, edited);
    const translations = built.translations;
    const failedLangs = [...new Set([...(Array.isArray(body.failedLangs) ? body.failedLangs.filter(l => SUPPORTED_LANGS.includes(l)) : []), ...built.failedLangs])];
    const ann = {
      id: 'ann_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
      clientId: clientId || null,
      text: parsed.text, sourceLang: parsed.sourceLang, linkUrl: parsed.linkUrl,
      translations, failedLangs,
      status: 'sending', total: announceRecipients().length, sent: 0, failed: 0,
      createdAt: Date.now(), finishedAt: null,
    };
    if (!Array.isArray(db.announcements)) db.announcements = [];
    db.announcements.push(ann);
    if (db.announcements.length > 50) db.announcements = db.announcements.slice(-50);
    saveDb();
    runAnnouncement(ann); // background; progres via GET status / Panel Owner
    return sendJson(res, 202, { ok: true, announcement: announcementView(ann) });
  }

  if (req.method === 'GET' && pathname === '/api/admin/announce/status') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const list = (db.announcements || []).slice().sort((a, b) => b.createdAt - a.createdAt);
    return sendJson(res, 200, {
      sendingId: announceSendingId,
      recipients: announceRecipientInfo(),
      recent: list.slice(0, 5).map(announcementView),
    });
  }

  /* Reset total semua user dari Panel Owner: backup JSON dulu, lalu hapus
     semua data user (termasuk akun pemilik & sesinya — pemilik daftar
     ulang, hak admin tetap dari env ADMIN_TG_ID). Wajib ketik "RESET". */
  if (req.method === 'POST' && pathname === '/api/admin/reset-all') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    if (!body || body.confirm !== 'RESET') {
      return sendJson(res, 400, { error: 'Konfirmasi tidak cocok. Ketik RESET untuk melanjutkan.' });
    }
    const { backupPath, counts } = wipeAllUserData('Panel Owner oleh ' + admin.id, { resetAt: Date.now() });
    return sendJson(res, 200, { ok: true, backup: path.basename(backupPath), counts });
  }

  const escCsv = v => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  if (req.method === 'GET' && pathname === '/api/admin/export') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const rows = [['telegram_id', 'username', 'first_name', 'balance', 'total_mined', 'referrals', 'ton_address', 'verified', 'banned', 'ban_reason', 'nft_number', 'level', 'joined_at']];
    Object.values(db.users)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .forEach(u => {
        ensureUserDefaults(u);
        rows.push([u.id, u.username, u.firstName, round4(u.balance), round4(u.totalMined), referralsOf(u.id).length, u.tonAddress || '', u.verified ? 'yes' : 'no', u.banned ? 'yes' : 'no', u.banned ? (u.banReason || '') : '', isNftHolder(u) ? u.nft.number : '', holdingsLevel(u).level, new Date(u.joinedAt).toISOString()]);
      });
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="orbit-users.csv"' });
    return res.end(rows.map(r => r.map(escCsv).join(',')).join('\n') + '\n');
  }

  if (req.method === 'GET' && pathname === '/api/admin/export-payouts') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const rows = [['payout_id', 'telegram_id', 'username', 'gross', 'fee', 'net', 'hold_required', 'onchain_hold', 'ton_address', 'status', 'created_at', 'paid_at']];
    db.payouts.slice().sort((a, b) => a.createdAt - b.createdAt).forEach(p => {
      rows.push([p.id, p.userId, p.username || '', p.amount, p.fee != null ? p.fee : 0, p.net != null ? p.net : p.amount, p.holdRequired != null ? p.holdRequired : '', p.onchainHold != null ? p.onchainHold : '', p.tonAddress, p.status, new Date(p.createdAt).toISOString(), p.paidAt ? new Date(p.paidAt).toISOString() : '']);
    });
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="orbit-payouts.csv"' });
    return res.end(rows.map(r => r.map(escCsv).join(',')).join('\n') + '\n');
  }

  if (req.method === 'GET' && pathname === '/api/admin/export-nft') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const rows = [['nft_number', 'telegram_id', 'username', 'ton_address', 'minted_at', 'tx']];
    db.nftMints.slice().sort((a, b) => a.number - b.number).forEach(m => {
      const hu = db.users[m.userId];
      rows.push([m.number, m.userId, hu ? hu.username : m.username || '', m.tonAddress || '', new Date(m.mintedAt).toISOString(), m.tx || '']);
    });
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="orbit-nft-holders.csv"' });
    return res.end(rows.map(r => r.map(escCsv).join(',')).join('\n') + '\n');
  }

  if (req.method === 'GET' && pathname === '/api/admin/ledger') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const uid = new URL(req.url, 'http://localhost').searchParams.get('user');
    const entries = db.ledger
      .filter(e => !uid || e.userId === uid)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 200);
    return sendJson(res, 200, { entries });
  }

  return sendJson(res, 404, { error: 'Endpoint tidak ditemukan.', code: 'ENDPOINT_NOT_FOUND' });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname).catch(err => {
      console.error('API error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Kesalahan server.', code: 'SERVER_ERROR' });
    });
  } else if (req.method === 'GET') {
    serveStatic(req, res, pathname);
  } else {
    res.writeHead(405); res.end('Method Not Allowed');
  }
});

server.listen(PORT, () => {
  console.log(`⛏️  ORBIT ($${CONFIG.COIN}) jalan di http://localhost:${PORT}`);
  console.log(`   Ekonomi: ${CONFIG.RATE_PER_DAY} $ORB/hari • storage ${CONFIG.STORAGE_CAP} • komisi referral ${CONFIG.COMMISSION_RATE * 100}% • min withdraw ${CONFIG.MIN_WITHDRAW} • fee withdraw ${CONFIG.WITHDRAW_FEE_RATE * 100}% • hold wajib ${CONFIG.WITHDRAW_HOLD_RATE * 100}%`);
  console.log(`   Wallet verifikasi: ${CONFIG.VERIFY_WALLET} (transfer ${CONFIG.VERIFY_AMOUNT_LABEL})`);
  if (DEMO_MODE) {
    console.log('⚠️  DEMO MODE: BOT_TOKEN belum diisi — /api/auth menerima user demo & verifikasi bisa disimulasikan.');
  } else {
    console.log(`Mode Telegram aktif. Bot: @${BOT_USERNAME || '(BOT_USERNAME belum diisi)'}`);
  }
  console.log(`Reward token (informatif): ${CONFIG.REWARD_TOKEN}`);
});

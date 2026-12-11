'use strict';
/*
 * ORBIT — bot Telegram (long polling, zero dependency).
 * Tugas bot hanya sebagai "pintu masuk": membalas /start dengan tombol
 * Web App yang membuka Mini App. Semua logika game ada di server.js.
 *
 * Jalankan:  node bot.js        (setelah BOT_TOKEN diisi di .env / environment)
 */
const fs = require('fs');
const path = require('path');

const BOT_TOKEN = process.env.BOT_TOKEN || '';
const BOT_USERNAME = process.env.BOT_USERNAME || '';
const WEBAPP_URL = process.env.WEBAPP_URL || '';
const ADMIN_TG_ID = process.env.ADMIN_TG_ID || '';
const DB_FILE = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'db.json');

if (!BOT_TOKEN) {
  console.log('❌ BOT_TOKEN belum diisi, bot tidak bisa jalan.');
  console.log('');
  console.log('Cara mendapatkan token:');
  console.log('  1. Buka Telegram, chat ke @BotFather');
  console.log('  2. Kirim /newbot, ikuti langkahnya (nama + username bot)');
  console.log('  3. BotFather akan memberi token — salin ke file .env sebagai BOT_TOKEN=...');
  console.log('  4. Isi juga BOT_USERNAME, WEBAPP_URL (URL HTTPS server kamu), ADMIN_TG_ID');
  console.log('  5. Jalankan lagi: node bot.js');
  process.exit(0);
}
if (!WEBAPP_URL) {
  console.log('⚠️  WEBAPP_URL belum diisi — tombol Web App akan memakai URL kosong.');
  console.log('    Isi WEBAPP_URL dengan URL HTTPS publik server.js kamu.');
}

const API = `https://api.telegram.org/bot${BOT_TOKEN}`;
async function tg(method, payload) {
  const r = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`${method} gagal: ${j.description || r.status}`);
  return j.result;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function readStats() {
  try {
    const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    const users = Object.values(db.users || {});
    const payouts = Array.isArray(db.payouts) ? db.payouts : [];
    const pending = payouts.filter(p => p.status === 'pending');
    return {
      users: users.length,
      verified: users.filter(u => u.verified).length,
      totalMined: Math.round(users.reduce((s, u) => s + (u.totalMined || 0), 0) * 10000) / 10000,
      totalBalance: Math.round(users.reduce((s, u) => s + (u.balance || 0), 0) * 10000) / 10000,
      withWallet: users.filter(u => u.tonAddress).length,
      pendingPayouts: pending.length,
      pendingAmount: Math.round(pending.reduce((s, p) => s + (p.amount || 0), 0) * 10000) / 10000,
    };
  } catch (_) {
    return { users: 0, verified: 0, totalMined: 0, totalBalance: 0, withWallet: 0, pendingPayouts: 0, pendingAmount: 0 };
  }
}

async function handleMessage(msg) {
  const chatId = msg.chat && msg.chat.id;
  const from = msg.from || {};
  const text = (msg.text || '').trim();
  if (!chatId || !text.startsWith('/')) return;

  const [cmd, payload] = text.split(/\s+/, 2);

  if (cmd === '/start') {
    // Payload referral (mis. dari link t.me/<bot>?start=ref_123) diteruskan
    // ke Web App sebagai ?startapp= supaya terbaca di initData start_param.
    let appUrl = WEBAPP_URL;
    if (payload && appUrl) {
      appUrl += (appUrl.includes('?') ? '&' : '?') + 'startapp=' + encodeURIComponent(payload);
    }
    const name = String(from.first_name || 'Miner').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const caption =
      `🪐 Welcome to <b>ORBIT</b>, ${name}!\n\n` +
      `⛏️ Mine <b>500 $ORB</b> every day\n` +
      `🎯 Complete missions & daily check-in\n` +
      `👥 Invite friends, earn 5% commission\n\n` +
      `📣 Channel: @orbitmining_1\n\n` +
      `Tap below to start 👇`;
    const replyMarkup = {
      inline_keyboard: [[{ text: '⛏️ Open ORBIT', web_app: { url: appUrl } }]],
    };
    // Foto sambutan (artwork NFT) dari server app; fallback teks kalau gagal.
    const photoUrl = WEBAPP_URL ? WEBAPP_URL.replace(/\/$/, '') + '/nft-orbit.jpg' : '';
    let sent = null;
    if (photoUrl) {
      sent = await tg('sendPhoto', {
        chat_id: chatId,
        photo: photoUrl,
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      }).catch(() => null);
    }
    if (!sent || sent.ok === false) {
      await tg('sendMessage', {
        chat_id: chatId,
        text: caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    }
    return;
  }

  if (cmd === '/stats') {
    if (!ADMIN_TG_ID || String(from.id) !== String(ADMIN_TG_ID)) {
      await tg('sendMessage', { chat_id: chatId, text: 'This command is for the owner only.' });
      return;
    }
    const s = readStats();
    await tg('sendMessage', {
      chat_id: chatId,
      text:
        `📊 *ORBIT Statistics*\n\n` +
        `👥 Total users: ${s.users} (${s.verified} verified)\n` +
        `⛏️ Total mined: ${s.totalMined} $ORB\n` +
        `💰 Total balance in circulation: ${s.totalBalance} $ORB\n` +
        `👛 Users with a saved TON wallet: ${s.withWallet}\n` +
        `💸 Payouts waiting to be paid: ${s.pendingPayouts} (${s.pendingAmount} $ORB)`,
      parse_mode: 'Markdown',
    });
    return;
  }

  if (cmd === '/help') {
    await tg('sendMessage', {
      chat_id: chatId,
      text: '🪐 *ORBIT* — mine 500 $ORB/day\n\n/start — open the mining app\n/stats — statistics (owner only)\n/help — this help',
      parse_mode: 'Markdown',
    });
  }
}

async function main() {
  const me = await tg('getMe').catch(e => { console.error('getMe gagal:', e.message); return null; });
  console.log(`🤖 Bot aktif: @${(me && me.username) || BOT_USERNAME || '?'}`);
  // Samakan deskripsi profil bot dengan ekonomi baru (best-effort).
  tg('setMyDescription', { description: 'ORBIT — mine 500 $ORB every day in Telegram. Complete missions, check in daily, invite friends.' }).catch(() => {});
  tg('setMyShortDescription', { short_description: 'Mine 500 $ORB every day.' }).catch(() => {});
  // Tombol menu biru di kiri kolom chat: arahkan ke Web App yang benar.
  if (WEBAPP_URL) {
    tg('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Open ORBIT', web_app: { url: WEBAPP_URL } },
    }).then(() => console.log('🔘 Menu button diperbarui ke', WEBAPP_URL))
      .catch(e => console.error('setChatMenuButton gagal:', e.message));
  }
  console.log(`🌐 Web App URL: ${WEBAPP_URL || '(belum diisi)'}`);
  let offset = 0;
  for (;;) {
    try {
      const updates = await tg('getUpdates', { offset, timeout: 30, allowed_updates: ['message'] });
      for (const u of updates) {
        offset = u.update_id + 1;
        if (u.message) {
          handleMessage(u.message).catch(e => console.error('handleMessage error:', e.message));
        }
      }
    } catch (e) {
      console.error('Polling error:', e.message);
      await sleep(3000);
    }
  }
}

main().catch(e => { console.error('Bot berhenti:', e); process.exit(1); });

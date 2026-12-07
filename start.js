'use strict';
/* Go Mining — combined launcher for single-service hosting (e.g. Render free):
 * starts the web server + API, and in the same process starts the Telegram
 * bot polling when BOT_TOKEN is present. */
require('./server.js');
if (process.env.BOT_TOKEN) {
  require('./bot.js');
} else {
  console.log('ℹ️  BOT_TOKEN kosong — hanya server web yang jalan (mode demo).');
}

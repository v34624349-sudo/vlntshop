const crypto = require('crypto');
const { BOT_TOKEN, SUPABASE_KEY, OWNER_ID } = process.env;
const SITE = 'https://vlntshop-lyi5.vercel.app';
const BASE = 'https://rszjitizncklivhjwhqt.supabase.co/rest/v1/settings';
const SECRET = crypto.createHash('sha256').update(String(BOT_TOKEN)).digest('hex');

const tg = (method, body) => fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`,
  { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const db = (query, opt = {}) => fetch(BASE + query, { ...opt, headers: { apikey: SUPABASE_KEY,
  'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates',
  ...(SUPABASE_KEY.startsWith('eyJ') && { Authorization: 'Bearer ' + SUPABASE_KEY }) } });

module.exports = async (req, res) => {
  if (req.method === 'GET') {
    const r = await tg('setWebhook', { url: SITE + '/api/bot', secret_token: SECRET });
    return res.send(r.ok ? 'Готово! Напишите боту /start' : 'Ошибка: ' + r.description);
  }
  if (req.headers['x-telegram-bot-api-secret-token'] !== SECRET) return res.status(401).end();
  const m = req.body.message;
  if (!m || !m.text || m.chat.type !== 'private') return res.end();
  const chat_id = m.chat.id, [cmd, link] = m.text.trim().split(/\s+/);
  const key = { '/kanal': 'channel', '/otzyv': 'reviews' }[cmd];

  if (key && String(m.from.id) === String(OWNER_ID).trim()) {
    const ok = /^https:\/\/t\.me\/\S+$/.test(link || '');
    const saved = ok && (await db('', { method: 'POST', body: JSON.stringify({ key, value: link }) })).ok;
    await tg('sendMessage', { chat_id, text: saved ? 'Ссылка сохранена. Напишите /start'
      : ok ? 'Не сохранилось, попробуйте ещё раз' : `Напишите так: ${cmd} https://t.me/название` });
  } else if (cmd === '/start') {
    const list = await (await db('?key=in.(channel,reviews)')).json();
    const url = k => list.find(x => x.key === k)?.value;
    const rows = [
      [{ text: '🖤 Наличие', web_app: { url: SITE } }],
      [{ text: '🛒 Заказать джинсы', url: 'https://t.me/Dam0n1999' }]
    ];
    if (url('channel')) rows.push([{ text: '📢 Канал', url: url('channel') }]);
    if (url('reviews')) rows.push([{ text: '⭐ Отзывы', url: url('reviews') }]);
    await tg('sendMessage', { chat_id, reply_markup: { inline_keyboard: rows },
      text: '🦇 Добро пожаловать в VLNTshop.\nВинтажные джинсы с характером. Выбирайте 👇' });
  }
  res.end();
};

const crypto = require('crypto');
const { BOT_TOKEN, SUPABASE_KEY, OWNER_ID } = process.env, SUPABASE_URL = 'https://rszjitizncklivhjwhqt.supabase.co';

async function db(path, method = 'GET', body, extra = {}) {
  const auth = SUPABASE_KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + SUPABASE_KEY } : {};
  const raw = Buffer.isBuffer(body);
  const r = await fetch(SUPABASE_URL + path, { method,
    headers: { apikey: SUPABASE_KEY, ...auth, 'Content-Type': raw ? 'image/jpeg' : 'application/json', ...extra },
    body: raw ? body : body && JSON.stringify(body) });
    if (!r.ok) throw new Error('база ' + r.status + ' ' + path.split('?')[0] + ' ' + (await r.text()).slice(0, 150));
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

const clean = (v, n = 80) => String(v ?? '').replace(/[<>"'&`\\]/g, '').slice(0, n);
const num = v => Math.max(0, Math.min(1e7, Number(v) || 0));
const PUB = SUPABASE_URL + '/storage/v1/object/public/photos/';
const okPhoto = p => typeof p === 'string' && p.startsWith(PUB) && /^[\w.-]+$/.test(p.slice(PUB.length));

function telegramUser(initData = '') {
  const p = new URLSearchParams(initData), hash = p.get('hash');
  p.delete('hash');
  const check = [...p].map(([k, v]) => k + '=' + v).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const sign = crypto.createHmac('sha256', secret).update(check).digest('hex');
  if (sign !== hash || Date.now() / 1000 - p.get('auth_date') > 86400) return null;
  return JSON.parse(p.get('user'));
}

const ST = ['new', 'available', 'reserved', 'sold', 'soon'];

module.exports = async (req, res) => {
  try {
    const q = req.body || {}, u = telegramUser(q.initData);
    if (!u) return res.json({ error: 'откройте приложение через бота' });
    const uid = Number(u.id), owner = String(uid) === String(OWNER_ID).trim();
    const found = await db('/rest/v1/users?id=eq.' + uid);
    const role = owner ? 'owner' : found[0]?.role === 'manager' ? 'manager' : 'buyer';
    await db('/rest/v1/users', 'POST', { id: uid, username: u.username, name: u.first_name, role },
      { Prefer: 'resolution=merge-duplicates' });
    const staff = role !== 'buyer';
    const need = ok => { if (!ok) throw new Error('нет доступа'); };
    const id = Number(q.id);

    if (q.action === 'save') {
      need(staff);
      const i = q.item, photos = [];
      for (const p of (i.ph || []).slice(0, 5)) {
        if (okPhoto(p)) { photos.push(p); continue; }
        if (typeof p !== 'string' || !p.startsWith('data:image/jpeg;base64,') || p.length > 1500000) throw new Error('плохое фото');
        const name = crypto.randomUUID() + '.jpg';
        await db('/storage/v1/object/photos/' + name, 'POST', Buffer.from(p.split(',')[1], 'base64'));
        photos.push(SUPABASE_URL + '/storage/v1/object/public/photos/' + name);
      }
      const row = { brand: clean(i.b), model: clean(i.m), w: num(i.w), l: num(i.l), price: num(i.p), condition: clean(i.c), description: clean(i.d, 1000), photos,
        category: ['Джинсы', 'Куртки', 'Ботинки'].includes(i.cat) ? i.cat : 'Джинсы', size: clean(i.z, 12), status: ST.includes(i.st) ? i.st : 'available' };
      if (q.editId) await db('/rest/v1/products?id=eq.' + Number(q.editId), 'PATCH', row);
      else await db('/rest/v1/products', 'POST', row);
    }
    if (q.action === 'del') { need(staff); await db('/rest/v1/products?id=eq.' + id, 'DELETE'); }
    if (q.action === 'status') {
      need(staff);
      await db('/rest/v1/products?id=eq.' + id, 'PATCH', { status: ST.includes(q.status) ? q.status : 'available' });
    }
    if (q.action === 'fav') {
      await db('/rest/v1/favorites?user_id=eq.' + uid, 'DELETE');
      const rows = [...new Set((q.ids || []).slice(0, 200).map(Number).filter(Number.isInteger))].map(x => ({ user_id: uid, product_id: Number(x) }));
      if (rows.length) await db('/rest/v1/favorites', 'POST', rows);
    }
    if (q.action === 'season') {
      need(owner);
      await db('/rest/v1/settings', 'POST', { key: 'season', value: ['winter', 'spring', 'summer', 'autumn'].includes(q.season) ? q.season : '' },
        { Prefer: 'resolution=merge-duplicates' });
    }
    if (q.action === 'manager') {
      need(owner);
      await db('/rest/v1/users?id=eq.' + id, 'PATCH', { role: q.on ? 'manager' : 'buyer' });
    }

    const rows = await db('/rest/v1/products?status=neq.draft&order=id.desc');
    const fav = await db('/rest/v1/favorites?user_id=eq.' + uid);
    const season = await db('/rest/v1/settings?key=eq.season');
    const label = { new: 'Новинка', reserved: 'Бронь', sold: 'Продано', soon: 'Скоро' };
    res.json({ role, season: season[0]?.value || null, fav: fav.map(f => f.product_id),
      items: rows.map(r => ({ id: r.id, b: clean(r.brand), m: clean(r.model), w: num(r.w), l: num(r.l), p: num(r.price),
        cat: clean(r.category) || 'Джинсы', z: clean(r.size, 12), c: clean(r.condition), d: clean(r.description, 1000), ph: (r.photos || []).filter(okPhoto), s: label[r.status] || 'В наличии' })) });
  } catch (e) {
    console.error(e.message);
    res.json({ error: ['нет доступа', 'плохое фото'].includes(e.message) ? e.message : 'ошибка сервера' });
  }
};

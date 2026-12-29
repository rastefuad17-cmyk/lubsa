// لُبسة — standalone server (no dependencies, Node >= 18)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const FASHN_API_KEY = process.env.FASHN_API_KEY || '';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || 'change-me';
const DAILY_CAP = parseInt(process.env.DAILY_CAP || '200', 10);
const DATA_DIR = process.env.DATA_DIR || __dirname;
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch {}
const DATA_FILE = path.join(DATA_DIR, 'data.json');

let db = { accounts: [], generations: [] };
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch {}
const save = () => fs.writeFileSync(DATA_FILE, JSON.stringify(db));
const sessions = new Map(); // token -> accountId | 'owner'
const today = () => new Date().toISOString().slice(0, 10);
const hash = (pw, salt) => crypto.pbkdf2Sync(pw, salt, 100000, 32, 'sha256').toString('hex');

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function body(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 40 * 1024 * 1024) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
  });
}
const auth = (req) => sessions.get((req.headers.authorization || '').replace('Bearer ', ''));
const accountOf = (req) => db.accounts.find((a) => a.id === auth(req));
const pub = (a) => a && ({ id: a.id, name: a.name, email: a.email, phone: a.phone || null, status: a.status, triesUsed: a.triesUsed, triesLeft: Math.max(0, 9 - a.triesUsed), google: !!a.google });

async function fashnGenerate(imageDataUrl, specs, garmentType) {
  const prompt = `Photorealistic ${garmentType === 'accessory' ? 'upper-body' : 'full-body'} photo of a ${specs.gender === 'male' ? 'man' : 'woman'}, ${specs.height} cm tall, size ${specs.size} build, ${specs.skin} skin tone, ${specs.hairStyle} ${specs.hairColor} hair${specs.hijab ? ', wearing a hijab' : ''}, wearing exactly this product with the same color, pattern, fabric and cut. Ignore any screenshot UI or text in the product image. Clean light studio background, soft lighting, natural pose facing the camera, no text, no logos.`;
  const run = await fetch('https://api.fashn.ai/v1/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${FASHN_API_KEY}` },
    body: JSON.stringify({ model_name: 'product-to-model', inputs: { product_image: imageDataUrl, prompt, aspect_ratio: '3:4', resolution: '1k', generation_mode: 'balanced', output_format: 'jpeg', num_images: 1, return_base64: true } }),
  });
  const runData = await run.json();
  if (!run.ok || !runData.id) throw new Error(runData.message || 'FASHN run failed');
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const st = await fetch(`https://api.fashn.ai/v1/status/${runData.id}`, { headers: { Authorization: `Bearer ${FASHN_API_KEY}` } });
    const data = await st.json();
    if (data.status === 'completed' && data.output && data.output[0]) {
      const out = data.output[0];
      return out.startsWith('data:') ? out : `data:image/jpeg;base64,${out}`;
    }
    if (data.status === 'failed') throw new Error((data.error && data.error.message) || 'Generation failed');
  }
  throw new Error('Generation timed out');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/' || p === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
    }
    if (p.startsWith('/img/')) {
      const f = path.join(__dirname, 'public', 'img', path.basename(p));
      if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/webp' }); return res.end(fs.readFileSync(f)); }
      res.writeHead(404); return res.end();
    }
    if (p === '/api/config') return send(res, 200, { googleClientId: GOOGLE_CLIENT_ID || null, fashnConfigured: !!FASHN_API_KEY });
    if (p === '/api/register' && req.method === 'POST') {
      const { name, email, password } = await body(req);
      if (!name || !/^[^@\s]+@gmail\.com$/i.test(email || '') || !password || password.length < 6)
        return send(res, 400, { error: 'أدخل الاسم وبريد Gmail وكلمة سر 6 أحرف على الأقل' });
      if (db.accounts.some((a) => a.email === email.toLowerCase())) return send(res, 400, { error: 'هذا البريد مسجل أصلاً، سجّل دخول' });
      const salt = crypto.randomBytes(16).toString('hex');
      const acc = { id: crypto.randomUUID(), name, email: email.toLowerCase(), salt, passHash: hash(password, salt), status: 'pending', triesUsed: 0, google: false, createdAt: Date.now() };
      db.accounts.push(acc); save();
      const token = crypto.randomUUID(); sessions.set(token, acc.id);
      return send(res, 200, { token, account: pub(acc) });
    }
    if (p === '/api/register-phone' && req.method === 'POST') {
      const { name, phone, password } = await body(req);
      const ph = (phone || '').replace(/[^0-9]/g, '').replace(/^964/, '').replace(/^0/, '');
      if (!name || !/^7[0-9]{9}$/.test(ph) || !password || password.length < 6)
        return send(res, 400, { error: 'أدخل الاسم ورقم موبايل عراقي صحيح وكلمة سر 6 أحرف فأكثر' });
      if (db.accounts.some((a) => a.phone === ph)) return send(res, 400, { error: 'هذا الرقم مسجل أصلاً، سجّل دخول' });
      const salt = crypto.randomBytes(16).toString('hex');
      const acc = { id: crypto.randomUUID(), name, email: null, phone: ph, salt, passHash: hash(password, salt), status: 'pending', triesUsed: 0, google: false, createdAt: Date.now() };
      db.accounts.push(acc); save();
      const token = crypto.randomUUID(); sessions.set(token, acc.id);
      return send(res, 200, { token, account: pub(acc) });
    }
    if (p === '/api/login-phone' && req.method === 'POST') {
      const { phone, password } = await body(req);
      const ph = (phone || '').replace(/[^0-9]/g, '').replace(/^964/, '').replace(/^0/, '');
      const acc = db.accounts.find((a) => a.phone === ph);
      if (!acc || !acc.passHash || hash(password || '', acc.salt) !== acc.passHash)
        return send(res, 401, { error: 'الرقم أو كلمة السر غير صحيحة' });
      const token = crypto.randomUUID(); sessions.set(token, acc.id);
      return send(res, 200, { token, account: pub(acc) });
    }
    if (p === '/api/reset-phone' && req.method === 'POST') {
      const { phone, storeCode, password } = await body(req);
      if (storeCode !== (process.env.STORE_CODE || '139000')) return send(res, 403, { error: 'كود المتجر غير صحيح' });
      const ph = (phone || '').replace(/[^0-9]/g, '').replace(/^964/, '').replace(/^0/, '');
      const acc = db.accounts.find((a) => a.phone === ph);
      if (!acc) return send(res, 404, { error: 'ماكو حساب بهذا الرقم' });
      if (!password || password.length < 6) return send(res, 400, { error: 'كلمة سر جديدة 6 أحرف فأكثر' });
      acc.salt = crypto.randomBytes(16).toString('hex');
      acc.passHash = hash(password, acc.salt); save();
      return send(res, 200, { ok: true });
    }
    if (p === '/api/login' && req.method === 'POST') {
      const { email, password } = await body(req);
      const acc = db.accounts.find((a) => a.email === (email || '').toLowerCase());
      if (!acc || !acc.passHash || hash(password || '', acc.salt) !== acc.passHash)
        return send(res, 401, { error: 'البريد أو كلمة السر غير صحيحة' });
      const token = crypto.randomUUID(); sessions.set(token, acc.id);
      return send(res, 200, { token, account: pub(acc) });
    }
    if (p === '/api/google' && req.method === 'POST') {
      const { credential } = await body(req);
      if (!GOOGLE_CLIENT_ID) return send(res, 400, { error: 'تسجيل Google غير مفعّل بعد' });
      const info = await (await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential || '')}`)).json();
      if (info.aud !== GOOGLE_CLIENT_ID || info.email_verified !== 'true' || !info.email)
        return send(res, 401, { error: 'تعذر التحقق من حساب Google' });
      let acc = db.accounts.find((a) => a.email === info.email.toLowerCase());
      if (!acc) {
        acc = { id: crypto.randomUUID(), name: info.name || info.email, email: info.email.toLowerCase(), status: 'pending', triesUsed: 0, google: true, createdAt: Date.now() };
        db.accounts.push(acc);
      } else acc.google = true;
      save();
      const token = crypto.randomUUID(); sessions.set(token, acc.id);
      return send(res, 200, { token, account: pub(acc) });
    }
    if (p === '/api/me') {
      const acc = accountOf(req);
      return acc ? send(res, 200, { account: pub(acc) }) : send(res, 401, { error: 'سجّل دخول أولاً' });
    }
    if (p === '/api/history') {
      const acc = accountOf(req);
      if (!acc) return send(res, 401, { error: 'سجّل دخول أولاً' });
      return send(res, 200, { items: db.generations.filter((g) => g.accountId === acc.id).slice().reverse() });
    }
    if (p === '/api/generate' && req.method === 'POST') {
      const acc = accountOf(req);
      if (!acc) return send(res, 401, { error: 'سجّل دخول أولاً' });
      if (acc.status !== 'approved') return send(res, 403, { error: 'حسابك بانتظار موافقة صاحب الموقع' });
      const { image, specs, garmentType } = await body(req);
      if (!image || !specs) return send(res, 400, { error: 'ارفع صورة القطعة أولاً' });
      const cacheKey = crypto.createHash('sha256').update(image + JSON.stringify(specs) + garmentType).digest('hex');
      const cached = db.generations.find((g) => g.cacheKey === cacheKey);
      if (cached) return send(res, 200, { result: cached.result, cached: true, account: pub(acc) });
      if (acc.triesUsed >= 9) return send(res, 403, { error: 'خلصت تجاربك التسع' });
      if (db.generations.filter((g) => g.day === today() && g.charged).length >= DAILY_CAP)
        return send(res, 403, { error: 'وصلنا حد تجارب اليوم، جرّب باجر' });
      if (!FASHN_API_KEY) return send(res, 500, { error: 'خدمة التوليد غير مربوطة بعد' });
      const result = await fashnGenerate(image, specs, garmentType);
      acc.triesUsed += 1;
      db.generations.push({ id: crypto.randomUUID(), accountId: acc.id, cacheKey, garment: image, result, specs, garmentType, day: today(), charged: true, createdAt: Date.now() });
      save();
      return send(res, 200, { result, cached: false, account: pub(acc) });
    }
    if (p === '/api/admin/login' && req.method === 'POST') {
      const { password } = await body(req);
      if (password !== OWNER_PASSWORD) return send(res, 401, { error: 'كلمة سر صاحب الموقع غير صحيحة' });
      const token = crypto.randomUUID(); sessions.set(token, 'owner');
      return send(res, 200, { token });
    }
    if (p.startsWith('/api/admin/')) {
      if (auth(req) !== 'owner') return send(res, 401, { error: 'لصاحب الموقع فقط' });
      if (p === '/api/admin/accounts') return send(res, 200, { accounts: db.accounts.map(pub) });
      if (p === '/api/admin/decide' && req.method === 'POST') {
        const { id, status } = await body(req);
        const acc = db.accounts.find((a) => a.id === id);
        if (!acc || !['approved', 'rejected', 'pending'].includes(status)) return send(res, 400, { error: 'طلب غير صالح' });
        acc.status = status; save();
        return send(res, 200, { accounts: db.accounts.map(pub) });
      }
    }
    send(res, 404, { error: 'غير موجود' });
  } catch (e) {
    send(res, 500, { error: e.message || 'حدث خطأ' });
  }
});
server.listen(PORT, () => console.log(`Lubsa running on port ${PORT}`));

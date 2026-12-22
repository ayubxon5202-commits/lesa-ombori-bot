// v1.0.24: Telegram Mini ilova — botda «📥 Qaytdi» bosilganda Telegram ichida ilovadagidek qaytarish oynasi.
// Xavfsizlik: Telegram yuborgan initData imzosi (HMAC, bot tokeni bilan) tekshiriladi; foydalanuvchi — botga ulangan xodim.
import crypto from 'node:crypto';

/** initData ni tekshiradi. To'g'ri bo'lsa — Telegram foydalanuvchi id, aks holda null. */
export function verifyInitData(initData: string, token: string, maxAgeSec = 24 * 3600, now = Date.now()): number | null {
  if (!initData || !token || initData.length > 4096) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash'); if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  p.delete('hash');
  const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const calc = crypto.createHmac('sha256', secret).update(check).digest('hex');
  if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  const at = Number(p.get('auth_date') || 0);
  if (!at || now / 1000 - at > maxAgeSec) return null;
  try { const u = JSON.parse(p.get('user') || '{}'); return Number.isSafeInteger(u.id) ? u.id : null; } catch { return null; }
}

export const RET_PAGE = `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>Qaytarish</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
*{box-sizing:border-box;font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif}
body{margin:0;background:#0b1a33;color:#fff;padding:14px 14px 90px}
h3{margin:4px 0 4px;font-size:20px}.sub{color:#b6c2d6;font-size:14px;margin-bottom:12px}
.btn{display:block;width:100%;border:0;border-radius:12px;padding:14px;font-size:17px;font-weight:700;color:#fff;background:#16a34a}
.lab{color:#b6c2d6;margin:14px 0 8px;font-size:15px}
.it{display:flex;align-items:center;justify-content:space-between;gap:10px;border:1px solid #23406f;border-radius:12px;padding:10px 12px;margin-bottom:8px;background:#11264a}
.it b{font-size:17px}.it small{display:block;color:#b6c2d6;font-size:13px;margin-top:2px}
.q{display:flex;gap:6px}
.q input{width:84px;height:46px;border-radius:10px;background:#0a1830;border:1px solid #2b4a7c;color:#fff;font-size:20px;text-align:center}
.q input.bad{border-color:#ef4444}
.left{border:1px solid #f59e0b;border-radius:12px;padding:10px 12px;color:#fbbf24;margin-top:10px}.left b{display:block;font-size:17px;margin-top:3px}
.date{margin:14px 0 10px;color:#b6c2d6;font-size:15px;display:flex;align-items:center;gap:8px}
.date input{background:#0a1830;border:1px solid #2b4a7c;color:#fff;border-radius:8px;padding:6px 8px;font-size:15px}
.err{background:#7f1d1d;border-radius:10px;padding:10px;margin:10px 0;display:none}
.wait{color:#b6c2d6;text-align:center;margin-top:40px}
</style></head><body>
<div id="app"><p class="wait">Yuklanmoqda…</p></div>
<script>
const W = window.Telegram && Telegram.WebApp; if (W) { W.ready(); W.expand(); }
const rid = new URLSearchParams(location.search).get('rid') || '';
const init = W ? W.initData : '';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const qt = (n, ss) => ss > 1 ? (Math.floor(n / ss) ? Math.floor(n / ss) + ' komplekt' : '') + (n % ss ? (Math.floor(n / ss) ? ' ' : '') + (n % ss) + ' dona' : '') || '0' : n + ' dona';
let D = null;
async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: init, rid, ...body }) });
  const j = await r.json().catch(() => ({ error: 'Server javob bermadi' }));
  if (!r.ok || j.error) throw new Error(j.error || 'Xato');
  return j;
}
function qtyOf(p) {
  const a = $('#s_' + p.i), b = $('#p_' + p.i);
  const s = a ? Number(a.value || 0) : 0, d = Number(b.value || 0);
  return (p.ss > 1 ? s * p.ss : 0) + d;
}
function upd() {
  const left = []; let bad = false;
  for (const p of D.items) {
    const q = qtyOf(p); const ok = Number.isInteger(q) && q >= 0 && q <= p.left;
    $('#p_' + p.i).classList.toggle('bad', !ok); if ($('#s_' + p.i)) $('#s_' + p.i).classList.toggle('bad', !ok);
    if (!ok) bad = true;
    if (p.left - Math.max(0, q) > 0) left.push(esc(p.name) + ' ' + qt(p.left - Math.max(0, q), p.ss));
  }
  $('#left').innerHTML = 'Mijozda qoladi:<b>' + (left.join(', ') || 'hech narsa') + '</b>';
  return !bad;
}
function render() {
  $('#app').innerHTML = '<h3>Qaytarish · №' + D.no + '</h3><div class="sub">' + esc(D.title) + '</div>'
    + '<button class="btn" id="all">✓ Hammasi qaytdi</button><div class="lab">yoki qaytganini yozing:</div>'
    + D.items.map(p => '<div class="it"><div><b>' + esc(p.name) + '</b><small>mijozda ' + qt(p.left, p.ss) + '</small></div><div class="q">'
      + (p.ss > 1 ? '<input id="s_' + p.i + '" inputmode="numeric" placeholder="kom">' : '')
      + '<input id="p_' + p.i + '" inputmode="numeric" placeholder="' + (p.ss > 1 ? 'dona' : 'soni') + '"></div></div>').join('')
    + '<div class="left" id="left"></div>'
    + '<div class="date">Sana: <input type="date" id="dt" value="' + D.today + '" min="' + D.min + '" max="' + D.today + '"></div>'
    + '<div class="err" id="err"></div><button class="btn" id="save">Qaytarishni saqlash</button>';
  document.querySelectorAll('input[inputmode]').forEach(x => x.addEventListener('input', upd));
  $('#all').onclick = () => { for (const p of D.items) { if ($('#s_' + p.i)) $('#s_' + p.i).value = ''; $('#p_' + p.i).value = p.left; } upd(); };
  $('#save').onclick = save; upd();
}
async function save() {
  const e = $('#err'); e.style.display = 'none';
  if (!upd()) { e.textContent = 'Mijozdagidan ko‘p yozildi — tuzating'; e.style.display = 'block'; return; }
  const qty = {}; for (const p of D.items) { const q = qtyOf(p); if (q > 0) qty[p.pid] = (qty[p.pid] || 0) + q; }
  if (!Object.keys(qty).length) { e.textContent = 'Hech narsa yozilmadi'; e.style.display = 'block'; return; }
  const b = $('#save'); b.disabled = true; b.textContent = 'Saqlanmoqda…';
  try { await api('/api/ret-save', { qty, date: $('#dt').value }); if (W) W.close(); else b.textContent = '✅ Yozildi'; }
  catch (x) { e.textContent = '⛔ ' + x.message; e.style.display = 'block'; b.disabled = false; b.textContent = 'Qaytarishni saqlash'; }
}
(async () => {
  try { D = await api('/api/ret-info', {}); if (!D.items.length) { $('#app').innerHTML = '<p class="wait">Mijozda narsa qolmagan.</p>'; return; } render(); }
  catch (x) { $('#app').innerHTML = '<p class="wait">⛔ ' + esc(x.message) + '</p>'; }
})();
</script></body></html>`;

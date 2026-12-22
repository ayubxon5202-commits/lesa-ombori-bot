// v1.0.26: Telegram Mini ilova — «Yangi shartnoma / Qo'shimcha» va «Ta'minotchidan olish» oynalari (bitta sahifa).
// /app/give?rid=…  (rid bo'lsa — qo'shimcha)   ·   /app/borrow?sup=…  (faqat admin)
export const APP_PAGE = `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>Lesa Ombori</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
*{box-sizing:border-box;font-family:system-ui,Segoe UI,Roboto,Arial,sans-serif}
body{margin:0;background:#0b1a33;color:#fff;padding:14px 14px 90px}
h3{margin:4px 0;font-size:20px}.sub{color:#b6c2d6;font-size:13px;margin-bottom:6px}
.lab{color:#b6c2d6;margin:14px 0 6px;font-size:14px}
.btn{display:block;width:100%;border:0;border-radius:12px;padding:14px;font-size:17px;font-weight:700;color:#fff;background:#16a34a;margin-top:12px}
.btn.alt{background:#b45309}.btn.sec{background:#23406f}
input.t{width:100%;background:#0a1830;border:1px solid #2b4a7c;color:#fff;border-radius:10px;padding:10px 12px;font-size:16px;margin-bottom:6px}
.chips span{display:inline-block;border:1px solid #2b4a7c;border-radius:20px;padding:7px 12px;margin:0 6px 6px 0;font-size:15px;background:#11264a}
.chips span.on{background:#2563eb;border-color:#2563eb}.chips span.add{color:#93c5fd}
.it{display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px solid #23406f;border-radius:12px;padding:9px 11px;margin-bottom:7px;background:#11264a}
.it.sub{margin-left:16px}.it.none{opacity:.5}.it.over{border-color:#ef4444}
.it b{font-size:16px}.it small{display:block;color:#b6c2d6;font-size:12px;margin-top:2px}.it .pr{color:#facc15;font-size:12px;margin-top:2px}.it .pr.no{color:#fb923c}
.q{display:flex;gap:5px;flex-shrink:0}.q input{width:62px;height:44px;border-radius:10px;background:#0a1830;border:1px solid #2b4a7c;color:#fff;font-size:18px;text-align:center}
.q input.bad{border-color:#ef4444}.q input.price{width:96px}
.warn{background:#4a2a07;border:1px solid #b45309;border-radius:10px;padding:9px 11px;font-size:14px;margin:8px 0;display:none}
.row{display:flex;gap:8px;align-items:center;color:#b6c2d6;font-size:15px;margin-top:12px}
.row input{background:#0a1830;border:1px solid #2b4a7c;color:#fff;border-radius:8px;padding:7px 8px;font-size:15px}
.err{background:#7f1d1d;border-radius:10px;padding:10px;margin:10px 0;display:none}.wait{color:#b6c2d6;text-align:center;margin-top:40px}
.list div{padding:10px 12px;border-bottom:1px solid #1d355f;font-size:16px}.hide{display:none}
</style></head><body><div id="app"><p class="wait">Yuklanmoqda…</p></div>
<script>
const W = window.Telegram && Telegram.WebApp; if (W) { W.ready(); W.expand(); }
const P = new URLSearchParams(location.search); const init = W ? W.initData : '';
const $ = s => document.querySelector(s); const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const qt = (n, ss) => ss > 1 ? ((Math.floor(n / ss) ? Math.floor(n / ss) + ' kom' : '') + (n % ss ? (Math.floor(n / ss) ? ' ' : '') + (n % ss) + ' dona' : '') || '0') : n + ' dona';
const DAYS = ['Du','Se','Ch','Pa','Ju','Sh','Ya'];
async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: init, ...body }) });
  const j = await r.json().catch(() => ({ error: 'Server javob bermadi' }));
  if (!r.ok || j.error) throw new Error(j.error || 'Xato'); return j;
}
const fail = x => { $('#app').innerHTML = '<p class="wait">⛔ ' + esc(x.message) + '</p>'; };
function showErr(m) { const e = $('#err'); e.textContent = m ? '⛔ ' + m : ''; e.style.display = m ? 'block' : 'none'; }
// sonni o'qish (kom + dona)
function qOf(pre, i, ss) { const a = $('#' + pre + 's' + i), b = $('#' + pre + 'p' + i); const s = a ? Number(a.value || 0) : 0, d = Number(b.value || 0); return (ss > 1 ? s * ss : 0) + d; }
function setQ(pre, i, ss, q) { const a = $('#' + pre + 's' + i), b = $('#' + pre + 'p' + i); if (a) { a.value = q >= ss ? Math.floor(q / ss) : ''; b.value = q % ss || ''; } else b.value = q || ''; }
function qInputs(pre, i, ss) { return (ss > 1 ? '<input id="' + pre + 's' + i + '" inputmode="numeric" placeholder="kom">' : '') + '<input id="' + pre + 'p' + i + '" inputmode="numeric" placeholder="' + (ss > 1 ? 'dona' : 'soni') + '">'; }
function filt(inp, sel) { const v = inp.value.trim().toLowerCase(); $$(sel).forEach(x => x.classList.toggle('hide', !!v && !x.dataset.n.includes(v))); }

// ================= SHARTNOMA (yangi / qo'shimcha) =================
const G = { rid: P.get('rid') || '', d: null, client: '', newClient: false, site: '', newSite: false, keep: {}, week: [] };
async function giveLoad() { G.d = await api('/api/give-info', { rid: G.rid, clientId: G.client }); giveRender(); }
function giveRender() {
  const d = G.d; const keep = G.keep;
  const ps = d.products.slice().sort((a, b) => (a.free > 0 || keep[a.id] ? 0 : 1) - (b.free > 0 || keep[b.id] ? 0 : 1));
  let h = d.rental ? '<h3>➕ Qo‘shimcha · №' + d.rental.no + '</h3><div class="sub">' + esc(d.rental.title) + '</div>'
                   : '<h3>📤 Yangi shartnoma</h3><div class="sub">Sonini yozasiz — narx mijozning oxirgi shartnomasidan olinadi</div>';
  if (!d.rental) {
    const c = d.clients.find(x => x.id === G.client);
    h += '<div class="lab">Mijoz</div>';
    if (G.newClient) h += '<input class="t" id="ncName" placeholder="Yangi mijoz ismi"><input class="t" id="ncPhone" inputmode="tel" placeholder="Telefon (ixtiyoriy)"><div class="chips"><span id="ncBack">← ro‘yxatdan tanlash</span></div>';
    else if (c) h += '<div class="chips"><span class="on">' + esc(c.name) + '</span><span id="chg">o‘zgartirish</span></div>';
    else h += '<input class="t" id="cq" placeholder="🔍 Mijoz ismi…"><div class="list" id="cl">' + d.clients.map(x => '<div data-id="' + x.id + '" data-n="' + esc(x.name.toLowerCase()) + '">' + esc(x.name) + '</div>').join('') + '</div><div class="chips"><span class="add" id="ncOpen">+ yangi mijoz</span></div>';
    if (G.client || G.newClient) {
      const ss = G.newClient ? [] : d.sites.filter(x => x.clientId === G.client);
      if (!ss.length) G.newSite = true;
      h += '<div class="lab">Obyekt</div><div class="chips">' + ss.map(x => '<span data-site="' + x.id + '" class="' + (!G.newSite && G.site === x.id ? 'on' : '') + '">' + esc(x.name) + '</span>').join('') + (ss.length ? '<span class="add' + (G.newSite ? ' on' : '') + '" id="nsOpen">+ yangi</span>' : '') + '</div>'
        + (G.newSite ? '<input class="t" id="nsName" placeholder="Yangi obyekt nomi (masalan: Chorsu 12-uy)">' : '');
    }
  }
  h += '<div class="lab">Narsalar — omborda qancha bor</div><input class="t" id="pq" placeholder="🔍 Qidirish…">'
    + ps.map(p => { const i = d.products.indexOf(p); return '<div class="it' + (p.sub ? ' sub' : '') + (p.free <= 0 ? ' none' : '') + '" id="row' + i + '" data-n="' + esc(p.name.toLowerCase()) + '"><div><b>' + (p.sub ? '↳ ' : '') + esc(p.name) + (p.tag ? ' <small style="display:inline">(' + esc(p.tag) + ')</small>' : '') + '</b><small>bor: ' + qt(Math.max(0, p.free), p.ss) + '</small>'
      + (p.price ? '<div class="pr' + (p.price.none ? ' no' : '') + '">' + esc(p.price.text) + '</div>' : '') + '</div><div class="q">' + qInputs('g', i, p.ss) + '</div></div>'; }).join('')
    + '<div class="warn" id="short"></div>'
    + '<div class="row">Sana: <input type="date" id="dt" value="' + (G.date || d.today) + '" min="' + (d.rental ? d.rental.min : '2020-01-01') + '" max="' + d.today + '"></div>'
    + (d.rental ? '' : '<div class="lab">Haftalik dam kuni (pul olinmaydi)</div><div class="chips">' + DAYS.map((x, i) => '<span data-wd="' + i + '" class="' + (G.week.includes(i) ? 'on' : '') + '">' + x + '</span>').join('') + '</div>')
    + '<div class="err" id="err"></div><button class="btn" id="save">✅ ' + (d.rental ? 'Qo‘shimchani saqlash' : 'Shartnomani saqlash') + '</button>';
  $('#app').innerHTML = h;
  d.products.forEach((p, i) => { if (keep[p.id]) setQ('g', i, p.ss, keep[p.id]); });
  const pq = $('#pq'); pq.oninput = () => filt(pq, '.it');
  if ($('#cq')) { const cq = $('#cq'); cq.oninput = () => filt(cq, '#cl div'); filt(cq, '#cl div'); $$('#cl div').forEach(x => x.onclick = () => { remember(); G.client = x.dataset.id; G.site = ''; G.newSite = false; giveLoad().catch(fail); }); }
  if ($('#chg')) $('#chg').onclick = () => { remember(); G.client = ''; G.site = ''; giveRender(); };
  if ($('#ncOpen')) $('#ncOpen').onclick = () => { remember(); G.newClient = true; G.client = ''; G.newSite = true; giveRender(); };
  if ($('#ncBack')) $('#ncBack').onclick = () => { remember(); G.newClient = false; G.newSite = false; giveRender(); };
  if ($('#nsOpen')) $('#nsOpen').onclick = () => { remember(); G.newSite = true; G.site = ''; giveRender(); };
  $$('[data-site]').forEach(x => x.onclick = () => { remember(); G.site = x.dataset.site; G.newSite = false; giveRender(); });
  $$('[data-wd]').forEach(x => x.onclick = () => { const i = Number(x.dataset.wd); G.week = G.week.includes(i) ? G.week.filter(y => y !== i) : [...G.week, i]; x.classList.toggle('on'); });
  $$('.q input').forEach(x => x.addEventListener('input', giveUpd));
  $('#save').onclick = giveSave; giveUpd();
}
function remember() {
  if (!G.d) return; G.keep = {}; G.d.products.forEach((p, i) => { if ($('#gp' + i)) { const q = qOf('g', i, p.ss); if (q > 0) G.keep[p.id] = q; } });
  if ($('#dt')) G.date = $('#dt').value;
  if ($('#ncName')) { G.ncName = $('#ncName').value; G.ncPhone = $('#ncPhone').value; }
}
function giveUpd() {
  const short = []; let bad = false;
  G.d.products.forEach((p, i) => {
    const q = qOf('g', i, p.ss); const okNum = Number.isInteger(q) && q >= 0; const over = okNum && q > Math.max(0, p.free);
    $$('#gs' + i + ',#gp' + i).forEach(x => x.classList.toggle('bad', !okNum || over)); $('#row' + i).classList.toggle('over', over);
    if (!okNum) bad = true; if (over) short.push({ pid: p.id, name: p.name, ss: p.ss, need: q - Math.max(0, p.free) });
  });
  const w = $('#short');
  if (short.length) {
    w.innerHTML = '⚠ Omborda yetmaydi:<br>' + short.map(s => esc(s.name) + ' — ' + qt(s.need, s.ss) + ' kam').join('<br>')
      + (G.d.role === 'admin' ? '<button class="btn alt" id="toBorrow">🤝 Ta’minotchidan olish</button>' : '<br><i>Adminga ayting — ta’minotchidan oladi.</i>');
    w.style.display = 'block';
    if ($('#toBorrow')) $('#toBorrow').onclick = () => { remember(); B.need = Object.fromEntries(short.map(s => [s.pid, s.need])); B.back = true; borrowLoad().catch(fail); };
  } else w.style.display = 'none';
  return !bad && !short.length;
}
async function giveSave() {
  showErr('');
  if (!giveUpd()) return showErr('Sonlarni tuzating: omborda bordan ko‘p yoki noto‘g‘ri yozilgan');
  remember();
  if (!Object.keys(G.keep).length) return showErr('Hech narsa yozilmadi');
  const body = { rid: G.rid, qty: G.keep, date: $('#dt').value };
  if (!G.d.rental) {
    if (G.newClient) { if (!(G.ncName || '').trim()) return showErr('Mijoz ismini yozing'); body.newClient = { name: G.ncName.trim(), phone: (G.ncPhone || '').trim() }; }
    else if (!G.client) return showErr('Mijozni tanlang'); else body.clientId = G.client;
    if (G.newSite) { const n = ($('#nsName') ? $('#nsName').value : '').trim(); if (!n) return showErr('Obyekt nomini yozing'); body.newSite = { name: n }; }
    else if (!G.site) return showErr('Obyektni tanlang'); else body.siteId = G.site;
    body.weekOff = G.week.slice().sort();
  }
  const b = $('#save'); b.disabled = true; b.textContent = 'Saqlanmoqda…';
  try { await api('/api/give-save', body); if (W) W.close(); else b.textContent = '✅ Yozildi'; }
  catch (x) { showErr(x.message); b.disabled = false; b.textContent = '✅ Saqlash'; }
}

// ================= TA'MINOTCHIDAN OLISH (admin) =================
const B = { sup: P.get('sup') || '', d: null, need: null, back: false };
async function borrowLoad() { B.d = await api('/api/borrow-info', { sup: B.sup }); borrowRender(); }
function borrowRender() {
  const d = B.d; const need = B.need || {};
  let h = '<h3>📥 Ta’minotchidan olish</h3><div class="sub">Faqat admin · egasining narxi yoziladi (pulsiz bo‘lsa 0)</div><div class="lab">Ta’minotchi</div><div class="chips">'
    + d.suppliers.map(s => '<span data-sup="' + s.id + '" class="' + (s.id === B.sup ? 'on' : '') + '">' + esc(s.name) + '</span>').join('') + '</div>';
  if (!d.suppliers.length) h += '<p class="sub">Ta’minotchi yo‘q — ilovada qo‘shing (🤝 Ta’minotchilar).</p>';
  if (B.sup) {
    const ps = d.products.slice().sort((a, b) => (need[b.id] ? 1 : 0) - (need[a.id] ? 1 : 0));
    h += '<div class="lab">Nima olindi?</div><input class="t" id="bq" placeholder="🔍 Qidirish…">'
      + ps.map(p => { const i = d.products.indexOf(p); return '<div class="it' + (p.sub ? ' sub' : '') + '" data-n="' + esc(p.name.toLowerCase()) + '"><div><b>' + (p.sub ? '↳ ' : '') + esc(p.name) + '</b><small>narx: ' + esc(p.unit) + (p.price !== null ? ' · oldingisi' : '') + '</small></div><div class="q">' + qInputs('b', i, p.ss)
        + '<input class="price" id="bpr' + i + '" inputmode="numeric" placeholder="narx"></div></div>'; }).join('')
      + '<div class="row">Sana: <input type="date" id="bdt" value="' + d.today + '" max="' + d.today + '"></div>'
      + '<div class="err" id="err"></div><button class="btn" id="bsave">✅ Olinganini saqlash</button>';
  }
  if (B.back) h += '<button class="btn sec" id="bback">← Shartnomaga qaytish</button>';
  $('#app').innerHTML = h; scrollTo(0, 0);
  $$('[data-sup]').forEach(x => x.onclick = () => { B.sup = x.dataset.sup; borrowLoad().catch(fail); });
  if ($('#bback')) $('#bback').onclick = () => giveRender();
  if (!B.sup) return;
  const bq = $('#bq'); bq.oninput = () => filt(bq, '.it');
  d.products.forEach((p, i) => { if (need[p.id]) setQ('b', i, p.ss, need[p.id]); if (p.price !== null) $('#bpr' + i).value = p.price; });
  $('#bsave').onclick = borrowSave;
}
async function borrowSave() {
  showErr(''); const lines = [];
  for (const [i, p] of B.d.products.entries()) {
    const q = qOf('b', i, B.d.products[i].ss); if (!Number.isInteger(q) || q < 0) return showErr(p.name + ': soni noto‘g‘ri');
    if (!q) continue;
    const pr = $('#bpr' + i).value.trim().replace(/\\s/g, '');
    if (pr === '') return showErr(p.name + ': egasining narxini yozing (pulsiz bo‘lsa 0)');
    if (!/^\\d+$/.test(pr)) return showErr(p.name + ': narx faqat raqam');
    lines.push({ pid: p.id, qty: q, price: Number(pr) });
  }
  if (!lines.length) return showErr('Hech narsa yozilmadi');
  const b = $('#bsave'); b.disabled = true; b.textContent = 'Saqlanmoqda…';
  try {
    await api('/api/borrow-save', { sup: B.sup, date: $('#bdt').value, lines });
    if (B.back) { B.need = null; await giveLoad(); } else if (W) W.close(); else b.textContent = '✅ Yozildi';
  } catch (x) { showErr(x.message); b.disabled = false; b.textContent = '✅ Olinganini saqlash'; }
}

// ================= TA'MINOTCHIGA QAYTARISH (admin, v1.0.29) =================
const R = { sup: P.get('sup') || '', d: null };
async function retLoad() { R.d = await api('/api/supret-info', { sup: R.sup }); retRender(); }
function retRender() {
  const d = R.d;
  let h = '<h3>📤 Ta’minotchiga qaytarish</h3><div class="sub">Faqat admin · eng oldin olinganidan boshlab yopiladi</div><div class="lab">Ta’minotchi</div><div class="chips">'
    + d.suppliers.map(s => '<span data-sup="' + s.id + '" class="' + (s.id === R.sup ? 'on' : '') + '">' + esc(s.name) + '</span>').join('') + '</div>';
  if (R.sup && !d.items.length) h += '<p class="sub">Undan olingan, qaytmagan narsa yo‘q.</p>';
  if (R.sup && d.items.length) {
    h += '<button class="btn sec" id="rall">✓ Hammasi (omborda bo‘shi)</button><div class="lab">Nima qaytarildi?</div>'
      + d.items.map((p, i) => '<div class="it" id="rrow' + i + '"><div><b>' + esc(p.name) + '</b><small>undan olingan: ' + qt(p.left, p.ss) + ' · omborda bo‘sh: ' + qt(p.free, p.ss) + '</small></div><div class="q">' + qInputs('r', i, p.ss) + '</div></div>').join('')
      + '<div class="row">Sana: <input type="date" id="rdt" value="' + d.today + '" min="' + d.min + '" max="' + d.today + '"></div>'
      + '<div class="err" id="err"></div><button class="btn" id="rsave">✅ Qaytarishni saqlash</button>';
  }
  $('#app').innerHTML = h;
  $$('[data-sup]').forEach(x => x.onclick = () => { R.sup = x.dataset.sup; retLoad().catch(fail); });
  if (!R.sup || !d.items.length) return;
  $('#rall').onclick = () => d.items.forEach((p, i) => setQ('r', i, p.ss, Math.min(p.left, p.free)));
  $$('.q input').forEach(x => x.addEventListener('input', retUpd));
  $('#rsave').onclick = retSave;
}
function retUpd() {
  let ok = true;
  R.d.items.forEach((p, i) => { const q = qOf('r', i, p.ss); const bad = !Number.isInteger(q) || q < 0 || q > Math.min(p.left, p.free); $$('#rs' + i + ',#rp' + i).forEach(x => x.classList.toggle('bad', bad)); $('#rrow' + i).classList.toggle('over', bad); if (bad) ok = false; });
  return ok;
}
async function retSave() {
  showErr('');
  if (!retUpd()) return showErr('Sonlarni tuzating: undan olinganidan yoki omborda bo‘sh turganidan ko‘p');
  const qty = {}; R.d.items.forEach((p, i) => { const q = qOf('r', i, p.ss); if (q > 0) qty[p.id] = q; });
  if (!Object.keys(qty).length) return showErr('Hech narsa yozilmadi');
  const b = $('#rsave'); b.disabled = true; b.textContent = 'Saqlanmoqda…';
  try { await api('/api/supret-save', { sup: R.sup, date: $('#rdt').value, qty }); if (W) W.close(); else b.textContent = '✅ Yozildi'; }
  catch (x) { showErr(x.message); b.disabled = false; b.textContent = '✅ Qaytarishni saqlash'; }
}

(location.pathname.endsWith('/supret') ? retLoad() : location.pathname.endsWith('/borrow') ? borrowLoad() : giveLoad()).catch(fail);
</script></body></html>`;

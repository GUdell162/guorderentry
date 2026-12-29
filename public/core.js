// Shared helpers, the page shell and the router. Plain JavaScript, no build step.
// Add a page: put a function in OD.PAGES (in any file) and, if it should have a menu link, an entry in OD.NAV below.
window.OD = (function () {
'use strict';
const OD = { ME: null, PAGES: {}, S: {} };
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const num = v => { if (typeof v === 'number') return isFinite(v) ? v : null; const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : null; };
const nsku = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const ymd = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = () => ymd(new Date());
const fmtD = s => { if (!s) return ''; const d = new Date(s + 'T00:00:00'); return isNaN(d) ? s : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };
const isAdmin = () => OD.ME && OD.ME.role === 'admin';
Object.assign(OD, { $, esc, money, round2, num, nsku, ymd, today, fmtD, isAdmin });

/* ---- order statuses, as MarketTime names them ---- */
OD.STATUS_CLASS = { INCOMPLETE: 'bad', OPEN: 'acc', QUOTE: 'warn', TRANSMITTED: 'acc', CANCELLED: 'bad', CONFIRMED: 'good', PAID: 'good', 'REP PAID': 'good', COMPLETE: 'good' };
OD.statusChip = s => `<span class="chip ${OD.STATUS_CLASS[s] || ''}">${esc(s)}</span>`;
OD.editable = o => isAdmin() || ['INCOMPLETE', 'OPEN', 'QUOTE'].includes(o.status);

/* ---- server calls ---- */
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && OD.ME) { OD.ME = null; render(); }
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j;
}
OD.GET = u => api('GET', u); OD.POST = (u, b) => api('POST', u, b || {}); OD.DEL = u => api('DELETE', u);

/* ---- small UI pieces ---- */
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3500); }
OD.toast = toast; OD.fail = e => toast((e && e.message) || 'Something went wrong');
OD.modal = (html, wide) => { const m = $('#modal'); m.innerHTML = `<div class="dlg${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`; m.hidden = false; const f = m.querySelector('[autofocus]'); if (f) f.focus(); };
OD.closeModal = () => { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; };
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') OD.closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') OD.closeModal(); });
OD.confirmClick = (btn, label, fn) => { btn.onclick = () => { if (!btn.dataset.s) { btn.dataset.s = 1; btn.dataset.t = btn.textContent; btn.textContent = label || 'Click again to confirm'; setTimeout(() => { delete btn.dataset.s; btn.textContent = btn.dataset.t; }, 4000); return; } fn(); }; };

/* ---- autocomplete: wrap an <input> in <div class="sg"> ---- */
OD.suggest = (input, getItems, onPick) => {
  const wrap = input.closest('.sg'); const box = document.createElement('div'); box.className = 'sgl'; box.hidden = true; wrap.appendChild(box);
  let items = [], idx = -1;
  const paint = () => { box.hidden = !items.length; box.innerHTML = items.map((it, i) => `<div class="sgi${i === idx ? ' on' : ''}" data-i="${i}"><b>${esc(it.label)}</b><span>${esc(it.sub || '')}</span></div>`).join(''); };
  const show = () => { items = getItems(input.value) || []; idx = items.length ? 0 : -1; paint(); };
  const pick = i => { const it = items[i]; box.hidden = true; if (it) onPick(it, input); };
  input.addEventListener('input', show); input.addEventListener('focus', show);
  input.addEventListener('keydown', e => {
    if (box.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { idx = Math.min(idx + 1, items.length - 1); paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { idx = Math.max(idx - 1, 0); paint(); e.preventDefault(); }
    else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); pick(idx); }
    else if (e.key === 'Escape') { box.hidden = true; e.stopPropagation(); }
  });
  box.addEventListener('mousedown', e => { const el = e.target.closest('.sgi'); if (el) { e.preventDefault(); pick(+el.dataset.i); } });
  input.addEventListener('blur', () => setTimeout(() => box.hidden = true, 120));
};

/* ---- reading files in the browser ---- */
const loadScript = src => new Promise((ok, no) => { if (loadScript[src]) return ok(); const s = document.createElement('script'); s.src = src; s.onload = () => { loadScript[src] = 1; ok(); }; s.onerror = () => no(new Error('Could not load a helper library. Check your internet connection.')); document.head.appendChild(s); });
const toB64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
async function shrinkImage(file) { // phone photos are huge; Claude accepts up to 5 MB per image
  const bmp = await createImageBitmap(file), k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return toB64(await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.88)));
}
OD.sheetToText = async file => { await loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'); const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' }); return wb.SheetNames.map(n => XLSX.utils.sheet_to_csv(wb.Sheets[n])); };
OD.fileToPayload = async file => { // -> what the server's /api/import expects
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (file.type.startsWith('image/') || /^(jpe?g|png|webp|gif)$/.test(ext)) return { mime: 'image/jpeg', data_b64: await shrinkImage(file) };
  if (ext === 'pdf') return { mime: 'application/pdf', data_b64: await toB64(file) };
  if (/^(xlsx|xls|xlsm|ods)$/.test(ext)) return { text: (await OD.sheetToText(file)).map((t, i) => '## Sheet ' + (i + 1) + '\n' + t).join('\n\n') };
  let t = await file.text();
  if (/^html?$/.test(ext)) t = new DOMParser().parseFromString(t, 'text/html').body.textContent || '';
  return { text: t };
};
function parseDelim(text, d) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === d) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch;
  }
  row.push(cur); rows.push(row); return rows.filter(r => r.some(c => String(c).trim()));
}
const splitRows = text => { text = String(text || '').trim(); if (!text) return []; const first = text.split(/\r?\n/).find(l => l.trim()) || ''; const r = first.includes('\t') ? parseDelim(text, '\t') : first.includes(',') ? parseDelim(text, ',') : first.includes(';') ? parseDelim(text, ';') : text.split(/\r?\n/).filter(l => l.trim()).map(l => l.trim().split(/\s{2,}/)); return r.map(x => x.map(c => String(c).trim())); };
OD.splitRows = splitRows;
function mapHeader(r) {
  const m = {};
  r.forEach((c, i) => {
    const t = String(c).toLowerCase().trim(); if (!t) return;
    if (/^new\b/.test(t) && /(price|cost|whsl|wholesale)/.test(t)) {
      const k = /salon/.test(t) ? 'new_salon' : 'new_price'; if (m[k] == null) m[k] = i;
      const d = t.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/); if (d && !m.new_eff) { const y = +d[3] < 100 ? 2000 + +d[3] : +d[3]; m.new_eff = `${y}-${String(+d[1]).padStart(2, '0')}-${String(+d[2]).padStart(2, '0')}`; }
      return;
    }
    if (m.sku == null && /^(sku|item\s*(#|no\.?|number|code|id)?|code|style(\s*(#|no\.?))?|part\s*(#|no\.?|number)?|product\s*(code|id|#|number)|model(\s*#)?)$/.test(t)) m.sku = i;
    else if (m.name == null && /^(name|description|desc\.?|item\s*name|item\s*description|product(\s*name|\s*description)?|title)$/.test(t)) m.name = i;
    else if (m.upc == null && /^(upc|barcode|ean|gtin)(\s*(code|#))?$/.test(t)) m.upc = i;
    else if (m.msrp == null && /^(msrp|retail|srp|suggested\s*retail|retail\s*price)$/.test(t)) m.msrp = i;
    else if (m.min_qty == null && m.inner_pack == null && /^min\.?\s*(&|and|\/)\s*inner/.test(t)) { m.min_qty = i; m.inner_pack = i; } // one column that is both the minimum and the order multiple
    else if (m.min_qty == null && /^(min\.?\s*(qty|quantity)|minimum(\s*qty)?|moq|min\.?\s*order(\s*qty)?)$/.test(t)) m.min_qty = i;
    else if (m.inner_pack == null && /^(inner\s*pack|inner|inner\s*qty|inner\s*pk)$/.test(t)) m.inner_pack = i;
    else if (m.case_pack == null && /^(case\s*pack|case\s*qty|case\s*size|cs\s*pack|pack\s*size|master\s*pack|qty\s*(per|\/)\s*case)$/.test(t)) m.case_pack = i;
    else if (m.volume == null && /^volume\s*(price|cost)/.test(t)) m.volume = i;
    else if (m.partner == null && /^partner\s*(price|cost)/.test(t)) m.partner = i;
    else if (m.pallet_qty == null && /pallet/.test(t)) m.pallet_qty = i;
    else if (m.size == null && /^(size|sizes|item\s*size|product\s*size|volume|weight|size\s*\/\s*oz)$/.test(t)) m.size = i;
    else if (m.category == null && /^(category|dept|department|group|line|product\s*line)$/.test(t)) m.category = i;
    else if (m.salon == null && /salon/.test(t) && /(price|cost|whsl|wholesale|^salon$)/.test(t)) m.salon = i;
    else if (m.unit == null && /^(uom|unit|unit\s*of\s*measure|u\/m|pack)$/.test(t)) m.unit = i;
  });
  let best = -1, bs = 0;
  r.forEach((c, i) => { const t = String(c).toLowerCase(); if (/^new\b/.test(t.trim()) || !/(price|cost|wholesale|whsl)/.test(t) || /(msrp|retail|srp|suggested|\bmap\b|salon|volume|partner)/.test(t)) return; const sc = /(distributor|dealer)/.test(t) ? 3 : /(wholesale|whsl|net|your|unit)/.test(t) ? 2 : 1; if (sc > bs) { bs = sc; best = i; } });
  if (best >= 0) m.price = best; return m;
}
OD.parseTable = text => { // spreadsheet text -> [{sku,name,size,unit,case_pack,inner_pack,pallet_qty,price,salon,new_price,new_salon,new_eff,category,no_discount,...}], finding the header row and the columns by name
  let rows = splitRows(text); if (!rows.length) return null;
  let cm = null, hi = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) { const m = mapHeader(rows[i]); if (m.sku != null && m.price != null) { cm = m; hi = i; break; } }
  let body;
  if (cm) body = rows.slice(hi + 1);
  else { const w = Math.max(...rows.slice(0, 5).map(r => r.length)); if (w < 2) return null; body = rows; cm = w >= 3 ? { sku: 0, name: 1, price: w - 1 } : { sku: 0, price: 1 }; }
  const out = [], at = (r, k) => (cm[k] != null ? r[cm[k]] || '' : '');
  const pn = v => { const n = num(v); return n != null && n > 0 ? n : null; };
  const slash = (v, side) => { const m = String(v == null ? '' : v).trim().match(/^(\d+)\s*\/\s*(\d+)$/); return m ? pn(m[side + 1]) : pn(v); }; // "6/1" = minimum 6, inner pack 1
  let cat = '', nod = false;
  for (const r of body) {
    const sku = (r[cm.sku] || '').trim(), price = num(r[cm.price]);
    if (!sku || price == null || price < 0) {
      // a section heading row ("HARD WAX BEADS", "WARMERS * No Line Discount"): one text cell, anything else blank or 0
      const cells = r.map(c => String(c).trim()).filter(c => c && !/^0(\.0+)?$/.test(c));
      if (cells.length === 1 && /[A-Za-z]/.test(cells[0]) && cm.sku != null) { nod = /no\s*line\s*d/i.test(cells[0]); cat = cells[0].replace(/\*?\s*no\s*line\s*d\w*\s*\*?/i, '').replace(/[*]+/g, '').replace(/\s+/g, ' ').trim(); }
      continue;
    }
    const row = { sku, name: at(r, 'name'), size: at(r, 'size'), price: round2(price), upc: at(r, 'upc'), msrp: num(at(r, 'msrp')), min_qty: slash(at(r, 'min_qty'), 0), inner_pack: slash(at(r, 'inner_pack'), 1), case_pack: pn(at(r, 'case_pack')), pallet_qty: pn(at(r, 'pallet_qty')), unit: at(r, 'unit'), salon: num(at(r, 'salon')), volume: num(at(r, 'volume')), partner: num(at(r, 'partner')), category: at(r, 'category') || cat, no_discount: nod };
    // for the Ardell colour-solution sections, a name that never mentions its section ("Bottle" under GRAY MAGIC, "Light Brown Hair Fiber" under THICKFX) gets the section's brand put in front
    if (cat && !at(r, 'category') && row.name && /^(thickfx|gray magic|unred|lock-in blonde|fastcolor accelerator|red gold corrector plus|777 perfector plus|colour off color stain remover)\b/i.test(cat)) {
      const brand = cat.split(/\s+-\s+/)[0].trim(), words = brand.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2), nm = row.name.toLowerCase();
      if (words.length && !words.some(w => nm.includes(w))) { const nice = brand === brand.toUpperCase() ? brand.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\bThickfx\b/, 'ThickFX').replace(/\bUnred\b/, 'UnRed') : brand; row.name = nice + ' ' + row.name + (row.size && /^bottle$/i.test(row.name) ? ' ' + row.size : ''); row.name_prefixed = true; }
    }
    const np = pn(at(r, 'new_price')), ns = pn(at(r, 'new_salon'));
    if (np) row.new_price = round2(np); if (ns) row.new_salon = round2(ns); if ((np || ns) && cm.new_eff) row.new_eff = cm.new_eff;
    out.push(row);
  }
  return out.length ? out : null;
};
OD.productLabel = p => { // name + size + UOM + case pack + pallet qty merged into one line: "All Purpose Honee (Soft Wax) 14 oz 24/cs"
  const u = String(p.unit || '').trim(), showU = u && !/^(ea|each|eaches)$/i.test(u), size = String(p.size || '').trim(), name = String(p.name || '').trim();
  return [name, size && !name.toLowerCase().replace(/\s+/g, '').includes(size.toLowerCase().replace(/\s+/g, '')) ? size : '', showU ? u : '', p.case_pack > 1 ? p.case_pack + '/cs' : '', p.pallet_qty > 0 ? p.pallet_qty + '/plt' : ''].filter(Boolean).join(' ');
};
OD.parseQty = text => { // "SKU qty" rows from a list or spreadsheet -> [{sku, qty}]
  const out = [];
  splitRows(text).forEach(r => {
    let sku = r[0] || '', qty = null;
    for (const c of r.slice(1)) { const n = num(c); if (n != null && /\d/.test(c)) { qty = n; break; } }
    if (r.length === 1) { const m = sku.match(/^(.*?)[\s,;\t]+[x×]?\s*(\d+(?:\.\d+)?)$/i); if (m) { sku = m[1]; qty = +m[2]; } }
    if (sku && qty > 0) out.push({ sku: sku.trim(), qty });
  });
  return out;
};
OD.dropzone = (drop, input, onFiles) => {
  drop.onclick = () => input.click(); drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
  input.onchange = () => { onFiles([...input.files]); input.value = ''; };
  ['dragenter', 'dragover'].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => onFiles([...e.dataTransfer.files]));
};
OD.download = (name, rows) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n')], { type: 'text/csv' })); a.download = name; a.click(); };
OD.periodRange = p => {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), f = (a, b) => [ymd(a), ymd(b)];
  return { '30d': () => f(new Date(y, m, n.getDate() - 30), n), '90d': () => f(new Date(y, m, n.getDate() - 90), n), month: () => f(new Date(y, m, 1), new Date(y, m + 1, 0)), last: () => f(new Date(y, m - 1, 1), new Date(y, m, 0)), quarter: () => { const q = Math.floor(m / 3) * 3; return f(new Date(y, q, 1), new Date(y, q + 3, 0)); }, ytd: () => f(new Date(y, 0, 1), n), '12m': () => f(new Date(y - 1, m, n.getDate()), n), all: () => ['', ''] }[p]();
};

/* ---- shell and routing ---- */
OD.NAV = () => isAdmin()
  ? [['orders', 'View Orders'], ['shop', 'New Order'], ['import', 'Import'], ['customers', 'Customers'], ['manufacturers', 'Manufacturers'], ['items', 'Items'], ['pricelists', 'Price Codes'], ['commissions', 'Commissions'], ['reports', 'Reports'], ['team', 'Team']]
  : [['shop', 'New Order'], ['orders', 'View Orders'], ['import', 'Import'], ['customers', 'Customers'], ['manufacturers', 'Manufacturers'], ['items', 'Items'], ['reports', 'Reports']];
const PARENT = { editorder: 'orders', checkout: 'shop', pricelist: 'pricelists' };
const route = () => { const p = (location.hash.replace(/^#\/?/, '') || '').split('/'); return { page: p[0] || '', arg: p[1] }; };
OD.go = h => { location.hash = '#/' + h; };

function render() {
  const app = $('#app');
  if (!OD.ME) {
    app.innerHTML = `<div class="login"><h1 style="margin-bottom:14px"><span class="brand">Order<i>desk</i></span></h1><form class="panel" id="lf"><label>Email<input type="email" id="le" required autofocus></label><label>Password<input type="password" id="lp" required></label><button class="btn pri">Sign in</button><div id="lerr" class="chip bad" hidden></div></form></div>`;
    $('#lf').onsubmit = async e => { e.preventDefault(); try { await OD.POST('/api/login', { email: $('#le').value, password: $('#lp').value }); OD.ME = await OD.GET('/api/me'); location.hash = isAdmin() ? '#/orders' : '#/shop'; render(); } catch (er) { const x = $('#lerr'); x.hidden = false; x.textContent = er.message; } };
    return;
  }
  const nav = OD.NAV(); let { page, arg } = route();
  if (!OD.PAGES[page] || (!nav.some(n => n[0] === page) && !PARENT[page])) page = nav[0][0];
  const on = PARENT[page] || page;
  app.innerHTML = `<div class="top"><span class="brand">Order<i>desk</i></span>${nav.map(n => `<a href="#/${n[0]}" class="${on === n[0] ? 'on' : ''}">${n[1]}</a>`).join('')}<span class="sp"></span><span class="who">${esc(OD.ME.name)} · ${isAdmin() ? 'Agency admin' : 'Salesperson'}</span><button class="btn sm" id="lo">Sign out</button></div><div class="page" id="page"><div class="empty"><span class="spin"></span>Loading…</div></div>`;
  $('#lo').onclick = async () => { await OD.POST('/api/logout'); OD.ME = null; render(); };
  const tok = render.n = (render.n || 0) + 1; // ignore errors from a page the user has already left
  OD.PAGES[page]($('#page'), arg).catch(e => { if (tok === render.n) OD.fail(e); });
}
OD.render = render;
window.addEventListener('hashchange', () => { OD.closeModal(); if (OD.ME) render(); });
return OD;
})();

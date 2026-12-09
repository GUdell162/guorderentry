// Business logic: pricing, price list diffing, commission rates, matching imported documents, and Claude reading.
// Edit this file if your pricing rules or matching rules differ.
const db = require('./db');

const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const nsku = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const num = v => {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? n : null;
};
const today = () => new Date().toISOString().slice(0, 10);

/* ---------------- pricing ----------------
   For a store buying an item from a manufacturer, highest priority first:
   1. the store's own price for that item
   2. the price on the store's price list with that manufacturer, less its % discount
   3. the item's base price, less the same discount                                  */
function priceResolver(customerId) {
  const own = new Map(), accts = new Map(), lists = new Map();
  if (customerId) {
    db.all('SELECT item_id,price FROM customer_prices WHERE customer_id=?', customerId).forEach(r => own.set(r.item_id, r.price));
    db.all('SELECT a.*,l.name list_name FROM customer_accounts a LEFT JOIN price_lists l ON l.id=a.price_list_id WHERE a.customer_id=?', customerId).forEach(a => {
      accts.set(a.manufacturer_id, a);
      if (a.price_list_id && !lists.has(a.price_list_id)) {
        const m = new Map(); db.all('SELECT item_id,price FROM price_list_items WHERE list_id=?', a.price_list_id).forEach(r => m.set(r.item_id, r.price));
        lists.set(a.price_list_id, m);
      }
    });
  }
  return item => {
    if (own.has(item.id)) return { price: own.get(item.id), source: 'Customer price' };
    const a = accts.get(item.manufacturer_id), mult = 1 - ((a && a.discount_pct) || 0) / 100, disc = a && a.discount_pct ? ` -${a.discount_pct}%` : '';
    const lp = a && a.price_list_id && lists.get(a.price_list_id);
    if (lp && lp.has(item.id)) return { price: round2(lp.get(item.id) * mult), source: a.list_name + disc };
    return { price: round2(item.base_price * mult), source: 'Base price' + disc };
  };
}

/* ---------------- price list diff (one manufacturer at a time) ----------------
   target: 'base' (the items' base prices), 'new' (a list that does not exist yet) or a price list id. */
function diffPrices(mfrId, target, rows, adjustPct) {
  const items = db.all('SELECT id,sku,name,base_price FROM items WHERE manufacturer_id=?', mfrId);
  const bySku = new Map(items.map(p => [nsku(p.sku), p]));
  const cur = new Map();
  if (target === 'base') items.forEach(p => cur.set(nsku(p.sku), { sku: p.sku, name: p.name, price: p.base_price }));
  else if (target !== 'new') {
    db.all('SELECT p.sku,p.name,i.price FROM price_list_items i JOIN items p ON p.id=i.item_id WHERE i.list_id=?', Number(target)).forEach(r => cur.set(nsku(r.sku), r));
  }
  const seen = new Set(), out = { changed: [], added: [], same: [], missing: [] };
  const mult = 1 + (Number(adjustPct) || 0) / 100;
  [...rows].reverse().forEach(r => { // later rows win when a SKU repeats
    const k = nsku(r.sku);
    if (!k || seen.has(k)) return;
    seen.add(k);
    const price = round2((num(r.price) || 0) * mult), old = cur.get(k);
    const row = { sku: String(r.sku).trim(), name: r.name || '', unit: r.unit || '', upc: r.upc || '', msrp: num(r.msrp), min_qty: num(r.min_qty), price, old: old ? old.price : null, inCatalog: bySku.has(k) };
    if (!old) out.added.push(row); else if (Math.abs(old.price - price) > 0.004) out.changed.push(row); else out.same.push(row);
  });
  Object.keys(out).forEach(k => out[k].reverse());
  cur.forEach((v, k) => { if (!seen.has(k)) out.missing.push({ sku: v.sku, name: v.name, old: v.price }); });
  return out;
}

/* ---------------- commission rates ---------------- */
function rateMap() { const m = new Map(); db.all('SELECT * FROM commission_rates').forEach(r => m.set(r.rep_id + '|' + r.manufacturer_id, r.rate)); return m; }
const rateFor = (m, repId, mfrId) => (m.has(repId + '|' + mfrId) ? m.get(repId + '|' + mfrId) : (m.get(repId + '|0') || 0));

/* ---------------- matching imported documents ---------------- */
const strip = s => String(s || '').toLowerCase().replace(/\b(the|inc|llc|co|company|ltd|corp|shop|store)\b/g, '').replace(/[^a-z0-9]/g, '');
function matchBy(rows, name) {
  const t = String(name || '').toLowerCase().trim(); if (!t) return null;
  const n = strip(t);
  return rows.find(c => c.name.toLowerCase() === t) || rows.find(c => n && strip(c.name) === n) || rows.find(c => n.length > 3 && (strip(c.name).includes(n) || n.includes(strip(c.name)))) || null;
}
const matchCustomer = name => matchBy(db.all('SELECT * FROM customers WHERE active=1'), name);
const matchManufacturer = name => matchBy(db.all('SELECT * FROM manufacturers WHERE active=1'), name);
function fuzzyItem(text, items) {
  const toks = String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);
  if (!toks.length) return null;
  let best = null, bs = 0;
  for (const p of items) {
    const pt = new Set((p.name + ' ' + p.sku).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1));
    let hit = 0; toks.forEach(w => { if (pt.has(w)) hit++; });
    const sc = hit / Math.max(toks.length, pt.size * 0.6);
    if (sc > bs) { bs = sc; best = p; }
  }
  return bs >= 0.55 ? best : null;
}
function matchLines(rawLines, customerId, hintMfrId) {
  const items = db.all('SELECT i.*,m.name mfr_name FROM items i JOIN manufacturers m ON m.id=i.manufacturer_id WHERE i.active=1 AND m.active=1');
  const bySku = new Map();
  items.forEach(p => { const k = nsku(p.sku); (bySku.get(k) || bySku.set(k, []).get(k)).push(p); });
  const resolve = priceResolver(customerId);
  return (rawLines || []).map(l => {
    const sku = String(l.sku || '').trim(), desc = String(l.description || l.name || '').trim(), hint = String(l.manufacturer || '');
    let cands = sku ? bySku.get(nsku(sku)) || [] : [], item = null, how = 'none';
    if (cands.length) {
      const pick = (hintMfrId && cands.find(c => c.manufacturer_id === hintMfrId)) || (hint && cands.find(c => strip(c.mfr_name) === strip(hint))) || cands[0];
      item = pick; how = cands.length > 1 && !hintMfrId && !hint ? 'guess' : 'exact';
    } else {
      const f = fuzzyItem(desc || sku, hintMfrId ? items.filter(i => i.manufacturer_id === hintMfrId) : items);
      if (f) { item = f; how = 'guess'; }
    }
    const sys = item ? resolve(item) : null;
    return {
      item_id: item ? item.id : null, manufacturer_id: item ? item.manufacturer_id : null, manufacturer: item ? item.mfr_name : hint,
      sku: item ? item.sku : sku, name: item ? item.name : desc, written: desc, qty: num(l.qty) || 1,
      doc_price: num(l.price), doc_amount: num(l.amount), price: sys ? sys.price : (num(l.price) || 0), price_source: sys ? sys.source : 'Not in catalog',
      match: how, unclear: !!l.unclear,
    };
  });
}

/* ---------------- Claude ---------------- */
function extractJson(text) {
  const t = String(text || '').trim();
  try { return JSON.parse(t); } catch (e) {}
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { try { return JSON.parse(fence[1]); } catch (e) {} }
  const a = t.search(/[\[{]/), b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {} }
  throw new Error('Claude did not return readable data. Try a clearer file.');
}
function prompts(kind) {
  const names = t => db.all(t).map(c => c.name).join('; ');
  const cust = names('SELECT name FROM customers WHERE active=1 LIMIT 400'), mfrs = names('SELECT name FROM manufacturers WHERE active=1');
  let cat = '';
  for (const p of db.all('SELECT i.sku,i.name,m.name mfr FROM items i JOIN manufacturers m ON m.id=i.manufacturer_id WHERE i.active=1')) {
    const l = p.mfr + ' | ' + p.sku + ' | ' + p.name + '\n';
    if (cat.length + l.length > 60000) { cat = ''; break; }
    cat += l;
  }
  const ctx = `Today is ${today()}.\nKnown customers: ${cust || '(none)'}\nKnown manufacturers: ${mfrs || '(none)'}\n` + (cat ? `Catalog (manufacturer | SKU | name):\n${cat}` : '');
  if (kind === 'order') return `You are reading a purchase order received by a sales agency from a retail store. It may be a photo of a handwritten order, a screenshot, a PDF, a spreadsheet or an email. It may include items from several manufacturers.
Extract the order. Reply with only JSON in this shape:
{"customer":string|null,"buyer":string|null,"poNumber":string|null,"date":"YYYY-MM-DD"|null,"shipBy":"YYYY-MM-DD"|null,"notes":string|null,"lines":[{"manufacturer":string|null,"sku":string|null,"description":string,"qty":number,"price":number|null,"unclear":boolean}]}
Rules: one entry per ordered item; copy SKUs exactly as written; qty is units ordered; price is the unit price only if the document shows one, else null; manufacturer is the brand or vendor if the document names it for that item, else null; set unclear true when handwriting or a poor scan leaves the SKU, description or quantity uncertain, and still give your best reading; customer is the store placing the order, not the seller (use the exact known customer name if it matches); buyer is the person at the store who placed it; do not invent items; ignore totals, tax and shipping. If an item clearly matches a catalog item use the catalog manufacturer and SKU.\n\n${ctx}`;
  if (kind === 'invoice') return `You are reading an invoice issued by a manufacturer to a retail store, received by a sales agency to calculate commission (PDF, photo, spreadsheet or email).
Reply with only JSON in this shape:
{"manufacturer":string|null,"invoiceNumber":string|null,"date":"YYYY-MM-DD"|null,"customer":string|null,"poNumber":string|null,"total":number|null,"lines":[{"sku":string|null,"description":string,"qty":number,"amount":number|null}]}
Rules: manufacturer is the company that issued the invoice (use the exact known manufacturer name if it matches); customer is the bill-to store (use the exact known customer name if it matches); total is the merchandise total BEFORE tax and freight if both are shown, else the invoice total; amount is the line total; do not invent values.\n\n${ctx}`;
  return `You are reading a wholesale price list (PDF, photo, spreadsheet or email).
Reply with only a JSON array: [{"sku":string,"name":string,"price":number,"unit":string|null,"upc":string|null,"msrp":number|null}]
Rules: price is the WHOLESALE unit price; if wholesale and MSRP/retail columns both exist use wholesale as price and retail as msrp; skip rows without a SKU or price; copy SKUs exactly; do not invent rows.`;
}
async function askClaude(kind, { text, mime, data_b64 }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw Object.assign(new Error('Set ANTHROPIC_API_KEY to enable reading files (see README).'), { status: 501 });
  const content = [];
  if (data_b64 && /^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: 'image', source: { type: 'base64', media_type: mime, data: data_b64 } });
  else if (data_b64 && mime === 'application/pdf') content.push({ type: 'document', source: { type: 'base64', media_type: mime, data: data_b64 } });
  if (text) content.push({ type: 'text', text: 'Document text:\n' + String(text).slice(0, 150000) });
  if (!content.length) throw Object.assign(new Error('Nothing readable in that file. Use an image, PDF, spreadsheet, CSV, email or text.'), { status: 400 });
  content.push({ type: 'text', text: prompts(kind) });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 8000, messages: [{ role: 'user', content }] }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((j.error && j.error.message) || 'Claude request failed'), { status: 502 });
  return extractJson((j.content || []).map(c => c.text || '').join(''));
}

module.exports = { round2, nsku, num, today, priceResolver, diffPrices, rateMap, rateFor, matchCustomer, matchManufacturer, matchLines, askClaude };

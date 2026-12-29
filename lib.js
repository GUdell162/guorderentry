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
   Terms: Distributor cost = items.base_price. Salon cost = items.salon_price (or Distributor cost x the manufacturer's "Salon multiple").
   Each store has an account per manufacturer: price level (Distributor or Salon), price list, % discount, and flags.
   For one item and one quantity the price comes from, in this order:
   1. Contract price: the store's own price for the item. It beats volume pricing and the price list.
   2. Otherwise the starting price: the store's price list price, or the Salon cost (Salon accounts), or the Distributor cost, less the account's % discount.
   3. Volume tiers (Distributor-level accounts that are not redistributors): the best tier for the item's TOTAL quantity on the order (duplicate lines merge).
      Accounts flagged "lowest volume price" always get the lowest tier, whatever the quantity.
   4. Deals: used only if they are lower than the result above. Deals never stack. A manufacturer's "deal cap" stops a deal going more than N% under Salon cost.
   Edit this function if your rules differ. `why` explains the price in words; `why_short` is the same without cost figures, for salespeople. */
/* One product line from the separate columns manufacturers supply: "All Purpose Honee (Soft Wax) 14 oz 24/cs" */
function productLabel(p) {
  const u = String(p.unit || '').trim(), showU = u && !/^(ea|each|eaches)$/i.test(u);
  const size = String(p.size || '').trim(), name = String(p.name || '').trim();
  return [name, size && !name.toLowerCase().replace(/\s+/g, '').includes(size.toLowerCase().replace(/\s+/g, '')) ? size : '', showU ? u : '', p.case_pack > 1 ? p.case_pack + '/cs' : '', p.pallet_qty > 0 ? p.pallet_qty + '/plt' : ''].filter(Boolean).join(' ');
}
/* price changes scheduled for a date (for example "new cost effective 8/15") take effect on that date */
function applyDuePriceChanges() {
  const due = db.all('SELECT * FROM price_changes WHERE effective<=? ORDER BY effective,id', today());
  if (!due.length) return;
  db.tx(() => due.forEach(c => {
    const col = c.kind === 'Salon cost' ? 'salon_price' : c.kind === 'Redistributor cost' ? 'redistributor_price' : c.kind === 'OTC cost' ? 'otc_price' : 'base_price', it = db.get(`SELECT ${col} p FROM items WHERE id=?`, c.item_id);
    if (it) { db.run(`UPDATE items SET ${col}=? WHERE id=?`, c.new_price, c.item_id); logPrice(c.item_id, c.kind, it.p > 0 ? it.p : null, c.new_price, 'Scheduled change effective ' + c.effective + (c.source ? '. ' + c.source : '')); }
    db.run('DELETE FROM price_changes WHERE id=?', c.id);
  }));
}
function priceResolver(customerId) {
  applyDuePriceChanges();
  const own = new Map(), accts = new Map(), lists = new Map(), tiers = new Map(), deals = new Map(), mfrs = new Map();
  db.all('SELECT id,salon_multiple,deal_cap_pct FROM manufacturers').forEach(m => mfrs.set(m.id, m));
  db.all('SELECT item_id,min_qty,price FROM price_tiers ORDER BY min_qty').forEach(t => (tiers.get(t.item_id) || tiers.set(t.item_id, []).get(t.item_id)).push(t));
  const td = today();
  db.all("SELECT * FROM deals WHERE active=1 AND (starts='' OR starts<=?) AND (ends='' OR ends>=?)", td, td).forEach(d => (deals.get(d.item_id) || deals.set(d.item_id, []).get(d.item_id)).push(d));
  if (customerId) {
    db.all('SELECT item_id,price FROM customer_prices WHERE customer_id=?', customerId).forEach(r => own.set(r.item_id, r.price));
    db.all('SELECT a.*,l.name list_name,l.discount_pct list_disc,l.discount2_pct list_disc2,l.base_list list_base FROM customer_accounts a LEFT JOIN price_lists l ON l.id=a.price_list_id WHERE a.customer_id=?', customerId).forEach(a => {
      accts.set(a.manufacturer_id, a);
      if (a.price_list_id && !lists.has(a.price_list_id)) {
        const m = new Map(); db.all('SELECT item_id,price FROM price_list_items WHERE list_id=?', a.price_list_id).forEach(r => m.set(r.item_id, r.price));
        lists.set(a.price_list_id, m);
      }
    });
  }
  const $ = n => '$' + (Number(n) || 0).toFixed(2);
  const resolve = (item, qty = 1) => {
    const m = mfrs.get(item.manufacturer_id) || {}, a = accts.get(item.manufacturer_id), lv = a && (a.list_base || a.price_level), level = ['Wholesale', 'Salon', 'Redistributor', 'OTC'].includes(lv) ? (lv === 'Salon' ? 'Wholesale' : lv) : 'Distributor';
    const salon = item.salon_price > 0 ? item.salon_price : (m.salon_multiple > 0 && item.base_price > 0 ? round2(item.base_price * m.salon_multiple) : 0);
    const dist = item.base_price > 0 ? item.base_price : (item.salon_price > 0 && m.salon_multiple > 0 ? round2(item.salon_price / m.salon_multiple) : 0);
    const exempt = !!item.no_discount, disc = exempt || !a ? 0 : a.discount_pct > 0 ? a.discount_pct : Math.round((1 - (1 - (a.list_disc || 0) / 100) * (1 - (a.list_disc2 || 0) / 100)) * 1e6) / 1e4, mult = 1 - disc / 100, dtag = '', dwhy = '';  // the account % is applied to the price but not spelled out in the price explanation
    const tl = (tiers.get(item.id) || []).map(t => ({ min_qty: t.min_qty, price: t.price }));
    const why = [], short = []; let price, source;
    if (own.has(item.id)) { price = own.get(item.id); source = 'Contract price'; why.push(`Contract price ${$(price)} set for this store`); short.push('Contract price'); }
    else {
      const lp = a && a.price_list_id && lists.get(a.price_list_id);
      if (lp && lp.has(item.id)) { price = round2(lp.get(item.id) * mult); source = a.list_name + dtag; why.push(`Price list "${a.list_name}" ${$(lp.get(item.id))}${dwhy}`); short.push(`Price list ${a.list_name}${dtag}`); }
      else if (level === 'Redistributor' && item.redistributor_price > 0) { price = round2(item.redistributor_price * mult); source = 'Redistributor cost' + dtag; why.push(`Redistributor account: Redistributor cost ${$(item.redistributor_price)}${dwhy}`); short.push('Redistributor price' + dtag); }
      else if (level === 'OTC' && item.otc_price > 0) { price = round2(item.otc_price * mult); source = 'OTC cost' + dtag; why.push(`OTC price list: ${$(item.otc_price)}${dwhy}`); short.push('OTC price' + dtag); }
      else if (level === 'Wholesale' && salon > 0) { price = round2(salon * mult); source = 'Wholesale cost' + dtag; why.push(`Wholesale price list: Wholesale cost ${$(salon)}${dwhy}`); short.push('Wholesale price' + dtag); }
      else { price = round2(dist * mult); source = 'Distributor cost' + dtag; why.push((level === 'Wholesale' ? 'Wholesale price list but no Wholesale cost is set, so Distributor cost ' : level === 'Redistributor' ? 'Redistributor price list but no Redistributor cost is set for this item, so Distributor cost ' : level === 'OTC' ? 'OTC price list but no OTC price is set for this item, so Distributor cost ' : 'Distributor cost ') + $(dist) + dwhy); short.push(level !== 'Distributor' ? 'Standard price' + dtag : 'Distributor price' + dtag); }
      if (tl.length) {
        if (level !== 'Distributor') { why.push('Volume tiers apply to the Distributor price list only'); }
        else if (a && a.redistributor) { why.push('Redistributor account: volume pricing does not apply'); short.push('Redistributor: no volume pricing'); }
        else {
          const best = a && a.volume_floor ? tl.reduce((x, y) => (y.price < x.price ? y : x)) : [...tl].reverse().find(t => qty >= t.min_qty);
          if (best && best.price < price - 0.004) {
            const old = source; price = best.price; source = `Volume ${best.min_qty}+`;
            why.push(a && a.volume_floor ? `Lowest volume price ${$(best.price)} (${best.min_qty}+) applies at any quantity for this account; beats ${old}` : `Volume tier ${best.min_qty}+ ${$(best.price)}: ${qty} units of this item on the order; beats ${old}`);
            short.push(a && a.volume_floor ? `Lowest volume price (${best.min_qty}+)` : `Volume tier ${best.min_qty}+ (${qty} units)`);
          } else if (!best) why.push(`Volume pricing starts at ${tl[0].min_qty} units (${qty} on this order)`);
        }
      }
    }
    // deals: only if lower; never stacked
    let bestDeal = null; const skipped = [];
    for (const d of deals.get(item.id) || []) {
      if (qty < d.min_qty) { skipped.push(`needs ${d.min_qty}+ units`); continue; }
      let dp = d.price > 0 ? d.price : (salon > 0 && d.pct_off_salon > 0 ? round2(salon * (1 - d.pct_off_salon / 100)) : 0); if (!dp) continue;
      if (m.deal_cap_pct > 0 && salon > 0) dp = Math.max(dp, round2(salon * (1 - m.deal_cap_pct / 100)));
      if (dp < price - 0.004) { if (!bestDeal || dp < bestDeal.price) bestDeal = { name: d.name, price: dp }; } else skipped.push(`${d.name} ${$(dp)} does not beat ${$(price)}`);
    }
    if (bestDeal) { why.push(`Deal "${bestDeal.name}" ${$(bestDeal.price)} beats ${source} ${$(price)}. Deals do not stack with other discounts`); short.push(`Deal: ${bestDeal.name}`); price = bestDeal.price; source = 'Deal: ' + bestDeal.name; }
    else if (skipped.length) why.push('Deal not used: ' + skipped.join('; '));
    return { price: round2(price), source, why: why.join('. '), why_short: short.join('. '), tiers: tl, tiers_apply: level === 'Distributor' && !(a && a.redistributor), level };
  };
  return resolve;
}

/* ---------------- order quantity rules ----------------
   An item can have a minimum quantity and an order multiple (inner pack / case). An order below the minimum, or between multiples,
   is raised to the next valid quantity and flagged so someone reviews it. */
function checkQty(item, qty) {
  const min = item.min_qty > 1 ? item.min_qty : 0, mult = item.qty_multiple > 1 ? item.qty_multiple : 0; let q = qty; const why = [];
  if (min && q < min) { q = min; why.push(`minimum is ${min}`); }
  if (mult && q % mult !== 0) { q = Math.ceil(q / mult) * mult; why.push(`sold in multiples of ${mult}`); }
  return { qty: q, flag: q !== qty ? `Raised from ${qty} to ${q}: ${why.join(', ')}. Please review.` : '' };
}

/* price a set of order lines [{item_id, qty}] for one store. Duplicate SKUs on the order are merged for volume tiers. */
const $v = n => '$' + (Number(n) || 0).toFixed(2);
function quoteLines(customerId, lines) {
  const resolve = priceResolver(customerId), items = new Map(), out = [];
  lines.forEach(l => { if (l.item_id && !items.has(l.item_id)) items.set(l.item_id, db.get('SELECT * FROM items WHERE id=?', l.item_id)); });
  const adj = lines.map(l => { const it = items.get(l.item_id); return it ? checkQty(it, num(l.qty) > 0 ? num(l.qty) : 0) : { qty: num(l.qty) || 0, flag: '' }; });
  const total = new Map(); lines.forEach((l, i) => total.set(l.item_id, (total.get(l.item_id) || 0) + adj[i].qty));
  lines.forEach((l, i) => {
    const it = items.get(l.item_id); if (!it) return out.push(null);
    const r = resolve(it, total.get(l.item_id));
    out.push({ item_id: it.id, sku: it.sku, qty: adj[i].qty, flag: adj[i].flag, price: r.price, price_source: r.source, why: r.why, why_short: r.why_short, tiers: r.tiers, total_qty: total.get(l.item_id), _tiers_apply: r.tiers_apply, _exempt: !!it.no_discount });
  });
  // volume price: once the order holds enough cases of a manufacturer's volume items, each of those items gets its volume price (if lower; no stacking)
  const vm = new Map(); items.forEach(it => { if (it.volume_price > 0 && !vm.has(it.manufacturer_id)) vm.set(it.manufacturer_id, db.get('SELECT volume_cases FROM manufacturers WHERE id=?', it.manufacturer_id)); });
  vm.forEach((m, mid) => {
    if (!(m && m.volume_cases > 0)) return;
    const seen = new Set(); let cases = 0;
    out.forEach((o, i) => { const it = items.get(lines[i].item_id); if (!o || !it || it.manufacturer_id !== mid || !(it.volume_price > 0) || seen.has(it.id)) return; seen.add(it.id); cases += o.total_qty / Math.max(1, it.case_pack || 1); });
    out.forEach((o, i) => {
      const it = items.get(lines[i].item_id); if (!o || !it || it.manufacturer_id !== mid || !(it.volume_price > 0) || !o._tiers_apply || o._exempt || o.price_source === 'Contract price') return;
      const need = m.volume_cases, vp = round2(it.volume_price);
      if (cases >= need && vp < o.price) { o.price = vp; o.price_source = 'Volume price'; o.why = `Volume price ${$v(vp)}: ${Math.round(cases * 10) / 10} cases on this order (${need} needed)`; o.why_short = `Volume price (${need}+ cases)`; }
      else if (cases < need && vp < o.price) { o.why = (o.why ? o.why + '. ' : '') + `Volume price ${$v(vp)} at ${need} cases on the order (${Math.round(cases * 10) / 10} so far)`; }
    });
  });
  out.forEach(o => { if (o) { delete o._tiers_apply; delete o._exempt; } });
  return out;
}
function logPrice(itemId, kind, oldP, newP, source) {
  if (newP == null || (oldP != null && Math.abs(oldP - newP) < 0.004)) return;
  db.run('INSERT INTO price_history(item_id,kind,old_price,new_price,changed,source) VALUES(?,?,?,?,?,?)', itemId, kind, oldP == null ? null : oldP, newP, today(), source || '');
}

/* ---------------- price list diff (one manufacturer at a time) ----------------
   target: 'base' (the items' base prices), 'new' (a list that does not exist yet) or a price list id. */
function diffPrices(mfrId, target, rows, adjustPct) {
  const items = db.all('SELECT id,sku,name,base_price FROM items WHERE manufacturer_id=?', mfrId);
  const bySku = new Map(items.map(p => [nsku(p.sku), p]));
  const cur = new Map();
  if (target === 'base') items.forEach(p => cur.set(nsku(p.sku), { sku: p.sku, name: p.name, price: p.base_price }));
  else if (target === 'salon') db.all('SELECT sku,name,salon_price FROM items WHERE manufacturer_id=? AND salon_price>0', mfrId).forEach(p => cur.set(nsku(p.sku), { sku: p.sku, name: p.name, price: p.salon_price }));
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
    const row = { sku: String(r.sku).trim(), name: r.name || '', unit: r.unit || '', upc: r.upc || '', msrp: num(r.msrp), min_qty: num(r.min_qty), size: r.size || '', case_pack: num(r.case_pack), inner_pack: num(r.inner_pack), pallet_qty: num(r.pallet_qty), category: r.category || '', no_discount: r.no_discount ? 1 : 0, price, old: old ? old.price : null, inCatalog: bySku.has(k) };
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
    const q0 = num(l.qty) || 1, sys = item ? resolve(item, checkQty(item, q0).qty) : null;
    return {
      item_id: item ? item.id : null, manufacturer_id: item ? item.manufacturer_id : null, manufacturer: item ? item.mfr_name : hint,
      sku: item ? item.sku : sku, name: item ? productLabel(item) : desc, written: desc, qty: num(l.qty) || 1,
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

module.exports = { round2, nsku, num, today, productLabel, applyDuePriceChanges, priceResolver, checkQty, quoteLines, logPrice, diffPrices, rateMap, rateFor, matchCustomer, matchManufacturer, matchLines, askClaude };

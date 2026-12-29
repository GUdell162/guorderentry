// Orders: View Orders, the shop (basket), checkout (one tab per manufacturer), edit order, print, and Import.
(function () {
'use strict';
const { $, esc, money, round2, num, nsku, today, fmtD, isAdmin, GET, POST, DEL, toast, fail, modal, closeModal, suggest, PAGES, go, statusChip } = OD;
const SHIP_METHODS = ['UPS Ground', 'FedEx Ground', 'USPS', 'LTL Freight', 'Customer Pickup', 'Best Way'];
const canEditPrice = () => isAdmin() || OD.ME.config.repPriceEdit;

/* ---------------- print / email ---------------- */
function orderHTML(o) {
  const L = o.lines || [], H = 'font:12px/1.35 Arial,Helvetica,sans-serif;color:#000';
  const lab = t => `<span style="background:#d3d3d3;font-weight:bold;padding:1px 5px">${t}</span>`;
  const cityLine = [o.mfr_city, o.mfr_state].filter(Boolean).join(', ') + (o.mfr_zip ? ' ' + o.mfr_zip : '');
  // the ship-to is the store's address unless the order names another location
  const ship = (o.ship_to || '').trim(), custAddr = String(o.customer_address || '').replace(/\n/g, '<br>');
  const party = (name, addr) => `<b>${esc(name)}</b><br>${addr}<div style="margin-top:22px"><b>Ph:</b> ${esc(o.customer_phone || '')}<br><b>Email:</b> ${esc(o.customer_email || '')}</div>`;
  const units = L.reduce((n, l) => n + (+l.qty || 0), 0), nl = L.length, f2 = n => (+n || 0).toFixed(2);
  const rows = L.map(l => `<tr><td style="border:1px solid #888;border-top:0;padding:1px 4px;text-align:right">${esc(l.qty)}</td><td style="border:1px solid #888;border-top:0;padding:1px 4px;white-space:nowrap">${esc(l.sku)}</td><td style="border:1px solid #888;border-top:0;padding:1px 4px">${esc(l.name)}${l.note ? `<div style="font-size:11px;color:#444">${esc(l.note)}</div>` : ''}</td><td style="border:1px solid #888;border-top:0;padding:1px 4px;text-align:center">${esc(l.upc || '')}</td><td style="border:1px solid #888;border-top:0;padding:1px 4px;text-align:center">${f2(l.price)}</td><td style="border:1px solid #888;border-top:0;padding:1px 4px;text-align:center">${esc(l.unit || o.mfr_uom || 'each')}</td><td style="border:1px solid #888;border-top:0;padding:1px 4px;text-align:right">${money(l.qty * l.price)}</td></tr>`).join('');
  const th = (t, al) => `<th style="border:1px solid #888;padding:1px 4px;text-align:${al || 'left'}">${t}</th>`;
  const table = o.order_type === 'summary' ? `<div style="border:1px solid #888;border-top:0;padding:8px"><b>Summary order total:</b> ${money(o.subtotal)}</div>`
    : `<table style="width:100%;border-collapse:collapse;${H}"><thead><tr>${th('Qty')}${th('Item #')}${th('Name')}${th('UPC')}${th('Price')}${th('UOM')}${th('Total', 'right')}</tr></thead><tbody>${rows}</tbody></table>`;
  return `<section style="page-break-after:always;${H};max-width:800px;margin:0 auto 30px;position:relative;min-height:860px;padding-bottom:50px;-webkit-print-color-adjust:exact;print-color-adjust:exact">
  <table style="width:100%;border-collapse:collapse;margin-bottom:14px"><tr>
   <td style="width:48%;vertical-align:top"><div style="border:1px solid #888;padding:14px 12px;min-height:84px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:12px"><img src="${location.origin}/gu-logo.jpg" style="height:34px"><span style="font:bold 17px Georgia,serif;color:#14365f">Gerry Udell, Inc</span></div>385 Watchung Avenue<br>Bloomfield, NJ 07003<br>Ph: (973) 338-3100 &nbsp;Fax: (973) 338-1129<br>gudell@gerryudell.com</div></td>
   <td style="vertical-align:top;padding-left:8px"><div style="font:bold 19px Arial">${esc(o.manufacturer_name)}</div><div style="margin:14px 0 0 24px"><span style="display:inline-block;background:#d3d3d3;font:bold 15px Arial;padding:3px 30px">PO #</span></div><div style="margin-top:26px"><b>Order Date:</b> ${fmtD(o.order_date)}</div></td>
   <td style="width:24%;vertical-align:top;font:bold 12px Arial">${esc(o.mfr_address || '')}<br>${esc(cityLine)}<div style="font:bold 17px Arial;margin:10px 0 14px">${esc(o.po_number || '')}</div><div><b>Status:</b> <span style="font-weight:normal">${esc(o.status || 'OPEN')}</span></div><div style="margin-top:16px">This is not an invoice</div></td></tr></table>
  <table style="width:100%;border-collapse:collapse;border:1px solid #888"><tr>
   <td style="width:50%;vertical-align:top;padding:5px;border-right:1px solid #888;height:112px">${lab('BILL TO:')} ${party(o.customer_name, custAddr)}</td>
   <td style="vertical-align:top;padding:5px">${lab('SHIP TO:')} ${party(ship ? ship.split('\n')[0] : o.customer_name, ship ? ship.split('\n').slice(1).map(esc).join('<br>') : custAddr)}</td></tr>
   <tr><td colspan="2" style="border-top:1px solid #888;padding:5px"><b>Buyer:</b> ${esc(o.buyer_name || '')}</td></tr>
   <tr><td colspan="2" style="border-top:1px solid #888;padding:5px;height:74px;vertical-align:top"><div style="display:flex;justify-content:space-between"><div><span style="background:#333;color:#fff;font-weight:bold;padding:1px 3px">Salesperson: ${esc(o.rep_name || '')}</span><div style="margin-top:5px"><b>Email:</b> ${esc(o.rep_email || '')}</div></div><div style="width:50%"><b>Order Date:</b> ${fmtD(o.order_date)}<div style="border-bottom:1px solid #444;margin-top:30px"></div></div></div></td></tr>
   <tr><td colspan="2" style="border-top:1px solid #888;padding:5px;height:72px;vertical-align:top"><b style="font-size:14px">Special Instructions:</b><div>${esc(o.instructions || '')}</div></td></tr></table>
  ${table}
  <table style="width:100%;border-collapse:collapse;border:1px solid #888;border-top:0;${H}"><tr>
   <td style="vertical-align:top;padding:4px;width:48%;height:150px"><b>Comments:</b></td>
   <td style="vertical-align:top;padding:4px"><table style="width:100%;${H}"><tr><td>Sub Total:</td><td style="text-align:right">${money(o.subtotal)}</td></tr><tr><td style="padding-top:5px">Promotion Discount:</td><td style="text-align:right;padding-top:5px">$0.00</td></tr><tr><td style="font-size:16px;padding-top:5px">Total:</td><td style="text-align:right;font:bold 16px Arial;padding-top:5px">${money(o.subtotal)}</td></tr></table>
    <div style="text-align:right;font-size:10px;color:#444;margin-top:14px">${nl} Skus | ${units} Units</div><div style="text-align:right;font-weight:bold;margin-top:6px">You will receive an invoice from ${esc(o.manufacturer_name)}</div></td></tr></table>
  <div style="position:absolute;left:0;right:0;bottom:0;border-top:1px solid #444;padding-top:6px;font-size:10px;display:flex;justify-content:space-between"><span>Purchase Order by <b>Orderdesk</b>${o.number ? ' - ' + esc(o.number) : ''}</span><i style="font-weight:bold;font-size:12px">Thank you for your order!</i><span>Page 1 of 1</span></div></section>`;
}
OD.printOrders = orders => {
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups for this site to print.');
  w.document.write('<!doctype html><title>Orders</title><body style="margin:24px">' + orders.map(orderHTML).join('') + '</body>'); w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
};
function emailManufacturer(o) { // opens the salesperson's email app with the order in the body; attach the printed PDF if the manufacturer wants one
  if (!o.manufacturer_email) return toast('Add an email address for ' + o.manufacturer_name + ' on the Manufacturers page to email orders.');
  const body = [`Order ${o.number}${o.po_number ? ' / PO ' + o.po_number : ''}`, `Customer: ${o.customer_name}`, `Buyer: ${o.buyer_name}`, '', ...o.lines.map(l => `${l.sku}  x${l.qty}  @ ${l.price.toFixed(2)}  ${l.name}`), '', `Total: ${money(o.subtotal)}`, o.instructions ? 'Notes: ' + o.instructions : ''].join('\n');
  const a = document.createElement('a'); a.href = `mailto:${o.manufacturer_email}?subject=${encodeURIComponent('Order ' + o.number + ' from ' + o.customer_name)}&body=${encodeURIComponent(body)}`; a.click();
}

/* ---------------- View Orders ---------------- */
PAGES.orders = async el => {
  const F = OD.S.orderFilter || (OD.S.orderFilter = { q: '', mfr: '', rep: '', status: '', period: '30d' });
  const [mfrs, users] = await Promise.all([GET('/api/manufacturers'), isAdmin() ? GET('/api/users') : []]);
  el.innerHTML = `<div class="head"><div><h1>View Orders</h1><p>${isAdmin() ? 'All orders in the agency.' : 'Orders you wrote and orders for your customers.'}</p></div><div class="acts"><a class="btn" href="#/import">Import</a><a class="btn pri" href="#/shop">New order</a></div></div>
  <div class="bar"><input id="q" type="search" placeholder="Search order, PO, customer, manufacturer, zip or salesperson" value="${esc(F.q)}">
  <select id="fm"><option value="">All manufacturers</option>${mfrs.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
  ${isAdmin() ? `<select id="fr"><option value="">All salespeople</option>${users.filter(u => u.role === 'rep').map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>` : ''}
  <select id="fs"><option value="">All statuses</option>${OD.ME.config.statuses.map(s => `<option>${s}</option>`).join('')}</select>
  <select id="fp">${[['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['ytd', 'Year to date'], ['12m', 'Last 12 months'], ['all', 'All dates']].map(p => `<option value="${p[0]}">${p[1]}</option>`).join('')}</select>
  <label class="chk"><input type="checkbox" id="fu">Unfinished orders</label></div><div id="list"></div>`;
  $('#fm').value = F.mfr; if ($('#fr')) $('#fr').value = F.rep; $('#fs').value = F.status; $('#fp').value = F.period; $('#fu').checked = F.status === 'INCOMPLETE';
  async function load() {
    const [from, to] = OD.periodRange(F.period), qs = new URLSearchParams({ q: F.q, mfr: F.mfr, rep: F.rep, status: F.status, from, to });
    const rows = await GET('/api/orders?' + qs); draw(rows);
  }
  function draw(rows) {
    if (!rows.length) { $('#list').innerHTML = `<div class="empty"><h2>No orders found</h2><p>Change the filters, or write a new order. The default view shows the last 30 days.</p><div class="acts" style="justify-content:center"><a class="btn pri" href="#/shop">New order</a><a class="btn" href="#/import">Import</a></div></div>`; return; }
    const tot = rows.filter(o => !['CANCELLED', 'QUOTE', 'INCOMPLETE'].includes(o.status)).reduce((s, o) => s + o.subtotal, 0);
    $('#list').innerHTML = `<div class="kpis"><div class="kpi"><small>Orders</small><b>${rows.length}</b></div><div class="kpi"><small>Order value (excl. quotes, incomplete, cancelled)</small><b class="mono">${money(tot)}</b></div></div>
    <div class="tw"><table><thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Manufacturer</th><th>Salesperson</th><th class="n">Total</th><th>Status</th><th>MFR status</th><th></th></tr></thead><tbody>${rows.map(o => `<tr data-id="${o.id}"><td class="mono"><a href="#/editorder/${o.id}">${esc(o.number)}</a>${o.po_number && o.po_number !== o.number ? `<div class="hint">PO ${esc(o.po_number)}</div>` : ''}</td><td>${fmtD(o.order_date)}</td><td>${esc(o.customer_name)}</td><td>${esc(o.manufacturer_name)}</td><td>${esc(o.rep_name || '')}</td><td class="n">${money(o.subtotal)}${o.order_type === 'summary' ? '<div class="hint">summary</div>' : ''}</td><td>${statusChip(o.status)}${o.source === 'import' ? ' <span class="chip">imported</span>' : ''}</td><td>${o.mfr_status ? `<span class="chip">${esc(o.mfr_status)}</span>` : ''}</td>
    <td class="right"><details class="menu"><summary aria-label="Order actions">⋯</summary><div>${[['edit', OD.editable(o) ? 'Edit' : 'View'], ['print', 'Print / Preview'], ['duplicate', 'Duplicate order'], o.status === 'OPEN' ? ['transmit', 'Transmit to manufacturer'] : null, o.status === 'OPEN' ? ['mark_sent', 'Mark as sent'] : null, OD.editable(o) && o.status !== 'CANCELLED' ? ['cancel', 'Cancel order'] : null, OD.editable(o) ? ['delete', 'Delete order'] : null].filter(Boolean).map(a => `<button data-a="${a[0]}">${a[1]}</button>`).join('')}</div></details></td></tr>`).join('')}</tbody></table></div>`;
  }
  $('#list').addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const id = b.closest('tr').dataset.id, a = b.dataset.a; b.closest('details').open = false;
    try {
      if (a === 'edit') return go('editorder/' + id);
      if (a === 'print') return OD.printOrders([await GET('/api/orders/' + id)]);
      if (a === 'delete') { if (!b.dataset.s) { b.dataset.s = 1; b.textContent = 'Click again to delete'; b.closest('details').open = true; return; } await DEL('/api/orders/' + id); toast('Order deleted'); return load(); }
      if (a === 'cancel' && !confirm('Cancel this order?')) return;
      const r = await POST(`/api/orders/${id}/action`, { action: a });
      if (a === 'transmit') { emailManufacturer(await GET('/api/orders/' + id)); toast('Order marked TRANSMITTED. Send the email that just opened.'); }
      else toast(a === 'duplicate' ? 'Duplicated as ' + r.number : 'Done');
      load();
    } catch (er) { fail(er); }
  });
  let t; $('#q').oninput = e => { F.q = e.target.value; clearTimeout(t); t = setTimeout(load, 250); };
  $('#fm').onchange = e => { F.mfr = e.target.value; load(); }; if ($('#fr')) $('#fr').onchange = e => { F.rep = e.target.value; load(); };
  $('#fs').onchange = e => { F.status = e.target.value; $('#fu').checked = F.status === 'INCOMPLETE'; load(); }; $('#fp').onchange = e => { F.period = e.target.value; load(); };
  $('#fu').onchange = e => { F.status = e.target.checked ? 'INCOMPLETE' : ''; $('#fs').value = F.status; load(); };
  load();
};

/* ---------------- Shop: pick a customer, browse manufacturers' items, fill the basket ---------------- */
const shop = OD.S.shop = { customer_id: 0, customer_name: '', basket: [], view: 'list', mfr: '', q: '', items: [] };
try { const s = JSON.parse(localStorage.getItem('od_shop') || 'null'); if (s) { shop.customer_id = s.customer_id || 0; shop.customer_name = s.customer_name || ''; shop.basket = s.basket || []; } } catch (e) {}
const persist = () => { try { localStorage.setItem('od_shop', JSON.stringify({ customer_id: shop.customer_id, customer_name: shop.customer_name, basket: shop.basket })); } catch (e) {} };
async function loadShopItems() { shop.items = await GET('/api/items?customer=' + shop.customer_id); }
/* the server prices every line (volume tiers, contract, deals) and enforces minimums and multiples; the screens just show its answer */
const quoteLines = (customerId, lines) => POST('/api/quote', { customer_id: customerId, lines: lines.map(l => ({ item_id: l.item_id, qty: l.qty })) }).then(r => r.lines);
function applyQuote(lines, qs, onlyItem) {
  const msgs = [];
  lines.forEach((l, i) => {
    const q = qs[i]; if (!q || (onlyItem && l.item_id !== onlyItem)) return;
    if (q.flag && +q.qty !== +l.qty) msgs.push(l.sku + ' raised to ' + q.qty);
    const keep = l.flag && +l.qty === +q.qty && !q.flag; l.qty = q.qty; l.flag = q.flag || (keep ? l.flag : ''); l.why = q.why; l.tiers = q.tiers;
    if (!l.manual) { l.price = q.price; l.price_source = q.price_source; }
  });
  return msgs;
}
function progressHTML(m, total, units, skus) {
  const bar = (label, need) => { const met = total >= need; return `<div class="prog"><div class="between"><span>${label}</span><span class="${met ? 'ok' : 'muted'}">${met ? 'Reached' : money(need - total) + ' to go'}</span></div><div class="pbar"><i class="${met ? 'met' : ''}" style="width:${Math.min(100, Math.round(total / need * 100))}%"></i></div><div class="hint">${money(total)} of ${money(need)}</div></div>`; };
  return `<div class="muted">${units} unit${units === 1 ? '' : 's'} · ${skus} SKU${skus === 1 ? '' : 's'}</div>${m.min_order > 0 ? bar('Order minimum', m.min_order) : ''}${m.freight_min > 0 ? bar('Freight minimum', m.freight_min) : (m.freight_note ? `<div class="hint">Freight: ${esc(m.freight_note)}</div>` : '')}`;
}
async function requoteBasket() {
  if (!shop.basket.length) return;
  try { const m = applyQuote(shop.basket, await quoteLines(shop.customer_id, shop.basket)); persist(); if (m.length) toast(m.join(', ') + ' to meet minimum or multiple rules. Please review.'); } catch (e) { fail(e); }
}
/* quantity increments: items sell in multiples (qty_multiple) with a minimum (min_qty). Blank qty = the first valid amount, then one increment per press of +. */
const qStep = it => (it.qty_multiple > 1 ? it.qty_multiple : 1);
const qFirst = it => { const s = qStep(it), m = it.min_qty > 1 ? it.min_qty : s; return Math.ceil(m / s) * s; };
const qFix = (it, q) => { const s = qStep(it); q = Math.max(Math.ceil(q), it.min_qty > 1 ? it.min_qty : 1); return Math.ceil(q / s) * s; };
function addToBasket(it, qty) {
  const ex = shop.basket.find(l => l.item_id === it.id), typed = num(qty) > 0;
  const total = qFix(it, (ex ? +ex.qty : 0) + (typed ? num(qty) : ex ? qStep(it) : qFirst(it)));
  qty = total - (ex ? +ex.qty : 0);
  if (ex) { ex.qty = total; ex.flag = ''; } else shop.basket.push({ item_id: it.id, manufacturer_id: it.manufacturer_id, manufacturer_name: it.manufacturer_name, sku: it.sku, name: it.label || it.name, qty, price: it.price, price_source: it.price_source, manual: 0, note: '', min_qty: it.min_qty, flag: '', why: '' });
  persist();
}
OD.addTextToBasket = (rows, preferMfr) => { // quick import: [{sku, qty}] -> basket; returns SKUs not found
  const miss = [];
  rows.forEach(r => { const c = shop.items.filter(i => nsku(i.sku) === nsku(r.sku)), it = c.find(i => String(i.manufacturer_id) === String(preferMfr)) || c[0]; if (it) addToBasket(it, r.qty); else miss.push(r.sku); });
  return miss;
};

PAGES.shop = async el => {
  const [customers, mfrs] = await Promise.all([GET('/api/customers'), GET('/api/manufacturers')]);
  if (shop.customer_id && !customers.some(c => c.id === shop.customer_id)) { shop.customer_id = 0; shop.basket = []; persist(); }
  if (!shop.customer_id) return pickCustomer(el, customers);
  await loadShopItems(); await requoteBasket();
  const cust = customers.find(c => c.id === shop.customer_id), counts = {}; shop.items.forEach(i => counts[i.manufacturer_id] = (counts[i.manufacturer_id] || 0) + 1);
  const minOf = id => (mfrs.find(m => m.id === id) || {}).min_order || 0;
  el.innerHTML = `<div class="head"><div><h1>New order</h1><p>Ordering for <b>${esc(cust.name)}</b>${cust.zip ? ' · ' + esc(cust.zip) : ''}. Add items from any manufacturer; each manufacturer becomes its own order at checkout.</p></div><div class="acts"><button class="btn" id="chg">Change customer</button></div></div>
  <div class="entry"><div>
    <div class="bar"><select id="msel" aria-label="Manufacturer" style="max-width:260px"></select><input id="sq" type="search" placeholder="Search by item number, description or UPC" value="${esc(shop.q)}" autocomplete="off"><div class="seg"><button data-v="list" class="${shop.view === 'list' ? 'on' : ''}">List</button><button data-v="grid" class="${shop.view === 'grid' ? 'on' : ''}">Grid</button></div></div>
    <div id="results"></div></div>
  <div class="cart panel"><div class="between"><h2>Basket</h2><span class="row"><button class="btn sm" id="qi">Quick import</button></span></div><div id="basket" style="margin-top:8px"></div></div></div>`;
  const drawChips = () => { $('#msel').innerHTML = `<option value="">All manufacturers</option>` + mfrs.filter(m => counts[m.id]).map(m => `<option value="${m.id}"${String(shop.mfr) === String(m.id) ? ' selected' : ''}>${esc(m.name)} (${counts[m.id]})</option>`).join(''); $('#sq').placeholder = shop.mfr ? 'Search ' + ((mfrs.find(m => String(m.id) === String(shop.mfr)) || {}).name || '') + ' items' : 'Search by item number, description or UPC'; };
  function drawResults() {
    const q = shop.q.toLowerCase().trim(), rows = shop.items.filter(i => (!shop.mfr || String(i.manufacturer_id) === String(shop.mfr)) && (!q || (i.sku + ' ' + i.name + ' ' + i.upc).toLowerCase().includes(q))), shown = rows.slice(0, 120);
    if (!shop.items.length) { $('#results').innerHTML = '<div class="empty"><h2>No items yet</h2><p>An admin needs to add manufacturers and import their price lists.</p></div>'; return; }
    if (!rows.length) { $('#results').innerHTML = '<div class="empty">No items match that search.</div>'; return; }
    const priceCell = i => `${money(i.price)}<div class="hint">${esc(i.price_source)}${i.msrp ? ' · MSRP ' + money(i.msrp) : ''}</div>${i.tiers_apply && i.tiers.length ? `<div class="hint" title="Best tier for the item’s total quantity on the order">Volume: ${i.tiers.map(t => t.min_qty + '+ ' + money(t.price)).join(' · ')}</div>` : ''}`;
    $('#results').innerHTML = (shop.view === 'grid'
      ? `<div class="cards">${shown.map(i => `<div class="card" data-id="${i.id}">${i.image_url ? `<img src="${esc(i.image_url)}" alt="">` : '<div class="ph"></div>'}<b class="sku">${esc(i.sku)}</b><div>${esc(i.label || i.name)}</div><div class="hint">${esc(i.manufacturer_name)}${i.case_pack > 1 ? ' · case of ' + i.case_pack : ''}</div><div>${priceCell(i)}</div><div class="row"><input class="n q" value="${qFirst(i)}" aria-label="Quantity"><button class="btn pri sm" data-add>Add to Order</button></div></div>`).join('')}</div>`
      : `<div class="tw"><table><tbody>${shown.map(i => `<tr data-id="${i.id}"><td class="pic">${i.image_url ? `<img src="${esc(i.image_url)}" alt="">` : ''}</td><td><b class="sku">${esc(i.sku)}</b><div>${esc(i.label || i.name)}</div><div class="hint">${esc(i.manufacturer_name)}${i.case_pack > 1 ? ' · case of ' + i.case_pack : ''}${i.min_qty > 1 ? ' · min ' + i.min_qty : ''}${i.qty_multiple > 1 ? ' · multiples of ' + i.qty_multiple : ''}</div></td><td class="n">${priceCell(i)}</td><td class="n nw"><input class="n q" placeholder="Qty" aria-label="Quantity for ${esc(i.sku)}"> <button class="btn sm" data-add aria-label="Add">+</button></td></tr>`).join('')}</tbody></table></div>`)
      + (rows.length > shown.length ? `<p class="hint">Showing the first ${shown.length} of ${rows.length}. Search or pick a manufacturer to narrow.</p>` : '');
  }
  function drawBasket() {
    const groups = []; shop.basket.forEach(l => { let g = groups.find(x => x.id === l.manufacturer_id); if (!g) groups.push(g = { id: l.manufacturer_id, name: l.manufacturer_name, lines: [], total: 0, units: 0 }); g.lines.push(l); g.total += l.qty * l.price; g.units += +l.qty; });
    const grand = round2(shop.basket.reduce((s, l) => s + l.qty * l.price, 0));
    $('#basket').innerHTML = shop.basket.length ? groups.map(g => { const m = mfrs.find(x => x.id === g.id) || {}, min = m.min_order || 0, met = min <= 0 || g.total >= min; return `<div class="grp"><div class="between"><b>${esc(g.name)}</b><span class="chip ${met ? 'good' : 'warn'}">${met ? 'Minimum met' : 'Need ' + money(min - g.total) + ' more'}</span></div><table><tbody>${g.lines.map(l => `<tr><td><b class="sku">${esc(l.sku)}</b><div class="hint">${esc(l.name)}</div>${l.flag ? `<div class="chip warn" style="white-space:normal">${esc(l.flag)}</div>` : ''}${l.why ? `<div class="hint">${esc(l.why)}</div>` : ''}</td><td class="n"><input class="n q" data-b="${l.item_id}" data-f="qty" value="${esc(l.qty)}" aria-label="Quantity"></td><td class="n">${canEditPrice() ? `<input class="n" data-b="${l.item_id}" data-f="price" value="${(+l.price).toFixed(2)}" aria-label="Price">` : money(l.price)}</td><td class="n">${money(l.qty * l.price)}</td><td><button class="btn ghost sm" data-rm="${l.item_id}" aria-label="Remove">✕</button></td></tr>`).join('')}</tbody></table>${progressHTML(m, g.total, g.units, g.lines.length)}</div>`; }).join('') + `<div class="tot mono">${money(grand)}</div><div class="row"><button class="btn pri" id="co">Checkout Now</button><button class="btn" id="clr">Clear basket</button></div>`
      : '<div class="empty">The basket is empty. Add items from the list.</div>';
    const co = $('#co'); if (co) co.onclick = () => go('checkout'); const clr = $('#clr'); if (clr) OD.confirmClick(clr, 'Click again to clear', () => { shop.basket = []; persist(); drawBasket(); drawResults(); });
    $('#basket').querySelectorAll('input[data-b]').forEach(i => i.onchange = async () => { const l = shop.basket.find(x => x.item_id === +i.dataset.b); if (i.dataset.f === 'qty') { const q = num(i.value); if (!(q > 0)) shop.basket = shop.basket.filter(x => x !== l); else { const it = shop.items.find(x => x.id === l.item_id), fq = it ? qFix(it, q) : q; if (fq !== q) toast(`${l.sku}: quantity set to ${fq} to match the minimum or multiple`); l.qty = fq; l.flag = ''; } } else { l.price = num(i.value) || 0; l.manual = 1; } persist(); await requoteBasket(); drawBasket(); });
    $('#basket').querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { shop.basket = shop.basket.filter(x => x.item_id !== +b.dataset.rm); persist(); await requoteBasket(); drawBasket(); });
  }
  $('#results').addEventListener('click', e => { const b = e.target.closest('[data-add]'); if (!b) return; const row = b.closest('[data-id]'), it = shop.items.find(x => x.id === +row.dataset.id), inp = row.querySelector('input'), had = shop.basket.some(l => l.item_id === it.id), typed = inp.value.trim() !== '' && !(shop.view !== 'list' && num(inp.value) === qFirst(it) && had), want = num(inp.value), before = had ? +shop.basket.find(l => l.item_id === it.id).qty : 0; addToBasket(it, typed ? inp.value : ''); const now = +shop.basket.find(l => l.item_id === it.id).qty; if (shop.view === 'list') inp.value = ''; drawBasket(); toast(typed && now - before !== want ? `Added ${it.sku}: quantity set to ${now - before} (${it.min_qty > 1 ? 'minimum ' + it.min_qty : ''}${it.min_qty > 1 && it.qty_multiple > 1 ? ', ' : ''}${it.qty_multiple > 1 ? 'multiples of ' + it.qty_multiple : ''})` : 'Added ' + it.sku); requoteBasket().then(drawBasket); });
  $('#results').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input.q')) { e.preventDefault(); e.target.closest('[data-id]').querySelector('[data-add]').click(); } });
  $('#msel').onchange = e => { shop.mfr = e.target.value; drawChips(); drawResults(); $('#sq').focus(); };
  $('#sq').oninput = e => { shop.q = e.target.value; drawResults(); };
  el.querySelectorAll('.seg button').forEach(b => b.onclick = () => { shop.view = b.dataset.v; el.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b)); drawResults(); });
  $('#chg').onclick = () => { shop.customer_id = 0; persist(); PAGES.shop(el); };
  $('#qi').onclick = () => quickImport(drawBasket);
  drawChips(); drawResults(); drawBasket();
};
function pickCustomer(el, customers) {
  el.innerHTML = `<div class="head"><div><h1>New order</h1><p>Choose the customer you are writing the order for.</p></div><div class="acts"><button class="btn" id="nc">Add a customer</button></div></div><div class="bar"><input id="cq" type="search" placeholder="Search customers" autofocus></div><div id="cl"></div>`;
  const draw = () => { const q = $('#cq').value.toLowerCase(), r = customers.filter(c => !q || [c.name, c.contact, c.zip, c.email].join(' ').toLowerCase().includes(q)).slice(0, 100);
    $('#cl').innerHTML = r.length ? `<div class="tw"><table><tbody>${r.map(c => `<tr class="click" data-id="${c.id}"><td><b>${esc(c.name)}</b>${c.contact ? `<div class="hint">${esc(c.contact)}</div>` : ''}</td><td>${esc(c.zip)}</td><td>${esc(c.rep_name || '')}</td><td class="right"><button class="btn pri sm">Start order</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty"><h2>${customers.length ? 'No match' : 'No customers yet'}</h2><p>Add the store you are writing for.</p></div>`;
    $('#cl').querySelectorAll('tr.click').forEach(t => t.onclick = () => { const c = customers.find(x => x.id === +t.dataset.id); shop.customer_id = c.id; shop.customer_name = c.name; persist(); PAGES.shop(el).catch(fail); }); };
  $('#cq').oninput = draw; draw();
  $('#nc').onclick = () => OD.customerDialog(0, async id => { const c = (await GET('/api/customers')).find(x => x.id === id); shop.customer_id = id; shop.customer_name = c ? c.name : ''; persist(); PAGES.shop(el).catch(fail); });
}
function quickImport(done) {
  modal(`<div class="between"><h2>Quick import</h2><button class="btn ghost sm" id="mc">Close</button></div><p class="hint">Add many items at once. One item per line: item number, then quantity. Paste from Excel, or choose a CSV or Excel file with item numbers in the first column and quantities in the next.</p><textarea id="qt" rows="7" autofocus placeholder="NC-1001 24&#10;FC-200 12"></textarea><div class="row" style="margin-top:8px"><input type="file" id="qf" accept=".csv,.tsv,.txt,.xlsx,.xls"></div><div class="foot"><button class="btn pri" id="qg">Add to basket</button></div>`);
  $('#mc').onclick = closeModal;
  $('#qg').onclick = async () => { try { let text = $('#qt').value; const f = $('#qf').files[0]; if (f) { const ext = f.name.split('.').pop().toLowerCase(); text = /^(xlsx|xls)$/.test(ext) ? (await OD.sheetToText(f)).join('\n') : await f.text(); }
    const rows = OD.parseQty(text); if (!rows.length) return toast('No item numbers and quantities found'); const miss = OD.addTextToBasket(rows, shop.mfr); await requoteBasket(); closeModal(); done(); toast((rows.length - miss.length) + ' items added' + (miss.length ? '. Not found: ' + miss.slice(0, 4).join(', ') + (miss.length > 4 ? '…' : '') : '')); } catch (e) { fail(e); } };
}

/* ---------------- Checkout and Edit: one tab per manufacturer ---------------- */
PAGES.checkout = async el => {
  if (!shop.customer_id || !shop.basket.length) return go('shop');
  const [cust, mfrs, items] = await Promise.all([GET('/api/customers/' + shop.customer_id), GET('/api/manufacturers'), GET('/api/items?customer=' + shop.customer_id)]);
  const tabs = []; shop.basket.forEach(l => { let t = tabs.find(x => x.mfr.id === l.manufacturer_id); if (!t) { const m = mfrs.find(x => x.id === l.manufacturer_id); const a = cust.accounts.find(x => x.manufacturer_id === m.id) || {}; tabs.push(t = { mfr: m, lines: [], form: { buyer_name: cust.contact || cust.last_buyer || '', po_number: '', order_date: today(), ship_date: '', cancel_date: '', ship_method: '', terms: a.terms || cust.terms || '', backorder: 1, instructions: '', order_type: 'line', summary_total: 0 }, account_no: a.account_no || '' }); } t.lines.push({ ...l }); });
  const msgs = []; for (const t of tabs) { try { msgs.push(...applyQuote(t.lines, await quoteLines(cust.id, t.lines))); } catch (e) { fail(e); } }
  if (msgs.length) toast(msgs.join(', ') + ' raised to meet quantity rules. Please review.');
  try { for (const t of tabs) t.autoPo = (await GET('/api/next-po')).po; } catch (e) { /* placeholder only */ }
  checkoutUI(el, { cust, items, tabs, existing: null, users: [] });
};
PAGES.editorder = async (el, id) => {
  const o = await GET('/api/orders/' + id);
  const [cust, items, users] = await Promise.all([GET('/api/customers/' + o.customer_id), GET('/api/items?customer=' + o.customer_id), isAdmin() ? GET('/api/users') : []]);
  const a = cust.accounts.find(x => x.manufacturer_id === o.manufacturer_id) || {};
  const form = { buyer_name: o.buyer_name, po_number: o.po_number, order_date: o.order_date, ship_date: o.ship_date, cancel_date: o.cancel_date, ship_method: o.ship_method, terms: o.terms, backorder: o.backorder, instructions: o.instructions, order_type: o.order_type, summary_total: o.summary_total };
  checkoutUI(el, { cust, items, users, existing: o, tabs: [{ mfr: { id: o.manufacturer_id, name: o.manufacturer_name, min_order: o.min_order, freight_min: o.freight_min, freight_note: o.freight_note, email: o.manufacturer_email }, form, account_no: a.account_no || '', lines: o.lines.map(l => ({ ...l, min_qty: 1 })) }] });
};
function checkoutUI(el, ctx) {
  const { cust, items, tabs, existing, users } = ctx, locked = !!existing && !OD.editable(existing);
  let cur = 0, status = existing ? existing.status : '', mfrStatus = existing ? existing.mfr_status : '', repId = existing ? existing.rep_id : null;
  const total = t => round2(t.form.order_type === 'summary' ? num(t.form.summary_total) || 0 : t.lines.reduce((s, l) => s + (num(l.qty) || 0) * (num(l.price) || 0), 0));
  const problem = t => t.form.order_type === 'summary' ? (total(t) > 0 ? '' : 'Enter the summary total for ' + t.mfr.name + '.') : (t.lines.length ? '' : 'Add at least one item to the ' + t.mfr.name + ' order.');
  el.innerHTML = `<div class="head"><div><h1>${existing ? esc(existing.number) : 'Checkout'}</h1><p>${existing ? (locked ? 'This order has been sent, so it is view only. Ask the agency office to change it.' : 'Edit the order, then save.') : 'Review each manufacturer’s order, fill in the buyer and shipping details, then submit.'}</p></div><div class="acts"><a class="btn" href="#/${existing ? 'orders' : 'shop'}">${existing ? 'Back to orders' : 'Back to shopping'}</a></div></div>
  <div class="ctabs" id="ctabs"></div><div class="panel" id="tabbody"></div><div class="between actionbar" id="bar"></div>`;
  async function requote(t, itemId) { try { const m = applyQuote(t.lines, await quoteLines(cust.id, t.lines), existing ? itemId : 0); if (m.length) toast(m.join(', ') + ' raised to meet quantity rules. Please review.'); } catch (e) { fail(e); } }
  const preview = t => ({ number: existing ? existing.number : '(new)', ...t.form, manufacturer_name: t.mfr.name, customer_name: cust.name, customer_address: cust.address, customer_email: cust.email, customer_phone: cust.phone, rep_email: existing ? existing.rep_email : OD.ME.email, mfr_address: t.mfr.address, mfr_city: t.mfr.city, mfr_state: t.mfr.state, mfr_zip: t.mfr.zip, mfr_uom: t.mfr.uom, account_no: t.account_no, rep_name: existing ? existing.rep_name : OD.ME.name, lines: t.lines.map(l => { const i = items.find(x => x.id === l.item_id) || {}; return { ...l, upc: l.upc || i.upc || '', unit: l.unit || i.unit || '' }; }), subtotal: total(t), status: existing ? existing.status : '' });
  function drawTabs() { $('#ctabs').innerHTML = tabs.map((t, i) => `<button data-i="${i}" class="${i === cur ? 'on' : ''}">${esc(t.mfr.name)}${t.done ? ' ✓' : ''} <span class="muted">${money(total(t))}</span></button>`).join(''); $('#ctabs').querySelectorAll('button').forEach(b => b.onclick = () => { cur = +b.dataset.i; draw(); }); }
  function drawBar() {
    const last = cur === tabs.length - 1;
    $('#bar').innerHTML = `<span>${existing ? '' : '<button class="btn danger" id="cancel">Cancel order</button>'}</span><span class="row"><button class="btn" id="pv">Print / Preview</button>${locked ? '' : last ? `<button class="btn pri" id="go">${existing ? 'Save changes' : 'Submit &amp; Complete'}</button>` : '<button class="btn pri" id="go">Next Order</button>'}</span>`;
    $('#pv').onclick = () => OD.printOrders([preview(tabs[cur])]);
    const c = $('#cancel'); if (c) OD.confirmClick(c, 'Click again to cancel', () => { shop.basket = []; persist(); go('shop'); });
    const g = $('#go'); if (g) g.onclick = () => last ? submit() : next();
  }
  function draw() {
    const t = tabs[cur], f = t.form, dis = locked ? 'disabled' : '', min = t.mfr.min_order || 0, tt = total(t), met = min <= 0 || tt >= min;
    $('#tabbody').innerHTML = `<div class="between"><h2>${esc(t.mfr.name)}</h2><span class="muted">${esc(cust.name)}${t.account_no ? ' · Account ' + esc(t.account_no) : ''}</span></div>
    <div class="grid" style="margin-top:10px"><label>Buyer name *<input data-f="buyer_name" value="${esc(f.buyer_name)}" ${dis}></label><label>PO number<input data-f="po_number" value="${esc(f.po_number)}" placeholder="${esc(t.autoPo ? 'Auto: ' + t.autoPo + ' (type the customer’s PO to replace)' : 'Auto-generated')}" ${dis}></label>
    <label>Order date<input type="date" data-f="order_date" value="${esc(f.order_date)}" ${dis}></label>
    ${existing && isAdmin() ? `<label>Status<select id="st">${OD.ME.config.statuses.map(s => `<option${s === status ? ' selected' : ''}>${s}</option>`).join('')}</select></label><label>Manufacturer status<input id="ms" value="${esc(mfrStatus)}" placeholder="RECEIVED, SHIPPED…"></label><label>Salesperson<select id="rp"><option value="">Unassigned</option>${users.filter(u => u.role === 'rep').map(u => `<option value="${u.id}"${u.id === repId ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` : ''}</div>
    <label style="margin-top:10px">Special instructions<textarea data-f="instructions" rows="2" ${dis}>${esc(f.instructions)}</textarea></label>
    <div class="between" style="margin:14px 0 8px"><h3>Items</h3><div class="seg"><button data-ot="line" class="${f.order_type !== 'summary' ? 'on' : ''}" ${dis}>Line items</button><button data-ot="summary" class="${f.order_type === 'summary' ? 'on' : ''}" ${dis}>Summary (total only)</button></div></div>
    ${f.order_type === 'summary' ? `<label style="max-width:240px">Order total<input class="n" data-f="summary_total" value="${f.summary_total ? (+f.summary_total).toFixed(2) : ''}" ${dis}></label>` : `${locked ? '' : '<div class="sg" style="max-width:420px;margin-bottom:8px"><input id="add" placeholder="Add an item: number or description" autocomplete="off" style="width:100%"></div>'}${t.lines.length ? `<div class="tw"><table><thead><tr><th>Item</th><th>Note</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount</th><th></th></tr></thead><tbody>${t.lines.map((l, i) => `<tr><td><b class="sku">${esc(l.sku)}</b><div class="hint">${esc(l.name)}${l.manual ? ' · <span class="chip warn">Edited</span>' : ''}</div>${l.flag ? `<div class="chip warn" style="white-space:normal">${esc(l.flag)}</div>` : ''}${l.why ? `<div class="hint">${esc(l.why)}</div>` : ''}</td><td><input data-l="${i}" data-k="note" value="${esc(l.note)}" placeholder="Item note" ${dis}></td><td class="n"><input class="n q" data-l="${i}" data-k="qty" value="${esc(l.qty)}" ${dis}></td><td class="n">${canEditPrice() && !locked ? `<input class="n" data-l="${i}" data-k="price" value="${(+l.price).toFixed(2)}">` : money(l.price)}</td><td class="n">${money(l.qty * l.price)}</td><td>${locked ? '' : `<button class="btn ghost sm" data-rm="${i}" aria-label="Remove">✕</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No items on this order.</div>'}`}
    <div class="between" style="margin-top:12px;align-items:flex-start"><div style="min-width:260px;max-width:420px;flex:1">${progressHTML(t.mfr, tt, t.lines.reduce((s, l) => s + (+l.qty || 0), 0), t.lines.length)}<span class="chip ${met ? 'good' : 'warn'}" style="margin-top:6px">${min > 0 ? (met ? 'Order minimum met' : 'Under the ' + money(min) + ' minimum by ' + money(min - tt)) : 'No order minimum'}</span></div><span class="tot mono" style="margin:0">${money(tt)}</span></div>`;
    $('#tabbody').querySelectorAll('[data-f]').forEach(i => i.oninput = i.onchange = () => { const k = i.dataset.f; f[k] = k === 'backorder' ? +i.value : i.value; if (k === 'summary_total') { drawTabs(); } });
    $('#tabbody').querySelectorAll('[data-ot]').forEach(b => b.onclick = () => { f.order_type = b.dataset.ot; draw(); });
    $('#tabbody').querySelectorAll('[data-l]').forEach(i => i.onchange = async () => { const l = t.lines[+i.dataset.l], k = i.dataset.k; let touched = l.item_id; if (k === 'qty') { const q = num(i.value); if (!(q > 0)) t.lines.splice(+i.dataset.l, 1); else { l.qty = q; l.flag = ''; } } else if (k === 'price') { l.price = num(i.value) || 0; l.manual = 1; } else { l.note = i.value; touched = 0; } if (k === 'qty') await requote(t, touched); draw(); drawTabs(); });
    $('#tabbody').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { t.lines.splice(+b.dataset.rm, 1); draw(); drawTabs(); });
    const add = $('#add'); if (add) suggest(add, q => { const s = q.toLowerCase().trim(); return items.filter(i => i.manufacturer_id === t.mfr.id && (!s || (i.sku + ' ' + i.name + ' ' + i.upc).toLowerCase().includes(s))).slice(0, 8).map(i => ({ label: i.sku, sub: (i.label || i.name) + ' · ' + money(i.price), it: i })); }, async it => { const ex = t.lines.find(l => l.item_id === it.it.id); if (ex) { ex.qty = +ex.qty + (it.it.min_qty || 1); ex.flag = ''; } else t.lines.push({ item_id: it.it.id, sku: it.it.sku, name: it.it.label || it.it.name, qty: it.it.min_qty || 1, price: it.it.price, price_source: it.it.price_source, manual: 0, note: '', flag: '', why: '' }); await requote(t, it.it.id); draw(); drawTabs(); const q = $('#tabbody').querySelector(`[data-l="${t.lines.length - 1}"][data-k="qty"]`); if (q) q.focus(); });
    const st = $('#st'); if (st) { st.onchange = () => status = st.value; $('#ms').oninput = e => mfrStatus = e.target.value; $('#rp').onchange = e => repId = +e.target.value || null; }
    drawTabs(); drawBar();
  }
  function next() { const p = problem(tabs[cur]); if (p) return toast(p); tabs[cur].done = true; cur++; draw(); window.scrollTo(0, 0); }
  async function submit() {
    for (let i = 0; i < tabs.length; i++) { const p = problem(tabs[i]); if (p) { cur = i; draw(); return toast(p); } }
    const payload = t => ({ ...t.form, customer_id: cust.id, manufacturer_id: t.mfr.id, source: 'manual', lines: t.lines.map(l => ({ item_id: l.item_id, sku: l.sku, qty: l.qty, price: l.price, manual: l.manual ? 1 : 0, note: l.note })) });
    try {
      if (existing) {
        const body = { ...payload(tabs[0]), id: existing.id, rep_id: repId }; if (isAdmin()) body.status = status;
        const r = await POST('/api/orders', body);
        if (isAdmin() && mfrStatus !== existing.mfr_status) await POST(`/api/orders/${existing.id}/action`, { action: 'mfr_status', value: mfrStatus });
        toast('Saved ' + r.number + (r.status === 'INCOMPLETE' ? ' as INCOMPLETE: buyer name is missing' : '')); return go('orders');
      }
      const r = await POST('/api/orders/batch', { orders: tabs.map(payload) });
      shop.basket = []; persist();
      const full = await Promise.all(r.orders.map(o => GET('/api/orders/' + o.id)));
      modal(`<h2>Order${r.orders.length > 1 ? 's' : ''} submitted</h2><div class="tw" style="margin:12px 0"><table><tbody>${r.orders.map(o => `<tr><td class="mono">${esc(o.number)}</td><td>${esc(o.manufacturer)}</td><td>${statusChip(o.status)}</td></tr>`).join('')}</tbody></table></div>${r.orders.some(o => (o.warnings || []).length) ? `<div class="note">Quantities were adjusted to meet minimums or multiples. Please review:<br>${r.orders.flatMap(o => o.warnings || []).map(esc).join('<br>')}</div>` : ''}${r.orders.some(o => o.status === 'INCOMPLETE') ? '<p class="note">Orders marked INCOMPLETE are missing a buyer name. Open them from View Orders to finish them before sending.</p>' : ''}<div class="foot"><button class="btn" id="pr">Print copies</button><button class="btn pri" id="vo">Go to orders</button></div>`);
      $('#pr').onclick = () => OD.printOrders(full); $('#vo').onclick = () => { closeModal(); go('orders'); };
    } catch (e) { fail(e); }
  }
  draw();
}

/* ---------------- Import: read orders and invoices from photos, PDFs, spreadsheets and email ---------------- */
let impKind = 'order', jobs = [], jobSeq = 0;
PAGES.import = async el => {
  const [customers, mfrs] = await Promise.all([GET('/api/customers'), GET('/api/manufacturers')]);
  const label = impKind === 'invoice' ? 'invoices' : 'orders';
  el.innerHTML = `<div class="head"><div><h1>Import</h1><p>Drop a photo of a handwritten order, a PDF, a spreadsheet or an email. Claude reads it, matches the customer and items, and you check it before it is saved.</p></div></div>
  ${isAdmin() ? `<div class="tabs"><button data-k="order" class="${impKind === 'order' ? 'on' : ''}">Orders</button><button data-k="invoice" class="${impKind === 'invoice' ? 'on' : ''}">Manufacturer invoices</button></div>` : ''}
  ${OD.ME.config.ai ? '' : '<div class="note">File reading is off. Set ANTHROPIC_API_KEY on the server to turn it on (see the README).</div>'}
  <div class="drop" id="drop" tabindex="0" role="button"><b>Drop ${label} here, or click to choose</b>JPG, PNG, PDF, Excel, CSV, email (.eml) or text. Several files at once is fine.<input type="file" id="file" multiple hidden accept="image/*,.pdf,.csv,.tsv,.xlsx,.xls,.eml,.txt,.html,.htm"></div>
  <div class="panel" style="margin-top:12px"><label>Or paste an email or text<textarea id="paste" rows="4" placeholder="Paste the body of an email or a typed order"></textarea></label><div class="acts" style="margin-top:8px"><button class="btn pri" id="rp">Read pasted text</button></div></div><div id="jobs"></div>`;
  el.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { impKind = b.dataset.k; PAGES.import(el); });
  OD.dropzone($('#drop'), $('#file'), fs => fs.forEach(f => start(f.name, () => OD.fileToPayload(f))));
  $('#rp').onclick = () => { const v = $('#paste').value.trim(); if (!v) return toast('Paste some text first'); start('Pasted text', async () => ({ text: v })); $('#paste').value = ''; };
  function start(name, getPayload) {
    const j = { id: 'j' + (++jobSeq), name, kind: impKind, status: 'reading' }; jobs.unshift(j); drawJobs();
    (async () => { try { j.rec = await POST('/api/import', { kind: j.kind, ...(await getPayload()) }); j.items = j.kind === 'order' && j.rec.customer_id ? await GET('/api/items?customer=' + j.rec.customer_id) : null; j.status = 'review'; } catch (e) { j.status = 'error'; j.err = e.message; } drawJobs(); })();
  }
  const drawJobs = () => { $('#jobs').innerHTML = jobs.filter(j => j.kind === impKind).map(j => `<div class="job" id="${j.id}"></div>`).join(''); jobs.filter(j => j.kind === impKind).forEach(drawJob); };
  async function reprice(j) { const r = j.rec; j.items = r.customer_id ? await GET('/api/items?customer=' + r.customer_id) : []; r.lines.forEach(l => { const it = j.items.find(x => x.id === l.item_id); if (it) { l.price = it.price; l.price_source = it.price_source; } }); }
  function drawJob(j) {
    const box = document.getElementById(j.id); if (!box) return;
    const head = `<div class="jh"><b>${esc(j.name)}</b>${j.status === 'reading' ? '<span><span class="spin"></span>Reading…</span>' : j.status === 'error' ? '<span class="chip bad">Could not read</span>' : j.status === 'done' ? '<span class="chip good">Saved</span>' : '<span class="chip warn">Check and save</span>'}</div>`;
    if (j.status === 'reading') { box.innerHTML = head + '<div class="jb muted">This can take up to a minute for photos and long PDFs.</div>'; return; }
    if (j.status === 'error' || j.status === 'done') { box.innerHTML = head + `<div class="jb">${esc(j.status === 'done' ? j.msg : j.err)}</div><div class="jf"><span></span><button class="btn sm" data-x>Dismiss</button></div>`; box.querySelector('[data-x]').onclick = () => { jobs = jobs.filter(x => x !== j); drawJobs(); }; return; }
    const r = j.rec, inv = j.kind === 'invoice', c = customers.find(x => x.id === r.customer_id);
    const custField = `<label>Customer<div class="sg"><input id="${j.id}c" autocomplete="off" value="${esc(c ? c.name : r.customer_text)}"></div></label>`;
    const custChip = c ? '<span class="chip good">Matched customer</span>' : `<span class="chip bad">Customer not matched</span>${r.customer_text ? `<button class="btn sm" data-newc>Add “${esc(r.customer_text)}” as a customer</button>` : ''}`;
    if (inv) {
      const cands = r.customer_id && r.manufacturer_id ? j.orders || [] : [];
      box.innerHTML = head + `<div class="jb"><div class="grid"><label>Manufacturer<select data-f="manufacturer_id"><option value="">Choose…</option>${mfrs.map(m => `<option value="${m.id}"${m.id === r.manufacturer_id ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>${custField}<label>Invoice number<input data-f="number" value="${esc(r.number)}"></label><label>Invoice date<input type="date" data-f="date" value="${esc(r.date)}"></label><label>Merchandise amount<input class="n" data-f="amount" value="${r.amount != null ? (+r.amount).toFixed(2) : ''}"></label><label>Linked order<select data-f="order_id"><option value="">None</option>${cands.map(o => `<option value="${o.id}"${r.order && r.order.id === o.id ? ' selected' : ''}>${esc(o.number)} · ${money(o.subtotal)}${o.po_number ? ' · PO ' + esc(o.po_number) : ''}</option>`).join('')}</select></label></div>
      <div class="row" style="margin-top:10px">${custChip}${r.manufacturer_id ? '<span class="chip good">Matched manufacturer</span>' : `<span class="chip bad">Choose the manufacturer${r.manufacturer_text ? ' (read as “' + esc(r.manufacturer_text) + '”)' : ''}</span>`}${r.order ? `<span class="chip acc">Linked to ${esc(r.order.number)} by PO</span>` : ''}</div></div><div class="jf"><button class="btn danger sm" data-x>Discard</button><button class="btn pri" data-save>Save invoice</button></div>`;
    } else {
      const sum = round2(r.lines.reduce((s, l) => s + (+l.qty || 0) * (+l.price || 0), 0)), unm = r.lines.filter(l => !l.item_id).length, gs = r.lines.filter(l => l.match === 'guess').length, un = r.lines.filter(l => l.unclear).length;
      box.innerHTML = head + `<div class="jb"><div class="grid">${custField}<label>Buyer name<input data-f="buyer_name" value="${esc(r.buyer_name)}"></label><label>Customer PO<input data-f="po" value="${esc(r.po)}"></label><label>Order date<input type="date" data-f="date" value="${esc(r.date)}"></label><label>Ship by<input type="date" data-f="ship_date" value="${esc(r.ship_date)}"></label></div>
      <div class="row" style="margin:10px 0">${custChip}${unm ? `<span class="chip bad">${unm} not in catalog (left out when saved)</span>` : ''}${gs ? `<span class="chip warn">${gs} guessed</span>` : ''}${un ? `<span class="chip warn">${un} hard to read</span>` : ''}</div>
      <div class="tw"><table><thead><tr><th>SKU</th><th>Manufacturer</th><th>As written</th><th class="n">Qty</th><th class="n">Price</th><th>Pricing</th><th class="n">Amount</th><th></th></tr></thead><tbody>${r.lines.map((l, i) => `<tr><td><input class="mono" style="width:110px" data-l="${i}" data-k="sku" value="${esc(l.sku)}">${l.match === 'guess' ? '<div class="hint">Guess, please check</div>' : ''}</td><td>${esc(l.manufacturer || '')}</td><td>${esc(l.written)}${l.unclear ? ' <span class="chip warn">hard to read</span>' : ''}${l.item_id && l.name !== l.written ? `<div class="hint">${esc(l.name)}</div>` : ''}</td><td class="n"><input class="n q" data-l="${i}" data-k="qty" value="${esc(l.qty)}"></td><td class="n"><input class="n" data-l="${i}" data-k="price" value="${(+l.price || 0).toFixed(2)}"></td><td>${!l.item_id ? '<span class="chip bad">Not in catalog</span>' : `<span class="chip ${l.price_source === 'Customer price' ? 'acc' : ''}">${esc(l.price_source)}</span>`}${l.doc_price != null && l.item_id && Math.abs(l.doc_price - l.price) > 0.004 ? `<div class="hint">Doc ${money(l.doc_price)} · <a href="#" data-l="${i}" data-usedoc>use</a></div>` : ''}</td><td class="n">${money((+l.qty || 0) * (+l.price || 0))}</td><td><button class="btn ghost sm" data-rm="${i}">✕</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted">No line items were found.</td></tr>'}</tbody></table></div>
      <div class="right mono" style="margin-top:8px">Lines ${money(sum)}</div></div><div class="jf"><button class="btn danger sm" data-x>Discard</button><button class="btn pri" data-save>Create order${new Set(r.lines.filter(l => l.item_id).map(l => l.manufacturer_id)).size > 1 ? 's (one per manufacturer)' : ''}</button></div>`;
    }
    suggest(box.querySelector('#' + j.id + 'c'), q => { const t = q.trim().toLowerCase(); return customers.filter(x => !t || x.name.toLowerCase().includes(t)).slice(0, 8).map(x => ({ label: x.name, sub: x.rep_name || '', id: x.id })); }, async it => { r.customer_id = it.id; if (!inv) await reprice(j); else await loadCandidates(j); drawJob(j); });
    box.querySelectorAll('[data-f]').forEach(i => i.onchange = async () => { const k = i.dataset.f; r[k === 'order_id' ? 'order' : k] = k === 'manufacturer_id' ? (+i.value || null) : k === 'order_id' ? (j.orders || []).find(o => o.id === +i.value) || null : i.value; if (k === 'manufacturer_id') { await loadCandidates(j); drawJob(j); } });
    box.querySelectorAll('[data-l][data-k]').forEach(i => i.onchange = () => { const l = r.lines[+i.dataset.l], k = i.dataset.k; if (k === 'qty') l.qty = num(i.value) || 0; else if (k === 'price') l.price = num(i.value) || 0; else { const it = (j.items || []).find(x => nsku(x.sku) === nsku(i.value) && (!l.manufacturer_id || x.manufacturer_id === l.manufacturer_id)) || (j.items || []).find(x => nsku(x.sku) === nsku(i.value)); l.sku = i.value; if (it) Object.assign(l, { item_id: it.id, manufacturer_id: it.manufacturer_id, manufacturer: it.manufacturer_name, name: it.name, price: it.price, price_source: it.price_source, match: 'exact' }); else { l.item_id = null; l.price_source = 'Not in catalog'; } } drawJob(j); });
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { r.lines.splice(+b.dataset.rm, 1); drawJob(j); });
    box.querySelectorAll('[data-usedoc]').forEach(a => a.onclick = e => { e.preventDefault(); const l = r.lines[+a.dataset.l]; l.price = l.doc_price; drawJob(j); });
    const nc = box.querySelector('[data-newc]'); if (nc) nc.onclick = async () => { try { const x = await POST('/api/customers', { name: r.customer_text }); customers.splice(0, customers.length, ...(await GET('/api/customers'))); r.customer_id = x.id; if (!inv) await reprice(j); else await loadCandidates(j); drawJob(j); } catch (e) { fail(e); } };
    box.querySelector('[data-x]').onclick = () => { jobs = jobs.filter(x => x !== j); drawJobs(); };
    box.querySelector('[data-save]').onclick = async ev => { ev.target.disabled = true; try { await save(j); } catch (e) { ev.target.disabled = false; fail(e); } };
  }
  async function loadCandidates(j) { const r = j.rec; j.orders = r.customer_id && r.manufacturer_id ? (await GET('/api/orders?mfr=' + r.manufacturer_id)).filter(o => o.customer_id === r.customer_id && o.status !== 'CANCELLED') : []; }
  async function save(j) {
    const r = j.rec;
    if (!r.customer_id) throw new Error('Pick the customer first');
    if (j.kind === 'invoice') {
      if (!r.manufacturer_id) throw new Error('Choose the manufacturer');
      await POST('/api/invoices', { manufacturer_id: r.manufacturer_id, customer_id: r.customer_id, order_id: r.order ? r.order.id : null, number: r.number, inv_date: r.date, amount: r.amount, source: 'import' });
      j.msg = 'Invoice saved. Post it to a commission check from Commissions.';
    } else {
      const ok = r.lines.filter(l => l.item_id), left = r.lines.length - ok.length;
      if (!ok.length) throw new Error('None of the lines match items in the catalog.');
      if (ok.some(l => !(+l.qty > 0))) throw new Error('Every line needs a quantity');
      const by = new Map(); ok.forEach(l => { if (!by.has(l.manufacturer_id)) by.set(l.manufacturer_id, []); by.get(l.manufacturer_id).push(l); });
      const res = await POST('/api/orders/batch', { orders: [...by].map(([mid, ls]) => ({ customer_id: r.customer_id, manufacturer_id: mid, buyer_name: r.buyer_name, customer_po: r.po, po_number: r.po, order_date: r.date, ship_date: r.ship_date, instructions: r.notes, source: 'import', lines: ls.map(l => ({ item_id: l.item_id, sku: l.sku, qty: l.qty, price: l.price, manual: Math.abs(l.price - (j.items.find(x => x.id === l.item_id) || {}).price) > 0.004 ? 1 : 0 })) })) });
      j.msg = (res.orders.some(o => (o.warnings || []).length) ? 'Quantities adjusted: ' + res.orders.flatMap(o => o.warnings || []).join(' ') + ' ' : '') + 'Created ' + res.orders.map(o => o.number + ' (' + o.manufacturer + ', ' + o.status + ')').join(', ') + (left ? `. ${left} line${left > 1 ? 's were' : ' was'} left out because not in the catalog.` : '.');
    }
    j.status = 'done'; drawJob(j);
  }
  drawJobs();
};
})();

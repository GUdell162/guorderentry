// Setup screens: Customers, Manufacturers, Items, Price Lists (with the update wizard), Team.
(function () {
'use strict';
const { $, esc, money, round2, num, nsku, today, fmtD, isAdmin, GET, POST, DEL, toast, fail, modal, closeModal, suggest, PAGES, go } = OD;
const opts = (arr, sel, f = x => x) => arr.map(x => `<option value="${x.id}"${String(x.id) === String(sel) ? ' selected' : ''}>${esc(f(x))}</option>`).join('');
const val = (root, k) => { const e = root.querySelector(`[data-k="${k}"]`); return e ? e.value : ''; };
const fields = (root, keys) => Object.fromEntries(keys.map(k => [k, val(root, k)]));
const closeBtn = '<button class="btn ghost sm" id="mc">Close</button>';

/* ---------------- Customers ---------------- */
OD.customerDialog = async (id, done) => {
  const [mfrs, users, items, c, lists] = await Promise.all([GET('/api/manufacturers'), isAdmin() ? GET('/api/users') : [], isAdmin() ? GET('/api/items') : [], id ? GET('/api/customers/' + id) : { accounts: [], prices: [] }, isAdmin() ? GET('/api/pricelists') : []]);
  const accts = (c.accounts || []).map(a => ({ ...a })), prices = (c.prices || []).map(p => ({ ...p }));
  modal(`<div class="between"><h2>${id ? 'Edit customer' : 'New customer'}</h2>${closeBtn}</div>
  <div class="grid"><label>Store name *<input data-k="name" value="${esc(c.name)}" autofocus></label><label>Buyer / contact<input data-k="contact" value="${esc(c.contact)}"></label><label>Email<input data-k="email" value="${esc(c.email)}"></label><label>Phone<input data-k="phone" value="${esc(c.phone)}"></label><label>Address<input data-k="address" value="${esc(c.address)}"></label><label>Zip<input data-k="zip" value="${esc(c.zip)}"></label><label>Default terms<input data-k="terms" value="${esc(c.terms || 'Net 30')}"></label>${isAdmin() ? `<label>Salesperson<select data-k="rep_id"><option value="">Unassigned</option>${opts(users.filter(u => u.role === 'rep'), c.rep_id, u => u.name)}</select></label>` : ''}</div>
  ${isAdmin() ? `<h3 style="margin:16px 0 6px">Manufacturer accounts</h3><p class="hint">The account number, price list and discount that apply when this store orders from each manufacturer.</p><div id="accts"></div><button class="btn sm" id="aa">Add manufacturer</button>
  <h3 style="margin:16px 0 6px">Special prices for this store</h3><p class="hint">These beat the price list and discount. Add only the items this store gets a different price on.</p><div id="pr"></div><div class="sg" style="max-width:360px"><input id="pa" placeholder="Add an item: number or description" autocomplete="off" style="width:100%"></div>` : ''}
  <div class="foot">${id && isAdmin() ? '<button class="btn danger" id="del" style="margin-right:auto">Delete</button>' : ''}<button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Save</button></div>`, true);
  $('#mc').onclick = $('#cn').onclick = closeModal;
  if (isAdmin()) {
    const dA = () => { $('#accts').innerHTML = accts.map((a, i) => `<div class="row" style="margin-bottom:6px"><select data-i="${i}" data-f="manufacturer_id"><option value="">Manufacturer…</option>${opts(mfrs, a.manufacturer_id, m => m.name)}</select><input data-i="${i}" data-f="account_no" placeholder="Account #" value="${esc(a.account_no)}" style="width:110px"><select data-i="${i}" data-f="price_list_id"><option value="">No price list</option>${opts(lists.filter(l => l.manufacturer_id === a.manufacturer_id), a.price_list_id, l => l.name)}</select><input data-i="${i}" data-f="discount_pct" class="n" placeholder="Disc %" value="${a.discount_pct || ''}" style="width:70px" aria-label="Discount percent"><input data-i="${i}" data-f="terms" placeholder="Terms" value="${esc(a.terms)}" style="width:90px"><button class="btn ghost sm" data-rm="${i}">✕</button></div>`).join('');
      $('#accts').querySelectorAll('[data-f]').forEach(e => e.onchange = () => { accts[+e.dataset.i][e.dataset.f] = e.dataset.f === 'manufacturer_id' || e.dataset.f === 'price_list_id' ? (+e.value || null) : e.value; if (e.dataset.f === 'manufacturer_id') { accts[+e.dataset.i].price_list_id = null; dA(); } });
      $('#accts').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { accts.splice(+b.dataset.rm, 1); dA(); }); };
    const dP = () => { $('#pr').innerHTML = prices.length ? `<div class="tw" style="margin-bottom:8px"><table><thead><tr><th>Item</th><th class="n">Base</th><th class="n">Store price</th><th></th></tr></thead><tbody>${prices.map((p, i) => `<tr><td><b class="sku">${esc(p.sku)}</b><div class="hint">${esc(p.manufacturer_name)} · ${esc(p.name)}</div></td><td class="n">${money(p.base_price)}</td><td class="n"><input class="n" data-i="${i}" value="${(+p.price).toFixed(2)}"></td><td><button class="btn ghost sm" data-rm="${i}">✕</button></td></tr>`).join('')}</tbody></table></div>` : '';
      $('#pr').querySelectorAll('input').forEach(e => e.onchange = () => prices[+e.dataset.i].price = num(e.value) || 0);
      $('#pr').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { prices.splice(+b.dataset.rm, 1); dP(); }); };
    $('#aa').onclick = () => { accts.push({ manufacturer_id: null, account_no: '', price_list_id: null, discount_pct: 0, terms: '' }); dA(); };
    suggest($('#pa'), q => { const s = q.toLowerCase().trim(); return items.filter(i => !prices.some(p => p.item_id === i.id) && (!s || (i.sku + ' ' + i.name).toLowerCase().includes(s))).slice(0, 8).map(i => ({ label: i.sku, sub: i.manufacturer_name + ' · ' + i.name, i })); }, it => { prices.push({ item_id: it.i.id, sku: it.i.sku, name: it.i.name, manufacturer_name: it.i.manufacturer_name, base_price: it.i.base_price, price: it.i.base_price }); $('#pa').value = ''; dP(); });
    dA(); dP();
    const d = $('#del'); if (d) OD.confirmClick(d, 'Click again to delete', async () => { try { await DEL('/api/customers/' + id); closeModal(); toast('Customer deleted'); done && done(null); } catch (e) { fail(e); } });
  }
  $('#sv').onclick = async () => {
    const b = fields($('.dlg'), ['name', 'contact', 'email', 'phone', 'address', 'zip', 'terms']); if (!b.name.trim()) return toast('Store name is required');
    if (id) b.id = id;
    if (isAdmin()) { b.rep_id = +val($('.dlg'), 'rep_id') || null; b.accounts = accts.filter(a => a.manufacturer_id); b.prices = prices; }
    try { const r = await POST('/api/customers', b); closeModal(); toast('Customer saved'); done && done(r.id); } catch (e) { fail(e); }
  };
};
PAGES.customers = async el => {
  const [rows, users] = await Promise.all([GET('/api/customers'), isAdmin() ? GET('/api/users') : []]); let q = '', rep = '';
  el.innerHTML = `<div class="head"><div><h1>Customers</h1><p>${isAdmin() ? 'Every retailer the agency sells to.' : 'Your retailers.'}</p></div><div class="acts">${isAdmin() ? '<button class="btn" id="imp">Import list</button>' : ''}<button class="btn pri" id="nw">Add customer</button></div></div>
  <div class="bar"><input id="q" type="search" placeholder="Search name, contact, zip">${isAdmin() ? `<select id="fr"><option value="">All salespeople</option>${opts(users.filter(u => u.role === 'rep'), '', u => u.name)}</select>` : ''}</div><div id="l"></div>`;
  const draw = () => { const t = q.toLowerCase(), r = rows.filter(c => (!t || [c.name, c.contact, c.zip, c.email].join(' ').toLowerCase().includes(t)) && (!rep || String(c.rep_id) === rep));
    $('#l').innerHTML = r.length ? `<div class="tw"><table><thead><tr><th>Store</th><th>Contact</th><th>Zip</th><th>Salesperson</th>${isAdmin() ? '<th class="n">Accounts</th><th class="n">Own prices</th>' : ''}<th></th></tr></thead><tbody>${r.map(c => `<tr class="click" data-id="${c.id}"><td><b>${esc(c.name)}</b></td><td>${esc(c.contact)}<div class="hint">${esc(c.email)}</div></td><td>${esc(c.zip)}</td><td>${esc(c.rep_name || '')}</td>${isAdmin() ? `<td class="n">${c.accounts}</td><td class="n">${c.own_prices}</td>` : ''}<td class="right"><button class="btn sm" data-o>New order</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h2>No customers</h2><p>Add a store to get started.</p></div>';
    $('#l').querySelectorAll('tr.click').forEach(t => t.onclick = e => { const id = +t.dataset.id; if (e.target.closest('[data-o]')) { const c = rows.find(x => x.id === id); OD.S.shop.customer_id = id; OD.S.shop.customer_name = c.name; OD.S.shop.basket = []; try { localStorage.setItem('od_shop', JSON.stringify({ customer_id: id, customer_name: c.name, basket: [] })); } catch (e2) {} return go('shop'); } OD.customerDialog(id, () => PAGES.customers(el)).catch(fail); }); };
  $('#q').oninput = e => { q = e.target.value; draw(); }; if ($('#fr')) $('#fr').onchange = e => { rep = e.target.value; draw(); };
  $('#nw').onclick = () => OD.customerDialog(0, () => PAGES.customers(el)).catch(fail);
  if ($('#imp')) $('#imp').onclick = () => {
    modal(`<div class="between"><h2>Import customers</h2>${closeBtn}</div><p class="hint">Paste or choose a spreadsheet with a header row. Recognized columns: name, contact, email, phone, address, zip, terms, rep email. Existing store names are skipped.</p><textarea id="t" rows="6" autofocus></textarea><div class="row" style="margin-top:8px"><input type="file" id="f" accept=".csv,.tsv,.txt,.xlsx,.xls"></div><div class="foot"><button class="btn pri" id="go">Import</button></div>`);
    $('#mc').onclick = closeModal;
    $('#go').onclick = async () => { try { let t = $('#t').value; const f = $('#f').files[0]; if (f) t = /\.(xlsx|xls)$/i.test(f.name) ? (await OD.sheetToText(f))[0] : await f.text();
      const rs = OD.splitRows(t); if (rs.length < 2) return toast('Include a header row and at least one customer');
      const h = rs[0].map(x => x.toLowerCase()), ix = re => h.findIndex(x => re.test(x));
      const col = { name: ix(/name|store|customer|company/), contact: ix(/contact|buyer/), email: ix(/^e-?mail|email$/), phone: ix(/phone|tel/), address: ix(/address|street/), zip: ix(/zip|postal/), terms: ix(/terms/), rep_email: ix(/rep/) };
      if (col.name < 0) return toast('Could not find a name column');
      const out = rs.slice(1).map(r => Object.fromEntries(Object.entries(col).map(([k, i]) => [k, i >= 0 ? r[i] || '' : ''])));
      const r = await POST('/api/customers/import', { rows: out }); closeModal(); toast(`${r.added} added, ${r.skipped} already existed`); PAGES.customers(el); } catch (e) { fail(e); } };
  };
  draw();
};

/* ---------------- Manufacturers ---------------- */
PAGES.manufacturers = async el => {
  const rows = await GET('/api/manufacturers');
  el.innerHTML = `<div class="head"><div><h1>Manufacturers</h1><p>The lines the agency represents.</p></div><div class="acts">${isAdmin() ? '<button class="btn pri" id="nw">Add manufacturer</button>' : ''}</div></div>
  ${rows.length ? `<div class="tw"><table><thead><tr><th>Manufacturer</th><th>Code</th><th>Order email</th><th class="n">Minimum</th>${isAdmin() ? '<th class="n">Commission</th>' : ''}<th class="n">Items</th>${isAdmin() ? '<th class="n">Lists</th>' : ''}</tr></thead><tbody>${rows.map(m => `<tr class="${isAdmin() ? 'click' : ''}" data-id="${m.id}"><td><b>${esc(m.name)}</b>${m.notes ? `<div class="hint">${esc(m.notes)}</div>` : ''}</td><td>${esc(m.code)}</td><td>${esc(m.email)}<div class="hint">${esc(m.phone)}</div></td><td class="n">${m.min_order ? money(m.min_order) : '—'}</td>${isAdmin() ? `<td class="n">${m.commission_rate}%</td>` : ''}<td class="n">${m.item_count}</td>${isAdmin() ? `<td class="n">${m.list_count}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h2>No manufacturers yet</h2></div>'}`;
  const edit = m => {
    m = m || {}; modal(`<div class="between"><h2>${m.id ? 'Edit' : 'New'} manufacturer</h2>${closeBtn}</div><div class="grid"><label>Name *<input data-k="name" value="${esc(m.name)}" autofocus></label><label>Code<input data-k="code" value="${esc(m.code)}"></label><label>Order email<input data-k="email" value="${esc(m.email)}"></label><label>Phone<input data-k="phone" value="${esc(m.phone)}"></label><label>Order minimum ($)<input data-k="min_order" class="n" value="${m.min_order || ''}"></label><label>Agency commission %<input data-k="commission_rate" class="n" value="${m.commission_rate || ''}"></label></div><label style="margin-top:10px">Notes<textarea data-k="notes" rows="2">${esc(m.notes)}</textarea></label><div class="foot">${m.id ? '<button class="btn danger" id="del" style="margin-right:auto">Delete</button>' : ''}<button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Save</button></div>`);
    $('#mc').onclick = $('#cn').onclick = closeModal;
    const d = $('#del'); if (d) OD.confirmClick(d, 'Click again to delete', async () => { try { await DEL('/api/manufacturers/' + m.id); closeModal(); PAGES.manufacturers(el); } catch (e) { fail(e); } });
    $('#sv').onclick = async () => { const b = fields($('.dlg'), ['name', 'code', 'email', 'phone', 'min_order', 'commission_rate', 'notes']); if (!b.name.trim()) return toast('Name is required'); if (m.id) b.id = m.id; try { await POST('/api/manufacturers', b); closeModal(); PAGES.manufacturers(el); } catch (e) { fail(e); } };
  };
  if (isAdmin()) { $('#nw').onclick = () => edit(); el.querySelectorAll('tr.click').forEach(t => t.onclick = () => edit(rows.find(x => x.id === +t.dataset.id))); }
};

/* ---------------- Items ---------------- */
PAGES.items = async el => {
  const [items, mfrs] = await Promise.all([GET('/api/items'), GET('/api/manufacturers')]); let q = '', mf = '';
  el.innerHTML = `<div class="head"><div><h1>Items</h1><p>${items.length} items across ${mfrs.length} manufacturers.${isAdmin() ? ' To load or update prices from a file, use Price Lists.' : ''}</p></div><div class="acts">${isAdmin() ? '<a class="btn" href="#/pricelists">Update prices</a><button class="btn pri" id="nw">Add item</button>' : ''}</div></div>
  <div class="bar"><input id="q" type="search" placeholder="Search item number, description, UPC"><select id="mf"><option value="">All manufacturers</option>${opts(mfrs, '', m => m.name)}</select></div><div id="l"></div>`;
  const draw = () => { const t = q.toLowerCase(), r = items.filter(i => (!mf || String(i.manufacturer_id) === mf) && (!t || (i.sku + ' ' + i.name + ' ' + i.upc).toLowerCase().includes(t))), s = r.slice(0, 300);
    $('#l').innerHTML = r.length ? `<div class="tw"><table><thead><tr><th>Item</th><th>Manufacturer</th><th>UPC</th><th class="n">Min</th><th class="n">MSRP</th><th class="n">${isAdmin() ? 'Base price' : 'Price'}</th></tr></thead><tbody>${s.map(i => `<tr class="${isAdmin() ? 'click' : ''}" data-id="${i.id}"><td><b class="sku">${esc(i.sku)}</b><div>${esc(i.name)}</div></td><td>${esc(i.manufacturer_name)}</td><td class="mono">${esc(i.upc)}</td><td class="n">${i.min_qty}</td><td class="n">${i.msrp ? money(i.msrp) : ''}</td><td class="n">${money(isAdmin() ? i.base_price : i.price)}</td></tr>`).join('')}</tbody></table></div>${r.length > s.length ? `<p class="hint">Showing ${s.length} of ${r.length}. Search to narrow.</p>` : ''}` : '<div class="empty"><h2>No items</h2><p>Add items by hand or import a price list.</p></div>';
    if (isAdmin()) $('#l').querySelectorAll('tr.click').forEach(t => t.onclick = () => edit(items.find(x => x.id === +t.dataset.id))); };
  const edit = it => {
    it = it || { manufacturer_id: mf || (mfrs[0] || {}).id, min_qty: 1, case_pack: 1 };
    modal(`<div class="between"><h2>${it.id ? 'Edit' : 'New'} item</h2>${closeBtn}</div><div class="grid"><label>Manufacturer<select data-k="manufacturer_id">${opts(mfrs, it.manufacturer_id, m => m.name)}</select></label><label>Item number *<input data-k="sku" value="${esc(it.sku)}" autofocus></label><label>Description<input data-k="name" value="${esc(it.name)}"></label><label>UPC<input data-k="upc" value="${esc(it.upc)}"></label><label>Category<input data-k="category" value="${esc(it.category)}"></label><label>Unit<input data-k="unit" value="${esc(it.unit)}"></label><label>Case pack<input data-k="case_pack" class="n" value="${it.case_pack || 1}"></label><label>Minimum qty<input data-k="min_qty" class="n" value="${it.min_qty || 1}"></label><label>MSRP<input data-k="msrp" class="n" value="${it.msrp || ''}"></label><label>Base wholesale price<input data-k="base_price" class="n" value="${it.base_price || ''}"></label><label>Image URL<input data-k="image_url" value="${esc(it.image_url)}"></label></div><div class="foot">${it.id ? '<button class="btn danger" id="del" style="margin-right:auto">Delete</button>' : ''}<button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Save</button></div>`);
    $('#mc').onclick = $('#cn').onclick = closeModal;
    const d = $('#del'); if (d) OD.confirmClick(d, 'Click again to delete', async () => { try { await DEL('/api/items/' + it.id); closeModal(); PAGES.items(el); } catch (e) { fail(e); } });
    $('#sv').onclick = async () => { const b = fields($('.dlg'), ['manufacturer_id', 'sku', 'name', 'upc', 'category', 'unit', 'case_pack', 'min_qty', 'msrp', 'base_price', 'image_url']); b.manufacturer_id = +b.manufacturer_id; if (it.id) b.id = it.id; try { await POST('/api/items', b); closeModal(); PAGES.items(el); } catch (e) { fail(e); } };
  };
  $('#q').oninput = e => { q = e.target.value; draw(); }; $('#mf').onchange = e => { mf = e.target.value; draw(); };
  if (isAdmin()) $('#nw').onclick = () => { if (!mfrs.length) return toast('Add a manufacturer first'); edit(); };
  draw();
};

/* ---------------- Price lists ---------------- */
PAGES.pricelists = async el => {
  const [lists, mfrs] = await Promise.all([GET('/api/pricelists'), GET('/api/manufacturers')]);
  el.innerHTML = `<div class="head"><div><h1>Price Lists</h1><p>Each manufacturer has base prices, plus optional named lists (price codes such as Premier or Tier 2) that stores are assigned to. When a manufacturer sends new prices, use Update prices.</p></div><div class="acts"><button class="btn" id="nl">New list</button><button class="btn pri" id="up">Update prices from a file</button></div></div>
  ${mfrs.length ? `<div class="tw"><table><thead><tr><th>Manufacturer</th><th>List</th><th>Effective</th><th class="n">Items</th><th class="n">Stores</th><th></th></tr></thead><tbody>${mfrs.map(m => `<tr><td><b>${esc(m.name)}</b></td><td>Base prices</td><td></td><td class="n">${m.item_count}</td><td></td><td class="right"><a class="btn sm" href="#/items">View</a></td></tr>${lists.filter(l => l.manufacturer_id === m.id).map(l => `<tr class="click" data-id="${l.id}"><td></td><td>${esc(l.name)}${l.note ? `<div class="hint">${esc(l.note)}</div>` : ''}</td><td>${fmtD(l.effective)}</td><td class="n">${l.items}</td><td class="n">${l.stores}</td><td class="right"><button class="btn sm">Open</button></td></tr>`).join('')}`).join('')}</tbody></table></div>` : '<div class="empty"><h2>Add a manufacturer first</h2></div>'}`;
  el.querySelectorAll('tr.click').forEach(t => t.onclick = () => go('pricelist/' + t.dataset.id));
  $('#up').onclick = () => updateWizard(mfrs, lists, el);
  $('#nl').onclick = () => {
    modal(`<div class="between"><h2>New price list</h2>${closeBtn}</div><div class="grid"><label>Manufacturer<select data-k="manufacturer_id">${opts(mfrs, '', m => m.name)}</select></label><label>List name<input data-k="name" placeholder="Premier, Tier 2…" autofocus></label><label>Effective date<input type="date" data-k="effective" value="${today()}"></label><label>Copy prices from<select data-k="copy_from"><option value="">Start empty</option>${opts(lists, '', l => l.manufacturer_name + ' · ' + l.name)}</select></label><label>Adjust copied prices by %<input data-k="copy_pct" class="n" placeholder="e.g. -10"></label></div><div class="foot"><button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Create</button></div>`);
    $('#mc').onclick = $('#cn').onclick = closeModal;
    $('#sv').onclick = async () => { const b = fields($('.dlg'), ['manufacturer_id', 'name', 'effective', 'copy_from', 'copy_pct']); b.manufacturer_id = +b.manufacturer_id; b.copy_from = +b.copy_from || null; b.copy_pct = num(b.copy_pct) || 0; try { const r = await POST('/api/pricelists', b); closeModal(); go('pricelist/' + r.id); } catch (e) { fail(e); } };
  };
};
PAGES.pricelist = async (el, id) => {
  const l = await GET('/api/pricelists/' + id), all = await GET('/api/items');
  const mine = all.filter(i => i.manufacturer_id === l.manufacturer_id);
  el.innerHTML = `<div class="head"><div><h1>${esc(l.manufacturer_name)} · ${esc(l.name)}</h1><p>Effective ${fmtD(l.effective) || '—'}. Items not on this list fall back to the base price (less any store discount).</p></div><div class="acts"><a class="btn" href="#/pricelists">All lists</a><button class="btn" id="up">Update from a file</button><button class="btn danger" id="del">Delete list</button></div></div>
  <div class="bar"><div class="sg" style="min-width:300px"><input id="add" placeholder="Add an item to this list" autocomplete="off" style="width:100%"></div></div>
  ${l.items.length ? `<div class="tw"><table><thead><tr><th>Item</th><th class="n">Base</th><th class="n">List price</th><th></th></tr></thead><tbody>${l.items.map(i => `<tr><td><b class="sku">${esc(i.sku)}</b><div class="hint">${esc(i.name)}</div></td><td class="n">${money(i.base_price)}</td><td class="n"><input class="n" data-i="${i.item_id}" value="${(+i.price).toFixed(2)}"></td><td><button class="btn ghost sm" data-rm="${i.item_id}">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h2>This list is empty</h2><p>Add items above, or load prices with Update from a file.</p></div>'}`;
  el.querySelectorAll('input[data-i]').forEach(i => i.onchange = async () => { try { await POST(`/api/pricelists/${id}/item`, { item_id: +i.dataset.i, price: num(i.value) || 0 }); toast('Saved'); } catch (e) { fail(e); } });
  el.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { await POST(`/api/pricelists/${id}/item`, { item_id: +b.dataset.rm, remove: 1 }); PAGES.pricelist(el, id); });
  suggest($('#add'), q => { const s = q.toLowerCase().trim(); return mine.filter(i => !l.items.some(x => x.item_id === i.id) && (!s || (i.sku + ' ' + i.name).toLowerCase().includes(s))).slice(0, 8).map(i => ({ label: i.sku, sub: i.name, i })); }, async it => { await POST(`/api/pricelists/${id}/item`, { item_id: it.i.id, price: it.i.base_price }); PAGES.pricelist(el, id); });
  OD.confirmClick($('#del'), 'Click again to delete', async () => { await DEL('/api/pricelists/' + id); go('pricelists'); });
  $('#up').onclick = async () => updateWizard(await GET('/api/manufacturers'), [l], el, l);
};

/* the price update wizard: file -> preview of what changes -> apply */
function updateWizard(mfrs, lists, page, fixedList) {
  let rows = null, meta = { adjust: 0, name: '', eff: today() }, mfr = fixedList ? fixedList.manufacturer_id : (mfrs[0] || {}).id, target = fixedList ? String(fixedList.id) : 'base', diff = null;
  const mfrLists = () => lists.filter(l => l.manufacturer_id === +mfr);
  const shell = () => modal(`<div class="between"><h2>Update prices</h2>${closeBtn}</div><div id="wz"></div>`, true) || ($('#mc').onclick = closeModal);
  shell();
  const step1 = () => {
    $('#wz').innerHTML = `<div class="grid" style="margin-bottom:12px"><label>Manufacturer<select id="wm" ${fixedList ? 'disabled' : ''}>${opts(mfrs, mfr, m => m.name)}</select></label><label>Update<select id="wt"><option value="base">Base prices</option>${mfrLists().map(l => `<option value="${l.id}">List: ${esc(l.name)}</option>`).join('')}${fixedList ? '' : '<option value="new">A new price list…</option>'}</select></label><label id="nn" hidden>New list name<input id="wn" placeholder="2027 Wholesale"></label><label>Effective date<input type="date" id="we" value="${today()}"></label><label>Adjust all prices by %<input class="n" id="wa" placeholder="e.g. 4 for +4%"></label></div>
    <div class="drop" id="dz" tabindex="0" role="button"><b>Drop the manufacturer’s price list here</b>Excel, CSV, PDF or a photo. Item number and price columns are found automatically.<input type="file" id="wf" hidden accept=".csv,.tsv,.txt,.xlsx,.xls,.pdf,image/*"></div>
    <label style="margin-top:10px">Or paste rows<textarea id="wp" rows="4" placeholder="Item number, description, price"></textarea></label><div class="foot"><button class="btn pri" id="wg">Preview changes</button></div>`;
    $('#wm').onchange = e => { mfr = +e.target.value; target = 'base'; step1(); }; $('#wt').value = target; $('#wt').onchange = e => { target = e.target.value; $('#nn').hidden = target !== 'new'; }; $('#nn').hidden = target !== 'new';
    OD.dropzone($('#dz'), $('#wf'), async fs => { try { $('#dz').innerHTML = '<span class="spin"></span>Reading…'; rows = await readPrices(fs[0]); preview(); } catch (e) { fail(e); step1(); } });
    $('#wg').onclick = async () => { try { const t = $('#wp').value.trim(); if (!t) return toast('Drop a file or paste some rows'); rows = OD.parseTable(t); if (!rows) return toast('Could not find item numbers and prices'); preview(); } catch (e) { fail(e); } };
  };
  async function readPrices(f) {
    const ext = f.name.split('.').pop().toLowerCase();
    if (/^(csv|tsv|txt|xlsx|xls)$/.test(ext)) { const t = /^(xlsx|xls)$/.test(ext) ? (await OD.sheetToText(f)).join('\n') : await f.text(); const r = OD.parseTable(t); if (r) return r; if (!OD.ME.config.ai) throw new Error('Could not find item number and price columns'); }
    const p = await OD.fileToPayload(f), r = await POST('/api/import', { kind: 'price', ...p }); if (!r.rows || !r.rows.length) throw new Error('No prices found in that file'); return r.rows;
  }
  async function preview() {
    if ($('#wa')) meta = { adjust: num($('#wa').value) || 0, name: $('#wn').value, eff: $('#we').value || today() };
    $('#wz').innerHTML = '<div class="empty"><span class="spin"></span>Comparing…</div>';
    const adjust = meta.adjust;
    try {
      diff = await POST('/api/prices/diff', { target, manufacturer_id: mfr, rows, adjust }); diff.adjust = adjust;
      const d = diff, tab = (name, arr, cols) => arr.length ? `<h3 style="margin:14px 0 6px">${name} (${arr.length})</h3><div class="tw" style="max-height:240px;overflow:auto"><table><tbody>${arr.slice(0, 200).map(cols).join('')}</tbody></table></div>` : '';
      $('#wz').innerHTML = `<div class="kpis"><div class="kpi"><small>Changed</small><b>${d.changed.length}</b></div><div class="kpi"><small>New</small><b>${d.added.length}</b></div><div class="kpi"><small>Not in file</small><b>${d.missing.length}</b></div><div class="kpi"><small>Unchanged</small><b>${d.same.length}</b></div></div>
      ${tab('Price changes', d.changed, r => `<tr><td><b class="sku">${esc(r.sku)}</b><div class="hint">${esc(r.name)}</div></td><td class="n">${money(r.old)}</td><td>→</td><td class="n"><b>${money(r.price)}</b></td><td class="n"><span class="chip ${r.price > r.old ? 'warn' : 'good'}">${r.old ? ((r.price - r.old) / r.old * 100).toFixed(1) + '%' : ''}</span></td></tr>`)}
      ${tab('New items', d.added, r => `<tr><td><b class="sku">${esc(r.sku)}</b><div class="hint">${esc(r.name)}</div></td><td class="n"><b>${money(r.price)}</b></td></tr>`)}
      ${tab('In the catalog but not in this file', d.missing, r => `<tr><td><b class="sku">${esc(r.sku)}</b><div class="hint">${esc(r.name)}</div></td><td class="n">${money(r.old != null ? r.old : r.price)}</td></tr>`)}
      <div class="row" style="margin-top:12px"><label class="chk"><input type="checkbox" id="an" checked>Add new items</label>${target !== 'base' && target !== 'new' ? '<label class="chk"><input type="checkbox" id="rm">Remove items not in the file from this list</label>' : ''}</div>
      <div class="foot"><button class="btn" id="bk">Back</button><button class="btn pri" id="ap">Apply ${d.changed.length + d.added.length} updates</button></div>`;
      $('#bk').onclick = step1;
      $('#ap').onclick = async () => { try { const r = await POST('/api/prices/apply', { target, manufacturer_id: mfr, rows, adjust: diff.adjust, addNew: $('#an').checked, removeMissing: !!($('#rm') && $('#rm').checked), newName: meta.name, effective: meta.eff }); closeModal(); toast(r.updated + ' prices updated'); const h = location.hash; if (h.startsWith('#/pricelist/')) PAGES.pricelist(page, h.split('/')[2]); else if (OD.PAGES.pricelists) PAGES.pricelists(page); } catch (e) { fail(e); } };
    } catch (e) { fail(e); step1(); }
  }
  step1();
}

/* ---------------- Team and commission rates ---------------- */
PAGES.team = async el => {
  const [users, mfrs, rates] = await Promise.all([GET('/api/users'), GET('/api/manufacturers'), GET('/api/rates')]);
  const rate = (u, m) => { const r = rates.find(x => x.rep_id === u && x.manufacturer_id === m); return r ? r.rate : ''; };
  el.innerHTML = `<div class="head"><div><h1>Team</h1><p>Salespeople and office staff, and what each salesperson earns. Salespeople never see commissions or rates.</p></div><div class="acts"><button class="btn pri" id="nu">Add person</button></div></div>
  <div class="tw"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead><tbody>${users.map(u => `<tr class="click" data-id="${u.id}"><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td><td>${u.role === 'admin' ? 'Agency admin' : 'Salesperson'}${u.active ? '' : ' <span class="chip bad">inactive</span>'}</td><td></td></tr>`).join('')}</tbody></table></div>
  <h2 style="margin:22px 0 6px">Salesperson commission rates</h2><p class="hint">Percent of invoice merchandise. “Default” applies to any manufacturer left blank.</p>
  <div class="tw"><table><thead><tr><th>Salesperson</th><th class="n">Default %</th>${mfrs.map(m => `<th class="n">${esc(m.name)}</th>`).join('')}</tr></thead><tbody>${users.filter(u => u.role === 'rep').map(u => `<tr><td><b>${esc(u.name)}</b></td>${[0, ...mfrs.map(m => m.id)].map(mid => `<td class="n"><input class="n" style="width:64px" data-u="${u.id}" data-m="${mid}" value="${rate(u.id, mid)}" aria-label="Rate"></td>`).join('')}</tr>`).join('') || '<tr><td class="muted">No salespeople yet</td></tr>'}</tbody></table></div>`;
  el.querySelectorAll('input[data-u]').forEach(i => i.onchange = async () => { try { if (i.value.trim() === '') await POST('/api/rates', { rep_id: +i.dataset.u, manufacturer_id: +i.dataset.m, remove: 1 }); else await POST('/api/rates', { rep_id: +i.dataset.u, manufacturer_id: +i.dataset.m, rate: num(i.value) || 0 }); toast('Saved'); } catch (e) { fail(e); } });
  const edit = u => { u = u || { role: 'rep', active: 1 };
    modal(`<div class="between"><h2>${u.id ? 'Edit' : 'Add'} person</h2>${closeBtn}</div><div class="grid"><label>Name<input data-k="name" value="${esc(u.name)}" autofocus></label><label>Email (sign-in)<input data-k="email" value="${esc(u.email)}"></label><label>Role<select data-k="role"><option value="rep"${u.role === 'rep' ? ' selected' : ''}>Salesperson</option><option value="admin"${u.role === 'admin' ? ' selected' : ''}>Agency admin</option></select></label><label>${u.id ? 'New password (leave blank to keep)' : 'Password'}<input data-k="password" type="password" autocomplete="new-password"></label>${u.id ? `<label>Status<select data-k="active"><option value="1"${u.active ? ' selected' : ''}>Active</option><option value="0"${u.active ? '' : ' selected'}>Inactive (cannot sign in)</option></select></label>` : ''}</div><div class="foot"><button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Save</button></div>`);
    $('#mc').onclick = $('#cn').onclick = closeModal;
    $('#sv').onclick = async () => { const b = fields($('.dlg'), ['name', 'email', 'role', 'password', 'active']); if (u.id) { b.id = u.id; b.active = +b.active; } else delete b.active; try { await POST('/api/users', b); closeModal(); PAGES.team(el); } catch (e) { fail(e); } };
  };
  $('#nu').onclick = () => edit(); el.querySelectorAll('tr.click').forEach(t => t.onclick = () => edit(users.find(x => x.id === +t.dataset.id)));
};
})();

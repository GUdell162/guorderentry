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
  <div class="grid"><label>Store name *<input data-k="name" value="${esc(c.name)}" autofocus></label><label>Buyer / contact<input data-k="contact" value="${esc(c.contact)}"></label><label>Email<input data-k="email" value="${esc(c.email)}"></label><label>Phone<input data-k="phone" value="${esc(c.phone)}"></label><label>Address<input data-k="address" value="${esc(c.address)}"></label><label>Zip<input data-k="zip" value="${esc(c.zip)}"></label><label>Default terms<input data-k="terms" value="${esc(c.terms || 'Net 30')}"></label>${isAdmin() ? `<label>Salesperson<select data-k="rep_id"><option value="">Unassigned</option>${opts(users.filter(u => u.role === 'rep' || u.id === c.rep_id), c.rep_id, u => u.name)}</select></label>` : ''}${c.mt_id ? `<label>MarketTime ID<input value="${esc(c.mt_id)}" readonly></label>` : ''}</div>
  <label style="display:block;margin-top:10px">Other ship-to locations<textarea data-k="ship_tos" rows="3" placeholder="One location per line">${esc(c.ship_tos)}</textarea></label>
  ${isAdmin() ? `<label style="display:block;margin-top:10px">Office notes (salespeople never see these)<textarea data-k="notes" rows="3" placeholder="Pricing and discount notes">${esc(c.notes)}</textarea></label>` : ''}
  ${isAdmin() ? `<h3 style="margin:16px 0 6px">Manufacturer accounts</h3><p class="hint">How this store is priced with each manufacturer: price list (Distributor, Redistributor, OTC or Wholesale), price code, % discount, and whether it is a redistributor.</p><div id="accts"></div><button class="btn sm" id="aa">Add manufacturer</button>
  <h3 style="margin:16px 0 6px">Special prices for this store</h3><p class="hint">These beat the price list and discount. Add only the items this store gets a different price on.</p><div id="pr"></div><div class="sg" style="max-width:360px"><input id="pa" placeholder="Add an item: number or description" autocomplete="off" style="width:100%"></div>` : ''}
  <div class="foot">${id && isAdmin() ? `<span style="margin-right:auto;display:flex;gap:8px">${c.active === 0 ? '<button class="btn" id="react">Make active</button>' : '<button class="btn" id="ina">Make inactive</button>'}<button class="btn danger" id="del">Delete</button></span>` : ''}<button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Save</button></div>`, true);
  $('#mc').onclick = $('#cn').onclick = closeModal;
  if (isAdmin()) {
    const dA = () => { $('#accts').innerHTML = accts.map((a, i) => `<div class="grp"><div class="row" style="margin-bottom:6px"><select data-i="${i}" data-f="manufacturer_id"><option value="">Manufacturer…</option>${opts(mfrs, a.manufacturer_id, m => m.name)}</select><span style="flex:1"></span><button class="btn ghost sm" data-rm="${i}" aria-label="Remove">✕</button></div>
      <div class="row" style="margin-bottom:6px"><label>Price code<select data-i="${i}" data-f="price_list_id"><option value="">None</option>${opts(lists.filter(l => l.manufacturer_id === a.manufacturer_id), a.price_list_id, l => l.name)}</select></label><label>Price list<select data-i="${i}" data-f="price_level">${['Distributor', 'Redistributor', 'OTC', 'Wholesale'].map(p => `<option${(a.price_level === 'Salon' ? 'Wholesale' : a.price_level || 'Distributor') === p ? ' selected' : ''}>${p}</option>`).join('')}</select></label><label>Extra discount %<input data-i="${i}" data-f="discount_pct" class="n" value="${a.discount_pct || ''}" style="width:80px"></label>
      <label class="chk" style="margin-top:18px"><input type="checkbox" data-i="${i}" data-f="redistributor" ${a.redistributor ? 'checked' : ''}>Redistributor (no volume pricing)</label><label class="chk" style="margin-top:18px"><input type="checkbox" data-i="${i}" data-f="volume_floor" ${a.volume_floor ? 'checked' : ''}>Always lowest volume price</label></div>
      <label>Special instructions for this manufacturer<input data-i="${i}" data-f="instructions" value="${esc(a.instructions)}"></label></div>`).join('');
      $('#accts').querySelectorAll('[data-f]').forEach(e => e.onchange = () => { const k = e.dataset.f, a = accts[+e.dataset.i]; a[k] = e.type === 'checkbox' ? (e.checked ? 1 : 0) : (k === 'manufacturer_id' || k === 'price_list_id') ? (+e.value || null) : e.value; if (k === 'manufacturer_id') { a.price_list_id = null; dA(); } });
      $('#accts').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { accts.splice(+b.dataset.rm, 1); dA(); }); };
    const dP = () => { $('#pr').innerHTML = prices.length ? `<div class="tw" style="margin-bottom:8px"><table><thead><tr><th>Item</th><th class="n">Base</th><th class="n">Store price</th><th></th></tr></thead><tbody>${prices.map((p, i) => `<tr><td><b class="sku">${esc(p.sku)}</b><div class="hint">${esc(p.manufacturer_name)} · ${esc(p.name)}</div></td><td class="n">${money(p.base_price)}</td><td class="n"><input class="n" data-i="${i}" value="${(+p.price).toFixed(2)}"></td><td><button class="btn ghost sm" data-rm="${i}">✕</button></td></tr>`).join('')}</tbody></table></div>` : '';
      $('#pr').querySelectorAll('input').forEach(e => e.onchange = () => prices[+e.dataset.i].price = num(e.value) || 0);
      $('#pr').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { prices.splice(+b.dataset.rm, 1); dP(); }); };
    $('#aa').onclick = () => { accts.push({ manufacturer_id: null, account_no: '', price_list_id: null, discount_pct: 0, terms: '', price_level: 'Distributor', redistributor: 0, volume_floor: 0, instructions: '' }); dA(); };
    suggest($('#pa'), q => { const s = q.toLowerCase().trim(); return items.filter(i => !prices.some(p => p.item_id === i.id) && (!s || (i.sku + ' ' + i.name).toLowerCase().includes(s))).slice(0, 8).map(i => ({ label: i.sku, sub: i.manufacturer_name + ' · ' + i.name, i })); }, it => { prices.push({ item_id: it.i.id, sku: it.i.sku, name: it.i.name, manufacturer_name: it.i.manufacturer_name, base_price: it.i.base_price, price: it.i.base_price }); $('#pa').value = ''; dP(); });
    dA(); dP();
    const ia = $('#ina'); if (ia) OD.confirmClick(ia, 'Click again to make inactive', async () => { try { await POST('/api/customers/' + id + '/active', { active: 0 }); closeModal(); toast('Customer made inactive'); done && done(null); } catch (e) { fail(e); } });
    const d = $('#del'); if (d) OD.confirmClick(d, 'Click again to delete for good', async () => { try { await DEL('/api/customers/' + id); closeModal(); toast('Customer deleted'); done && done(null); } catch (e) { fail(e); } });
    const ra = $('#react'); if (ra) ra.onclick = async () => { try { await POST('/api/customers/' + id + '/active', { active: 1 }); closeModal(); toast('Customer is active again'); done && done(null); } catch (e) { fail(e); } };
  }
  $('#sv').onclick = async () => {
    const b = fields($('.dlg'), ['name', 'contact', 'email', 'phone', 'address', 'zip', 'terms', 'ship_tos'].concat(isAdmin() ? ['notes'] : [])); if (!b.name.trim()) return toast('Store name is required');
    if (id) b.id = id;
    if (isAdmin()) { b.rep_id = +val($('.dlg'), 'rep_id') || null; b.accounts = accts.filter(a => a.manufacturer_id); b.prices = prices; }
    try { const r = await POST('/api/customers', b); closeModal(); toast('Customer saved'); done && done(r.id); } catch (e) { fail(e); }
  };
};
PAGES.customers = async el => {
  const inactive = !!OD.S.showInactive && isAdmin(); const [rows, users] = await Promise.all([GET('/api/customers' + (inactive ? '?inactive=1' : '')), isAdmin() ? GET('/api/users') : []]); let q = '', rep = '';
  el.innerHTML = `<div class="head"><div><h1>Customers</h1><p>${isAdmin() ? 'Every retailer the agency sells to.' : 'Your retailers.'}</p></div><div class="acts">${isAdmin() ? '<button class="btn" id="imp">Import list</button>' : ''}<button class="btn pri" id="nw">Add customer</button></div></div>
  <div class="bar"><input id="q" type="search" placeholder="Search name, contact, zip">${isAdmin() ? `<span class="seg" id="act"><button data-v="0"${inactive ? '' : ' class="on"'}>Active</button><button data-v="1"${inactive ? ' class="on"' : ''}>Inactive</button></span><select id="fr"><option value="">All salespeople</option>${opts(users.filter(u => u.role === 'rep'), '', u => u.name)}</select>` : ''}</div><div id="l"></div>`;
  const draw = () => { const t = q.toLowerCase(), r = rows.filter(c => (!t || [c.name, c.contact, c.zip, c.email].join(' ').toLowerCase().includes(t)) && (!rep || String(c.rep_id) === rep));
    $('#l').innerHTML = r.length ? `<div class="tw"><table><thead><tr><th>Store</th><th>Contact</th><th>Zip</th><th>Salesperson</th>${isAdmin() ? '<th class="n">Accounts</th><th class="n">Own prices</th>' : ''}<th></th></tr></thead><tbody>${r.map(c => `<tr class="click" data-id="${c.id}"><td><b>${esc(c.name)}</b></td><td>${esc(c.contact)}<div class="hint">${esc(c.email)}</div></td><td>${esc(c.zip)}</td><td>${esc(c.rep_name || '')}</td>${isAdmin() ? `<td class="n">${c.accounts}</td><td class="n">${c.own_prices}</td>` : ''}<td class="right">${inactive ? '<span class="chip">inactive</span>' : '<button class="btn sm" data-o>New order</button>'}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty"><h2>${inactive ? 'No inactive customers' : 'No customers'}</h2><p>${inactive ? 'Customers you make inactive show here.' : 'Add a store to get started.'}</p></div>`;
    $('#l').querySelectorAll('tr.click').forEach(t => t.onclick = e => { const id = +t.dataset.id; if (e.target.closest('[data-o]')) { const c = rows.find(x => x.id === id); OD.S.shop.customer_id = id; OD.S.shop.customer_name = c.name; OD.S.shop.basket = []; try { localStorage.setItem('od_shop', JSON.stringify({ customer_id: id, customer_name: c.name, basket: [] })); } catch (e2) {} return go('shop'); } OD.customerDialog(id, () => PAGES.customers(el)).catch(fail); }); };
  $('#q').oninput = e => { q = e.target.value; draw(); }; if ($('#fr')) $('#fr').onchange = e => { rep = e.target.value; draw(); };
  if ($('#act')) $('#act').querySelectorAll('button').forEach(b => b.onclick = () => { OD.S.showInactive = b.dataset.v === '1'; PAGES.customers(el); });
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
const fmtFreight = m => m.freight_min > 0 ? money(m.freight_min) : (m.freight_note || '');
const orderContacts = m => (m.contacts || []).filter(c => c.is_order);
function mfrView(m, groups) { // read-only profile, for salespeople and for a quick look
  const g = groups.find(x => x.name && x.name.toLowerCase() === (m.parent_vendor || '').toLowerCase());
  const row = (k, v) => v ? `<tr><td class="muted" style="width:160px">${k}</td><td>${esc(v).replace(/\n/g, '<br>')}</td></tr>` : '';
  modal(`<div class="between"><h2>${esc(m.name)}</h2>${closeBtn}</div><div class="tw"><table><tbody>${row('Parent vendor', m.parent_vendor)}${row('Order minimum', m.min_order ? money(m.min_order) : '')}${row('Freight', fmtFreight(m) + (m.freight_min > 0 && m.freight_note ? ' · ' + m.freight_note : ''))}${row('Order UOM', m.uom)}${row('Pricing structure', m.pricing_structure)}${row('Special rules', m.rules)}${row('Address', [m.address, [m.city, m.state, m.zip].filter(Boolean).join(', ')].filter(Boolean).join('\n'))}${row('Phone', m.phone)}${row('Order email', m.email)}${row('Website', m.website)}${row('Notes', m.notes)}</tbody></table></div>
  ${(m.contacts || []).length ? `<h3 style="margin:14px 0 6px">Contacts</h3><div class="tw"><table><tbody>${m.contacts.map(c => `<tr><td><b>${esc(c.name)}</b>${c.is_order ? ' <span class="chip acc">Submit orders here</span>' : ''}<div class="hint">${esc(c.title)}</div></td><td>${esc(c.email)}<div class="hint">${esc(c.phone)}</div></td></tr>`).join('')}</tbody></table></div>` : ''}
  ${g && g.notes ? `<h3 style="margin:14px 0 6px">${esc(g.name)} group rules</h3><div class="note" style="background:var(--surface2);color:var(--ink);white-space:pre-line">${esc(g.notes)}</div>` : ''}`, true);
  $('#mc').onclick = closeModal;
}
PAGES.manufacturers = async el => {
  const inactive = !!OD.S.showInactive && isAdmin(); const [rows, groups] = await Promise.all([GET('/api/manufacturers' + (inactive ? '?inactive=1' : '')), GET('/api/vendor-groups')]); let q = '';
  el.innerHTML = `<div class="head"><div><h1>Manufacturers</h1><p>The lines the agency represents: ordering rules, freight, pricing structure and who to send orders to.</p></div><div class="acts">${isAdmin() ? '<button class="btn" id="ld">Load data file</button><button class="btn" id="im">Import list</button><button class="btn pri" id="nw">Add manufacturer</button>' : ''}</div></div>
  <div class="bar"><input id="q" type="search" placeholder="Search manufacturers, parent vendor, contacts">${isAdmin() ? `<span class="seg" id="act"><button data-v="0"${inactive ? '' : ' class="on"'}>Active</button><button data-v="1"${inactive ? ' class="on"' : ''}>Inactive</button></span>` : ''}</div><div id="l"></div>`;
  const draw = () => { const t = q.toLowerCase(), r = rows.filter(m => !t || [m.name, m.parent_vendor, m.pricing_structure, ...(m.contacts || []).map(c => c.name + ' ' + c.email)].join(' ').toLowerCase().includes(t));
    $('#l').innerHTML = r.length ? `<div class="tw"><table><thead><tr><th>Manufacturer</th><th>UOM</th><th>Pricing structure</th><th class="n">Order min</th><th class="n">Freight min</th><th>Submit orders to</th>${isAdmin() ? '<th class="n">Comm.</th>' : ''}<th class="n">Items</th></tr></thead><tbody>${r.map(m => `<tr class="click" data-id="${m.id}"><td><b>${esc(m.name)}</b>${m.parent_vendor ? `<div class="hint">${esc(m.parent_vendor)}</div>` : ''}</td><td>${esc(m.uom)}</td><td style="max-width:240px">${esc(m.pricing_structure)}</td><td class="n">${m.min_order ? money(m.min_order) : '—'}</td><td class="n">${esc(fmtFreight(m)) || '—'}</td><td>${orderContacts(m).map(c => `${esc(c.name || c.email)}${c.title ? ` <span class="hint">${esc(c.title)}</span>` : ''}`).join('<br>') || esc(m.email)}</td>${isAdmin() ? `<td class="n">${m.commission_rate}%</td>` : ''}<td class="n">${m.item_count}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h2>No manufacturers</h2></div>';
    $('#l').querySelectorAll('tr.click').forEach(t => t.onclick = () => { const m = rows.find(x => x.id === +t.dataset.id); isAdmin() ? edit(m) : mfrView(m, groups); }); };
  const edit = m => {
    m = m || { contacts: [] }; const cs = (m.contacts || []).map(c => ({ ...c }));
    modal(`<div class="between"><h2>${m.id ? 'Edit' : 'New'} manufacturer</h2>${closeBtn}</div>
    <div class="grid"><label>Name *<input data-k="name" value="${esc(m.name)}" autofocus></label><label>Parent vendor<input data-k="parent_vendor" value="${esc(m.parent_vendor)}"></label><label>Code<input data-k="code" value="${esc(m.code)}"></label><label>Agency commission %<input data-k="commission_rate" class="n" value="${m.commission_rate || ''}"></label></div>
    <h3 style="margin:16px 0 6px">Ordering rules</h3><div class="grid"><label>Order minimum ($)<input data-k="min_order" class="n" value="${m.min_order || ''}"></label><label>Volume price: cases needed on an order<input data-k="volume_cases" class="n" value="${m.volume_cases || ''}" placeholder="e.g. 30"></label><label>Freight minimum ($)<input data-k="freight_min" class="n" value="${m.freight_min || ''}"></label><label>Freight note<input data-k="freight_note" value="${esc(m.freight_note)}" placeholder="Free shipping, varies…"></label><label>Order UOM<input data-k="uom" value="${esc(m.uom)}" placeholder="Cases, Eaches, Dozens"></label><label>Wholesale cost = Distributor cost ×<input data-k="salon_multiple" class="n" value="${m.salon_multiple || ''}" placeholder="2 if Distributor is 50% off Wholesale"></label><label>Deal cap: max % off Wholesale cost<input data-k="deal_cap_pct" class="n" value="${m.deal_cap_pct || ''}" placeholder="e.g. 40"></label></div>
    <label style="margin-top:10px">Pricing structure<input data-k="pricing_structure" value="${esc(m.pricing_structure)}" placeholder="Distributor / Salon / volume tiers"></label><label style="margin-top:10px">Special rules<textarea data-k="rules" rows="3">${esc(m.rules)}</textarea></label>
    <h3 style="margin:16px 0 6px">Address</h3><div class="grid"><label>Street<input data-k="address" value="${esc(m.address)}"></label><label>City<input data-k="city" value="${esc(m.city)}"></label><label>State<input data-k="state" value="${esc(m.state)}"></label><label>Zip<input data-k="zip" value="${esc(m.zip)}"></label><label>Main phone<input data-k="phone" value="${esc(m.phone)}"></label><label>General order email<input data-k="email" value="${esc(m.email)}"></label><label>Website<input data-k="website" value="${esc(m.website)}"></label></div>
    <h3 style="margin:16px 0 6px">Contacts</h3><p class="hint">Check “Orders” for the people orders are submitted to. Their emails are used when you transmit an order.</p><div id="cs"></div><button class="btn sm" id="ac">Add contact</button>
    <label style="margin-top:12px">Notes<textarea data-k="notes" rows="2">${esc(m.notes)}</textarea></label>
    <div class="foot">${m.id ? `<span style="margin-right:auto;display:flex;gap:8px">${m.active === 0 ? '<button class="btn" id="react">Make active</button>' : '<button class="btn" id="ina">Make inactive</button>'}<button class="btn danger" id="del">Delete</button></span>` : ''}<button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Save</button></div>`, true);
    const dC = () => { $('#cs').innerHTML = cs.map((c, i) => `<div class="row" style="margin-bottom:6px"><input data-i="${i}" data-f="name" placeholder="Name" value="${esc(c.name)}" style="width:150px"><input data-i="${i}" data-f="title" placeholder="Title" value="${esc(c.title)}" style="width:140px"><input data-i="${i}" data-f="email" placeholder="Email" value="${esc(c.email)}" style="width:200px"><input data-i="${i}" data-f="phone" placeholder="Phone" value="${esc(c.phone)}" style="width:120px"><label class="chk"><input type="checkbox" data-i="${i}" data-f="is_order" ${c.is_order ? 'checked' : ''}>Orders</label><button class="btn ghost sm" data-rm="${i}" aria-label="Remove">✕</button></div>`).join('');
      $('#cs').querySelectorAll('[data-f]').forEach(e => e.onchange = () => { cs[+e.dataset.i][e.dataset.f] = e.type === 'checkbox' ? (e.checked ? 1 : 0) : e.value; });
      $('#cs').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { cs.splice(+b.dataset.rm, 1); dC(); }); };
    dC(); $('#ac').onclick = () => { cs.push({ name: '', title: '', email: '', phone: '', is_order: cs.length ? 0 : 1 }); dC(); };
    $('#mc').onclick = $('#cn').onclick = closeModal;
    const ia = $('#ina'); if (ia) OD.confirmClick(ia, 'Click again to make inactive', async () => { try { await POST('/api/manufacturers/' + m.id + '/active', { active: 0 }); closeModal(); PAGES.manufacturers(el); } catch (e) { fail(e); } });
    const d = $('#del'); if (d) OD.confirmClick(d, 'Click again to delete for good', async () => { try { await DEL('/api/manufacturers/' + m.id); closeModal(); PAGES.manufacturers(el); } catch (e) { fail(e); } });
    const ra = $('#react'); if (ra) ra.onclick = async () => { try { await POST('/api/manufacturers/' + m.id + '/active', { active: 1 }); closeModal(); PAGES.manufacturers(el); } catch (e) { fail(e); } };
    $('#sv').onclick = async () => { const b = fields($('.dlg'), ['name', 'parent_vendor', 'code', 'commission_rate', 'min_order', 'volume_cases', 'freight_min', 'salon_multiple', 'deal_cap_pct', 'freight_note', 'uom', 'pricing_structure', 'rules', 'address', 'city', 'state', 'zip', 'phone', 'email', 'website', 'notes']); if (!b.name.trim()) return toast('Name is required'); if (m.id) b.id = m.id; b.contacts = cs; try { await POST('/api/manufacturers', b); closeModal(); PAGES.manufacturers(el); } catch (e) { fail(e); } };
  };
  $('#q').oninput = e => { q = e.target.value; draw(); };
  if ($('#act')) $('#act').querySelectorAll('button').forEach(b => b.onclick = () => { OD.S.showInactive = b.dataset.v === '1'; PAGES.manufacturers(el); });
  if (isAdmin()) { $('#nw').onclick = () => edit(); $('#im').onclick = () => importMfrs(rows, () => PAGES.manufacturers(el)); $('#ld').onclick = () => loadDataFile(() => PAGES.manufacturers(el)); }
  draw();
};

/* Import a whole manufacturer list from Excel/CSV. Columns are found by header name; extra sheets named
   "...Contacts..." or "...Rules..." are read too. Contacts can be columns (Contact 1 Name, Contact 1 Email, ...). */
const MFR_TEMPLATE = [['Manufacturer', 'Parent Vendor', 'Order Minimum', 'Freight Minimum', 'Order UOM', 'Pricing Structure', 'Special Rules / Notes', 'Address', 'City', 'State', 'Zip', 'Phone', 'Website', 'Order Contact Name', 'Order Contact Title', 'Order Contact Email', 'Order Contact Phone', 'Contact 2 Name', 'Contact 2 Title', 'Contact 2 Email', 'Contact 2 Phone'], ['Example Brand', '', '250', '1500', 'Cases', 'Distributor / Salon', 'Free shipping over freight minimum', '1 Main St', 'Brooklyn', 'NY', '11205', '(718) 555-0100', 'example.com', 'Pat Lee', 'Customer Service', 'orders@example.com', '(718) 555-0101', 'Sam Roe', 'Sales Manager', 'sam@example.com', '']];
function mapMfrHeader(h) {
  const t = String(h).toLowerCase().replace(/\s+/g, ' ').trim(); if (!t) return null;
  const c = t.match(/^(order(?:s)? contact|submit orders to|orders to|contact\s*(\d*)|(?:sales |order |customer service )?contact)\s*(name|title|role|position|email|e-mail|phone|tel|note|orders?)?$/);
  if (c) { const f = c[3] || 'name', field = /title|role|position/.test(f) ? 'title' : /mail/.test(f) ? 'email' : /phone|tel/.test(f) ? 'phone' : /note/.test(f) ? 'note' : /^orders?$/.test(f) ? 'is_order' : 'name'; return { contact: /order|submit/.test(c[1]) && !/^contact/.test(c[1]) ? 'o' : (c[2] || '1'), field }; }
  const c2 = t.match(/^(?:(order(?:s)? contact|submit orders to)\s+)?(name|title|email|e-mail|phone)$/); if (c2 && c2[1]) return { contact: 'o', field: /mail/.test(c2[2]) ? 'email' : c2[2] };
  if (/parent/.test(t)) return { f: 'parent_vendor' };
  if (/^(manufacturer|brand|vendor|company|name|line)(\s*\/\s*(brand|manufacturer))?$/.test(t)) return { f: 'name' };
  if (/order min|min(imum)? order|^minimum$|^order minimum/.test(t)) return { f: 'min_order' };
  if (/freight|free ship/.test(t)) return { f: 'freight' };
  if (/uom|unit of measure|order unit/.test(t)) return { f: 'uom' };
  if (/pricing|price structure|price tier|price level/.test(t)) return { f: 'pricing_structure' };
  if (/commission/.test(t)) return { f: 'commission_rate' };
  if (/rule|notes?$/.test(t)) return { f: 'rules' };
  if (/^(street|address)/.test(t)) return { f: 'address' }; if (/^city/.test(t)) return { f: 'city' }; if (/^state|^province/.test(t)) return { f: 'state' }; if (/^zip|postal/.test(t)) return { f: 'zip' };
  if (/phone|tel/.test(t)) return { f: 'phone' }; if (/e-?mail/.test(t)) return { f: 'email' }; if (/web|url/.test(t)) return { f: 'website' }; if (/^code|abbrev/.test(t)) return { f: 'code' };
  return null;
}
const truthy = v => /^(y|yes|true|1|x|✓)/i.test(String(v).trim());
function parseMfrSheets(sheets) { // sheets: [{name, rows}] -> {rows, groups, warnings, mapped}
  const out = { rows: [], groups: [], warnings: [], mapped: [] }, byName = new Map();
  const isContacts = s => /contact/i.test(s.name), isRules = s => /rule/i.test(s.name) && !isContacts(s);
  const main = sheets.find(s => !isContacts(s) && !isRules(s) && s.rows.length && s.rows[0].some(h => (mapMfrHeader(h) || {}).f === 'name'));
  if (!main) { out.warnings.push('Could not find a Manufacturer / Brand column in the first row.'); return out; }
  const map = main.rows[0].map(mapMfrHeader); out.mapped = main.rows[0].filter((h, i) => map[i]).map((h, i) => String(h));
  const ctRef = {}; // order matters, so contacts keep column order
  main.rows.slice(1).forEach(r => {
    const m = { contacts: [] }, cs = {};
    map.forEach((d, i) => { const v = String(r[i] == null ? '' : r[i]).trim(); if (!d || v === '') return;
      if (d.contact) { (cs[d.contact] = cs[d.contact] || {})[d.field] = d.field === 'is_order' ? (truthy(v) ? 1 : 0) : v; }
      else if (d.f === 'freight') { const n = num(v); if (n != null && /^[\s$\d.,]+$/.test(v)) m.freight_min = n; else m.freight_note = v; }
      else if (d.f === 'min_order' || d.f === 'commission_rate') m[d.f] = num(v);
      else m[d.f] = v; });
    if (!m.name) return;
    Object.keys(cs).forEach(k => { if (k === 'o') cs[k].is_order = 1; m.contacts.push(cs[k]); });
    if (m.contacts.length && !m.contacts.some(c => c.is_order)) m.contacts[0].is_order = 1;
    byName.set(m.name.toLowerCase(), m); out.rows.push(m);
  });
  sheets.filter(isContacts).forEach(s => { // one contact per row: Manufacturer, Name, Title, Email, Phone, Orders
    const hm = s.rows[0].map(h => { const t = String(h).toLowerCase(); return /manufacturer|brand|vendor|company/.test(t) ? 'm' : /title|role|position/.test(t) ? 'title' : /mail/.test(t) ? 'email' : /phone|tel/.test(t) ? 'phone' : /order|submit/.test(t) ? 'is_order' : /name|contact/.test(t) ? 'name' : /note/.test(t) ? 'note' : null; });
    if (!hm.includes('m')) return out.warnings.push('Sheet “' + s.name + '” has no Manufacturer column, so its contacts were skipped.');
    s.rows.slice(1).forEach(r => { const o = {}; hm.forEach((k, i) => { if (k && String(r[i] || '').trim()) o[k] = k === 'is_order' ? (truthy(r[i]) ? 1 : 0) : String(r[i]).trim(); }); const m = byName.get(String(o.m || '').toLowerCase()); if (!m) return; delete o.m; m.contacts.push(o); });
    out.rows.forEach(m => { if (m.contacts.length && !m.contacts.some(c => c.is_order)) m.contacts[0].is_order = 1; });
  });
  const parents = [...new Set(out.rows.map(m => m.parent_vendor).filter(Boolean))];
  sheets.filter(isRules).forEach(s => { const head = s.rows.flat().join(' ').toLowerCase(), p = parents.find(x => head.includes(x.toLowerCase().replace(/\s*\(.*\)/, '')) || head.includes(x.toLowerCase())); if (p) out.groups.push({ name: p, notes: s.rows.slice(1).filter(r => r.some(Boolean)).map(r => r.filter(Boolean).join(': ')).join('\n') }); });
  if (!map.some(d => d && d.f === 'min_order')) out.warnings.push('The file has no Order Minimum column, so order minimums were left blank. Fill them in afterward (the New Order basket uses them).');
  if (!out.rows.some(m => m.contacts.length)) out.warnings.push('No contacts were found. Add columns like “Order Contact Name”, “Order Contact Email”, “Contact 2 Name”, or a second sheet named Contacts (see the template).');
  if (!map.some(d => d && d.f === 'address')) out.warnings.push('No address columns were found.');
  return out;
}
/* One-time load of a prepared data file (.json): salespeople, manufacturers, items with costs, customers. Safe to run twice. */
function loadDataFile(done) {
  let data = null;
  modal(`<div class="between"><h2>Load data file</h2>${closeBtn}</div><p class="hint">Choose the prepared Orderdesk data file (.json). It adds salespeople, manufacturers, items with their costs, and customers. Anything already in the system is kept as it is, so loading the same file twice is safe.</p>
  <div class="drop" id="dz" tabindex="0" role="button"><b>Drop the file here, or click to choose</b>.json<input type="file" id="f" hidden accept=".json,application/json"></div><div id="pv"></div>`, true);
  $('#mc').onclick = closeModal;
  OD.dropzone($('#dz'), $('#f'), async fs => { const f = fs[0]; if (!f) return; $('#pv').innerHTML = '<div class="empty"><span class="spin"></span>Reading…</div>';
    try { data = JSON.parse(await f.text()); } catch (e) { $('#pv').innerHTML = ''; return fail(new Error('That file is not a valid data file')); }
    const n = k => (Array.isArray(data[k]) ? data[k].length : 0);
    if (!n('manufacturers') && !n('items') && !n('customers')) { $('#pv').innerHTML = '<div class="note" style="margin-top:12px">This file has nothing to load.</div>'; return; }
    $('#pv').innerHTML = `<div class="kpis" style="margin-top:12px"><div class="kpi"><small>Salespeople</small><b>${n('users')}</b></div><div class="kpi"><small>Manufacturers</small><b>${n('manufacturers')}</b></div><div class="kpi"><small>Items</small><b>${n('items').toLocaleString()}</b></div><div class="kpi"><small>Customers</small><b>${n('customers')}</b></div></div>
    ${(data.notes || []).map(w => `<div class="note">${esc(w)}</div>`).join('')}<div class="foot"><button class="btn" id="cn">Cancel</button><button class="btn pri" id="go">Load everything</button></div>`;
    $('#cn').onclick = closeModal;
    $('#go').onclick = async () => { const b = $('#go'); b.disabled = true; b.textContent = 'Loading…';
      try { const r = await POST('/api/load', data);
        $('#pv').innerHTML = `<div class="kpis" style="margin-top:12px"><div class="kpi"><small>Salespeople added</small><b>${r.users.added}</b></div><div class="kpi"><small>Manufacturers added</small><b>${r.manufacturers.added}</b></div><div class="kpi"><small>Items added</small><b>${r.items.added.toLocaleString()}</b></div><div class="kpi"><small>Customers added</small><b>${r.customers.added}</b></div></div>
        <p class="hint">Already in the system and left alone: ${r.users.existing} salespeople, ${r.manufacturers.existing} manufacturers, ${r.items.existing} items, ${r.customers.existing} customers. ${r.items.filled ? r.items.filled + ' items had an empty price filled in. ' : ''}${r.items.skipped ? r.items.skipped + ' items were skipped.' : ''}</p>${(r.problems || []).map(w => `<div class="note">${esc(w)}</div>`).join('')}<div class="foot"><button class="btn pri" id="ok">Done</button></div>`;
        $('#ok').onclick = () => { closeModal(); done(); }; }
      catch (e) { b.disabled = false; b.textContent = 'Load everything'; fail(e); } }; });
}

function importMfrs(existing, done) {
  let parsed = null;
  modal(`<div class="between"><h2>Import manufacturers</h2>${closeBtn}</div><p class="hint">Choose an Excel or CSV file with one manufacturer per row. Columns are matched by their heading: Manufacturer, Parent Vendor, Order Minimum, Freight Minimum, Order UOM, Pricing Structure, Special Rules / Notes, Address, City, State, Zip, Phone, Website, and contacts (Order Contact Name / Title / Email / Phone, Contact 2 Name…). A second sheet named “Contacts” with one contact per row also works.</p>
  <div class="drop" id="dz" tabindex="0" role="button"><b>Drop the file here, or click to choose</b>.xlsx, .xls or .csv<input type="file" id="f" hidden accept=".csv,.tsv,.txt,.xlsx,.xls"></div><div class="row" style="margin-top:8px"><button class="btn sm" id="tp">Download a template</button></div><div id="pv"></div>`, true);
  $('#mc').onclick = closeModal; $('#tp').onclick = () => OD.download('manufacturer-import-template.csv', MFR_TEMPLATE);
  OD.dropzone($('#dz'), $('#f'), async fs => { const f = fs[0]; if (!f) return; $('#pv').innerHTML = '<div class="empty"><span class="spin"></span>Reading…</div>';
    try { let sheets; if (/\.(xlsx|xls)$/i.test(f.name)) { await OD.sheetToText(f); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); sheets = wb.SheetNames.map(n => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false }).filter(r => r.some(c => String(c).trim())) })); } else sheets = [{ name: f.name, rows: OD.splitRows(await f.text()) }];
      parsed = parseMfrSheets(sheets); preview(); } catch (e) { $('#pv').innerHTML = ''; fail(e); } });
  function preview() {
    const p = parsed; if (!p.rows.length) { $('#pv').innerHTML = `<div class="note" style="margin-top:12px">${p.warnings.map(esc).join('<br>') || 'No manufacturers found.'}</div>`; return; }
    const known = new Set(existing.map(m => m.name.toLowerCase())), nNew = p.rows.filter(m => !known.has(m.name.toLowerCase())).length;
    $('#pv').innerHTML = `<div class="kpis" style="margin-top:12px"><div class="kpi"><small>Manufacturers in file</small><b>${p.rows.length}</b></div><div class="kpi"><small>New</small><b>${nNew}</b></div><div class="kpi"><small>Already in the system</small><b>${p.rows.length - nNew}</b></div><div class="kpi"><small>Contacts</small><b>${p.rows.reduce((s, m) => s + m.contacts.length, 0)}</b></div></div>
    ${p.warnings.map(w => `<div class="note">${esc(w)}</div>`).join('')}${p.groups.length ? `<p class="hint">Group rules found for: ${p.groups.map(g => esc(g.name)).join(', ')}.</p>` : ''}
    <div class="tw" style="max-height:260px;overflow:auto"><table><thead><tr><th>Manufacturer</th><th>Parent</th><th>UOM</th><th class="n">Freight</th><th>Pricing</th><th class="n">Contacts</th><th></th></tr></thead><tbody>${p.rows.map(m => `<tr><td><b>${esc(m.name)}</b></td><td>${esc(m.parent_vendor)}</td><td>${esc(m.uom)}</td><td class="n">${m.freight_min ? money(m.freight_min) : esc(m.freight_note)}</td><td>${esc(m.pricing_structure)}</td><td class="n">${m.contacts.length}</td><td>${known.has(m.name.toLowerCase()) ? '<span class="chip warn">exists</span>' : '<span class="chip good">new</span>'}</td></tr>`).join('')}</tbody></table></div>
    <div class="row" style="margin-top:10px"><label>If a manufacturer already exists<select id="md"><option value="update">Update it (blank cells keep what is there)</option><option value="skip">Skip it</option></select></label></div><div class="foot"><button class="btn" id="cn">Cancel</button><button class="btn pri" id="go">Import ${p.rows.length} manufacturers</button></div>`;
    $('#cn').onclick = closeModal;
    $('#go').onclick = async () => { try { const r = await POST('/api/manufacturers/import', { rows: p.rows, groups: p.groups, mode: $('#md').value }); closeModal(); toast(`${r.added} added, ${r.updated} updated, ${r.skipped} skipped`); done(); } catch (e) { fail(e); } };
  }
}

/* ---------------- Items ---------------- */
PAGES.items = async el => {
  const [items, mfrs] = await Promise.all([GET('/api/items'), GET('/api/manufacturers')]); let q = '', mf = '';
  el.innerHTML = `<div class="head"><div><h1>Items</h1><p>${items.length} items across ${mfrs.length} manufacturers.${isAdmin() ? ' To load or update prices, minimums and multiples from a vendor price list, use Upload price list.' : ''}</p></div><div class="acts">${isAdmin() ? '<a class="btn pri" href="#/pricelists" id="upl">Upload price list</a><button class="btn pri" id="nw">Add item</button>' : ''}</div></div>
  <div class="bar"><input id="q" type="search" placeholder="Search item number, description, UPC"><select id="mf"><option value="">All manufacturers</option>${opts(mfrs, '', m => m.name)}</select></div><div id="l"></div>`;
  const draw = () => { const t = q.toLowerCase(), r = items.filter(i => (!mf || String(i.manufacturer_id) === mf) && (!t || (i.sku + ' ' + i.name + ' ' + i.upc).toLowerCase().includes(t))), s = r.slice(0, 300);
    $('#l').innerHTML = r.length ? `<div class="tw"><table><thead><tr><th>Item</th><th>Manufacturer</th><th>UPC</th><th class="n">MSRP</th><th class="n">${isAdmin() ? 'Distributor cost' : 'Price'}</th>${isAdmin() ? '<th class="n">Wholesale cost</th><th class="n">Redistributor</th><th class="n">OTC</th>' : ''}<th>Order rules</th></tr></thead><tbody>${s.map(i => `<tr class="${isAdmin() ? 'click' : ''}" data-id="${i.id}"><td><b class="sku">${esc(i.sku)}</b><div>${esc(i.label || i.name)}</div>${i.category ? `<div class="hint">${esc(i.category)}${i.no_discount ? ' · no line discount' : ''}</div>` : ''}</td><td>${esc(i.manufacturer_name)}</td><td class="mono">${esc(i.upc)}</td><td class="n">${i.msrp ? money(i.msrp) : ''}</td><td class="n">${money(isAdmin() ? i.base_price : i.price)}${i.tiers.length ? `<div class="hint">${i.tiers.length} volume tier${i.tiers.length > 1 ? 's' : ''}</div>` : ''}</td>${isAdmin() ? `<td class="n">${i.salon_price ? money(i.salon_price) : '—'}</td><td class="n">${i.redistributor_price ? money(i.redistributor_price) : '—'}</td><td class="n">${i.otc_price ? money(i.otc_price) : '—'}</td>` : ''}<td class="hint">${[i.min_qty > 1 ? 'min ' + i.min_qty : '', i.qty_multiple > 1 ? 'x' + i.qty_multiple : ''].filter(Boolean).join(' · ')}</td></tr>`).join('')}</tbody></table></div>${r.length > s.length ? `<p class="hint">Showing ${s.length} of ${r.length}. Search to narrow.</p>` : ''}` : '<div class="empty"><h2>No items</h2><p>Add items by hand or import a price list.</p></div>';
    if (isAdmin()) $('#l').querySelectorAll('tr.click').forEach(t => t.onclick = () => edit(items.find(x => x.id === +t.dataset.id))); };
  const edit = async it => {
    it = it || { manufacturer_id: mf || (mfrs[0] || {}).id, min_qty: 1, qty_multiple: 1, case_pack: 1 };
    const tiers = (it.tiers || []).map(t => ({ ...t })), hist = it.id ? await GET('/api/items/' + it.id + '/history').catch(() => []) : [];
    modal(`<div class="between"><h2>${it.id ? 'Edit' : 'New'} item</h2>${closeBtn}</div><div class="grid"><label>Manufacturer<select data-k="manufacturer_id">${opts(mfrs, it.manufacturer_id, m => m.name)}</select></label><label>Item number *<input data-k="sku" value="${esc(it.sku)}" autofocus></label><label>Description<input data-k="name" value="${esc(it.name)}"></label><label>UPC<input data-k="upc" value="${esc(it.upc)}"></label><label>Category<input data-k="category" value="${esc(it.category)}"></label><label>Size<input data-k="size" value="${esc(it.size)}" placeholder="14 oz"></label><label>Unit (UOM)<input data-k="unit" value="${esc(it.unit)}"></label><label>MSRP<input data-k="msrp" class="n" value="${it.msrp || ''}"></label><label>Image URL<input data-k="image_url" value="${esc(it.image_url)}"></label></div>
    <h3 style="margin:16px 0 6px">Prices</h3><div class="grid"><label>Distributor cost<input data-k="base_price" class="n" value="${it.base_price || ''}"></label><label>Wholesale cost<input data-k="salon_price" class="n" value="${it.salon_price || ''}" placeholder="blank = from the manufacturer’s Wholesale multiple"></label><label>Redistributor cost<input data-k="redistributor_price" class="n" value="${it.redistributor_price || ''}" placeholder="blank = Distributor cost"></label><label>OTC price<input data-k="otc_price" class="n" value="${it.otc_price || ''}" placeholder="blank = Distributor cost"></label></div>
    <h3 style="margin:16px 0 6px">Volume pricing</h3><p class="hint">Distributor accounts get the best tier for the item’s total quantity on the order. Several lines of the same item are added together.</p><div id="tr"></div><button class="btn sm" id="at">Add tier</button>
    <h3 style="margin:16px 0 6px">Ordering quantities</h3><div class="grid"><label>Volume price (needs the manufacturer's volume cases)<input data-k="volume_price" class="n" value="${it.volume_price || ''}"></label><label>Minimum quantity<input data-k="min_qty" class="n" value="${it.min_qty || 1}"></label><label>Order multiple (inner pack / case)<input data-k="qty_multiple" class="n" value="${it.qty_multiple || 1}"></label><label>Case pack<input data-k="case_pack" class="n" value="${it.case_pack || 1}"></label><label>Pallet qty<input data-k="pallet_qty" class="n" value="${it.pallet_qty || ''}"></label><label>Line discount<select data-k="no_discount"><option value="0"${it.no_discount ? '' : ' selected'}>Account discount applies</option><option value="1"${it.no_discount ? ' selected' : ''}>No line discount</option></select></label></div><p class="hint">Shows everywhere as: <b>${esc(OD.productLabel(it)) || '—'}</b></p><p class="hint">Orders below the minimum, or between multiples, are raised to the next valid quantity and flagged for review.</p>
    ${hist.length ? `<h3 style="margin:16px 0 6px">Price history</h3><div class="tw" style="max-height:170px;overflow:auto"><table><tbody>${hist.map(h => `<tr><td>${fmtD(h.changed)}</td><td>${esc(h.kind)}</td><td class="n">${h.old_price == null ? '—' : money(h.old_price)} → <b>${money(h.new_price)}</b></td><td class="hint">${esc(h.source)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="foot">${it.id ? '<button class="btn danger" id="del" style="margin-right:auto">Delete</button>' : ''}<button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Save</button></div>`, true);
    const dT = () => { $('#tr').innerHTML = tiers.map((t, i) => `<div class="row" style="margin-bottom:6px"><label class="chk">Quantity</label><input class="n" data-i="${i}" data-f="min_qty" value="${t.min_qty || ''}" style="width:80px" aria-label="Tier quantity"><span>or more at</span><input class="n" data-i="${i}" data-f="price" value="${t.price != null ? (+t.price).toFixed(2) : ''}" style="width:90px" aria-label="Tier price"><button class="btn ghost sm" data-rm="${i}" aria-label="Remove">✕</button></div>`).join('');
      $('#tr').querySelectorAll('[data-f]').forEach(e => e.onchange = () => tiers[+e.dataset.i][e.dataset.f] = num(e.value));
      $('#tr').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { tiers.splice(+b.dataset.rm, 1); dT(); }); };
    dT(); $('#at').onclick = () => { tiers.push({ min_qty: null, price: null }); dT(); };
    $('#mc').onclick = $('#cn').onclick = closeModal;
    const d = $('#del'); if (d) OD.confirmClick(d, 'Click again to delete', async () => { try { await DEL('/api/items/' + it.id); closeModal(); PAGES.items(el); } catch (e) { fail(e); } });
    $('#sv').onclick = async () => { const b = fields($('.dlg'), ['manufacturer_id', 'sku', 'name', 'upc', 'category', 'size', 'unit', 'case_pack', 'pallet_qty', 'no_discount', 'min_qty', 'qty_multiple', 'volume_price', 'msrp', 'base_price', 'salon_price', 'redistributor_price', 'otc_price', 'image_url']); b.manufacturer_id = +b.manufacturer_id; b.no_discount = +b.no_discount || 0; b.tiers = tiers.filter(t => t.min_qty > 0 && t.price != null); if (it.id) b.id = it.id; try { await POST('/api/items', b); closeModal(); PAGES.items(el); } catch (e) { fail(e); } };
  };
  $('#q').oninput = e => { q = e.target.value; draw(); }; $('#mf').onchange = e => { mf = e.target.value; draw(); };
  if (isAdmin()) $('#nw').onclick = () => { if (!mfrs.length) return toast('Add a manufacturer first'); edit(); };
  const upl = $('#upl'); if (upl) upl.onclick = () => { OD.S.openUpload = true; };
  draw();
};

/* ---------------- Price lists ---------------- */
PAGES.pricelists = async el => {
  const [lists, mfrs] = await Promise.all([GET('/api/pricelists'), GET('/api/manufacturers')]);
  el.innerHTML = `<div class="head"><div><h1>Price Codes</h1><p>Each item has a Distributor, Redistributor, Wholesale and OTC price (the price list a store is on). A price code is a named set of prices a manufacturer offers, such as Premier or Tier 2: add, edit or delete them here, then pick one on the store’s manufacturer account. When a manufacturer sends new prices, use Update prices. Volume tiers and order multiples are set on each item.</p></div><div class="acts"><button class="btn" id="nl">New price code</button><button class="btn pri" id="up">Upload price list</button></div></div>
  ${mfrs.length ? `<div class="tw"><table><thead><tr><th>Manufacturer</th><th>List</th><th>Effective</th><th class="n">Items</th><th class="n">Stores</th><th></th></tr></thead><tbody>${mfrs.map(m => `<tr><td><b>${esc(m.name)}</b></td><td>Distributor cost (base) and Wholesale cost</td><td></td><td class="n">${m.item_count}</td><td></td><td class="right"><a class="btn sm" href="#/items">View</a></td></tr>${lists.filter(l => l.manufacturer_id === m.id).map(l => `<tr class="click" data-id="${l.id}"><td></td><td>${esc(l.name)}${l.discount_pct || l.discount2_pct ? ` <span class="chip">${[l.discount_pct, l.discount2_pct].filter(Boolean).join('% + ')}% off${l.base_list ? ' ' + l.base_list : ''}</span>` : ''}${l.note ? `<div class="hint">${esc(l.note)}</div>` : ''}</td><td>${fmtD(l.effective)}</td><td class="n">${l.items}</td><td class="n">${l.stores}</td><td class="right"><button class="btn sm">Open</button></td></tr>`).join('')}`).join('')}</tbody></table></div>` : '<div class="empty"><h2>Add a manufacturer first</h2></div>'}`;
  el.querySelectorAll('tr.click').forEach(t => t.onclick = () => go('pricelist/' + t.dataset.id));
  el.insertAdjacentHTML('beforeend', '<div id="dl"></div>'); dealsSection($('#dl'), mfrs).catch(fail);
  $('#up').onclick = () => updateWizard(mfrs, lists, el);
  if (OD.S.openUpload) { OD.S.openUpload = false; $('#up').click(); }
  $('#nl').onclick = () => {
    modal(`<div class="between"><h2>New price code</h2>${closeBtn}</div><div class="grid"><label>Manufacturer<select data-k="manufacturer_id">${opts(mfrs, '', m => m.name)}</select></label><label>Code name<input data-k="name" placeholder="Premier, Tier 2…" autofocus></label><label>Discount % for stores on this code<input data-k="discount_pct" class="n" placeholder="e.g. 45"></label><label>…then a second % off that price<input data-k="discount2_pct" class="n" placeholder="e.g. 20 (45% + 20%)"></label><label>Discounts which price list<select data-k="base_list"><option value="">The store’s own choice</option><option>Distributor</option><option>Redistributor</option><option>OTC</option><option>Wholesale</option></select></label><label>Effective date<input type="date" data-k="effective" value="${today()}"></label><label>Copy prices from<select data-k="copy_from"><option value="">Start empty</option>${opts(lists, '', l => l.manufacturer_name + ' · ' + l.name)}</select></label><label>Adjust copied prices by %<input data-k="copy_pct" class="n" placeholder="e.g. -10"></label></div><div class="foot"><button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Create</button></div>`);
    $('#mc').onclick = $('#cn').onclick = closeModal;
    $('#sv').onclick = async () => { const b = fields($('.dlg'), ['manufacturer_id', 'name', 'effective', 'copy_from', 'copy_pct', 'discount_pct', 'discount2_pct', 'base_list']); b.discount_pct = num(b.discount_pct) || 0; b.discount2_pct = num(b.discount2_pct) || 0; b.manufacturer_id = +b.manufacturer_id; b.copy_from = +b.copy_from || null; b.copy_pct = num(b.copy_pct) || 0; try { const r = await POST('/api/pricelists', b); closeModal(); go('pricelist/' + r.id); } catch (e) { fail(e); } };
  };
};

/* ---------------- Deals ---------------- */
async function dealsSection(box, mfrs) {
  const deals = await GET('/api/deals'), items = await GET('/api/items');
  box.innerHTML = `<div class="between" style="margin:26px 0 6px"><div><h2>Deals</h2><p class="hint" style="margin:2px 0 0">A deal is used only when it is lower than the store’s normal price (contract, price list or volume). Deals never stack. A manufacturer’s deal cap keeps a deal from going too far under Wholesale cost.</p></div><button class="btn pri" id="nd">Add deal</button></div>
  ${deals.length ? `<div class="tw"><table><thead><tr><th>Manufacturer</th><th>Item</th><th>Deal</th><th class="n">Price</th><th class="n">Min qty</th><th>Dates</th><th></th></tr></thead><tbody>${deals.map(d => `<tr class="click" data-id="${d.id}"><td>${esc(d.manufacturer_name)}</td><td><b class="sku">${esc(d.sku)}</b><div class="hint">${esc(d.item_name)}</div></td><td>${esc(d.name)}${d.active ? '' : ' <span class="chip">off</span>'}</td><td class="n">${d.price > 0 ? money(d.price) : d.pct_off_salon + '% off Wholesale'}</td><td class="n">${d.min_qty}</td><td>${d.starts || d.ends ? esc((fmtD(d.starts) || 'now') + ' to ' + (fmtD(d.ends) || 'open')) : 'Always'}</td><td></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No deals yet.</div>'}`;
  const edit = d => {
    d = d || { min_qty: 1, active: 1 }; let item = d.item_id ? items.find(i => i.id === d.item_id) : null;
    modal(`<div class="between"><h2>${d.id ? 'Edit' : 'New'} deal</h2>${closeBtn}</div><div class="grid"><label>Item<div class="sg"><input id="di" autocomplete="off" value="${esc(item ? item.sku + ' · ' + item.name : '')}" placeholder="Item number or description"></div></label><label>Deal name<input data-k="name" value="${esc(d.name)}" placeholder="Holiday box deal"></label><label>Deal price ($)<input data-k="price" class="n" value="${d.price || ''}"></label><label>…or % off Wholesale cost<input data-k="pct_off_salon" class="n" value="${d.pct_off_salon || ''}"></label><label>Minimum quantity<input data-k="min_qty" class="n" value="${d.min_qty || 1}"></label><label>Starts<input type="date" data-k="starts" value="${esc(d.starts)}"></label><label>Ends<input type="date" data-k="ends" value="${esc(d.ends)}"></label><label>Status<select data-k="active"><option value="1"${d.active ? ' selected' : ''}>Active</option><option value="0"${d.active ? '' : ' selected'}>Off</option></select></label></div><label style="margin-top:10px">Note<input data-k="note" value="${esc(d.note)}"></label>
    <div class="foot">${d.id ? '<button class="btn danger" id="del" style="margin-right:auto">Delete</button>' : ''}<button class="btn" id="cn">Cancel</button><button class="btn pri" id="sv">Save</button></div>`);
    $('#mc').onclick = $('#cn').onclick = closeModal;
    suggest($('#di'), q => { const t = q.toLowerCase().trim(); return items.filter(i => !t || (i.sku + ' ' + i.name).toLowerCase().includes(t)).slice(0, 8).map(i => ({ label: i.sku, sub: i.manufacturer_name + ' · ' + i.name, i })); }, it => { item = it.i; $('#di').value = it.i.sku + ' · ' + it.i.name; });
    const del = $('#del'); if (del) OD.confirmClick(del, 'Click again to delete', async () => { try { await DEL('/api/deals/' + d.id); closeModal(); dealsSection(box, mfrs); } catch (e) { fail(e); } });
    $('#sv').onclick = async () => { if (!item) return toast('Choose an item'); const b = fields($('.dlg'), ['name', 'price', 'pct_off_salon', 'min_qty', 'starts', 'ends', 'note', 'active']); b.item_id = item.id; b.active = +b.active; if (d.id) b.id = d.id; try { await POST('/api/deals', b); closeModal(); dealsSection(box, mfrs); } catch (e) { fail(e); } };
  };
  $('#nd').onclick = () => edit(); box.querySelectorAll('tr.click').forEach(t => t.onclick = () => edit(deals.find(x => x.id === +t.dataset.id)));
}

PAGES.pricelist = async (el, id) => {
  const l = await GET('/api/pricelists/' + id), all = await GET('/api/items');
  const mine = all.filter(i => i.manufacturer_id === l.manufacturer_id);
  el.innerHTML = `<div class="head"><div><h1>${esc(l.manufacturer_name)} · ${esc(l.name)}</h1><p>Effective ${fmtD(l.effective) || '—'}. Stores on this code get the discount below on every item automatically. Items not on this list use the store’s price list (Distributor, Redistributor, OTC or Wholesale), less the discount.</p></div><div class="acts"><a class="btn" href="#/pricelists">All price codes</a><button class="btn" id="up">Update from a file</button><button class="btn danger" id="del">Delete price code</button></div></div>
  <div class="bar"><label style="display:flex;gap:8px;align-items:center">Discount % <input id="dp" class="n" style="width:80px" value="${l.discount_pct || ''}"></label><label style="display:flex;gap:8px;align-items:center">then a second % <input id="dp2" class="n" style="width:80px" value="${l.discount2_pct || ''}"></label><label style="display:flex;gap:8px;align-items:center">Discounts<select id="bl"><option value="">The store’s own price list</option>${['Distributor', 'Redistributor', 'OTC', 'Wholesale'].map(p => `<option${l.base_list === p ? ' selected' : ''}>${p}</option>`).join('')}</select></label><button class="btn sm" id="dps">Save</button></div>
  <div class="bar"><div class="sg" style="min-width:300px"><input id="add" placeholder="Add an item to this list" autocomplete="off" style="width:100%"></div></div>
  ${l.items.length ? `<div class="tw"><table><thead><tr><th>Item</th><th class="n">Base</th><th class="n">List price</th><th></th></tr></thead><tbody>${l.items.map(i => `<tr><td><b class="sku">${esc(i.sku)}</b><div class="hint">${esc(i.name)}</div></td><td class="n">${money(i.base_price)}</td><td class="n"><input class="n" data-i="${i.item_id}" value="${(+i.price).toFixed(2)}"></td><td><button class="btn ghost sm" data-rm="${i.item_id}">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h2>This list is empty</h2><p>Add items above, or load prices with Update from a file.</p></div>'}`;
  el.querySelectorAll('input[data-i]').forEach(i => i.onchange = async () => { try { await POST(`/api/pricelists/${id}/item`, { item_id: +i.dataset.i, price: num(i.value) || 0 }); toast('Saved'); } catch (e) { fail(e); } });
  el.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { await POST(`/api/pricelists/${id}/item`, { item_id: +b.dataset.rm, remove: 1 }); PAGES.pricelist(el, id); });
  suggest($('#add'), q => { const s = q.toLowerCase().trim(); return mine.filter(i => !l.items.some(x => x.item_id === i.id) && (!s || (i.sku + ' ' + i.name).toLowerCase().includes(s))).slice(0, 8).map(i => ({ label: i.sku, sub: i.name, i })); }, async it => { await POST(`/api/pricelists/${id}/item`, { item_id: it.i.id, price: it.i.base_price }); PAGES.pricelist(el, id); });
  $('#dps').onclick = async () => { try { await POST('/api/pricelists', { id: +id, name: l.name, effective: l.effective, note: l.note, discount_pct: num($('#dp').value) || 0, discount2_pct: num($('#dp2').value) || 0, base_list: $('#bl').value }); toast('Saved'); } catch (e) { fail(e); } };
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
    $('#wz').innerHTML = `<div class="grid" style="margin-bottom:12px"><label>Manufacturer<select id="wm" ${fixedList ? 'disabled' : ''}>${opts(mfrs, mfr, m => m.name)}</select></label><label>Update<select id="wt"><option value="base">Distributor cost (base prices)</option><option value="salon">Wholesale cost</option>${mfrLists().map(l => `<option value="${l.id}">List: ${esc(l.name)}</option>`).join('')}${fixedList ? '' : '<option value="new">A new price list…</option>'}</select></label><label id="nn" hidden>New list name<input id="wn" placeholder="2027 Wholesale"></label><label>Effective date<input type="date" id="we" value="${today()}"></label><label>Adjust all prices by %<input class="n" id="wa" placeholder="e.g. 4 for +4%"></label></div>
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
      ${tab('Price changes', d.changed, r => `<tr><td><b class="sku">${esc(r.sku)}</b><div class="hint">${esc(OD.productLabel(r))}${r.category ? ' · ' + esc(r.category) : ''}</div></td><td class="n">${money(r.old)}</td><td>→</td><td class="n"><b>${money(r.price)}</b></td><td class="n"><span class="chip ${r.price > r.old ? 'warn' : 'good'}">${r.old ? ((r.price - r.old) / r.old * 100).toFixed(1) + '%' : ''}</span></td></tr>`)}
      ${tab('New items', d.added, r => `<tr><td><b class="sku">${esc(r.sku)}</b><div class="hint">${esc(OD.productLabel(r))}${r.category ? ' · ' + esc(r.category) : ''}</div></td><td class="n"><b>${money(r.price)}</b></td></tr>`)}
      ${tab('In the catalog but not in this file', d.missing, r => `<tr><td><b class="sku">${esc(r.sku)}</b><div class="hint">${esc(OD.productLabel(r))}${r.category ? ' · ' + esc(r.category) : ''}</div></td><td class="n">${money(r.old != null ? r.old : r.price)}</td></tr>`)}
      <div class="row" style="margin-top:12px"><label class="chk"><input type="checkbox" id="an" checked>Add new items</label>${target === 'base' && rows.some(r => r.salon > 0) ? `<label class="chk"><input type="checkbox" id="ws" checked>Also update Wholesale costs from the file’s Salon column (${rows.filter(r => r.salon > 0).length} items)</label>` : ''}${target === 'base' && rows.some(r => r.new_price > 0 || r.new_salon > 0) ? `<label class="chk"><input type="checkbox" id="wn2" checked>The file also has NEW costs (${rows.filter(r => r.new_price > 0 || r.new_salon > 0).length} items${(rows.find(r => r.new_eff) || {}).new_eff ? ', effective ' + rows.find(r => r.new_eff).new_eff : ''}): apply them on that date</label>` : ''}<label class="chk"><input type="checkbox" id="wd" checked>Save size, UOM, case pack, pallet qty and minimums from the file</label>${target !== 'base' && target !== 'new' ? '<label class="chk"><input type="checkbox" id="rm">Remove items not in the file from this list</label>' : ''}</div>
      <div class="foot"><button class="btn" id="bk">Back</button><button class="btn pri" id="ap">Apply ${d.changed.length + d.added.length} updates</button></div>`;
      $('#bk').onclick = step1;
      $('#ap').onclick = async () => { try { const r = await POST('/api/prices/apply', { target, manufacturer_id: mfr, rows, adjust: diff.adjust, addNew: $('#an').checked, withSalon: !!($('#ws') && $('#ws').checked), withNew: !!($('#wn2') && $('#wn2').checked), updateDetails: !$('#wd') || $('#wd').checked, removeMissing: !!($('#rm') && $('#rm').checked), newName: meta.name, effective: meta.eff }); closeModal(); toast(r.updated + ' prices updated' + (r.salonUpdated ? ', ' + r.salonUpdated + ' Wholesale costs updated' : '') + (r.newApplied ? ', ' + r.newApplied + ' new costs now in effect' : '') + (r.scheduled ? ', ' + r.scheduled + ' new costs scheduled' : '')); const h = location.hash; if (h.startsWith('#/pricelist/')) PAGES.pricelist(page, h.split('/')[2]); else if (OD.PAGES.pricelists) PAGES.pricelists(page); } catch (e) { fail(e); } };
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

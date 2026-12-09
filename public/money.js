// Commissions (admin only: Invoices, Check log, Rep pay) and Reports.
(function () {
'use strict';
const { $, esc, money, num, today, fmtD, isAdmin, GET, POST, DEL, toast, fail, modal, closeModal, PAGES } = OD;
const opts = (arr, sel, f) => arr.map(x => `<option value="${x.id}"${String(x.id) === String(sel) ? ' selected' : ''}>${esc(f(x))}</option>`).join('');
const closeBtn = '<button class="btn ghost sm" id="mc">Close</button>';
let tab = 'summary';

PAGES.commissions = async el => {
  if (!isAdmin()) return OD.go('shop');
  el.innerHTML = `<div class="head"><div><h1>Commissions</h1><p>Invoices from manufacturers, the commission checks they pay, and what each salesperson is owed.</p></div></div>
  <div class="tabs">${[['summary', 'Summary'], ['invoices', 'Invoices'], ['checks', 'Check log'], ['reppay', 'Rep pay']].map(t => `<button data-t="${t[0]}" class="${tab === t[0] ? 'on' : ''}">${t[1]}</button>`).join('')}</div><div id="tb"></div>`;
  el.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; PAGES.commissions(el); });
  await ({ summary, invoices, checks, reppay }[tab])($('#tb'), () => PAGES.commissions(el));
};

async function summary(box) {
  const rows = await GET('/api/commissions'), t = k => rows.reduce((s, r) => s + num(r[k]), 0);
  box.innerHTML = `<div class="kpis"><div class="kpi"><small>Invoiced</small><b class="mono">${money(t('invoiced'))}</b></div><div class="kpi"><small>Commission expected</small><b class="mono">${money(t('expected'))}</b></div><div class="kpi"><small>Received on checks</small><b class="mono">${money(t('received'))}</b></div><div class="kpi"><small>Still owed to agency</small><b class="mono">${money(t('owed'))}</b></div></div>
  <div class="tw"><table><thead><tr><th>Manufacturer</th><th class="n">Rate</th><th class="n">Invoiced</th><th class="n">Not yet on a check</th><th class="n">Expected</th><th class="n">Received</th><th class="n">Owed</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.manufacturer_name)}</b></td><td class="n">${r.rate}%</td><td class="n">${r.invoiced}</td><td class="n">${r.unposted_sales}</td><td class="n">${r.expected}</td><td class="n">${r.received}</td><td class="n"><b>${r.owed}</b></td></tr>`).join('')}</tbody></table></div>`;
}

async function invoices(box, reload) {
  const [rows, mfrs, customers, checks] = await Promise.all([GET('/api/invoices'), GET('/api/manufacturers'), GET('/api/customers'), GET('/api/checks')]);
  let f = 'open', sel = new Set();
  box.innerHTML = `<div class="bar"><select id="ff"><option value="open">Not yet on a check</option><option value="posted">Posted to a check</option><option value="all">All</option></select><span class="sp" style="flex:1"></span><a class="btn" href="#/import">Import invoices</a><button class="btn pri" id="ni">Add invoice</button></div><div id="l"></div>`;
  const draw = () => {
    const r = rows.filter(i => f === 'all' || (f === 'open') === !i.check_id);
    $('#l').innerHTML = r.length ? `<div class="tw"><table><thead><tr><th></th><th>Invoice</th><th>Date</th><th>Manufacturer</th><th>Customer</th><th>Salesperson</th><th class="n">Amount</th><th class="n">Agency</th><th class="n">Rep</th><th>Check</th><th></th></tr></thead><tbody>${r.map(i => `<tr><td>${i.check_id ? '' : `<input type="checkbox" data-s="${i.id}" ${sel.has(i.id) ? 'checked' : ''} aria-label="Select">`}</td><td class="mono">${esc(i.number) || '—'}${i.order_number ? `<div class="hint">${esc(i.order_number)}</div>` : ''}</td><td>${fmtD(i.inv_date)}</td><td>${esc(i.manufacturer_name)}</td><td>${esc(i.customer_name)}</td><td>${esc(i.rep_name || '')}</td><td class="n">${money(i.amount)}</td><td class="n">${money(i.agency_commission)}<div class="hint">${i.agency_rate}%${i.check_id ? '' : ' est.'}</div></td><td class="n">${money(i.rep_commission)}<div class="hint">${i.rep_rate}%${i.check_id ? '' : ' est.'}</div></td><td>${i.check_id ? `<span class="chip good">#${esc(i.check_number)}</span>${i.rep_paid_date ? ' <span class="chip">rep paid</span>' : ''}` : ''}</td><td class="right">${i.check_id ? (i.rep_paid_date ? '' : `<button class="btn sm" data-un="${i.id}">Unpost</button>`) : `<button class="btn ghost sm" data-x="${i.id}">Delete</button>`}</td></tr>`).join('')}</tbody></table></div>
    ${f === 'open' ? `<div class="between actionbar"><span class="muted">${sel.size} selected</span><button class="btn pri" id="post" ${sel.size ? '' : 'disabled'}>Post selected to a check</button></div>` : ''}` : '<div class="empty"><h2>No invoices here</h2><p>Add one by hand or import a manufacturer invoice.</p></div>';
    $('#l').querySelectorAll('[data-s]').forEach(c => c.onchange = () => { c.checked ? sel.add(+c.dataset.s) : sel.delete(+c.dataset.s); draw(); });
    $('#l').querySelectorAll('[data-un]').forEach(b => b.onclick = async () => { try { await POST(`/api/invoices/${b.dataset.un}/unpost`); reload(); } catch (e) { fail(e); } });
    $('#l').querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { if (!b.dataset.s) { b.dataset.s = 1; b.textContent = 'Sure?'; return; } try { await DEL('/api/invoices/' + b.dataset.x); reload(); } catch (e) { fail(e); } });
    const p = $('#post'); if (p) p.onclick = () => postDialog();
  };
  function postDialog() {
    const picked = rows.filter(i => sel.has(i.id)), ms = [...new Set(picked.map(i => i.manufacturer_id))];
    if (ms.length > 1) return toast('Select invoices from one manufacturer at a time (a check comes from one manufacturer).');
    const cs = checks.filter(k => k.manufacturer_id === ms[0]), total = picked.reduce((s, i) => s + i.amount, 0);
    modal(`<div class="between"><h2>Post to a check</h2>${closeBtn}</div><p>${picked.length} invoices · ${money(total)} merchandise. Commission rates are locked in at today’s values when you post.</p><div class="grid"><label>Existing check<select id="ck"><option value="">New check…</option>${opts(cs, '', k => '#' + k.number + ' · ' + fmtD(k.check_date) + ' · ' + money(k.amount) + ' (balance ' + k.balance + ')')}</select></label></div><div id="nk" class="grid" style="margin-top:10px"><label>Check number<input id="cn"></label><label>Check date<input type="date" id="cd" value="${today()}"></label><label>Check amount<input class="n" id="ca" value="${picked.reduce((s, i) => s + i.agency_commission, 0).toFixed(2)}"></label></div><div class="foot"><button class="btn" id="cx">Cancel</button><button class="btn pri" id="ok">Post</button></div>`);
    $('#mc').onclick = $('#cx').onclick = closeModal; $('#ck').onchange = e => $('#nk').hidden = !!e.target.value;
    $('#ok').onclick = async () => { try { let id = +$('#ck').value; if (!id) { if (!$('#cn').value.trim()) return toast('Enter the check number'); id = (await POST('/api/checks', { manufacturer_id: ms[0], number: $('#cn').value, check_date: $('#cd').value, amount: num($('#ca').value) || 0 })).id; } const r = await POST('/api/invoices/post', { check_id: id, invoice_ids: [...sel] }); closeModal(); toast(r.posted + ' invoices posted'); reload(); } catch (e) { fail(e); } };
  }
  $('#ff').onchange = e => { f = e.target.value; sel.clear(); draw(); };
  $('#ni').onclick = () => {
    modal(`<div class="between"><h2>Add invoice</h2>${closeBtn}</div><div class="grid"><label>Manufacturer<select data-k="m">${opts(mfrs, '', m => m.name)}</select></label><label>Customer<select data-k="c">${opts(customers, '', c => c.name)}</select></label><label>Invoice number<input data-k="n" autofocus></label><label>Invoice date<input type="date" data-k="d" value="${today()}"></label><label>Merchandise amount<input class="n" data-k="a"></label></div><div class="foot"><button class="btn" id="cx">Cancel</button><button class="btn pri" id="ok">Save</button></div>`);
    $('#mc').onclick = $('#cx').onclick = closeModal; const g = k => $(`[data-k="${k}"]`).value;
    $('#ok').onclick = async () => { try { await POST('/api/invoices', { manufacturer_id: +g('m'), customer_id: +g('c'), number: g('n'), inv_date: g('d'), amount: num(g('a')) }); closeModal(); reload(); } catch (e) { fail(e); } };
  };
  draw();
}

async function checks(box, reload) {
  const [rows, mfrs] = await Promise.all([GET('/api/checks'), GET('/api/manufacturers')]);
  box.innerHTML = `<div class="bar"><span class="muted">Checks received from manufacturers for the agency’s commissions.</span><span style="flex:1"></span><button class="btn pri" id="nc">Add check</button></div>${rows.length ? `<div class="tw"><table><thead><tr><th>Check</th><th>Date</th><th>Manufacturer</th><th class="n">Amount</th><th class="n">Posted</th><th class="n">Balance</th><th class="n">Invoices</th><th></th></tr></thead><tbody>${rows.map(k => `<tr><td class="mono">#${esc(k.number)}</td><td>${fmtD(k.check_date)}</td><td>${esc(k.manufacturer_name)}</td><td class="n">${money(k.amount)}</td><td class="n">${k.posted}</td><td class="n">${k.balance}</td><td class="n">${k.invoices}</td><td class="right"><button class="btn ghost sm" data-x="${k.id}">Delete</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h2>No checks yet</h2></div>'}`;
  box.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { if (!b.dataset.s) { b.dataset.s = 1; b.textContent = 'Sure?'; return; } try { await DEL('/api/checks/' + b.dataset.x); reload(); } catch (e) { fail(e); } });
  $('#nc').onclick = () => {
    modal(`<div class="between"><h2>Add check</h2>${closeBtn}</div><div class="grid"><label>Manufacturer<select data-k="m">${opts(mfrs, '', m => m.name)}</select></label><label>Check number<input data-k="n" autofocus></label><label>Date<input type="date" data-k="d" value="${today()}"></label><label>Amount<input class="n" data-k="a"></label></div><div class="foot"><button class="btn" id="cx">Cancel</button><button class="btn pri" id="ok">Save</button></div>`);
    $('#mc').onclick = $('#cx').onclick = closeModal; const g = k => $(`[data-k="${k}"]`).value;
    $('#ok').onclick = async () => { try { await POST('/api/checks', { manufacturer_id: +g('m'), number: g('n'), check_date: g('d'), amount: num(g('a')) }); closeModal(); reload(); } catch (e) { fail(e); } };
  };
}

async function reppay(box, reload) {
  const rows = await GET('/api/reppay'); let sel = new Set(), show = 'owed';
  box.innerHTML = `<div class="bar"><select id="fs"><option value="owed">Owed to salespeople</option><option value="paid">Paid</option></select><span class="muted">Only invoices already posted to a check can be paid to a salesperson.</span></div><div id="l"></div>`;
  const draw = () => {
    const r = rows.filter(i => (show === 'paid') === !!i.rep_paid_date), by = {}; r.forEach(i => { const k = i.rep_name || 'Unassigned'; (by[k] = by[k] || []).push(i); });
    $('#l').innerHTML = r.length ? Object.entries(by).map(([n, L]) => `<h3 style="margin:14px 0 6px">${esc(n)} · ${money(L.reduce((s, i) => s + i.rep_commission, 0))}</h3><div class="tw"><table><tbody>${L.map(i => `<tr><td><input type="checkbox" data-s="${i.id}" ${sel.has(i.id) ? 'checked' : ''} aria-label="Select"></td><td class="mono">${esc(i.number) || '—'}</td><td>${esc(i.manufacturer_name)}</td><td>${esc(i.customer_name)}</td><td class="n">${money(i.amount)}</td><td class="n">${i.rep_rate}%</td><td class="n"><b>${money(i.rep_commission)}</b></td><td>${show === 'paid' ? fmtD(i.rep_paid_date) : ''}</td></tr>`).join('')}</tbody></table></div>`).join('') + `<div class="between actionbar"><span class="muted">${sel.size} selected · ${money(r.filter(i => sel.has(i.id)).reduce((s, i) => s + i.rep_commission, 0))}</span><span class="row">${show === 'owed' ? `<input type="date" id="pd" value="${today()}" aria-label="Pay date"><button class="btn pri" id="pay" ${sel.size ? '' : 'disabled'}>Mark as paid</button>` : `<button class="btn" id="unpay" ${sel.size ? '' : 'disabled'}>Mark as unpaid</button>`}</span></div>` : '<div class="empty"><h2>Nothing here</h2></div>';
    $('#l').querySelectorAll('[data-s]').forEach(c => c.onchange = () => { c.checked ? sel.add(+c.dataset.s) : sel.delete(+c.dataset.s); draw(); });
    const go = async b => { try { await POST('/api/reppay/pay', { invoice_ids: [...sel], date: ($('#pd') || {}).value, unpay: b }); toast('Updated'); reload(); } catch (e) { fail(e); } };
    if ($('#pay')) $('#pay').onclick = () => go(false); if ($('#unpay')) $('#unpay').onclick = () => go(true);
  };
  $('#fs').onchange = e => { show = e.target.value; sel.clear(); draw(); }; draw();
}

/* ---------------- Reports ---------------- */
PAGES.reports = async el => {
  const S = OD.S.report || (OD.S.report = { by: 'manufacturer', period: 'ytd' });
  el.innerHTML = `<div class="head"><div><h1>Reports</h1><p>Sales on orders that are not quotes, incomplete or cancelled.</p></div><div class="acts"><button class="btn" id="csv">Download CSV</button></div></div>
  <div class="bar"><select id="by"><option value="manufacturer">By manufacturer</option><option value="customer">By customer</option>${isAdmin() ? '<option value="salesperson">By salesperson</option>' : ''}</select><select id="pd">${[['month', 'This month'], ['last', 'Last month'], ['quarter', 'This quarter'], ['ytd', 'Year to date'], ['12m', 'Last 12 months'], ['all', 'All dates']].map(p => `<option value="${p[0]}">${p[1]}</option>`).join('')}</select></div><div id="l"></div>`;
  $('#by').value = S.by; $('#pd').value = S.period; let rows = [];
  async function load() { const [from, to] = OD.periodRange(S.period); rows = await GET(`/api/reports?by=${S.by}&from=${from}&to=${to}`); const tot = rows.reduce((s, r) => s + num(r.sales), 0);
    $('#l').innerHTML = rows.length ? `<div class="kpis"><div class="kpi"><small>Total sales</small><b class="mono">${money(tot)}</b></div><div class="kpi"><small>Orders</small><b>${rows.reduce((s, r) => s + r.orders, 0)}</b></div></div><div class="tw"><table><thead><tr><th>${S.by}</th><th class="n">Orders</th><th class="n">Sales</th><th class="n">Share</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td class="n">${r.orders}</td><td class="n">${r.sales}</td><td class="n">${tot ? (num(r.sales) / tot * 100).toFixed(1) : 0}%</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><h2>No sales in this period</h2></div>'; }
  $('#by').onchange = e => { S.by = e.target.value; load(); }; $('#pd').onchange = e => { S.period = e.target.value; load(); };
  $('#csv').onclick = () => OD.download('report-' + S.by + '.csv', [[S.by, 'orders', 'sales'], ...rows.map(r => [r.name, r.orders, num(r.sales)])]);
  load();
};
})();

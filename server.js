// Orderdesk server: plain Node http, JSON API under /api, static files from /public. No dependencies.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');
const L = require('./lib');

const PORT = Number(process.env.PORT) || 3000;
const REP_PRICE_EDIT = process.env.REP_PRICE_EDIT === '1'; // let salespeople override line prices
const SESSION_DAYS = 14;
const STATUSES = ['INCOMPLETE', 'OPEN', 'QUOTE', 'TRANSMITTED', 'CANCELLED', 'CONFIRMED', 'PAID', 'REP PAID', 'COMPLETE'];
const EDITABLE = ['INCOMPLETE', 'OPEN', 'QUOTE']; // salespeople can change an order only while it is in one of these

/* ---------- auth ---------- */
const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) => salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
const verify = (pw, stored) => {
  const [salt, h] = String(stored).split(':');
  const a = Buffer.from(h || '', 'hex'), b = crypto.scryptSync(pw, salt || '', 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const cookie = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]));
function sessionUser(req) {
  const t = cookie(req).sid; if (!t) return null;
  const s = db.get('SELECT * FROM sessions WHERE token=?', t);
  if (!s || Date.now() - s.created > SESSION_DAYS * 864e5) return null;
  return db.get('SELECT id,name,email,role FROM users WHERE id=? AND active=1', s.user_id);
}
if (!db.get("SELECT 1 x FROM users WHERE role='admin'")) {
  const email = process.env.ADMIN_EMAIL || 'admin@example.com', pw = process.env.ADMIN_PASSWORD || 'changeme';
  db.run('INSERT INTO users(name,email,pass,role) VALUES(?,?,?,?)', 'Agency Admin', email, hash(pw), 'admin');
  console.log(`First run: created admin ${email}. The password is the ADMIN_PASSWORD setting (${process.env.ADMIN_PASSWORD ? 'set in the environment' : 'default: changeme'}). Change it after logging in.`);
}
if (process.env.SEED_DEMO === '1') require('./seed'); // loads demo data when the catalog is empty (handy on Render's free plan)

/* ---------- helpers ---------- */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = m => new HttpError(400, m), forbidden = () => new HttpError(403, 'Not allowed'), notFound = () => new HttpError(404, 'Not found');
const isAdmin = u => u.role === 'admin';
const needAdmin = u => { if (!isAdmin(u)) throw forbidden(); };
const str = (v, d = '') => (v == null ? d : String(v).trim());
const money = L.round2;
const canSeeCustomer = (u, c) => isAdmin(u) || c.rep_id === u.id;

/* auto PO numbers start with the initials of whoever writes the order: Pam Piacenza -> PP-7K3QX (typed over when the customer supplies their own PO) */
function repInitials(name) { const w = String(name || '').replace(/[^A-Za-z\s'-]/g, ' ').split(/[\s-]+/).filter(Boolean); return (w.map(x => x[0]).join('').toUpperCase().slice(0, 4)) || 'PO'; }
function nextPo(writerId) { // random, never repeated: initials of whoever writes the order + 5 random characters
  const u = writerId ? db.get('SELECT name FROM users WHERE id=?', writerId) : null, pfx = repInitials(u && u.name), A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) { let r = ''; for (let i = 0; i < 5; i++) r += A[Math.floor(Math.random() * A.length)]; const po = pfx + '-' + r; if (!db.get('SELECT 1 x FROM orders WHERE po_number=?', po)) return po; }
}
function orderNumber() {
  const r = db.get("SELECT MAX(CAST(SUBSTR(number,5) AS INTEGER)) m FROM orders WHERE number LIKE 'ORD-%'");
  return 'ORD-' + String((r && r.m || 0) + 1).padStart(5, '0');
}
const ORDER_SQL = `SELECT o.*,c.name customer_name,c.zip customer_zip,c.address customer_address,c.email customer_email,c.phone customer_phone,c.ship_tos customer_ship_tos,m.address mfr_address,m.city mfr_city,m.state mfr_state,m.zip mfr_zip,m.phone mfr_phone,m.uom mfr_uom,u.email rep_email,c.rep_id cust_rep,m.name manufacturer_name,m.freight_min,m.freight_note,COALESCE(NULLIF((SELECT group_concat(email,',') FROM manufacturer_contacts WHERE manufacturer_id=m.id AND is_order=1 AND email!=''),''),m.email) manufacturer_email,m.min_order,u.name rep_name
  FROM orders o JOIN customers c ON c.id=o.customer_id JOIN manufacturers m ON m.id=o.manufacturer_id LEFT JOIN users u ON u.id=o.rep_id`;
function loadOrder(id, u) {
  const o = db.get(ORDER_SQL + ' WHERE o.id=?', id);
  if (!o) throw notFound();
  if (!isAdmin(u) && o.rep_id !== u.id && o.cust_rep !== u.id) throw forbidden();
  o.lines = db.all('SELECT l.*,COALESCE(i.upc,\'\') upc,COALESCE(i.unit,\'\') unit FROM order_lines l LEFT JOIN items i ON i.id=l.item_id WHERE l.order_id=? ORDER BY l.id', id);
  return o;
}

/* the unit of sale is always written "each", never "Eaches" / "EA" */
function normEach() {
  db.run("UPDATE items SET unit='each' WHERE unit<>'each' AND lower(trim(unit)) IN ('ea','each','eaches')");
  db.run("UPDATE manufacturers SET uom=REPLACE(REPLACE(REPLACE(uom,'Eaches','each'),'EACHES','each'),'eaches','each') WHERE lower(uom) LIKE '%eaches%'");
  db.run("UPDATE manufacturers SET uom='each' WHERE lower(trim(uom)) IN ('ea','each') AND uom<>'each'");
}
normEach();

/* ---------- routes ---------- */
const routes = [];
const route = (m, p, fn, pub) => routes.push([m, new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, !!pub]);

route('POST', '/api/login', ({ body, res }) => {
  const u = db.get('SELECT * FROM users WHERE email=? AND active=1', str(body.email).toLowerCase());
  if (!u || !verify(str(body.password), u.pass)) throw new HttpError(401, 'Wrong email or password');
  const token = crypto.randomBytes(24).toString('hex');
  db.run('INSERT INTO sessions VALUES(?,?,?)', token, u.id, Date.now());
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`);
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}, true);
route('POST', '/api/logout', ({ req, res }) => {
  const t = cookie(req).sid; if (t) db.run('DELETE FROM sessions WHERE token=?', t);
  res.setHeader('Set-Cookie', 'sid=; Max-Age=0; Path=/'); return { ok: true };
}, true);
route('GET', '/api/me', ({ user }) => user ? { ...user, config: { repPriceEdit: REP_PRICE_EDIT, ai: !!process.env.ANTHROPIC_API_KEY, statuses: STATUSES } } : (() => { throw new HttpError(401, 'Sign in'); })(), true);

/* ----- manufacturers ----- */
const MFR_NUM = ['min_order', 'commission_rate', 'freight_min', 'salon_multiple', 'deal_cap_pct', 'volume_cases'];
const MFR_TEXT = ['code', 'email', 'phone', 'parent_vendor', 'freight_note', 'uom', 'pricing_structure', 'rules', 'address', 'city', 'state', 'zip', 'website', 'notes'];
const withContacts = list => { const cs = db.all('SELECT * FROM manufacturer_contacts ORDER BY is_order DESC,id'); list.forEach(m => m.contacts = cs.filter(c => c.manufacturer_id === m.id)); return list; };
route('GET', '/api/manufacturers', ({ user, query }) => withContacts(db.all('SELECT m.*,(SELECT COUNT(*) FROM items WHERE manufacturer_id=m.id AND active=1) item_count,(SELECT COUNT(*) FROM price_lists WHERE manufacturer_id=m.id) list_count FROM manufacturers m WHERE m.active=? ORDER BY m.name', isAdmin(user) && query.inactive ? 0 : 1))
  .map(m => { if (!isAdmin(user)) delete m.commission_rate; return m; }));
route('GET', '/api/vendor-groups', () => db.all('SELECT * FROM vendor_groups ORDER BY name'));
function saveMfr(body, contacts) {
  const f = [str(body.name), ...MFR_NUM.map(k => L.num(body[k]) || 0), ...MFR_TEXT.map(k => str(body[k]))];
  const cols = ['name', ...MFR_NUM, ...MFR_TEXT];
  let id = body.id;
  if (id) db.run(`UPDATE manufacturers SET ${cols.map(c => c + '=?').join(',')} WHERE id=?`, ...f, id);
  else id = Number(db.run(`INSERT INTO manufacturers(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...f).lastInsertRowid);
  if (Array.isArray(contacts)) {
    db.run('DELETE FROM manufacturer_contacts WHERE manufacturer_id=?', id);
    contacts.forEach(c => { if (str(c.name) || str(c.email) || str(c.phone)) db.run('INSERT INTO manufacturer_contacts(manufacturer_id,name,title,email,phone,is_order,note) VALUES(?,?,?,?,?,?,?)', id, str(c.name), str(c.title), str(c.email), str(c.phone), c.is_order ? 1 : 0, str(c.note)); });
  }
  return id;
}
route('POST', '/api/manufacturers', ({ user, body }) => {
  needAdmin(user);
  if (!str(body.name)) throw bad('Manufacturer name is required');
  return { id: db.tx(() => saveMfr(body, body.contacts)) };
});
// bulk import: rows = [{name, ...profile fields, contacts:[{name,title,email,phone,is_order}]}]. Matches existing manufacturers by name.
route('POST', '/api/manufacturers/import', ({ user, body }) => {
  needAdmin(user);
  const rows = Array.isArray(body.rows) ? body.rows : [], mode = body.mode === 'skip' ? 'skip' : 'update'; let added = 0, updated = 0, skipped = 0;
  db.tx(() => {
    rows.forEach(r => {
      if (!str(r.name)) return;
      const ex = db.get('SELECT * FROM manufacturers WHERE lower(name)=lower(?)', str(r.name));
      if (ex && mode === 'skip') { skipped++; return; }
      if (ex) { // keep what is already filled in when the file leaves a field blank
        const m = { ...r, id: ex.id }; [...MFR_NUM, ...MFR_TEXT].forEach(k => { if (r[k] == null || r[k] === '') m[k] = ex[k]; });
        saveMfr(m, Array.isArray(r.contacts) && r.contacts.length ? r.contacts : null); updated++;
      } else { saveMfr(r, r.contacts); added++; }
    });
    (Array.isArray(body.groups) ? body.groups : []).forEach(g => { if (str(g.name)) db.run('INSERT OR REPLACE INTO vendor_groups(name,notes) VALUES(?,?)', str(g.name), str(g.notes)); });
  });
  return { added, updated, skipped };
});
route('POST', '/api/manufacturers/:id/active', ({ user, params, body }) => { needAdmin(user); db.run('UPDATE manufacturers SET active=? WHERE id=?', body.active ? 1 : 0, params.id); return { ok: true }; });
route('POST', '/api/customers/:id/active', ({ user, params, body }) => { needAdmin(user); db.run('UPDATE customers SET active=? WHERE id=?', body.active ? 1 : 0, params.id); return { ok: true }; });
/* Permanent delete. Only possible when nothing in the history uses the record; otherwise it is refused and Make inactive is the way to retire it. */
const CANT_DELETE = 'This one has orders, invoices or checks on file, so it cannot be deleted. Use Make inactive instead.';
route('DELETE', '/api/manufacturers/:id', ({ user, params }) => { needAdmin(user);
  try { db.tx(() => { db.run('DELETE FROM price_lists WHERE manufacturer_id=?', params.id); db.run('DELETE FROM commission_rates WHERE manufacturer_id=?', params.id); db.run('DELETE FROM items WHERE manufacturer_id=?', params.id); db.run('DELETE FROM manufacturers WHERE id=?', params.id); }); }
  catch (e) { if (/constraint/i.test(String(e.message))) throw bad(CANT_DELETE); throw e; }
  return { ok: true }; });

/* ----- items ----- */
const hideCosts = (user, o) => { if (!isAdmin(user)) { delete o.base_price; delete o.salon_price; delete o.redistributor_price; delete o.otc_price; delete o.volume_price; } return o; };
route('GET', '/api/items', ({ user, query }) => {
  const resolve = L.priceResolver(Number(query.customer) || 0);
  return db.all('SELECT i.*,m.name manufacturer_name FROM items i JOIN manufacturers m ON m.id=i.manufacturer_id WHERE i.active=1 AND m.active=1 ORDER BY m.name,i.sku').map(p => {
    const r = resolve(p, 1), out = { ...p, label: L.productLabel(p), price: r.price, price_source: r.source, why: isAdmin(user) ? r.why : r.why_short, tiers: r.tiers, tiers_apply: r.tiers_apply };
    return hideCosts(user, out);
  });
});
route('POST', '/api/items', ({ user, body }) => {
  needAdmin(user);
  if (!str(body.sku) || !body.manufacturer_id) throw bad('Manufacturer and SKU are required');
  const f = [body.manufacturer_id, str(body.sku), str(body.name), str(body.upc), str(body.category), str(body.unit), Math.max(1, parseInt(body.case_pack) || 1), Math.max(0, L.num(body.min_qty) || 1), Math.max(1, L.num(body.qty_multiple) || 1), L.num(body.msrp) || 0, str(body.image_url), L.num(body.base_price) || 0, L.num(body.salon_price) || 0, str(body.size), Math.max(0, L.num(body.pallet_qty) || 0), body.no_discount ? 1 : 0, L.num(body.redistributor_price) || 0, L.num(body.otc_price) || 0];
  try {
    return db.tx(() => {
      let id = body.id;
      if (id) {
        const old = db.get('SELECT * FROM items WHERE id=?', id);
        db.run('UPDATE items SET manufacturer_id=?,sku=?,name=?,upc=?,category=?,unit=?,case_pack=?,min_qty=?,qty_multiple=?,msrp=?,image_url=?,base_price=?,salon_price=?,size=?,pallet_qty=?,no_discount=?,redistributor_price=?,otc_price=?,active=1 WHERE id=?', ...f, id);
        if (old) { L.logPrice(id, 'Distributor cost', old.base_price, f[11], 'Edited by hand'); L.logPrice(id, 'Salon cost', old.salon_price || null, f[12] || null, 'Edited by hand'); L.logPrice(id, 'Redistributor cost', old.redistributor_price || null, f[16] || null, 'Edited by hand'); L.logPrice(id, 'OTC cost', old.otc_price || null, f[17] || null, 'Edited by hand'); }
      } else {
        id = Number(db.run('INSERT INTO items(manufacturer_id,sku,name,upc,category,unit,case_pack,min_qty,qty_multiple,msrp,image_url,base_price,salon_price,size,pallet_qty,no_discount,redistributor_price,otc_price) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...f).lastInsertRowid);
        if (f[11]) L.logPrice(id, 'Distributor cost', null, f[11], 'New item');
      }
      if (body.volume_price !== undefined) db.run('UPDATE items SET volume_price=? WHERE id=?', Math.max(0, L.num(body.volume_price) || 0), id);
      if (Array.isArray(body.tiers)) {
        db.run('DELETE FROM price_tiers WHERE item_id=?', id);
        body.tiers.forEach(t => { const q = L.num(t.min_qty), p = L.num(t.price); if (q > 0 && p != null && p >= 0) db.run('INSERT OR REPLACE INTO price_tiers VALUES(?,?,?)', id, q, money(p)); });
      }
      return { id };
    });
  } catch (e) { if (e instanceof HttpError) throw e; throw bad('That manufacturer already has an item with that SKU'); }
});
route('DELETE', '/api/items/:id', ({ user, params }) => { needAdmin(user); db.run('UPDATE items SET active=0 WHERE id=?', params.id); return { ok: true }; });
route('GET', '/api/items/:id/history', ({ user, params }) => { needAdmin(user); return db.all('SELECT * FROM price_history WHERE item_id=? ORDER BY id DESC LIMIT 40', params.id); });

/* price and check quantities for a set of lines, using the same rules as saving an order */
route('POST', '/api/quote', ({ user, body }) => {
  const c = db.get('SELECT * FROM customers WHERE id=? AND active=1', body.customer_id);
  if (!c || !canSeeCustomer(user, c)) throw bad('Choose a customer');
  const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, 500);
  return { lines: L.quoteLines(c.id, lines).map(q => q && { ...q, why: isAdmin(user) ? q.why : q.why_short, why_short: undefined }) };
});

/* ----- deals: item deals that apply only when they beat the normal price ----- */
route('GET', '/api/deals', ({ user }) => { needAdmin(user); return db.all('SELECT d.*,m.name manufacturer_name,i.sku,i.name item_name,i.base_price,i.salon_price FROM deals d JOIN manufacturers m ON m.id=d.manufacturer_id JOIN items i ON i.id=d.item_id ORDER BY m.name,i.sku'); });
route('POST', '/api/deals', ({ user, body }) => {
  needAdmin(user);
  const it = db.get('SELECT * FROM items WHERE id=?', body.item_id); if (!it) throw bad('Choose an item');
  if (!str(body.name)) throw bad('Name the deal');
  const price = L.num(body.price) || 0, pct = L.num(body.pct_off_salon) || 0; if (!(price > 0) && !(pct > 0)) throw bad('Enter a deal price or a % off Salon cost');
  const f = [it.manufacturer_id, it.id, str(body.name), money(price), pct, Math.max(1, L.num(body.min_qty) || 1), str(body.starts), str(body.ends), str(body.note), body.active === 0 ? 0 : 1];
  if (body.id) { db.run('UPDATE deals SET manufacturer_id=?,item_id=?,name=?,price=?,pct_off_salon=?,min_qty=?,starts=?,ends=?,note=?,active=? WHERE id=?', ...f, body.id); return { id: body.id }; }
  return { id: Number(db.run('INSERT INTO deals(manufacturer_id,item_id,name,price,pct_off_salon,min_qty,starts,ends,note,active) VALUES(?,?,?,?,?,?,?,?,?,?)', ...f).lastInsertRowid) };
});
route('DELETE', '/api/deals/:id', ({ user, params }) => { needAdmin(user); db.run('DELETE FROM deals WHERE id=?', params.id); return { ok: true }; });

/* ----- customers (retailers) ----- */
route('GET', '/api/customers', ({ user, query }) => isAdmin(user)
  ? db.all('SELECT c.*,u.name rep_name,(SELECT COUNT(*) FROM customer_prices WHERE customer_id=c.id) own_prices,(SELECT COUNT(*) FROM customer_accounts WHERE customer_id=c.id) accounts FROM customers c LEFT JOIN users u ON u.id=c.rep_id WHERE c.active=? ORDER BY c.name', query.inactive ? 0 : 1)
  : db.all('SELECT c.*,u.name rep_name FROM customers c LEFT JOIN users u ON u.id=c.rep_id WHERE c.active=1 AND c.rep_id=? ORDER BY c.name', user.id).map(c => { delete c.notes; return c; }));  // office notes can mention discounts: salespeople never see them
route('GET', '/api/customers/:id', ({ user, params }) => {
  const c = db.get('SELECT * FROM customers WHERE id=?', params.id);
  if (!c || !canSeeCustomer(user, c) || (!c.active && !isAdmin(user))) throw notFound();
  if (!isAdmin(user)) delete c.notes;
  c.accounts = db.all('SELECT a.*,m.name manufacturer_name FROM customer_accounts a JOIN manufacturers m ON m.id=a.manufacturer_id WHERE a.customer_id=? ORDER BY m.name', c.id);
  const lb = db.get("SELECT buyer_name FROM orders WHERE customer_id=? AND buyer_name<>'' ORDER BY id DESC LIMIT 1", c.id); c.last_buyer = lb ? lb.buyer_name : '';  // order screen pre-fills the buyer from the last order
  if (!isAdmin(user)) c.accounts.forEach(a => { delete a.price_list_id; delete a.discount_pct; delete a.redistributor; delete a.volume_floor; });
  if (isAdmin(user)) c.prices = db.all('SELECT cp.item_id,p.sku,p.name,p.base_price,cp.price,m.name manufacturer_name FROM customer_prices cp JOIN items p ON p.id=cp.item_id JOIN manufacturers m ON m.id=p.manufacturer_id WHERE cp.customer_id=? ORDER BY m.name,p.sku', c.id);
  return c;
});
route('POST', '/api/customers', ({ user, body }) => {
  if (!str(body.name)) throw bad('Customer name is required');
  return db.tx(() => {
    let id = body.id;
    const f = [str(body.name), str(body.contact), str(body.email), str(body.phone), str(body.address), str(body.zip), str(body.terms)];
    if (id) {
      const c = db.get('SELECT * FROM customers WHERE id=?', id);
      if (!c || !canSeeCustomer(user, c)) throw forbidden();
      db.run('UPDATE customers SET name=?,contact=?,email=?,phone=?,address=?,zip=?,terms=? WHERE id=?', ...f, id);
    } else id = Number(db.run('INSERT INTO customers(name,contact,email,phone,address,zip,terms,rep_id) VALUES(?,?,?,?,?,?,?,?)', ...f, isAdmin(user) ? (body.rep_id || null) : user.id).lastInsertRowid);
    if (isAdmin(user)) {
      db.run('UPDATE customers SET rep_id=? WHERE id=?', body.rep_id || null, id);
      if (body.notes !== undefined) db.run('UPDATE customers SET notes=? WHERE id=?', str(body.notes), id);
      if (body.ship_tos !== undefined) db.run('UPDATE customers SET ship_tos=? WHERE id=?', str(body.ship_tos), id);
      if (Array.isArray(body.accounts)) {
        db.run('DELETE FROM customer_accounts WHERE customer_id=?', id);
        body.accounts.forEach(a => { if (a.manufacturer_id) db.run('INSERT OR REPLACE INTO customer_accounts(customer_id,manufacturer_id,account_no,price_list_id,discount_pct,terms,price_level,redistributor,volume_floor,instructions) VALUES(?,?,?,?,?,?,?,?,?,?)', id, a.manufacturer_id, str(a.account_no), a.price_list_id || null, L.num(a.discount_pct) || 0, str(a.terms), ['Wholesale', 'Redistributor', 'OTC'].includes(a.price_level) ? a.price_level : a.price_level === 'Salon' ? 'Wholesale' : 'Distributor', a.redistributor ? 1 : 0, a.volume_floor ? 1 : 0, str(a.instructions)); });
      }
      if (Array.isArray(body.prices)) {
        db.run('DELETE FROM customer_prices WHERE customer_id=?', id);
        body.prices.forEach(p => { if (p.item_id && L.num(p.price) != null) db.run('INSERT OR REPLACE INTO customer_prices VALUES(?,?,?)', id, p.item_id, money(p.price)); });
      }
    }
    return { id };
  });
});
route('POST', '/api/customers/import', ({ user, body }) => {
  needAdmin(user);
  const reps = db.all("SELECT id,email FROM users WHERE role='rep'"); let added = 0, skipped = 0;
  db.tx(() => (body.rows || []).forEach(r => {
    const name = str(r.name); if (!name) return;
    if (db.get('SELECT 1 x FROM customers WHERE lower(name)=lower(?) AND active=1', name)) { skipped++; return; }
    const rep = reps.find(x => x.email.toLowerCase() === str(r.rep_email).toLowerCase());
    db.run('INSERT INTO customers(name,contact,email,phone,address,zip,terms,rep_id) VALUES(?,?,?,?,?,?,?,?)', name, str(r.contact), str(r.email), str(r.phone), str(r.address), str(r.zip), str(r.terms, 'Net 30'), rep ? rep.id : null); added++;
  }));
  return { added, skipped };
});
/* One-time data load from a prepared file: salespeople, manufacturers, items with their costs, and customers.
   Safe to run twice: it never overwrites a price, a manufacturer detail or a customer that is already in the system.
   New salespeople are created switched off with an unusable password, so the office turns each one on (and sets a password) in Team. */
route('POST', '/api/load', ({ user, body }) => {
  needAdmin(user);
  const out = { users: { added: 0, existing: 0 }, manufacturers: { added: 0, existing: 0 }, items: { added: 0, existing: 0, filled: 0, skipped: 0 }, customers: { added: 0, existing: 0 }, problems: [] };
  const arr = k => Array.isArray(body[k]) ? body[k] : [];
  db.tx(() => {
    for (const u of arr('users')) {
      const email = str(u.email).toLowerCase(); if (!str(u.name) || !email) continue;
      if (db.get('SELECT 1 x FROM users WHERE email=?', email)) { out.users.existing++; continue; }
      db.run('INSERT INTO users(name,email,pass,role,active) VALUES(?,?,?,?,0)', str(u.name), email, hash(crypto.randomBytes(18).toString('hex')), u.role === 'admin' ? 'admin' : 'rep'); out.users.added++;
    }
    const mfrId = new Map(db.all('SELECT id,name FROM manufacturers').map(m => [m.name.toLowerCase(), m.id]));
    for (const r of arr('manufacturers')) {
      const key = str(r.name).toLowerCase(); if (!key) continue;
      const exId = mfrId.get(key);
      if (exId) { // keep whatever is already filled in; only blank fields take the file's value
        const ex = db.get('SELECT * FROM manufacturers WHERE id=?', exId), m = { ...r, id: exId };
        [...MFR_NUM, ...MFR_TEXT].forEach(k => { if (ex[k] != null && ex[k] !== '' && ex[k] !== 0) m[k] = ex[k]; });
        saveMfr(m, null); out.manufacturers.existing++;
      } else { mfrId.set(key, saveMfr(r, r.contacts)); out.manufacturers.added++; }
    }
    /* one-time corrections for data loaded by an earlier file: sub-brands become part of a parent manufacturer, and a few manufacturer fields and prices are overwritten */
    const cor = body.corrections || {}; out.corrections = { merged_items: 0, prices_set: 0, manufacturers_set: 0 };
    for (const mg of Array.isArray(cor.merge) ? cor.merge : []) {
      const from = mfrId.get(str(mg.from).toLowerCase()), into = mfrId.get(str(mg.into).toLowerCase()); if (!from || !into || from === into) continue;
      for (const it of db.all('SELECT id,sku,category FROM items WHERE manufacturer_id=?', from)) {
        if (db.get('SELECT 1 x FROM items WHERE manufacturer_id=? AND sku=?', into, it.sku)) { if (out.problems.length < 20) out.problems.push('Not moved (item number already under ' + mg.into + '): ' + it.sku); continue; }
        db.run('UPDATE items SET manufacturer_id=?,category=? WHERE id=?', into, it.category || str(mg.from), it.id); out.corrections.merged_items++;
      }
      if (!db.get('SELECT 1 x FROM items WHERE manufacturer_id=?', from) && !db.get('SELECT 1 x FROM orders WHERE manufacturer_id=?', from)) { db.run('DELETE FROM manufacturers WHERE id=?', from); mfrId.delete(str(mg.from).toLowerCase()); }
    }
    for (const mf of Array.isArray(cor.set_manufacturer) ? cor.set_manufacturer : []) {
      const id = mfrId.get(str(mf.name).toLowerCase()); if (!id) continue;
      const ex = db.get('SELECT * FROM manufacturers WHERE id=?', id), m = { ...ex }; [...MFR_NUM, ...MFR_TEXT].forEach(k => { if (mf[k] !== undefined) m[k] = mf[k]; });
      saveMfr({ ...m, id }, null); out.corrections.manufacturers_set++;
    }
    out.price_codes = { added: 0, existing: 0 };
    for (const r of arr('price_codes')) {
      const mid = mfrId.get(str(r.manufacturer).toLowerCase()), nm = str(r.name); if (!mid || !nm) continue;
      let lid = (db.get('SELECT id FROM price_lists WHERE manufacturer_id=? AND lower(name)=lower(?)', mid, nm) || {}).id;
      if (lid) out.price_codes.existing++;
      else { lid = Number(db.run('INSERT INTO price_lists(manufacturer_id,name,effective,note,discount_pct,discount2_pct,base_list) VALUES(?,?,?,?,?,?,?)', mid, nm, L.today(), str(r.note), pct100(r.discount_pct), pct100(r.discount2_pct), baseList(r.base_list)).lastInsertRowid); out.price_codes.added++; }
      // a price code can also carry its own price for each item (a Partner price list, say)
      for (const x of Array.isArray(r.items) ? r.items : []) { const it = db.get('SELECT id FROM items WHERE manufacturer_id=? AND sku=?', mid, str(x.sku)), p = L.num(x.price); if (it && p > 0) { db.run('INSERT OR REPLACE INTO price_list_items(list_id,item_id,price) VALUES(?,?,?)', lid, it.id, L.round2(p)); out.price_codes.items = (out.price_codes.items || 0) + 1; } }
    }
    // volume pricing: the cases an order needs, and each item's volume price
    out.volume = { manufacturers: 0, items: 0 };
    for (const r of arr('volume_rules')) {
      const mid = mfrId.get(str(r.manufacturer).toLowerCase()); if (!mid) continue;
      db.run('UPDATE manufacturers SET volume_cases=? WHERE id=?', Math.max(0, L.num(r.cases) || 0), mid); out.volume.manufacturers++;
      for (const x of Array.isArray(r.items) ? r.items : []) { const p = L.num(x.price); if (p > 0 && db.run('UPDATE items SET volume_price=? WHERE manufacturer_id=? AND sku=?', L.round2(p), mid, str(x.sku)).changes) out.volume.items++; }
    }
    const have = new Map(db.all('SELECT id,manufacturer_id,sku FROM items').map(i => [i.manufacturer_id + '|' + i.sku, i.id]));  // exact item number: look-alike numbers can be different products
    for (const r of arr('items')) {
      const mid = mfrId.get(str(r.manufacturer).toLowerCase()), sku = str(r.sku);
      if (!mid || !sku) { out.items.skipped++; if (out.problems.length < 20) out.problems.push('Item skipped (unknown manufacturer or no item number): ' + str(r.manufacturer) + ' / ' + sku); continue; }
      const base = L.num(r.base_price) || 0, salon = L.num(r.salon_price) || 0, redis = L.num(r.redistributor_price) || 0, otc = L.num(r.otc_price) || 0, src = str(r.source, 'Initial data load'), k = mid + '|' + sku;
      let id = have.get(k);
      if (!id) {
        id = Number(db.run('INSERT INTO items(manufacturer_id,sku,name,upc,category,unit,size,case_pack,min_qty,qty_multiple,msrp,base_price,salon_price,redistributor_price,otc_price) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', mid, sku, str(r.name, sku), str(r.upc), str(r.category), str(r.unit), str(r.size), Math.max(1, parseInt(r.case_pack) || 1), Math.max(0, L.num(r.min_qty) || 1), Math.max(1, L.num(r.qty_multiple) || 1), L.num(r.msrp) || 0, base, salon, redis, otc).lastInsertRowid);
        have.set(k, id); out.items.added++;
        if (base) L.logPrice(id, 'Distributor cost', null, base, src); if (salon) L.logPrice(id, 'Salon cost', null, salon, src); if (redis) L.logPrice(id, 'Redistributor cost', null, redis, src); if (otc) L.logPrice(id, 'OTC cost', null, otc, src);
      } else { // already there: fill in only a price that is still empty
        const ex = db.get('SELECT base_price,salon_price,redistributor_price,otc_price FROM items WHERE id=?', id); let filled = false;
        if (base && !(ex.base_price > 0)) { db.run('UPDATE items SET base_price=? WHERE id=?', base, id); L.logPrice(id, 'Distributor cost', null, base, src); filled = true; }
        if (salon && !(ex.salon_price > 0)) { db.run('UPDATE items SET salon_price=? WHERE id=?', salon, id); L.logPrice(id, 'Salon cost', null, salon, src); filled = true; }
        if (redis && !(ex.redistributor_price > 0)) { db.run('UPDATE items SET redistributor_price=? WHERE id=?', redis, id); L.logPrice(id, 'Redistributor cost', null, redis, src); filled = true; }
        if (otc && !(ex.otc_price > 0)) { db.run('UPDATE items SET otc_price=? WHERE id=?', otc, id); L.logPrice(id, 'OTC cost', null, otc, src); filled = true; }
        if (filled) out.items.filled++; else out.items.existing++;
      }
    }
    const repId = new Map(db.all('SELECT id,email FROM users').map(u => [u.email.toLowerCase(), u.id]));
    for (const sp of Array.isArray(cor.set_prices) ? cor.set_prices : []) {   // overwrite a Distributor cost that an earlier file loaded wrongly
      const mid = mfrId.get(str(sp.manufacturer).toLowerCase()), id = mid && have.get(mid + '|' + str(sp.sku)), np = L.num(sp.base_price) || 0; if (!id || !np) continue;
      const was = db.get('SELECT base_price p FROM items WHERE id=?', id);
      if (Math.abs((was.p || 0) - np) > 0.004) { db.run('UPDATE items SET base_price=? WHERE id=?', np, id); L.logPrice(id, 'Distributor cost', was.p > 0 ? was.p : null, np, str(sp.source, 'Corrected by data load')); out.corrections.prices_set++; }
    }
    for (const c of arr('customers')) {
      const name = str(c.name), mt = str(c.mt_id), zip = str(c.zip); if (!name) continue;
      if ((mt && db.get('SELECT 1 x FROM customers WHERE mt_id=?', mt)) || (!mt && db.get("SELECT 1 x FROM customers WHERE lower(name)=lower(?) AND zip=? AND active=1", name, zip))) { out.customers.existing++; continue; }
      db.run('INSERT INTO customers(name,contact,email,phone,address,zip,terms,rep_id,mt_id,notes,ship_tos) VALUES(?,?,?,?,?,?,?,?,?,?,?)', name, str(c.contact), str(c.email), str(c.phone), str(c.address), zip, str(c.terms, 'Net 30'), repId.get(str(c.rep_email).toLowerCase()) || null, mt, str(c.notes), str(c.ship_tos)); out.customers.added++;
    }
  });
  return out;
});
route('DELETE', '/api/customers/:id', ({ user, params }) => { needAdmin(user);
  try { db.tx(() => db.run('DELETE FROM customers WHERE id=?', params.id)); }
  catch (e) { if (/constraint/i.test(String(e.message))) throw bad(CANT_DELETE); throw e; }
  return { ok: true }; });

/* ----- price lists (one manufacturer's named price set, a "price code") ----- */
const pct100 = v => Math.min(100, Math.max(0, L.num(v) || 0)), baseList = v => ['Distributor', 'Redistributor', 'OTC', 'Wholesale'].includes(v) ? v : '';
route('GET', '/api/pricelists', ({ user }) => { needAdmin(user); return db.all('SELECT l.*,m.name manufacturer_name,(SELECT COUNT(*) FROM price_list_items WHERE list_id=l.id) items,(SELECT COUNT(*) FROM customer_accounts WHERE price_list_id=l.id) stores FROM price_lists l JOIN manufacturers m ON m.id=l.manufacturer_id ORDER BY m.name,l.name'); });
route('GET', '/api/pricelists/:id', ({ user, params }) => {
  needAdmin(user);
  const l = db.get('SELECT l.*,m.name manufacturer_name FROM price_lists l JOIN manufacturers m ON m.id=l.manufacturer_id WHERE l.id=?', params.id); if (!l) throw notFound();
  l.items = db.all('SELECT i.item_id,p.sku,p.name,p.base_price,i.price FROM price_list_items i JOIN items p ON p.id=i.item_id WHERE i.list_id=? ORDER BY p.sku', l.id);
  return l;
});
route('POST', '/api/pricelists', ({ user, body }) => {
  needAdmin(user);
  if (!str(body.name)) throw bad('Name the price list');
  if (body.id) { db.run('UPDATE price_lists SET name=?,effective=?,note=?,discount_pct=?,discount2_pct=?,base_list=? WHERE id=?', str(body.name), str(body.effective), str(body.note), pct100(body.discount_pct), pct100(body.discount2_pct), baseList(body.base_list), body.id); return { id: body.id }; }
  let mfr = body.manufacturer_id;
  if (body.copy_from) { const src = db.get('SELECT manufacturer_id FROM price_lists WHERE id=?', body.copy_from); if (src) mfr = src.manufacturer_id; }
  if (!db.get('SELECT 1 x FROM manufacturers WHERE id=?', mfr)) throw bad('Choose a manufacturer');
  const id = Number(db.run('INSERT INTO price_lists(manufacturer_id,name,effective,note,discount_pct,discount2_pct,base_list) VALUES(?,?,?,?,?,?,?)', mfr, str(body.name), str(body.effective, L.today()), str(body.note), pct100(body.discount_pct), pct100(body.discount2_pct), baseList(body.base_list)).lastInsertRowid);
  if (body.copy_from) db.run('INSERT INTO price_list_items SELECT ?,item_id,ROUND(price*?,2) FROM price_list_items WHERE list_id=?', id, 1 + (Number(body.copy_pct) || 0) / 100, body.copy_from);
  return { id };
});
route('DELETE', '/api/pricelists/:id', ({ user, params }) => { needAdmin(user); db.run('DELETE FROM price_lists WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/pricelists/:id/item', ({ user, params, body }) => {
  needAdmin(user);
  if (body.remove) db.run('DELETE FROM price_list_items WHERE list_id=? AND item_id=?', params.id, body.item_id);
  else { const lst = db.get('SELECT name FROM price_lists WHERE id=?', params.id), was = db.get('SELECT price FROM price_list_items WHERE list_id=? AND item_id=?', params.id, body.item_id); db.run('INSERT OR REPLACE INTO price_list_items VALUES(?,?,?)', params.id, body.item_id, money(body.price)); L.logPrice(body.item_id, 'List: ' + (lst ? lst.name : params.id), was ? was.price : null, money(body.price), 'Edited by hand'); }
  return { ok: true };
});

/* price updates: preview, then apply. Works on a manufacturer's base prices or on one of its lists. */
function priceTarget(body) {
  const target = String(body.target);
  if (target === 'base' || target === 'salon' || target === 'new') {
    const mfrId = Number(body.manufacturer_id);
    if (!db.get('SELECT 1 x FROM manufacturers WHERE id=?', mfrId)) throw bad('Choose a manufacturer');
    return { mfrId, target };
  }
  const l = db.get('SELECT * FROM price_lists WHERE id=?', Number(target)); if (!l) throw notFound();
  return { mfrId: l.manufacturer_id, target, listId: l.id };
}
route('POST', '/api/prices/diff', ({ user, body }) => { needAdmin(user); const t = priceTarget(body); return L.diffPrices(t.mfrId, t.target, body.rows || [], body.adjust); });
route('POST', '/api/prices/apply', ({ user, body }) => {
  needAdmin(user);
  const t = priceTarget(body), d = L.diffPrices(t.mfrId, t.target, body.rows || [], body.adjust);
  return db.tx(() => {
    const ids = new Map(db.all('SELECT id,sku FROM items WHERE manufacturer_id=?', t.mfrId).map(p => [L.nsku(p.sku), p.id]));
    let listId = t.listId || null, n = 0, ns = 0, listName = '';
    const kind = t.target === 'salon' ? 'Salon cost' : 'Distributor cost';
    if (t.target === 'new') {
      if (!str(body.newName)) throw bad('Name the new price list');
      listId = Number(db.run('INSERT INTO price_lists(manufacturer_id,name,effective,note) VALUES(?,?,?,?)', t.mfrId, str(body.newName), str(body.effective, L.today()), 'Imported ' + L.today()).lastInsertRowid); listName = str(body.newName);
    } else if (listId) { const l = db.get('SELECT name FROM price_lists WHERE id=?', listId); listName = l ? l.name : ''; if (body.effective) db.run('UPDATE price_lists SET effective=? WHERE id=?', body.effective, listId); }
    const src = 'Price update ' + L.today();
    const create = r => { // a SKU new to this manufacturer becomes an item; this price is its Distributor cost (or its Salon cost on a Salon update)
      const salonOnly = t.target === 'salon';
      const id = Number(db.run('INSERT INTO items(manufacturer_id,sku,name,upc,unit,min_qty,msrp,base_price,salon_price) VALUES(?,?,?,?,?,?,?,?,?)', t.mfrId, r.sku, r.name || r.sku, r.upc || '', r.unit || '', r.min_qty || 1, r.msrp || 0, salonOnly ? 0 : r.price, salonOnly ? r.price : 0).lastInsertRowid);
      ids.set(L.nsku(r.sku), id); L.logPrice(id, kind, null, r.price, 'New item. ' + src); return id;
    };
    const setPrice = (id, r) => {
      if (listId) { const was = db.get('SELECT price FROM price_list_items WHERE list_id=? AND item_id=?', listId, id); db.run('INSERT OR REPLACE INTO price_list_items VALUES(?,?,?)', listId, id, r.price); L.logPrice(id, 'List: ' + listName, was ? was.price : null, r.price, src); }
      else if (t.target === 'salon') { const was = db.get('SELECT salon_price p FROM items WHERE id=?', id); db.run('UPDATE items SET salon_price=? WHERE id=?', r.price, id); L.logPrice(id, 'Salon cost', was && was.p > 0 ? was.p : null, r.price, src); }
      else { const was = db.get('SELECT base_price p FROM items WHERE id=?', id); db.run('UPDATE items SET base_price=? WHERE id=?', r.price, id); L.logPrice(id, 'Distributor cost', was ? was.p : null, r.price, src); }
    };
    for (const r of d.changed) { const id = ids.get(L.nsku(r.sku)); if (!id) continue; setPrice(id, r); n++; }
    if (body.addNew !== false) for (const r of d.added) {
      const had = ids.get(L.nsku(r.sku)), id = had || create(r);
      if (had || listId) { if (had && !listId && t.target !== 'salon') { /* SKU exists but had no price yet */ } setPrice(id, r); }
      n++;
    }
    if (body.removeMissing && listId) for (const r of d.missing) { const id = ids.get(L.nsku(r.sku)); if (id) db.run('DELETE FROM price_list_items WHERE list_id=? AND item_id=?', listId, id); }
    // product details that come with the price list (size, UOM, case pack, inner pack, pallet qty, minimum, category): keep the item records in step with the file
    let nd = 0;
    if (body.updateDetails !== false) for (const r of body.rows || []) {
      const id = ids.get(L.nsku(r.sku)); if (!id) continue; const sets = [], vals = [];
      const put = (col, v) => { if (v !== '' && v != null) { sets.push(col + '=?'); vals.push(v); } };
      if (r.name_prefixed) put('name', str(r.name)); if (L.num(r.volume) > 0) put('volume_price', L.round2(L.num(r.volume))); put('size', str(r.size)); put('unit', str(r.unit)); put('upc', str(r.upc)); put('category', str(r.category));
      const cp = L.num(r.case_pack), ip = L.num(r.inner_pack), pq = L.num(r.pallet_qty), mq = L.num(r.min_qty);
      if (cp > 0) put('case_pack', Math.round(cp)); if (ip > 0) put('qty_multiple', ip); if (pq > 0) put('pallet_qty', pq); if (mq > 0) put('min_qty', mq);
      if (r.no_discount) put('no_discount', 1);
      if (sets.length) { db.run(`UPDATE items SET ${sets.join(',')} WHERE id=?`, ...vals, id); nd++; }
    }
    // a file with both a Distributor and a Salon column (GiGi, for example) can update Salon costs in the same pass
    if (body.withSalon && t.target === 'base') {
      const mult = 1 + (Number(body.adjust) || 0) / 100;
      for (const r of body.rows || []) {
        const sp = L.num(r.salon); const id = ids.get(L.nsku(r.sku)); if (!id || !(sp > 0)) continue;
        const was = db.get('SELECT salon_price p FROM items WHERE id=?', id), np = L.round2(sp * mult);
        if (!was || Math.abs(was.p - np) > 0.004) { db.run('UPDATE items SET salon_price=? WHERE id=?', np, id); L.logPrice(id, 'Salon cost', was && was.p > 0 ? was.p : null, np, src); ns++; }
      }
    }
    // a file can also carry NEW costs with an effective date ("New Dealer Cost Eff. 08.15.26"): apply them now if the date has passed, otherwise schedule them
    let nn = 0, sched = 0;
    if (body.withNew && t.target === 'base') for (const r of body.rows || []) {
      const id = ids.get(L.nsku(r.sku)); const eff = str(r.new_eff) || L.today(); if (!id) continue;
      for (const [kind, v] of [['Distributor cost', L.num(r.new_price)], ['Salon cost', L.num(r.new_salon)]]) {
        if (!(v > 0)) continue; const np = L.round2(v * (1 + (Number(body.adjust) || 0) / 100));
        if (eff <= L.today()) { const col = kind === 'Salon cost' ? 'salon_price' : 'base_price', was = db.get(`SELECT ${col} p FROM items WHERE id=?`, id); db.run(`UPDATE items SET ${col}=? WHERE id=?`, np, id); L.logPrice(id, kind, was && was.p > 0 ? was.p : null, np, 'New cost effective ' + eff); nn++; }
        else { db.run('DELETE FROM price_changes WHERE item_id=? AND kind=? AND effective=?', id, kind, eff); db.run('INSERT INTO price_changes(item_id,kind,new_price,effective,source) VALUES(?,?,?,?,?)', id, kind, np, eff, src); sched++; }
      }
    }
    return { updated: n, salonUpdated: ns, detailsUpdated: nd, newApplied: nn, scheduled: sched, listId };
  });
});

/* ----- users (salespeople) & their commission rates ----- */
route('GET', '/api/users', ({ user }) => isAdmin(user) ? db.all('SELECT id,name,email,role,active FROM users ORDER BY name') : db.all('SELECT id,name FROM users WHERE active=1 ORDER BY name'));
route('POST', '/api/users', ({ user, body }) => {
  needAdmin(user);
  if (!str(body.name) || !str(body.email)) throw bad('Name and email are required');
  if (body.id) {
    db.run('UPDATE users SET name=?,email=?,role=?,active=? WHERE id=?', str(body.name), str(body.email).toLowerCase(), body.role === 'admin' ? 'admin' : 'rep', body.active === 0 ? 0 : 1, body.id);
    if (str(body.password)) db.run('UPDATE users SET pass=? WHERE id=?', hash(str(body.password)), body.id);
    return { id: body.id };
  }
  if (str(body.password).length < 6) throw bad('Password needs at least 6 characters');
  try { return { id: Number(db.run('INSERT INTO users(name,email,pass,role) VALUES(?,?,?,?)', str(body.name), str(body.email).toLowerCase(), hash(str(body.password)), body.role === 'admin' ? 'admin' : 'rep').lastInsertRowid) }; }
  catch (e) { throw bad('That email is already used'); }
});
route('GET', '/api/rates', ({ user }) => { needAdmin(user); return db.all('SELECT * FROM commission_rates'); });
route('POST', '/api/rates', ({ user, body }) => {
  needAdmin(user);
  const m = Number(body.manufacturer_id) || 0;
  if (body.remove) db.run('DELETE FROM commission_rates WHERE rep_id=? AND manufacturer_id=?', body.rep_id, m);
  else db.run('INSERT OR REPLACE INTO commission_rates VALUES(?,?,?)', body.rep_id, m, L.num(body.rate) || 0);
  return { ok: true };
});

/* ----- orders: one order per manufacturer ----- */
route('GET', '/api/next-po', ({ user, query }) => ({ po: nextPo(user.id) }));
route('GET', '/api/orders', ({ user, query }) => {
  const w = [], p = [];
  if (!isAdmin(user)) { w.push('(o.rep_id=? OR c.rep_id=?)'); p.push(user.id, user.id); }
  else if (query.rep) { w.push('o.rep_id=?'); p.push(query.rep); }
  if (query.mfr) { w.push('o.manufacturer_id=?'); p.push(query.mfr); }
  if (query.status) { w.push('o.status=?'); p.push(query.status); }
  if (query.from) { w.push('o.order_date>=?'); p.push(query.from); }
  if (query.to) { w.push('o.order_date<=?'); p.push(query.to); }
  if (query.q) { const t = '%' + query.q.toLowerCase() + '%'; w.push('(lower(o.number) LIKE ? OR lower(o.po_number) LIKE ? OR lower(c.name) LIKE ? OR lower(m.name) LIKE ? OR lower(c.zip) LIKE ? OR lower(u.name) LIKE ?)'); p.push(t, t, t, t, t, t); }
  return db.all(`SELECT o.id,o.number,o.po_number,o.order_date,o.status,o.mfr_status,o.source,o.subtotal,o.rep_id,o.order_type,o.customer_id,o.manufacturer_id,c.name customer_name,m.name manufacturer_name,u.name rep_name,
    (SELECT SUM(qty) FROM order_lines WHERE order_id=o.id) units FROM orders o JOIN customers c ON c.id=o.customer_id JOIN manufacturers m ON m.id=o.manufacturer_id LEFT JOIN users u ON u.id=o.rep_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY o.id DESC LIMIT 1000`, ...p);
});
route('GET', '/api/orders/:id', ({ user, params }) => loadOrder(params.id, user));

function upsertOrder(user, b) {
  const c = db.get('SELECT * FROM customers WHERE id=? AND active=1', b.customer_id);
  if (!c || !canSeeCustomer(user, c)) throw bad('Choose a customer');
  const m = db.get('SELECT * FROM manufacturers WHERE id=? AND active=1', b.manufacturer_id);
  if (!m) throw bad('Choose a manufacturer');
  const allowEdit = isAdmin(user) || REP_PRICE_EDIT;
  const acct = db.get('SELECT * FROM customer_accounts WHERE customer_id=? AND manufacturer_id=?', c.id, m.id) || {};
  let ex = null;
  if (b.id) {
    ex = db.get('SELECT * FROM orders WHERE id=?', b.id); if (!ex) throw notFound();
    const cc = db.get('SELECT rep_id FROM customers WHERE id=?', ex.customer_id);
    if (!isAdmin(user) && ex.rep_id !== user.id && cc.rep_id !== user.id) throw forbidden();
    if (!isAdmin(user) && !EDITABLE.includes(ex.status)) throw bad('This order has already been sent. Ask the agency office to change it.');
  }
  const summary = b.order_type === 'summary', prepared = [], warnings = []; let sub = 0;
  if (summary) sub = money(L.num(b.summary_total) || 0);
  else {
    const ls = Array.isArray(b.lines) ? b.lines : [];
    ls.forEach(l => { if (!(L.num(l.qty) > 0)) throw bad('Every line needs a quantity'); });
    const quotes = L.quoteLines(c.id, ls.map(l => ({ item_id: l.item_id, qty: l.qty })));
    ls.forEach((l, i) => {
      const q = quotes[i];
      if (!q || db.get('SELECT manufacturer_id x FROM items WHERE id=?', l.item_id).x !== m.id) throw bad('Item ' + str(l.sku) + ' does not belong to ' + m.name);
      const manual = allowEdit && !!l.manual && L.num(l.price) != null, price = manual ? money(l.price) : q.price;
      sub += q.qty * price; if (q.flag) warnings.push(q.sku + ': ' + q.flag);
      prepared.push([{ id: q.item_id, sku: q.sku, name: L.productLabel(db.get('SELECT * FROM items WHERE id=?', q.item_id)) }, q.qty, price, manual ? 'Edited' : q.price_source, manual ? 1 : 0, str(l.note), q.flag]);
    });
  }
  sub = money(sub);
  const needsInfo = !str(b.buyer_name) || (summary ? !(sub > 0) : !prepared.length);
  let status = STATUSES.includes(b.status) ? b.status : (ex ? ex.status : 'OPEN');
  if (!isAdmin(user) && !EDITABLE.includes(status)) status = 'OPEN';
  if (status === 'OPEN' || status === 'INCOMPLETE') status = needsInfo ? 'INCOMPLETE' : 'OPEN';
  const repId = isAdmin(user) ? (b.rep_id || (ex && ex.rep_id) || c.rep_id || null) : (ex ? ex.rep_id : user.id);
  const f = [c.id, m.id, repId, str(b.buyer_name), str(b.order_date, L.today()), str(b.ship_date), str(b.cancel_date), str(b.ship_method), str(b.terms, acct.terms || c.terms), b.backorder === 0 ? 0 : 1, str(b.instructions), summary ? 'summary' : 'line', summary ? sub : 0, status, sub];
  let id, number;
  if (ex) {
    id = ex.id; number = ex.number;
    db.run('UPDATE orders SET customer_id=?,manufacturer_id=?,rep_id=?,buyer_name=?,order_date=?,ship_date=?,cancel_date=?,ship_method=?,terms=?,backorder=?,instructions=?,order_type=?,summary_total=?,status=?,subtotal=?,po_number=? WHERE id=?', ...f, str(b.po_number) || ex.po_number, id);
    db.run('DELETE FROM order_lines WHERE order_id=?', id);
  } else {
    number = orderNumber();
    id = Number(db.run('INSERT INTO orders(customer_id,manufacturer_id,rep_id,buyer_name,order_date,ship_date,cancel_date,ship_method,terms,backorder,instructions,order_type,summary_total,status,subtotal,po_number,number,source,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...f, str(b.po_number) || nextPo(user.id), number, str(b.source, 'manual'), Date.now()).lastInsertRowid);
  }
  prepared.forEach(([it, qty, price, src, man, note, flag]) => db.run('INSERT INTO order_lines(order_id,item_id,sku,name,qty,price,price_source,manual,note,flag) VALUES(?,?,?,?,?,?,?,?,?,?)', id, it.id, it.sku, it.name, qty, price, src, man, note, flag));
  return { id, number, status, manufacturer: m.name, warnings };
}
route('POST', '/api/orders', ({ user, body }) => db.tx(() => upsertOrder(user, body)));
route('POST', '/api/orders/batch', ({ user, body }) => {
  if (!Array.isArray(body.orders) || !body.orders.length) throw bad('Nothing to save');
  return { orders: db.tx(() => body.orders.map(o => upsertOrder(user, o))) };
});
route('POST', '/api/orders/:id/action', ({ user, params, body }) => {
  const o = loadOrder(params.id, user), a = body.action, editable = isAdmin(user) || EDITABLE.includes(o.status);
  if (a === 'transmit' || a === 'mark_sent') {
    if (o.status !== 'OPEN') throw bad('Only finished orders (status Open) can be sent. Complete the missing information first.');
    db.run("UPDATE orders SET status='TRANSMITTED',transmitted_at=? WHERE id=?", L.today(), o.id); return { ok: true };
  }
  if (a === 'duplicate') {
    const r = db.tx(() => upsertOrder(user, { ...o, id: null, order_date: L.today(), ship_date: '', cancel_date: '', po_number: '', status: 'OPEN', source: 'manual', rep_id: o.rep_id,
      lines: o.lines.map(l => ({ item_id: l.item_id, sku: l.sku, qty: l.qty, price: l.price, manual: l.manual, note: l.note })) }));
    return { ok: true, ...r };
  }
  if (a === 'cancel') { if (!editable) throw forbidden(); db.run("UPDATE orders SET status='CANCELLED' WHERE id=?", o.id); return { ok: true }; }
  if (a === 'status') { needAdmin(user); if (!STATUSES.includes(body.value)) throw bad('Unknown status'); db.run('UPDATE orders SET status=? WHERE id=?', body.value, o.id); return { ok: true }; }
  if (a === 'mfr_status') { needAdmin(user); db.run('UPDATE orders SET mfr_status=? WHERE id=?', str(body.value).slice(0, 30).toUpperCase(), o.id); return { ok: true }; }
  throw bad('Unknown action');
});
route('DELETE', '/api/orders/:id', ({ user, params }) => {
  const o = loadOrder(params.id, user);
  if (!isAdmin(user) && !EDITABLE.includes(o.status)) throw forbidden();
  db.run('DELETE FROM orders WHERE id=?', o.id); return { ok: true };
});

/* ----- invoices (manufacturer invoices to retailers), check log and salesperson pay: admin only ----- */
const INV_SQL = `SELECT i.*,m.name manufacturer_name,m.commission_rate mfr_rate,c.name customer_name,u.name rep_name,k.number check_number,o.number order_number
  FROM invoices i JOIN manufacturers m ON m.id=i.manufacturer_id JOIN customers c ON c.id=i.customer_id LEFT JOIN users u ON u.id=i.rep_id LEFT JOIN checks k ON k.id=i.check_id LEFT JOIN orders o ON o.id=i.order_id`;
route('GET', '/api/invoices', ({ user }) => {
  needAdmin(user); const rates = L.rateMap();
  return db.all(INV_SQL + ' ORDER BY i.id DESC LIMIT 2000').map(i => { // unposted invoices show what commission is expected at today's rates
    if (!i.check_id) { i.agency_rate = i.mfr_rate; i.agency_commission = money(i.amount * i.mfr_rate / 100); i.rep_rate = L.rateFor(rates, i.rep_id, i.manufacturer_id); i.rep_commission = money(i.amount * i.rep_rate / 100); }
    return i;
  });
});
route('POST', '/api/invoices', ({ user, body }) => {
  needAdmin(user);
  const c = db.get('SELECT * FROM customers WHERE id=?', body.customer_id), m = db.get('SELECT * FROM manufacturers WHERE id=?', body.manufacturer_id);
  if (!c || !m) throw bad('Choose the manufacturer and the customer');
  const amount = money(L.num(body.amount)); if (!(amount > 0)) throw bad('Enter the invoice amount');
  const ord = body.order_id ? db.get('SELECT * FROM orders WHERE id=?', body.order_id) : null;
  return { id: Number(db.run('INSERT INTO invoices(manufacturer_id,customer_id,order_id,rep_id,number,inv_date,amount,source,created) VALUES(?,?,?,?,?,?,?,?,?)', m.id, c.id, ord ? ord.id : null, (ord && ord.rep_id) || c.rep_id, str(body.number), str(body.inv_date, L.today()), amount, str(body.source, 'manual'), Date.now()).lastInsertRowid) };
});
route('DELETE', '/api/invoices/:id', ({ user, params }) => {
  needAdmin(user); const i = db.get('SELECT * FROM invoices WHERE id=?', params.id); if (!i) throw notFound();
  if (i.check_id) throw bad('This invoice is posted to a check. Unpost it first.');
  db.run('DELETE FROM invoices WHERE id=?', i.id); return { ok: true };
});
route('POST', '/api/invoices/post', ({ user, body }) => { // post invoices to a commission check: locks in the rates and marks their orders PAID
  needAdmin(user);
  const k = db.get('SELECT * FROM checks WHERE id=?', body.check_id); if (!k) throw bad('Choose a check');
  const m = db.get('SELECT * FROM manufacturers WHERE id=?', k.manufacturer_id), rates = L.rateMap();
  return db.tx(() => {
    let n = 0;
    for (const id of body.invoice_ids || []) {
      const i = db.get('SELECT * FROM invoices WHERE id=?', id);
      if (!i || i.check_id) continue;
      if (i.manufacturer_id !== k.manufacturer_id) throw bad('Invoice ' + (i.number || i.id) + ' is from a different manufacturer than this check.');
      const rr = L.rateFor(rates, i.rep_id, i.manufacturer_id);
      db.run('UPDATE invoices SET check_id=?,posted_date=?,agency_rate=?,agency_commission=?,rep_rate=?,rep_commission=? WHERE id=?', k.id, L.today(), m.commission_rate, money(i.amount * m.commission_rate / 100), rr, money(i.amount * rr / 100), i.id);
      if (i.order_id) db.run("UPDATE orders SET status='PAID' WHERE id=? AND status NOT IN ('REP PAID','COMPLETE','CANCELLED')", i.order_id);
      n++;
    }
    return { posted: n };
  });
});
route('POST', '/api/invoices/:id/unpost', ({ user, params }) => {
  needAdmin(user); const i = db.get('SELECT * FROM invoices WHERE id=?', params.id); if (!i) throw notFound();
  if (i.rep_paid_date) throw bad('The salesperson has already been paid on this invoice.');
  db.run("UPDATE invoices SET check_id=NULL,posted_date='',agency_rate=0,agency_commission=0,rep_rate=0,rep_commission=0 WHERE id=?", i.id);
  if (i.order_id) db.run("UPDATE orders SET status='TRANSMITTED' WHERE id=? AND status='PAID'", i.order_id);
  return { ok: true };
});
route('GET', '/api/checks', ({ user }) => { needAdmin(user); return db.all(`SELECT k.*,m.name manufacturer_name,COALESCE((SELECT SUM(agency_commission) FROM invoices WHERE check_id=k.id),0) posted,(SELECT COUNT(*) FROM invoices WHERE check_id=k.id) invoices FROM checks k JOIN manufacturers m ON m.id=k.manufacturer_id ORDER BY k.check_date DESC,k.id DESC LIMIT 500`).map(k => ({ ...k, posted: money(k.posted), balance: money(k.amount - k.posted) })); });
route('POST', '/api/checks', ({ user, body }) => {
  needAdmin(user);
  if (!db.get('SELECT 1 x FROM manufacturers WHERE id=?', body.manufacturer_id)) throw bad('Choose a manufacturer');
  const f = [body.manufacturer_id, str(body.number), str(body.check_date, L.today()), money(L.num(body.amount)), str(body.note)];
  if (body.id) { db.run('UPDATE checks SET manufacturer_id=?,number=?,check_date=?,amount=?,note=? WHERE id=?', ...f, body.id); return { id: body.id }; }
  return { id: Number(db.run('INSERT INTO checks(manufacturer_id,number,check_date,amount,note,created) VALUES(?,?,?,?,?,?)', ...f, Date.now()).lastInsertRowid) };
});
route('DELETE', '/api/checks/:id', ({ user, params }) => {
  needAdmin(user); if (db.get('SELECT 1 x FROM invoices WHERE check_id=?', params.id)) throw bad('Unpost the invoices on this check first.');
  db.run('DELETE FROM checks WHERE id=?', params.id); return { ok: true };
});
route('GET', '/api/commissions', ({ user }) => { // per manufacturer: invoiced, commission expected, commission received on checks, and what is still owed
  needAdmin(user);
  return db.all(`SELECT m.id manufacturer_id,m.name manufacturer_name,m.commission_rate rate,
    COALESCE((SELECT SUM(amount) FROM invoices WHERE manufacturer_id=m.id),0) invoiced,
    COALESCE((SELECT SUM(amount) FROM invoices WHERE manufacturer_id=m.id AND check_id IS NULL),0) unposted_sales,
    COALESCE((SELECT SUM(amount) FROM checks WHERE manufacturer_id=m.id),0) received
    FROM manufacturers m WHERE m.active=1 ORDER BY m.name`).map(r => ({ ...r, expected: money(r.invoiced * r.rate / 100), invoiced: money(r.invoiced), unposted_sales: money(r.unposted_sales), received: money(r.received), owed: money(r.invoiced * r.rate / 100 - r.received) }));
});
route('GET', '/api/reppay', ({ user }) => { needAdmin(user); return db.all(INV_SQL + " WHERE i.check_id IS NOT NULL ORDER BY (i.rep_paid_date='') DESC,i.posted_date DESC LIMIT 2000"); });
route('POST', '/api/reppay/pay', ({ user, body }) => {
  needAdmin(user); const unpay = body.unpay === true; let n = 0;
  db.tx(() => (body.invoice_ids || []).forEach(id => {
    const i = db.get('SELECT * FROM invoices WHERE id=? AND check_id IS NOT NULL', id); if (!i) return;
    db.run('UPDATE invoices SET rep_paid_date=? WHERE id=?', unpay ? '' : str(body.date, L.today()), id);
    if (i.order_id) { if (unpay) db.run("UPDATE orders SET status='PAID' WHERE id=? AND status='REP PAID'", i.order_id); else db.run("UPDATE orders SET status='REP PAID' WHERE id=? AND status IN ('PAID','TRANSMITTED','CONFIRMED','OPEN')", i.order_id); }
    n++;
  }));
  return { updated: n };
});

/* ----- reports: sales by manufacturer, customer or salesperson (a salesperson sees only their own) ----- */
route('GET', '/api/reports', ({ user, query }) => {
  const by = { manufacturer: 'm.name', customer: 'c.name', salesperson: "COALESCE(u.name,'Unassigned')" }[query.by] || 'm.name';
  const w = ["o.status NOT IN ('INCOMPLETE','QUOTE','CANCELLED')"], p = [];
  if (!isAdmin(user)) { w.push('(o.rep_id=? OR c.rep_id=?)'); p.push(user.id, user.id); }
  if (query.from) { w.push('o.order_date>=?'); p.push(query.from); } if (query.to) { w.push('o.order_date<=?'); p.push(query.to); }
  return db.all(`SELECT ${by} name,COUNT(*) orders,SUM(o.subtotal) sales FROM orders o JOIN customers c ON c.id=o.customer_id JOIN manufacturers m ON m.id=o.manufacturer_id LEFT JOIN users u ON u.id=o.rep_id WHERE ${w.join(' AND ')} GROUP BY 1 ORDER BY sales DESC`, ...p).map(r => ({ ...r, sales: money(r.sales) }));
});

/* ----- reading orders, invoices and price lists with Claude: returns a draft, nothing is saved here ----- */
route('POST', '/api/import', async ({ user, body }) => {
  const kind = ['order', 'invoice', 'price'].includes(body.kind) ? body.kind : 'order';
  if (kind !== 'order') needAdmin(user);
  const raw = await L.askClaude(kind, body);
  if (kind === 'price') return { rows: (Array.isArray(raw) ? raw : raw.items || []).map(r => ({ sku: str(r.sku), name: str(r.name), price: L.num(r.price), unit: str(r.unit), upc: str(r.upc), msrp: L.num(r.msrp) })).filter(r => r.sku && r.price != null) };
  let cust = L.matchCustomer(raw.customer);
  if (cust && !canSeeCustomer(user, cust)) cust = null;
  if (kind === 'order') {
    const lines = L.matchLines(raw.lines, cust ? cust.id : 0, null);
    return { customer_id: cust ? cust.id : null, customer_text: str(raw.customer), buyer_name: str(raw.buyer), po: str(raw.poNumber), date: str(raw.date, L.today()), ship_date: str(raw.shipBy), notes: str(raw.notes), lines };
  }
  const mfr = L.matchManufacturer(raw.manufacturer);
  const lineSum = money((raw.lines || []).reduce((s, l) => s + (L.num(l.amount) || 0), 0));
  const order = cust && mfr && raw.poNumber ? db.get("SELECT id,number FROM orders WHERE customer_id=? AND manufacturer_id=? AND po_number=? AND status!='CANCELLED'", cust.id, mfr.id, str(raw.poNumber)) || null : null;
  return { manufacturer_id: mfr ? mfr.id : null, manufacturer_text: str(raw.manufacturer), customer_id: cust ? cust.id : null, customer_text: str(raw.customer), number: str(raw.invoiceNumber), date: str(raw.date, L.today()), po: str(raw.poNumber), amount: L.num(raw.total) != null ? L.num(raw.total) : lineSum, order };
});

/* ---------- http plumbing ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function readBody(req) {
  return new Promise((ok, no) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > 40e6) { no(new HttpError(413, 'File too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!n) return ok({}); try { ok(JSON.parse(Buffer.concat(chunks).toString())); } catch (e) { no(bad('Bad JSON')); } });
    req.on('error', no);
  });
}
const send = (res, code, data) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      const hit = routes.find(([m, re]) => m === req.method && re.test(url.pathname));
      if (!hit) throw notFound();
      const user = sessionUser(req);
      if (!user && !hit[3]) throw new HttpError(401, 'Sign in');
      if (req.method !== 'GET' && req.method !== 'DELETE' && req.headers['content-type'] && !/json/.test(req.headers['content-type'])) throw bad('JSON only');
      const body = req.method === 'POST' ? await readBody(req) : {};
      const out = await hit[2]({ req, res, user, body, params: url.pathname.match(hit[1]).groups || {}, query: Object.fromEntries(url.searchParams) });
      if (req.method !== 'GET') normEach();
      return send(res, 200, out);
    }
    const root = path.join(__dirname, 'public');
    let f = path.normalize(path.join(root, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong on the server.' });
  }
}).listen(PORT, () => console.log(`Orderdesk running at http://localhost:${PORT}`));

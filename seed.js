// Optional demo data so you can click around: `node seed.js`. Safe to skip; delete data/orderdesk.db to start clean.
const db = require('./db');
const crypto = require('crypto');
const pw = 'rep123';
const hash = p => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(p, s, 32).toString('hex'); };
if (db.get('SELECT 1 x FROM manufacturers LIMIT 1')) { console.log('Catalog already has data. Delete data/orderdesk.db to reseed.'); return; }
const lines = {
  'Northline Candle Co.': { code: 'NLC', email: 'orders@northline.example', min: 250, rate: 12, items: [['NC-1001', 'Soy Candle, Cedar & Sage 8oz', 11, 22, 6], ['NC-1002', 'Soy Candle, Fresh Linen 8oz', 11, 22, 6], ['NC-1010', 'Tin Travel Candle 4oz', 6.5, 13, 12], ['NC-1020', 'Wick Trimmer Set', 9.25, 18.5, 3]] },
  'Fieldstone Ceramics': { code: 'FSC', email: 'orders@fieldstone.example', min: 300, rate: 15, items: [['FC-200', 'Stoneware Mug, Speckled', 7.75, 16, 6], ['FC-201', 'Stoneware Mug, Slate', 7.75, 16, 6], ['FC-210', 'Serving Bowl, Large', 18.5, 38, 2], ['FC-220', 'Salt Cellar with Lid', 8, 16, 4]] },
  'Hearth & Twine': { code: 'HTW', email: 'orders@hearthtwine.example', min: 200, rate: 10, items: [['HT-300', 'Linen Tea Towel, Set of 2', 9.5, 19, 6], ['HT-301', 'Waffle Throw Blanket', 27, 54, 2], ['HT-310', 'Woven Market Tote', 14, 28, 4], ['HT-320', 'Beeswax Wrap, 3 Pack', 8.75, 17.5, 6]] },
};
const today = new Date(), d = n => new Date(today.getTime() - n * 864e5).toISOString().slice(0, 10);
db.tx(() => {
  const mid = {}, iid = {};
  for (const [name, m] of Object.entries(lines)) {
    mid[name] = Number(db.run('INSERT INTO manufacturers(name,code,email,min_order,commission_rate) VALUES(?,?,?,?,?)', name, m.code, m.email, m.min, m.rate).lastInsertRowid);
    for (const [sku, n, p, msrp, minq] of m.items) iid[sku] = Number(db.run('INSERT INTO items(manufacturer_id,sku,name,unit,msrp,min_qty,base_price) VALUES(?,?,?,?,?,?,?)', mid[name], sku, n, 'each', msrp, minq, p).lastInsertRowid);
  }
  const dana = Number(db.run('INSERT INTO users(name,email,pass,role) VALUES(?,?,?,?)', 'Dana Reyes', 'dana@example.com', hash(pw), 'rep').lastInsertRowid);
  const marcus = Number(db.run('INSERT INTO users(name,email,pass,role) VALUES(?,?,?,?)', 'Marcus Lee', 'marcus@example.com', hash(pw), 'rep').lastInsertRowid);
  db.run('INSERT INTO commission_rates VALUES(?,?,?)', dana, 0, 6); db.run('INSERT INTO commission_rates VALUES(?,?,?)', dana, mid['Northline Candle Co.'], 7); db.run('INSERT INTO commission_rates VALUES(?,?,?)', marcus, 0, 5);
  const nl = mid['Northline Candle Co.'], premier = Number(db.run("INSERT INTO price_lists(manufacturer_id,name,effective,note) VALUES(?,'Premier',?,'10% under base')", nl, d(20)).lastInsertRowid);
  for (const [sku, , p] of lines['Northline Candle Co.'].items) db.run('INSERT INTO price_list_items VALUES(?,?,?)', premier, iid[sku], Math.round(p * 90) / 100);
  const cust = (name, rep, zip) => Number(db.run('INSERT INTO customers(name,rep_id,zip,terms,contact) VALUES(?,?,?,?,?)', name, rep, zip, 'Net 30', 'Buyer').lastInsertRowid);
  const w = cust('Willow & Oak Gifts', dana, '97201'), mp = cust('Maple Street Mercantile', marcus, '55401'), cs = cust('The Corner Shelf', dana, '30301');
  db.run('INSERT INTO customer_accounts(customer_id,manufacturer_id,account_no,price_list_id,discount_pct,terms) VALUES(?,?,?,?,?,?)', w, nl, 'WO-4410', premier, 0, 'Net 30');
  db.run('INSERT INTO customer_accounts(customer_id,manufacturer_id,account_no,price_list_id,discount_pct,terms) VALUES(?,?,?,?,?,?)', w, mid['Fieldstone Ceramics'], 'WO-77', null, 5, 'Net 45');
  db.run('INSERT INTO customer_prices VALUES(?,?,?)', w, iid['NC-1001'], 9.5);
  // pricing-rule demos: Salon cost = 2x Distributor, volume tiers, order multiples, a Salon account, a redistributor, a deal
  const fs = mid['Fieldstone Ceramics'], ht = mid['Hearth & Twine'];
  db.run('UPDATE manufacturers SET salon_multiple=2, deal_cap_pct=55 WHERE id=?', fs);
  db.run('INSERT INTO price_tiers VALUES(?,?,?)', iid['FC-200'], 24, 7.0); db.run('INSERT INTO price_tiers VALUES(?,?,?)', iid['FC-200'], 48, 6.5);
  db.run('UPDATE items SET qty_multiple=6 WHERE id=?', iid['HT-300']); db.run('UPDATE items SET qty_multiple=12 WHERE id=?', iid['NC-1010']);
  db.run('INSERT INTO customer_accounts(customer_id,manufacturer_id,account_no,price_level,terms) VALUES(?,?,?,?,?)', mp, fs, 'MS-12', 'Salon', 'Net 30');
  db.run('INSERT INTO customer_accounts(customer_id,manufacturer_id,account_no,redistributor,terms,instructions) VALUES(?,?,?,?,?,?)', cs, fs, 'CS-5', 1, 'Net 30', 'Redistributor: excluded from volume discounts');
  db.run('INSERT INTO deals(manufacturer_id,item_id,name,price,min_qty,note) VALUES(?,?,?,?,?,?)', fs, iid['FC-201'], 'Holiday mug deal', 7.0, 6, 'Beats Distributor cost only');
  let n = 0;
  const order = (cu, mf, rep, status, ds, items, extra = {}) => {
    const lns = items.map(([sku, q, p]) => [sku, q, p]); const sub = Math.round(lns.reduce((s, l) => s + l[1] * l[2], 0) * 100) / 100;
    const id = Number(db.run('INSERT INTO orders(number,customer_id,manufacturer_id,rep_id,buyer_name,po_number,order_date,ship_method,terms,status,mfr_status,subtotal,source,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', 'ORD-' + String(++n).padStart(5, '0'), cu, mid[mf], rep, 'Buyer', 'ORD-' + String(n).padStart(5, '0'), d(ds), 'UPS Ground', 'Net 30', status, extra.mfr || '', sub, 'manual', Date.now() - n * 1000).lastInsertRowid);
    for (const [sku, q, p] of lns) { const it = db.get('SELECT * FROM items WHERE id=?', iid[sku]); db.run('INSERT INTO order_lines(order_id,item_id,sku,name,qty,price,price_source) VALUES(?,?,?,?,?,?,?)', id, it.id, it.sku, it.name, q, p, 'Base price'); }
    return { id, sub };
  };
  const o1 = order(w, 'Northline Candle Co.', dana, 'TRANSMITTED', 30, [['NC-1001', 24, 9.5], ['NC-1002', 12, 9.9]], { mfr: 'SHIPPED' });
  order(w, 'Fieldstone Ceramics', dana, 'TRANSMITTED', 30, [['FC-200', 12, 7.36], ['FC-210', 4, 17.58]], { mfr: 'RECEIVED' });
  order(mp, 'Hearth & Twine', marcus, 'OPEN', 8, [['HT-301', 6, 27], ['HT-310', 12, 14]]);
  order(cs, 'Northline Candle Co.', dana, 'INCOMPLETE', 2, [['NC-1010', 24, 6.5]]);
  const k = Number(db.run('INSERT INTO checks(manufacturer_id,number,check_date,amount,created) VALUES(?,?,?,?,?)', nl, '10432', d(5), 40, Date.now()).lastInsertRowid);
  db.run('INSERT INTO invoices(manufacturer_id,customer_id,order_id,rep_id,number,inv_date,amount,check_id,posted_date,agency_rate,agency_commission,rep_rate,rep_commission,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', nl, w, o1.id, dana, 'NL-9001', d(27), o1.sub, k, d(5), 12, Math.round(o1.sub * 12) / 100, 7, Math.round(o1.sub * 7) / 100, Date.now());
  db.run("UPDATE orders SET status='PAID' WHERE id=?", o1.id);
  db.run('INSERT INTO invoices(manufacturer_id,customer_id,rep_id,number,inv_date,amount,created) VALUES(?,?,?,?,?,?,?)', mid['Fieldstone Ceramics'], w, dana, 'FS-3310', d(26), 301.64, Date.now());
});
console.log('Demo data loaded. Salespeople: dana@example.com / marcus@example.com, password ' + pw);

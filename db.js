// Database setup. SQLite via Node's built-in node:sqlite (Node 22.13+), so there is nothing to npm install.
// Model follows MarketTime's sales-agency setup: manufacturers -> items, customers (retailers) with a per-manufacturer
// account, one order per manufacturer, and a commission flow of invoices -> check log -> salesperson pay.
// New columns: add a statement to MIGRATIONS at the bottom (each runs once).
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const file = process.env.DB_FILE || path.join(__dirname, 'data', 'orderdesk.db');
fs.mkdirSync(path.dirname(file), { recursive: true });
const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');

db.exec(`
-- role is 'admin' (agency administrator) or 'rep' (salesperson)
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  pass TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'rep', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS manufacturers(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', min_order REAL NOT NULL DEFAULT 0,
  commission_rate REAL NOT NULL DEFAULT 0,          -- % of invoiced sales the manufacturer pays the agency
  notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY, manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id),
  sku TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', upc TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '', case_pack INTEGER NOT NULL DEFAULT 1, min_qty REAL NOT NULL DEFAULT 1,
  msrp REAL NOT NULL DEFAULT 0, image_url TEXT NOT NULL DEFAULT '', base_price REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, UNIQUE(manufacturer_id, sku));
-- A price list is MarketTime's "price code": a named set of prices for one manufacturer.
CREATE TABLE IF NOT EXISTS price_lists(
  id INTEGER PRIMARY KEY, manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id),
  name TEXT NOT NULL, effective TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS price_list_items(
  list_id INTEGER NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  price REAL NOT NULL, PRIMARY KEY(list_id, item_id));

CREATE TABLE IF NOT EXISTS customers(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', zip TEXT NOT NULL DEFAULT '',
  terms TEXT NOT NULL DEFAULT 'Net 30', rep_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1);
-- the store's setup with each manufacturer: account number, price list, discount, terms
CREATE TABLE IF NOT EXISTS customer_accounts(
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id) ON DELETE CASCADE,
  account_no TEXT NOT NULL DEFAULT '', price_list_id INTEGER REFERENCES price_lists(id) ON DELETE SET NULL,
  discount_pct REAL NOT NULL DEFAULT 0, terms TEXT NOT NULL DEFAULT '', PRIMARY KEY(customer_id, manufacturer_id));
CREATE TABLE IF NOT EXISTS customer_prices(
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  price REAL NOT NULL, PRIMARY KEY(customer_id, item_id));

-- status: INCOMPLETE, OPEN, QUOTE, TRANSMITTED, CANCELLED, CONFIRMED, PAID, REP PAID, COMPLETE
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id), manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id),
  rep_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  buyer_name TEXT NOT NULL DEFAULT '', po_number TEXT NOT NULL DEFAULT '',
  order_date TEXT NOT NULL, ship_date TEXT NOT NULL DEFAULT '', cancel_date TEXT NOT NULL DEFAULT '',
  ship_method TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '', backorder INTEGER NOT NULL DEFAULT 1,
  instructions TEXT NOT NULL DEFAULT '', order_type TEXT NOT NULL DEFAULT 'line', summary_total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'OPEN', mfr_status TEXT NOT NULL DEFAULT '', subtotal REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual', transmitted_at TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS order_lines(
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL, sku TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
  qty REAL NOT NULL, price REAL NOT NULL, price_source TEXT NOT NULL DEFAULT '', manual INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '');

-- commissions: manufacturer invoices -> posted against the commission check -> salesperson pay
CREATE TABLE IF NOT EXISTS checks(
  id INTEGER PRIMARY KEY, manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id),
  number TEXT NOT NULL DEFAULT '', check_date TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invoices(
  id INTEGER PRIMARY KEY, manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id), order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  rep_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  number TEXT NOT NULL DEFAULT '', inv_date TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'manual',
  check_id INTEGER REFERENCES checks(id) ON DELETE SET NULL, posted_date TEXT NOT NULL DEFAULT '',
  agency_rate REAL NOT NULL DEFAULT 0, agency_commission REAL NOT NULL DEFAULT 0,
  rep_rate REAL NOT NULL DEFAULT 0, rep_commission REAL NOT NULL DEFAULT 0, rep_paid_date TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL);
-- salesperson rate, as % of invoiced sales. manufacturer_id 0 is the salesperson's default rate.
CREATE TABLE IF NOT EXISTS commission_rates(
  rep_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, manufacturer_id INTEGER NOT NULL DEFAULT 0,
  rate REAL NOT NULL DEFAULT 0, PRIMARY KEY(rep_id, manufacturer_id));

CREATE INDEX IF NOT EXISTS ix_items_mfr ON items(manufacturer_id);
CREATE INDEX IF NOT EXISTS ix_orders_cust ON orders(customer_id);
CREATE INDEX IF NOT EXISTS ix_orders_rep ON orders(rep_id);
CREATE INDEX IF NOT EXISTS ix_orders_mfr ON orders(manufacturer_id);
CREATE INDEX IF NOT EXISTS ix_lines_order ON order_lines(order_id);
CREATE INDEX IF NOT EXISTS ix_inv_check ON invoices(check_id);
`);

const MIGRATIONS = [
  // 'ALTER TABLE customers ADD COLUMN region TEXT NOT NULL DEFAULT ""',
  // manufacturer profile: parent vendor, freight, UOM, pricing structure, rules, full address
  `ALTER TABLE manufacturers ADD COLUMN parent_vendor TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN freight_min REAL NOT NULL DEFAULT 0;
   ALTER TABLE manufacturers ADD COLUMN freight_note TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN uom TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN pricing_structure TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN rules TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN address TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN city TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN state TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN zip TEXT NOT NULL DEFAULT '';
   ALTER TABLE manufacturers ADD COLUMN website TEXT NOT NULL DEFAULT '';`,
  // several contacts per manufacturer; is_order marks who orders are submitted to
  `CREATE TABLE manufacturer_contacts(id INTEGER PRIMARY KEY, manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id) ON DELETE CASCADE,
     name TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', is_order INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '');
   CREATE INDEX idx_mc_mfr ON manufacturer_contacts(manufacturer_id);
   CREATE TABLE vendor_groups(name TEXT PRIMARY KEY, notes TEXT NOT NULL DEFAULT '');`,
  // pricing rules: Salon cost beside Distributor cost (items.base_price), order multiples, volume tiers, deals, price history
  `ALTER TABLE items ADD COLUMN salon_price REAL NOT NULL DEFAULT 0;
   ALTER TABLE items ADD COLUMN qty_multiple REAL NOT NULL DEFAULT 1;
   ALTER TABLE manufacturers ADD COLUMN salon_multiple REAL NOT NULL DEFAULT 0;
   ALTER TABLE manufacturers ADD COLUMN deal_cap_pct REAL NOT NULL DEFAULT 0;
   ALTER TABLE customer_accounts ADD COLUMN price_level TEXT NOT NULL DEFAULT 'Distributor';
   ALTER TABLE customer_accounts ADD COLUMN redistributor INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE customer_accounts ADD COLUMN volume_floor INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE customer_accounts ADD COLUMN instructions TEXT NOT NULL DEFAULT '';
   ALTER TABLE order_lines ADD COLUMN flag TEXT NOT NULL DEFAULT '';
   CREATE TABLE price_tiers(item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, min_qty REAL NOT NULL, price REAL NOT NULL, PRIMARY KEY(item_id,min_qty));
   CREATE TABLE deals(id INTEGER PRIMARY KEY, manufacturer_id INTEGER NOT NULL REFERENCES manufacturers(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
     name TEXT NOT NULL DEFAULT '', price REAL NOT NULL DEFAULT 0, pct_off_salon REAL NOT NULL DEFAULT 0, min_qty REAL NOT NULL DEFAULT 1, starts TEXT NOT NULL DEFAULT '', ends TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
   CREATE TABLE price_history(id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, kind TEXT NOT NULL, old_price REAL, new_price REAL NOT NULL, changed TEXT NOT NULL, source TEXT NOT NULL DEFAULT '');
   CREATE INDEX idx_ph_item ON price_history(item_id);`,
  // product details from manufacturer price lists, items exempt from account % discounts, and scheduled price changes
  `ALTER TABLE items ADD COLUMN size TEXT NOT NULL DEFAULT '';
   ALTER TABLE items ADD COLUMN pallet_qty REAL NOT NULL DEFAULT 0;
   ALTER TABLE items ADD COLUMN no_discount INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE price_changes(id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, kind TEXT NOT NULL, new_price REAL NOT NULL, effective TEXT NOT NULL, source TEXT NOT NULL DEFAULT '');`,
  // customers: the MarketTime customer ID (to match commission files later), office-only notes, and extra ship-to locations
  `ALTER TABLE customers ADD COLUMN mt_id TEXT NOT NULL DEFAULT '';
   ALTER TABLE customers ADD COLUMN notes TEXT NOT NULL DEFAULT '';
   ALTER TABLE customers ADD COLUMN ship_tos TEXT NOT NULL DEFAULT '';`,
  // a third price: Redistributor cost, used by accounts set to the Redistributor price level
  `ALTER TABLE items ADD COLUMN redistributor_price REAL NOT NULL DEFAULT 0;`,
  // OTC price on items; the Salon price level is now called Wholesale
  `ALTER TABLE items ADD COLUMN otc_price REAL NOT NULL DEFAULT 0;
   UPDATE customer_accounts SET price_level='Wholesale' WHERE price_level='Salon';`,
  // a price code can carry a % discount that every store on it gets automatically
  `ALTER TABLE price_lists ADD COLUMN discount_pct REAL NOT NULL DEFAULT 0;`,
  // a price code can take a second % off the already-discounted price (45% then 20%), and can fix the price list it discounts
  `ALTER TABLE price_lists ADD COLUMN discount2_pct REAL NOT NULL DEFAULT 0;
   ALTER TABLE price_lists ADD COLUMN base_list TEXT NOT NULL DEFAULT '';`,
  // volume price: an item's lower price once the order holds enough cases of the manufacturer's volume items
  `ALTER TABLE items ADD COLUMN volume_price REAL NOT NULL DEFAULT 0;
   ALTER TABLE manufacturers ADD COLUMN volume_cases REAL NOT NULL DEFAULT 0;`,

];
let v = db.prepare('PRAGMA user_version').get().user_version;
while (v < MIGRATIONS.length) { db.exec(MIGRATIONS[v]); v++; db.exec('PRAGMA user_version=' + v); }

const clean = a => a.map(x => (x === undefined ? null : x));
module.exports = {
  all: (sql, ...p) => db.prepare(sql).all(...clean(p)),
  get: (sql, ...p) => db.prepare(sql).get(...clean(p)),
  run: (sql, ...p) => db.prepare(sql).run(...clean(p)),
  tx(fn) {
    db.exec('BEGIN');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
};

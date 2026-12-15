# Orderdesk: a MarketTime-style order system for a sales agency

Web-based order entry for a sales agency / rep group. Built from MarketTime's help docs so the screens and words are familiar (View Orders, New Order, Checkout, Commissions, Check log, Rep pay), meant to be reshaped to your needs. Zero dependencies; needs Node 22.13 or newer.

## Run it
    node server.js            # http://localhost:3000
    SEED_DEMO=1 node server.js   # with demo data (reps dana@example.com / marcus@example.com, password rep123)

First start creates an admin from ADMIN_EMAIL / ADMIN_PASSWORD (defaults admin@example.com / admin123: change them).

## What is in it
- **Manufacturers** with parent vendor, order minimum, freight minimum, order UOM, pricing structure, special rules, full address, several contacts (flag who orders are submitted to; those emails are used when you transmit) and your agency commission %. **Import list** loads a whole Excel/CSV list at once (columns found by heading; optional Contacts and Rules sheets; template download in the dialog).
- **Items** with UPC, MSRP, minimum qty, case pack, image URL.
- **Customers** (retailers) with one account per manufacturer: account number, price list, discount %, terms, plus special per-item prices.
- **Pricing rules** (lib.js, `priceResolver`): every item has a Distributor cost and a Salon cost (or Salon = Distributor x the manufacturer's multiple, e.g. 2 when Distributor is 50% off Salon). Each store account has a price level (Distributor or Salon), optional price list, % discount, a Redistributor flag (no volume pricing) and an "always lowest volume price" flag. Order of precedence: contract price (the store's own item price) > price list or Salon/Distributor cost less discount > volume tier (best tier for the item's TOTAL quantity on the order; duplicate lines merge) > a deal, only if it is lower (deals never stack; a manufacturer's deal cap keeps deals from going too far under Salon cost). Every price shows a "why this price" line (salespeople see it without cost figures), and price changes are kept as price history per item.
- **Quantity rules**: items have a minimum quantity and an order multiple (inner pack / case). Orders under the minimum or between multiples are raised to the next valid quantity automatically, flagged on the line for review, and listed when the order is saved.
- The basket and checkout show units, SKUs and progress toward the order minimum and the freight minimum.
- **Price Lists** and an update wizard: drop an Excel/CSV/PDF/photo, preview Changed / New / Not in file, optionally adjust by %, apply to Distributor costs, Salon costs, a list, or a brand new list. A file with both a Distributor and a Salon price column can update both in one pass.
- **New Order**: pick the store, search or browse all manufacturers (list or grid), basket groups by manufacturer with minimum-met chips, Quick import of item numbers and quantities. **Checkout** has one tab per manufacturer; each becomes its own order.
- **View Orders** with search, manufacturer / salesperson / status / date filters, Unfinished orders, and an actions menu (edit, print, duplicate, transmit, mark sent, cancel, delete). Statuses: INCOMPLETE, OPEN, QUOTE, TRANSMITTED, CANCELLED, CONFIRMED, PAID, REP PAID, COMPLETE, plus a manufacturer status.
- **Import** reads photos of handwritten orders, PDFs, spreadsheets and emails (orders) and manufacturer invoices, using Claude. Needs ANTHROPIC_API_KEY. You review before anything is saved.
- **Commissions** (admin only): summary, invoices posted to checks (rates locked at posting), check log, rep pay. **Reports** by manufacturer, customer, salesperson.
- **Roles**: Agency admin (office) sees everything. Salesperson sees only their stores and orders and never sees commissions, rates, base prices, price lists or invoices.

## Settings (environment variables)
PORT, DB_FILE (default data/orderdesk.db), ADMIN_EMAIL, ADMIN_PASSWORD, ANTHROPIC_API_KEY, ANTHROPIC_MODEL, REP_PRICE_EDIT=1 (let salespeople change prices), SEED_DEMO=1.

## Deploy on Render
render.yaml is included (Blueprint). The free plan has no disk, so data resets on each deploy: fine while building. For real data use a Starter instance with a disk mounted at /var/data and set DB_FILE=/var/data/orderdesk.db.

## Not built yet (MarketTime has these)
Promotions/discount rules, retailer self-service portal, sending orders by real email (Transmit marks the order and opens your email app), PDF download (Print opens the print dialog, choose Save as PDF), barcode scanning, item showcase, order history log.

## Price list imports with product details (GiGi-style files)
Price lists that spread a product across many columns (Item #, Description, Size, UOM, Min. Order, Inner Pack, Case Pack, Pallet Qty, Dealer Cost, Salon Cost) are read automatically and merged into one product line everywhere: `All Purpose Honee (Soft Wax) 14 oz 24/cs`.
- Section rows ("HARD WAX BEADS", "WARMERS * No Line Discount") become the category; "No Line Discount" sections turn off the account % discount for those items.
- "New Dealer/Salon Cost Eff. 08.15.26" columns: applied now if the date has passed, otherwise scheduled and applied automatically on that date.
- The update wizard also saves size, UOM, case pack, inner pack (order multiple), minimum and pallet qty onto the items (checkbox).

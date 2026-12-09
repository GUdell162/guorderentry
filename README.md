# Orderdesk: a MarketTime-style order system for a sales agency

Web-based order entry for a sales agency / rep group. Built from MarketTime's help docs so the screens and words are familiar (View Orders, New Order, Checkout, Commissions, Check log, Rep pay), meant to be reshaped to your needs. Zero dependencies; needs Node 22.13 or newer.

## Run it
    node server.js            # http://localhost:3000
    SEED_DEMO=1 node server.js   # with demo data (reps dana@example.com / marcus@example.com, password rep123)

First start creates an admin from ADMIN_EMAIL / ADMIN_PASSWORD (defaults admin@example.com / admin123: change them).

## What is in it
- **Manufacturers** with order email, order minimum and your agency commission %.
- **Items** with UPC, MSRP, minimum qty, case pack, image URL.
- **Customers** (retailers) with one account per manufacturer: account number, price list, discount %, terms, plus special per-item prices.
- Pricing order: store's own price, then price list (less discount), then base price (less discount).
- **Price Lists** and an update wizard: drop an Excel/CSV/PDF/photo, preview Changed / New / Not in file, optionally adjust by %, apply to base prices, a list, or a brand new list.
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

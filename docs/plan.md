# Restaurant management software plan

For one restaurant with dine-in tables and a takeaway (parcel) counter. Date: 14 December 2026.

[Rotatable 3D demo](https://claude.ai/artifact/6H3ytdkFT6ChaBrpVgpDEE) (private until shared, sample data, with waiters Ravi, Priya and Arjun)

## 1. The idea in one minute

One software links the waiter, kitchen, takeaway counter and billing, so no order is lost, repeated or forgotten.

| Problem today | What the software does |
| --- | --- |
| Paper slips get lost | Sends a digital kitchen ticket (KOT: Kitchen Order Ticket) |
| Kitchen asks "which table?" | Shows table number and time on a kitchen screen (KDS: Kitchen Display System) |
| Parcel customers crowd the counter | Gives a token number and shows when it is ready |
| Delivery orders are retyped | Brings Swiggy and Zomato orders into the same list (integration) |
| Items run out without warning | Reduces stock as dishes sell (inventory) |
| Owner cannot see today's sales | Shows sales and best dishes (reports) |

## 2. Dine-in and KOT

```mermaid
flowchart LR
  A[Waiter takes order] --> B[KOT sent] --> C[Kitchen cooks<br/>KDS] --> D[Chef marks ready] --> E[Food served] --> F[Bill and payment<br/>table free]
```

- Extra dishes create a new KOT for the same table.
- A cancelled item needs a reason.

## 3. Takeaway orders

```mermaid
flowchart LR
  A[Counter or phone order] --> B[Pay and get token] --> C[KOT marked PARCEL] --> D[Cook and pack] --> E[Token shows Ready] --> F[Hand over and close]
```

- Phone orders store name, number and pickup time, and may pay at pickup.
- Unpaid tokens stay highlighted until payment is recorded.

## 4. Screens

| Screen | Used by | Main actions |
| --- | --- | --- |
| Waiter app | Waiter | Choose table, add dishes and notes, send KOT, mark served |
| Kitchen screen | Chef | See tickets with waiting time, mark ready |
| Takeaway counter | Cashier | New parcel order, token status, payment |
| Owner dashboard | Owner | Floor view, sales, stock |

## 5. Floor view and table booking

| Colour | Meaning | Who acts next |
| --- | --- | --- |
| Green | Free | Waiter seats guests |
| Yellow | Cooking | Kitchen |
| Blue | Ready | Waiter serves |
| Red | Bill due | Cashier |

- 3D and 2D views of the same floor, showing which named waiter is taking an order or serving.
- Booking: pick time and guest count, see free tables that fit, block the table for that slot.

## 6. Billing, GST and UPI

- The bill is built from the KOTs already sent. Support split, merge and discounts.
- GST is usually 5% without input tax credit (ITC) for dine-in and takeaway at standalone restaurants ([Tally](https://tallysolutions.com/gst/gst-on-restaurant-services-dine-in-vs-takeaway-vs-delivery-apps/)). Keep the rate a setting and confirm it with an accountant.
- UPI: show a QR code with the exact amount. Mark paid only after the payment company confirms to your server (webhook).
- Record cash and card on the same bill.

## 7. Swiggy and Zomato

- Access needs partner registration and verification ([LimeTray guide](https://limetray.com/blog/zomato-swiggy-api-online-ordering-integrations-guide/)).
- Use a connector company (middleware) or get direct approval. Start with manual entry.
- The platform collects and pays GST on these orders (section 9(5)), so do not add it twice ([Tally](https://tallysolutions.com/gst/gst-on-restaurant-services-dine-in-vs-takeaway-vs-delivery-apps/)).

## 8. Inventory and reports

- Each dish has a recipe list, and each sale reduces stock.
- Low-stock alerts, and one tap to mark a dish sold out.
- Reports: daily sales, best sellers, busy hours, cooking time, cancellations, payment totals.

## 9. Architecture

```mermaid
flowchart TB
  W[Waiter app<br/>phone or tablet] <--> S
  C[Counter and billing<br/>POS] <--> S
  K[Kitchen screen<br/>KDS] <--> S
  O[Owner dashboard] <--> S
  S[Server - backend API<br/>FastAPI + WebSockets] <--> D[(PostgreSQL database)]
  S <--> X[UPI, Swiggy, Zomato]
```

Screens (clients) show and collect information. The server (backend) applies the rules and saves the data.

## 10. Data model

| Table | Holds | Linked to |
| --- | --- | --- |
| staff | name, role (waiter, chef, cashier) | orders |
| tables | number, seats, status | orders, reservations |
| menu_items | name, price, kitchen station, available | order_items, recipes |
| orders | type, token, status, waiter | tables, staff, bills |
| order_items | dish, quantity, notes, status | orders |
| kots | ticket number, time sent | orders, order_items |
| bills and payments | total, GST, method, paid status | orders |
| ingredients and recipes | stock, minimum, quantity per dish | menu_items |
| reservations | name, phone, time, guests | tables |

## 11. Tech stack

| Part | Choice | Why |
| --- | --- | --- |
| Screens (frontend) | React, installable on phones (PWA) | One code base |
| Server (backend) | Python FastAPI | Simple APIs and live updates |
| Database | PostgreSQL | Reliable for orders and money |
| Live updates | WebSockets | Tickets appear without refresh |
| 3D view | three.js | 3D in the browser |

## 12. Offline mode

Orders, KOTs and cash bills should keep working when the internet drops.

- Run the server and database on a computer inside the restaurant, so devices connect over local Wi-Fi (local-first).
- Copy data to the cloud when the internet returns (sync).
- UPI confirmation and delivery app orders still need internet.

## 13. Build phases

1. Menu, tables, staff, waiter order, KOT, kitchen screen, simple bill, local server.
2. Takeaway tokens, UPI, GST bill, day-end report, cloud sync.
3. Table booking, inventory, 2D and 3D floor view.
4. Swiggy and Zomato connection.

## Open questions

- [x] Offline mode needed (planned in section 12)
- [ ] One kitchen screen, or one per station such as tandoor and drinks?
- [ ] Which bill and ticket printers will the outlet use?

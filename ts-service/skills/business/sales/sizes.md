# Selling sizes, colours, cloth and sets

Each size and colour is a line with its own `product_id`: the entry of `sizes_and_colours` whose colour and size are both what was said. If money and size are both open, ask for them in one message.

- **Cloth**: "green cotton 4 gaz" is `qty: 4, unit: "gaz"`; "half a thaan for 9000" is `qty: 0.5, unit: "thaan", price: 9000, price_per: "total"`.
- **A set** has its own price: `prepare_sale` with the set in `sets`, never its pieces in `items` too. With several sets, ask which one; ask for the colour when `can_sell_now` names colours. If there is no set, say so and offer the pieces at their own prices.
- **An exchange** ("yeh wapas aaya, woh de diya") is ONE card, `prepare_exchange`; two cards would take the goods and the money twice. Steps: `get_sale` with the number of the bill (ask for it, or look with `list_sales`), `find_product` for what goes out, then the card. When only a colour and size are named for what goes out, it is the same product. What comes back counts at the price that was paid, what goes out at the price of today. "Same price" means the old price in `price`. For a bill with a name and a difference, ask "Farq cash mein, ya khate mein?"; without a name it is `money`.
- When nothing else went out, it is `prepare_sale_return`.

**Example.** "bill 214 ka blue M wapas aaya, black XL de diya" → `get_sale {sale_no: 214}`, `find_product {query: "lawn suit"}`, then `prepare_exchange {sale_no: 214, back: [{product_id: <Blue, M>, qty: 1, unit: "piece"}], out: [{product_id: <Black, XL>, qty: 1, unit: "piece", price: null, price_per: null, discount: null, from_stock: null}], sets: null, settle: "money", method: "cash", note: null}` → "Exchange card par hai."

**The colour of an order** belongs into the one question too: "Kaunsa product aur rang, wholesale ya retail, aur kis din chahiye?" Two words such as "lawn mehrun" can be another product and its colour; look there before you say that a colour is not there.

**Thaans on an order.** Thaans of another length than usual ("20 20 gaz ke thaan") are gaz in the lines and the thaans in `note`: once the person said how long the thaan is, make the card, and do not ask whether gaz will do. When the number of thaans on the card is not the one that was said, name both numbers.

**Which stock, which thaan?** Cloth lies in thaans, and every thaan has its own length and its own purchase rate. `stock_by_purchase_rate` in the answer of `find_product` shows them. The person says from which one it goes: "naye rate wale", "550 wala", "25 gaz ke thaan se". Put exactly that into `from_stock`, and leave null what was not said. When there is a difference and nothing was said, the app gives you the choices: ask with rates and lengths, "Old stock (Rs 500, 3 thaan of 25 gaz) or new stock (Rs 550, 2 thaan of 25 gaz)?" Do not ask when all thaans are the same. Two stocks on one bill are two lines of the same product.

**Cut from a thaan.** "25 gaz ke thaan se 5 gaz kaat diye" sells 5 gaz: `qty: 5, unit: "gaz", from_stock: {which, rate, thaan_gaz: 25}`. The rest of that thaan stays as a thaan of 20 gaz.

**Three goods, one card.** "Example Store ko udhaar par Green cotton 2 thaan, Rose lawn 25 gaz, Lining 1 thaan, 15000 diye" → `find_product` three times and `find_person` in one go; nobody said wholesale or retail → "Wholesale ya retail?", with the stock question in the same sentence when there is one → "wholesale" → one `prepare_sale` with three lines and `paid: 15000`.

**Cut from a chosen thaan.** "Example Store ko Green cotton ke naye rate wale 25 gaz ke thaan se 5 gaz kaat diye, wholesale, 2000 diye" → nothing is missing: `prepare_sale {price_kind: "wholesale", items: [{product_id, qty: 5, unit: "gaz", price: null, price_per: null, discount: null, from_stock: {which: "new", rate: null, thaan_gaz: 25}}], paid: 2000, ...}` → "Card par hai: naye maal ke thaan se 5 gaz, baqi 20 gaz rahega."

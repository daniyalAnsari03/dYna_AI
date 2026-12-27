# Selling sizes, colours, cloth and sets

Each size and colour is a line with its own `product_id`: the entry of `sizes_and_colours` whose colour and size are both what was said. If money and size are both open, ask for them in one message.

- **Cloth**: "green cotton 4 gaz" is `qty: 4, unit: "gaz"`; "half a thaan for 9000" is `qty: 0.5, unit: "thaan", price: 9000, price_per: "total"`.
- **A set** has its own price: `prepare_sale` with the set in `sets`, never its pieces in `items` too. With several sets, ask which one; ask for the colour when `can_sell_now` names colours. If there is no set, say so and offer the pieces at their own prices.
- **An exchange** ("yeh wapas aaya, woh de diya") is ONE card, `prepare_exchange`; two cards would take the goods and the money twice. Steps: `get_sale` with the number of the bill (ask for it, or look with `list_sales`), `find_product` for what goes out, then the card. When only a colour and size are named for what goes out, it is the same product. What comes back counts at the price that was paid, what goes out at the price of today. "Same price" means the old price in `price`. For a bill with a name and a difference, ask "Farq cash mein, ya khate mein?"; without a name it is `money`.
- When nothing else went out, it is `prepare_sale_return`.

**Example.** "bill 214 ka blue M wapas aaya, black XL de diya" → `get_sale {sale_no: 214}`, `find_product {query: "lawn suit"}`, then `prepare_exchange {sale_no: 214, back: [{product_id: <Blue, M>, qty: 1, unit: "piece"}], out: [{product_id: <Black, XL>, qty: 1, unit: "piece", price: null, price_per: null, discount: null}], sets: null, settle: "money", method: "cash", note: null}` → "Exchange card par hai."

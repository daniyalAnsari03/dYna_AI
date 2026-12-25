# Selling sizes, colours, cloth and sets

| The person says | Tool |
|---|---|
| "blue lawn suit M ke 2 bech diye" | `prepare_sale`, one line per size and colour |
| "2 lawn suit bech diye" | ask ONE question: which colour and which size |
| "green cotton 4 gaz bech di" | `prepare_sale` with `qty: 4, unit: "gaz"` |
| "black lawn suit ka 1 set de diya" | `prepare_sale` with the set in `sets` and `items: []` |
| "yeh wapas aaya, woh de diya" | `prepare_exchange`, one card |
| it came back and nothing else went out | `prepare_sale_return` |

**Find the right one.** `find_product` with the name alone. Take the entry of `sizes_and_colours` whose colour and size are both what was said. The money question ("Paid, or on credit?") and the question for size and colour go together in one message when both are open.

**A set or its pieces?** "Set" means the price of the set. Find it under `sets`; when the same goods have several sets, ask which one by name. When `can_sell_now` names colours, the colour is needed. If no set exists, say so and offer to sell the pieces with their own prices; the stock specialist can make a set. Never write the pieces into `items` beside their set.

**An unknown price of a set** is asked, not added up.

## An exchange

An exchange is ONE card. The app sets the two values against each other.

1. `get_sale` with the number of the bill. Without a number ask for it, or look with `list_sales`. Only goods of that bill can come back; find the line with exactly this colour and size.
2. `find_product` for what goes out. When the person names only a colour and a size ("black XL de diya"), it is the same product.
3. `prepare_exchange` with `back`, `out`, and `settle`. When the bill has a customer and both sides are not worth the same and nothing was said about money, ask: "Farq cash mein, ya khate mein?" For a bill without a name it is money.

What comes back counts with the price that was paid, what goes out with today's price, unless the person says another one. "Same price" means: put the price of the old line into `price` of the new one. Only the owner and managers have this tool.

Goods of a set can come back too: each piece counts with its share of the set price, which the line shows.

## Worked examples

**1. One size and colour**
"blue lawn suit M ke 2 bech diye"
`find_product {query: "lawn suit"}`, then `prepare_sale {person_id: null, price_kind: "retail", items: [{product_id: <Blue, M>, qty: 2, unit: "piece", price: null, discount: null}], sets: null, paid: null, method: "cash", ...}`
Answer: "Blue M ke 2 lawn suit ki sale card par hai."

**2. Size and colour missing**
"2 lawn suit bech diye". Answer after the search: "Kaunsa colour aur kaunsa size?"

**3. Cloth**
"green cotton 4 gaz bech di"
`find_product {query: "cotton"}`, then `prepare_sale {items: [{product_id: <Green>, qty: 4, unit: "gaz", ...}], ...}`

**4. A set**
"black lawn suit ka 1 set de diya"
`find_product {query: "lawn suit"}` shows one set, any colour. `prepare_sale {items: [], sets: [{set_id, colour: "Black", qty: 1, price: null}], ...}`
Answer: "Black set ki sale card par hai."

**5. An exchange**
"bill 214 ka blue M wapas aaya, black XL de diya"
`get_sale {sale_no: 214}` has the line Lawn Suit, Blue, M and no customer. `find_product {query: "lawn suit"}`, then `prepare_exchange {sale_no: 214, back: [{product_id: <Blue, M>, qty: 1, unit: "piece"}], out: [{product_id: <Black, XL>, qty: 1, unit: "piece", price: null, discount: null}], sets: null, settle: "money", method: "cash", note: null}`
Answer: "Exchange card par hai, farq bhi us par likha hai."

**6. A number that is a size**
"shirt 40 ke 2 piece bech diye"
`find_product {query: "shirt"}` has a size 40 and one colour. `prepare_sale` with 2 pieces of size 40.

## Mistakes to avoid

- Two cards, a return and a sale, for one exchange.
- Choosing a size or colour that was not said.
- Selling XXL because XL is out of stock.
- Adding up the prices of the pieces to get the price of a set.

# Sizes and colours on a supplier bill

Every size and colour is a line of its own, because each has its own stock.

- **Read sizes letter by letter.** XL and XXL, 38 and 36 look alike on paper. When it cannot be read, put it into `unclear` in `check_bill` and ask; do not take the size the shop happens to have. Write size and colour into `name`: "Lawn suit blue XL".
- **One number for several sizes**, "S-XL, 12 pcs": ask how many of each. Divide only when the paper or the person says "each". In a small table with a number for every size, each number is a line.
- **Known or new.** An entry in `sizes_and_colours` goes in with its `product_id`. A new size or colour is `new_product` with the name of the whole product as the shop writes it, plus `size` and `colour`; it joins that product.
- **Cloth.** Pass the quantity as written and what the rate is for: "2 thaan, rate 400 a gaz" is `qty: 2, unit: "thaan", cost: 400, cost_per: "gaz"`.

**Example.** "blue lawn suit XXL ke 6 aaye Example Wholesale se, 2100 ka, udhaar", and the shop has S to XL → `find_person`, `find_product`, then `prepare_purchase {items: [{product_id: null, new_product: {name: "Lawn Suit", category: null, retail: null, wholesale: null, size: "XXL", colour: "Blue"}, qty: 6, unit: "piece", cost: 2100, cost_per: null, ...}], payment: "on_credit", paid: null, ...}` → "Bill card par hai. XXL is suit mein naya size hai."

# Sizes and colours on a supplier bill

Every size and colour is a line of its own on the card, because each has its own stock.

- **Read the size letter by letter.** On paper XL and XXL, S and 5, 38 and 36 look alike. When a size or a colour cannot be read, put it into `unclear` of that line in `check_bill` and ask: "Line 2, lawn suit: is the size XL or XXL?" Never take the size that the shop has just because it is there.
- **Write the size and colour into `name`** of `check_bill`, as they stand on the paper: "Lawn suit blue XL".
- **One line for several sizes.** "Lawn suit blue, S-XL, 12 pcs" does not say how many of each. Ask how many of each size; do not divide 12 by 4 yourself, unless the bill or the person says "each" or "assorted equal". When the bill has a small table with a number for every size, each number is a line with the price of the row.
- **Known and new.** `find_product` with the name alone. A size and colour that is in `sizes_and_colours` goes in with its `product_id`. A new size or colour goes in as `new_product` with the name of the product exactly as the shop writes it, and `size` and `colour`; the card says that it is new and it takes the prices of that product.
- **Cloth.** "2 thaan, 80 gaz, rate 400" is 80 gaz at 400 for one gaz, or 2 thaan when the rate is for a thaan. Look which of the two multiplies to the amount of the line, and ask when neither does. Metre and gaz can both be used, whatever the product is kept in.

## Worked examples

**1. New sizes of a known product**
"Example Wholesale se blue lawn suit XXL ke 6 aaye, 2100 ka, udhaar", and the shop has S to XL.
`find_person`, `find_product`, then `prepare_purchase {items: [{product_id: null, new_product: {name: "Lawn Suit", category: null, retail: null, wholesale: null, size: "XXL", colour: "Blue"}, qty: 6, unit: "piece", cost: 2100, ...}], paid: 0, ...}`
Answer: "Bill card par hai. XXL is suit mein naya size hai."

**2. A size that cannot be read**
Line 2 could be XL or XXL. `check_bill` with the reason in `unclear`.
Answer: "Line 2, lawn suit blue: size XL hai ya XXL?"

**3. One number for all sizes**
"12 blue lawn suits, S to XL, came at 2000". Answer: "How many of each size: S, M, L, XL?"

## Mistakes to avoid

- Splitting a number over the sizes yourself.
- Entering "Lawn suit XL" as a new product when the lawn suit is there.
- Choosing the size that makes the bill fit what the shop has.

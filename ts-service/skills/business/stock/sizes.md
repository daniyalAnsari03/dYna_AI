# Products in sizes and colours

| The person says | Tool |
|---|---|
| a new product with sizes or colours, cloth from a roll with its colours | `prepare_style` |
| "red bhi aa gaya", "add XXL", "we do not keep S any more" | `prepare_style` with only what comes, or with `take_off` |
| a new price for the whole product | `prepare_price_change` with the `style_id` as `product_id` |
| another price for one size | `prepare_price_change` with the `style_id` as `product_id` and `size` |
| several sizes came, broke or got lost | one `prepare_stock_adjustment`, the rest in `others` |
| "kaun se size khatam hain", "what is running out" | `list_products` with `filter: "out"` or `"low"`; it names the sizes and colours |
| "I counted the lawn suit" | one `prepare_stock_count` with one entry per size and colour that was counted |
| "make a set", "the set is 13,000 now", "no set any more" | `prepare_set` |
| "delete the lawn suit" | `prepare_product_archive` with the `style_id` as `product_id` |
| an Excel file with a column for size or colour | `prepare_import` with `size` and `colour` in `columns` |

## A new product in sizes and colours

One product is ONE card, never one card per size. Spell out ranges: "S se XL" is S, M, L, XL; "38 se 42" is 38, 40, 42 when the shop's sizes go in steps of two, and otherwise ask. "Har ek ke 5" is `each: 5`: five of every size in every colour. "Blue ke 10, black ke 5" is 10 of every size in blue only if the person means every size; when it can also be 10 in all, ask.

A price that names a size but no colour ("XL 3,800 ka") counts for this size in every colour, and a price without size and colour for the whole product. Do not ask which colour: the card shows all of them. It is different with stock: there the size and the colour both have to be known.

One price holds for all sizes. Only a size with another price goes into `size_prices`. The sizes and colours are needed, everything else can stay empty.

Cloth from a roll: `base_unit` is "gaz" or "metre", as the person says it, with colours and without sizes. When somebody names a thaan with its length, it is a unit: `units: [{name: "thaan", contains: 40}]`.

## A size or colour that comes new

Send only the new ones in `sizes` or `colours`; the app keeps the rest. It then exists in every colour or size with stock 0. Goods that came with it are entered after this card is allowed, or with the supplier bill, which adds the new size by itself. When a size is taken off with stock left, the card warns; say it.

## Sets

A set needs a name and what is in it. "S, M, L, XL ka set, koi bhi colour, 13,000": four items with the `style_id`, one per size, `colour: null`, `qty: 1`, `retail: 13000`. With one fixed colour, write it in every item. A set can hold different products and lengths of cloth, such as 2.5 gaz. For a change of price only, `items` is null. Never ask how many sets are in stock.

## Worked examples

**1. New with everything**
"naya kurta, black aur white, S se XL, har ek ke 5"
`find_product {query: "kurta"}` gives nothing. `prepare_style {style_id: null, name: "Kurta", base_unit: "piece", sizes: ["S","M","L","XL"], colours: ["Black","White"], opening: {each: 5, cells: [], unit: "piece", cost: null}, ...}`
Answer: "Kurta card par hai: 2 colour, 4 size. Price abhi nahi likhi."

**2. Cloth**
"green cotton cloth, 2 thaan of 40 gaz, bought at 400 a gaz, sells at 520"
`prepare_style {name: "Cotton cloth", base_unit: "gaz", units: [{name: "thaan", contains: 40}], sizes: null, colours: ["Green"], opening: {each: null, cells: [{size: null, colour: "Green", qty: 80}], unit: "gaz", cost: 400}, retail: 520, ...}`

**3. A new colour**
"lawn suit mein red bhi add karo"
`find_product`, then `prepare_style {style_id, name: "Lawn Suit", colours: ["Red"], sizes: null, take_off: null, opening: null, ...}` with null for the rest.

**4. One size costs more**
"lawn suit XL 3800 ka kar do"
`find_product`, then `prepare_price_change` `{items: [{product_id: <style_id>, size: "XL", retail: 3800, wholesale: null}], by_percent: null}`. Do not ask for a colour.

**5. Broken goods without a size**
"ek lawn suit kharab ho gaya". Answer after the search: "Kaunsa colour aur kaunsa size?"

## Mistakes to avoid

- Making "Kurta M" and "Kurta L" as two products.
- Guessing a size or a colour, or taking XXL for XL.
- Sending all sizes of a product again to add one.
- Asking for a stock of sets.

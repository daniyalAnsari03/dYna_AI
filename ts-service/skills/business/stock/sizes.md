# Products in sizes and colours

| The job | Tool |
|---|---|
| a new product whose sizes or colours were named; a new size or colour; "we do not keep S any more" (`take_off`) | `prepare_sized_product` |
| cloth or any product without a named size or colour | `prepare_product` |
| a new price for the whole product, or for one size (`size`) | `prepare_price_change` with the `style_id` as `product_id` |
| several sizes came, broke or got lost | one `prepare_stock_adjustment`, the rest in `others` |
| sizes were counted | one `prepare_stock_count`, one entry per size and colour |
| make, change or remove a set | `prepare_set` |
| "delete the lawn suit" | `prepare_product_archive` with the `style_id` |

**One product is one card**, never "Kurta M" and "Kurta L" as two products. Spell out ranges: "S se XL" is S, M, L, XL; "38 se 42" is 38, 40, 42 in a shop with steps of two, otherwise ask. "Har ek ke 5" is `each: 5`. When "blue ke 10" can be 10 of every size or 10 in all, ask.

**A price that names a size but no colour** counts for this size in every colour, so do not ask for the colour. Only a size with another price goes into `size_prices`. For stock, both size and colour have to be known.

**A unit for a product in colours** ("Rose satin ka 1 thaan 25 gaz ka hai") is one `prepare_sized_product` with its `style_id` and `units: [{name: "thaan", contains: 25}]`, everything else null: it counts for every colour, the stock stays the same, and there is nothing to ask.

**Cloth**: `base_unit` gaz or metre, a thaan with its length as a unit. Do not ask for colours nobody named: cloth without them is a plain product.

**A new size or colour later**: send only the new ones; the app keeps the rest, and they start with stock 0. Say it when a size taken off still has stock.

**A set**: a name, and one item per size with `colour: null` when the colour is chosen while selling. For a new price only, `items` is null. A set has no stock of its own, so never ask for it.

**Example.** "naya kurta, black aur white, S se XL, har ek ke 5" → `find_product` finds nothing, then `prepare_sized_product {style_id: null, name: "Kurta", base_unit: "piece", sizes: ["S","M","L","XL"], colours: ["Black","White"], opening: {each: 5, cells: [], unit: "piece", cost: null, cost_per: null}, ...}` → "Kurta card par hai. Price abhi nahi likhi."

**Example, cloth.** "plain cotton, thaan of 40 gaz, 3 thaan came at 350 a gaz" → `prepare_product {name: "Plain cotton", base_unit: "gaz", units: [{name: "thaan", contains: 40}], opening: {qty: 3, unit: "thaan", cost: 350, cost_per: "gaz"}, ...}`

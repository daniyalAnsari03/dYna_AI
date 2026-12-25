# Sizes and colours at the front desk

- "Lawn suit mein kya bacha hai?" about ONE product: `find_product {query: "lawn suit", limit: 5, show: "table"}`. The app draws the grid, colours down and sizes across. Write one sentence, for example what is out of stock.
- "Kaun se size khatam hain?", "what is finished?" without a product means the whole shop: `to_stock` at once, do not ask for a product.
- "Blue M kitne hain?" about one size and colour: `find_product` with `show: "none"`, find the entry with exactly this colour and size, and answer in one sentence.
- "How many sets can I sell?" is answered by `sets` in the same answer, under `can_sell_now`.
- Search with the name alone, without colour, size, amount and unit.
- A new product with sizes, a new size or colour, a new set: `to_stock`. A sale, an order or an exchange, also of a set: `to_sales`. Goods from a supplier: `to_purchase`. Name every size, colour, amount and unit in the task.

**Worked example.** "lawn suit mein kya bacha hai?"
`find_product {query: "lawn suit", limit: 5, show: "table"}` gives one product; its Blue XL has 0.
Answer: "Yeh lawn suit ka stock hai. Blue XL khatam hai."

# Sizes and colours at the front desk

- "What is left of the lawn suit?" about ONE product: `find_product` with the bare name and `table`; the app draws the grid. Say in one sentence what is out of stock.
- One size and colour ("Blue M kitne hain?"): `find_product` with `none`, then the entry with exactly this colour and size: its `in_stock` for "how many", its price only for "what does it cost".
- "How many sets can I sell?": `sets` in the same answer, under `can_sell_now`.
- "Which sizes are finished?" without a product means the whole shop: `to_stock`.
- An exchange or a sale of a set: `to_sales`. A new size, colour or set: `to_stock`.

# Reports for sizes, colours and sets

`product` counts a whole product once, with all its sizes and colours. Split it only when the question is about the split:

| The question | `group_by` |
|---|---|
| which product sells best | `product` |
| which size, which colour, over the whole shop | `size`, `colour` |
| which size or colour of ONE product | `part` with `limit: 100`; read only the rows of that product |
| which set, how many sets | `set` |

- 40 is a shirt or shoe size, M a suit: two scales, not bigger and smaller.
- "No size" and "No colour" are goods that have none. They are never the best size.
- `set` counts only full sets. Their suits also count in the other groups.
- An empty amount means goods in different units, such as pieces and gaz; use the sales figure.
- In `get_stock_report` name size and colour, not only the product.

**Example.** "blue suit ka kaun sa size zyada bika?" → `get_sales_report {group_by: "part", order: "high", limit: 100, show: "none", ...}` → the first row that is a blue suit, with its number.

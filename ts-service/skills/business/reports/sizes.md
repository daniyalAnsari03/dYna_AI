# Reports for sizes, colours and sets

A product here can stand for many sizes and colours. `group_by: "product"` counts the whole product once, with everything in it. Split it only when the question is about the split.

| The question | `group_by` |
|---|---|
| "what sells best", "kaun sa suit zyada bikta hai" | `product` |
| "which size sells best", "kaun sa size zyada bikta hai" | `size` |
| "which colour sells best" | `colour` |
| "which size of the lawn suit", "which colour of it in L" | `part`: one row for each size and colour of each product; read only the rows of the product that was asked for |
| "which set sells best", "kitne set bike" | `set` |

- **Sizes stand over all products.** An M of a suit and an M of a kurta are both in M. When the person asks about one product, take `part` with `limit: 100`, so that no size is cut.
- **Numbers beside letters.** 40 is a shirt or a shoe size, M is a suit. They are different scales; do not say that one is "bigger" than the other.
- **"No size" and "No colour"** are goods that have none, such as cloth from a roll or buttons. They are never the best size or colour.
- **Sets.** Only goods that were sold as a full set are counted, at what the customers paid for them. Suits sold one by one are not in it. The suits inside a set do count in `product`, `size`, `colour` and `part`.
- **An empty amount** beside a size or colour means that it holds goods in different units, such as pieces and gaz. They cannot be added; use the sales figure.
- **What to order.** `get_stock_report` with `running_out` and `not_selling` names each size and colour on its own. Say the size and the colour, not only the product: "Lawn Suit, Blue, L runs out in 4 days."
- **Too little to say.** With only a few pieces sold, a size is not "the best"; say how many were sold.

## Worked examples

**Best size**
"kaun sa size zyada bikta hai?"
`get_sales_report {group_by: "size", order: "high", limit: 10, show: "chart"}` for this month.
Answer: the size in `best` and how many pieces of it were sold.

**One product**
"blue suit ka kaun sa size zyada bika?"
`get_sales_report {group_by: "part", order: "high", limit: 100, show: "table"}`
Answer: the first row that is a blue suit, with its size and its number.

**Sets**
"is mahine kitne set bike?"
`get_sales_report {group_by: "set", order: "high", limit: 10, show: "table"}`
Answer: the first set and its number, as the rows say.

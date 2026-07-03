# Notes — MoldQuote Engine Implementation

## Reverse-engineered formulas

### Material cost
- Each part bears its share of the shot weight (including runner): `part_weight_share = shot_g / cav`
- Material = `(resin_g * resin_lb + colorant_g * color_lb) / 454` where colorant is a percentage add-on of the part weight share, not a replacement for resin
- Colorant weight = `part_weight_share * color_pct / 100` (added on top, not subtracted from resin)

### Insert cost
- `insert = insert_price + insert_freight / (order_qty * inserts_per_part)`
- The freight amortizes across the total number of inserts in the run, not across order_qty alone
- `insert_price` appears to be the per-part insert cost (not per-insert)

### Freight amortization
- Purge freight (resin cost): one-time, spread over `order_qty`
- Setup labor: one-time, spread over `order_qty`
- Insert freight: one-time, spread across `order_qty * inserts_per_part`
- Outside freight: one-time, spread across `outside_min_qty`

### sellPrice
- `price = total * (1 + scrap_pct/100) * (1 + markup_pct/100)`
- Confirmed: scrap is applied first, then markup, as successive multipliers

## Assumptions
- No rounding in any intermediate value; only display rounding in the UI
- Insert price field represents per-part cost (not per-insert) despite type comment saying "per insert"
- `cav === 0` guard mirrors the source sheet's `IF(cav=0, 0, ...)` pattern

## What I'd add with more time
- More thorough edge-case testing around zero/negative optional fields
- Property-based testing to verify invariants (e.g., total always equals sum of components)
- A batch calculator that processes multiple parts/quotes in one call
- Extract the `454`, `3600`, and unit conversion constants into a named constants module

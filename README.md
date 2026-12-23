# shopify-wasm-function-starter

Shopify Delivery Customization Function starter pairing `src/run.graphql` with a zero-dependency JavaScript rule evaluator (`src/evaluator.js`) built for the `purchase.delivery-customization.run` target.

## Supported Rules

- **Hide**: Block specific carriers for PO Boxes (`P.O. Box`, `APO`, `FPO`, `DPO`), restricted product tags (such as hazmat or cold-chain), cart weight thresholds, or destination country/province filters.
- **Rename**: Replace or append suffixes (such as signature-required notices) based on cart subtotal or product type.
- **Move**: Reorder priority delivery options to a target rank (`0` for top placement).
- **Conflict Resolution**: `hide` takes precedence over `rename` and `move` for the same delivery option handle. Malformed or empty metafield configs degrade cleanly to `{ operations: [] }`.

## Usage

```bash
npm test
```

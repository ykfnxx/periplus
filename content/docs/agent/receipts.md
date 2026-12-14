# Receipts & OCR (Agent Specification)

## OCR Service & Constraints
- Backing service: local PaddleOCR (`PERIPLUS_OCR_URL`, default `http://127.0.0.1:8106/ocr`, timeout `PERIPLUS_OCR_TIMEOUT_MS` default `60000` ms). Receipt images are read on the server via OpenDAL and never forwarded to hosted LLM vision APIs.
- Accepted formats for OCR: `image/jpeg`, `image/png`, `image/webp`, max **20 MiB**.
- Browser endpoint: `POST /api/receipts/extract` (user session).
- MCP tool: `periplus_extract_receipt({ journeyId, assetId })` (scope `journey:read`). Accepts assets already linked to `journeyId` OR uploads staged by the current API key.
- OCR returns candidate `fields` and recognized `lines` ONLY; it NEVER saves a receipt to the database.

## Receipt Data Contract
- Limit: max 20 receipts per event.
- `receipt` object for `periplus_add_receipt`:
  - `assetId`: required uploaded image ID
  - `merchant`: string or `null`
  - `date`: `YYYY-MM-DD` or `null`
  - `total`: decimal string (e.g. `"48.50"`) or `null`
  - `currency`: 3 uppercase ISO letters (e.g. `"CNY"`, `"USD"`, `"SGD"`, `"JPY"`) or `null`
  - `items`: array of `{ name, quantity?, amount? }` (amounts are decimal strings)
- Failure codes `OCR_UNAVAILABLE` and `OCR_FAILED` do not prevent calling `periplus_add_receipt` with manually confirmed fields.

## Mutation & Visibility Rules
- Always confirm extracted fields with the user before calling `periplus_add_receipt`.
- `periplus_update_receipt` takes `{ journeyId, eventId, receiptId, fields, expectedRevision, idempotencyKey }` (`fields` omits `assetId`).
- `periplus_remove_receipt` detaches the receipt from the event without deleting the underlying image asset.
- Collaborators (`MEMBER`) may edit or remove ONLY receipts they authored (`source.userId === context.userId`).
- Receipt original images are NEVER exposed on public read-only share pages or map encounters. Share pages expose expense totals only when the owner enables `includeCosts`.

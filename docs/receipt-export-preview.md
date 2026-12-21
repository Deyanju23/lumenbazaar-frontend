# Transaction export preview and integrity checksums

The transactions page shows exactly what a receipt export contains before download.

## Export preview

- Users choose export columns from an allowlist. Required columns stay enabled, and sensitive fields such as payment hashes, signatures, authorization headers, and wallets stay disabled.
- A timezone selector updates the timestamp example and the exported timestamp fields.
- The preview lists column order, row count, and redaction information for empty and large result sets.
- Only non-sensitive display preferences (columns and timezone) are stored in local storage.

## Integrity checksums

- The page shows the algorithm (`SHA-256`) and digest for the exact JSON and CSV bytes that download.
- Users can copy each digest before download.
- Local verification guidance uses `sha256sum` (or `certutil -hashfile` on Windows); the bundle is never uploaded.
- Equivalent exports with the same timestamp and options produce the same digest, and changing any exported field changes the digest.

## Code

- `src/services/payments.ts`: export options, preview, checksum, and canonical sanitized bytes
- `src/lib/checksum.ts`: synchronous SHA-256 implementation
- `src/services/ui-state.ts`: local display preferences
- `src/components/transactions/transaction-dashboard.tsx`: preview and checksum UI

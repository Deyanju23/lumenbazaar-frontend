# MCP schema explorer and invocation history

`/playground` renders `McpToolInspector`, which loads tool metadata from the live
`/v1/capabilities` response outside demo mode and fails closed when metadata is unavailable.

- Schema fields are flattened safely with paths, required flags, enum values, and unsupported
  constructs marked instead of guessed.
- Search matches tool names and schema properties while keeping parent context paths.
- Local examples are generated from the schema without invoking a tool.
- Invocation history is stored in `localStorage` under
  `lumenbazaar.mcp.invocation-history.v1`, bounded to 20 entries, and redacted with
  `redactSensitivePaymentData` before persistence. Authorization headers, tokens, signatures,
  secrets, payment payloads, and wallet identifiers are removed.
- Users can clear history or reopen a read-only redacted preview. Reopening never invokes a tool.

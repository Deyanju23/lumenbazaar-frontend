# Facilitator capability matrix

The operators dashboard compares configured facilitators across networks, assets, settlement
schemes, finality, and limits.

- Capability claims keep their source label and observation time. Missing data is shown as
  unavailable, never as unsupported.
- Observations older than five minutes are marked stale.
- Selected facilitator ids are stored in the `facilitators` URL query so the comparison can be
  shared and restored.
- Demo mode uses synthetic facilitator responses; live mode normalizes the configured backend
  response and fails closed when data is unavailable.

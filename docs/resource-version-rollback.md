# Resource version rollback

The seller resources page exposes version rollback for owned resources.

- Historical versions are listed with eligibility markers. The current version is never eligible.
- Selecting an eligible target shows a field-level diff against the current version.
- Rollback requires explicit confirmation of the exact target version.
- The list is refreshed from the catalog after a successful result. Failures leave the current view
  unchanged.
- Live modes fail closed with `UNSUPPORTED_CAPABILITY` until the backend exposes a rollback
  endpoint. Demo mode uses an in-session version store and synthetic historical versions.

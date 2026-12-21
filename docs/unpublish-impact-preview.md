# Unpublish impact preview

Before a seller disables discovery for a resource, the seller resource list requests a read-only impact summary.

## Behavior

- Opening the preview calls `GET /v1/resources/{resourceId}/unpublish-impact` and never mutates the resource.
- The preview shows active status, recent paid activity, webhook delivery, and discovery consequences.
- Unknown categories or statuses returned by the backend stay visible as **Unknown**.
- If the resource changes after the preview loads, the preview is marked stale and confirmation stays disabled until **Refresh preview** loads a fresh summary.
- If the backend is unavailable or returns an invalid summary, confirmation is disabled (fail closed).

## Code

- `src/services/seller-dashboard.ts`: `loadResourceUnpublishImpact`
- `src/services/api/client.ts`: `getResourceUnpublishImpact`
- `src/services/api/schemas.ts`: `resourceUnpublishImpactSchema`
- `src/components/seller/seller-resource-list.tsx`: preview UI and stale-preview guard

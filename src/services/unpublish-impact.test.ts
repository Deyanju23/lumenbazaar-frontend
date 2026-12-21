import { describe, expect, it, vi } from "vitest";

import { demoResources } from "@/fixtures/lumenbazaar";

import { loadResourceUnpublishImpact } from "./seller-dashboard";

function impactPayload(overrides: Record<string, unknown> = {}) {
  return {
    activeStatus: { status: "affected", summary: "Resource is active." },
    discovery: { status: "affected", summary: "Listing will be removed." },
    observedAt: "2026-12-21T10:00:00.000Z",
    recentPaidActivity: { count: 2, status: "none", summary: "No recent activity." },
    resourceId: "resource_weather_lagos",
    resourceStatus: "active",
    resourceUpdatedAt: demoResources[0]!.updatedAt,
    webhook: { status: "unknown" },
    ...overrides
  };
}

describe("loadResourceUnpublishImpact", () => {
  it("returns active and idle demo summaries without mutating state", async () => {
    const active = await loadResourceUnpublishImpact("resource_weather_lagos", {
      mode: "demo",
      resource: demoResources[0]!
    });
    expect(active.status).toBe("available");
    if (active.status !== "available") throw new Error("Expected available demo impact");
    const activeStatus = active.summary.categories.find((item) => item.key === "activeStatus");
    expect(activeStatus?.status).toBe("affected");

    const idle = await loadResourceUnpublishImpact("resource_idle", {
      mode: "demo",
      resource: { ...demoResources[0]!, id: "resource_idle", status: "draft" }
    });
    expect(idle.status).toBe("available");
    if (idle.status !== "available") throw new Error("Expected available idle impact");
    expect(idle.summary.categories.every((item) => item.status === "none")).toBe(true);
  });

  it("requests the read-only backend summary and keeps unknown categories visible", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify(
            impactPayload({
              futureCategory: { status: "affected", summary: "SHOULD_NOT_BE_ECHOED" }
            })
          ),
          { status: 200 }
        )
    );

    const result = await loadResourceUnpublishImpact("resource_weather_lagos", {
      baseUrl: "https://api.example.test/",
      fetchImpl,
      mode: "local"
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.example.test/v1/resources/resource_weather_lagos/unpublish-impact",
      expect.objectContaining({ cache: "no-store", credentials: "include", method: "GET" })
    );
    expect(result.status).toBe("available");
    if (result.status !== "available") throw new Error("Expected available live impact");

    expect(result.summary.unknownCategoryKeys).toEqual(["futureCategory"]);
    const unknown = result.summary.categories.find((item) => item.key === "futureCategory");
    expect(unknown?.status).toBe("unknown");
    expect(JSON.stringify(result)).not.toContain("SHOULD_NOT_BE_ECHOED");

    const webhook = result.summary.categories.find((item) => item.key === "webhook");
    expect(webhook?.status).toBe("unknown");
  });

  it("fails closed when the backend is unavailable or returns an invalid summary", async () => {
    const unavailable = await loadResourceUnpublishImpact("resource_weather_lagos", {
      baseUrl: "https://api.example.test",
      fetchImpl: vi.fn(async () => new Response("server error", { status: 503 })),
      mode: "local"
    });
    expect(unavailable).toEqual({ status: "unavailable" });

    const mismatched = await loadResourceUnpublishImpact("resource_weather_lagos", {
      baseUrl: "https://api.example.test",
      fetchImpl: vi.fn(
        async () =>
          new Response(JSON.stringify(impactPayload({ resourceId: "other_resource" })), {
            status: 200
          })
      ),
      mode: "local"
    });
    expect(mismatched).toEqual({ status: "unavailable" });

    const invalid = await loadResourceUnpublishImpact("resource_weather_lagos", {
      baseUrl: "https://api.example.test",
      fetchImpl: vi.fn(
        async () => new Response(JSON.stringify({ resourceId: "x" }), { status: 200 })
      ),
      mode: "local"
    });
    expect(invalid).toEqual({ status: "unavailable" });
  });
});

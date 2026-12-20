import { describe, expect, it } from "vitest";

import { demoSupportedPaymentSchemes } from "@/fixtures/lumenbazaar";
import {
  buildFacilitatorCapabilityMatrix,
  buildFacilitatorSearch,
  demoFacilitatorCapabilities,
  isCapabilityStale,
  normalizeFacilitatorCapabilities,
  parseFacilitatorSelection
} from "./operators";

describe("facilitator capability matrix", () => {
  const now = Date.parse("2026-12-20T00:00:00.000Z");

  it("retains source and observation time for capability claims", () => {
    const normalized = normalizeFacilitatorCapabilities(
      {
        id: "live-a",
        name: "Live A",
        observedAt: "2026-12-19T23:59:30.000Z",
        source: "mock GET /v1/supported",
        supported: demoSupportedPaymentSchemes
      },
      { now }
    );

    expect(normalized.source).toBe("mock GET /v1/supported");
    expect(normalized.observedAt).toBe("2026-12-19T23:59:30.000Z");
    expect(normalized.stale).toBe(false);
    expect(normalized.networks).toContain("stellar:testnet");
  });

  it("does not treat missing capability data as unsupported", () => {
    const known = normalizeFacilitatorCapabilities(
      {
        id: "known",
        name: "Known",
        observedAt: new Date(now).toISOString(),
        supported: demoSupportedPaymentSchemes
      },
      { now }
    );
    const missing = normalizeFacilitatorCapabilities(
      {
        id: "missing",
        name: "Missing",
        observedAt: new Date(now).toISOString(),
        supported: null
      },
      { now }
    );

    const rows = buildFacilitatorCapabilityMatrix([known, missing]);
    const testnet = rows.find((row) => row.id === "network:stellar:testnet");
    expect(testnet?.cells.known?.status).toBe("supported");
    expect(testnet?.cells.missing?.status).toBe("unavailable");
  });

  it("marks mismatched networks, settlement, finality, and limits", () => {
    const facilitators = demoFacilitatorCapabilities(now);
    const rows = buildFacilitatorCapabilityMatrix(facilitators);
    const pubnet = rows.find((row) => row.id === "network:stellar:pubnet");
    const primaryLimit = rows.find((row) => row.id === "limit:maxCalls");

    expect(pubnet?.cells["demo-primary"]?.status).toBe("unsupported");
    expect(pubnet?.cells["demo-secondary"]?.status).toBe("supported");
    expect(primaryLimit?.cells["demo-primary"]?.value).toBe("20");
    expect(primaryLimit?.cells["demo-secondary"]?.status).toBe("supported");
    expect(facilitators[1]?.stale).toBe(true);
  });

  it("marks stale observations", () => {
    expect(isCapabilityStale("2026-12-19T23:00:00.000Z", now, 5 * 60 * 1000)).toBe(true);
    expect(isCapabilityStale(null, now)).toBe(true);
  });

  it("round-trips selected facilitators through the URL query", () => {
    const search = buildFacilitatorSearch(
      "?tab=capabilities",
      ["demo-secondary"],
      ["demo-primary", "demo-secondary"]
    );
    expect(search).toContain("facilitators=demo-secondary");
    expect(search).toContain("tab=capabilities");
    expect(parseFacilitatorSelection(search, ["demo-primary", "demo-secondary"])).toEqual([
      "demo-secondary"
    ]);
  });
});

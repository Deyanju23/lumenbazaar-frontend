import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { demoConformanceRun, demoSupportedPaymentSchemes } from "@/fixtures/lumenbazaar";

import { OperatorDashboard } from "./operator-dashboard";

const mocks = vi.hoisted(() => ({
  loadOperatorSnapshot: vi.fn()
}));

vi.mock("@/services/operators", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/operators")>();

  return { ...actual, loadOperatorSnapshot: mocks.loadOperatorSnapshot };
});

function snapshot() {
  return {
    capabilities: null,
    checkedAt: "2026-12-20T00:00:00.000Z",
    conformance: demoConformanceRun,
    healthRows: [],
    metrics: { queueDepth: {}, settlementLatencyP95Ms: null, settlementSuccessRate: null },
    networks: [],
    source: "demo" as const,
    supported: demoSupportedPaymentSchemes,
    version: null,
    warnings: []
  };
}

describe("Facilitator capability matrix", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/operators");
    mocks.loadOperatorSnapshot.mockReset();
    mocks.loadOperatorSnapshot.mockResolvedValue(snapshot());
  });

  it("compares selected facilitators and restores selection from the URL", async () => {
    window.history.replaceState(null, "", "/operators?facilitators=demo-secondary");
    render(<OperatorDashboard />);

    expect(
      await screen.findByRole("heading", { name: "Facilitator capability matrix" })
    ).toBeInTheDocument();
    const primary = screen.getByLabelText("Compare Primary demo facilitator");
    const secondary = screen.getByLabelText("Compare Secondary demo facilitator");
    expect(primary).not.toBeChecked();
    expect(secondary).toBeChecked();
    expect(
      screen.queryByText("Primary demo facilitator", { selector: "th" })
    ).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(primary);
    await waitFor(() => expect(primary).toBeChecked());
    expect(window.location.search).toBe("");
  });

  it("marks missing data unavailable and stale observations", async () => {
    render(<OperatorDashboard />);

    expect(await screen.findAllByText("stale")).not.toHaveLength(0);
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/synthetic demo facilitator response/).length).toBeGreaterThan(0);
  });
});

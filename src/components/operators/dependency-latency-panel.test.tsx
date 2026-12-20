import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { DependencyLatencyRow } from "@/services/operators";

import { DependencyLatencyPanel } from "./dependency-latency-panel";

describe("DependencyLatencyPanel", () => {
  it("renders healthy zero, threshold breaches, and unavailable measurements distinctly", () => {
    const rows: DependencyLatencyRow[] = [
      {
        availability: "available",
        detail: "Measured 0 ms (zero latency) against a 50 ms threshold.",
        latencyMs: 0,
        name: "Redis",
        observedAt: "2026-12-20T10:00:00.000Z",
        state: "healthy",
        thresholdMs: 50
      },
      {
        availability: "available",
        detail: "Measured 900 ms against a 50 ms threshold.",
        latencyMs: 900,
        name: "Database",
        observedAt: "2026-12-20T10:00:00.000Z",
        state: "critical",
        thresholdMs: 150
      },
      {
        availability: "unavailable",
        detail: "Worker latency is unavailable through the operator API.",
        latencyMs: null,
        name: "Worker",
        observedAt: null,
        state: "unavailable",
        thresholdMs: 2000
      }
    ];

    render(<DependencyLatencyPanel rows={rows} />);

    expect(screen.getByText("Dependency latency")).toBeInTheDocument();
    const redis = within(screen.getByText("Redis").closest("li") as HTMLElement);
    expect(redis.getByText("0 ms")).toBeInTheDocument();
    expect(redis.getByText("Healthy")).toBeInTheDocument();
    const database = within(screen.getByText("Database").closest("li") as HTMLElement);
    expect(database.getByText("900 ms")).toBeInTheDocument();
    expect(database.getByText("Critical")).toBeInTheDocument();
    const worker = within(screen.getByText("Worker").closest("li") as HTMLElement);
    expect(worker.getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(worker.getByText("No observation")).toBeInTheDocument();
    expect(screen.queryByText("Threshold breach")).not.toBeInTheDocument();
  });

  it("renders safely when no latency measurements are present", () => {
    render(<DependencyLatencyPanel rows={[]} />);
    expect(
      screen.getByText("No dependency latency measurements are available.")
    ).toBeInTheDocument();
  });
});

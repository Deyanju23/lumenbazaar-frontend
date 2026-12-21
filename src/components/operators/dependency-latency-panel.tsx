"use client";

import { Activity } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type { DependencyLatencyRow, DependencyLatencyState } from "@/services/operators";

const stateTone: Record<DependencyLatencyState, "success" | "warning" | "danger" | "neutral"> = {
  critical: "danger",
  healthy: "success",
  unavailable: "neutral",
  warning: "warning"
};

const stateLabel: Record<DependencyLatencyState, string> = {
  critical: "Critical",
  healthy: "Healthy",
  unavailable: "Unavailable",
  warning: "Threshold breach"
};

function formatObservedAt(observedAt: string | null) {
  if (observedAt === null) return "No observation";
  const date = new Date(observedAt);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function formatLatency(row: DependencyLatencyRow) {
  if (row.availability === "unavailable" || row.latencyMs === null) return "Unavailable";
  return `${row.latencyMs} ms`;
}

export function DependencyLatencyPanel({ rows }: { rows: DependencyLatencyRow[] }) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Activity aria-hidden="true" className="h-5 w-5 text-teal-700" />
          <h2 className="text-lg font-semibold text-slate-950">Dependency latency</h2>
        </div>
        <p className="text-sm text-slate-600">
          Current operator dependency latency, threshold state, and observation time. Missing
          measurements stay separate from healthy 0 ms readings.
        </p>
      </CardHeader>
      <CardBody>
        {rows.length === 0 ? (
          <p className="text-sm text-slate-600">
            No dependency latency measurements are available.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((row) => (
              <li
                className="min-w-0 rounded-md border border-slate-200 bg-slate-50 p-3"
                data-latency-dependency={row.name}
                key={row.name}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-950">{row.name}</span>
                  <Badge tone={stateTone[row.state] ?? "neutral"}>
                    {stateLabel[row.state] ?? "Unknown"}
                  </Badge>
                </div>
                <p className="mt-2 break-words text-xl font-semibold text-slate-950">
                  {formatLatency(row)}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Availability: {row.availability === "available" ? "Available" : "Unavailable"} ·
                  Threshold {row.thresholdMs} ms
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Observed:{" "}
                  <time dateTime={row.observedAt ?? undefined}>
                    {formatObservedAt(row.observedAt)}
                  </time>
                </p>
                <p className="mt-1 text-xs text-slate-500">{row.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

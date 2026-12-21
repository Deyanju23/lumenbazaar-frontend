import { useOperatorSnapshot } from "@/components/operators/use-operator-snapshot";
import { DependencyLatencyPanel } from "./dependency-latency-panel";

export function OperatorDashboard() {
  const { snapshot, loading, error } = useOperatorSnapshot();

export function OperatorDashboard({ viewKey = "dashboard" }: { viewKey?: import("@/services/settings").OperatorViewKey }) {
  const { snapshot, loading, error, refreshInterval, setRefreshInterval, lastSuccessfulRefresh, refresh } = useOperatorSnapshot(viewKey);

  if (loading && !snapshot) {
    return <div className="p-6">Loading operator snapshot...</div>;
  }

  if (error && !snapshot) {
    return <div className="p-6 text-red-600">Error loading operator snapshot: {error.message}</div>;
  }

  const caps = snapshot?.capabilities;

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-2xl font-bold">Operator &amp; Backend Capabilities</h1>
      {caps && (
        <div className="space-y-4 rounded border bg-card p-4">
          <div className="flex justify-between text-sm text-muted-foreground">
            <span>Source Freshness: {caps.sourceFreshness ?? "Unknown"}</span>
            <span>Checked At: {caps.checkedAt ?? snapshot?.checkedAt ?? "Unknown"}</span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {[
              { items: caps.payment, title: "Payment Capabilities" },
              { items: caps.catalog, title: "Catalog Capabilities" },
              { items: caps.mcp, title: "MCP Capabilities" },
              { items: caps.operator, title: "Operator Capabilities" }
            ].map((group) => (
              <div className="space-y-2 rounded border p-3" key={group.title}>
                <h3 className="text-sm font-semibold">{group.title}</h3>
                <ul className="space-y-1 text-sm">
                  {(group.items ?? []).map((cap, idx) => (
                    <li className="flex items-center justify-between" key={idx}>
                      <span>
                        {cap.name} {cap.version ? `(v${cap.version})` : ""}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-xs ${
                          cap.enabled ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-800"
                        }`}
                      >
                        {cap.enabled ? "Enabled" : "Disabled"}
                      </span>
                    </li>
                  ))}
                  {(!group.items || group.items.length === 0) && (
                    <li className="text-xs text-muted-foreground">No capabilities reported</li>
                  )}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
      <DependencyLatencyPanel rows={snapshot?.latencyRows ?? []} />
    </div>
  );
}

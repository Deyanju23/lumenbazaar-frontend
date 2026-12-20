import { useEffect, useState } from "react";

import { loadOperatorSnapshot, type OperatorSnapshot } from "@/services/operators";

export function useOperatorSnapshot() {
  const [snapshot, setSnapshot] = useState<OperatorSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;

    loadOperatorSnapshot()
      .then((data) => {
        if (!active) return;
        setSnapshot(data);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setSnapshot(null);
        setError(err instanceof Error ? err : new Error(String(err)));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey]);

  function refetch() {
    setLoading(true);
    setError(null);
    setRefreshKey((current) => current + 1);
  }

  return { error, loading, refetch, snapshot };
}

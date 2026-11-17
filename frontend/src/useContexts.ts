import { useCallback, useEffect, useState } from "react";
import type { ContextsView } from "../bindings/github.com/trieu04/devt-tunnel/internal/host/models";
import { Service, onContextChanged, onTunnelsChanged } from "./api";

export function useContexts(): { contexts: ContextsView | null; refresh: () => void } {
  const [contexts, setContexts] = useState<ContextsView | null>(null);
  const refresh = useCallback(() => {
    Service.Contexts().then(setContexts);
  }, []);
  useEffect(() => {
    refresh();
    const offContext = onContextChanged(refresh);
    const offTunnels = onTunnelsChanged(refresh);
    return () => {
      offContext();
      offTunnels();
    };
  }, [refresh]);
  return { contexts, refresh };
}

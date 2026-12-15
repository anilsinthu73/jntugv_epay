import { useCallback, useEffect, useState } from "react";
import { errorText } from "./adminApi";

/** Loads data with `fn(...deps)`; returns { data, error, loading, reload }. Optional auto-refresh. */
export function useAdminData(fn, deps = [], { refreshMs } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(() => {
    setState(s => ({ ...s, loading: true }));
    return fn().then(data => setState({ data, error: null, loading: false }))
      .catch(err => setState(s => ({ ...s, error: errorText(err), loading: false })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    load();
    if (!refreshMs) return undefined;
    const t = setInterval(load, refreshMs);
    return () => clearInterval(t);
  }, [load, refreshMs]);
  return { ...state, reload: load };
}

export const inr = n => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const num = n => Number(n || 0).toLocaleString("en-IN");
export const when = d => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—");
export const istDate = (offsetDays = 0) => new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10);

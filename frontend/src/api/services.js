import { useEffect, useState } from "react";
import { apiClient } from "./paymentApi";

// Which public payment services are open for this browser (backend: src/config/services.js).
// Closed services are tested in preview mode, which a tester turns on at /preview with the preview key.
let cached = null;
let pending = null;
const listeners = new Set();

const CLOSED = { open: [], preview: false, loading: false };

export function loadServices(force = false) {
  if (pending && !force) return pending;
  pending = apiClient.get("/api/system/services")
    .then(res => ({ open: res.data.open || [], preview: Boolean(res.data.preview), loading: false }))
    .catch(() => CLOSED) // unreachable backend: treat everything as closed
    .then(value => {
      cached = value;
      listeners.forEach(fn => fn(value));
      return value;
    });
  return pending;
}

export function useServices() {
  const [state, setState] = useState(cached || { open: [], preview: false, loading: true });
  useEffect(() => {
    listeners.add(setState);
    if (!cached) loadServices();
    return () => listeners.delete(setState);
  }, []);
  return state;
}

export async function startPreview(key) {
  const res = await apiClient.post("/api/system/preview", { key });
  await loadServices(true);
  return res.data;
}

export async function endPreview() {
  await apiClient.delete("/api/system/preview");
  return loadServices(true);
}

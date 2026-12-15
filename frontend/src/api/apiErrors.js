import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * Decide what the user sees for a failed API call.
 *  - 400 validation errors stay inline (the user fixes the form without losing what they typed);
 *  - every other 4xx / 5xx, timeouts and network failures open the matching error page.
 * Returns { route } for a page, or { message } for an inline error.
 */
export function describeApiError(err) {
  if (err?.code === "INVALID_GATEWAY_REDIRECT") return { route: "/error/gateway" };

  const response = err?.response;
  if (!response) {
    if (err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT") return { route: "/error/timeout" };
    return { route: "/error/network" };
  }

  const { status } = response;
  const data = response.data && typeof response.data === "object" ? response.data : {};

  if (status === 400 && data.code !== "BAD_REQUEST") {
    return { message: data.details?.[0]?.message || "Some details are not valid. Please check the form and try again." };
  }
  if (status === 503 && (data.code === "PAYMENTS_UNAVAILABLE" || data.code === "MAINTENANCE")) return { route: "/system/maintenance" };
  if (status === 503 && (data.code === "FEE_SETTLEMENT_UNAVAILABLE" || data.code === "SERVICE_DISABLED")) return { route: "/page-disabled" };
  if (status === 502 || status === 504) return { route: "/system/server-down" };
  if (status >= 400 && status < 600) return { route: `/error/${status}` };
  return { route: "/error/500" };
}

/** Hook for forms: opens the error page, or returns the inline message to show. */
export function useApiErrorHandler() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return useCallback((err) => {
    const { route, message } = describeApiError(err);
    if (route) {
      navigate(route, { state: { from: pathname } });
      return "";
    }
    return message;
  }, [navigate, pathname]);
}

// Admin panel API client: same-origin cookie session; changes carry X-Admin-Request (see backend adminAuth).
import axios from "axios";
import { apiClient } from "../api/paymentApi";

const client = axios.create({ baseURL: apiClient.defaults.baseURL, timeout: 30000, withCredentials: true });
client.interceptors.request.use(config => {
  if ((config.method || "get").toLowerCase() !== "get") config.headers["X-Admin-Request"] = "1";
  return config;
});
client.interceptors.response.use(r => r, err => {
  if (err.response?.status === 401 && err.response?.data?.code === "ADMIN_SIGNIN") window.dispatchEvent(new Event("admin-signed-out"));
  return Promise.reject(err);
});

export const errorText = err => err?.response?.data?.error || (err?.response ? `Request failed (${err.response.status}).` : "The server could not be reached.");

const get = (url, params) => client.get(`/api/admin${url}`, { params }).then(r => r.data);
const send = (method, url, data) => client.request({ method, url: `/api/admin${url}`, data }).then(r => r.data);

export const adminApi = {
  login: body => send("post", "/login", body),
  logout: () => send("post", "/logout"),
  setupStart: () => get("/setup"),
  setupFinish: body => send("post", "/setup", body),
  me: () => get("/me"),
  overview: () => get("/overview"),
  payments: params => get("/payments", params),
  payment: id => get(`/payments/${encodeURIComponent(id)}`),
  verifyPayment: id => send("post", `/payments/${encodeURIComponent(id)}/verify`),
  payoutCheck: () => send("post", "/payments/payout-check"),
  reports: params => get("/reports", params),
  paymentsCsvUrl: params => `${client.defaults.baseURL || ""}/api/admin/payments.csv?${new URLSearchParams(params)}`,
  csvUrl: params => `${client.defaults.baseURL || ""}/api/admin/reports.csv?${new URLSearchParams(params)}`,
  metrics: hours => get("/metrics", { hours }),
  metricsBucket: params => get("/metrics/bucket", params),
  partners: () => get("/partners"),
  maintenance: () => get("/maintenance"),
  setMaintenance: body => send("post", "/maintenance", body),
  createWindow: body => send("post", "/maintenance/windows", body),
  updateWindow: (id, body) => send("put", `/maintenance/windows/${id}`, body),
  cancelWindow: id => send("post", `/maintenance/windows/${id}/cancel`),
  setAnnouncement: body => send("post", "/maintenance/announcement", body),
  contacts: () => get("/contacts"),
  saveContact: (id, body) => send(id ? "put" : "post", id ? `/contacts/${id}` : "/contacts", body),
  deleteContact: id => send("delete", `/contacts/${id}`),
  mail: () => get("/mail"),
  mailLog: params => get("/mail/log", params),
  testMail: to => send("post", "/mail/test", { to }),
  audit: params => get("/audit", params),
  auditCsvUrl: params => `${client.defaults.baseURL || ""}/api/admin/audit?${new URLSearchParams({ ...params, format: "csv" })}`,
  logs: params => get("/logs", params),
};

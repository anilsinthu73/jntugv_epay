import axios from "axios";


const getBaseUrl = () => {
  const url = (import.meta.env.VITE_API_URL || "").trim();
  return url.replace(/\/+$/, "").replace(/\/api$/i, "");
};

export const apiClient = axios.create({
  baseURL: getBaseUrl(),
  timeout: 30000,
});

function invalidGatewayResponse(message) {
  const error = new Error(message);
  error.code = "INVALID_GATEWAY_REDIRECT";
  return error;
}

// The only parameters SBI AggregatorHostedListener accepts. MultiAccountInstructionDtls is
// optional (backend switch SBI_SEND_MULTI_ACCOUNT); the other two are always required.
const SBI_REQUIRED_FIELDS = ["EncryptTrans", "merchIdVal"];
const SBI_FORM_FIELDS = [...SBI_REQUIRED_FIELDS, "MultiAccountInstructionDtls"];

function validateHostedPayment(data) {
  const method = String(data?.method || "POST").toUpperCase();
  let action;

  try {
    action = new URL(data?.action);
  } catch {
    throw invalidGatewayResponse("The bank returned an invalid payment redirect.");
  }

  if (
    action.protocol !== "https:" ||
    action.hostname !== "epay.sbi.bank.in" ||
    action.username ||
    action.password ||
    !/^JNTUGV[a-z0-9]{1,64}$/i.test(data?.merchantTxnId || "") ||
    !["GET", "POST"].includes(method)
  ) {
    throw invalidGatewayResponse("The bank returned an invalid payment redirect.");
  }

  if (method === "POST") {
    const fields = data.fields;
    if (
      !fields ||
      typeof fields !== "object" ||
      Array.isArray(fields) ||
      !SBI_REQUIRED_FIELDS.every((key) => key in fields) ||
      !Object.keys(fields).every((key) => SBI_FORM_FIELDS.includes(key)) ||
      !Object.values(fields).every((value) => typeof value === "string" && value.length > 0)
    ) {
      throw invalidGatewayResponse("The bank returned an invalid payment form.");
    }
  }

  return { ...data, action: action.href, method };
}

export async function initiatePayment(payload) {
  const res = await apiClient.post("/api/payment/initiate", payload);
  const payment = validateHostedPayment(res.data);
  try { sessionStorage.setItem("epay-order:" + payment.merchantTxnId, "1"); } catch { /* Storage is optional. */ }
  return payment;
}

// Payment page for an order started on a partner portal (e.g. a degree certificate on exams.jntugv.edu.in).
// Returns { summary, gateway } — gateway is null once the order is no longer open.
export async function getCheckout(token) {
  const res = await apiClient.get(`/api/payment/checkout/${encodeURIComponent(token)}`);
  const gateway = res.data.gateway ? validateHostedPayment(res.data.gateway) : null;
  if (gateway) try { sessionStorage.setItem("epay-order:" + gateway.merchantTxnId, "1"); } catch { /* Storage is optional. */ }
  return { summary: res.data.summary, gateway };
}

// The student cancels on the payment page. Returns { status, redirect }: where to send the browser next.
export async function cancelCheckout(token) {
  const res = await apiClient.post(`/api/payment/checkout/${encodeURIComponent(token)}/cancel`);
  return res.data;
}

export async function getPaymentStatus(merchantTxnId) {
  const res = await apiClient.get(`/api/payment/payment-response/${merchantTxnId}`);
  return res.data;
}

export async function getPaymentHistory(studentRoll) {
  const res = await apiClient.get(`/api/payment/history/${studentRoll}`);
  return res.data;
}


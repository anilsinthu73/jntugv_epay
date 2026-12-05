import axios from "axios";


const getBaseUrl = () => {
  const url = import.meta.env.VITE_API_URL || "";
  return url.endsWith("/") ? url.slice(0, -1) : url;
};

export const apiClient = axios.create({
  baseURL: getBaseUrl(),
});

export async function initiatePayment(payload) {
  const res = await apiClient.post("/api/payment/initiate", payload);
  try { sessionStorage.setItem("epay-order:" + res.data.merchantTxnId, "1"); } catch { /* Storage is optional. */ }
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

export async function mockBankCallback(callbackData) {
  const res = await apiClient.post("/api/payment/callback", callbackData);
  return res.data;
}

export async function decryptPaymentData(encryptedString) {
  const res = await apiClient.post("/api/payment/decrypt", { data: encryptedString });
  return res.data;
}


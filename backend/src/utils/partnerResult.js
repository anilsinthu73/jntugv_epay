// What a partner is told about one of its orders: in the browser result (return_url?result=), the signed
// status check, and the server-to-server notification (services/partnerNotify.js).
const testMode = require("./partnerTestMode");
const { paymentCharges, paidAt, settlementOf } = require("./charges");

const partnerResult = order => ({
  merchantTxnId: order.merchantTxnId, partnerRef: order.partner_ref,
  status: order.status, amount: order.amount, atrn: order.bankTxnId, test: testMode.isTest(order),
  paymentMode: order.payment_mode, paidAt: paidAt(order), charges: paymentCharges(order),
  settlement: settlementOf(order),
});

module.exports = { partnerResult };

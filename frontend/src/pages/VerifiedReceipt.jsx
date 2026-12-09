import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getPaymentStatus } from "../api/paymentApi";

export function VerifiedReceipt() {
  const [params] = useSearchParams();
  const id = params.get("merchantTxnId");
  const [attempt, refresh] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    setResult(null);
    if (id) getPaymentStatus(id).then(record => {
      if (active) setResult({ id, record });
    }).catch(() => { if (active) setResult({ id }); });
    return () => { active = false; };
  }, [id, attempt]);

  if (id && result?.id !== id) return <p role="status">Checking payment status…</p>;
  const record = result?.id === id && result?.record;
  const paid = record?.status === "SUCCESS";
  const failed = record?.status === "FAILED";
  return (
    <section className={paid ? "receipt-print-root" : ""}>
      <h1 className="text-2xl font-bold">
        {paid ? "Payment receipt" : failed ? "Payment not completed" : "Payment status"}
      </h1>
      {record ? (
        <dl className="my-5 grid gap-2">
          <dt>Order reference</dt><dd>{record.merchantTxnId}</dd>
          <dt>Status</dt><dd>{record.status}</dd>
          <dt>Amount</dt><dd>₹{record.amount}</dd>
          <dt>Fee category</dt><dd>{record.payment_category?.replaceAll("_", " ")}</dd>
          {record.bankTxnId && <><dt>Bank reference</dt><dd>{record.bankTxnId}</dd></>}
        </dl>
      ) : <p className="my-4">This browser could not retrieve the order. Contact University support with your transaction reference before paying again.</p>}
      <div className="receipt-actions flex flex-wrap items-center gap-3 print:hidden">
        {id && <button type="button" onClick={() => refresh(n => n + 1)}>Check again</button>}
        {paid && <button type="button" onClick={() => window.print()}>Print receipt</button>}
        <Link to="/contact">Contact support</Link>
      </div>
    </section>
  );
}

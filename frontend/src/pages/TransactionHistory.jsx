import React from "react";
import { Link } from "react-router-dom";

export function TransactionHistory() {
  let orders = [];
  try {
    orders = Object.keys(sessionStorage).filter(key => key.startsWith("epay-order:"))
      .map(key => key.slice("epay-order:".length));
  } catch { /* Storage may be unavailable. */ }
  return (
    <section>
      <h1 className="text-2xl font-bold">Payments in this browser session</h1>
      {orders.length ? <ul className="my-4 space-y-2">{orders.map(id =>
        <li key={id}><Link className="underline" to={"/payment/return?merchantTxnId=" + encodeURIComponent(id)}>{id}</Link></li>
      )}</ul> : <p className="my-4">No orders are available in this session.</p>}
      <Link className="underline" to="/contact">Contact support for an earlier payment</Link>
    </section>
  );
}

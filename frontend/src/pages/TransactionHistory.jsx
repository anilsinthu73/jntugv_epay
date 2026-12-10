import React from "react";
import { Link } from "react-router-dom";
import { PageHero } from "../components/PageHero";
import { Icon } from "../components/Icon";

export function TransactionHistory() {
  let orders = [];
  try {
    orders = Object.keys(sessionStorage).filter(key => key.startsWith("epay-order:"))
      .map(key => key.slice("epay-order:".length));
  } catch { /* Storage may be unavailable. */ }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Your payments" title="Transaction history">
        Payments started in this browser session. Open one to see its latest status and receipt.
      </PageHero>

      {orders.length ? (
        <div className="list-card">
          <ul>
            {orders.map(id => (
              <li key={id}>
                <Link to={"/payment/return?merchantTxnId=" + encodeURIComponent(id)}>
                  <span><small className="results-count">Order reference</small><br /><span className="mono">{id}</span></span>
                  <span className="link-arrow">View status <Icon name="arrowRight" /></span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="empty-state">
          <Icon name="receipt" className="icon" />
          <p><strong>No payments in this session.</strong></p>
          <p>For security, this list only shows payments made in this browser since it was opened.</p>
          <p style={{ marginTop: "1rem" }}><Link className="btn btn-primary" to="/">Make a payment</Link></p>
        </div>
      )}

      <div className="notice notice-info" style={{ marginTop: "1.25rem" }}>
        <Icon name="info" />
        <span>Looking for an earlier payment? <Link to="/contact">Contact support</Link> with your order reference or the bank reference from your SBI ePay confirmation.</span>
      </div>
    </div>
  );
}

import { PaySummary, payLabel } from "../../components/PaySummary";
import React, { useEffect, useRef, useState } from "react";
import { Input } from "../../components/Input";
import { Button } from "../../components/Button";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { PageHero } from "../../components/PageHero";
import { Icon } from "../../components/Icon";
import { initiatePayment } from "../../api/paymentApi";

export function PgcpForm() {
  const bankForm = useRef(null);
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [amount, setAmount] = useState("");
  const [course, setCourse] = useState("");

  useEffect(() => {
    if (payment) bankForm.current.submit();
  }, [payment]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      setPayment(await initiatePayment({
        student_roll: fields.student_roll.trim(), student_name: fields.student_name.trim(),
        course: fields.course.trim(), amount: Number(fields.amount),
        payment_category: "PGCP_COURSE", payment_type: "PGCP"
      }));
    } catch (err) {
      setError(err.response?.data?.error || "Unable to initiate the course payment.");
      setBusy(false);
    }
  }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Certification courses" title="Certification course fees (PGCP)" steps>
        Pay the fee specified in your certification course notice.
      </PageHero>
      <div className="form-card">
        <h2>Participant and course details</h2>
        <p className="form-note">All fields are required.</p>
        <form onSubmit={submit}>
          <Input name="student_name" label="Payer name" required />
          <Input name="student_roll" label="Registration or application number" required />
          <Input name="course" label="Certification course name" maxLength={100} required onChange={e => setCourse(e.target.value)} />
          <Input name="amount" label="Fee amount as notified (₹)" type="number" min="0.01" step="0.01" required onChange={e => setAmount(e.target.value)} />
          <PaySummary amount={amount} rows={[["Course", course]]} />
          <PaymentPolicyConsent />
          {error && <p role="alert" className="form-error">{error}</p>}
          <Button type="submit" disabled={busy}><Icon name="lock" />{busy ? "Starting secure payment…" : payLabel(amount)}</Button>
          <p className="form-foot"><Icon name="shield" /> You will be taken to SBI ePay to complete the payment.</p>
        </form>
      </div>
      {payment && <form hidden ref={bankForm} method={payment.method} action={payment.action}>
        {Object.entries(payment.fields).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
      </form>}
    </div>
  );
}

import React, { useEffect, useRef, useState } from "react";
import { Input } from "../../components/Input";
import { Button } from "../../components/Button";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { initiatePayment } from "../../api/paymentApi";

export function PgcpForm() {
  const bankForm = useRef(null);
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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
    <section className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">Certification course fees (PGCP)</h1>
      <form onSubmit={submit}>
        <Input name="student_name" label="Payer name" required />
        <Input name="student_roll" label="Registration or application number" required />
        <Input name="course" label="Certification course name" maxLength={100} required />
        <Input name="amount" label="Fee amount as notified (₹)" type="number" min="0.01" step="0.01" required />
        <PaymentPolicyConsent />
        {error && <p role="alert" className="my-3 text-red-700">{error}</p>}
        <Button type="submit" disabled={busy}>{busy ? "Initiating payment…" : "Proceed to payment"}</Button>
      </form>
      {payment && <form hidden ref={bankForm} method={payment.method} action={payment.action}>
        {Object.entries(payment.fields).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
      </form>}
    </section>
  );
}

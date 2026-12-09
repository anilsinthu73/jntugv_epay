import { PaySummary, payLabel, pretty } from "../../components/PaySummary";
import React, { useState, useRef, useEffect } from "react";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { Input } from "../../components/Input";
import { Button } from "../../components/Button";
import { PageHero } from "../../components/PageHero";
import { Icon } from "../../components/Icon";
import { isValidHTNo } from "../../utils/validations";
import { initiatePayment } from "../../api/paymentApi";

export function HostelsForm() {
  const [ht, setHt] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [room, setRoom] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paymentData, setPaymentData] = useState(null); const formRef = useRef(null);

  useEffect(() => {
    if (paymentData) {
      if (paymentData.method === "GET") {
        window.location.href = paymentData.action;
      } else if (formRef.current) {
        formRef.current.submit();
      }
    }
  }, [paymentData]);

  async function submit(e) {
    e.preventDefault();
    if (busy || paymentData) return;
    setError('');
    if (!isValidHTNo(ht)) return setError('Enter a valid hall ticket number.');
    setBusy(true);
    try {
      const res = await initiatePayment({
        student_roll: ht,
        student_name: name,
        email,
        mobile,
        amount: Number(amount),
        payment_category: 'HOSTEL_FEE',
        payment_type: 'HOSTEL',
        payment_subtype: 'ROOM',
        remarks: `Room:${room}`
      });
      setPaymentData(res);
    } catch (err) {
      const status = err.response?.status;
      setError(status === 400
        ? "Check your details, including your email and 10-digit mobile number."
        : status === 503
          ? "Hostel payments are not open at the moment. Please try again later."
          : "The payment could not be started. Check your transaction history before trying again.");
      setBusy(false);
    }
  }
  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Hostels" title="Hostel fees" steps>
        Room and accommodation payments for University hostels.
      </PageHero>
      <div className="form-card">
        <h2>Resident details</h2>
        <p className="form-note">Enter the amount shown in your hostel fee notice.</p>
        <form onSubmit={submit}>
          <div className="exam-form-grid">
            <Input label="Hall ticket number" value={ht} onChange={e => setHt(e.target.value.toUpperCase())} required />
            <Input label="Name" value={name} onChange={e => setName(e.target.value)} required />
            <Input label="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
            <Input label="Mobile" type="tel" value={mobile} onChange={e => setMobile(e.target.value)} required />
            <Input label="Room number" value={room} onChange={e => setRoom(e.target.value)} />
            <Input label="Amount (₹)" type="number" min="1" value={amount} onChange={e => setAmount(e.target.value)} required />
          </div>
          <PaySummary amount={amount} rows={[["Hall ticket", ht], ["Room", room]]} />
          <PaymentPolicyConsent />
          {error && <p role="alert" className="form-error">{error}</p>}
          <Button type="submit" disabled={busy}><Icon name="lock" />{busy ? "Starting secure payment…" : payLabel(amount)}</Button>
          <p className="form-foot"><Icon name="shield" /> You will be taken to SBI ePay to complete the payment.</p>
        </form>
      </div>
      {paymentData && <form ref={formRef} method={paymentData.method || "POST"} action={paymentData.action} style={{ display: 'none' }}>{Object.entries(paymentData.fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</form>}
    </div>
  );
}

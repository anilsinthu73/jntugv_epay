import { PageHero } from "../../components/PageHero";
import { PaySummary, payLabel, pretty } from "../../components/PaySummary";
import React, { useState, useRef, useEffect } from "react";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { PaymentMethods } from "../../components/PaymentMethods";
import { Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { Button } from "../../components/Button";
import { initiatePayment } from "../../api/paymentApi";
import { useApiErrorHandler } from "../../api/apiErrors";

export function AffiliationForm() {
  const handleApiError = useApiErrorHandler();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("AFFILIATION_GENERAL");

  const [paymentData, setPaymentData] = useState(null);
  const formRef = useRef(null);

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

    if (busy) return;
    setError("");
    if (!code || code.length < 2) return setError("Enter a valid college code (at least 2 characters).");
    if (!collegeName.trim()) return setError("College name is required.");

    const payload = {
      student_roll: code,
      student_name: collegeName,
      email: email,
      mobile: mobile,
      amount: Number(amount),
      payment_category: "AFFILIATION",
      payment_type: "AFFILIATION",
      payment_subtype: category,
      remarks: `Affiliation Fee - ${collegeName} (${code})`,
    };

    setBusy(true);
    try {
      setPaymentData(await initiatePayment(payload));
    } catch (err) {
      setError(handleApiError(err));
      setBusy(false);
    }
  }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Affiliation" title="College affiliation fees" steps>
        For colleges affiliated with JNTU-GV: pay annual affiliation and inspection fees as notified by the University.
      </PageHero>

      <div className="form-card">
        <h2>College details</h2>
        <p className="form-note">Use the college code and name exactly as registered with the University.</p>

        <form onSubmit={submit}>

          <Input
            label="College Code"
            placeholder="Enter college code (e.g., GV01)"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            required
          />

          <Input
            label="College Name"
            placeholder="Enter official college name"
            value={collegeName}
            onChange={(e) => setCollegeName(e.target.value)}
            required
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Email Address"
              type="email"
              placeholder="college@jntugv.edu.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Input
              label="Contact Mobile"
              type="tel"
              placeholder="9876543210"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              required
            />
          </div>

          <Select
            label="Affiliation Category"
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={[
              { value: "AFFILIATION_GENERAL", label: "General Affiliation Fee" },
              { value: "AFFILIATION_RENEWAL", label: "Renewal of Affiliation" },
              { value: "AFFILIATION_INSPECTION", label: "Inspection Charges" },
              { value: "AFFILIATION_SPECIAL", label: "Special Permission Fee" },
            ]}
          />

          <Input
            label="Amount (INR)"
            type="number"
            placeholder="Enter payable fee"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />

          <PaySummary amount={amount} rows={[["College", collegeName], ["College code", code]]} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <PaymentMethods />
          <PaymentPolicyConsent />
          <Button type="submit" disabled={busy}>{busy ? "Starting secure payment…" : payLabel(amount)}</Button>
        </form>
      </div>

      {/* AUTO-SUBMIT SBI FORM */}
      {paymentData && (
        <form
          ref={formRef}
          method={paymentData.method || "POST"}
          action={paymentData.action}
          style={{ display: "none" }}
        >
          {Object.entries(paymentData.fields).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
        </form>
      )}
    </div>
  );
}

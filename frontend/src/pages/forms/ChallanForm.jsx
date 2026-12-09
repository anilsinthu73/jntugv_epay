import { PageHero } from "../../components/PageHero";
import { PaySummary, payLabel, pretty } from "../../components/PaySummary";
import React, { useState, useRef, useEffect } from "react";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { Button } from "../../components/Button";
import { initiatePayment } from "../../api/paymentApi";

/**
 * Enhanced ChallanForm
 * - Mobile-first
 * - Purpose presets for faster entry
 * - Auto challan/ref id generation
 * - Payment summary + consent checkbox
 * - Disabled while processing
 */
export function ChallanForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [purpose, setPurpose] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("GENERAL");
  const [referenceId, setReferenceId] = useState("");
  const [processing, setProcessing] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [paymentData, setPaymentData] = useState(null);

  const formRef = useRef(null);

  // Generate a local challan/reference id for tracking
  useEffect(() => {
    const id = `CHL-${Date.now().toString().slice(-8)}`;
    setReferenceId(id);
  }, []);

  // Auto submit to bank when paymentData arrives
  useEffect(() => {
    if (paymentData) {
      if (paymentData.method === "GET") {
        window.location.href = paymentData.action;
      } else if (formRef.current) {
        formRef.current.submit();
      }
    }
  }, [paymentData]);

  const purposePresets = [
    "Library Fine",
    "Hostel Fine",
    "Examination Late Fee",
    "Re-evaluation Fee",
    "Miscellaneous"
  ];

  function applyPreset(p) {
    setPurpose(p);
  }

  function validate() {
    if (!name.trim()) {
      alert("Name is required.");
      return false;
    }
    if (!purpose.trim()) {
      alert("Purpose is required.");
      return false;
    }
    const am = Number(amount);
    if (!am || am <= 0) {
      alert("Enter a valid amount greater than 0.");
      return false;
    }
    return true;
  }

  async function submit(e) {
    e.preventDefault();
    if (processing || paymentData) return;
    setSubmitError("");
    if (!validate()) return;

    setProcessing(true);
    try {
      // payload includes a merchant/reference id to map back to your DB
      const payload = {
        student_roll: "CHALLAN",
        student_name: name,
        email: email,
        mobile: mobile,
        amount: Number(amount),
        payment_category: "OTHER_FEE",
        payment_type: "CHALLAN",
        payment_subtype: category,
        remarks: purpose,
        referenceId // local challan id for your DB/audit
      };

      const res = await initiatePayment(payload);
      // IMPORTANT: backend should save the created record with referenceId
      setPaymentData(res);
    } catch (err) {
      const status = err.response?.status;
      setSubmitError(status === 400
        ? "Check your challan details, including your email and 10-digit mobile number."
        : status === 503
          ? "Payments are temporarily unavailable. Please try again later."
          : "The payment service could not confirm initiation. Check your transaction history before trying again.");
      setProcessing(false);
    }
  }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Administration" title="Direct challan & miscellaneous fees" steps
        aside={<>Challan reference<b>{referenceId}</b></>}>
        Pay fines, challans or other University charges. You will receive a receipt and order reference after payment.
      </PageHero>
      <div className="form-card">
        <h2>Payer and payment details</h2>
        <p className="form-note">Enter the purpose exactly as stated in the challan or notice.</p>
        <form onSubmit={submit}>

          <Input
            label="Payer Name"
            placeholder="Full name (Student / Staff / Visitor)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Email Address"
              type="email"
              placeholder="payer@example.com"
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

          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">Purpose (select or type)</label>

            <div className="chips">
              {purposePresets.map((p) => (
                <button
                  type="button"
                  key={p}
                  onClick={() => applyPreset(p)}
                  className="chip"
                  aria-pressed={purpose === p}
                >
                  {p}
                </button>
              ))}
            </div>

            <textarea
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Purpose of payment (e.g., Library fine for overdue books)"
              className="field-control"
              rows={3}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Category</label>
              <Select
                options={[
                  { value: "GENERAL", label: "General Challan" },
                  { value: "HOSTEL", label: "Hostel" },
                  { value: "LIBRARY", label: "Library" },
                  { value: "EXAM", label: "Examination" },
                  { value: "OTHER", label: "Other" },
                ]}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </div>

            <Input
              label="Amount (INR)"
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>

          {/* Payment summary + consent */}
          <PaySummary amount={amount} rows={[["Purpose", purpose], ["Category", pretty(category)], ["Challan reference", referenceId]]} />
          <PaymentPolicyConsent />
          {submitError && <p role="alert" className="form-error">{submitError}</p>}
          <Button type="submit" disabled={processing}>
            {processing ? "Starting secure payment…" : payLabel(amount)}
          </Button>
        </form>

        {/* Optional: quick actions */}
        <div className="mt-4 text-sm text-gray-600">
          <div>Need support? Contact: <a href="/contact" className="text-blue-700 underline">Finance & Exam Cell</a></div>
        </div>
      </div>

      {/* Hidden bank form (auto-post) */}
      {paymentData && (
        <form ref={formRef} method={paymentData.method || "POST"} action={paymentData.action} style={{ display: "none" }}>
          {Object.entries(paymentData.fields).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
        </form>
      )}
    </div>
  );
}

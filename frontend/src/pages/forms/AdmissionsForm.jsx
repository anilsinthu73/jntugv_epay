import { PageHero } from "../../components/PageHero";
import { Icon } from "../../components/Icon";
import { PaySummary, payLabel } from "../../components/PaySummary";
import React, { useState, useRef, useEffect } from "react";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { PaymentMethods } from "../../components/PaymentMethods";
import { Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { PROGRAMMES, ROMAN, admissionProgrammeOptions } from "../../config/catalog";
import { initiatePayment } from "../../api/paymentApi";
import { useApiErrorHandler } from "../../api/apiErrors";

export function AdmissionsForm({ pharmacy = false }) {
  const [form, setForm] = useState({
    name: "",
    mobile: "",
    email: "",
    gender: "",
    dob: "",
    address: "",
    applicationNo: "",
    course: admissionProgrammeOptions(pharmacy)[0].value,
    entry: "REGULAR",
    branch: "",
    category: "",
    aadhar: "",
    amount: "",
  });

  const [paymentData, setPaymentData] = useState(null);
  const [busy, setBusy] = useState(false);
  const handleApiError = useApiErrorHandler();
  const [error, setError] = useState("");
  const formRef = useRef(null);
  const info = PROGRAMMES[form.course];
  const lateral = Boolean(info.lateralEntryYear);
  const needsBranch = ["BTECH", "MTECH", "MPHARM"].includes(form.course);

  // Auto-submit to bank
  useEffect(() => {
    if (paymentData) {
      if (paymentData.method === "GET") {
        window.location.href = paymentData.action;
      } else if (formRef.current) {
        formRef.current.submit();
      }
    }
  }, [paymentData]);

  // Handle changes
  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(e) {
    e.preventDefault();
    if (busy || paymentData) return;

    // Construct backend payload (SBI merchant-ready)
    const payload = {
      student_roll: form.applicationNo.trim().toUpperCase(),
      student_name: form.name,
      mobile: form.mobile,
      email: form.email,
      gender: form.gender,
      dob: form.dob,
      address: form.address,
      aadhar: form.aadhar,
      course: form.course,
      branch: form.branch,
      category: form.category,
      amount: Number(form.amount),
      payment_category: "ADMISSION",
      payment_type: "ADMISSION",
      payment_subtype: lateral ? form.entry : "REGULAR",
      remarks: `Admission - ${info.name}${needsBranch && form.branch ? ` (${form.branch})` : ""}${form.entry === "LATERAL" && lateral ? " - Lateral entry (II Year)" : ""}`,
    };
    if (!needsBranch) delete payload.branch;

    setBusy(true);
    setError("");
    try {
      const res = await initiatePayment(payload);
      setPaymentData(res);
    } catch (err) {
      setBusy(false);
      setError(handleApiError(err));
    }
  }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Admissions" title={pharmacy ? "Pharmacy admission fees" : "Engineering & management admission fees"} steps>
        {pharmacy ? "B.Pharm (including lateral entry), M.Pharm, Pharm.D and Pharm.D (PB)." : "B.Tech (including lateral entry), M.Tech, MCA and MBA."}{" "}
        Enter the applicant's details exactly as in the admission or allotment order, then continue to SBI ePay.
      </PageHero>
      <section className="form-card" aria-labelledby="admission-form-title">
      <h2 id="admission-form-title">Applicant details</h2>
      <p className="form-note">All fields are required unless marked optional.</p>
      <form onSubmit={submit} className="space-y-4">

        {/* NAME */}
        <Input
          label="Full Name"
          value={form.name}
          onChange={(e) => updateField("name", e.target.value)}
          required
        />

        {/* MOBILE */}
        <Input
          label="Mobile Number"
          value={form.mobile}
          maxLength={10}
          onChange={(e) => updateField("mobile", e.target.value)}
          required
        />

        {/* EMAIL */}
        <Input
          label="Email Address"
          type="email"
          value={form.email}
          onChange={(e) => updateField("email", e.target.value)}
          required
        />

        {/* GENDER + DOB */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-sm font-medium">Gender</label>
            <select
              value={form.gender}
              onChange={(e) => updateField("gender", e.target.value)}
              className="mt-1 w-full p-2 border rounded"
              required
            >
              <option value="">Select Gender</option>
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
              <option value="OTHER">Other</option>
            </select>
          </div>

          <Input
            label="Date of Birth"
            type="date"
            value={form.dob}
            onChange={(e) => updateField("dob", e.target.value)}
            required
          />
        </div>

        {/* ADDRESS */}
        <div>
          <label className="text-sm font-medium">Address</label>
          <textarea
            value={form.address}
            onChange={(e) => updateField("address", e.target.value)}
            className="w-full mt-1 p-2 h-20 border rounded"
            required
          ></textarea>
        </div>

        {/* AADHAR */}
        <Input
          label="Aadhar Number"
          maxLength={12}
          value={form.aadhar}
          onChange={(e) => updateField("aadhar", e.target.value)}
          required
        />

        {/* PROGRAMME, ENTRY AND BRANCH (from the shared programme catalog) */}
        <Input
          label="Application / allotment order number"
          placeholder="As printed on your admission or allotment order"
          value={form.applicationNo}
          maxLength={50}
          onChange={(e) => updateField("applicationNo", e.target.value)}
          required
        />
        <Select
          label="Programme"
          value={form.course}
          onChange={(e) => setForm(prev => ({ ...prev, course: e.target.value, entry: "REGULAR", branch: "" }))}
          required
          options={admissionProgrammeOptions(pharmacy)}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {lateral && (
            <Select
              label="Type of entry"
              value={form.entry}
              onChange={(e) => updateField("entry", e.target.value)}
              required
              options={[
                { value: "REGULAR", label: "Regular (I Year)" },
                { value: "LATERAL", label: `Lateral entry (${ROMAN[info.lateralEntryYear - 1]} Year)` },
              ]}
            />
          )}
          {needsBranch && (
            <Input
              label="Branch / specialisation"
              placeholder="As in your allotment order"
              value={form.branch}
              maxLength={100}
              onChange={(e) => updateField("branch", e.target.value)}
              required
            />
          )}
        </div>
        <p className="form-note">{info.name}: {info.years}-year programme{info.scheme === "annual" ? " (annual scheme)" : `, ${info.years * 2} semesters`}{info.internshipYear ? `, including a one-year internship` : ""}.</p>

        {/* CATEGORY */}
        <div>
          <label className="text-sm font-medium">Category</label>
          <select
            value={form.category}
            onChange={(e) => updateField("category", e.target.value)}
            className="mt-1 w-full p-2 border rounded"
            required
          >
            <option value="">Select Category</option>
            <option>OC</option>
            <option>BC-A</option>
            <option>BC-B</option>
            <option>BC-C</option>
            <option>BC-D</option>
            <option>BC-E</option>
            <option>SC</option>
            <option>ST</option>
            <option>EWS</option>
          </select>
        </div>

        {/* AMOUNT */}
        <Input
          label="Amount (INR)"
          type="number"
          value={form.amount}
          onChange={(e) => updateField("amount", e.target.value)}
          required
        />

        <PaySummary amount={form.amount} rows={[["Programme", info.name], ["Entry", lateral && form.entry === "LATERAL" ? `Lateral (${ROMAN[info.lateralEntryYear - 1]} Year)` : "Regular (I Year)"], ["Branch", needsBranch ? form.branch : ""], ["Applicant", form.name]]} />
        {error && <p role="alert" className="form-error">{error}</p>}
        <PaymentMethods />
        <PaymentPolicyConsent />
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          <Icon name="lock" />{busy ? "Starting secure payment…" : payLabel(form.amount)}
        </button>
        <p className="form-foot"><Icon name="shield" /> You will be taken to SBI ePay to complete the payment.</p>
      </form>
      </section>

      {/* SBI FORM AUTO-SUBMIT */}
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

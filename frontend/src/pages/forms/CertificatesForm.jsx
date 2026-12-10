import { PageHero } from "../../components/PageHero";
import { Icon } from "../../components/Icon";
import { PaySummary, payLabel } from "../../components/PaySummary";
import { PROGRAMMES, DEGREE_DOCUMENTS, documentAppliesTo, allProgrammeOptions } from "../../config/catalog";
import React, { useState, useRef, useEffect } from "react";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { Button } from "../../components/Button";
import { isValidHTNo } from "../../utils/validations";
import { initiatePayment } from "../../api/paymentApi";
import { useApiErrorHandler } from "../../api/apiErrors";

export function CertificatesForm() {
  const [ht, setHt] = useState("");
  const [name, setName] = useState("");
  const [fatherName, setFatherName] = useState("");
  const [studyStatus, setStudyStatus] = useState("COMPLETED");
  const [collegeCode, setCollegeCode] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [approvalRef, setApprovalRef] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [programme, setProgramme] = useState("BTECH");
  const [cert, setCert] = useState("OD_Post_Conv");
  const documentOptions = Object.entries(DEGREE_DOCUMENTS)
    .filter(([code]) => documentAppliesTo(code, programme))
    .map(([value, d]) => ({ value, label: d.name }));
  const [amount, setAmount] = useState("");

  const [paymentData, setPaymentData] = useState(null);
  const [busy, setBusy] = useState(false);
  const handleApiError = useApiErrorHandler();
  const [error, setError] = useState("");
  const formRef = useRef(null);

  // Must equal CERTIFICATE_FEES in backend/src/validators/paymentValidator.js (server rejects other amounts).
  const certFees = {
    OD_Post_Conv: 1500,
    OD_Pre_Conv: 3500,
    PC: 250,
    CMM: 250,
    MIGRATION: 600,
    TRANSCRIPTS: 1000,
  };

  const certDescriptions = {
    OD_Post_Conv: "Original Degree Certificate issued to graduates after successful completion of course requirements.",
    OD_Pre_Conv: "Original Degree Certificate issued to graduates after successful completion of course requirements.",
    PC: "Provisional Certificate issued immediately after course completion until OD is available.",
    CMM: "Consolidated Marks Memo summarising all semester marks in one document.",
    MIGRATION: "Required for students seeking admission to another university or institution.",
    TRANSCRIPTS: "Official set of attested academic transcripts for foreign or domestic applications.",
  };

  // Auto-submit form to bank
  useEffect(() => {
    if (paymentData) {
      if (paymentData.method === "GET") {
        window.location.href = paymentData.action;
      } else if (formRef.current) {
        formRef.current.submit();
      }
    }
  }, [paymentData]);

  // Update amount automatically
  useEffect(() => {
    setAmount(certFees[cert] || "");
  }, [cert]);

  async function submit(e) {
    e.preventDefault();

    if (!isValidHTNo(ht)) return setError("Enter a valid hall ticket number.");
    if (!name.trim()) return setError("Name is required.");
    if (mobile && mobile.length !== 10) return setError("Mobile number must be exactly 10 digits.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Enter a valid email address.");
    if (!amount || Number(amount) <= 0) return setError("A valid fee amount is required.");
    if (busy || paymentData) return;
    setBusy(true);
    setError("");

    try {
      const res = await initiatePayment({
        student_roll: ht,
        student_name: name,
        father_name: fatherName,
        study_status: studyStatus,
        college_code: collegeCode,
        college_name: collegeName,
        approval_letter_ref: approvalRef,
        email: email,
        mobile: mobile,
        amount: Number(amount),
        payment_type: "CERTIFICATE",
        payment_category: "CERTIFICATE", // Explicit category
        payment_subtype: cert,
        course: programme,
        remarks: `${DEGREE_DOCUMENTS[cert].name} - ${PROGRAMMES[programme].name}`,
      });

      setPaymentData(res);
    } catch (err) {
      setError(handleApiError(err));
      setBusy(false);
    }
  }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Examination branch" title="Degree certificates & documents" steps>
        Pay for the Original Degree (OD), Provisional Certificate (PC), Consolidated Marks Memo (CMM), migration
        certificate and transcripts. The fee is set by the University for the document you choose.
      </PageHero>

      <div className="notice notice-info">
        <Icon name="info" />
        <div>
          <strong>Before you pay</strong>
          <ul>
            <li>Select the document, then enter a valid JNTU-GV hall ticket number.</li>
            <li>Your name must match University records.</li>
          </ul>
        </div>
      </div>
      <div className="notice notice-warning">
        <Icon name="alert" />
        <span><strong>Tatkal / express certificate services are permanently discontinued.</strong> An incorrect hall ticket
          number or name may lead to the application being rejected without refund.</span>
      </div>

      <div className="form-card">
        <h2>Certificate request</h2>
        <p className="form-note">Fields marked * are required.</p>

        <form onSubmit={submit}>

          <Select
            label="Programme studied"
            required
            value={programme}
            onChange={(e) => {
              const next = e.target.value;
              setProgramme(next);
              if (!documentAppliesTo(cert, next)) setCert("OD_Post_Conv");
            }}
            options={allProgrammeOptions()}
          />
          <Select
            label="Document required"
            required
            value={cert}
            onChange={(e) => setCert(e.target.value)}
            options={documentOptions}
          />

          {/* Description Box */}
          <div className="mt-3 p-4 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-800">
            <strong>About this Certificate:</strong>
            <p className="mt-1 leading-relaxed">{certDescriptions[cert]}</p>
          </div>

          {/* Hallticket */}
          <Input
            label="Hallticket Number"
            placeholder="Ex: 22XX1A1234"
            value={ht}
            onChange={(e) => setHt(e.target.value.toUpperCase())}
            required
          />

          {/* Student Name */}
          <Input
            label="Full Name (As per University Records)"
            placeholder="Enter your full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          {/* Core Student Details */}
          <Input
            label="Father Name (As per SSC)"
            placeholder="Father Name"
            value={fatherName}
            onChange={(e) => setFatherName(e.target.value)}
            required
          />

          <Select
            label="Study Status"
            value={studyStatus}
            onChange={(e) => setStudyStatus(e.target.value)}
            required
            options={[
              { value: "COMPLETED", label: "Completed" },
              { value: "PURSUING", label: "Pursuing" },
              { value: "DISCONTINUED", label: "Discontinued" },
            ]}
          />

          {/* College Details */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="College Code"
              placeholder="Ex: VV"
              value={collegeCode}
              onChange={(e) => setCollegeCode(e.target.value.toUpperCase())}
              required
            />
            <Input
              label="College Name"
              placeholder="College Name"
              value={collegeName}
              onChange={(e) => setCollegeName(e.target.value)}
              required
            />
          </div>

          <Input
            label="University Approval Letter Ref (If any)"
            placeholder="Letter No/Ref ID for special requests"
            value={approvalRef}
            onChange={(e) => setApprovalRef(e.target.value)}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Email Address"
              type="email"
              placeholder="student@example.com"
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

          {/* Amount */}
          <Input
            label="Certificate Fee (INR)"
            type="number"
            value={amount}
            readOnly
            required
          />

          <PaySummary amount={amount} rows={[["Document", DEGREE_DOCUMENTS[cert].name], ["Programme", PROGRAMMES[programme].name], ["Hall ticket", ht], ["Name", name]]} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <PaymentPolicyConsent />
          <Button type="submit" disabled={busy}>{busy ? "Starting secure payment…" : payLabel(amount)}</Button>
        </form>
      </div>

      {/* Hidden auto-submit form */}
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

import { PaySummary, payLabel, pretty } from "../../components/PaySummary";
import React, { useState, useRef, useEffect } from "react";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { Button } from "../../components/Button";
import { isValidHTNo } from "../../utils/validations";
import { parseHTNumber } from "../../utils/htParser";
import { initiatePayment } from "../../api/paymentApi";

export function ExamFeeForm({ pharmacy = false }) {
  const [ht, setHt] = useState("");
  const [name, setName] = useState("");
  const [fatherName, setFatherName] = useState("");
  const [studyStatus, setStudyStatus] = useState("PURSUING");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [manualYear, setManualYear] = useState("I");
  const [manualSem, setManualSem] = useState("I");
  const [examType, setExamType] = useState("REGULAR");
  const [amount, setAmount] = useState("");
  const [parsedInfo, setParsedInfo] = useState(null);

  const [processing, setProcessing] = useState(false);
  const [paymentData, setPaymentData] = useState(null);
  const [formError, setFormError] = useState("");

  const formRef = useRef(null);
  const paymentRequestInProgress = useRef(false);

  // Auto-submit SBI form
  useEffect(() => {
    if (paymentData) {
      if (paymentData.method === "GET") {
        window.location.href = paymentData.action;
      } else if (formRef.current) {
        formRef.current.submit();
      } else {
        paymentRequestInProgress.current = false;
        setPaymentData(null);
        setFormError("We couldn't open SBI ePay. Check transaction history before trying again, or contact support.");
      }
    }
  }, [paymentData]);

  /* Exam fee schedule. MUST equal EXAMINATION_FEES in
     backend/src/validators/paymentValidator.js, or the server rejects the payment
     with "Examination fee does not match the selected fee type".
     TEMPORARY low amounts for live SBI testing; real fees are
     REGULAR 750, SUPPLEMENTARY 360, REVALUATION 1000, RC 300, SHORT_MEMO 50, SPECIAL_SUPPLY 950. */
  const feeChart = {
    REGULAR: 7,
    SUPPLEMENTARY: 1,
    REVALUATION: 1,
    RC: 5,
    SHORT_MEMO: 50,
    SPECIAL_SUPPLY: 9,
  };

  const examDescriptions = {
    REGULAR: "Regular Semester Examination Fee for registered subjects.",
    SUPPLEMENTARY: "Supplementary Fee for backlog subjects.",
    REVALUATION: "Apply for revaluation of answer scripts.",
    RC: "Request for Recounting of marks.",
    SHORT_MEMO: "Short Memo / Marks Extract Fee.",
    SPECIAL_SUPPLY: "Special Supplementary Examination Fee.",
  };

  // Auto parse HT Number
  useEffect(() => {
    if (isValidHTNo(ht)) {
      const parsed = parseHTNumber(ht);
      setParsedInfo(parsed.valid ? parsed : null);
    } else {
      setParsedInfo(null);
    }
  }, [ht]);

  // Auto update fee when exam type changes
  useEffect(() => {
    setAmount(feeChart[examType]);
  }, [examType]);

  async function submit(e) {
    e.preventDefault();
    if (paymentRequestInProgress.current || paymentData) return;

    setFormError("");
    if (!isValidHTNo(ht)) return setFormError("Enter a valid hallticket number to continue.");
    if (pharmacy && parsedInfo?.course !== "B.Pharmacy") {
      return setFormError("Enter a B.Pharmacy hallticket number for this examination fee.");
    }
    if (!pharmacy && parsedInfo?.course === "B.Pharmacy") {
      return setFormError("This hallticket is for B.Pharmacy. Choose B.Pharmacy examinations from the payment services page.");
    }
    // Parsed info is now for display/verification only, not blocking.
    if (!name.trim()) return setFormError("Enter the student's name.");
    if (mobile && mobile.length !== 10) return setFormError("Enter a 10-digit mobile number.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setFormError("Enter a valid email address.");
    if (!amount || Number(amount) <= 0) return setFormError("The fee amount is unavailable. Please contact support.");

    const payload = {
      student_roll: ht,
      student_name: name,
      father_name: fatherName,
      study_status: studyStatus,
      email: email,
      mobile: mobile,
      amount: Number(amount),

      // metadata from parsed HT No
      // metadata
      year: manualYear, // User manually selected year
      semester: manualSem, // User manually selected semester
      college_code: parsedInfo?.collegeCode || "UNKNOWN",
      college_name: parsedInfo?.college || "UNKNOWN",
      branch_code: parsedInfo?.branchCode || "UNKNOWN",
      branch_name: parsedInfo?.branch || "UNKNOWN",
      course: pharmacy ? "B.PHARMACY" : parsedInfo?.course || "UNKNOWN",
      roll_number: parsedInfo?.roll || "UNKNOWN",

      payment_type: "EXAM_FEE",
      payment_subtype: examType,
      payment_category: "UNIVERSITY_EXAMINATION",
      remarks: `${examType} Examination Fee`,
    };

    try {
      paymentRequestInProgress.current = true;
      setProcessing(true);
      const res = await initiatePayment(payload);
      setPaymentData(res);
    } catch (err) {
      if (err.response?.status === 503) {
        setFormError("Online payments are temporarily unavailable. Please try again later.");
      } else if (err.code === "INVALID_GATEWAY_REDIRECT") {
        setFormError("We couldn't open SBI ePay securely. Check transaction history before trying again, or contact support.");
      } else {
        setFormError("We couldn't start your payment. Check transaction history before trying again, or contact support.");
      }
      paymentRequestInProgress.current = false;
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="exam-page">
      <header className="exam-heading">
        <p className="exam-eyebrow">JNTU-GV • Secure fee payment</p>
        <h1>
          {pharmacy ? "B.Pharmacy examination fees" : "Examination fees"}
        </h1>
        <p>
          Enter your student details, review the fee and continue to SBI ePay.
        </p>
        <ol className="exam-steps" aria-label="Payment steps">
          <li className="exam-step-active"><span>1</span> Enter details</li>
          <li><span>2</span> Review fee</li>
          <li><span>3</span> Pay securely</li>
        </ol>
      </header>

      <div className="exam-layout">
        <section className="exam-form-card" aria-labelledby="exam-form-title">
          <h2 id="exam-form-title">Student and examination details</h2>
          <p className="exam-form-intro">Fields marked with * are required.</p>

          <form onSubmit={submit} onChange={() => setFormError("")}>
            {formError && <p className="exam-error" role="alert">{formError}</p>}

            <fieldset className="exam-fieldset">
              <legend>Student information</legend>
              <Input
                label="Hallticket number *"
                placeholder="e.g. 22XX1A1234"
                value={ht}
                onChange={(e) => setHt(e.target.value.toUpperCase())}
                autoComplete="off"
                required
              />

              {parsedInfo && (
                <div className="exam-student-preview" role="status">
                  <strong>Hallticket details (auto-detected)</strong>
                  <dl>
                    <div><dt>College</dt><dd>{parsedInfo.college}</dd></div>
                    <div><dt>Branch</dt><dd>{parsedInfo.branch}</dd></div>
                    <div><dt>Course</dt><dd>{parsedInfo.course}</dd></div>
                    <div><dt>Admission year</dt><dd>20{parsedInfo.year}</dd></div>
                  </dl>
                </div>
              )}

              <div className="exam-form-grid">
                <Input
                  label="Student name *"
                  placeholder="Enter full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  required
                />
                <Input
                  label="Father's name *"
                  placeholder="Enter father's name"
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  required
                />
              </div>

              <Select
                label="Study status *"
                value={studyStatus}
                onChange={(e) => setStudyStatus(e.target.value)}
                required
                options={[
                  { value: "PURSUING", label: "Pursuing" },
                  { value: "COMPLETED", label: "Completed" },
                  { value: "DISCONTINUED", label: "Discontinued" },
                ]}
              />

              <div className="exam-form-grid">
                <Input
                  label="Email address *"
                  type="email"
                  placeholder="student@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
                <Input
                  label="Mobile number *"
                  type="tel"
                  inputMode="numeric"
                  placeholder="10-digit mobile number"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  autoComplete="tel-national"
                  required
                />
              </div>
            </fieldset>

            <fieldset className="exam-fieldset">
              <legend>Examination information</legend>
              <div className="exam-form-grid">
                <Select
                  label="Present year *"
                  value={manualYear}
                  onChange={(e) => setManualYear(e.target.value)}
                  required
                  options={[
                    { value: "I", label: "I Year" },
                    { value: "II", label: "II Year" },
                    { value: "III", label: "III Year" },
                    { value: "IV", label: "IV Year" },
                  ]}
                />
                <Select
                  label="Present semester *"
                  value={manualSem}
                  onChange={(e) => setManualSem(e.target.value)}
                  required
                  options={[
                    { value: "I", label: "I Semester" },
                    { value: "II", label: "II Semester" },
                  ]}
                />
              </div>

              <Select
                label="Examination type *"
                value={examType}
                onChange={(e) => setExamType(e.target.value)}
                required
                options={[
                  { value: "REGULAR", label: "Regular examination" },
                  { value: "SUPPLEMENTARY", label: "Supplementary" },
                  { value: "REVALUATION", label: "Revaluation" },
                  { value: "RC", label: "Recounting (RC)" },
                  { value: "SHORT_MEMO", label: "Short memo" },
                  { value: "SPECIAL_SUPPLY", label: "Special supplementary" },
                ]}
              />
              <p className="exam-description"><strong>About this fee:</strong> {examDescriptions[examType]}</p>
            </fieldset>

            <PaySummary amount={amount} rows={[["Examination", pretty(examType)], ["Hall ticket", ht], ["Student", name]]} />
            <PaymentPolicyConsent />
            <Button
              type="submit"
              className="exam-submit"
              loading={processing}
              loadingText="Connecting to SBI ePay…"
              disabled={processing || Boolean(paymentData)}
            >
              {paymentData ? "Redirecting to SBI ePay…" : payLabel(amount)}
            </Button>
            {paymentData && (
              <p className="exam-redirect-status" role="status" aria-live="polite">
                Redirecting to SBI ePay securely. Please wait…
              </p>
            )}
          </form>
        </section>

        <aside className="exam-aside" aria-label="Fee and payment information">
          <section className="exam-summary">
            <p className="exam-summary-kicker">Your selection</p>
            <h2>Payment summary</h2>
            <dl>
              <div><dt>Examination type</dt><dd>{examType.replaceAll("_", " ")}</dd></div>
              <div className="exam-total"><dt>Fee amount</dt><dd>₹{amount || "—"}</dd></div>
            </dl>
            <p>Confirm the details above before continuing to the bank’s secure payment page.</p>
          </section>
          <section className="exam-guidance">
            <h2>Before you continue</h2>
            <ul>
              <li>Enter your hallticket number exactly as shown in University records.</li>
              <li>Supplementary fees may apply per subject.</li>
              <li>Keep the transaction reference after returning from SBI ePay.</li>
            </ul>
            <p className="exam-guidance-warning">Incorrect details may delay examination processing. Review your information before payment.</p>
          </section>
        </aside>
      </div>

      {paymentData?.method === "POST" && (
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

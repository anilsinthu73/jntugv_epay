import { PageHero } from "../../components/PageHero";
import { Icon } from "../../components/Icon";
import { PaySummary, payLabel, pretty } from "../../components/PaySummary";
import React, { useState, useRef, useEffect } from "react";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { PaymentMethods } from "../../components/PaymentMethods";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { initiatePayment } from "../../api/paymentApi";
import { useApiErrorHandler } from "../../api/apiErrors";
import { parseHTNumber } from "../../utils/htParser";

export function PhDFeeForm() {
  const handleApiError = useApiErrorHandler();
  const [error, setError] = useState("");
  const [regNo, setRegNo] = useState("");
  const [name, setName] = useState("");
  const [fatherName, setFatherName] = useState("");
  const [studyStatus, setStudyStatus] = useState("PURSUING");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [department, setDepartment] = useState("");
  const [feeType, setFeeType] = useState("");
  const [amount, setAmount] = useState("");

  const [processing, setProcessing] = useState(false);
  const [paymentData, setPaymentData] = useState(null);

  const formRef = useRef(null);

  const feeDescriptions = {
    ADMISSION: "Initial admission fee at the time of joining Ph.D.",
    TUITION: "Semester/Yearly research tuition fee.",
    EXAMINATION: "Ph.D. course work or semester exam fee.",
    PROGRESS_SEMINAR: "Fee for conducting progress seminar presentations.",
    THESIS_SUBMISSION: "Fee for submitting full Ph.D. thesis.",
    RESUBMISSION: "Fee for re-submitting revised thesis.",
    VIVA_VOCE: "Fee for Ph.D. Viva-Voce and evaluation.",
    LATE_FEE: "Penalty/late fee for delay in academic procedures.",
    OTHERS: "Other misc. payments approved by the University.",
  };

  const departmentsList = [
    "CSE",
    "ECE",
    "EEE",
    "ME",
    "CE",
    "Chem",
    "Maths",
    "Physics",
    "Chemistry",
    "Management",
  ];

  // Auto-submit SBI Form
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

    if (!regNo.trim()) return setError("Registration Number is required.");

    // Strict Ph.D Validation
    const parsed = parseHTNumber(regNo);
    if (!parsed.valid) return setError("Invalid Registration Number.");
    if (parsed.course !== "Ph.D Program") {
      return setError(`This portal is for Ph.D. Scholars only. Your ID indicates: ${parsed.course}`);
    }

    if (!feeType) return setError("Please select fee type.");
    if (!amount) return setError("Amount must not be empty.");

    const payload = {
      student_roll: regNo,
      student_name: name,
      father_name: fatherName,
      study_status: studyStatus,
      email: email,
      mobile: mobile,
      department,
      fee_type: feeType,
      amount: Number(amount),
      payment_category: "PHD_FEE",
      remarks: `PhD - ${feeType}`,
    };

    try {
      setError("");
      setProcessing(true);
      const resp = await initiatePayment(payload);
      setPaymentData(resp);
    } catch (err) {
      setError(handleApiError(err));
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Research & Development" title="Ph.D. scholar fees" steps>
        Registration, tuition and semester fees for research scholars of JNTU-GV.
      </PageHero>

      <div className="notice notice-info">
        <Icon name="info" />
        <div>
          <strong>Before you pay</strong>
          <ul>
            <li>Enter your official Ph.D. registration number and select the correct department and fee type.</li>
            <li>Make sure the amount matches the latest circular. Payments are verified by the Research Cell.</li>
            <li>Incorrect details may delay academic processing.</li>
          </ul>
        </div>
      </div>

      <div className="form-card">
        <form onSubmit={submit} className="space-y-4">

          {/* Registration Number */}
          <Input
            label="Ph.D Registration Number"
            placeholder="e.g., PHD20CSE001"
            value={regNo}
            onChange={(e) => setRegNo(e.target.value.toUpperCase())}
            required
          />

          {/* Scholar Name */}
          <Input
            label="Scholar Name"
            placeholder="Enter full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Father Name"
              placeholder="Father's Name"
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
                { value: "PURSUING", label: "Pursuing" },
                { value: "COMPLETED", label: "Completed" },
                { value: "DISCONTINUED", label: "Discontinued" },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Email Address"
              type="email"
              placeholder="scholar@jntugv.edu.in"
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

          {/* Department */}
          <Select
            label="Department"
            required
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            options={[
              { value: "", label: "Select Department" },
              ...departmentsList.map((d) => ({ value: d, label: d })),
            ]}
          />

          {/* Fee Type */}
          <Select
            label="Fee Type"
            required
            value={feeType}
            onChange={(e) => setFeeType(e.target.value)}
            options={[
              { value: "", label: "Select Fee Type" },
              ...Object.keys(feeDescriptions).map((d) => ({
                value: d,
                label: d.replace(/_/g, " "),
              })),
            ]}
          />

          {/* Description */}
          {feeType && (
            <div className="bg-purple-50 border border-purple-200 text-purple-900 p-3 rounded-lg text-sm">
              <strong>Description:</strong>
              <p>{feeDescriptions[feeType]}</p>
            </div>
          )}

          {/* Amount */}
          <Input
            label="Fee Amount (INR)"
            type="number"
            placeholder="Enter amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />

          <PaySummary amount={amount} rows={[["Fee type", pretty(feeType)], ["Department", department], ["Registration no.", regNo]]} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <PaymentMethods />
          <PaymentPolicyConsent />
          <Button type="submit" disabled={processing}>
            {processing ? "Starting secure payment…" : payLabel(amount)}
          </Button>
        </form>
      </div>

      {/* Auto Submit SBI Form */}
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

import React, { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { Button } from "../../components/Button";
import { PaymentPolicyConsent } from "../../components/PaymentPolicyConsent";
import { PageHero } from "../../components/PageHero";
import { Icon } from "../../components/Icon";
import { PaySummary, payLabel } from "../../components/PaySummary";
import { NotFound } from "../NotFound";
import { CERTIFICATE_COURSES, batchOptions } from "../../config/catalog";
import { initiatePayment } from "../../api/paymentApi";

// /certificate-courses: one card per course in backend/src/config/programmes.json → certificateCourses.
export function CertificateCoursesIndex() {
  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Certificate programmes" title="Certificate course fees">
        Choose your certificate programme. Each course has its own payment page; pay the fee stated in that
        course's notice for your batch.
      </PageHero>
      <ul className="service-grid">
        {CERTIFICATE_COURSES.map(course => (
          <li key={course.code}>
            <Link className="service-card" to={`/certificate-courses/${course.slug}`}>
              <span className="service-icon"><Icon name="course" /></span>
              <strong>{course.name}</strong>
              <p>Course fee payment · batch-wise</p>
              <span className="go">Pay now →</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// /certificate-courses/:slug: the payment page for one course.
export function CertificateCourseForm() {
  const { slug } = useParams();
  const course = CERTIFICATE_COURSES.find(c => c.slug === slug);
  const batches = batchOptions();
  const bankForm = useRef(null);
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [amount, setAmount] = useState("");
  const [batch, setBatch] = useState(batches[1].value);

  useEffect(() => {
    if (payment) bankForm.current.submit();
  }, [payment]);

  if (!course) return <NotFound />;

  async function submit(event) {
    event.preventDefault();
    if (busy || payment) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      setPayment(await initiatePayment({
        student_roll: fields.student_roll.trim().toUpperCase(),
        student_name: fields.student_name.trim(),
        email: fields.email.trim(),
        mobile: fields.mobile.trim(),
        course: course.code,
        year: batch,
        amount: Number(fields.amount),
        payment_category: "PGCP_COURSE",
        payment_type: "CERTIFICATE_COURSE",
        payment_subtype: course.code,
        remarks: `${course.name} - ${batch} batch`,
      }));
    } catch (err) {
      const status = err.response?.status;
      setError(status === 503
        ? "Payments for this course are not open at the moment. Please try again later."
        : err.response?.data?.details?.[0]?.message || err.response?.data?.error || "Unable to start the course payment.");
      setBusy(false);
    }
  }

  return (
    <div className="form-page">
      <PageHero eyebrow="JNTU-GV · Certificate programme" title={course.name} steps>
        Pay the {course.name} course fee for your batch, as stated in the course notice.
      </PageHero>
      <div className="form-card">
        <h2>Participant details</h2>
        <p className="form-note">All fields are required. Use the details you gave when registering for the course.</p>
        <form onSubmit={submit}>
          <div className="exam-form-grid">
            <Input name="student_name" label="Participant name" maxLength={100} required />
            <Input name="student_roll" label="Registration / application number" maxLength={50} required />
            <Input name="email" label="Email" type="email" maxLength={100} required />
            <Input name="mobile" label="Mobile" type="tel" inputMode="numeric" pattern="[0-9]{10}" maxLength={10}
              title="10-digit mobile number" required />
          </div>
          <Select label="Batch (academic year)" value={batch} onChange={e => setBatch(e.target.value)} required options={batches} />
          <Input name="amount" label="Course fee as notified (₹)" type="number" min="1" step="0.01" required
            onChange={e => setAmount(e.target.value)} />
          <PaySummary amount={amount} rows={[["Course", course.name], ["Batch", batch]]} />
          <PaymentPolicyConsent />
          {error && <p role="alert" className="form-error">{error}</p>}
          <Button type="submit" disabled={busy}><Icon name="lock" />{busy ? "Starting secure payment…" : payLabel(amount)}</Button>
          <p className="form-foot"><Icon name="shield" /> You will be taken to SBI ePay to complete the payment.</p>
        </form>
        <p className="form-foot"><Link to="/certificate-courses">← All certificate programmes</Link></p>
      </div>
      {payment && <form hidden ref={bankForm} method={payment.method} action={payment.action}>
        {Object.entries(payment.fields).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
      </form>}
    </div>
  );
}

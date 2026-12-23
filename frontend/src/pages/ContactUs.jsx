import { PageHero } from "../components/PageHero";
import React, { useState } from "react";
import { Input } from "../components/Input";
import { Button } from "../components/Button";
import { EscalationLevels } from "../components/EscalationLevels";
import { Icon } from "../components/Icon";

export function ContactUs() {
  const [name, setName] = useState("");
  const [mail, setMail] = useState("");
  const [msg, setMsg] = useState("");

  function submit(e) {
    e.preventDefault();
    const body = encodeURIComponent(`${msg}\n\n${name}\nReply email: ${mail}`);
    window.location.href = `mailto:support.epay@jntugv.edu.in?subject=Payment%20enquiry&body=${body}`;
  }

  return (
    <div className="max-w-5xl mx-auto">
      <PageHero eyebrow="JNTU-GV · Support" title="Contact support">
        Raise an issue first with the portal or section you applied through; write to E-Pay Support about the payment
        itself, with your order reference. Never share
        card details, PINs or OTPs.
      </PageHero>

      <section className="info-card escalation-card" aria-labelledby="where-to-raise">
        <h2 id="where-to-raise">Where to raise an issue</h2>
        <EscalationLevels />
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">

        {/* LEFT: CONTACT FORM */}
        <div className="bg-white p-6 rounded-xl border shadow-sm">
          <h3 className="text-lg font-semibold text-gray-900 mb-1">Write to E-Pay Support (Level 2)</h3>
          <p className="text-sm text-slate-600 mb-4">For the payment itself: money debited but not shown as paid, a pending status or a duplicate payment.</p>

          <form onSubmit={submit} className="space-y-4">
            <Input
              label="Your Name"
              placeholder="Enter your full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />

            <Input
              label="Email Address"
              type="email"
              placeholder="example@gmail.com"
              value={mail}
              onChange={(e) => setMail(e.target.value)}
              required
            />

            <div>
              <label htmlFor="support-message" className="block text-sm font-medium mb-1">Message</label>
              <textarea
                id="support-message"
                rows="4"
                value={msg}
                onChange={(e) => setMsg(e.target.value)}
                className="w-full border rounded-lg p-2 focus:ring-2 focus:ring-blue-200"
                placeholder="Describe your issue or enquiry..."
                required
              />
            </div>

            <p className="text-sm text-slate-600">Include your transaction reference. Keep passwords, card numbers and OTPs private.</p>
            <Button className="w-full">Open enquiry in email app</Button>
          </form>
        </div>

        {/* RIGHT: CONTACT DETAILS */}
        <div className="bg-white p-6 rounded-xl border shadow-sm">
          <h3 className="text-lg font-semibold text-gray-900 mb-4">University Contact</h3>

          <div className="space-y-3 text-sm text-gray-700">
            <p>
              <strong>Jawaharlal Nehru Technological University Gurajada (JNTU-GV)</strong><br />
              Dwarapudi, Vizianagaram – 535003, Andhra Pradesh, India
            </p>

            <p className="contact-line">
              <Icon name="phone" /><span><strong>Phone:</strong> +91-08922-24316</span>
            </p>
            <p className="contact-line">
              <Icon name="mail" /><span><strong>Email:</strong> <a href="mailto:support.epay@jntugv.edu.in">support.epay@jntugv.edu.in</a></span>
            </p>
            <p className="contact-line">
              <Icon name="clock" /><span><strong>Office hours:</strong><br />Monday – Saturday: 10:00 AM to 5:00 PM</span>
            </p>

            <p className="pt-1">
              <strong>Escalation (Level 3):</strong> the Registrar, JNTU-GV, at the address above, after Levels 1 and 2.
            </p>
          </div>

        </div>

      </div>
    </div>
  );
}

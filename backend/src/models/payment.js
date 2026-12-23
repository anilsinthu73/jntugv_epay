module.exports = (sequelize, DataTypes) => {
  const Payment = sequelize.define("Payment", {
    transaction_id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    merchantTxnId: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: true,
    },
    payment_category: {
      type: DataTypes.STRING(50), // CERTIFICATE, PHD_FEE, ADMISSION … (older rows: UNIVERSITY_EXAMINATION)
      allowNull: false,
    },
    payment_type: {
      type: DataTypes.STRING(100), // REGULAR, SUPPLEMENTARY, OD, CMM etc
      allowNull: true
    },
    // Student Core Details
    student_roll: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    student_name: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    father_name: { type: DataTypes.STRING(150), allowNull: true },
    study_status: { type: DataTypes.STRING(100), allowNull: true }, // e.g., "PURSUING", "COMPLETED"
    email: { type: DataTypes.STRING(100) },
    mobile: { type: DataTypes.STRING(20) },

    // Academic Details
    college_code: { type: DataTypes.STRING(50) },
    college_name: { type: DataTypes.STRING(255) },
    branch_code: { type: DataTypes.STRING(50) },
    branch_name: { type: DataTypes.STRING(150) },
    course: { type: DataTypes.STRING(100) }, // B.Tech, M.Tech, PhD
    current_year: { type: DataTypes.STRING(20) }, // I, II, III etc
    semester: { type: DataTypes.STRING(20) },     // I, II

    // Financials
    amount: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    currency: { type: DataTypes.STRING(10), defaultValue: "INR" },

    // Status & Gateway
    status: {
      // CANCELLED: the student cancelled (our page or SBI's); EXPIRED: never paid, closed by the sweep.
      type: DataTypes.ENUM('INITIATED', 'PENDING', 'SUCCESS', 'FAILED', 'REFUNDED', 'CANCELLED', 'EXPIRED'),
      defaultValue: "INITIATED",
    },
    bankTxnId: { type: DataTypes.STRING(100) },
    payment_mode: { type: DataTypes.STRING(50) }, // DEBIT_CARD, UPI, etc - from gateway
    gateway_response: { type: DataTypes.TEXT }, // Full JSON response for audit
    remarks: { type: DataTypes.STRING(255) }, // what was paid for (course + batch, hostel room, challan purpose)
    // A partner's Rs.1-10 test payment (a real SBI payment, kept for reconciliation; never counts as the fee).
    // Added by migrations/2026-12-23-payments-is-test.sql.
    is_test: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },

    // Orders started by a partner portal (e.g. EXAMS = exams.jntugv.edu.in); null for this portal's own forms.
    partner_id: { type: DataTypes.STRING(32) },
    partner_ref: { type: DataTypes.STRING(64) },        // the partner's application / order number
    partner_return_url: { type: DataTypes.STRING(255) }, // where the student is sent after payment

    // Timestamps handled by Sequelize (createdAt, updatedAt)
  }, {
    tableName: 'payments',
    timestamps: true,
    indexes: [{ fields: ["partner_id", "partner_ref"] }, { fields: ["status", "createdAt"] }, { fields: ["is_test", "createdAt"] }]
  });

  // Frozen at creation: the amount the partner signed (or this portal's fee), its currency and the order's
  // identity. SBI is sent exactly this amount, and SBI's double verification must match it. No code path may
  // change them afterwards; a new amount needs a new order (a partner's new request supersedes unpaid links).
  Payment.FROZEN_FIELDS = Object.freeze(["merchantTxnId", "amount", "currency", "payment_category", "partner_id", "partner_ref", "is_test"]);
  const refuse = fields => {
    const touched = fields.filter(f => Payment.FROZEN_FIELDS.includes(f));
    if (touched.length) {
      const error = new Error(`Payment fields are frozen after creation: ${touched.join(", ")}`);
      error.code = "PAYMENT_FROZEN";
      throw error;
    }
  };
  Payment.addHook("beforeBulkUpdate", options => refuse(Object.keys(options.attributes || {})));
  Payment.addHook("beforeUpdate", instance => refuse(instance.changed() || []));

  return Payment;
};

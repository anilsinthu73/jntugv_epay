const path = require("path");
require("dotenv").config({
  path: [path.resolve(__dirname, "../.env"), path.resolve(__dirname, ".env")],
});
require("./src/config/production").validateProductionConfig();
const express = require("express");
const helmet = require("helmet");
const bodyParser = require("body-parser");
const { sequelize } = require("./src/models");
const logger = require("./src/utils/logger");

const paymentRoutes = require("./src/routes/payments");
const systemRoutes = require("./src/routes/system");
const adminRoutes = require("./src/routes/admin");
const apiMetrics = require("./src/services/apiMetrics");

const app = express();

// Security
app.use(helmet({
  referrerPolicy: { policy: "origin" },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"], // Scripts are self-only (we removed inline)
      formAction: [
        "'self'",
        "https://pay.jntugv.edu.in",
        "https://epay.sbi.bank.in",
      ], // Allow POST to frontend and SBIePay domains
      connectSrc: ["'self'"],
      imgSrc: [
        "'self'",
        "data:",
        "https://epay.sbi.bank.in",
        "https://*.sbi",
        "https://*.sbi.co.in",
        "https://*.sbiepay.sbi",
        "https://*.sbiepay.com"
      ],
      fontSrc: [
        "'self'",
        "https:",
        "data:"
      ]
    }
  }
}));
app.disable("x-powered-by");
// Keep the exact request bytes: partner portals sign the raw JSON body (src/utils/partnerAuth.js).
app.use(bodyParser.json({ limit: "32kb" }));
app.use(bodyParser.urlencoded({ extended: true, limit: "32kb" }));
if (process.env.NODE_ENV !== "production") app.use(require("morgan")(":method :status :response-time ms"));

// API Routes (every /api request is counted for the admin panel's traffic view)
app.use(apiMetrics.middleware);
app.use("/api/payment", paymentRoutes);
app.use("/api/system", systemRoutes);
app.use("/api/admin", adminRoutes);

// Root
app.get("/", (req, res) => {
  res.json({ ok: true, app: "jntugv-payments-backend" });
});

// Every API error is JSON with a stable `code`, so the frontend can show the matching error page.
app.use((req, res) => res.status(404).json({ error: "Not found.", code: "NOT_FOUND" }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number(err.status || err.statusCode) || 500;
  if (status >= 500) logger.error("request.failed", { errorName: err.name, errorCode: err.code });
  const reply = status === 413 ? { error: "Request too large.", code: "PAYLOAD_TOO_LARGE" }
    : status === 400 ? { error: "Malformed request.", code: "BAD_REQUEST" }
      : status < 500 ? { error: "Request not accepted.", code: "REQUEST_REJECTED" }
        : { error: "Internal server error.", code: "SERVER_ERROR" };
  res.status(status >= 400 && status < 600 ? status : 500).json(reply);
});

const https = require("https");
const fs = require("fs");

/* eslint-disable security/detect-non-literal-fs-filename */
async function getSslCredentials() {
  const certPath = path.resolve(__dirname, "certs");
  const keyFile = path.resolve(certPath, "key.pem");
  const certFile = path.resolve(certPath, "cert.pem");

  if (fs.existsSync(keyFile) && fs.existsSync(certFile)) {
    return {
      key: fs.readFileSync(keyFile),
      cert: fs.readFileSync(certFile)
    };
  }

  throw new Error("Install the backend TLS key and certificate in backend/certs before starting.");
}
/* eslint-enable security/detect-non-literal-fs-filename */

// Start Server
const PORT = process.env.PORT || 4000;

(async () => {
  try {
    await sequelize.authenticate();
    logger.info("database.connected");
    // Admin panel tables: created if missing (never altered or dropped here).
    const db = require("./src/models");
    for (const name of ["AdminUser", "AdminSession", "AdminAudit", "PortalSetting", "MaintenanceWindow", "NotificationContact", "MailLog", "ApiMetric", "PartnerNotification", "PayerMail", "ApiMiss"]) {
      await db[name].sync();
    }
    await require("./src/services/adminSchema").ensureAdminSchema();


    const sslOptions = await getSslCredentials();

    // Bind to loopback: only nginx (same host) should reach the API directly.
    const HOST = process.env.HOST || "127.0.0.1";
    https.createServer(sslOptions, app).listen(PORT, HOST, () => {
      logger.info("server.started", { port: PORT, host: HOST });
      // Closes abandoned payments and re-checks pending ones with SBI (docs/payment-lifecycle-policy.md).
      if (process.env.NODE_ENV !== "test") {
        require("./src/services/paymentSweep").start();
        require("./src/services/maintenance").start();
        // Sends each final partner result to the partner's server too, with retries (PARTNER_<ID>_NOTIFY_URL).
        require("./src/services/partnerNotify").start();
        // Mails each paid order's confirmation to the payer from the support mailbox (PAYER_MAIL_SINCE).
        require("./src/services/payerMail").start();
        apiMetrics.start();
        const pruneMetrics = () => apiMetrics.prune().catch(() => {});
        setInterval(pruneMetrics, 24 * 3600000).unref();
      }
    });
  } catch (err) {
    logger.error("server.startup.failed", {
      errorName: err.name,
      errorCode: err.code,
    });
    process.exit(1);
  }
})();


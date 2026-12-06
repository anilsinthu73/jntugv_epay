require("dotenv").config({ path: __dirname + '/.env' });
require("./src/config/production").validateProductionConfig();
const express = require("express");
const helmet = require("helmet");
const bodyParser = require("body-parser");
const { sequelize } = require("./src/models");

const paymentRoutes = require("./src/routes/payments");
const systemRoutes = require("./src/routes/system");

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
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
if (process.env.NODE_ENV !== "production") app.use(require("morgan")(":method :status :response-time ms"));

// API Routes
app.use("/api/payment", paymentRoutes);
app.use("/api/system", systemRoutes);



// Root
app.get("/", (req, res) => {
  res.json({ ok: true, app: "jntugv-payments-backend" });
});

const https = require("https");
const fs = require("fs");
const path = require("path");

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
    console.log("MySQL connected");


    const sslOptions = await getSslCredentials();

    https.createServer(sslOptions, app).listen(PORT, () => {
      console.log("Secure Backend running on port", PORT);
    });
  } catch (err) {
    console.error("Startup error", err);
    process.exit(1);
  }
})();


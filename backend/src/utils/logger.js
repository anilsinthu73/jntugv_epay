const { createLogger, format, transports } = require("winston");
const { BufferTransport } = require("./logBuffer");

module.exports = createLogger({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === "production" ? "info" : "debug"),
  format: format.combine(format.timestamp(), format.json()),
  defaultMeta: { service: "jntugv-payments" },
  // Console (PM2 log files) and the admin panel's System log (recent events, in memory).
  transports: [new transports.Console(), new BufferTransport()],
});

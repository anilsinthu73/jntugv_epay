const { createLogger, format, transports } = require("winston");

module.exports = createLogger({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === "production" ? "info" : "debug"),
  format: format.combine(format.timestamp(), format.json()),
  defaultMeta: { service: "jntugv-payments" },
  transports: [new transports.Console()],
});

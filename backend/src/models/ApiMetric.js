// API traffic per hour: one row per (hour, route, outcome). Written in batches every minute.
module.exports = (sequelize, DataTypes) => sequelize.define("ApiMetric", {
  hour: { type: DataTypes.DATE, allowNull: false },
  route: { type: DataTypes.STRING(64), allowNull: false },   // e.g. payment.initiate, partner.initiate
  partner_id: { type: DataTypes.STRING(32), allowNull: false, defaultValue: "" },
  status: { type: DataTypes.SMALLINT, allowNull: false },
  code: { type: DataTypes.STRING(48), allowNull: false, defaultValue: "" }, // error code, e.g. PARTNER_DECRYPT
  hits: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  total_ms: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
  max_ms: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
}, { tableName: "api_metrics", timestamps: false,
  indexes: [{ unique: true, name: "api_metrics_bucket", fields: ["hour", "route", "partner_id", "status", "code"] }] });

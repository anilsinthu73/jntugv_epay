// The address and reason of refused or failed API requests (status 400 and above), per hour, for the admin
// traffic audit (click a bar). Counts only: never the client's IP address, a request body or a query string.
// A matched route is stored by its pattern (/api/payment/status/:merchantTxnId), an unknown one by its path.
module.exports = (sequelize, DataTypes) => sequelize.define("ApiMiss", {
  hour: { type: DataTypes.DATE, allowNull: false },
  method: { type: DataTypes.STRING(8), allowNull: false },
  path: { type: DataTypes.STRING(128), allowNull: false },
  route: { type: DataTypes.STRING(64), allowNull: false },
  partner_id: { type: DataTypes.STRING(32), allowNull: false, defaultValue: "" },
  status: { type: DataTypes.SMALLINT, allowNull: false },
  code: { type: DataTypes.STRING(48), allowNull: false, defaultValue: "" },
  hits: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
}, { tableName: "api_misses", timestamps: false,
  indexes: [{ unique: true, name: "api_misses_bucket", fields: ["hour", "method", "path", "partner_id", "status", "code"] }] });

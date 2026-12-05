const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");

// Local sandbox receipts expire on restart unless a persistent key is configured.
const key = process.env.RECEIPT_SIGNING_KEY || randomBytes(32);
const name = id => "receipt_" + id;
const signature = id => createHmac("sha256", key).update(id).digest("hex");

exports.issueReceipt = (res, id) => res.cookie(name(id), signature(id), {
  httpOnly: true, secure: true, sameSite: "lax", path: "/api/payment"
});

exports.canReadReceipt = (req, id) => {
  if (!/^JNTUGV[a-z0-9]{1,64}$/i.test(id)) return false;
  const prefix = name(id) + "=";
  const token = (req.headers.cookie || "").split(";").map(value => value.trim())
    .find(value => value.startsWith(prefix))?.slice(prefix.length);
  return /^[a-f0-9]{64}$/.test(token || "") &&
    timingSafeEqual(Buffer.from(signature(id)), Buffer.from(token));
};

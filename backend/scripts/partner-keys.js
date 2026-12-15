#!/usr/bin/env node
// Key management for partner portals (see docs/partner-key-policy.md). Never prints a private key.
//
//   node scripts/partner-keys.js status                       list every key and its key ID (thumbprint)
//   node scripts/partner-keys.js generate-pay [--next]        create this portal's sign + enc key pairs
//   node scripts/partner-keys.js promote-pay                  rotation: next keys become current (old kept as .retired)
//   node scripts/partner-keys.js add-partner <ID> <sign.pub.pem> <enc.pub.pem> [--next]
//                                                             install a partner's public keys
//   node scripts/partner-keys.js promote-partner <ID>         rotation: the partner's next keys become current
//   node scripts/partner-keys.js remove-partner <ID>          revoke: the partner is switched off at once
//
// Keys live in PARTNER_KEYS_DIR (default backend/keys), outside Git; private keys are written with mode 0600.
const fs = require("node:fs");
const path = require("node:path");
const { generateKeyPairSync, createPublicKey } = require("node:crypto");
const { PARTNERS, keyId, publicJwks } = require("../src/utils/partnerAuth");

const root = process.env.PARTNER_KEYS_DIR || path.join(__dirname, "../keys");
const payDir = path.join(root, "pay");
const partnerDir = id => path.join(root, "partners", id);
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
}

function describe(file) {
  if (!fs.existsSync(file)) return null;
  const pem = fs.readFileSync(file, "utf8");
  const pub = createPublicKey(pem); // also accepts a private key PEM
  return `${path.basename(file).padEnd(20)} kid ${keyId(pub)}`;
}

function status() {
  console.log(`Key directory: ${root}\n\nThis portal (pay):`);
  for (const name of ["sign.pem", "enc.pem", "sign.next.pem", "enc.next.pem"]) {
    console.log("  " + (describe(path.join(payDir, name)) || `${name.padEnd(20)} (none)`));
  }
  for (const id of Object.keys(PARTNERS)) {
    console.log(`\nPartner ${id}:`);
    for (const name of ["sign.pub.pem", "enc.pub.pem", "sign.next.pub.pem", "enc.next.pub.pem"]) {
      console.log("  " + (describe(path.join(partnerDir(id), name)) || `${name.padEnd(20)} (none)`));
    }
  }
}

function generatePay(next) {
  ensureDir(payDir);
  const suffix = next ? ".next" : "";
  for (const use of ["sign", "enc"]) {
    const file = path.join(payDir, `${use}${suffix}.pem`);
    if (fs.existsSync(file)) fail(`${file} already exists; it is not overwritten. Use rotation (--next / promote-pay).`);
  }
  for (const use of ["sign", "enc"]) {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const file = path.join(payDir, `${use}${suffix}.pem`);
    fs.writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
    console.log(describe(file));
  }
  console.log("\nPublic keys for partners (also served at https://pay.jntugv.edu.in/api/payment/partner/jwks.json):");
  console.log(JSON.stringify(publicJwks(), null, 2));
}

function promote(dir, names) {
  for (const [next, current] of names) {
    if (!fs.existsSync(path.join(dir, next))) fail(`${path.join(dir, next)} does not exist.`);
  }
  for (const [next, current] of names) {
    const cur = path.join(dir, current);
    if (fs.existsSync(cur)) fs.renameSync(cur, `${cur}.retired-${stamp()}`);
    fs.renameSync(path.join(dir, next), cur);
    console.log(describe(cur));
  }
}

function addPartner(id, signFile, encFile, next) {
  if (!Object.hasOwn(PARTNERS, id)) fail(`Unknown partner ${id}. Known: ${Object.keys(PARTNERS).join(", ")}`);
  if (!signFile || !encFile) fail("Give the partner's signing and encryption public key files.");
  const dir = partnerDir(id);
  ensureDir(dir);
  const suffix = next ? ".next" : "";
  for (const [src, use] of [[signFile, "sign"], [encFile, "enc"]]) {
    const pem = fs.readFileSync(src, "utf8");
    if (/PRIVATE KEY/.test(pem)) fail(`${src} is a PRIVATE key. Ask the partner for the public key only; a private key that left its server must be replaced.`);
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") fail(`${src} must be an EC P-256 key.`);
    const file = path.join(dir, `${use}${suffix}.pub.pem`);
    if (fs.existsSync(file)) fail(`${file} already exists. Install new keys with --next, then promote-partner.`);
    fs.writeFileSync(file, key.export({ type: "spki", format: "pem" }), { mode: 0o644, flag: "wx" });
    console.log(describe(file));
  }
  const sign = createPublicKey(fs.readFileSync(signFile, "utf8"));
  const enc = createPublicKey(fs.readFileSync(encFile, "utf8"));
  if (keyId(sign) === keyId(enc)) fail("The signing and encryption keys must be different key pairs.");
}

function removePartner(id) {
  const dir = partnerDir(id);
  if (!fs.existsSync(dir)) fail(`No keys installed for ${id}.`);
  const target = `${dir}.revoked-${stamp()}`;
  fs.renameSync(dir, target);
  console.log(`${id} switched off. Its keys were moved to ${target}.`);
}

const [command, ...args] = process.argv.slice(2);
const next = args.includes("--next");
const plain = args.filter(a => a !== "--next");
switch (command) {
  case "status": status(); break;
  case "generate-pay": generatePay(next); break;
  case "promote-pay": promote(payDir, [["sign.next.pem", "sign.pem"], ["enc.next.pem", "enc.pem"]]); break;
  case "add-partner": addPartner(String(plain[0] || "").toUpperCase(), plain[1], plain[2], next); break;
  case "promote-partner": promote(partnerDir(String(plain[0] || "").toUpperCase()), [["sign.next.pub.pem", "sign.pub.pem"], ["enc.next.pub.pem", "enc.pub.pem"]]); break;
  case "remove-partner": removePartner(String(plain[0] || "").toUpperCase()); break;
  default:
    console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(1, 13).map(l => l.replace(/^\/\/ ?/, "")).join("\n"));
    process.exit(command ? 1 : 0);
}

# Partner key policy: e-Payment Portal (pay.jntugv.edu.in)

For: the Software Development Cell (who run pay.jntugv.edu.in) and the technical teams of every partner portal that
starts payments through it (today: `EXAMS`, `SPLSUPPLE`, `CPDFCI`).

Owner: Software Development Cell, JNTU-GV. Review: every 12 months, or after any security incident.

## 1. Scheme

Partner portals and the payment portal authenticate and encrypt with **public-key cryptography**; there are no shared
secrets. Every request and reply is signed by the sender's private key (JWS ES256) and encrypted to the receiver's
public key (JWE ECDH-ES+A256KW / A256GCM), over HTTPS. The technical contract is in
[partner-integration.md](partner-integration.md).

Each side holds **two key pairs**, EC P-256:

| Key pair | Private key held by | Public key given to |
|---|---|---|
| Payment portal signing (`pay/sign.pem`) | pay.jntugv.edu.in | All partners (JWKS) |
| Payment portal encryption (`pay/enc.pem`) | pay.jntugv.edu.in | All partners (JWKS) |
| Partner signing | That partner's server | Payment portal (`partners/<ID>/sign.pub.pem`) |
| Partner encryption | That partner's server | Payment portal (`partners/<ID>/enc.pub.pem`) |

Signing and encryption keys are always separate key pairs. Every partner has its own keys; keys are never shared
between partners, or between test and production.

## 2. Creating keys

1. **Each party creates its own key pairs on the server that will use them.** Nobody creates keys for someone else, and
   nobody ever receives another party's private key.
2. Keys come from the operating system's secure random generator through OpenSSL or Node.js:
   - Payment portal: `node backend/scripts/partner-keys.js generate-pay`
   - Partners: the `openssl` commands in partner-integration.md, "Keys".
3. Curve P-256 only; no other key types or sizes are accepted.
4. Private key files are readable by the service account only (mode `0600`, directory `0700`).

## 3. Exchanging keys

1. The partner sends its two **public** key files (`sign.pub.pem`, `enc.pub.pem`) to the Software Development Cell.
   Public keys are not secret, but the channel must be authenticated: an official `@jntugv.edu.in` email from the named
   technical contact, or in person.
2. **Confirm the key by phone or in person** before installing it: read out the key IDs printed by
   `partner-keys.js add-partner` and have the partner compare them with their own (the RFC 7638 thumbprint, e.g. from
   `jwk.thumbprint()` in jwcrypto or `calculateJwkThumbprint` in jose). This stops a forged key from being installed.
3. Install with `node backend/scripts/partner-keys.js add-partner <ID> sign.pub.pem enc.pub.pem`. The script refuses
   private keys; if a partner sends one, it is treated as leaked (section 6) and the partner must create new keys.
4. Partners take the payment portal's public keys from `https://pay.jntugv.edu.in/api/payment/partner/jwks.json`, and
   confirm the key IDs with the Software Development Cell once, the same way.
5. Record each exchange in the key register (section 8).

## 4. Storing keys

- Private keys stay on their own server only: never in Git, email, chat, tickets, screenshots, shared drives, browser
  code, or logs. Backups of a private key are encrypted and kept with the server's own backups.
- On pay.jntugv.edu.in all keys live in `backend/keys/` (excluded from Git). Logs only ever show key IDs.
- Access to the servers' key directories is limited to the named administrators.

## 5. Rotation (planned replacement)

Every key pair is replaced **every 12 months**, and at once when a person who had access to it leaves, or when the
server or hosting changes. Both current and next keys are accepted during a rotation, so no payment fails.

**Partner rotating its keys**

1. Partner creates new key pairs and sends the public keys.
2. SDC installs them as next keys: `partner-keys.js add-partner <ID> sign.pub.pem enc.pub.pem --next`.
   Requests signed with either key are now accepted.
3. Partner switches to signing with the new key, and keeps both old and new encryption private keys for decryption.
4. SDC promotes them: `partner-keys.js promote-partner <ID>`. Replies are now encrypted to the new key.
5. After 24 hours, the partner deletes its old private keys.

**Payment portal rotating its keys**

1. SDC runs `partner-keys.js generate-pay --next`. The new public keys appear in the JWKS at once; requests encrypted to
   either encryption key are accepted.
2. Partners are told the new key IDs and refresh their copy of the JWKS. They accept replies signed by either key.
3. After at least 7 days, SDC runs `partner-keys.js promote-pay`. The old private keys are kept as `*.retired-<date>`
   for 30 days, then deleted.

## 6. Leaked or lost keys, and revocation

If a private key may have been exposed (copied off its server, sent by email or chat, committed to Git, server
compromised) or is lost:

1. **Revoke at once:** for a partner key, `partner-keys.js remove-partner <ID>` (the partner is switched off
   within 5 seconds, no restart needed); for a payment portal key, rotate it as an emergency (section 5, without waiting).
2. Inform the Software Development Cell and the partner's technical contact the same day.
3. Create new key pairs, exchange and confirm them (sections 2–3), and switch the partner back on.
4. Check the payment log for requests signed with the affected key since the possible exposure, and reconcile those
   orders with SBI ePay by ATRN.

A partner that stops collecting fees through the portal is revoked the same way.

## 7. Scope of each partner

Each partner's keys allow only that partner's fee categories, and students are returned only to its registered HTTPS
origin. The payment portal enforces the fees itself, whatever a partner sends:

| Partner ID | Portal | Fee category | Return origin |
|---|---|---|---|
| `EXAMS` | exams.jntugv.edu.in | `CERTIFICATE` (degree certificates) | https://exams.jntugv.edu.in |
| `SPLSUPPLE` | exams.jntugv.edu.in/specialsupple | `SPECIAL_SUPPLEMENTARY` (₹7,500 per subject) | https://exams.jntugv.edu.in |
| `CPDFCI` | CPDFCI admissions portal | `PROGRAMME` (CPDFCI registration and course fee) | https://cpdfci.jntugv.edu.in |

A new partner needs a code change (partner ID, categories, return origin) reviewed by the Software Development Cell
before keys are exchanged.

## 8. Key register

The Software Development Cell keeps a register, outside Git, with one line per key event:

| Date | Partner | Event (installed / rotated / revoked) | Key IDs (sign, enc) | Confirmed with (name, how) | Done by |
|---|---|---|---|---|---|

`node backend/scripts/partner-keys.js status` lists the keys currently installed and their key IDs.

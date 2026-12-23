# Contributing to the JNTU-GV e-Payment Portal

This portal moves real money into University bank accounts. Every change follows the steps below, with no exceptions.

## Who can contribute

The portal is maintained by the Digital Monitoring Cell (DMC), JNTU-GV. Members of the Software Development Cell and developers authorised by the Technical Head may contribute. Access to the repository, the server and secrets is granted and removed by the Technical Head.

## Branches

| Branch | Role | Who changes it |
|---|---|---|
| `main` | Production; deployed automatically to https://pay.jntugv.edu.in | Lead Developer, by fast-forward from `dev_v2` only |
| `dev_v2` | Test production; all work lands here first | Developers, after tests pass |
| `feature/<short-name>` | Optional, for larger work | The developer |

Never commit directly to `main`. Never force-push `main` or `dev_v2`.

## Workflow

1. Start from the latest test production: `git checkout dev_v2 && git pull`.
2. Make the change, with tests for any change in payment, partner, admin or security code.
3. Run the checks:
   ```bash
   npm --prefix backend test
   npm --prefix frontend run build
   ```
4. Scan what you are about to commit for secrets (below).
5. Commit with a clear message, then push `dev_v2` (or open a pull request into `dev_v2`).
6. GitHub Actions runs the tests and the build. A red run is fixed before anything else.
7. Release to production as described in [README.md](README.md#8-branches-releases-and-deployment), after review and sign-off.

## Commit messages

- Write a short summary line in the imperative or as a plain description: `Close cancelled and abandoned payments`.
- Add a body that explains why the change was needed, when it isn't obvious.
- Commit as yourself, with the name and email of your GitHub account.

## Secret scan before every commit

```bash
git diff --cached | grep -inE "SBI_ENCRYPTION_KEY=|SERVICE_PREVIEW_KEY=|DB_PASS=|RECEIPT_SIGNING_KEY=|SMTP_PASS=|BEGIN .*PRIVATE KEY"
```

The scan must print nothing. Never commit:

- `backend/.env` or any real environment values
- `backend/keys/`, `backend/certs/`, `docs/private/`
- bank key documents, screenshots of bank portals, student documents or payment data
- the real merchant ID, settlement account codes, order or bank reference numbers

A secret that was ever committed is treated as leaked and is rotated, even after history is cleaned.

## Code standards

- **Backend:** CommonJS, Express routers in `src/routes`, logic in `src/services`, validation with Zod. Log with the shared winston logger as structured events; never log keys, passwords, codes or full payer details.
- **Payments:** never trust a bank or partner status without confirming it with SBI's status query. Keep `src/utils/encryptor.js` byte-for-byte compatible with the bank sample; its test must keep passing.
- **Frontend:** React function components, one form per fee category in `src/pages/forms`, mobile-first layouts.
- **Database:** schema changes are additive and backward compatible, so a rollback to the previous release still works.
- **Dependencies:** add a package only when it is needed, and commit the updated `package-lock.json`.

## On the server

Do not edit files in the live folder. The deployment stops when the live folder has uncommitted changes. Server-only items (`.env`, keys, certificates) are changed by the Technical Head or the Lead Developer, after a backup.

## Questions

Ask the Lead Developer, [Anil Sinthu](https://anilsinthu.vercel.app), who designed and developed the portal and is its lead contributor. For anything touching security, keys or money flows, include the Technical Head.

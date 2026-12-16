## What this changes

<!-- One or two sentences: what and why. -->

## Type

- [ ] Bug fix
- [ ] New feature or fee service
- [ ] Payment, partner or security code
- [ ] Configuration, deployment or documentation

## Checks

- [ ] Targets `dev_v2` (or `main` only for a release or an approved hotfix)
- [ ] `npm --prefix backend test` passes
- [ ] `npm --prefix frontend run build` passes
- [ ] Tests added or updated for payment, partner, admin or security changes
- [ ] Secret scan is clean; no `.env`, keys, certificates, real merchant or settlement codes, or payer data
- [ ] Database changes are additive, so rolling back stays safe
- [ ] New settings are added to `backend/.env.example` and the docs

## Production notes

<!-- Anything needed on the server: new .env values, keys, a restart, partner coordination. Write "None" if nothing. -->

# AGENTS

- Keep the scope to `list`, `read` and `resolve`, plus the login that `list` needs. Do not add other WeRead features.
- `read` and `resolve` must work without a login.
- Never retry or work around human verification.
- Never print, log or commit credentials. Tests and fixtures use made-up data only.
- Treat exit codes and JSON fields as the public contract. Update `skills/wxmp/SKILL.md` and `README.md` with them.

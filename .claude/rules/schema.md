---
paths: ["server/src/schema/**"]
---

# Database schema: ASK FIRST

The fork carries no custom database schema changes or migrations (decision D-5 in
`docs/nessy/specs/2026-11-29_fork-setup/decisions.md`). Production runs kysely migrations in ordered
mode, so a custom migration can collide with later upstream migrations and stop the server from
starting after an upgrade.

- Before changing anything under `server/src/schema/` or adding a migration, stop and ask the user.
- The recommended path, once a feature needs a schema change, is a new decision: the
  `allowUnorderedMigrations: true` patch plus additive-only migrations.
- Reading these files is fine.

# pi-superpowers-status

Fork of [pi-openspec-status](https://github.com/mattoopie/pi-openspec-status)
adapted for pi-superpowers. Reads task data from plan files
(`openspec/plans/*.md`) and design docs (`openspec/changes/*/design.md`)
instead of the `openspec` CLI.

## Changes from upstream

- Data source: plan files + design docs, not CLI
- Heading parser supports `###`-level sections (plan file format)
- No `openspec` CLI dependency

# AGENTS.md

Agent instructions for every coding agent. `CLAUDE.md` is a one-line `@AGENTS.md` stub: edit this file.

The contributor agreement of every SolidPing repository, its check and the signatures. How it works: `README.md`.

## Rules

- `cla.yml` acts on every repository of the organization, on pull requests of forks included: it never checks out or runs
  their code. Its app trusts only this file on `main`, for `schedule` and `workflow_dispatch`: do not add another event.
- `CLA.md`: a change of its meaning needs a new `Version`, and then everyone signs again.
- Never delete, rewrite or edit the branch `cla-signatures`: it is the proof of the signatures.
- A run without news writes nothing: it must not comment or set a status again.
- No dependency: `cla.mjs` uses Node and git only.
- Never name a real company: use `acme`. PR titles are conventional commits.

## Commands

- `node --test`: against a fake GitHub and a real git repository.
- `actionlint`.

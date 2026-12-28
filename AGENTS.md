# AGENTS.md

Agent instructions for every coding agent. `CLAUDE.md` is a one-line `@AGENTS.md` stub: edit this file.

The contributor agreement of every SolidPing repository, its check and the signatures. How it works: `README.md`.

## Rules

- `check.yml` runs in the other repositories with a write token, for pull requests of forks: it never checks out or runs
  their code, and `CLA_TOKEN` goes only to the job `sign`.
- `CLA.md`: a change of its meaning needs a new `Version`, and then everyone signs again.
- Never delete, rewrite or edit the branch `cla-signatures`: it is the proof of the signatures.
- The tag `v1` is what every repository runs. Move it only to a tested commit of `main`, never for a breaking change.
- Never use `pull_request_target`: GitHub blocks it in public repositories, and the run fails before it starts.
- No dependency: `cla.mjs` uses Node and git only.
- Never name a real company: use `acme`. PR titles are conventional commits.

## Commands

- `node --test`: against a fake GitHub and a real git repository.
- `actionlint`: it does not know `job.workflow_sha` yet, ignore that error only.

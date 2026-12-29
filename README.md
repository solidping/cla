# SolidPing CLA

The [Contributor License Agreement](CLA.md) of the [SolidPing](https://github.com/solidping/solidping) projects, and
the check that asks for it. You sign once, for all of them.

## Why it exists

**Every feature of SolidPing is for everyone.** There is one product and no "enterprise edition": an individual who
hosts it at home gets the same features as a large company, single sign-on (SSO) included.

The money comes from two places instead:

- **The hosted service**, [solidping.io](https://www.solidping.io), for those who don't want to run it themselves.
- **A license for medium and large companies** that host it themselves, when more than 30 people use it. They pay for
  the right to use it, not for more features.

Today we can only ask those companies to pay, because the AGPL lets them use SolidPing for free. To require it in later
versions, or to sell a license to a company that refuses the AGPL, we need the right to publish every contribution under
another license too. That is what the CLA gives us.

You keep your copyright, and what you contribute also stays available under the open source license of the project. The
terms are in [the agreement](CLA.md).

## How it works

The check starts with each push to a pull request. Everyone who wrote a commit must have signed, co-authors included. If
someone did not, a bot asks them to post a comment, and the commit status `CLA` stays pending until they do. `/cla` in a
comment checks again.

Signatures are files of the branch [`cla-signatures`](https://github.com/solidping/cla/tree/cla-signatures), one per
person and version of the agreement.

For work merged before the CLA: open an issue labelled `cla`, and its authors post the same comment there.

## Add it to a repository

Copy two files to `.github/workflows/`. They are the same in every repository, whatever its CI:

- [`cla-start.yml`](.github/workflows/cla-start.yml), unchanged.
- `cla.yml`:

```yaml
name: CLA
on:
  workflow_run:
    workflows: [CLA start]
    types: [requested]
  issue_comment:
    types: [created]
permissions: {}
jobs:
  cla:
    uses: solidping/cla/.github/workflows/check.yml@v1
    permissions:
      contents: read
      issues: write
      pull-requests: write
      statuses: write
    secrets:
      CLA_TOKEN: ${{ secrets.CLA_TOKEN }}
```

To block the merge until everyone signed, make the status `CLA` required on the default branch.

## Maintain it

- The repositories run the tag `v1`, not `main`: a change reaches them when the tag moves. Move it to a commit of `main`
  whose `CLA` and `CI` runs passed.
- A new `Version` in `CLA.md` means that everyone signs again: only for a change of meaning.
- `CLA_TOKEN` is a fine-grained token limited to this repository (Contents, read and write). When it expires,
  nobody can sign and the job `sign` fails: create a new one and replace the organization secret.

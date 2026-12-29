# SolidPing CLA

The [Contributor License Agreement](CLA.md) of the [SolidPing](https://github.com/solidping/solidping) projects, and
the check that asks for it. You sign once, for all of them.

## Why it exists

We want every feature of SolidPing to be available to everyone. There is one product: no "enterprise edition", and no
feature kept for those who pay, not even single sign-on (SSO).

The money comes from two places instead:

- **The hosted service**, [solidping.io](https://www.solidping.io), for those who prefer not to run SolidPing.
- **A license for medium and large companies** that host it themselves with more than 30 users. They pay because of their
  size, and run the same software as everyone else. [Pricing](https://docs.solidping.io/pricing).

Today we can only ask for that license: under the AGPL, anyone may use SolidPing for free, whatever their size. To
require it in later versions, we must be able to publish them under other terms, and that takes the permission of
everyone who wrote a part of them. The CLA gives us that permission. In return, contributors keep their copyright, and
what they contributed stays available under its open source license.
[More in the agreement](CLA.md#why-we-ask-for-it).

## How it works

The check starts with the CI of a pull request. Everyone who wrote a commit must have signed, co-authors included. If
someone did not, a bot asks them to post a comment, and the commit status `CLA` stays pending until they do. `/cla` in a
comment checks again.

Signatures are files of the branch [`cla-signatures`](https://github.com/solidping/cla/tree/cla-signatures), one per
person and version of the agreement.

For work merged before the CLA: open an issue labelled `cla`, and its authors post the same comment there.

## Add it to a repository

1. Give the repository access to the organization secret `CLA_TOKEN`.
2. Add `.github/workflows/cla.yml`:

   ```yaml
   name: CLA
   on:
     workflow_run:
       workflows: [CI] # the name of a workflow that runs on every pull request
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

3. Mention the CLA in its `CONTRIBUTING.md`.
4. Once a pull request got the status `CLA`, make it required on the default branch.

## Maintain it

- The repositories run the tag `v1`, not `main`: a change reaches them when the tag moves. Move it to a commit of `main`
  whose `CLA` and `CI` runs passed.
- A new `Version` in `CLA.md` means that everyone signs again: only for a change of meaning.
- `CLA_TOKEN` is a fine-grained token limited to this repository (Contents, read and write). When it expires,
  nobody can sign and the job `sign` fails: create a new one and replace the organization secret.

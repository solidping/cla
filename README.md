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

The workflow [`cla.yml`](.github/workflows/cla.yml) looks at the open pull requests of every public repository of the
organization, as the GitHub App "SolidPing CLA". It runs a minute or so after a pull request changes or someone
comments, and a few times a day in any case. **The other repositories need no file and no setting**, new ones included.

- Everyone who wrote a commit must have signed, co-authors included. If someone did not, the app asks them to post a
  comment, and the commit status `CLA` stays pending until they do.
- An edited comment does not count, nor does one older than the current text of the agreement.
- Signatures are files of the branch [`cla-signatures`](https://github.com/solidping/cla/tree/cla-signatures), one per
  person and version of the agreement.
- For work merged before the CLA: open an issue labelled `cla`, and its authors post the same comment there.

To block the merge until everyone signed, make the status `CLA` required on the default branch of the repository.

## Maintain it

- A change of `CLA.md` applies from the next run. A new `Version` in it means that everyone signs again: only for a
  change of meaning.
- The accounts that do not sign are in `CLA_EXEMPT`, in `cla.yml`.
- A webhook of the organization sends pull requests and comments to our [ntfy](https://ntfy.sh) server, and a script
  subscribed to it starts the workflow. If either is down, the schedule does the work: it is set to
  every hour, but GitHub starts it hours late when it is busy.
- `gh workflow run cla.yml --repo solidping/cla` runs it now.
- GitHub disables the schedule after 60 days without a commit in this repository, and sends an email before. Turn it
  back on in the tab Actions.

### The GitHub App

It belongs to the organization, is private, and is installed on all the repositories. It can read the code and write
issues, pull requests and commit statuses. It cannot change code.

It has no key to store or renew: it [trusts](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/creating-a-workload-federation-policy-for-a-github-app)
the workflow `cla.yml` of the branch `main` of this repository, for the events `schedule` and `workflow_dispatch`. Its
client ID is in the variable `CLA_APP_CLIENT_ID` of this repository.

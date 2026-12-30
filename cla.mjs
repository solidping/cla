// Checks that everyone who wrote an open pull request of the organization signed CLA.md, and records the signatures.
// Run by .github/workflows/cla.yml: it never reads or runs a file of a pull request. No dependency.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const SENTENCE = 'I have read the SolidPing CLA and I agree to it.'
const MARKER = '<!-- solidping-cla -->'

const { env } = process
const api = env.GITHUB_API_URL ?? 'https://api.github.com'
const bot = env.CLA_BOT
// A clone of the branch `cla-signatures`.
const store = env.CLA_SIGNATURES
const exempt = new Set((env.CLA_EXEMPT ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean))

const text = readFileSync(new URL('CLA.md', import.meta.url), 'utf8')
const version = text.match(/^Version ([\w.-]+)$/m)[1]
// The commit of that text: people sign it, not whatever `main` holds later.
let claUrl
let claDate

// Answers null for a status in `allow`.
async function call(method, path, { body, allow = [] } = {}) {
  const url = path.startsWith('http') ? path : api + path
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
    body: body && JSON.stringify(body),
  })
  if (allow.includes(res.status)) return null
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

async function pages(path, key) {
  const all = []
  for (let page = 1; ; page++) {
    const answer = await call('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)
    const list = key ? answer[key] : answer
    all.push(...list)
    if (list.length < 100) return all
  }
}

// The authors of the commits, "Co-authored-by" lines included: GitHub links both to accounts.
async function commitAuthors(repo, number) {
  const query = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $name) { pullRequest(number: $number) {
      commits(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { commit { oid authors(first: 100) { nodes { email user { login databaseId } } } } }
      } } } }`
  const [owner, name] = repo.split('/')
  const found = []
  for (let after = null; ; ) {
    const res = await call('POST', env.GITHUB_GRAPHQL_URL ?? `${api}/graphql`, {
      body: { query, variables: { owner, name, number, after } },
    })
    if (res.errors) throw new Error(JSON.stringify(res.errors))
    const { nodes, pageInfo } = res.data.repository.pullRequest.commits
    for (const { commit } of nodes)
      for (const { email, user } of commit.authors.nodes) found.push({ sha: commit.oid, email, user })
    if (!pageInfo.hasNextPage) return found
    after = pageInfo.endCursor
  }
}

// Who has to sign: { people: Map(id -> login), unknown: commits whose author has no GitHub account }.
async function signers(repo, pr) {
  const people = new Map()
  const unknown = new Set()
  const add = (id, login) => exempt.has(login.toLowerCase()) || people.set(id, login)
  add(pr.user.id, pr.user.login)
  for (const { sha, email, user } of await commitAuthors(repo, pr.number)) {
    if (user) {
      add(user.databaseId, user.login)
      continue
    }
    if (exempt.has((email ?? '').toLowerCase())) continue
    // Bots, and accounts GitHub did not link: 123+login@users.noreply.github.com
    const [, id, login] = (email ?? '').match(/^(?:(\d+)\+)?([\w-]+(?:\[bot\])?)@users\.noreply\.github\.com$/i) ?? []
    if (login && exempt.has(login.toLowerCase())) continue
    if (id) add(Number(id), login)
    else {
      const account = login && (await call('GET', `/users/${login}`, { allow: [404] }))
      if (account) add(account.id, account.login)
      else unknown.add(sha)
    }
  }
  return { people, unknown: [...unknown] }
}

const file = (id) => `signatures/${version}/${id}.json`
const signed = (id) => existsSync(join(store, file(id)))
const git = (...args) => execFileSync('git', args, { cwd: store, stdio: 'inherit' })

// Pushed at once. When that fails the whole run stops: a signature that is not saved must unblock nothing, anywhere.
function record({ user: { id, login }, created_at, html_url, body }) {
  const sha256 = createHash('sha256').update(text).digest('hex')
  const signature = { id, login, date: created_at, version, cla: claUrl, sha256, comment: html_url, text: body.trim() }
  mkdirSync(dirname(join(store, file(id))), { recursive: true })
  writeFileSync(join(store, file(id)), `${JSON.stringify(signature, null, 2)}\n`)
  git('add', file(id))
  git('commit', '--quiet', '-m', `${login} signed the CLA ${version}`)
  try {
    git('push', '--quiet', 'origin', 'HEAD:cla-signatures')
  } catch (cause) {
    throw Object.assign(new Error('the signature is not saved', { cause }), { fatal: true })
  }
}

function message(missing, unknown) {
  if (!missing.length && !unknown.length) return `${MARKER}\nEveryone signed the [CLA](${claUrl}). Thank you!`
  const need = missing.length ? 'we need a signature' : 'we need to know who wrote it'
  const parts = [MARKER, `Thank you for this contribution! Before we can merge it, ${need}.`]
  if (missing.length)
    parts.push(
      `${missing.map((login) => `@${login}`).join(', ')}: please read our [Contributor License Agreement](${claUrl}). ` +
        'You keep your copyright, your work stays open source, and every feature stays open to everyone, SSO included. ' +
        'The agreement lets us make large companies pay ' +
        '(more than 30 users), and sell a commercial license to those that refuse the AGPL. ' +
        'You sign once for all the SolidPing projects. If you agree, post this comment:',
      `\`\`\`\n${SENTENCE}\n\`\`\``,
    )
  if (unknown.length)
    parts.push(
      `The author of these commits has no GitHub account that we can find: ${unknown.map((sha) => sha.slice(0, 8)).join(', ')}. ` +
        'Add the email address of the commits to your GitHub account, or change their author. ' +
        `We can then tell who has to sign our [Contributor License Agreement](${claUrl}).`,
    )
  parts.push('I usually check again within a few minutes, sometimes within a few hours.')
  return parts.join('\n\n')
}

const normalize = (body) => body.trim().replace(/\s+/g, ' ').replace(/\.$/, '').toLowerCase()
// Who can write in a repository can edit the comments of others: an edited comment signs nothing. Neither does one
// older than the text: it agreed to another one.
const signs = ({ body, created_at, updated_at }) =>
  normalize(body) === normalize(SENTENCE) && created_at === updated_at && new Date(created_at) >= claDate

// Records the signatures given in the comments of a pull request or of an issue, by the people `expected`.
async function collect(repo, number, expected) {
  for (const comment of await pages(`/repos/${repo}/issues/${number}/comments`)) {
    if (!comment.user || !signs(comment) || signed(comment.user.id) || !expected(comment.user.id)) continue
    record(comment)
    console.log(`${repo}#${number}: ${comment.user.login} signed`)
    await call('POST', `/repos/${repo}/issues/comments/${comment.id}/reactions`, { body: { content: '+1' } })
  }
}

async function report(repo, pr, { people, unknown }) {
  const missing = [...people].filter(([id]) => !signed(id)).map(([, login]) => login)
  const ok = !missing.length && !unknown.length
  const description = ok
    ? 'Signed by everyone who has to'
    : missing.length
      ? `Waiting for the signature of ${missing.join(', ')}`
      : 'A commit has an unknown author'
  const status = { context: 'CLA', state: ok ? 'success' : 'pending', description: description.slice(0, 140), target_url: claUrl }
  const { statuses } = await call('GET', `/repos/${repo}/commits/${pr.head.sha}/status?per_page=100`)
  const same = (s) => ['context', 'state', 'description', 'target_url'].every((key) => s[key] === status[key])
  if (statuses.some(same)) return

  // The status comes last: if the comment fails, the next run does both again.
  const comments = await pages(`/repos/${repo}/issues/${pr.number}/comments`)
  const ours = comments.find((c) => c.user?.login === bot && c.body.startsWith(MARKER))
  const body = message(missing, unknown)
  if (ours && ours.body !== body) await call('PATCH', `/repos/${repo}/issues/comments/${ours.id}`, { body: { body } })
  if (!ours && !ok) await call('POST', `/repos/${repo}/issues/${pr.number}/comments`, { body: { body } })
  await call('POST', `/repos/${repo}/statuses/${pr.head.sha}`, { body: status })
  console.log(`${repo}#${pr.number}: ${description}`)
}

// Answers false when something failed: the rest is checked anyway, and the next run tries again.
export async function run() {
  let ok = true
  const attempt = async (what, work) => {
    try {
      await work()
    } catch (error) {
      if (error.fatal) throw error
      ok = false
      console.error(`${what}: ${error.stack}`)
    }
  }

  const [{ sha, commit }] = await call('GET', '/repos/solidping/cla/commits?path=CLA.md&per_page=1')
  claUrl = `https://github.com/solidping/cla/blob/${sha}/CLA.md`
  claDate = new Date(commit.committer.date)

  // Every signature first: one given in a repository counts in all the others.
  const pulls = []
  const repos = await pages('/installation/repositories', 'repositories')
  for (const { full_name: repo, private: hidden, archived, has_issues } of repos) {
    if (hidden || archived) continue
    await attempt(repo, async () => {
      // On an issue labelled `cla`, anyone can sign, for what they contributed before.
      const issues = has_issues ? await pages(`/repos/${repo}/issues?state=open&labels=cla`) : []
      for (const issue of issues) if (!issue.pull_request) await collect(repo, issue.number, () => true)
      for (const pr of await pages(`/repos/${repo}/pulls?state=open`))
        await attempt(`${repo}#${pr.number}`, async () => {
          const who = await signers(repo, pr)
          if ([...who.people.keys()].some((id) => !signed(id))) await collect(repo, pr.number, (id) => who.people.has(id))
          pulls.push([repo, pr, who])
        })
    })
  }
  for (const [repo, pr, who] of pulls) await attempt(`${repo}#${pr.number}`, () => report(repo, pr, who))
  return ok
}

if (process.argv[1] === import.meta.filename && !(await run())) process.exitCode = 1

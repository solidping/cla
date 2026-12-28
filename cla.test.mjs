import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

let github // the state of the fake GitHub
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null
  const { pathname, searchParams } = new URL(req.url, 'http://x')
  const path = decodeURIComponent(pathname).replace('/repos/acme/board', '')
  const [status, answer] = route(req.method, path, body, searchParams) ?? [500, { unexpected: `${req.method} ${path}` }]
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer))
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
server.unref()
process.env.GITHUB_API_URL = `http://127.0.0.1:${server.address().port}`
process.env.GITHUB_REPOSITORY = 'acme/board'
process.env.GITHUB_TOKEN = 'token'
process.env.CLA_SHA = 'abc123'
const dir = mkdtempSync(join(tmpdir(), 'cla-'))
after(() => rmSync(dir, { recursive: true }))
process.env.CLA_SIGNATURES = join(dir, 'clone')
process.env.CLA_EXEMPT = 'owner, claude, noreply@anthropic.com, renovate[bot], github-actions[bot]'
delete process.env.GITHUB_GRAPHQL_URL
const { run, SENTENCE } = await import('./cla.mjs')

function route(method, path, body, query) {
  const is = (m, pattern) => method === m && path.match(pattern)
  let m
  if (github.broken) return [503, {}]
  if (is('POST', /^\/graphql$/)) {
    const commits = github.commits[body.variables.number]
    const start = Number(body.variables.after ?? 0)
    const nodes = commits.slice(start, start + 2).map((authors, i) => ({
      commit: { oid: `${start + i}`.repeat(40), authors: { nodes: authors } },
    }))
    const pageInfo = { hasNextPage: start + 2 < commits.length, endCursor: `${start + 2}` }
    return [200, { data: { repository: { pullRequest: { commits: { pageInfo, nodes } } } } }]
  }
  if ((m = is('GET', /^\/issues\/(\d+)\/comments$/))) return [200, github.comments]
  if ((m = is('POST', /^\/issues\/(\d+)\/comments$/)))
    return github.comments.push({ id: 1, user: { login: 'github-actions[bot]' }, body: body.body }), [201, {}]
  if ((m = is('PATCH', /^\/issues\/comments\/1$/)))
    return (github.comments.find((c) => c.id === 1).body = body.body), [200, {}]
  if (is('POST', /^\/issues\/comments\/\d+\/reactions$/)) return [201, {}]
  if ((m = is('POST', /^\/statuses\/(.+)$/))) return (github.statuses[m[1]] = body), [201, {}]
  if ((m = is('GET', /^\/pulls\/(\d+)$/))) return [200, github.pulls.find((p) => p.number === Number(m[1]))]
  if (is('GET', /^\/pulls$/)) {
    const head = query.get('head')
    return [200, github.pulls.filter((p) => !head || head === `${p.head.repo.owner.login}:${p.head.ref}`)]
  }
  if ((m = is('GET', /^\/users\/(.+)$/))) return m[1] === 'dave' ? [200, dave] : [404, {}]
}

// The shared signatures: a real git repository, and the clone the workflow makes of it.
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const remote = join(dir, 'remote.git')
const identify = (path) => {
  git(path, 'config', 'user.name', 'bot')
  git(path, 'config', 'user.email', 'bot@acme.com')
  return path
}
const clone = (path) => {
  git(dir, 'clone', '--branch', 'cla-signatures', remote, path)
  return identify(path)
}
const files = () =>
  git(remote, 'ls-tree', '-r', '--name-only', 'cla-signatures').split('\n').filter((name) => name.endsWith('.json'))
const signature = (id) => JSON.parse(git(remote, 'show', `cla-signatures:signatures/1.0/${id}.json`))
const signElsewhere = () => {
  const other = clone(join(dir, 'other'))
  git(other, 'commit', '--allow-empty', '-m', 'someone else signed')
  git(other, 'push', 'origin', 'HEAD:cla-signatures')
}

const owner = { id: 1, login: 'owner' }
const alice = { id: 2, login: 'alice' }
const bob = { id: 3, login: 'bob' }
const dave = { id: 4, login: 'dave' }
const by = (user, email = `${user.login}@acme.com`) => ({ email, user: { login: user.login, databaseId: user.id } })
const unlinked = (email) => ({ email, user: null })

const pull = (number, user, ...commits) => {
  const pr = { number, user, state: 'open', head: { sha: `head${number}`, ref: `branch${number}`, repo: { id: user.id, owner: user } } }
  github.pulls.push(pr)
  github.commits[number] = commits
  return pr
}
const open = ({ head }) =>
  run('workflow_run', { workflow_run: { head_branch: head.ref, head_repository: head.repo, pull_requests: [] } })
const say = (user, body, number, labels) =>
  run('issue_comment', {
    issue: { number, labels: labels ?? [], pull_request: labels ? undefined : {} },
    comment: { id: 99, user, body, created_at: '2026-01-02T03:04:05Z', html_url: 'https://github.com/c/99' },
  })
const state = (number) => github.statuses[`head${number}`]?.state

beforeEach(() => {
  github = { pulls: [], commits: {}, comments: [], statuses: {} }
  for (const name of ['remote.git', 'seed', 'clone', 'other']) rmSync(join(dir, name), { recursive: true, force: true })
  git(dir, 'init', '--bare', remote)
  git(dir, 'init', '--initial-branch', 'cla-signatures', 'seed')
  const seed = identify(join(dir, 'seed'))
  git(seed, 'commit', '--allow-empty', '-m', 'start')
  git(seed, 'push', remote, 'cla-signatures')
  clone(process.env.CLA_SIGNATURES)
})

test('the owner and the bots have nothing to sign, and get no comment', async () => {
  const claude = unlinked('noreply@anthropic.com')
  await open(pull(1, owner, [by(owner), claude], [unlinked('29139614+renovate[bot]@users.noreply.github.com')]))
  assert.equal(state(1), 'success')
  assert.deepEqual(github.comments, [])
})

test('a contributor is asked once, signs, and the pull request is unblocked', async () => {
  const pr = pull(1, alice, [by(alice)])
  await open(pr)
  await open(pr)
  assert.equal(state(1), 'pending')
  assert.equal(github.comments.length, 1)
  assert.match(github.comments[0].body, /@alice/)

  await say(alice, `  ${SENTENCE.toLowerCase()}\n`, 1)
  assert.equal(state(1), 'success')
  assert.match(github.comments[0].body, /Everyone signed/)
  const saved = signature(2)
  assert.equal(saved.login, 'alice')
  assert.equal(saved.comment, 'https://github.com/c/99')
  assert.equal(saved.cla, 'https://github.com/solidping/cla/blob/abc123/CLA.md')
  assert.match(saved.sha256, /^[0-9a-f]{64}$/)
})

test('the contributors whose commits the owner carries sign too, co-authors and later pages included', async () => {
  await open(pull(1, owner, [by(owner)], [by(owner), by(alice)], [by(bob)]))
  assert.match(github.statuses.head1.description, /alice, bob/)
  await say(alice, SENTENCE, 1)
  assert.equal(state(1), 'pending')
  await say(bob, SENTENCE, 1)
  assert.equal(state(1), 'success')
})

test('writing commits under the name of the owner does not avoid the signature', async () => {
  await open(pull(1, alice, [by(owner)]))
  assert.equal(state(1), 'pending')
})

test('nobody signs for somebody else, by quoting the sentence, or without a reason to', async () => {
  await open(pull(1, alice, [by(alice)]))
  await say(bob, SENTENCE, 1)
  await say(alice, `> ${SENTENCE}\n\nWhat does it mean?`, 1)
  assert.deepEqual(files(), [])
  assert.equal(state(1), 'pending')
})

test('a noreply address is found, an unknown author blocks', async () => {
  await open(pull(1, owner, [unlinked('dave@users.noreply.github.com')]))
  assert.match(github.statuses.head1.description, /dave/)
  await open(pull(2, owner, [unlinked('nobody@acme.com')]))
  assert.equal(state(2), 'pending')
  assert.match(github.comments[0].body, /no GitHub account/)
  assert.doesNotMatch(github.comments[0].body, /we need a signature/)
})

test('an issue labelled cla takes signatures for past work, another issue does not', async () => {
  await say(bob, SENTENCE, 7, [])
  assert.deepEqual(files(), [])
  await say(bob, SENTENCE, 7, [{ name: 'cla' }])
  assert.equal(signature(3).login, 'bob')
})

test('a signature unblocks the other pull requests of the same person', async () => {
  pull(1, alice, [by(alice)])
  await open(pull(2, alice, [by(alice)]))
  await say(alice, SENTENCE, 1)
  assert.equal(state(1), 'success')
  assert.equal(state(2), 'success')
})

test('a signature is saved when somebody else signs at the same time', async () => {
  pull(1, alice, [by(alice)])
  signElsewhere()
  await say(alice, SENTENCE, 1)
  assert.equal(state(1), 'success')
  assert.equal(signature(2).login, 'alice')
  assert.match(git(remote, 'log', '--format=%s', 'cla-signatures'), /someone else signed/)
})

test('a signature that cannot be saved unblocks nothing', async () => {
  pull(1, alice, [by(alice)])
  rmSync(remote, { recursive: true })
  await assert.rejects(say(alice, SENTENCE, 1))
  assert.equal(state(1), undefined)
})

test('a signature given in one repository counts in the others', async () => {
  pull(1, alice, [by(alice)])
  await say(alice, SENTENCE, 1)
  rmSync(process.env.CLA_SIGNATURES, { recursive: true })
  clone(process.env.CLA_SIGNATURES)
  await open(pull(2, alice, [by(alice)]))
  assert.equal(state(2), 'success')
})

test('a pull request from another fork with the same branch name is left alone', async () => {
  const pr = pull(1, alice, [by(alice)])
  await open({ head: { ...pr.head, repo: { id: 99, owner: alice } } })
  assert.equal(state(1), undefined)
})

test('/cla checks again', async () => {
  pull(1, alice, [by(alice)])
  await say(bob, '/cla', 1)
  assert.equal(state(1), 'pending')
})

test('when GitHub fails, the run fails and nothing is unblocked', async () => {
  github.broken = true
  await assert.rejects(open(pull(1, owner, [by(owner)])))
  assert.deepEqual(github.statuses, {})
})

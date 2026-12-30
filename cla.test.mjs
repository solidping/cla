import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

const BOT = 'acme-cla[bot]'
const CLA = 'https://github.com/solidping/cla/blob/abc123/CLA.md'
const LATER = '2026-01-02T03:04:05Z'

let github // the state of the fake GitHub
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null
  const url = new URL(req.url, 'http://x')
  const path = decodeURIComponent(url.pathname)
  if (req.method !== 'GET' && path !== '/graphql') github.writes++
  const [status, answer] = route(req.method, path, body, url.searchParams) ?? [500, { unexpected: `${req.method} ${path}` }]
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer))
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
server.unref()
process.env.GITHUB_API_URL = `http://127.0.0.1:${server.address().port}`
process.env.GITHUB_TOKEN = 'token'
process.env.CLA_BOT = BOT
const dir = mkdtempSync(join(tmpdir(), 'cla-'))
after(() => rmSync(dir, { recursive: true }))
process.env.CLA_SIGNATURES = join(dir, 'clone')
process.env.CLA_EXEMPT = 'owner, claude, noreply@anthropic.com, renovate[bot], github-actions[bot]'
delete process.env.GITHUB_GRAPHQL_URL
const { run, SENTENCE } = await import('./cla.mjs')

function route(method, path, body, query) {
  if (path === '/repos/solidping/cla/commits' && query.get('path') === 'CLA.md')
    return [200, [{ sha: 'abc123', commit: { committer: { date: github.claDate } } }]]
  if (path === '/installation/repositories') return [200, { repositories: github.repos }]
  if (path === '/users/dave') return [200, dave]
  if (path.startsWith('/users/')) return [404, {}]
  if (path === '/graphql') {
    const { owner: org, name, number, after } = body.variables
    if (github.broken === `${org}/${name}`) return [503, {}]
    const { commits } = github.pulls.find((p) => p.repo === `${org}/${name}` && p.number === number)
    const start = Number(after ?? 0)
    const nodes = commits.slice(start, start + 2).map((authors, i) => ({
      commit: { oid: `${start + i}`.repeat(40), authors: { nodes: authors } },
    }))
    const pageInfo = { hasNextPage: start + 2 < commits.length, endCursor: `${start + 2}` }
    return [200, { data: { repository: { pullRequest: { commits: { pageInfo, nodes } } } } }]
  }
  const [, repo, rest] = path.match(/^\/repos\/([^/]+\/[^/]+)(\/.+)$/) ?? []
  const is = (m, pattern) => method === m && rest?.match(pattern)
  const thread = (number) => (github.comments[`${repo}#${number}`] ??= [])
  let m
  if (is('GET', /^\/pulls$/)) return [200, github.pulls.filter((p) => p.repo === repo)]
  if (is('GET', /^\/issues$/)) return [200, github.issues.filter((i) => i.repo === repo && i.labels.includes(query.get('labels')))]
  if ((m = is('GET', /^\/issues\/(\d+)\/comments$/))) return [200, thread(m[1])]
  if ((m = is('POST', /^\/issues\/(\d+)\/comments$/)))
    return thread(m[1]).push({ id: ++github.ids, user: { id: 0, login: BOT }, body: body.body }), [201, {}]
  if ((m = is('PATCH', /^\/issues\/comments\/(\d+)$/)))
    return (Object.values(github.comments).flat().find((c) => c.id === Number(m[1])).body = body.body), [200, {}]
  if (is('POST', /^\/issues\/comments\/\d+\/reactions$/)) return [201, {}]
  if ((m = is('GET', /^\/commits\/(.+)\/status$/))) return [200, { statuses: [github.statuses[m[1]]].filter(Boolean) }]
  if ((m = is('POST', /^\/statuses\/(.+)$/))) return (github.statuses[m[1]] = body), [201, {}]
}

// The shared signatures: a real git repository, and the clone the workflow makes of it.
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const remote = join(dir, 'remote.git')
const identify = (path) => {
  git(path, 'config', 'user.name', 'bot')
  git(path, 'config', 'user.email', 'bot@acme.com')
  return path
}
const files = () =>
  git(remote, 'ls-tree', '-r', '--name-only', 'cla-signatures').split('\n').filter((name) => name.endsWith('.json'))
const signature = (id) => JSON.parse(git(remote, 'show', `cla-signatures:signatures/1.0/${id}.json`))

const owner = { id: 1, login: 'owner' }
const alice = { id: 2, login: 'alice' }
const bob = { id: 3, login: 'bob' }
const dave = { id: 4, login: 'dave' }
const by = (user, email = `${user.login}@acme.com`) => ({ email, user: { login: user.login, databaseId: user.id } })
const unlinked = (email) => ({ email, user: null })

const repository = (full_name, more) => ({ full_name, private: false, archived: false, has_issues: true, ...more })
const pullIn = (repo, number, user, ...commits) =>
  github.pulls.push({ repo, number, user, commits, head: { sha: `${repo}-${number}` } })
const pull = (...args) => pullIn('acme/board', ...args)
const say = (user, body, number, more) =>
  (github.comments[`acme/board#${number}`] ??= []).push({
    id: ++github.ids, user, body, created_at: LATER, updated_at: LATER, html_url: 'https://github.com/c/99', ...more,
  })
const status = (number, repo = 'acme/board') => github.statuses[`${repo}-${number}`]
const state = (number, repo) => status(number, repo)?.state
const asked = (number) => (github.comments[`acme/board#${number}`] ?? []).filter((c) => c.user.login === BOT)

beforeEach(() => {
  github = {
    repos: [repository('acme/board'), repository('acme/site')],
    pulls: [], issues: [], comments: {}, statuses: {}, ids: 0, writes: 0, claDate: '2026-01-01T00:00:00Z',
  }
  for (const name of ['remote.git', 'seed', 'clone']) rmSync(join(dir, name), { recursive: true, force: true })
  git(dir, 'init', '--bare', remote)
  git(dir, 'init', '--initial-branch', 'cla-signatures', 'seed')
  const seed = identify(join(dir, 'seed'))
  git(seed, 'commit', '--allow-empty', '-m', 'start')
  git(seed, 'push', remote, 'cla-signatures')
  git(dir, 'clone', '--branch', 'cla-signatures', remote, process.env.CLA_SIGNATURES)
  identify(process.env.CLA_SIGNATURES)
})

test('the owner and the bots have nothing to sign, and get no comment', async () => {
  pull(1, owner, [by(owner), unlinked('noreply@anthropic.com')], [unlinked('29139614+renovate[bot]@users.noreply.github.com')])
  assert.equal(await run(), true)
  assert.equal(state(1), 'success')
  assert.deepEqual(asked(1), [])
})

test('a contributor is asked once, signs, and the pull request is unblocked', async () => {
  pull(1, alice, [by(alice)])
  await run()
  assert.equal(state(1), 'pending')
  assert.match(asked(1)[0].body, /@alice/)
  const { writes } = github
  await run()
  assert.equal(github.writes, writes, 'a run without news writes nothing')

  say(alice, `  ${SENTENCE.toLowerCase()}\n`, 1)
  await run()
  assert.equal(state(1), 'success')
  assert.equal(asked(1).length, 1)
  assert.match(asked(1)[0].body, /Everyone signed/)
  const saved = signature(2)
  assert.equal(saved.login, 'alice')
  assert.equal(saved.comment, 'https://github.com/c/99')
  assert.equal(saved.cla, CLA)
  assert.match(saved.sha256, /^[0-9a-f]{64}$/)
})

test('a new commit is checked', async () => {
  pull(1, owner, [by(owner)])
  await run()
  github.pulls[0].commits.push([by(bob)])
  github.pulls[0].head.sha = 'pushed'
  await run()
  assert.equal(github.statuses.pushed.state, 'pending')
})

test('the contributors whose commits the owner carries sign too, co-authors and later pages included', async () => {
  pull(1, owner, [by(owner)], [by(owner), by(alice)], [by(bob)])
  await run()
  assert.match(status(1).description, /alice, bob/)
  say(alice, SENTENCE, 1)
  await run()
  assert.equal(state(1), 'pending')
  say(bob, SENTENCE, 1)
  await run()
  assert.equal(state(1), 'success')
})

test('writing commits under the name of the owner does not avoid the signature', async () => {
  pull(1, alice, [by(owner)])
  await run()
  assert.equal(state(1), 'pending')
})

test('nobody signs for somebody else, by quoting the sentence, or without a reason to', async () => {
  pull(1, alice, [by(alice)])
  say(bob, SENTENCE, 1)
  say(alice, `> ${SENTENCE}\n\nWhat does it mean?`, 1)
  await run()
  assert.deepEqual(files(), [])
  assert.equal(state(1), 'pending')
})

test('an edited comment signs nothing: somebody else can have edited it', async () => {
  pull(1, alice, [by(alice)])
  say(alice, SENTENCE, 1, { updated_at: '2026-01-02T03:05:00Z' })
  await run()
  assert.deepEqual(files(), [])
})

test('a comment older than the agreement does not sign it', async () => {
  pull(1, alice, [by(alice)])
  say(alice, SENTENCE, 1)
  github.claDate = '2026-02-01T00:00:00Z'
  await run()
  assert.deepEqual(files(), [])
})

test('a noreply address is found, an unknown author blocks', async () => {
  pull(1, owner, [unlinked('dave@users.noreply.github.com')])
  pull(2, owner, [unlinked('nobody@acme.com')])
  await run()
  assert.match(status(1).description, /dave/)
  assert.equal(state(2), 'pending')
  assert.match(asked(2)[0].body, /no GitHub account/)
  assert.doesNotMatch(asked(2)[0].body, /we need a signature/)
})

test('an issue labelled cla takes signatures for past work, another issue does not', async () => {
  github.issues.push({ repo: 'acme/board', number: 7, labels: [] })
  say(bob, SENTENCE, 7)
  await run()
  assert.deepEqual(files(), [])
  github.issues[0].labels.push('cla')
  await run()
  assert.equal(signature(3).login, 'bob')
})

test('a signature counts in every repository, in the same run', async () => {
  pullIn('acme/board', 1, alice, [by(alice)])
  pullIn('acme/site', 1, alice, [by(alice)])
  github.repos.reverse()
  say(alice, SENTENCE, 1)
  await run()
  assert.equal(state(1), 'success')
  assert.equal(state(1, 'acme/site'), 'success')
})

test('private and archived repositories are left alone', async () => {
  github.repos = [repository('acme/board', { private: true }), repository('acme/site', { archived: true })]
  pullIn('acme/board', 1, alice, [by(alice)])
  pullIn('acme/site', 1, alice, [by(alice)])
  await run()
  assert.equal(github.writes, 0)
})

test('a signature that cannot be saved unblocks nothing', async () => {
  pull(1, alice, [by(alice)])
  pull(2, alice, [by(alice)])
  say(alice, SENTENCE, 1)
  rmSync(remote, { recursive: true })
  await assert.rejects(run())
  assert.deepEqual(github.statuses, {})
})

test('when GitHub fails for a repository, the others are checked and the run fails', async () => {
  pullIn('acme/board', 1, owner, [by(owner)])
  pullIn('acme/site', 1, owner, [by(owner)])
  github.broken = 'acme/board'
  assert.equal(await run(), false)
  assert.equal(state(1), undefined)
  assert.equal(state(1, 'acme/site'), 'success')
})

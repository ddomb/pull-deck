// The components panel over a stand-in worker that answers from src/fixtures.ts. Its rows
// must be exactly the shared model's deckRows, the list the Herdr and Claude Code mods draw.
import { assert, mockHost, mount, test } from 'orca/testing'
import { searchReply, state } from './fixtures'
import { deckRows, toFound, toSnapshot } from './model.js'
import * as panel from './panel'
import type { Opened, Snapshot } from './protocol'

const snapshot = toSnapshot(200, JSON.stringify(state))
const search = ({ query }: { query: string }) => toFound(query, 200, JSON.stringify(searchReply(query)))

function host(opened: { prId?: string; scope?: string }[] = [], answer: Opened = { ok: true, focused: false }) {
  return mockHost({
    requests: {
      'deck.state': () => snapshot,
      'deck.search': search,
      'deck.open': ({ prId }) => (opened.push({ prId }), answer),
      'deck.openAll': ({ scope }) => (opened.push({ scope }), answer),
    },
  })
}

/** The drawn rows top to bottom, by the pr-<id> key each ListItem carries. */
const drawn = (view: Awaited<ReturnType<typeof mount>>) =>
  view.findAll({ type: 'ListItem' }).map(item => item.key)

test('draws the scope rows in the shared model order', async () => {
  const view = await mount(panel, { host: host() })
  if (snapshot.kind !== 'list') throw Error('fixture is not a list')
  assert.deepEqual(
    drawn(view),
    deckRows(snapshot, 'mine', null).map(row => `pr-${row.pr.id}`),
  )
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('search shows the bridge matches, and Enter opens the top one', async () => {
  const opened: { prId?: string }[] = []
  const view = await mount(panel, { host: host(opened) })
  if (snapshot.kind !== 'list') throw Error('fixture is not a list')
  await view.type({ label: 'Search' }, 'ci')
  assert.deepEqual(
    drawn(view),
    deckRows(snapshot, 'mine', search({ query: 'ci' })).map(row => `pr-${row.pr.id}`),
  )
  await view.submit({ label: 'Search' })
  assert.deepEqual(opened, [{ prId: 'pr-1003' }])
  await view.unmount()
})

test('a search with no match says the snapshot does not hold it', async () => {
  const view = await mount(panel, { host: host() })
  await view.type({ label: 'Search' }, 'zzzz-nomatch')
  assert.equal(view.findAll({ type: 'ListItem' }).length, 0)
  assert.ok(view.find({ text: /Not in your snapshot/ }))
  await view.unmount()
})

test('the dock opens the whole scope and shows a failure in words', async () => {
  const opened: { scope?: string }[] = []
  const view = await mount(panel, { host: host(opened, { ok: false, message: 'Tab could not be grouped' }) })
  await view.press({ text: /^Open \d+ in/ })
  assert.deepEqual(opened, [{ scope: 'mine' }])
  assert.ok(view.find({ text: /Tab could not be grouped/ }))
  await view.unmount()
})

/** What a closed panel left behind, drawn without setup: the first frame, before the worker answers. */
async function reopened(answer: Snapshot) {
  const first = await mount(panel, { host: mockHost({ requests: { 'deck.state': () => answer } }) })
  const { plugin } = first.persisted
  await first.unmount()
  return mount(panel.default, { persisted: { plugin } })
}

test('a reopened panel draws the last list at once', async () => {
  const view = await reopened(snapshot)
  assert.deepEqual(drawn(view), ['pr-pr-1001', 'pr-pr-1002', 'pr-pr-1003'])
  await view.unmount()
})

test('a reopened panel does not repeat a failure or a forgotten account', async () => {
  for (const answer of [toSnapshot(0, ''), { kind: 'onboarding' } as const]) {
    const view = await reopened(answer)
    assert.ok(view.find({ text: /Loading/ }))
    await view.unmount()
  }
})

test('the fresh reply replaces the saved list', async () => {
  if (snapshot.kind !== 'list') throw Error('fixture is not a list')
  const fresh = { ...snapshot, scopes: { ...snapshot.scopes, mine: snapshot.scopes.mine.slice(0, 1) } }
  const view = await mount(panel, {
    host: mockHost({ requests: { 'deck.state': () => fresh } }),
    persisted: { plugin: { list: snapshot } },
  })
  assert.deepEqual(drawn(view), ['pr-pr-1001'])
  await view.unmount()
})

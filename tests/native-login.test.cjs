const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const dir = path.join(__dirname, '../content/lazycat-injects')
function run(file, ctx) {
  const source = fs.readFileSync(path.join(dir, file), 'utf8')
  return Function('ctx', source)(ctx)
}

const key = 'navidrome.native-login.v1'
const resumeHeader = 'X-LazyCat-Navidrome-Resume'
const host = 'navidrome.example.test'
const saved = { id: 'id1', username: 'Alice', password: 'case-sensitive-pw' }
function token(id) {
  const payload = Buffer.from(JSON.stringify({ uid: id })).toString('base64url')
  return 'header.' + payload + '.signature'
}

function exchange({ method = 'POST', url = '/auth/login', uid = 'lc1', store = new Map(),
  payload = {}, headers = {}, origin = 'https://' + host } = {}) {
  const flow = new Map()
  let body = payload
  let reply
  let headerMap = new Headers({ Origin: origin, 'Content-Type': 'application/json', ...headers })
  const ctx = {
    safe_uid: uid, request: { method, path: url, host }, flow, persist: store,
    headers: { get: name => headerMap.get(name), del: name => headerMap.delete(name) },
    body: { getJSON: () => body, set: value => { body = value } },
    base64: { decode: value => Buffer.from(value, 'base64').toString('utf8') },
    response: { send: (status, message) => { reply = { status, message } } },
  }
  run('native-request.js', ctx)
  const upstreamBody = body
  return {
    flow, store, upstreamBody, get reply() { return reply },
    finish(status, data, headers = {}) {
      ctx.status = status
      body = data
      headerMap = new Headers(headers)
      run('native-response.js', ctx)
    },
  }
}

const loginResult = { id: 'id1', username: 'Alice', token: token('id1') }
for (const url of ['/auth/createAdmin', '/auth/login']) {
  test('remember verified native credentials atomically for ' + url, () => {
    const call = exchange({ url, payload: { username: 'alice', password: saved.password } })
    assert.equal(call.store.size, 0)
    call.finish(200, loginResult)
    assert.deepEqual(call.store.get(key), saved)
  })
}
test('reject failed responses, unexpected responses, anonymous and cross-origin requests', () => {
  for (const [options, status, result] of [
    [{}, 401, loginResult], [{}, 200, { error: 'invalid' }],
    [{}, 200, { ...loginResult, username: 'Bob' }],
    [{ uid: '' }, 200, loginResult], [{ origin: 'https://other.test' }, 200, loginResult],
    [{ url: '/rest/getUser' }, 200, loginResult], [{ method: 'GET' }, 200, loginResult],
  ]) {
    const store = new Map([[key, saved]])
    const call = exchange({ store, payload: { username: 'alice', password: 'bad' }, ...options })
    call.finish(status, result)
    assert.deepEqual(store.get(key), saved)
  }
})

const edit = { method: 'PUT', url: '/api/user/id1',
  headers: { 'X-ND-Authorization': 'Bearer ' + token('id1') },
  payload: { id: 'id1', userName: 'Renamed', currentPassword: saved.password, password: 'new-pw' } }
test('learn a confirmed self-edit on an existing account, even after an upgrade', () => {
  const call = exchange(edit)
  call.finish(200, { id: 'id1', userName: 'Renamed' }, { 'X-ND-Authorization': token('id1') })
  assert.deepEqual(call.store.get(key), { id: 'id1', username: 'Renamed', password: 'new-pw' })
})

test('never stage an administrator reset for another user or a non-password edit', () => {
  for (const options of [
    { headers: { 'X-ND-Authorization': 'Bearer ' + token('admin-id') } },
    { payload: { userName: 'Renamed' } }, { url: '/api/user/id1/library' },
    { method: 'POST', url: '/api/user' }, { headers: {} },
  ]) {
    const call = exchange({ ...edit, ...options })
    assert.equal(call.flow.size, 0)
    call.finish(200, { id: 'id1', userName: 'Renamed' }, { 'X-ND-Authorization': token('id1') })
    assert.equal(call.store.size, 0)
  }
})

test('only a confirmed self-change may replace that account’s password', () => {
  for (const [status, replyId, actor, record] of [
    [400, 'id1', 'id1', saved], [200, 'id2', 'id1', saved],
    [200, 'id1', 'id2', saved], [200, 'id1', 'id1', { ...saved, id: 'other' }],
  ]) {
    const store = new Map([[key, record]])
    const call = exchange({ ...edit, store })
    call.finish(status, { id: replyId, userName: 'Renamed' }, { 'X-ND-Authorization': token(actor) })
    assert.deepEqual(store.get(key), record)
  }
})

test('replay is same-origin, uses only this platform user’s record, and pins the native id', () => {
  const store = new Map([[key, saved]])
  const replay = { headers: { [resumeHeader]: '1' }, store }
  const call = exchange(replay)
  assert.deepEqual(call.upstreamBody, { username: saved.username, password: saved.password })
  call.finish(200, { ...loginResult, id: 'replacement' })
  assert.equal(call.reply.status, 409)
  assert.deepEqual(call.store.get(key), saved)
  for (const options of [{ store: new Map() }, { origin: 'https://other.test' }, { origin: '' }]) {
    const other = exchange({ ...replay, ...options })
    assert.deepEqual(other.upstreamBody, {})
    assert.ok(other.reply)
  }
})

function browser() {
  const source = fs.readFileSync(path.join(dir, 'native-browser.js'), 'utf8')
  const window = {}
  window.top = window
  const entries = new Map()
  const local = {
    getItem: k => entries.get(k) ?? null,
    setItem: (k, v) => entries.set(k, String(v)), removeItem: k => entries.delete(k),
  }
  const user = { value: '', disabled: false }, pass = { value: '', disabled: false }
  const buttons = { disabled: false }
  const form = { isConnected: true, querySelector: selector => {
    if (selector.includes('confirmPassword')) return state.setup ? {} : null
    if (selector.includes('username')) return user
    if (selector.includes('password')) return pass
    if (selector.includes('submit')) return buttons
    throw new Error('Unexpected selector ' + selector)
  } }
  const state = {
    window, local, form, user, requests: [], reloads: 0, uid: 'lc1', reply: null,
    location: { pathname: '/app/', hash: '#/login', reload: () => { state.reloads++ } },
    run() {
      return vm.runInNewContext(source, {
        ctx: { safe_uid: state.uid }, window, location: state.location,
        document: {
          documentElement: {}, querySelector: () => ({ form }),
          addEventListener(type, handle) { if (type === 'click') state.click = handle },
        }, localStorage: local,
        MutationObserver: class { observe() {} disconnect() {} },
        fetch: async (url, opts) => { state.requests.push({ url, opts }); return state.reply },
        setTimeout() {},
      })
    },
  }
  return state
}

test('resume restores a complete upstream session without passing a password to the page', async () => {
  const b = browser()
  const reply = { ...loginResult, name: 'Alice Example', isAdmin: true, subsonicSalt: 'abcd', subsonicToken: 'token' }
  b.reply = { ok: true, status: 200, json: async () => reply }
  await b.run()
  assert.equal(b.reloads, 1)
  assert.equal(b.local.getItem('is-authenticated'), 'true')
  assert.equal(b.local.getItem('userId'), 'id1')
  assert.equal(b.local.getItem('role'), 'admin')
  assert.equal(b.local.getItem('subsonic-salt'), 'abcd')
  assert.equal(b.local.getItem('subsonic-token'), 'token')
  assert.equal(b.requests.length, 1)
  const [{ url, opts }] = b.requests
  assert.equal(url, '/auth/login')
  assert.equal(opts.redirect, 'error')
  assert.deepEqual(JSON.parse(opts.body), {})
  assert.equal(opts.headers[resumeHeader], '1')
})

test('no retry loop with stale credentials or no saved account', async () => {
  for (const status of [204, 401, 409]) {
    const b = browser()
    b.reply = { ok: status < 300, status }
    await b.run()
    await b.run()
    assert.equal(b.requests.length, 1)
    assert.equal(b.reloads, 0)
    assert.equal(b.local.getItem('is-authenticated'), null)
  }
})

test('leave setup, other pages, typed forms, frames, existing sessions, and anonymous visitors alone', async () => {
  for (const configure of [
    b => { b.setup = true }, b => { b.uid = '' }, b => { b.location.hash = '#/user/id1' },
    b => { b.location.pathname = '/share/abc' }, b => { b.user.value = 'manual' },
    b => { b.window.top = {} }, b => { b.local.setItem('is-authenticated', 'true') },
  ]) {
    const b = browser()
    configure(b)
    await b.run()
    assert.equal(b.requests.length, 0)
  }
})

test('clear a prior platform user’s native session before resuming after an account switch', async () => {
  const b = browser()
  b.local.setItem('navidrome.lazycat-session-owner', 'previous-user')
  for (const field of ['is-authenticated', 'token', 'userId', 'role', 'subsonic-token']) {
    b.local.setItem(field, 'old-session')
  }
  b.local.setItem('theme', 'dark')
  await b.run()
  assert.equal(b.reloads, 1)
  assert.equal(b.requests.length, 0)
  assert.equal(b.local.getItem('is-authenticated'), null)
  assert.equal(b.local.getItem('token'), null)
  assert.equal(b.local.getItem('subsonic-token'), null)
  assert.equal(b.local.getItem('theme'), 'dark')
})

test('a manual login started while resume is in flight takes precedence', async () => {
  const b = browser()
  b.reply = { status: 200, json: async () => {
    b.user.value = 'other'
    return { ...loginResult, name: 'Alice', isAdmin: true, subsonicSalt: 'salt', subsonicToken: 'token' }
  } }
  await b.run()
  assert.equal(b.requests.length, 1)
  assert.equal(b.local.getItem('token'), null)
  assert.equal(b.reloads, 0)
})

test('interleaved anonymous, authenticated and failed logins keep their own per-flow record', () => {
  const alice = exchange({ uid: 'platform-a', payload: { username: 'alice', password: saved.password } })
  const bob = exchange({ uid: 'platform-b', payload: { username: 'Bob', password: 'bob-pw' } })
  const failed = exchange({ uid: 'platform-a', store: alice.store, payload: { username: 'alice', password: 'wrong' } })
  const anonymous = exchange({ uid: '', payload: { username: 'eve', password: 'eve-pw' } })
  bob.finish(200, { id: 'bob', username: 'Bob', token: token('bob') })
  alice.finish(200, loginResult)
  failed.finish(401, { error: 'incorrect' })
  anonymous.finish(200, { id: 'eve', username: 'eve', token: token('eve') })
  assert.deepEqual(alice.store.get(key), saved)
  assert.deepEqual(bob.store.get(key), { id: 'bob', username: 'Bob', password: 'bob-pw' })
  assert.equal(anonymous.store.size, 0)
})

test('explicit logout permits manual account switching until the next page load', async () => {
  const b = browser()
  b.location.hash = '#/album'
  b.local.setItem('is-authenticated', 'true')
  await b.run()
  b.click({ target: { closest: sel => sel === '.logout' ? {} : null } })
  b.location.hash = '#/login'
  b.local.removeItem('is-authenticated')
  await b.run()
  assert.equal(b.requests.length, 0)
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

function request(changes = {}, headerChanges = {}) {
  const app = 'navidrome.box.example'
  const headers = new Headers({
    'X-LazyCat-File-Picker': '1', Owner: 'owner-b', Cookie: 'test-session',
    'If-None-Match': '*', Origin: 'https://' + app, Authorization: 'test-app-token',
    ...headerChanges
  })
  let result
  const script = readFileSync(join(__dirname, '../content/lazycat-injects/file-bridge.js'), 'utf8')
  new Function('ctx', script)({
    safe_uid: 'test-user', params: { appDomain: app, boxDomain: 'box.example' },
    request: { host: app, path: '/__lazycat_file_bridge/Music/Album%201.m3u',
      raw_query: '', method: 'PUT', ...changes },
    headers: { get: key => headers.get(key), del: key => headers.delete(key) },
    response: { send: status => { result = { status } } },
    proxy: { to: (origin, opts) => { result = { origin, ...opts, headers } } }
  })
  return result
}

test('WebDAV bridge keeps session, owner and conditional PUT on this box only', () => {
  const r = request()
  assert.equal(r.origin, 'https://file.box.example')
  assert.equal(r.path, '/files/home/Music/Album%201.m3u')
  assert.equal(r.headers.get('Owner'), 'owner-b')
  assert.equal(r.headers.get('Cookie'), 'test-session')
  assert.equal(r.headers.get('If-None-Match'), '*')
  assert.equal(r.headers.has('Authorization'), false)
  assert.equal(r.headers.has('X-LazyCat-File-Picker'), false)
})

test('bridge rejects unrelated requests before forwarding', () => {
  assert.equal(request({ method: 'POST' }).status, 405)
  assert.equal(request({ host: 'another.box.example' }).status, 403)
  assert.equal(request({}, { 'X-LazyCat-File-Picker': '' }).status, 403)
  assert.equal(request({}, { Origin: 'https://another.box.example' }).status, 403)
  assert.equal(request({ path: '/anything' }).status, 400)
  assert.equal(request({ path: '/__lazycat_file_bridge/example/%2e%2e/file' }).status, 400)
  assert.equal(request({ raw_query: 'anything=else' }).status, 400)
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const asset = name => fs.readFileSync(path.join(__dirname, '../content/lazycat-injects', name), 'utf8')
const tick = () => new Promise(resolve => setImmediate(resolve))

// The browser and the external file iframe are fixtures. The injected chooser,
// file conversion, blob URL lifetime, path construction and event handlers are real.
function browser({ statuses = [201] } = {}) {
  const elements = [], requests = [], downloads = [], errors = []
  const origin = 'https://navidrome.box.heiyu.space'
  class Element extends EventTarget {
    style = {}; dataset = {}
    appendChild() {}
    append() {}
    attachShadow() { return new Element() }
    setAttribute() {}
    getAttribute() { return null }
    remove() {}
    focus() {}
    click() { this.dispatchEvent(new Event('click')) }
  }
  class Input extends Element {
    type = 'file'
    accept = 'image/*'
    localCalls = 0
    showPicker() { this.localCalls++ }
  }
  class Anchor extends Element {
    hasAttribute(name) { return name === 'download' && this.download !== undefined }
    click() { downloads.push({ name: this.download, href: this.href }) }
  }
  const document = Object.assign(new Element(), {
    body: new Element(), documentElement: new Element(),
    createElement(tagName) {
      const e = tagName === 'a' ? new Anchor() : new Element()
      e.tagName = tagName
      elements.push(e)
      return e
    }
  })
  const env = {
    HTMLInputElement: Input, HTMLAnchorElement: Anchor, Element, document,
    window: {}, customElements: { get: () => Element, whenDefined: async () => {} },
    navigator: { language: 'en' }, Event, File, Blob, URL, DOMException, WritableStream,
    location: new URL(origin), setTimeout: () => {}, console: { error: (...args) => errors.push(args) },
    MutationObserver: class { observe() {} disconnect() {} },
    DataTransfer: class {
      files = []
      items = { add: file => this.files.push(file) }
    },
    async fetch(url, options) {
      if (url.startsWith('blob:') || url.startsWith('data:')) return fetch(url, options)
      requests.push({ url, headers: options.headers })
      return new Response('PNG bytes', { headers: { 'content-type': 'image/png' } })
    },
    XMLHttpRequest: class {
      headers = {}; upload = {}
      open(method, url) { this.method = method; this.url = url }
      setRequestHeader(key, value) { this.headers[key] = value }
      send(body) {
        requests.push({ method: this.method, url: this.url, headers: this.headers, body })
        this.status = statuses.shift()
        this.onload()
      }
    },
  }
  vm.runInNewContext(asset('lzc-file-chooser-inject.js'), env)
  const picker = () => elements.find(e => e.tagName === 'lzc-file-picker')
  const folder = { filename: '/Music', basename: 'Music', owner: 'owner-b',
    webdavUrl: 'https://file.box.heiyu.space/files/home/Music' }
  async function submit(stat) {
    await tick()
    const event = new Event('submit')
    event.detail = [[stat]]
    picker().dispatchEvent(event)
    await tick()
  }
  return { Input, Anchor, requests, downloads, errors, folder, submit, picker,
    local: () => elements.find(e => e.textContent === 'Local files').click() }
}

test('artwork input returns the selected shared image to Navidrome as a File', async () => {
  const b = browser()
  const input = new b.Input()
  const events = []
  for (const name of ['input', 'change']) input.addEventListener(name, () => events.push(name))
  input.click()
  await tick()
  assert.equal(b.picker().accept, 'image/*')
  await b.submit({ ...b.folder, filename: '/Music/My image.png' })
  assert.deepEqual(events, ['input', 'change'])
  assert.equal(input.files[0].name, 'My image.png')
  assert.equal(await input.files[0].text(), 'PNG bytes')
  assert.equal(input.files[0].type, 'image/png')
  assert.equal(b.requests[0].url, '/__lazycat_file_bridge/Music/My%20image.png')
  assert.equal(b.requests[0].headers.Owner, 'owner-b')
  assert.equal(b.requests[0].headers['X-LazyCat-File-Picker'], '1')
})

test('artwork local tab opens the original input directly', () => {
  const b = browser()
  const input = new b.Input()
  input.click()
  b.local()
  assert.equal(input.localCalls, 1)
  assert.equal(b.requests.length, 0)
})

test('M3U save preserves content, owner, new-file precondition and retries a name collision', async () => {
  const b = browser({ statuses: [412, 201] })
  const link = Object.assign(new b.Anchor(), {
    href: URL.createObjectURL(new Blob(['#EXTM3U\n'], { type: 'audio/x-mpegurl' })), download: 'Mix.m3u'
  })
  link.click()
  URL.revokeObjectURL(link.href)
  await tick()
  assert.equal(b.picker().saveNames[0], 'Mix.m3u')
  await b.submit({ ...b.folder, saveName: '我的歌单.m3u' })
  assert.equal(b.requests.length, 2)
  assert.equal(decodeURIComponent(b.requests[1].url), '/__lazycat_file_bridge/Music/我的歌单 (1).m3u')
  assert.equal(b.requests[1].headers['If-None-Match'], '*')
  assert.equal(b.requests[1].headers.Owner, 'owner-b')
  assert.equal(b.requests[1].headers['X-LazyCat-File-Picker'], '1')
  assert.equal(await b.requests[1].body.text(), '#EXTM3U\n')
})

test('About TOML remains downloadable locally after immediate upstream URL revocation', async () => {
  const b = browser()
  const link = Object.assign(new b.Anchor(), {
    href: URL.createObjectURL(new Blob(['Port = 4533'])), download: 'navidrome.toml'
  })
  link.click()
  URL.revokeObjectURL(link.href)
  b.local()
  await tick()
  assert.equal(b.downloads.length, 1)
  assert.equal(b.downloads[0].name, 'navidrome.toml')
  assert.equal(await (await fetch(b.downloads[0].href)).text(), 'Port = 4533')
  URL.revokeObjectURL(b.downloads[0].href)
})

test('unsupported cloud paths are rejected before any file request', async () => {
  const b = browser()
  const input = new b.Input()
  input.click()
  await b.submit({ filename: '/Music/p.png', owner: 'owner-b', webdavUrl: 'https://other.example/upload' })
  assert.equal(b.requests.length, 0)
  assert.equal(b.errors.length, 1)
})

test('ordinary streamed downloads stay native', () => {
  const b = browser()
  const link = Object.assign(new b.Anchor(), { href: 'https://navidrome.box.heiyu.space/share/d/id', download: '' })
  link.click()
  assert.equal(b.downloads.length, 1)
  assert.equal(b.picker(), undefined)
})

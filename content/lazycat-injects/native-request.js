// LazyCat executes this hook only for authenticated requests on the three native UI routes.
if (!ctx.safe_uid) return;
const { method, path, host } = ctx.request;
const accountKey = 'navidrome.native-login.v1';
const flowKey = 'navidrome.pending';
const isLogin = method === 'POST' && path === '/auth/login';
const isSetup = method === 'POST' && path === '/auth/createAdmin';
const target = method === 'PUT' && /^\/api\/user\/([^/]+)$/.exec(path);
if (!isLogin && !isSetup && !target) return;

const origin = ctx.headers.get('Origin');
const sameOrigin = origin === 'https://' + host;
const fetchSite = ctx.headers.get('Sec-Fetch-Site');
const foreignSite = fetchSite && fetchSite !== 'same-origin';
if (isLogin && ctx.headers.get('X-LazyCat-Navidrome-Resume') === '1') {
  // The browser sends an empty JSON object. Only the gateway supplies the password.
  if (!sameOrigin || foreignSite) {
    ctx.response.send(403, 'Same-origin request required');
    return;
  }
  let account;
  try { account = ctx.persist.get(accountKey); } catch {}
  if (!account || !account.id || !account.username || !account.password) {
    ctx.response.send(204, '');
    return;
  }
  ctx.flow.set(flowKey, { action: 'resume', id: account.id });
  ctx.headers.del('X-LazyCat-Navidrome-Resume');
  ctx.body.set({ username: account.username, password: account.password }, { content_type: 'application/json' });
  return;
}
if (!sameOrigin || foreignSite) return;
if (target) {
  // Filter out edits to other accounts before even reading the form. The
  // response hook separately checks the signed identity returned by Navidrome.
  const bearer = String(ctx.headers.get('X-ND-Authorization') || '');
  const jwt = /^Bearer [^.]+\.([\w-]+)\.[\w-]+$/i.exec(bearer);
  if (!jwt) return;
  try {
    const b64 = jwt[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(ctx.base64.decode(b64 + '='.repeat((4 - b64.length % 4) % 4)));
    if (claims.uid !== target[1]) return;
  } catch { return; }
}
let body;
try { body = ctx.body.getJSON(); } catch { return; }
if (!body || typeof body.password !== 'string' || !body.password) return;
if (target) {
  if (typeof body.currentPassword !== 'string' || !body.currentPassword) return;
  ctx.flow.set(flowKey, { action: 'change', id: target[1], password: body.password });
} else if (typeof body.username === 'string' && body.username) {
  ctx.flow.set(flowKey, { action: 'login', username: body.username, password: body.password });
}

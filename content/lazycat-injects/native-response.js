if (!ctx.safe_uid || ctx.status !== 200) return;
const pending = ctx.flow.get('navidrome.pending');
if (!pending) return;
const key = 'navidrome.native-login.v1';
let result;
try { result = ctx.body.getJSON(); } catch {}
if (pending.action === 'resume') {
  // An account deleted and recreated with the same name has a different id.
  if (!result || result.id !== pending.id || !result.token) {
    ctx.response.send(409, 'Saved account does not match');
  }
  return;
}
if (!result || typeof result.id !== 'string' || !result.id) return;
let username;
if (pending.action === 'login') {
  username = result.username;
  if (typeof result.token !== 'string' || !result.token || typeof username !== 'string' ||
      username.toLowerCase() !== pending.username.toLowerCase()) return;
} else if (pending.action === 'change') {
  if (result.id !== pending.id) return;
  username = result.userName;
  // The successful PUT returns the reloaded user and an upstream-refreshed
  // JWT identifying the actor. An administrator can edit someone else's id.
  const jwt = /^[^.]+\.([\w-]+)\.[\w-]+$/.exec(String(ctx.headers.get('X-ND-Authorization') || ''));
  if (!jwt) return;
  try {
    const b64 = jwt[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(ctx.base64.decode(b64 + '='.repeat((4 - b64.length % 4) % 4)));
    if (claims.uid !== result.id) return;
    const saved = ctx.persist.get(key);
    if (saved && saved.id !== result.id) return;
  } catch { return; }
} else {
  return;
}
if (typeof username !== 'string' || !username) return;
try {
  ctx.persist.set(key, { id: result.id, username, password: pending.password });
} catch {
  // Storage availability must not change the native login or profile response.
}

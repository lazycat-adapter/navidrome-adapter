// Run on the native UI, under LazyCat authentication. The gateway keeps the
// saved password server-side. Only Navidrome's normal session reaches the page.
(async () => {
  if (!ctx.safe_uid || window !== window.top || location.pathname !== '/app/') return;
  const ownerKey = 'navidrome.lazycat-session-owner';
  const previousOwner = localStorage.getItem(ownerKey);
  if (previousOwner && previousOwner !== ctx.safe_uid) {
    for (const key of ['is-authenticated', 'token', 'userId', 'name', 'username',
      'avatar', 'role', 'subsonic-salt', 'subsonic-token']) localStorage.removeItem(key);
    localStorage.setItem(ownerKey, ctx.safe_uid);
    location.reload();
    return;
  }
  localStorage.setItem(ownerKey, ctx.safe_uid);

  // react-admin's Logout menu item navigates within this document. Let the
  // user switch accounts there; a new visit may resume the saved account.
  if (!window.__navidromeLazycatLogoutListener) {
    window.__navidromeLazycatLogoutListener = true;
    document.addEventListener('click', event => {
      if (event.target?.closest?.('.logout')) window.__navidromeLazycatResumeStarted = true;
    }, true);
  }
  const isLoginPage = () => location.pathname === '/app/' &&
    /^#\/login(?:\?.*)?$/.test(location.hash) && !localStorage.getItem('is-authenticated');
  if (!isLoginPage() || window.__navidromeLazycatResumeStarted) return;

  function canUse(form) {
    if (!form || !form.isConnected || !isLoginPage() ||
        form.querySelector('input[name="confirmPassword"]')) return false;
    const user = form.querySelector('input[name="username"]');
    const pass = form.querySelector('input[name="password"][type="password"]');
    const submit = form.querySelector('button[type="submit"]');
    return user && pass && submit && !user.value && !pass.value &&
      !user.disabled && !pass.disabled && !submit.disabled;
  }

  // The hash router can run before React mounts the login or first-admin form.
  const findForm = () => document.querySelector('#root form input[name="username"]')?.form;
  let form = findForm();
  if (!form) {
    form = await new Promise(resolve => {
      const observer = new MutationObserver(() => {
        const form = findForm();
        if (form || !isLoginPage()) finish(form);
      });
      function finish(form) {
        observer.disconnect();
        resolve(form);
      }
      observer.observe(document.documentElement, { childList: true, subtree: true });
      setTimeout(() => finish(null), 10000);
    });
  }
  if (!canUse(form) || window.__navidromeLazycatResumeStarted) return;
  window.__navidromeLazycatResumeStarted = true;

  try {
    const response = await fetch('/auth/login', {
      method: 'POST', mode: 'same-origin', credentials: 'same-origin',
      redirect: 'error', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-LazyCat-Navidrome-Resume': '1' },
      body: '{}',
    });
    if (response.status !== 200) return;
    const auth = await response.json();
    if (!canUse(form) || localStorage.getItem(ownerKey) !== ctx.safe_uid) return;
    if (!auth || !['token', 'id', 'name', 'username', 'subsonicSalt', 'subsonicToken']
      .every(key => typeof auth[key] === 'string' && auth[key]) || typeof auth.isAdmin !== 'boolean') return;

    // Keep these keys in sync with Navidrome 0.65.0 ui/src/authProvider.js.
    // Commit is-authenticated last, after the complete session is available.
    localStorage.setItem('token', auth.token);
    localStorage.setItem('userId', auth.id);
    localStorage.setItem('name', auth.name);
    localStorage.setItem('username', auth.username);
    localStorage.setItem('role', auth.isAdmin ? 'admin' : 'regular');
    if (auth.avatar) localStorage.setItem('avatar', auth.avatar);
    else localStorage.removeItem('avatar');
    localStorage.setItem('subsonic-salt', auth.subsonicSalt);
    localStorage.setItem('subsonic-token', auth.subsonicToken);
    localStorage.setItem('is-authenticated', 'true');
    location.reload();
  } catch {
    // A missing or stale binding, a network failure, or unavailable storage
    // leaves the native form usable. Never retry automatically on this page.
  }
})();

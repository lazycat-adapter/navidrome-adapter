// Only the chooser may read/write files. In particular, do not serve cloud
// documents as navigable pages on Navidrome's authenticated origin.
const prefix = "/__lazycat_file_bridge/";
const host = String(ctx.request.host).toLowerCase();
const app = String(ctx.params.appDomain).toLowerCase();
const box = String(ctx.params.boxDomain).toLowerCase();
const origin = ctx.headers.get("Origin");
if (!ctx.safe_uid || host !== app || !app.endsWith("." + box) ||
    (origin && origin !== "https://" + app) ||
    ctx.headers.get("X-LazyCat-File-Picker") !== "1") {
  ctx.response.send(403, "Invalid file bridge request");
  return;
}
if (!["GET", "HEAD", "PUT"].includes(ctx.request.method)) {
  ctx.response.send(405, "Unsupported file operation");
  return;
}
const path = String(ctx.request.path);
const relative = path.slice(prefix.length);
const checked = relative.replace(/%2e/ig, ".").replace(/%2f/ig, "/").replace(/%5c/ig, "\\");
if (!path.startsWith(prefix) || !relative || ctx.request.raw_query ||
    /[\\\x00-\x1f]/.test(checked) || checked.split("/").some(part => part === "." || part === "..")) {
  ctx.response.send(400, "Invalid file path");
  return;
}

ctx.headers.del("X-LazyCat-File-Picker");
ctx.headers.del("Origin");
ctx.headers.del("Referer");
ctx.headers.del("Authorization");
ctx.proxy.to("https://file." + box, {
  path: "/files/home/" + relative,
  use_target_host: true,
  timeout_ms: 120000,
  on_fail: "error",
});

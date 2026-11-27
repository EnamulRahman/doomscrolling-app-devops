// A hostile sync link must not break the app or pollute Object.prototype.
const { chromium } = require("playwright");
const URL = process.env.DS_URL || "http://localhost:8766/";
(async () => {
  const b = await chromium.launch(); let fail = 0;
  const ok = (c, m) => { console.log(c ? "✓" : "✗", m); if (!c) fail++; };
  const p = await (await b.newContext()).newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(URL); await p.waitForSelector(".topbar .sync-btn");
  // build a hostile code with the app's own encoder, then tamper with the decoded JSON
  const code = await p.evaluate(async () => {
    const good = await DS_SYNC.exportCode();
    const raw = good.slice(4).replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer())));
    json.X = JSON.parse('{"__proto__": {"r": 99, "w": 99}, "constructor": {"r": 5, "w": 5}}');
    json.U = { tab: "constructor", module: "__proto__", quiz: "<img src=x onerror=alert(1)>" };
    json.P = JSON.parse('{"__proto__": "x", "app": "<script>alert(1)</script>", "evil": "y"}');
    const z = new Uint8Array(await new Response(new Blob([new TextEncoder().encode(JSON.stringify(json))]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    let bin = ""; z.forEach((x) => (bin += String.fromCharCode(x)));
    return "DS2." + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  });
  await p.goto(URL + "#sync=" + code); await p.waitForTimeout(800);
  ok(await p.evaluate(() => ({}).r === undefined && ({}).w === undefined), "Object.prototype not polluted");
  await p.reload(); await p.waitForTimeout(800);
  ok(await p.locator(".tabbar button[aria-current='page']").count(), "app still loads after reload");
  ok(await p.evaluate(() => !("evil" in (DS_SYNC.state().project || {})) && !/[<>]/.test((DS_SYNC.state().project || {}).app || "")), "unknown or unsafe My project fields dropped");
  ok(!errs.length, "no page errors " + (errs.length ? JSON.stringify(errs.slice(0, 3)) : ""));
  await b.close(); process.exit(fail ? 1 : 0);
})();

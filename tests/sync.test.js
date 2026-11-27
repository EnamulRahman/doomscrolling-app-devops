// Two "devices" (separate browser contexts) sync progress both ways through the ☁️ Sync link.
// Run: python3 -m http.server 8766  (in the repo root), then  node tests/sync.test.js
const { chromium, devices } = require("playwright");
const URL = process.env.DS_URL || "http://localhost:8766/";
(async () => {
  const b = await chromium.launch(); let fail = 0;
  const ok = (cond, msg) => { console.log(cond ? "✓" : "✗", msg); if (!cond) fail++; };
  const device = async (opts) => { const c = await b.newContext(opts); const p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message)); await p.goto(URL); await p.waitForSelector(".topbar .sync-btn"); return p; };
  const laptop = await device({ viewport: { width: 1280, height: 800 } }), phone = await device({ ...devices["iPhone 13"] });
  // laptop: a lot of progress (worst case for link size)
  await laptop.evaluate(() => {
    const S = DS_SYNC.state();
    CURRICULUM.forEach((m) => { const seen = {}; let i = 0; m.lessons.forEach((l) => l.cards.forEach(() => (seen[i++] = 1))); S.learn[m.id] = { seen, last: i - 1 }; });
    MCQ.forEach((q, i) => (S.quiz[q.id] = { r: i % 3, w: i % 2 }));
    SCEN.forEach((s, i) => { if (i) S.scen[s.id] = i % 4 ? "r" : "w"; });
    LAB.forEach((t, ti) => t.stages.forEach((st, si) => st.steps.forEach((_, i) => (S.lab[ti ? `${t.id}:${si}.${i}` : `${si}.${i}`] = 1))));
    S.project = { app: "umami", port: "3000", health: "/api/heartbeat" }; S.ui.tab = "lab"; S.ui.labTrack = LAB[2].id;
  });
  // phone: some progress of its own, and its own project value
  await phone.evaluate(() => { const S = DS_SYNC.state(); S.scen[SCEN[0].id] = "r"; S.project = { region: "eu-west-2" }; });
  await laptop.click(".topbar .sync-btn"); await laptop.waitForSelector("#sheetBody .sync-row input");
  const link = await laptop.inputValue("#sheetBody .sync-row input");
  ok(await laptop.locator(".sync-qr svg").count(), `QR code shown (link length ${link.length})`);
  if (process.env.SHOTS) await laptop.screenshot({ path: process.env.SHOTS + "/ds-sync.png" });
  await phone.goto(link); await phone.waitForSelector(".toast");
  console.log("  toast:", await phone.locator(".toast").innerText());
  const st = await phone.evaluate(() => { const S = DS_SYNC.state(); return { cards: Object.values(S.learn).reduce((a, p) => a + Object.keys(p.seen).length, 0), quiz: Object.keys(S.quiz).length, scen: Object.keys(S.scen).length, lab: Object.keys(S.lab).length, project: S.project, tab: S.ui.tab, hash: location.hash }; });
  const exp = await laptop.evaluate(() => { const S = DS_SYNC.state(); return { cards: Object.values(S.learn).reduce((a, p) => a + Object.keys(p.seen).length, 0), quiz: Object.keys(S.quiz).length, scen: Object.keys(S.scen).length, lab: Object.keys(S.lab).length }; });
  ok(st.cards === exp.cards && st.quiz === exp.quiz && st.lab === exp.lab, `phone has all laptop progress (${st.cards} cards, ${st.quiz} quiz, ${st.lab} lab steps)`);
  ok(st.scen === exp.scen + 1, "phone kept its own scenario too (merge, not overwrite)");
  ok(st.project.app === "umami" && st.project.region === "eu-west-2", "My project merged: " + JSON.stringify(st.project));
  ok(st.tab === "lab" && (await phone.locator('.tabbar button[data-tab="lab"][aria-current="page"]').count()), "phone opens on the laptop's tab (Lab)");
  ok(st.hash === "", "sync link cleared from the address bar");
  await phone.reload(); ok((await phone.evaluate(() => Object.keys(DS_SYNC.state().lab).length)) === exp.lab, "progress survives a reload");
  // reverse direction by pasting a code
  const code = await phone.evaluate(() => DS_SYNC.exportCode());
  await laptop.fill("#sheetBody .sync-row:last-of-type input", code); await laptop.locator("#sheetBody .sync-row:last-of-type button").click();
  await laptop.waitForSelector(".toast");
  ok((await laptop.evaluate(() => DS_SYNC.state().scen[SCEN[0].id])) === "r", "laptop got the phone's progress by pasting a code");
  // quiz tallies don't double on repeated syncs
  const q1 = await laptop.evaluate(() => JSON.stringify(DS_SYNC.state().quiz));
  await laptop.evaluate((c) => DS_SYNC.importCode(c), code);
  ok(q1 === (await laptop.evaluate(() => JSON.stringify(DS_SYNC.state().quiz))), "re-syncing doesn't inflate quiz scores");
  ok((await laptop.evaluate(() => DS_SYNC.importCode("garbage"))) === null, "garbage code rejected");
  const errs = [...laptop.errs, ...phone.errs]; ok(!errs.length, "no page errors " + (errs.length ? JSON.stringify(errs) : ""));
  await b.close(); process.exit(fail ? 1 : 0);
})();

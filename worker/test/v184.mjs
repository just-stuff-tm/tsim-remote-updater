// v1.8.4: Heltec hold-off (ho/hlo/hhi + HOLD/RELEASE), fw-gated. Run: node test/v184.mjs
import worker, {
  validatePower, pwrCfgCmd, DEFAULT_POWER, HOLD_FW, QC48_FW, fwAtLeast, dashboardPage,
  isSysCmd, isHoldCmd, pickHold, isHeltecHeld, holdStateText, tlFields, radioDebugReport,
} from "../src/index.js";
import assert from "node:assert";

assert.equal(HOLD_FW, "1.8.4");
assert.equal(QC48_FW, "1.8.3");
assert.equal(fwAtLeast("tsim-updater 1.8.4", HOLD_FW), true);
assert.equal(fwAtLeast("tsim-updater 1.8.3", HOLD_FW), false);
assert.equal(isSysCmd("HOLD"), true);
assert.equal(isSysCmd("RELEASE"), true);
assert.equal(isHoldCmd("hold"), true);
assert.equal(isHoldCmd("PWRCFG scale=1"), false);
assert.equal(pwrCfgCmd(DEFAULT_POWER), "PWRCFG scale=1 off=0 en=0 lo=3.40 hi=3.75 int=30 imm=0", "older PWRCFG stays byte-identical");
assert.equal(pwrCfgCmd({ ...DEFAULT_POWER, ho: false, hlo: 3.3, hhi: 3.7 }), "PWRCFG scale=1 off=0 en=0 lo=3.40 hi=3.75 int=30 imm=0 ho=0 hlo=3.30 hhi=3.70");
assert.equal(pwrCfgCmd({ ...DEFAULT_POWER, ho: true, hlo: 3.3, hhi: 3.7 }), "PWRCFG scale=1 off=0 en=0 lo=3.40 hi=3.75 int=30 imm=0 ho=1 hlo=3.30 hhi=3.70");

const old = validatePower({}, { lb_en: true, lb_lo: 3.4, lb_hi: 3.75 }, 3.9);
assert.equal(old.ho, undefined, "older callers without ho/fw do not grow hold keys");
assert.equal(old.hlo, undefined);

const on184 = validatePower({}, { ho: false, hlo: 3.3, hhi: 3.7, lb_en: true, lb_lo: 3.4, lb_hi: 3.75 }, 3.9, "tsim-updater 1.8.4");
assert.equal(on184.ho, false);
assert.equal(on184.hlo, 3.3);
assert.equal(on184.hhi, 3.7);
assert.match(pwrCfgCmd(on184), /\bho=0 hlo=3.30 hhi=3.70\b/);
assert.equal(validatePower({}, { lb_en: true, lb_lo: 3.4, lb_hi: 3.75 }, 3.9, "tsim-updater 1.8.4").ho, undefined, "lb-only save on 1.8.4 does not invent hold keys");

assert.throws(() => validatePower({}, { ho: true, hlo: 3.3, hhi: 3.5, lb_lo: 3.4, lb_hi: 3.75 }, 3.9, "tsim-updater 1.8.4"), /at least 10% higher/);
assert.throws(() => validatePower({}, { ho: true, hlo: 3.4, hhi: 3.8, lb_lo: 3.4, lb_hi: 3.75 }, 3.9, "tsim-updater 1.8.4"), /below the repeat-off threshold/);
assert.equal(validatePower({}, { ho: true, hlo: 3.3, hhi: 3.63, lb_lo: 3.4, lb_hi: 3.75 }, 3.9, "tsim-updater 1.8.4").hhi, 3.63);

assert.deepEqual(pickHold({ heltec_hold: 1, hold_reason: "battery", ho: 1, hlo: 3.3, hhi: 3.7 }), { heltec_hold: 1, hold_reason: "battery", ho: 1, hlo: 3.3, hhi: 3.7 });
assert.equal(pickHold({ hold_reason: "<script>x" }).hold_reason, "");
assert.equal(isHeltecHeld({ heltec_hold: 1, hold_reason: "battery" }), true);
assert.equal(isHeltecHeld({ heltec_hold: 0, hold_reason: "" }), false);
assert.equal(holdStateText({ heltec_hold: 1, hold_reason: "battery" }), "held in reset (battery)");
assert.equal(holdStateText({ heltec_hold: 1, hold_reason: "manual" }), "held in reset (manual)");
assert.equal(holdStateText({ heltec_hold: 0 }), "running");

const tf = tlFields({ hh: 1, hr: "manual", ho: 0, hlo: 3.3, hhi: 3.7, bv: 3.5 });
assert.equal(tf.heltec_hold, 1);
assert.equal(tf.hold_reason, "manual");
assert.equal(tf.ho, 0);
assert.equal(tf.battery_v, 3.5);

const heldRep = radioDebugReport({
  history: [{ received_at: "2026-12-01T00:00:00Z", type: "mesh", msg: "Mesh snapshot: 0 neighbors" }, { received_at: "2026-12-01T03:00:00Z", type: "status", msg: "Status report" }],
  latest: { received_at: "2026-12-01T03:00:00Z", heltec_hold: 1, hold_reason: "battery", battery_v: 3.2 },
});
assert.equal(heldRep.kind, "held");
assert.match(heldRep.verdict, /held in reset \(battery\)/);

const html = dashboardPage({ id: "tsim-1", name: "x" });
assert.ok(html.includes("Heltec hold-off"));
assert.ok(html.includes("(needs T-SIM 1.8.4)"));
assert.ok(html.includes("Hold Heltec in reset below"));
assert.ok(html.includes("Release at"));
assert.ok(html.includes(">Hold Heltec<"));
assert.ok(html.includes(">Release Heltec<"));
assert.ok(html.includes("id=\"hof\""));
assert.ok(html.includes("id=\"holdq\""));
assert.ok(html.includes("heltec-hold"));
assert.ok(html.includes("stock MeshCore"));
assert.ok(html.includes("still draws some current"));
for (const mm of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(mm[1]);

const kv = new Map();
const STATE = { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k),
  list: async ({ prefix }) => ({ keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }) };
const env = { STATE, HOLOGRAM_API_KEY: "k", ADMIN_TOKEN: "admintok", SESSION_SECRET: "sess-secret-for-tests" };
let holo = 0;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.includes("hologram")) { holo++; return new Response(JSON.stringify({ success: true })); }
  if (url.includes("api.github.com")) return new Response(JSON.stringify({ tag_name: "v1.8.4", assets: [] }));
  throw new Error("unexpected fetch " + url);
};
const B = "https://w";
const call = (path, init = {}) => worker.fetch(new Request(B + path, init), env);
const admin = (path, method = "GET", body) => call(path, { method, headers: { Authorization: "Bearer admintok", "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
const J = (o) => JSON.parse(kv.get(o) || "null");

{
  let r = await admin("/admin/devices", "POST", { id: "v184-1", name: "Hold", hologram_device_id: "7654321", heltec_fw: "base" });
  assert.equal(r.status, 201); const dv = await r.json();
  const ingest = (o) => call("/ingest/v184-1", { method: "POST", headers: { "X-Device-Key": dv.ingest_key, "Content-Type": "application/json" }, body: JSON.stringify(o) });
  r = await call("/login", { method: "POST", headers: { "CF-Connecting-IP": "8.8.8.8", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ device: "v184-1", password: dv.password }) });
  const ck = r.headers.get("Set-Cookie").split(";")[0];
  const P = (a, body) => call("/api/d/v184-1/" + a, { method: "POST", headers: { Cookie: ck, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const TEL = async () => (await call("/api/d/v184-1/telemetry", { headers: { Cookie: ck } })).json();
  const unthrottle = () => { const s = J("state:v184-1") || {}; delete s.last_send_ts; kv.set("state:v184-1", JSON.stringify(s)); };

  await ingest({ type: "status", fw: "tsim-updater 1.8.3", battery_v: 3.9, lb_en: false, lb_state: 0, lb_lo: 3.4, lb_hi: 3.75, lb_int: 30 });
  let tl = await TEL();
  assert.equal(tl.power.hold_supported, false);

  r = await P("power", { ho: true, hlo: 3.3, hhi: 3.7, lb_lo: 3.4, lb_hi: 3.75 });
  let j = await r.json();
  assert.equal(r.status, 409, JSON.stringify(j));
  assert.match(j.error, /Heltec hold-off needs T-SIM firmware 1\.8\.4 or newer/);

  r = await P("heltec-hold", { cmd: "HOLD" });
  j = await r.json();
  assert.equal(r.status, 409, JSON.stringify(j));
  assert.match(j.error, /Hold Heltec \/ Release Heltec need T-SIM firmware 1\.8\.4 or newer/);

  r = await P("heltec-hold", { cmd: "RELEASE" });
  assert.equal(r.status, 409);

  const h0 = holo;
  await ingest({ type: "status", fw: "tsim-updater 1.8.4", battery_v: 3.9, battery_raw_v: 3.9, lb_en: false, lb_state: 0, lb_lo: 3.4, lb_hi: 3.75, lb_int: 30, heltec_hold: 0, hold_reason: "", ho: 0, hlo: 3.3, hhi: 3.7 });
  tl = await TEL();
  assert.equal(tl.power.hold_supported, true);
  assert.equal(tl.latest.heltec_hold, 0);
  assert.equal(tl.latest.hold_reason, "");
  assert.equal(tl.latest.ho, 0);
  assert.equal(tl.latest.hlo, 3.3);

  r = await P("power", { ho: true, hlo: 3.3, hhi: 3.5, lb_lo: 3.4, lb_hi: 3.75 });
  assert.equal(r.status, 400, "hysteresis");

  r = await P("power", { ho: true, hlo: 3.4, hhi: 3.8, lb_lo: 3.4, lb_hi: 3.75 });
  assert.equal(r.status, 400, "hlo must be below lo");

  kv.set("cmds:v184-1", "[]");
  r = await P("power", { ho: true, hlo: 3.3, hhi: 3.7, lb_en: true, lb_lo: 3.4, lb_hi: 3.75 });
  j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.power.ho, true);
  assert.equal(j.power.hlo, 3.3);
  assert.equal(j.power.hhi, 3.7);
  assert.match(j.queued.cmd, /^PWRCFG /);
  assert.match(j.queued.cmd, /\bho=1 hlo=3.30 hhi=3.70\b/);
  assert.equal(j.queued.sys, true);
  assert.equal(holo, h0, "hold settings are queued, not texted");

  const txt = await (await call("/api/dev/v184-1/commands?sys=1", { headers: { "X-Device-Key": dv.ingest_key } })).text();
  assert.match(txt, /PWRCFG .*ho=1 hlo=3.30 hhi=3.70/);

  kv.set("cmds:v184-1", "[]");
  r = await P("heltec-hold", { cmd: "HOLD" });
  j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.queued.cmd, "HOLD");
  assert.equal(j.queued.sys, true);
  assert.equal(j.wake, null);
  assert.equal(holo, h0, "HOLD is queued only");

  r = await P("heltec-hold", { cmd: "RELEASE" });
  j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.queued.cmd, "RELEASE");
  const cmds = J("cmds:v184-1");
  assert.equal(cmds.filter((c) => c.status === "queued" && (c.cmd === "HOLD" || c.cmd === "RELEASE")).length, 1, "RELEASE replaces queued HOLD");

  unthrottle();
  r = await P("heltec-hold", { cmd: "HOLD", send: true });
  j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.queued.cmd, "HOLD");
  assert.equal(j.wake.sent, true);
  assert.equal(holo, h0 + 1);

  const served = await (await call("/api/dev/v184-1/commands?sys=1", { headers: { "X-Device-Key": dv.ingest_key } })).text();
  assert.match(served, /\tHOLD\n/);

  await ingest({ type: "status", fw: "tsim-updater 1.8.4", battery_v: 3.21, heltec_hold: 1, hold_reason: "battery", ho: 1, hlo: 3.3, hhi: 3.7, lb_en: true, lb_state: 1, lb_lo: 3.4, lb_hi: 3.75, lb_int: 30 });
  tl = await TEL();
  assert.equal(tl.latest.heltec_hold, 1);
  assert.equal(tl.latest.hold_reason, "battery");
  assert.equal(tl.radio_debug.kind, "held");

  await ingest({ type: "heartbeat", fw: "tsim-updater 1.8.4", stage: "ok", reason: "heltec-reboot", src: "awake", heltec_hold: 1, hold_reason: "battery", wd: { int: 180, hb: 1, chk: 1, ok: 1, soft: 0, hard: 0, fail: 0, fails: 0 } });
  const hist = J("telem:v184-1:history") || [];
  assert.equal(hist.some((x) => /Heltec reboot detected/.test(x.msg || "")), false, "held: no reboot-detected alarm");

  await ingest({ type: "mesh", heltec_cli: "asleep", error: "no reply from Heltec", heltec_hold: 1, hold_reason: "battery" });
  const st = J("state:v184-1") || {};
  assert.notEqual(st.heltec_powersaving, true, "held: no-reply does not flag power saving");

  unthrottle();
  r = await P("update-latest");
  j = await r.json();
  assert.equal(r.status, 409, JSON.stringify(j));
  assert.match(j.error, /held in reset/);

  await ingest({ type: "status", fw: "tsim-updater 1.8.4", battery_v: 3.9, heltec_hold: 0, hold_reason: "", ho: 1, hlo: 3.3, hhi: 3.7 });
  tl = await TEL();
  assert.equal(tl.latest.heltec_hold, 0);
  assert.equal(holdStateText(tl.latest), "running");

  await ingest({ type: "heartbeat", fw: "tsim-updater 1.8.4", stage: "ok", heltec_hold: 1, hold_reason: "manual", wd: { int: 180, hb: 1, chk: 2, ok: 2 } });
  tl = await TEL();
  assert.equal(tl.latest.heltec_hold, 1);
  assert.equal(tl.latest.hold_reason, "manual");
}

console.log("v1.8.4 worker tests OK (hold-off, HOLD/RELEASE, fw-gated, ingest, no false alarms)");

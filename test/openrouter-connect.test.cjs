// 「連接 OpenRouter」 (content/openrouter-connect.js) against a pretend OpenRouter: the address, the code for a key, what never
// ends a connection, the errors and the paste box. The socket itself runs in the e2e suite.
const test = require("node:test"), assert = require("node:assert/strict"), nodeCrypto = require("node:crypto");
const OC = require("../content/openrouter-connect.js");
const KEY = "sk-or-v1-" + "a".repeat(64);
const res = (status, json) => ({ ok: status < 300, status, text: async () => JSON.stringify(json) });

function rig(over = {}) {
	let r = { calls: [], saved: [], launched: [], changes: [], closed: 0, timers: [], replies: [] };
	r.deps = Object.assign({
		listen: (h) => { r.handler = h; return { port: 51423, close: () => r.closed++ }; },
		fetch: async (url, init) => { r.calls.push({ url, init }); let x = r.replies.shift() || res(200, { key: KEY, user_id: "u" }); if (x instanceof Error) throw x; return x; },
		crypto: nodeCrypto.webcrypto, setTimeout: (f, ms) => (r.timers.push({ f, ms }), r.timers.length), clearTimeout: (i) => { if (i) r.timers[i - 1].off = true; },
		launch: u => r.launched.push(u), saveKey: async k => r.saved.push(k), language: () => "zh-TW", onChange: c => r.changes.push(c),
	}, over);
	r.c = OC.createConnector(r.deps);
	r.get = q => r.handler({ method: "GET", target: `/openrouter?${new URLSearchParams(q)}`, host: "localhost:51423" });
	r.state = () => new URL(r.c.url()).searchParams.get("state");
	return r;
}

test("challenge: RFC 7636 appendix B", async () => assert.equal(await OC.challengeOf(nodeCrypto.webcrypto, "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"));

test("address: S256, localhost callback, label, state; limit and expiry only when asked; the code page has no callback", async () => {
	let r = rig();
	await r.c.start({ limit: 5, expiration: "180-days" });
	let q = new URL(r.launched[0]);
	assert.equal(q.origin + q.pathname, "https://openrouter.ai/auth");
	assert.deepEqual([...q.searchParams.keys()], ["callback_url", "code_challenge", "code_challenge_method", "key_label", "state", "limit", "expiration"]);
	assert.equal(q.searchParams.get("callback_url"), "http://localhost:51423/openrouter");
	assert.equal(new URL(r.c.codeURL()).searchParams.has("callback_url"), false);
	assert.ok(!r.launched[0].includes("verifier"));
});

test("code → key: the verifier matches the challenge, the key is saved once, then everything closes", async () => {
	let r = rig();
	await r.c.start();
	let challenge = new URL(r.launched[0]).searchParams.get("code_challenge"), state = r.state();
	let [a, b] = await Promise.all([r.get({ code: "auth_code_1", state }), r.get({ code: "auth_code_1", state })]);
	a.done(); b.done();
	assert.match(a.body, /連上了/);
	assert.equal(r.calls.length, 1);
	let sent = JSON.parse(r.calls[0].init.body);
	assert.equal(await OC.challengeOf(nodeCrypto.webcrypto, sent.code_verifier), challenge);
	assert.equal(r.calls[0].init.credentials, "omit");
	assert.deepEqual([r.saved, r.closed, r.c.state, r.c.url()], [[KEY], 1, "connected", ""]);
	assert.equal((await r.get({ code: "auth_code_1", state })).status, 410);
});

test("somebody else's request, a refusal, another host or method: nothing is exchanged and the wait goes on", async () => {
	let r = rig();
	await r.c.start();
	assert.equal((await r.get({ code: "auth_code_1", state: "x" })).status, 400);
	assert.equal((await r.get({ code: "auth_code_1" })).status, 400);
	assert.match((await r.get({ error: "access_denied" })).body, /沒有同意/);
	assert.equal((await r.handler({ method: "GET", target: `/openrouter?code=auth_code_1&state=${r.state()}`, host: "evil.example:51423" })).status, 404);
	assert.equal((await r.handler({ method: "POST", target: "/openrouter", host: "localhost:51423" })).status, 404);
	assert.deepEqual([r.calls.length, r.c.state, r.closed], [0, "waiting", 0]);
});

test("a second click opens the same address; new connections never share secrets", async () => {
	let r = rig();
	await r.c.start(); await r.c.start();
	assert.equal(r.launched[0], r.launched[1]);
	r.c.cancel(); await r.c.start();
	assert.notEqual(r.launched[0], r.launched[2]);
	assert.equal(r.closed, 1);
});

test("errors: expired, refused, offline (retry), unreadable, not saved (retry keeps the key)", async () => {
	let r = rig({ saveKey: async () => { if (!r.open) throw new Error("locked"); r.saved.push(1); } });
	await r.c.start();
	r.replies = [res(403, { error: { message: "Authorization code expired" } }), res(403, { error: { message: "Invalid code or code_verifier" } }), new TypeError("NetworkError"), res(200, {}), res(200, { key: KEY })];
	assert.equal((await r.c.paste("auth_code_1")).reason, "codeExpired");
	assert.equal((await r.c.paste("auth_code_2")).reason, "codeRefused");
	assert.equal((await r.c.retry()).reason, "pasteLate");
	assert.equal((await r.c.paste("auth_code_3")).reason, "network");
	assert.equal((await r.c.retry()).reason, "answer");
	assert.equal((await r.c.paste("auth_code_4")).reason, "save");
	r.open = true;
	assert.equal((await r.c.retry()).ok, true);
	assert.equal(r.calls.length, 5);
	assert.equal(r.c.state, "connected");
});

test("10 minutes; cancel while exchanging saves nothing", async () => {
	let r = rig();
	await r.c.start();
	let t = r.timers.findLast(x => !x.off);
	assert.equal(t.ms, 600000);
	t.f();
	assert.deepEqual([r.c.state, r.c.reason, r.closed], ["idle", "timeout", 1]);
	let go; r = rig({ fetch: () => new Promise(x => go = x) });
	await r.c.start();
	let p = r.c.paste("auth_code_1"); r.c.cancel(); go(res(200, { key: KEY }));
	assert.equal((await p).ok, false);
	assert.deepEqual(r.saved, []);
});

test("the paste box: code, address, key, nonsense", () => {
	assert.equal(OC.readPasted("「auth_code_abc」", "s").code, "auth_code_abc");
	assert.equal(OC.readPasted("localhost:1/openrouter?code=auth_code_abc&state=s", "s").code, "auth_code_abc");
	assert.equal(OC.readPasted(KEY, "").kind, "key");
	for (let x of ["", "sk-ant-api03-aaaaaaaaaaaa", "my code", "https://openrouter.ai/auth"]) assert.equal(OC.readPasted(x, "s").kind, "bad", x);
});


test("a web page instead of OpenRouter's answer (a school or hospital network): the key is not called expired or refused", async () => {
	let page = status => ({ ok: status < 300, status, text: async () => "<html><title>Your session has expired</title></html>" });
	for (let status of [200, 401, 403]) {
		assert.deepEqual(await OC.inspectKey({ fetch: async () => page(status), setTimeout, clearTimeout }, KEY), { ok: null, reason: "blocked" }, String(status));
	}
	assert.equal((await OC.inspectKey({ fetch: async () => page(503), setTimeout, clearTimeout }, KEY)).reason, "busy");
	let r = rig();
	await r.c.start();
	r.replies = [page(403), res(200, { key: KEY })];
	assert.equal((await r.c.paste("auth_code_1")).reason, "network");
	assert.equal((await r.c.retry()).ok, true, "the code is still good");
});

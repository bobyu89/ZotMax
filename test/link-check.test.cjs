"use strict";
// test/live/check-links.mjs (the CI "live" job): an HTTP 429 from an API is the service rate-limiting
// the runner, not ZotMax breaking, so it must not fail the job; real breakage still must.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "live", "check-links.mjs")).href);

function silence(t) {
	let orig = console.log;
	console.log = () => {};
	t.after(() => { console.log = orig; });
}

test("live check: OpenAlex 429 is rate-limited (inconclusive), not a failure, and the rest of the suite is skipped", async (t) => {
	silence(t);
	let { makeSuite, renderReport } = await load();
	let s = makeSuite("OpenAlex", { pause: 0 });
	let ran = [];
	await s.check("seed", async () => { ran.push("seed"); });
	// The exact messages from the CI runs on #54 and #55
	await s.check("chase() end to end", async () => {
		ran.push("chase");
		throw new Error("status 失敗：OpenAlex 回應 429（請求太頻繁或超過每日額度，請稍後再試）");
	});
	await s.check("listWorks() past one page", async () => { ran.push("list"); throw new Error("OpenAlex 回應 429（請求太頻繁或超過每日額度，請稍後再試）"); });
	assert.deepEqual(ran, ["seed", "chase"], "no more requests once rate-limited");
	assert.ok(s.checks.every(c => c.ok), "nothing counts as a failure");
	assert.deepEqual(s.checks.map(c => c.inconclusive), [false, true, true]);
	assert.equal(s.limited, "chase() end to end");

	let md = renderReport({ catalog: [], extra: [], api: [s], failures: [] });
	assert.match(md, /\*\*No clear breakage\.\*\*/);
	assert.match(md, /Rate-limited, not checked this run:\*\* OpenAlex \(2 checks\)/);
	assert.match(md, /\| chase\(\) end to end \| 🚧 rate-limited \(inconclusive\) \|/);
	assert.doesNotMatch(md, /❌ FAIL/);
});

test("live check: a getJSON check that ends on HTTP 429 is inconclusive too", async (t) => {
	silence(t);
	let { makeSuite } = await load();
	let s = makeSuite("NCBI", { pause: 0 });
	await s.check("esearch", async () => { throw new Error("HTTP 429 {\"error\":\"API rate limit exceeded\"}"); });
	assert.equal(s.checks[0].ok, true);
	assert.equal(s.checks[0].inconclusive, true);
});

test("live check: real breakage still fails (a 429 inside other text is not a rate limit)", async (t) => {
	silence(t);
	let { makeSuite } = await load();
	let s = makeSuite("OpenAlex", { pause: 0 });
	await s.check("fields", async () => { throw new Error("work: referenced_works (missing)"); });
	await s.check("count", async () => { throw new Error("meta.count 429 vs referenced_works 12"); });
	await s.check("404", async () => { throw new Error("HTTP 404 not found"); });
	assert.deepEqual(s.checks.map(c => c.ok), [false, false, false]);
	assert.equal(s.limited, "");
	assert.ok(s.checks.every(c => c.details.some(d => d.startsWith("❌"))));
});

const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../content/retraction.js");

const G_BANNED = ["不要引用", "請刪除", "已排除", "必須排除", "查完了", "已完整", "足夠", "合格", "不及格", "紅燈", "綠燈"];

test("localISODate: a Date by its local date, a date string as written, anything else empty", () => {
	assert.equal(R.localISODate(new Date(1977, 3, 15)), "1977-04-15", "local getters: Zotero parses the SQL date as local");
	assert.equal(R.localISODate(new Date(2023, 0, 5, 23, 59)), "2023-01-05");
	assert.equal(R.localISODate("2023-04-15"), "2023-04-15");
	assert.equal(R.localISODate("2023-04-15 00:00:00"), "2023-04-15");
	assert.equal(R.localISODate(new Date("nope")), "");
	for (let v of [null, undefined, "", "April 2023", 1977, {}]) assert.equal(R.localISODate(v), "", String(v));
});

test("normalizeRetraction: Zotero's row → date, reasons, http(s) links, the notice's DOI and PMID; never throws", () => {
	let info = R.normalizeRetraction({
		date: new Date(1977, 3, 15), pmid: 993, retractionPMID: 195582, retractionDOI: " 10.1000/notice.1 ",
		reasons: [" Results Not Reproducible ", "Results Not Reproducible", "", null, "Falsification/Fabrication of Data"],
		urls: ["https://retractionwatch.com/a", "ftp://x", "javascript:alert(1)", "http://b.org/c", "https://retractionwatch.com/a"],
	});
	assert.deepEqual(info, {
		date: "1977-04-15",
		reasons: ["Results Not Reproducible", "Falsification/Fabrication of Data"],
		urls: ["https://retractionwatch.com/a", "http://b.org/c"],
		noticeDOI: "10.1000/notice.1",
		noticePMID: "195582",
	});
	// The example row from Zotero's own tests: a date string
	assert.equal(R.normalizeRetraction({ date: "1977-04-15", pmid: 993, retractionPMID: 195582, reasons: ["Results Not Reproducible"], urls: [] }).date, "1977-04-15");
	let empty = { date: "", reasons: [], urls: [], noticeDOI: "", noticePMID: "" };
	for (let v of [false, null, undefined, "x", 3]) assert.deepEqual(R.normalizeRetraction(v), empty, String(v));
	assert.deepEqual(R.normalizeRetraction({ reasons: "not a list", urls: { a: 1 }, retractionPMID: "abc" }), empty);
	// Caps: 8 reasons, 5 links
	let many = R.normalizeRetraction({ reasons: Array.from({ length: 12 }, (_, i) => `r${i}`), urls: Array.from({ length: 9 }, (_, i) => `https://x/${i}`) });
	assert.equal(many.reasons.length, 8);
	assert.equal(many.urls.length, 5);
	// A getter that throws is swallowed
	let evil = { get date() { throw new Error("boom"); } };
	assert.deepEqual(R.normalizeRetraction(evil), empty);
});

test("noticeLinks: 撤稿說明 (numbered), then the notice by DOI and in PubMed; deduped by URL", () => {
	let links = R.noticeLinks(R.normalizeRetraction({ urls: ["https://a.org/1", "https://a.org/2"], retractionDOI: "10.1/n", retractionPMID: 42 }));
	assert.deepEqual(links, [
		{ label: "撤稿說明", url: "https://a.org/1" },
		{ label: "撤稿說明 2", url: "https://a.org/2" },
		{ label: "撤稿聲明（DOI）", url: "https://doi.org/10.1/n" },
		{ label: "撤稿聲明（PubMed）", url: "https://pubmed.ncbi.nlm.nih.gov/42/" },
	]);
	// The same URL given twice (once as the notice's link) is listed once
	assert.deepEqual(R.noticeLinks({ urls: ["https://doi.org/10.1/n"], noticeDOI: "10.1/n" }), [{ label: "撤稿說明", url: "https://doi.org/10.1/n" }]);
	assert.deepEqual(R.noticeLinks(R.normalizeRetraction(false)), []);
	assert.deepEqual(R.noticeLinks(null), []);
});

test("diffRefs and parseSeen: what changed since the last sweep; a broken pref is an empty list", () => {
	assert.deepEqual(R.diffRefs(["1/C", "1/A", "2/B"], ["1/A", "1/Z"]), { added: ["1/C", "2/B"], removed: ["1/Z"] });
	assert.deepEqual(R.diffRefs([], []), { added: [], removed: [] });
	assert.deepEqual(R.diffRefs(["1/A"], ["1/A"]), { added: [], removed: [] });
	assert.deepEqual(R.diffRefs(null, undefined), { added: [], removed: [] });
	assert.deepEqual(R.parseSeen('["1/A","2/B"]'), ["1/A", "2/B"]);
	for (let v of ["", "{", "{}", "null", "3", undefined, null]) assert.deepEqual(R.parseSeen(v), [], String(v));
	assert.deepEqual(R.parseSeen('["1/A", 3, null, ""]'), ["1/A"]);
	let long = JSON.stringify(Array.from({ length: R.MAX_SEEN + 5 }, (_, i) => `1/K${i}`));
	let seen = R.parseSeen(long);
	assert.equal(R.MAX_SEEN, 2000);
	assert.equal(seen.length, R.MAX_SEEN);
	assert.equal(seen[0], "1/K5", "the oldest are dropped");
});

test("LEGEND and the mark: a question, never an order", () => {
	assert.equal(R.RETRACTED_MARK, "⛔");
	assert.equal(R.FEATURE, "retraction");
	assert.ok(R.LEGEND.startsWith("⛔ 已撤稿："));
	assert.match(R.LEGEND, /這篇在你的回顧裡要怎麼處理？/);
	assert.match(R.LEGEND, /Retraction Watch/);
	for (let w of G_BANNED) assert.ok(!R.LEGEND.includes(w), w);
});

test("without Zotero (Node): unavailable, nothing is retracted, no details, no refs", async () => {
	assert.equal(R.available(), false);
	assert.equal(R.isRetracted({ isRegularItem: () => true }), false);
	assert.equal(await R.forItem({ isRegularItem: () => true }), null);
	assert.equal(R.isRetracted(null), false);
});

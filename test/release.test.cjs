// The committed .xpi and updates.json must match, or Zotero's auto-update rejects the download
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = path.join(__dirname, "..");

test("updates.json lists the current version with the hash of the committed .xpi", () => {
	let manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
	let updates = JSON.parse(fs.readFileSync(path.join(ROOT, "updates.json"), "utf8"));
	let entry = updates.addons[manifest.applications.zotero.id].updates.find(u => u.version === manifest.version);
	assert.ok(entry, "run `npm run build` after changing the version");
	let xpi = fs.readFileSync(path.join(ROOT, "dist", `zotero-bridge-${manifest.version}.xpi`));
	assert.equal(entry.update_hash, "sha256:" + crypto.createHash("sha256").update(xpi).digest("hex"),
		"dist/*.xpi is stale: run `npm run build`");
	assert.equal(entry.update_link,
		`https://github.com/bobyu89/ZotMax/releases/download/v${manifest.version}/zotero-bridge-${manifest.version}.xpi`);
});

// Read our own zip format (no data descriptors) back into { name: Buffer }
const readZip = require("./read-zip.cjs");

test("the committed .xpi contains exactly the current sources and the English edition made from them", async () => {
	let manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
	let files = readZip(fs.readFileSync(path.join(ROOT, "dist", `zotero-bridge-${manifest.version}.xpi`)));
	let { packageFiles } = await import("../scripts/build.mjs");
	let expected = packageFiles();
	assert.deepEqual(Object.keys(files).sort(), expected.map(f => f.name).sort());
	for (let { name, data } of expected) {
		assert.ok(files[name].equals(data), `${name} in dist/*.xpi is stale: run \`npm run build\``);
	}
	assert.ok(!Object.keys(files).some(n => n.includes("/catalog/")), "the translations are only for the build");
});

test("the Obsidian plugin is in the .xpi for both languages and in the site's three zips, the same files everywhere", async () => {
	let { packageFiles, companionFiles, siteBundles } = await import("../scripts/build.mjs");
	let { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
	let plugin = companionFiles();
	assert.deepEqual(plugin.map(f => f.name).sort(), ["main.js", "manifest.json", "styles.css"]);
	let manifest = JSON.parse(plugin.find(f => f.name === "manifest.json").data);
	assert.equal(manifest.id, "zotmax");
	assert.equal(manifest.version, version);
	let main = plugin.find(f => f.name === "main.js").data.toString("utf8");
	assert.ok(main.includes(fs.readFileSync(path.join(ROOT, "content", "records.js"), "utf8")), "one format, one file");
	new Function(main);
	let xpi = new Map(packageFiles().map(f => [f.name, f.data]));
	for (let { name, data } of plugin) assert.ok(xpi.get(`content/companion/${name}`).equals(data), name);
	assert.ok(![...xpi.keys()].some(n => n.startsWith("obsidian/")), "the sources stay out");

	let zips = siteBundles();
	assert.deepEqual(Object.keys(zips).sort(), ["ZotMax-Class-en.zip", "ZotMax-Class.zip", "ZotMax-Obsidian.zip"]);
	let own = readZip(zips["ZotMax-Obsidian.zip"]);
	assert.deepEqual(Object.keys(own).sort(), plugin.map(f => `zotmax/${f.name}`).sort());
	for (let [zip, language] of [["ZotMax-Class.zip", "zh-TW"], ["ZotMax-Class-en.zip", "en-US"]]) {
		let files = readZip(zips[zip]);
		for (let { name, data } of plugin) assert.ok(files[`.obsidian/plugins/zotmax/${name}`].equals(data), `${zip} ${name}`);
		assert.equal(files[".obsidian/plugins/zotmax/data.json"], undefined);
		// The lesson page puts the student's own text in the last file (site/lesson.js)
		assert.equal(Object.keys(files).at(-1), "01-Practice.md");
		assert.ok(files["01-Practice.md"].equals(fs.readFileSync(path.join(ROOT, "obsidian", "starter", language, "01-Practice.md"))));
	}
});

test("the committed zips on the site are the current ones", async () => {
	let { siteBundles } = await import("../scripts/build.mjs");
	for (let [name, data] of Object.entries(siteBundles())) {
		assert.ok(fs.readFileSync(path.join(ROOT, "site", name)).equals(data), `site/${name} is stale: run \`npm run build\``);
	}
});

test("the README and the front page name the current version, link to its notes in both languages, and the build keeps them so", async () => {
	const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
	const { VERSIONED, stampVersion } = await import("../scripts/build.mjs");
	const anchor = version.replaceAll(".", "");
	for (const page of VERSIONED) {
		const text = fs.readFileSync(path.join(ROOT, page), "utf8");
		assert.equal(stampVersion(text, version), text, `${page}: run \`npm run build\``);
		for (const notes of ["docs/guide/changelog.md", "docs/guide/en/changelog.md"]) {
			assert.ok(text.includes(`${notes}#${anchor}`), `${page} links to ${notes}`);
			assert.ok(fs.readFileSync(path.join(ROOT, notes), "utf8").includes(`\n## ${version}\n`), notes);
		}
		const next = stampVersion(text, "2.10.0");
		assert.equal(next.split("changelog.md#2100").length - 1, 2, page);
		assert.ok(next.includes("2.10.0 版改了什麼") && next.includes("What changed in 2.10.0"), page);
		assert.equal(stampVersion(next, version), text, "nothing else on the page changes");
	}
});

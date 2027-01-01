// Packs the plugin into dist/zotero-bridge-<version>.xpi (a zip file) without extra dependencies.
// packageFiles() is what goes into it: the sources, the English edition made from them
// (scripts/english.mjs) and the ZotMax plugin for Obsidian (obsidian/).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { englishEdition } from "./english.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const INCLUDE = ["manifest.json", "bootstrap.js", "prefs.js", "content", "locale"];
// The translations: the build reads them, the add-on doesn't
const EXCLUDE = "locale/en-US/catalog/";

function walk(path) {
	if (statSync(path).isDirectory()) {
		return readdirSync(path).sort().flatMap(name => walk(join(path, name)));
	}
	return [path];
}

/** Every file of the add-on: [{ name, data }]. Throws when a text has no English yet. */
export function packageFiles() {
	let { files, missing } = englishEdition();
	if (missing.length) {
		throw new Error(`${missing.length} texts without English in locale/en-US/catalog/ (list them: node scripts/english.mjs), first: `
			+ missing.slice(0, 5).map(m => `${m.file}:${m.line} ${JSON.stringify(m.text)}`).join(", "));
	}
	return [
		...INCLUDE.flatMap(p => walk(join(root, p)))
			.map(f => ({ name: relative(root, f).split("\\").join("/"), data: readFileSync(f) }))
			.filter(f => !f.name.startsWith(EXCLUDE)),
		...files.map(f => ({ name: f.name, data: Buffer.from(f.data, "utf8") })),
		// For 「安裝 Obsidian 外掛」 in the settings (companion.js): copied into a vault only when the user asks
		...companionFiles().map(f => ({ name: `content/companion/${f.name}`, data: f.data })),
	];
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc32(buf) {
	let c = 0xffffffff;
	for (let b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function zip(entries) {
	let locals = [];
	let centrals = [];
	let offset = 0;
	// Fixed timestamp (1980-01-01) keeps builds reproducible
	let dosTime = 0;
	let dosDate = (0 << 9) | (1 << 5) | 1;
	for (let { name, data } of entries) {
		let nameBuf = Buffer.from(name, "utf8");
		let compressed = deflateRawSync(data, { level: 9 });
		let crc = crc32(data);
		let local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(0x0800, 6); // UTF-8 names
		local.writeUInt16LE(8, 8); // deflate
		local.writeUInt16LE(dosTime, 10);
		local.writeUInt16LE(dosDate, 12);
		local.writeUInt32LE(crc, 14);
		local.writeUInt32LE(compressed.length, 18);
		local.writeUInt32LE(data.length, 22);
		local.writeUInt16LE(nameBuf.length, 26);
		local.writeUInt16LE(0, 28);
		locals.push(local, nameBuf, compressed);

		let central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4);
		central.writeUInt16LE(20, 6);
		central.writeUInt16LE(0x0800, 8);
		central.writeUInt16LE(8, 10);
		central.writeUInt16LE(dosTime, 12);
		central.writeUInt16LE(dosDate, 14);
		central.writeUInt32LE(crc, 16);
		central.writeUInt32LE(compressed.length, 20);
		central.writeUInt32LE(data.length, 24);
		central.writeUInt16LE(nameBuf.length, 28);
		central.writeUInt32LE(offset, 42);
		centrals.push(central, nameBuf);
		offset += local.length + nameBuf.length + compressed.length;
	}
	let centralSize = centrals.reduce((n, b) => n + b.length, 0);
	let end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(centralSize, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...locals, ...centrals, end]);
}

/**
 * The ZotMax plugin for Obsidian: [{ name, data }]. main.js is obsidian/plugin.cjs with the record format the
 * Zotero add-on uses (content/records.js) and the Word export (obsidian/word.cjs) in front of it; it has the add-on's version, so ZotMax in Zotero can
 * tell whether the copy in a vault is older.
 */
export function companionFiles() {
	const read = path => readFileSync(join(root, path), "utf8");
	const { version } = JSON.parse(read("manifest.json"));
	const main = "/* ZotMax for Obsidian. Built by scripts/build.mjs from content/records.js, obsidian/word.cjs and obsidian/plugin.cjs. */\n"
		+ [["Records", "content/records.js"], ["Word", "obsidian/word.cjs"]].map(([name, path]) => `const ${name} = (() => { const module = { exports: {} };\n${read(path)}\nreturn module.exports; })();\n`).join("")
		+ read("obsidian/plugin.cjs");
	const manifest = Object.assign(JSON.parse(read("obsidian/manifest.json")), { version });
	return [
		{ name: "main.js", data: Buffer.from(main, "utf8") },
		{ name: "manifest.json", data: Buffer.from(JSON.stringify(manifest, null, "\t") + "\n", "utf8") },
		{ name: "styles.css", data: Buffer.from(read("obsidian/styles.css"), "utf8") },
	];
}

/**
 * The downloads of the website: the plugin alone, and the class folder in both languages (obsidian/starter/<language>
 * + obsidian/starter/config as .obsidian + the plugin). The practice note comes last: site/classroom.html puts the
 * student's own in its place.
 */
export function siteBundles() {
	const plugin = companionFiles();
	const files = dir => walk(join(root, dir)).map(f => ({ name: relative(join(root, dir), f).split("\\").join("/"), data: readFileSync(f) }));
	const starter = (language) => {
		const notes = files(`obsidian/starter/${language}`);
		const last = notes.filter(f => f.name === "01-Practice.md");
		return zip([
			...files("obsidian/starter/config").map(f => ({ name: `.obsidian/${f.name}`, data: f.data })),
			...plugin.map(f => ({ name: `.obsidian/plugins/zotmax/${f.name}`, data: f.data })),
			...notes.filter(f => f.name !== "01-Practice.md"),
			...last,
		]);
	};
	return {
		"ZotMax-Obsidian.zip": zip(plugin.map(f => ({ name: `zotmax/${f.name}`, data: f.data }))),
		"ZotMax-Class.zip": starter("zh-TW"),
		"ZotMax-Class-en.zip": starter("en-US"),
	};
}

/** Pages that link to the notes of the current version («1.5.2 版改了什麼» → changelog.md#152). */
export const VERSIONED = ["README.md", "site/index.html"];

/** The text with the version, and the anchor, of those links set to `version`; works for Markdown and HTML. */
export function stampVersion(text, version) {
	const anchor = version.replaceAll(".", "");
	return text
		.replace(/(\[[^\][]*?)\d+\.\d+\.\d+([^\][]*\]\([^)]*changelog\.md#)\d+/g, (_, a, b) => a + version + b + anchor)
		.replace(/(changelog\.md#)\d+("[^>]*>[^<]*?)\d+\.\d+\.\d+/g, (_, a, b) => a + anchor + b + version);
}

function build() {
	for (const [name, bytes] of Object.entries(siteBundles())) writeFileSync(join(root, "site", name), bytes);
	const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
	for (const page of VERSIONED) {
		const path = join(root, page);
		writeFileSync(path, stampVersion(readFileSync(path, "utf8"), manifest.version));
	}
	const entries = packageFiles();
	mkdirSync(join(root, "dist"), { recursive: true });
	const out = join(root, "dist", `zotero-bridge-${manifest.version}.xpi`);
	const xpi = zip(entries);
	writeFileSync(out, xpi);
	console.log(`Built ${relative(root, out)} (${entries.length} files)`);

	// Point Zotero's update check at the GitHub Release asset for this version
	const id = manifest.applications.zotero.id;
	const updatesPath = join(root, "updates.json");
	const updates = JSON.parse(readFileSync(updatesPath, "utf8"));
	const list = updates.addons[id].updates.filter(u => u.version !== manifest.version);
	list.push({
		version: manifest.version,
		update_link: `https://github.com/bobyu89/ZotMax/releases/download/v${manifest.version}/zotero-bridge-${manifest.version}.xpi`,
		update_hash: "sha256:" + createHash("sha256").update(xpi).digest("hex"),
		applications: {
			zotero: {
				strict_min_version: manifest.applications.zotero.strict_min_version,
				strict_max_version: manifest.applications.zotero.strict_max_version,
			},
		},
	});
	updates.addons[id].updates = list;
	writeFileSync(updatesPath, JSON.stringify(updates, null, 2) + "\n");
	console.log(`Updated updates.json for ${manifest.version}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();

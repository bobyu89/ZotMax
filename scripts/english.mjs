/*
 * The English edition of the code. ZotMax is written with its zh-TW texts in place; this makes the English
 * files from the same sources and a catalog, so there is one program to maintain and the Chinese one stays
 * byte for byte what is in content/.
 *
 *   content/x.js + locale/en-US/catalog/x.js.json → content/en/x.js (in the .xpi only, never committed)
 *   content/languages.js                          stays one file for both: it holds every word twice
 *   content/preferences.xhtml                     → content/zh/preferences.xhtml, the same page without its
 *                                                 Fluent IDs, for the Chinese ZotMax in an English Zotero
 *
 * Every string literal, template and regular expression with Chinese in it is replaced by its English:
 *   1. catalog/<file>.json        { "中文": "English" }, for this file only
 *   2. catalog/_shared.json       for every file (names the files must agree on: folders, tags, statuses…)
 *   3. the two .ftl files         a text that already has a Fluent message
 * A template's ${…} are {0}, {1}… in the catalog, in any order; {0:paper|papers} picks by the number in {0}.
 * A regular expression is its source with the slashes and flags. An entry equal to its Chinese is kept
 * (input the parsers accept in any language, Chinese names). missing() lists what has no entry; the build
 * and test/english.test.cjs fail on it, so a new Chinese text can't ship without its English.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "acorn";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CATALOG = join(root, "locale", "en-US", "catalog");
export const HAN = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
// Search words: the palette and the settings search take both languages in either edition
const KEEP_PROPERTIES = new Set(["keywords"]);
const KEEP_ATTRIBUTES = new Set(["data-search-strings-raw"]);

export function readFluent(path) {
	let out = {};
	let id = null;
	for (let line of readFileSync(path, "utf8").split("\n")) {
		let m = /^([\w-]+) =\s*(.*)$/.exec(line);
		if (m) {
			id = m[1];
			if (m[2]) out[id] = m[2];
		}
		else if (id && (m = /^\s+\.([\w-]+) =\s*(.*)$/.exec(line))) out[`${id}.${m[1]}`] = m[2];
	}
	return out;
}

/** zh-TW text → English of the two .ftl files; messages with a plural selector are left out. */
function fluentPairs() {
	let zh = readFluent(join(root, "locale", "zh-TW", "zotero-bridge.ftl"));
	let en = readFluent(join(root, "locale", "en-US", "zotero-bridge.ftl"));
	let out = new Map();
	for (let [id, text] of Object.entries(zh)) {
		if (en[id] && !en[id].includes("->") && !out.has(text)) out.set(text, en[id]);
	}
	return { pairs: out, en };
}

const readJSON = path => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {});

export function loadCatalog(dir = CATALOG) {
	let fluent = fluentPairs();
	let shared = readJSON(join(dir, "_shared.json"));
	let files = {};
	for (let f of existsSync(dir) ? readdirSync(dir) : []) {
		if (f.endsWith(".json") && f !== "_shared.json") files[f.slice(0, -5)] = readJSON(join(dir, f));
	}
	let has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
	return {
		shared, files, fluent: fluent.en,
		lookup(file, text) {
			if (has(files[file], text)) return files[file][text];
			if (has(shared, text)) return shared[text];
			return fluent.pairs.get(text);
		},
	};
}

// ---------- JavaScript ----------

function propertyName(node) {
	return node && node.type === "Property" && !node.computed ? node.key.name || node.key.value : null;
}

const quote = s => JSON.stringify(s).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const rawTemplate = s => s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");

/**
 * The strings of a script: [{ kind: "string" | "template" | "regex" | "name", text, start, end, line, expressions }],
 * outermost first. text is the catalog key.
 */
export function strings(source, { sourceType = "script" } = {}) {
	let tree = parse(source, { ecmaVersion: "latest", sourceType, locations: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true });
	let found = [];
	(function visit(node, parent) {
		if (!node || typeof node.type !== "string") return;
		if (KEEP_PROPERTIES.has(propertyName(node))) return;
		let add = (kind, text, extra) => HAN.test(text) && found.push(Object.assign({ kind, text, start: node.start, end: node.end, line: node.loc.start.line, parent }, extra));
		if (node.type === "Literal" && node.regex) add("regex", `/${node.regex.pattern}/${node.regex.flags}`);
		else if (node.type === "Literal" && typeof node.value === "string") {
			add("string", node.value, { key: parent && parent.type === "Property" && parent.key === node && !parent.computed });
		}
		else if (node.type === "Identifier") {
			// { 標題: … } and x.標題
			if (parent.type === "Property" && parent.key === node && !parent.computed) add("name", node.name, { key: true, shorthand: parent.shorthand });
			else if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) add("name", node.name, { member: true, object: parent.object, optional: parent.optional });
			else if (HAN.test(node.name)) throw new Error(`line ${node.loc.start.line}: a variable with a Chinese name (${node.name})`);
		}
		else if (node.type === "TemplateLiteral") {
			let text = node.quasis.map((q, i) => (i ? `{${i - 1}}` : "") + q.value.cooked).join("");
			if (parent.type === "TaggedTemplateExpression" && HAN.test(text)) throw new Error(`line ${node.loc.start.line}: a tagged template with Chinese`);
			add("template", text, { expressions: node.expressions });
		}
		for (let key of Object.keys(node)) {
			let value = node[key];
			if (key === "loc") continue;
			if (Array.isArray(value)) value.forEach(v => v && visit(v, node));
			else if (value && typeof value.type === "string") visit(value, node);
		}
	})(tree, null);
	return found.sort((a, b) => a.start - b.start || b.end - a.end);
}

const PLACE = /\{(\d+)(?::([^{}|]*)\|([^{}]*))?\}/g;

/** Problems of an entry: a placeholder that isn't in the Chinese, or one that got lost. */
export function placeholderProblem(kind, text, english) {
	if (kind !== "template") return "";
	let of = s => new Set([...s.matchAll(PLACE)].map(m => m[1]));
	let a = of(text);
	let b = of(english);
	let extra = [...b].filter(x => !a.has(x));
	let lost = [...a].filter(x => !b.has(x));
	return extra.length || lost.length ? `placeholders differ (${[...extra.map(x => "+" + x), ...lost.map(x => "-" + x)].join(" ")})` : "";
}

export function translateScript(file, source, catalog, options) {
	let missing = [];
	let list = strings(source, options);
	let english = (from, to) => {
		// The outermost replacements inside [from, to); a template translates its own expressions
		let out = "";
		let at = from;
		for (let s of list) {
			if (s.start < at || s.end > to || s.start < from) continue;
			let text = catalog.lookup(file, s.text);
			if (text === undefined || text === null) {
				missing.push({ file, line: s.line, kind: s.kind, text: s.text });
				text = s.text;
			}
			let problem = placeholderProblem(s.kind, s.text, text);
			if (problem) missing.push({ file, line: s.line, kind: s.kind, text: s.text, problem });
			let code;
			if (s.kind === "string") code = quote(text);
			else if (s.kind === "regex") code = text;
			else if (s.kind === "name") {
				if (s.key) code = s.shorthand ? `${quote(text)}: ${s.text}` : quote(text);
				else {
					// x.標題 → x["Title"]: drop the dot in front
					let dot = source.slice(0, s.start).match(/(\?\.|\.)\s*$/)[0];
					out += source.slice(at, s.start - dot.length) + (dot.startsWith("?") ? "?." : "") + `[${quote(text)}]`;
					at = s.end;
					continue;
				}
			}
			else {
				let last = 0;
				code = "`";
				let part = n => english(s.expressions[n].start, s.expressions[n].end);
				for (let m of text.matchAll(PLACE)) {
					let n = Number(m[1]);
					// A literal {2} in the text
					if (!s.expressions[n]) continue;
					code += rawTemplate(text.slice(last, m.index));
					code += m[2] === undefined ? `\${${part(n)}}` : `\${Number(String(${part(n)}).replace(/,/g, "")) === 1 ? ${quote(m[2])} : ${quote(m[3])}}`;
					last = m.index + m[0].length;
				}
				code += rawTemplate(text.slice(last)) + "`";
			}
			out += source.slice(at, s.start) + code;
			at = s.end;
		}
		return out + source.slice(at, to);
	};
	let code = english(0, source.length);
	return { code, missing: dedupe(missing) };
}

function dedupe(list) {
	let seen = new Set();
	return list.filter((m) => {
		let k = `${m.file} ${m.line} ${m.text} ${m.problem || ""}`;
		return !seen.has(k) && seen.add(k);
	});
}

// ---------- XHTML and HTML ----------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00a0" };
const decode = s => s.replace(/&(\w+);/g, (m, n) => ENTITIES[n] ?? m);
// &#10; (a line break in a placeholder) is written that way in the catalog too
const encodeText = s => s.replace(/&(?!#\d+;)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The texts of a page: text between tags and attribute values, whitespace around them left out of the key.
 * [{ kind: "text" | "attribute" | "script", text, start, end, line, l10n }]
 */
export function pageStrings(source) {
	let out = [];
	let line = i => source.slice(0, i).split("\n").length;
	let re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(style)\b[\s\S]*?<\/style>|<(script)\b([^>]*)>([\s\S]*?)<\/script>|<\/?[\w:!?-]+(?:\s+[^<>"']*(?:"[^"]*"|'[^']*')?)*[^<>]*>|[^<]+/g;
	for (let m of source.matchAll(re)) {
		let s = m[0];
		if (s.startsWith("<!--") || s.startsWith("<![") || m[1]) continue;
		if (m[2]) {
			let start = m.index + s.indexOf(">") + 1;
			if (HAN.test(m[4])) out.push({ kind: "script", text: m[4], start, end: start + m[4].length, line: line(start) });
			continue;
		}
		if (s.startsWith("<")) {
			for (let a of s.matchAll(/([\w:-]+)=("([^"]*)"|'([^']*)')/g)) {
				let value = a[3] ?? a[4];
				if (!HAN.test(value) || KEEP_ATTRIBUTES.has(a[1])) continue;
				let start = m.index + a.index + a[1].length + 2;
				out.push({ kind: "attribute", name: a[1], text: decode(value), start, end: start + value.length, line: line(start) });
			}
			continue;
		}
		if (!HAN.test(s)) continue;
		let lead = /^\s*/.exec(s)[0].length;
		let body = s.trim();
		out.push({ kind: "text", text: decode(body).replace(/\s*\n\s*/g, " "), start: m.index + lead, end: m.index + lead + body.length, line: line(m.index + lead) });
	}
	return out;
}

export function translatePage(file, source, catalog) {
	let missing = [];
	let out = "";
	let at = 0;
	for (let s of pageStrings(source)) {
		out += source.slice(at, s.start);
		at = s.end;
		if (s.kind === "script") {
			let r = translateScript(file, s.text, catalog);
			missing.push(...r.missing.map(m => Object.assign(m, { line: m.line + s.line - 1 })));
			out += r.code;
			continue;
		}
		let text = catalog.lookup(file, s.text);
		if (text === undefined || text === null) {
			missing.push({ file, line: s.line, kind: s.kind, text: s.text });
			text = s.text;
		}
		out += s.kind === "attribute" ? encodeText(text).replace(/"/g, "&quot;") : encodeText(text);
	}
	return { code: out + source.slice(at), missing };
}

// ---------- the edition ----------

const PAGE = /\.x?html$/;

/** Every file of the English edition: [{ name: "content/en/…", data }], and what the catalog lacks. */
export function englishEdition(catalog = loadCatalog()) {
	let files = [];
	let missing = [];
	let make = (name, target) => {
		let source = readFileSync(join(root, name), "utf8");
		let file = name.split("/").pop();
		let r = PAGE.test(name) ? translatePage(file, source, catalog) : translateScript(file, source, catalog);
		missing.push(...r.missing);
		files.push({ name: target, data: relocate(PAGE.test(name) ? withoutFluent(r.code) : r.code, PAGE.test(name)) });
	};
	for (let f of readdirSync(join(root, "content")).sort()) {
		if ((f.endsWith(".js") && f !== "languages.js") || PAGE.test(f)) make(`content/${f}`, `content/en/${f}`);
	}
	make("content/planet/planet.html", "content/en/planet/planet.html");
	make("prefs.js", "content/en/prefs.js");
	files.push({ name: "content/zh/preferences.xhtml", data: withoutFluent(readFileSync(join(root, "content/preferences.xhtml"), "utf8")) });
	return { files, missing };
}

/** Fluent follows Zotero's language, which need not be ZotMax's: the page's own texts are final. */
function withoutFluent(page) {
	return page.replace(/ data-l10n-(?:id|args)=("[^"]*"|'[^']*')/g, "");
}

/** The pages live one folder deeper than their styles and icons, and planet.js reads its page from there. */
function relocate(code, page) {
	let out = code.replace(/chrome:\/\/zotero-bridge\/content\/([\w-]+\.xhtml)/g, "chrome://zotero-bridge/content/en/$1")
		.replace(/"content\/planet\/planet\.html"/g, "\"content/en/planet/planet.html\"")
		.replace(/require\("\.\/languages\.js"\)/g, "require(\"../languages.js\")");
	return page ? out.replace(/(href|src)="(?!\w+:|\/|#)([\w-]+\.(?:css|svg|png))"/g, "$1=\"../$2\"") : out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	let { missing } = englishEdition();
	for (let m of missing) console.log(`${m.file}:${m.line}\t${m.kind}\t${m.problem || ""}\t${JSON.stringify(m.text)}`);
	console.error(`${missing.length} texts without English`);
}

/*
 * The English copy of a content/ script that a page of the website shares with the plugin, made the same way
 * as the plugin's English edition (english.mjs + locale/en-US/catalog/<file>.json):
 *
 *   node scripts/site-english.mjs query-check.js      → site/query-check.en.js
 *   node scripts/site-english.mjs appraisal-tools.js  → site/appraisal-tools.en.js
 *
 * .github/workflows/pages.yml runs it when the site is published; the copies are git-ignored.
 * A Chinese text without English stops it (exit 1) and nothing is written.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCatalog, translateScript } from "./english.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The English code of content/<file>. */
export function siteEnglish(file, catalog = loadCatalog()) {
	let { code, missing } = translateScript(file, readFileSync(join(root, "content", file), "utf8"), catalog);
	if (missing.length) {
		throw new Error(`${file}: ${missing.length} texts without English\n`
			+ missing.map(m => `  line ${m.line}: ${m.problem || ""} ${JSON.stringify(m.text)}`).join("\n"));
	}
	return code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	let files = process.argv.slice(2);
	if (!files.length || files.some(f => f !== basename(f) || !f.endsWith(".js"))) {
		console.error("usage: node scripts/site-english.mjs <file of content/>.js …");
		process.exit(1);
	}
	try {
		let catalog = loadCatalog();
		for (let f of files) {
			let code = siteEnglish(f, catalog);
			let target = `site/${f.replace(/\.js$/, ".en.js")}`;
			writeFileSync(join(root, target), code);
			console.log(target);
		}
	}
	catch (e) {
		console.error(String(e.message || e));
		process.exit(1);
	}
}

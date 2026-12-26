// Makes the practice papers of the start window, content/practice/practice-<zh|en>.pdf, from scripts/practice/*.html
// with a Chrome or Chromium on this computer: node scripts/practice.mjs [path to chrome]. The PDFs are committed;
// run it again only after a change to the pages. The reference ZotMax fills in is in content/first-paper.js.
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.argv[2] || "google-chrome";
for (const language of ["zh", "en"]) {
	const out = join(root, "content", "practice", `practice-${language}.pdf`);
	execFileSync(chrome, ["--headless", "--no-sandbox", "--no-pdf-header-footer", `--print-to-pdf=${out}`,
		pathToFileURL(join(root, "scripts", "practice", `practice-${language}.html`)).href], { stdio: "inherit" });
}

// The add-on as the .xpi has it, with the English edition (content/en/), in a temporary folder of this process.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

let made = null;

/** The folder; the first call makes it. */
function builtRoot() {
	return made || (made = (async () => {
		let { packageFiles } = await import("../scripts/build.mjs");
		let dir = fs.mkdtempSync(path.join(os.tmpdir(), "zotmax-edition-"));
		process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
		for (let { name, data } of packageFiles()) {
			fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
			fs.writeFileSync(path.join(dir, name), data);
		}
		return dir;
	})());
}

module.exports = { builtRoot };

// Markdown interchange v1. Both hosts package this exact factory. No host APIs or network.
(function (scope, factory) {
	if (typeof module !== "undefined" && module.exports) module.exports = factory();
	else scope.ZB.records = factory();
})(this, function () {
	"use strict";
	const root = "ZotMax/Records";
	const project = /^(?:library|groups\/\d+)\/collections\/[A-Z0-9]+$|^local-[a-z0-9-]+$/;
	const paper = /^(?:library|groups\/\d+)\/[A-Z0-9]+$/;
	const uri = /^zotero:\/\/(?:select|open-pdf)\/(?:library|groups\/\d+)\/items\/[A-Z0-9]+(?:\?(?:page=\d+&)?annotation=[A-Z0-9]+)?$/;
	const roles = ["support", "challenge", "indirect", "different"];
	const types = ["idea", "question", "gap", "evidence", "claim", "next", "blocked", "decision", "resolved", "done"];
	const clean = value => String(value || "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
	const literal = value => clean(value).replace(/[\\<>\[\]#*_!|~=]/g, "\\$&").replace(/\x60/g, "\\\x60");
	const valid = id => /^[a-z0-9-]{6,80}$/.test(id);
	function dir(key) {
		if (!project.test(key)) throw Error("Invalid project");
		return root + "/" + key.replace(/\//g, "_");
	}
	function path(r) {
		if (!valid(r.zm_id)) throw Error("Invalid record ID");
		return dir(r.zm_project) + "/" + r.zm_id + ".md";
	}
	function note(r, title, links = []) {
		path(r);
		if (!types.includes(r.zm_type) || !clean(r.zm_text) || !Number.isSafeInteger(r.zm_time)) throw Error("Invalid record");
		const fields = { zm_version: 1, zm_time: r.zm_time };
		for (const key of ["id", "type", "project", "name", "text", "next", "source", "uri", "quote", "parent", "use", "skill", "help"]) {
			let value = clean(r["zm_" + key]);
			if (value) fields["zm_" + key] = value;
		}
		if (fields.zm_source && !paper.test(fields.zm_source)) throw Error("Invalid paper");
		if (fields.zm_uri && !uri.test(fields.zm_uri)) throw Error("Invalid link");
		if (fields.zm_parent && !valid(fields.zm_parent)) throw Error("Invalid reference");
		let body = ["# " + literal(title), literal(fields.zm_text)];
		if (fields.zm_use) body.push("**" + literal(fields.zm_use) + "**");
		if (fields.zm_quote) body.push("> " + literal(fields.zm_quote));
		if (fields.zm_uri) body.push("[Zotero](" + fields.zm_uri + ")");
		if (fields.zm_next) body.push("- [ ] " + literal(fields.zm_next));
		if (links.length) {
			fields.zm_refs = links.map(({ record, role, label }) => {
				if (!roles.includes(role) || record.zm_type !== "evidence") throw Error("Invalid evidence");
				body.push("- " + literal(label) + " · [[" + path(record).slice(0, -3) + "|" + literal(record.zm_name)
					+ "]] " + literal(record.zm_text));
				return role + ":" + record.zm_id;
			});
		}
		return ["---", ...Object.entries(fields).map(([key, value]) => key + ": " + JSON.stringify(value)), "---", "", body.join("\n\n"), ""].join("\n");
	}
	return { root, project, paper, uri, roles, types, dir, path, note, valid, clean };
});

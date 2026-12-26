// The practice note of classroom.html, and the class folder with that note in it.
// Everything happens in the browser: no server receives the student's text.

// As typed, except for what would change the note: a heading (also a line of only - or = under a sentence), quote,
// table, task, code or formula block at the start of a line, an embed, a tag, a comment. The same rule as
// content/records.js (test/classroom.test.cjs compares them), so 「p < .05，OR = 1.2」 stays as it is.
function lessonText(value) {
	return String(value || "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
		.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim()
		.replace(/\\(?=[\\`*_{}[\]<>()#+\-.!|~=$%])/g, "\\\\").replace(/\[\[/g, "\\[\\[").replace(/!\[/g, "\\!\\[")
		.replace(/<(?=[a-z/!?])/gi, "\\<").replace(/%%/g, "\\%\\%")
		.replace(/^([ \t]*)(#{1,6}(?=\s|$)|>|-+[ \t]*$|=+[ \t]*$|\|)/gm, "$1\\$2")
		.replace(/^([ \t]*)([-*+])(?=\s+\[)/gm, "$1\\$2").replace(/^([ \t]*)(```|~~~|\$\$)/gm, "$1\\$2")
		.replace(/^([ \t]*)\[(?=[^\]\n]+\](?::|\(zotero:))/gm, "$1\\[");
}

// The note: t = the texts of one language, w = { answer, more, next }. A blank one has the studies first and empty
// lines to write on, and is to the letter obsidian/starter/<language>/01-Practice.md. A written one starts with the
// student's words: 00-Start.md shows that section, and Obsidian sometimes shows the whole note instead when a folder
// is opened for the first time.
function lessonNote(t, w) {
	const answer = lessonText(w.answer), more = lessonText(w.more), next = lessonText(w.next);
	const studies = [
		`## ${t.noteStudies}`,
		t.fiction,
		`**${t.nameA}**${t.colon}${t.studyA}`,
		`**${t.nameB}**${t.colon}${t.studyB}`,
	];
	const own = [
		`## ${t.myAnswer}`,
		answer || "\n",
		more && `### ${t.myMore}`,
		more,
		`## ${t.myNext}`,
		next ? `- [ ] ${next.replace(/\s*\n\s*/g, " ")}` : "\n",
	].filter(Boolean);
	const check = [`> [!check]- ${t.noteCheck}`, `> ${t.noteAsk}`, ">", ...t.points.map(p => `> - ${p}`)].join("\n");
	return [`# ${t.title}`, ...(answer ? [...own, ...studies] : [...studies, ...own]), check].join("\n\n") + "\n";
}

// The same for pasting into a message or a Word file: plain text, word for word
function lessonCopy(t, w) {
	return [`${t.title}${t.copyNote}`, [t.myAnswer, w.answer], [t.myMore, w.more], [t.myNext, w.next]]
		.map(p => (typeof p === "string" ? p : p[1].trim() && `${p[0]}${t.colon.trim()}\n${p[1].trim()}`)).filter(Boolean).join("\n\n");
}

// The class folder (made by scripts/build.mjs, practice note last) with that last file replaced by `note`.
// The other files stay as they are, so the folder may gain or lose files without a change here.
function lessonZip(bytes, note) {
	const view = new DataView(bytes);
	const endAt = bytes.byteLength - 22;
	if (endAt < 0 || view.getUint32(endAt, true) !== 0x06054b50) throw Error("Not the class folder");
	const count = view.getUint16(endAt + 10, true);
	const index = view.getUint32(endAt + 16, true);
	let last = index;
	for (let i = 1; i < count; i++) last += entrySize(last);
	const nameSize = view.getUint16(last + 28, true);
	const name = new TextDecoder().decode(new Uint8Array(bytes, last + 46, nameSize));
	if (name !== "01-Practice.md" || last + entrySize(last) !== endAt) throw Error("Not the class folder");

	function entrySize(at) {
		if (view.getUint32(at, true) !== 0x02014b50) throw Error("Not the class folder");
		return 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
	}

	const data = new TextEncoder().encode(note);
	let crc = -1;
	for (const byte of data) {
		crc ^= byte;
		for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
	}
	// Stored, not compressed: the fields are the same in the file's own header (from byte 8) and in the index (from 10)
	const fields = (header, at) => {
		header.setUint16(at, 0, true);
		header.setUint32(at + 6, ~crc, true);
		header.setUint32(at + 10, data.length, true);
		header.setUint32(at + 14, data.length, true);
		return header;
	};
	const fileAt = view.getUint32(last + 42, true);
	const head = 30 + view.getUint16(fileAt + 26, true) + view.getUint16(fileAt + 28, true);
	const local = fields(new DataView(bytes.slice(fileAt, fileAt + head)), 8);
	const entry = fields(new DataView(bytes.slice(last, endAt)), 10);
	const end = new DataView(bytes.slice(endAt));
	end.setUint32(16, fileAt + head + data.length, true);
	return new Blob([bytes.slice(0, fileAt), local, data, bytes.slice(index, last), entry, end], { type: "application/zip" });
}

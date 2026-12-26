// Append one UTF-8 file to the small, single-disk archive built by scripts/build.mjs.
// The shipped entries stay compressed. No third-party service receives the student's text.
function lessonZip(bytes, path, note) {
	const utf8 = new TextEncoder();
	const file = utf8.encode(path);
	const data = utf8.encode(note);
	const endAt = bytes.byteLength - 22;
	const end = new DataView(bytes.slice(endAt));
	if (end.getUint32(0, true) !== 0x06054b50 || end.getUint16(20, true) !== 0) throw Error("Invalid starter");
	const start = end.getUint32(16, true);
	const count = end.getUint16(10, true);
	const length = end.getUint32(12, true);
	if (start + length !== endAt || count !== 6) throw Error("Unexpected starter");
	let crc = -1;
	for (const byte of data) {
		crc ^= byte;
		for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
	}
	const local = new DataView(new ArrayBuffer(30));
	local.setUint32(0, 0x04034b50, true);
	local.setUint16(4, 20, true);
	local.setUint16(6, 0x0800, true);
	local.setUint16(12, 33, true);
	local.setUint32(14, ~crc, true);
	local.setUint32(18, data.length, true);
	local.setUint32(22, data.length, true);
	local.setUint16(26, file.length, true);
	const index = new DataView(new ArrayBuffer(46));
	index.setUint32(0, 0x02014b50, true);
	index.setUint16(4, 20, true);
	new Uint8Array(index.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
	index.setUint32(42, start, true);
	end.setUint16(8, count + 1, true);
	end.setUint16(10, count + 1, true);
	end.setUint32(12, length + 46 + file.length, true);
	end.setUint32(16, start + 30 + file.length + data.length, true);
	return new Blob([bytes.slice(0, start), local, file, data, bytes.slice(start, endAt), index, file, end], { type: "application/zip" });
}

function readZip(buf) {
	let zlib = require("node:zlib");
	let files = {};
	let off = 0;
	while (buf.readUInt32LE(off) === 0x04034b50) {
		let method = buf.readUInt16LE(off + 8);
		let size = buf.readUInt32LE(off + 18);
		let nameLen = buf.readUInt16LE(off + 26);
		let extraLen = buf.readUInt16LE(off + 28);
		let name = buf.slice(off + 30, off + 30 + nameLen).toString("utf8");
		let start = off + 30 + nameLen + extraLen;
		let data = buf.slice(start, start + size);
		files[name] = method === 8 ? zlib.inflateRawSync(data) : data;
		off = start + size;
	}
	return files;
}

module.exports = readZip;

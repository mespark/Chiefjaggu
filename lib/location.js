// Photo / video location + camera details, read entirely in the browser.
// No dependency: a small EXIF (TIFF) parser for JPEG / PNG eXIf / WebP EXIF,
// plus MP4/MOV location atoms (ISO 6709) and creation time for videos.
// Nothing here uploads the file; the caller decides what to show.

const ascii = (b, s, e) => {
  let out = "";
  for (let i = s; i < e && i < b.length; i++) out += String.fromCharCode(b[i]);
  return out;
};
const clean = (s) => (typeof s === "string" ? s.replace(/\0.*$/s, "").trim() : s);

// ---------- TIFF / EXIF ----------
function parseTiff(b, base) {
  const out = {};
  if (base + 8 > b.length) return out;
  const le = b[base] === 0x49 && b[base + 1] === 0x49; // "II"
  const be = b[base] === 0x4d && b[base + 1] === 0x4d; // "MM"
  if (!le && !be) return out;
  const u16 = (o) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const u32 = (o) =>
    (le
      ? b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)
      : (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  if (u16(base + 2) !== 42) return out;

  const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  function value(type, count, fieldOff) {
    const size = (SIZES[type] || 1) * count;
    const off = size <= 4 ? fieldOff : base + u32(fieldOff);
    if (off < 0 || off + size > b.length) return null;
    if (type === 2) return clean(ascii(b, off, off + count));
    const nums = [];
    for (let i = 0; i < count; i++) {
      const p = off + i * (SIZES[type] || 1);
      if (type === 1 || type === 7) nums.push(b[p]);
      else if (type === 3) nums.push(u16(p));
      else if (type === 4) nums.push(u32(p));
      else if (type === 9) nums.push(u32(p) | 0);
      else if (type === 5 || type === 10) {
        const n = type === 5 ? u32(p) : u32(p) | 0;
        const d = type === 5 ? u32(p + 4) : u32(p + 4) | 0;
        nums.push(d ? n / d : 0);
      }
    }
    return count === 1 ? nums[0] : nums;
  }

  function readIfd(off, tags, depth = 0) {
    if (depth > 3 || off <= 0) return;
    const abs = base + off;
    if (abs + 2 > b.length) return;
    const n = u16(abs);
    for (let i = 0; i < n; i++) {
      const e = abs + 2 + i * 12;
      if (e + 12 > b.length) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      if (count > 100000) continue;
      const v = value(type, count, e + 8);
      if (v !== null && v !== "") tags[tag] = v;
    }
  }

  const ifd0 = {}, exif = {}, gps = {};
  readIfd(u32(base + 4), ifd0);
  if (typeof ifd0[0x8769] === "number") readIfd(ifd0[0x8769], exif, 1);
  if (typeof ifd0[0x8825] === "number") readIfd(ifd0[0x8825], gps, 1);

  if (ifd0[0x010f]) out.make = clean(ifd0[0x010f]);
  if (ifd0[0x0110]) out.model = clean(ifd0[0x0110]);
  if (ifd0[0x0131]) out.software = clean(ifd0[0x0131]);
  const taken = exif[0x9003] || exif[0x9004] || ifd0[0x0132];
  if (taken) out.takenAt = clean(taken);
  if (exif[0xa434]) out.lens = clean(exif[0xa434]);
  if (typeof exif[0x829a] === "number" && exif[0x829a] > 0) out.exposure = exif[0x829a];
  if (typeof exif[0x829d] === "number" && exif[0x829d] > 0) out.fNumber = exif[0x829d];
  const iso = Array.isArray(exif[0x8827]) ? exif[0x8827][0] : exif[0x8827];
  if (typeof iso === "number" && iso > 0) out.iso = iso;
  if (typeof exif[0x920a] === "number" && exif[0x920a] > 0) out.focalLength = exif[0x920a];
  if (typeof exif[0xa002] === "number") out.width = exif[0xa002];
  if (typeof exif[0xa003] === "number") out.height = exif[0xa003];

  const dms = (v) =>
    Array.isArray(v) && v.length >= 3 ? v[0] + v[1] / 60 + v[2] / 3600 : null;
  let lat = dms(gps[2]), lon = dms(gps[4]);
  if (lat !== null && lon !== null) {
    if (String(gps[1] || "N").toUpperCase().startsWith("S")) lat = -lat;
    if (String(gps[3] || "E").toUpperCase().startsWith("W")) lon = -lon;
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) {
      out.latitude = lat;
      out.longitude = lon;
      if (typeof gps[6] === "number") out.altitude = gps[5] === 1 ? -gps[6] : gps[6];
    }
  }
  return out;
}

// ---------- containers ----------
function fromJpeg(b) {
  let o = 2;
  while (o + 4 <= b.length && b[o] === 0xff) {
    const marker = b[o + 1];
    if (marker === 0xda || marker === 0xd9) break; // start of scan / end
    const len = (b[o + 2] << 8) | b[o + 3];
    if (len < 2) break;
    if (marker === 0xe1 && ascii(b, o + 4, o + 10) === "Exif\0\0")
      return parseTiff(b, o + 10);
    o += 2 + len;
  }
  return {};
}

function fromPng(b) {
  let o = 8;
  while (o + 12 <= b.length) {
    const len = ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    const type = ascii(b, o + 4, o + 8);
    if (type === "eXIf") return parseTiff(b, o + 8);
    if (type === "IEND" || len > b.length) break;
    o += 12 + len;
  }
  return {};
}

function fromWebp(b) {
  let o = 12;
  while (o + 8 <= b.length) {
    const type = ascii(b, o, o + 4);
    const len = (b[o + 4] | (b[o + 5] << 8) | (b[o + 6] << 16) | (b[o + 7] << 24)) >>> 0;
    if (type === "EXIF") return parseTiff(b, o + 8);
    o += 8 + len + (len % 2);
  }
  return {};
}

// MP4 / MOV: ISO 6709 location string (©xyz atom or
// com.apple.quicktime.location.ISO6709), mvhd creation time, make/model keys.
function fromVideo(b) {
  const out = {};
  // Latin-1 view in chunks so a big slice does not blow the stack.
  let text = "";
  for (let i = 0; i < b.length; i += 65536)
    text += String.fromCharCode.apply(null, b.subarray(i, i + 65536));

  const m = text.match(/([+-]\d{2,3}(?:\.\d+)?)([+-]\d{3}(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?\//);
  if (m) {
    const lat = parseFloat(m[1]), lon = parseFloat(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) {
      out.latitude = lat;
      out.longitude = lon;
      if (m[3]) out.altitude = parseFloat(m[3]);
    }
  }
  const keyVal = (key) => {
    const i = text.indexOf(key);
    if (i < 0) return null;
    const seg = text.slice(i + key.length, i + key.length + 200);
    const mm = seg.match(/[\x20-\x7e]{2,60}/g);
    const cand = (mm || []).map((s) => s.trim()).filter((s) => s && !/^(data|mean|name)$/.test(s));
    return cand[0] || null;
  };
  const make = keyVal("com.apple.quicktime.make");
  const model = keyVal("com.apple.quicktime.model");
  if (make) out.make = make;
  if (model) out.model = model;

  // mvhd creation_time: seconds since 1904-01-01 (version 0: u32, v1: u64).
  const idx = text.indexOf("mvhd");
  if (idx >= 0 && idx + 12 < b.length) {
    const version = b[idx + 4];
    const u32 = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    let secs = null;
    if (version === 1 && idx + 16 < b.length) secs = u32(idx + 8) * 2 ** 32 + u32(idx + 12);
    else if (version === 0) secs = u32(idx + 8);
    if (secs) {
      const d = new Date((secs - 2082844800) * 1000);
      if (d.getFullYear() >= 1990 && d.getFullYear() <= 2100) out.takenAt = d.toISOString();
    }
  }
  return out;
}

// Parse one byte slice. `kind` is "image" or "video".
export function parseMetadataBytes(bytes, kind) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    if (kind === "video") return fromVideo(b);
    if (b[0] === 0xff && b[1] === 0xd8) return fromJpeg(b);
    if (b[0] === 0x89 && ascii(b, 1, 4) === "PNG") return fromPng(b);
    if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return fromWebp(b);
    // Some files (HEIC/TIFF) carry a bare TIFF block or an Exif header.
    const head = ascii(b, 0, Math.min(b.length, 1 << 20));
    const i = head.indexOf("Exif\0\0");
    if (i >= 0) return parseTiff(b, i + 6);
    return {};
  } catch {
    return {};
  }
}

// Read a File without loading a huge video fully into memory: metadata
// lives at the start (JPEG/PNG/WebP, fast-start MP4) or the end (moov atom),
// so read the first and last slices and merge what each one finds.
export async function readFileMetadata(file) {
  const kind = file.type.startsWith("video/") ? "video" : "image";
  const HEAD = 16 * 1024 * 1024, TAIL = 16 * 1024 * 1024;
  if (file.size <= HEAD + TAIL) {
    return parseMetadataBytes(new Uint8Array(await file.arrayBuffer()), kind);
  }
  const head = parseMetadataBytes(new Uint8Array(await file.slice(0, HEAD).arrayBuffer()), kind);
  const tail = parseMetadataBytes(new Uint8Array(await file.slice(file.size - TAIL).arrayBuffer()), kind);
  return { ...tail, ...head, latitude: head.latitude ?? tail.latitude, longitude: head.longitude ?? tail.longitude, altitude: head.altitude ?? tail.altitude };
}

export const hasLocation = (m) =>
  !!m && typeof m.latitude === "number" && typeof m.longitude === "number";

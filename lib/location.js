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
    if (type === 2 || type === 7) {
      const raw = b.subarray(off, off + count);
      // Some phones write Make/Model as UNDEFINED (type 7) bytes instead of
      // ASCII. Accept type 7 only when it is plainly printable text, so a
      // binary MakerNote is never mistaken for a device name.
      const printable = raw.every((c) => c === 0 || c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127) || c >= 128);
      if (type === 2 || printable) {
        try { return clean(new TextDecoder("utf-8").decode(raw)); }
        catch { return clean(ascii(b, off, off + count)); }
      }
    }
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
    if (depth > 3 || off <= 0) return 0;
    const abs = base + off;
    if (abs + 2 > b.length) return 0;
    const n = u16(abs);
    for (let i = 0; i < n; i++) {
      const e = abs + 2 + i * 12;
      if (e + 12 > b.length) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      if (count > 100000) continue;
      const v = value(type, count, e + 8);
      if (v !== null && v !== "") tags[tag] = v;
    }
    const nextOff = abs + 2 + n * 12;
    return nextOff + 4 <= b.length ? u32(nextOff) : 0;
  }

  const ifd0 = {}, ifd1 = {}, exif = {}, gps = {};
  const next = readIfd(u32(base + 4), ifd0);
  if (next) readIfd(next, ifd1, 1); // thumbnail IFD: some editors leave make/model only here
  const exifPtr = typeof ifd0[0x8769] === "number" ? ifd0[0x8769] : ifd1[0x8769];
  const gpsPtr = typeof ifd0[0x8825] === "number" ? ifd0[0x8825] : ifd1[0x8825];
  if (typeof exifPtr === "number") readIfd(exifPtr, exif, 1);
  if (typeof gpsPtr === "number") readIfd(gpsPtr, gps, 1);

  const str = (...vals) => {
    for (const v of vals) if (typeof v === "string" && clean(v)) return clean(v);
    return null;
  };
  out.make = str(ifd0[0x010f], ifd1[0x010f], exif[0xa433]) || undefined;
  out.model = str(ifd0[0x0110], ifd1[0x0110]) || undefined;
  out.software = str(ifd0[0x0131], ifd1[0x0131], ifd0[0x013c]) || undefined;
  const taken = str(exif[0x9003], exif[0x9004], ifd0[0x0132], ifd1[0x0132]);
  if (taken) out.takenAt = taken;
  else if (typeof gps[29] === "string") {
    // GPS date stamp (+ time stamp) is a real capture time when nothing else exists.
    const t = Array.isArray(gps[7]) ? gps[7].map((n) => String(Math.floor(n)).padStart(2, "0")).join(":") : "00:00:00";
    out.takenAt = `${clean(gps[29])} ${t}`;
  }
  out.lens = str(exif[0xa434]) || undefined;
  out.lensMake = str(exif[0xa433]) || undefined;
  if (typeof exif[0x829a] === "number" && exif[0x829a] > 0) out.exposure = exif[0x829a];
  if (typeof exif[0x829d] === "number" && exif[0x829d] > 0) out.fNumber = exif[0x829d];
  const isoRaw = exif[0x8827] ?? exif[0x8833];
  const iso = Array.isArray(isoRaw) ? isoRaw[0] : isoRaw;
  if (typeof iso === "number" && iso > 0) out.iso = iso;
  if (typeof exif[0x920a] === "number" && exif[0x920a] > 0) out.focalLength = exif[0x920a];
  const dim = (...vals) => vals.find((v) => typeof v === "number" && v > 0);
  out.width = dim(exif[0xa002], ifd0[0x0100], ifd1[0x0100]);
  out.height = dim(exif[0xa003], ifd0[0x0101], ifd1[0x0101]);

  const dms = (v) =>
    typeof v === "number" ? v
    : Array.isArray(v) && v.length >= 3 ? v[0] + v[1] / 60 + v[2] / 3600
    : Array.isArray(v) && v.length === 2 ? v[0] + v[1] / 60 : null;
  let lat = dms(gps[2]), lon = dms(gps[4]);
  if (lat !== null && lon !== null) {
    if (String(gps[1] || "N").toUpperCase().startsWith("S")) lat = -lat;
    if (String(gps[3] || "E").toUpperCase().startsWith("W")) lon = -lon;
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) {
      out.latitude = lat;
      out.longitude = lon;
      if (typeof gps[6] === "number") {
        const ref = Array.isArray(gps[5]) ? gps[5][0] : gps[5];
        out.altitude = ref === 1 ? -gps[6] : gps[6];
      }
    }
  }
  return out;
}


// ---------- XMP (many phones/editors keep make/model/GPS here too) ----------
function parseXmp(b) {
  const out = {};
  const limit = Math.min(b.length, 8 * 1024 * 1024);
  let text = "";
  try { text = new TextDecoder("utf-8", { fatal: false }).decode(b.subarray(0, limit)); }
  catch { return out; }
  const start = text.indexOf("<x:xmpmeta");
  const alt = text.indexOf("<rdf:RDF");
  const from = start >= 0 ? start : alt;
  if (from < 0) return out;
  const xml = text.slice(from, from + 512 * 1024);
  const pick = (names) => {
    for (const name of names) {
      const attr = xml.match(new RegExp(name.replace(":", "\\:") + '\\s*=\\s*"([^"]+)"'));
      if (attr) return attr[1].trim();
      const elem = xml.match(new RegExp("<" + name.replace(":", "\\:") + "[^>]*>([^<]+)</" + name.replace(":", "\\:") + ">"));
      if (elem) return elem[1].trim();
      const li = xml.match(new RegExp("<" + name.replace(":", "\\:") + "[^>]*>\\s*<rdf:Seq>\\s*<rdf:li[^>]*>([^<]+)</rdf:li>"));
      if (li) return li[1].trim();
    }
    return null;
  };
  const rational = (v) => {
    if (!v) return null;
    const m = String(v).match(/^(-?[\d.]+)\s*\/\s*([\d.]+)$/);
    const n = m ? parseFloat(m[1]) / parseFloat(m[2]) : parseFloat(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const make = pick(["tiff:Make"]); if (make) out.make = make;
  const model = pick(["tiff:Model"]); if (model) out.model = model;
  const software = pick(["tiff:Software", "xmp:CreatorTool"]); if (software) out.software = software;
  const taken = pick(["exif:DateTimeOriginal", "exif:DateTimeDigitized", "tiff:DateTime", "xmp:CreateDate"]);
  if (taken) out.takenAt = taken;
  const lens = pick(["aux:Lens", "exif:LensModel"]); if (lens) out.lens = lens;
  const f = rational(pick(["exif:FNumber"])); if (f) out.fNumber = f;
  const exp = rational(pick(["exif:ExposureTime"])); if (exp) out.exposure = exp;
  const focal = rational(pick(["exif:FocalLength"])); if (focal) out.focalLength = focal;
  const iso = pick(["exif:ISOSpeedRatings"]);
  if (iso && parseInt(iso, 10) > 0) out.iso = parseInt(iso, 10);
  // XMP GPS: "28,36.2057N" (degrees, decimal minutes + hemisphere)
  const coord = (v, neg) => {
    if (!v) return null;
    const m = String(v).trim().match(/^(\d+(?:\.\d+)?)[, ]\s*(\d+(?:\.\d+)?)\s*([NSEW])?$/i);
    if (!m) { const n = parseFloat(v); return Number.isFinite(n) ? n : null; }
    let d = parseFloat(m[1]) + parseFloat(m[2]) / 60;
    if (m[3] && neg.includes(m[3].toUpperCase())) d = -d;
    return d;
  };
  const lat = coord(pick(["exif:GPSLatitude"]), "S");
  const lon = coord(pick(["exif:GPSLongitude"]), "W");
  if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) {
    out.latitude = lat; out.longitude = lon;
    const altV = rational(pick(["exif:GPSAltitude"]));
    if (altV) out.altitude = pick(["exif:GPSAltitudeRef"]) === "1" ? -altV : altV;
  }
  return out;
}

const mergeMissing = (primary, extra) => {
  const out = { ...primary };
  for (const [k, v] of Object.entries(extra || {}))
    if ((out[k] === undefined || out[k] === null || out[k] === "") && v !== undefined && v !== null && v !== "")
      out[k] = v;
  return out;
};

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
  let o = 8, out = {};
  while (o + 12 <= b.length) {
    const len = ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    const type = ascii(b, o + 4, o + 8);
    if (type === "eXIf") out = mergeMissing(parseTiff(b, o + 8), out);
    if ((type === "tEXt" || type === "iTXt") && len < 65536) {
      const raw = ascii(b, o + 8, o + 8 + len);
      const sep = raw.indexOf("\0");
      if (sep > 0) {
        const key = raw.slice(0, sep).toLowerCase();
        const val = raw.slice(sep + 1).replace(/^[\0\x01]+/, "").trim();
        if (val && val.length < 200) {
          if (key === "make" || key === "camera make") out.make = out.make || val;
          else if (key === "model" || key === "camera model") out.model = out.model || val;
          else if (key === "software") out.software = out.software || val;
          else if (key === "creation time" || key === "date taken") out.takenAt = out.takenAt || val;
        }
      }
    }
    if (type === "IEND" || len > b.length) break;
    o += 12 + len;
  }
  return out;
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
    let out = {};
    if (b[0] === 0xff && b[1] === 0xd8) out = fromJpeg(b);
    else if (b[0] === 0x89 && ascii(b, 1, 4) === "PNG") out = fromPng(b);
    else if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") out = fromWebp(b);
    else {
      // HEIC/HEIF/AVIF/TIFF: an Exif header, or a bare TIFF block inside the
      // container. Scan for a TIFF header and accept it only if it yields
      // real camera/GPS fields, so random bytes are never shown as data.
      const head = ascii(b, 0, Math.min(b.length, 4 << 20));
      const i = head.indexOf("Exif\0\0");
      if (i >= 0) out = parseTiff(b, i + 6);
      if (!out.make && !out.model && !hasLocation(out)) {
        for (let p = 0; p + 8 < Math.min(b.length, 4 << 20); p++) {
          const le = b[p] === 0x49 && b[p + 1] === 0x49 && b[p + 2] === 42 && b[p + 3] === 0;
          const be = b[p] === 0x4d && b[p + 1] === 0x4d && b[p + 2] === 0 && b[p + 3] === 42;
          if (!le && !be) continue;
          const cand = parseTiff(b, p);
          if (cand.make || cand.model || hasLocation(cand)) { out = cand; break; }
        }
      }
    }
    // XMP fills only what EXIF did not provide (never overwrites EXIF).
    return mergeMissing(out, parseXmp(b));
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

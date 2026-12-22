// Runtime ONNX graph patch: ConvInteger -> DequantizeLinear + Conv.
//
// Why this exists: the stock int8 CommunityForensics model from Hugging Face
// has one ConvInteger node (the ViT patch-embedding conv), which
// onnxruntime-web 1.20.1 cannot run (no WASM kernel), so session creation
// throws. The fix is a tiny graph rewrite: dequantize the conv weights to
// fp32 and run a plain Conv on the original fp32 input, dropping the
// DynamicQuantizeLinear / Cast / scale-Mul chain around it. Same int8
// weights, same scores (verified: output is byte-identical to the offline
// graph-surgery copy we tested, and P(AI) matches on test images).
//
// We patch in the browser instead of shipping a patched 23 MB file because
// the model binary is too large to commit through our GitHub connector
// (>16 MB limit). The original file is fetched from Hugging Face (CORS
// allows it), patched here in a few milliseconds, and the patched bytes are
// kept in Cache Storage, so this runs once per browser.
//
// This is a minimal protobuf wire-format splicer, not a full ONNX parser:
// it walks ModelProto -> GraphProto -> NodeProto fields, removes/replaces
// only the handful of nodes involved, and copies every other field's raw
// bytes untouched (initializers included). No dependencies. If the graph
// shape is not exactly what we expect it throws, and the caller falls back
// to the non-model checks instead of running a mangled model.

// ---- protobuf wire helpers ----

function readVarint(buf, pos) {
  let result = 0, shift = 0;
  for (;;) {
    if (pos >= buf.length) throw new Error("ONNX patch: truncated varint");
    const b = buf[pos++];
    result += (b & 0x7f) * 2 ** shift;
    if (!(b & 0x80)) return [result, pos];
    shift += 7;
    if (shift > 63) throw new Error("ONNX patch: varint too long");
  }
}

// Split a message into fields without copying payloads.
// Each field: { num, wire, rawStart, rawEnd, valueStart, valueEnd }
function parseFields(buf, start, end) {
  const fields = [];
  let pos = start;
  while (pos < end) {
    const rawStart = pos;
    let tag;
    [tag, pos] = readVarint(buf, pos);
    const num = Math.floor(tag / 8), wire = tag % 8;
    let valueStart = pos, valueEnd;
    if (wire === 0) {
      [, pos] = readVarint(buf, pos);
      valueEnd = pos;
    } else if (wire === 2) {
      let len;
      [len, pos] = readVarint(buf, pos);
      valueStart = pos;
      valueEnd = pos + len;
      if (valueEnd > end) throw new Error("ONNX patch: field overruns message");
      pos = valueEnd;
    } else if (wire === 1) {
      valueEnd = pos + 8; pos = valueEnd;
    } else if (wire === 5) {
      valueEnd = pos + 4; pos = valueEnd;
    } else {
      throw new Error(`ONNX patch: unsupported wire type ${wire}`);
    }
    if (valueEnd > end) throw new Error("ONNX patch: field overruns message");
    fields.push({ num, wire, rawStart, rawEnd: pos, valueStart, valueEnd });
  }
  return fields;
}

function encodeVarint(n) {
  const out = [];
  let v = n;
  do {
    let b = v % 128;
    v = Math.floor(v / 128);
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return Uint8Array.from(out);
}

function concatBytes(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

// Length-delimited field header (tag + length) for `num` with payload length.
function lenHeader(num, payloadLen) {
  return concatBytes([encodeVarint(num * 8 + 2), encodeVarint(payloadLen)]);
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function stringField(num, s) {
  const payload = textEncoder.encode(s);
  return concatBytes([lenHeader(num, payload.length), payload]);
}

// NodeProto: input=1, output=2, name=3, op_type=4, attribute=5 (raw, copied).
function encodeNode({ inputs, outputs, name, opType, attributeRaws = [] }) {
  const parts = [];
  for (const i of inputs) parts.push(stringField(1, i));
  for (const o of outputs) parts.push(stringField(2, o));
  if (name) parts.push(stringField(3, name));
  parts.push(stringField(4, opType));
  for (const a of attributeRaws) parts.push(a);
  return concatBytes(parts);
}

function parseNode(buf, field) {
  const node = { field, inputs: [], outputs: [], name: "", opType: "", attributeRaws: [] };
  for (const f of parseFields(buf, field.valueStart, field.valueEnd)) {
    if (f.wire !== 2) continue;
    if (f.num === 1) node.inputs.push(textDecoder.decode(buf.subarray(f.valueStart, f.valueEnd)));
    else if (f.num === 2) node.outputs.push(textDecoder.decode(buf.subarray(f.valueStart, f.valueEnd)));
    else if (f.num === 3) node.name = textDecoder.decode(buf.subarray(f.valueStart, f.valueEnd));
    else if (f.num === 4) node.opType = textDecoder.decode(buf.subarray(f.valueStart, f.valueEnd));
    else if (f.num === 5) node.attributeRaws.push(buf.subarray(f.rawStart, f.rawEnd));
  }
  return node;
}

// Patch one ConvInteger node. Returns new model bytes, or null if the model
// has no ConvInteger node (already browser-compatible).
function patchOnce(buf) {
  const modelFields = parseFields(buf, 0, buf.length);
  const graphField = modelFields.find((f) => f.num === 7 && f.wire === 2);
  if (!graphField) throw new Error("ONNX patch: no graph in model");
  const graphFields = parseFields(buf, graphField.valueStart, graphField.valueEnd);
  const nodes = graphFields.filter((f) => f.num === 1 && f.wire === 2).map((f) => parseNode(buf, f));

  const convInt = nodes.find((n) => n.opType === "ConvInteger");
  if (!convInt) return null;
  if (convInt.inputs.length < 2 || convInt.outputs.length !== 1) {
    throw new Error("ONNX patch: unexpected ConvInteger shape");
  }
  const [actQuant, weightQuant, , weightZeroPoint] = convInt.inputs;

  const producer = new Map(); // tensor name -> node
  const consumers = new Map(); // tensor name -> [nodes]
  for (const n of nodes) {
    for (const o of n.outputs) producer.set(o, n);
    for (const i of n.inputs) {
      if (!consumers.has(i)) consumers.set(i, []);
      consumers.get(i).push(n);
    }
  }
  const onlyConsumer = (tensor, expected) => {
    const cs = consumers.get(tensor) || [];
    return cs.length === 1 && cs[0] === expected;
  };

  // Activation side: DynamicQuantizeLinear(fp32) -> [quantized, scale, zp].
  // The fp32 tensor becomes the Conv input directly.
  const dql = producer.get(actQuant);
  if (!dql || dql.opType !== "DynamicQuantizeLinear" || dql.outputs.length < 2) {
    throw new Error("ONNX patch: ConvInteger input is not dynamically quantized");
  }
  const fp32Input = dql.inputs[0];
  const actScale = dql.outputs[1];

  // Weight scale: the Mul that combines activation scale x weight scale.
  const scalesMul = (consumers.get(actScale) || []).find((n) => n.opType === "Mul");
  if (!scalesMul) throw new Error("ONNX patch: scale Mul not found");
  const weightScale = scalesMul.inputs.find((i) => i !== actScale);
  if (!weightScale) throw new Error("ONNX patch: weight scale not found");

  // Output side: Cast(ConvInteger out) -> Mul(cast, scales) -> final tensor.
  // The plain Conv writes that final tensor directly.
  let finalOutput = convInt.outputs[0];
  const remove = new Set([dql, scalesMul]);
  const cast = (consumers.get(convInt.outputs[0]) || [])[0];
  if (cast && cast.opType === "Cast" && cast.outputs.length === 1) {
    const outMul = (consumers.get(cast.outputs[0]) || [])[0];
    if (outMul && outMul.opType === "Mul" && outMul.outputs.length === 1 &&
        outMul.inputs.includes(scalesMul.outputs[0])) {
      finalOutput = outMul.outputs[0];
      remove.add(cast);
      remove.add(outMul);
    }
  }

  // Safety: every tensor produced by a removed node must be consumed only by
  // nodes that are also removed/replaced, otherwise we'd break the graph.
  const replaced = new Set([...remove, convInt]);
  for (const n of remove) {
    for (const o of n.outputs) {
      if (o === finalOutput) continue; // the new Conv produces this tensor
      for (const c of consumers.get(o) || []) {
        if (!replaced.has(c)) throw new Error(`ONNX patch: ${o} is used elsewhere, refusing`);
      }
    }
  }
  if (!onlyConsumer(actQuant, convInt)) throw new Error("ONNX patch: quantized activation shared");

  // Names match the offline graph-surgery copy we verified, with a suffix if
  // they ever collide with existing tensors/nodes.
  const taken = new Set([...producer.keys(), ...nodes.map((n) => n.name)]);
  const unique = (base) => {
    let name = base, k = 2;
    while (taken.has(name)) name = `${base}_${k++}`;
    taken.add(name);
    return name;
  };
  const weightFp32 = unique("patch_conv_weight_fp32");
  const dequant = encodeNode({
    inputs: weightZeroPoint ? [weightQuant, weightScale, weightZeroPoint] : [weightQuant, weightScale],
    outputs: [weightFp32],
    name: unique("patch_conv_dequant"),
    opType: "DequantizeLinear",
  });
  const convName = /_quant$/.test(convInt.name)
    ? convInt.name.replace(/_quant$/, "_fp32")
    : `${convInt.name}_fp32`;
  const conv = encodeNode({
    inputs: [fp32Input, weightFp32],
    outputs: [finalOutput],
    name: taken.has(convName) ? unique(convName) : convName,
    opType: "Conv",
    attributeRaws: convInt.attributeRaws, // dilations/group/kernel/pads/strides, byte-copied
  });

  // Reassemble graph: original field order, removed nodes dropped, the
  // ConvInteger node replaced in place by [DequantizeLinear, Conv].
  const nodeByField = new Map(nodes.map((n) => [n.field, n]));
  const graphParts = [];
  for (const f of graphFields) {
    const node = nodeByField.get(f);
    if (node && remove.has(node)) continue;
    if (node === convInt) {
      graphParts.push(lenHeader(1, dequant.length), dequant, lenHeader(1, conv.length), conv);
    } else {
      graphParts.push(buf.subarray(f.rawStart, f.rawEnd));
    }
  }
  const graphBytes = concatBytes(graphParts);

  const modelParts = [];
  for (const f of modelFields) {
    if (f === graphField) modelParts.push(lenHeader(7, graphBytes.length), graphBytes);
    else modelParts.push(buf.subarray(f.rawStart, f.rawEnd));
  }
  return concatBytes(modelParts);
}

// Patch every ConvInteger node (this model has exactly one). Returns the
// original bytes unchanged if there is nothing to patch.
export function patchConvIntegerModel(bytes) {
  let buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < 8; i++) {
    const patched = patchOnce(buf);
    if (!patched) return buf;
    buf = patched;
  }
  throw new Error("ONNX patch: too many ConvInteger nodes");
}

/* ==========================================================
   PDF compressor with NO outside libraries. It uses only what the browser already has.
   It runs on the phone: the PDF is made smaller before it is uploaded.

     const r = await PdfCompressor.compress(file, 'balanced', { onProgress: ({ done, total }) => {} });
     r.blob           the PDF to upload (the original if nothing smaller could be made)
     r.originalSize, r.newSize, r.changed, r.note, r.images { found, shrunk }

   How it works: it finds the pictures inside the PDF (photos and scans), makes them smaller with the
   browser's own image tools, and writes the PDF again. Text, links and pages are not touched, so text stays
   sharp and selectable. A PDF that is only text has no pictures to shrink and is kept as it is.

   Levels:  off | light (best quality) | balanced (recommended) | strong (smallest file)

   Handled: JPEG pictures, and plain colour or grey pictures stored with the standard "Flate" compression.
   Left alone: encrypted or digitally signed PDFs, picture masks, black-and-white scans (already small), CMYK pictures.
   Needs a recent browser (the built-in DecompressionStream, Chrome 80+, Safari 16.4+, Firefox 113+).
   ========================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PdfCompressor = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const LEVELS = {
    off: null,
    light: { maxSide: 2400, quality: 0.8 },
    balanced: { maxSide: 1800, quality: 0.65 },
    strong: { maxSide: 1200, quality: 0.5 }
  };
  const MAX_FILE_BYTES = 150 * 1024 * 1024;
  const MIN_IMAGE_BYTES = 20 * 1024;      // smaller pictures are not worth the trouble
  const MIN_IMAGE_SAVING = 0.10;          // a picture is replaced only if it gets at least 10% smaller
  const MIN_FILE_SAVING = 0.05;           // the file is replaced only if it gets at least 5% smaller

  class Skip extends Error {}             // "keep this PDF as it is", with a friendly reason

  /* ---------- bytes and text ---------- */
  function latin1(b, s, e) {
    s = Math.max(0, s | 0); e = Math.min(b.length, e);
    let out = "";
    for (let i = s; i < e; i += 8192) out += String.fromCharCode.apply(null, b.subarray(i, Math.min(e, i + 8192)));
    return out;
  }
  function strBytes(str) {
    const u = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 255;
    return u;
  }
  function findBytes(b, pat, from, to) {
    const n = pat.length, c0 = pat.charCodeAt(0);
    const last = Math.min(to == null ? b.length : to, b.length) - n;
    for (let i = from | 0; i <= last; i++) {
      if (b[i] !== c0) continue;
      let k = 1;
      while (k < n && b[i + k] === pat.charCodeAt(k)) k++;
      if (k === n) return i;
    }
    return -1;
  }
  function concat(parts) {
    let n = 0; for (const p of parts) n += p.length;
    const out = new Uint8Array(n); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const isWs = (c) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
  const isDelim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;

  /* ---------- a small reader for PDF values ---------- */
  function skipWs(s, i) {
    while (i < s.length) {
      const c = s.charCodeAt(i);
      if (isWs(c)) i++;
      else if (c === 37) { while (i < s.length && s.charCodeAt(i) !== 10 && s.charCodeAt(i) !== 13) i++; }
      else break;
    }
    return i;
  }
  function readToken(s, i) {
    let j = i;
    while (j < s.length) { const c = s.charCodeAt(j); if (isWs(c) || isDelim(c)) break; j++; }
    return j;
  }
  function parseValue(s, i) {
    i = skipWs(s, i);
    if (i >= s.length) throw new Skip("unreadable");
    const c = s.charCodeAt(i);
    if (c === 60 && s.charCodeAt(i + 1) === 60) {
      const d = parseDict(s, i);
      return { kind: "dict", dict: d.dict, raw: s.slice(i, d.end), end: d.end };
    }
    if (c === 91) {
      let j = i + 1; const items = [];
      for (;;) {
        j = skipWs(s, j);
        if (j >= s.length) throw new Skip("unreadable");
        if (s.charCodeAt(j) === 93) { j++; break; }
        const v = parseValue(s, j); items.push(v); j = v.end;
      }
      return { kind: "array", items, raw: s.slice(i, j), end: j };
    }
    if (c === 40) {
      let depth = 1, j = i + 1;
      while (j < s.length && depth > 0) { const ch = s.charCodeAt(j); if (ch === 92) j += 2; else { if (ch === 40) depth++; else if (ch === 41) depth--; j++; } }
      return { kind: "string", raw: s.slice(i, j), end: j };
    }
    if (c === 60) {
      const j = s.indexOf(">", i);
      if (j < 0) throw new Skip("unreadable");
      return { kind: "string", raw: s.slice(i, j + 1), end: j + 1 };
    }
    if (c === 47) { const j = readToken(s, i + 1); return { kind: "name", name: s.slice(i + 1, j), raw: s.slice(i, j), end: j }; }
    const j = readToken(s, i);
    if (j === i) throw new Skip("unreadable");
    const tok = s.slice(i, j);
    if (/^[+-]?\d+$/.test(tok)) {
      const k1 = skipWs(s, j), k2 = readToken(s, k1);
      if (k2 > k1 && /^\d+$/.test(s.slice(k1, k2))) {
        const k3 = skipWs(s, k2);
        if (s.charCodeAt(k3) === 82 && (k3 + 1 >= s.length || isWs(s.charCodeAt(k3 + 1)) || isDelim(s.charCodeAt(k3 + 1)))) {
          return { kind: "ref", num: +tok, gen: +s.slice(k1, k2), raw: tok + " " + s.slice(k1, k2) + " R", end: k3 + 1 };
        }
      }
      return { kind: "num", num: +tok, raw: tok, end: j };
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) return { kind: "num", num: parseFloat(tok), raw: tok, end: j };
    return { kind: "word", raw: tok, end: j };
  }
  function parseDict(s, i) {
    let j = i + 2;
    const dict = {}, order = [];
    for (;;) {
      j = skipWs(s, j);
      if (j >= s.length) throw new Skip("unreadable");
      if (s.charCodeAt(j) === 62 && s.charCodeAt(j + 1) === 62) { j += 2; break; }
      if (s.charCodeAt(j) !== 47) throw new Skip("unreadable");
      const kEnd = readToken(s, j + 1), key = s.slice(j + 1, kEnd);
      const v = parseValue(s, kEnd);
      if (!(key in dict)) order.push(key);
      dict[key] = v; j = v.end;
    }
    Object.defineProperty(dict, "_order", { value: order, enumerable: false });
    return { dict, end: j };
  }
  const intOf = (v) => (v && v.kind === "num" && Number.isInteger(v.num) ? v.num : null);
  const nameOf = (v) => (v && v.kind === "name" ? v.name : null);
  function filterNames(v) {
    if (!v) return [];
    const out = []; const re = /\/([A-Za-z0-9]+)/g; let m;
    while ((m = re.exec(v.raw))) out.push(m[1]);
    return out;
  }

  /* ---------- compressed data (built into the browser) ---------- */
  async function inflate(data) {
    if (typeof DecompressionStream !== "function") throw new Skip("This browser cannot open compressed PDF data.");
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  // PNG-style "predictor" used by many compressed streams
  function unpredict(data, predictor, colors, bpc, columns) {
    if (!predictor || predictor === 1) return data;
    if (predictor < 10) throw new Skip("unsupported");
    const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
    const rowBytes = Math.ceil((colors * bpc * columns) / 8);
    const rows = Math.floor(data.length / (rowBytes + 1));
    const out = new Uint8Array(rows * rowBytes);
    for (let r = 0; r < rows; r++) {
      const ft = data[r * (rowBytes + 1)], src = r * (rowBytes + 1) + 1, dst = r * rowBytes;
      for (let i = 0; i < rowBytes; i++) {
        const x = data[src + i];
        const a = i >= bpp ? out[dst + i - bpp] : 0;
        const b = r > 0 ? out[dst - rowBytes + i] : 0;
        const c = r > 0 && i >= bpp ? out[dst - rowBytes + i - bpp] : 0;
        let v;
        switch (ft) {
          case 0: v = x; break;
          case 1: v = x + a; break;
          case 2: v = x + b; break;
          case 3: v = x + ((a + b) >> 1); break;
          case 4: { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break; }
          default: throw new Skip("unsupported");
        }
        out[dst + i] = v & 255;
      }
    }
    return out;
  }

  /* ---------- the file structure: where is every object? ---------- */
  function newContext(bytes) {
    return { bytes, entries: new Map(), offsets: [], trailer: null, objStm: new Map() };
  }

  // object stream containers hold many small objects in one compressed block
  async function loadObjStm(ctx, containerNum) {
    if (ctx.objStm.has(containerNum)) return ctx.objStm.get(containerNum);
    const e = ctx.entries.get(containerNum);
    if (!e || e.type !== 1) throw new Skip("unreadable");
    const st = readStreamObject(ctx, e.offset);
    if (!st.hasStream || filterNames(st.dict.Filter).join() !== "FlateDecode" || st.dict.DecodeParms) throw new Skip("unsupported");
    const n = intOf(st.dict.N), first = intOf(st.dict.First);
    if (n == null || first == null) throw new Skip("unreadable");
    const data = await inflate(ctx.bytes.subarray(st.dataStart, st.dataEnd));
    const nums = latin1(data, 0, first).trim().split(/\s+/).map(Number);
    const objs = new Map();
    for (let k = 0; k < n; k++) {
      const num = nums[2 * k], off = nums[2 * k + 1];
      const end = k + 1 < n ? nums[2 * k + 3] : data.length - first;
      objs.set(num, latin1(data, first + off, first + end));
    }
    ctx.objStm.set(containerNum, objs);
    return objs;
  }

  async function objectText(ctx, num) {
    const e = ctx.entries.get(num);
    if (!e) return null;
    if (e.type === 1) {
      const head = latin1(ctx.bytes, e.offset, e.offset + 4096);
      const m = /^\s*\d+\s+\d+\s+obj\b/.exec(head);
      if (!m) return null;
      const end = head.indexOf("endobj", m[0].length);
      return end < 0 ? head.slice(m[0].length) : head.slice(m[0].length, end);
    }
    if (e.type === 2) return (await loadObjStm(ctx, e.offset)).get(num) || null;
    return null;
  }
  async function resolve(ctx, v) {
    if (v && v.kind === "ref") {
      const t = await objectText(ctx, v.num);
      return t == null ? null : parseValue(t, 0);
    }
    return v;
  }

  // Reads "N G obj << ... >> stream ... endstream". Gives where the stream data starts and ends.
  function readStreamObject(ctx, off) {
    const bytes = ctx.bytes;
    const head = latin1(bytes, off, off + 16384);
    const m = /^\s*(\d+)\s+(\d+)\s+obj\b/.exec(head);
    if (!m) throw new Skip("unreadable");
    const info = { num: +m[1], gen: +m[2], dict: null, hasStream: false };
    const p = skipWs(head, m[0].length);
    if (!(head.charCodeAt(p) === 60 && head.charCodeAt(p + 1) === 60)) return info;
    const d = parseDict(head, p);
    info.dict = d.dict; info.dictStart = off + p; info.dictEnd = off + d.end;
    let q = skipWs(head, d.end);
    if (head.slice(q, q + 6) !== "stream") return info;
    q += 6;
    if (head.charCodeAt(q) === 13 && head.charCodeAt(q + 1) === 10) q += 2;
    else if (head.charCodeAt(q) === 10 || head.charCodeAt(q) === 13) q += 1;
    const dataStart = off + q;
    let dataEnd = -1;
    const L = d.dict.Length ? (d.dict.Length.kind === "num" ? intOf(d.dict.Length) : ctx.lengths && ctx.lengths.get(d.dict.Length.num)) : null;
    if (L != null && dataStart + L <= bytes.length) {
      let t = dataStart + L;
      while (t < bytes.length && isWs(bytes[t])) t++;
      if (latin1(bytes, t, t + 9) === "endstream") dataEnd = dataStart + L;
    }
    if (dataEnd < 0) {
      const e = findBytes(bytes, "endstream", dataStart);
      if (e < 0) throw new Skip("unreadable");
      dataEnd = e;
      if (bytes[dataEnd - 1] === 10) dataEnd--;
      if (bytes[dataEnd - 1] === 13) dataEnd--;
    }
    info.hasStream = true; info.dataStart = dataStart; info.dataEnd = dataEnd;
    return info;
  }

  // Reads the table of contents (cross-reference sections), newest first. Older sections only fill gaps.
  async function readXrefChain(ctx) {
    const bytes = ctx.bytes;
    const tail = latin1(bytes, bytes.length - 2048, bytes.length);
    let sx = null, m; const re = /startxref\s+(\d+)/g;
    while ((m = re.exec(tail))) sx = +m[1];
    if (sx == null || sx >= bytes.length) throw new Skip("unreadable");

    const seen = new Set(), queue = [sx];
    while (queue.length) {
      const off = queue.shift();
      if (seen.has(off) || off < 0 || off >= bytes.length) continue;
      seen.add(off);
      const head = latin1(bytes, off, off + 64);
      const xm = /^\s*xref\b/.exec(head);
      if (xm) {
        const tpos = findBytes(bytes, "trailer", off);
        if (tpos < 0) throw new Skip("unreadable");
        ctx.offsets.push(off + xm[0].indexOf("xref"));
        const toks = latin1(bytes, off + xm[0].length, tpos).split(/\s+/).filter(Boolean);
        for (let i = 0; i < toks.length;) {
          const start = +toks[i++], count = +toks[i++];
          if (!Number.isInteger(start) || !Number.isInteger(count)) throw new Skip("unreadable");
          for (let k = 0; k < count; k++) {
            const o = +toks[i++], g = +toks[i++], f = toks[i++];
            const num = start + k;
            if (!ctx.entries.has(num)) ctx.entries.set(num, f === "n" ? { type: 1, offset: o, gen: g } : { type: 0 });
            if (f === "n") ctx.offsets.push(o);
          }
        }
        const tstart = skipWs(latin1(bytes, tpos, tpos + 8), 7) + tpos;
        const tail2 = latin1(bytes, tstart, Math.min(bytes.length, tstart + 8192));
        const td = parseDict(tail2, skipWs(tail2, 0));
        if (!ctx.trailer) ctx.trailer = td.dict;
        if (td.dict.XRefStm && intOf(td.dict.XRefStm) != null) queue.unshift(intOf(td.dict.XRefStm));
        if (td.dict.Prev && intOf(td.dict.Prev) != null) queue.push(intOf(td.dict.Prev));
      } else {
        const st = readStreamObject(ctx, off);
        if (!st.hasStream || nameOf(st.dict.Type) !== "XRef") throw new Skip("unreadable");
        ctx.offsets.push(off + (/^\s*/.exec(head)[0].length));
        let data = ctx.bytes.subarray(st.dataStart, st.dataEnd);
        const f = filterNames(st.dict.Filter);
        if (f.length > 1 || (f.length === 1 && f[0] !== "FlateDecode")) throw new Skip("unsupported");
        if (f.length === 1) {
          data = await inflate(data);
          const dp = st.dict.DecodeParms && st.dict.DecodeParms.kind === "dict" ? st.dict.DecodeParms.dict : null;
          if (dp) data = unpredict(data, intOf(dp.Predictor) || 1, intOf(dp.Colors) || 1, intOf(dp.BitsPerComponent) || 8, intOf(dp.Columns) || 1);
          else if (st.dict.DecodeParms) throw new Skip("unsupported");
        }
        const w = (st.dict.W && st.dict.W.items || []).map(intOf);
        if (w.length !== 3 || w.some((x) => x == null)) throw new Skip("unreadable");
        const size = intOf(st.dict.Size);
        const index = st.dict.Index ? st.dict.Index.items.map(intOf) : [0, size];
        const rowLen = w[0] + w[1] + w[2];
        const rd = (pos, n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + data[pos + k]; return v; };
        let pos = 0;
        for (let s2 = 0; s2 < index.length; s2 += 2) {
          for (let k = 0; k < index[s2 + 1]; k++, pos += rowLen) {
            if (pos + rowLen > data.length) throw new Skip("unreadable");
            const type = w[0] ? rd(pos, w[0]) : 1, a = rd(pos + w[0], w[1]), b = rd(pos + w[0] + w[1], w[2]);
            const num = index[s2] + k;
            if (!ctx.entries.has(num)) ctx.entries.set(num, type === 1 ? { type: 1, offset: a, gen: b } : type === 2 ? { type: 2, offset: a, gen: b } : { type: 0 });
            if (type === 1) ctx.offsets.push(a);
          }
        }
        if (!ctx.trailer) ctx.trailer = st.dict;
        if (st.dict.Prev && intOf(st.dict.Prev) != null) queue.push(intOf(st.dict.Prev));
      }
    }
    if (!ctx.trailer || !ctx.trailer.Root) throw new Skip("unreadable");
  }

  /* ---------- pictures ---------- */
  function jpegInfo(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1];
      if (mk === 0xff) { i++; continue; }
      if (mk === 0xd8 || (mk >= 0xd0 && mk <= 0xd7) || mk === 0x01) { i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if ((mk >= 0xc0 && mk <= 0xc3) || (mk >= 0xc5 && mk <= 0xc7) || (mk >= 0xc9 && mk <= 0xcb) || (mk >= 0xcd && mk <= 0xcf)) {
        return { precision: b[i + 4], height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8], components: b[i + 9] };
      }
      i += 2 + len;
    }
    return null;
  }

  async function colorKind(ctx, v, depth) {
    if (!v || (depth || 0) > 4) return null;
    if (v.kind === "ref") return colorKind(ctx, await resolve(ctx, v), (depth || 0) + 1);
    if (v.kind === "name") {
      if (["DeviceGray", "G", "CalGray"].includes(v.name)) return "gray";
      if (["DeviceRGB", "RGB", "CalRGB"].includes(v.name)) return "rgb";
      return null;
    }
    if (v.kind === "array" && v.items[0] && v.items[0].kind === "name") {
      const head = v.items[0].name;
      if (head === "CalGray") return "gray";
      if (head === "CalRGB") return "rgb";
      if (head === "ICCBased") {
        const prof = await resolve(ctx, v.items[1]);
        const n = prof && prof.kind === "dict" ? intOf(prof.dict.N) : null;
        return n === 1 ? "gray" : n === 3 ? "rgb" : null;
      }
    }
    return null;
  }

  // Decides whether a picture can be shrunk, and how to read it. Returns null to leave it alone.
  async function planImage(ctx, img) {
    const d = img.dict;
    if (img.dataEnd - img.dataStart < MIN_IMAGE_BYTES) return null;
    if (d.Decode || d.Mask || d.ImageMask && d.ImageMask.raw === "true") return null;
    const width = intOf(d.Width), height = intOf(d.Height);
    if (!width || !height) return null;
    const f = filterNames(d.Filter);
    if (f.length !== 1) return null;

    if (f[0] === "DCTDecode") {
      const info = jpegInfo(ctx.bytes.subarray(img.dataStart, Math.min(img.dataEnd, img.dataStart + 200000)));
      if (!info || info.precision !== 8 || (info.components !== 1 && info.components !== 3)) return null;
      return { kind: "jpeg" };
    }
    if (f[0] === "FlateDecode") {
      if ((intOf(d.BitsPerComponent) || 8) !== 8) return null;
      const cs = await colorKind(ctx, d.ColorSpace, 0);
      if (!cs) return null;
      let predictor = 1, columns = width;
      if (d.DecodeParms) {
        if (d.DecodeParms.kind !== "dict") return null;
        const dp = d.DecodeParms.dict;
        predictor = intOf(dp.Predictor) || 1;
        if (predictor !== 1 && predictor < 10) return null;
        columns = intOf(dp.Columns) || 1;
        if (predictor >= 10 && ((intOf(dp.Colors) || 1) !== (cs === "rgb" ? 3 : 1) || (intOf(dp.BitsPerComponent) || 8) !== 8 || columns !== width)) return null;
      }
      return { kind: "flate", channels: cs === "rgb" ? 3 : 1, predictor, columns, width, height };
    }
    return null;
  }

  // New object text for a shrunk picture: same keys, new size, now a JPEG
  function buildImageObject(img, enc) {
    const d = img.dict;
    const drop = new Set(["Length", "Filter", "DecodeParms", "DP", "ColorSpace", "BitsPerComponent", "Width", "Height", "F", "FFilter", "FDecodeParms", "DL"]);
    let text = "<< ";
    for (const k of d._order) if (!drop.has(k)) text += "/" + k + " " + d[k].raw + " ";
    text += "/Width " + enc.width + " /Height " + enc.height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + enc.bytes.length + " >>";
    return concat([strBytes(img.num + " " + img.gen + " obj\n" + text + "\nstream\n"), enc.bytes, strBytes("\nendstream\nendobj\n")]);
  }

  /* ---------- picture tools of the browser ---------- */
  function pick() { return typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : document.createElement("canvas"); }
  async function drawAndEncode(source, w, h, opt) {
    const scale = Math.min(1, opt.maxSide / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
    const canvas = pick();
    canvas.width = tw; canvas.height = th;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, tw, th);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, tw, th);
    const blob = canvas.convertToBlob
      ? await canvas.convertToBlob({ type: "image/jpeg", quality: opt.quality })
      : await new Promise((res) => canvas.toBlob(res, "image/jpeg", opt.quality));
    if (!blob) throw new Skip("picture");
    const out = new Uint8Array(await blob.arrayBuffer());
    if (source.close) source.close();
    canvas.width = 0; canvas.height = 0;
    return { bytes: out, width: tw, height: th };
  }
  const browserEngine = {
    async reencodeJpeg(bytes, opt) {
      const blob = new Blob([bytes], { type: "image/jpeg" });
      let bmp;
      try { bmp = await createImageBitmap(blob, { imageOrientation: "none", colorSpaceConversion: "none" }); }   // PDFs ignore the photo's rotation tag
      catch (e) { bmp = await createImageBitmap(blob); }
      return drawAndEncode(bmp, bmp.width, bmp.height, opt);
    },
    async reencodeRaw(raw, opt) {          // raw = { data, width, height, channels }
      const px = raw.width * raw.height, rgba = new Uint8ClampedArray(px * 4);
      if (raw.channels === 3) for (let i = 0, j = 0; i < px; i++, j += 3) { rgba[i * 4] = raw.data[j]; rgba[i * 4 + 1] = raw.data[j + 1]; rgba[i * 4 + 2] = raw.data[j + 2]; rgba[i * 4 + 3] = 255; }
      else for (let i = 0; i < px; i++) { const g = raw.data[i]; rgba[i * 4] = g; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = g; rgba[i * 4 + 3] = 255; }
      const bmp = await createImageBitmap(new ImageData(rgba, raw.width, raw.height));
      return drawAndEncode(bmp, raw.width, raw.height, opt);
    }
  };

  /* ---------- the whole job ---------- */
  async function recompress(bytes, level, opts) {
    const engine = opts.engine || browserEngine;
    const ctx = newContext(bytes);
    await readXrefChain(ctx);
    if (ctx.trailer.Encrypt) throw new Skip("This PDF is password protected, so it was kept as it is.");
    if (findBytes(bytes, "/ByteRange", 0) >= 0) throw new Skip("This PDF is digitally signed, and changing it would break the signature, so it was kept as it is.");

    const sorted = Array.from(new Set(ctx.offsets)).sort((a, b) => a - b);
    const nextBoundary = (off) => {
      let lo = 0, hi = sorted.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] <= off) lo = mid + 1; else hi = mid; }
      return lo < sorted.length ? sorted[lo] : bytes.length;
    };

    // pass 1: every picture, and which pictures are only masks for other pictures (those must stay as they are)
    const images = [], maskNums = new Set();
    for (const [num, e] of ctx.entries) {
      if (e.type !== 1 || num === 0) continue;
      const end = Math.min(e.offset + 3000, nextBoundary(e.offset));
      if (findBytes(bytes, "/Image", e.offset, end) < 0) continue;
      let st;
      try { st = readStreamObject(ctx, e.offset); } catch (err) { continue; }
      if (!st.hasStream || st.num !== num || nameOf(st.dict.Subtype) !== "Image") continue;
      for (const k of ["SMask", "Mask"]) if (st.dict[k] && st.dict[k].kind === "ref") maskNums.add(st.dict[k].num);
      images.push(st);
    }

    // pass 2: decide which to shrink
    const jobs = [];
    for (const img of images) {
      if (maskNums.has(img.num)) continue;
      let plan = null;
      try { plan = await planImage(ctx, img); } catch (err) { plan = null; }
      if (plan) jobs.push({ img, plan });
    }
    if (!jobs.length) throw new Skip(images.length ? "The pictures in this PDF are already small, so it was kept as it is." : "This PDF has no pictures to shrink, so it was kept as it is.");

    const replaced = new Map();
    let done = 0;
    for (const { img, plan } of jobs) {
      try {
        const data = bytes.subarray(img.dataStart, img.dataEnd);
        let enc;
        if (plan.kind === "jpeg") enc = await engine.reencodeJpeg(data, level);
        else {
          let raw = await inflate(data);
          raw = unpredict(raw, plan.predictor, plan.channels, 8, plan.columns);
          if (raw.length < plan.width * plan.height * plan.channels) throw new Skip("picture");
          enc = await engine.reencodeRaw({ data: raw, width: plan.width, height: plan.height, channels: plan.channels }, level);
        }
        if (enc.bytes.length <= data.length * (1 - MIN_IMAGE_SAVING)) replaced.set(img.num, buildImageObject(img, enc));
      } catch (err) { /* this picture stays as it is */ }
      done++;
      if (opts.onProgress) opts.onProgress({ done, total: jobs.length });
    }
    if (!replaced.size) throw new Skip("The pictures in this PDF could not be made smaller, so it was kept as it is.");

    // write the PDF again: same objects, shrunk pictures, a fresh table of contents
    const maxNum = Math.max(...ctx.entries.keys());
    const sizeHint = intOf(ctx.trailer.Size) || 0;
    const size = Math.max(maxNum + 1, sizeHint);
    const headMatch = /^%PDF-(\d)\.(\d)/.exec(latin1(bytes, 0, 16));
    const ver = headMatch ? Math.max(+headMatch[1] * 10 + +headMatch[2], 15) : 15;
    const parts = [strBytes("%PDF-" + Math.floor(ver / 10) + "." + (ver % 10) + "\n%\xE2\xE3\xCF\xD3\n")];
    let pos = parts[0].length;
    const newOffset = new Map();

    const live = [];
    for (const [num, e] of ctx.entries) if (e.type === 1 && num !== 0) live.push([num, e]);
    live.sort((a, b) => a[1].offset - b[1].offset);

    for (const [num, e] of live) {
      let chunk = replaced.get(num);
      if (!chunk) {
        let start = e.offset;
        while (start < bytes.length && isWs(bytes[start])) start++;
        const head = latin1(bytes, start, start + 400);
        const hm = /^(\d+)\s+(\d+)\s+obj\b/.exec(head);
        if (!hm || +hm[1] !== num) throw new Skip("unreadable");
        if (/\/Type\s*\/XRef\b/.test(head) || /\/Linearized\b/.test(head)) { e.dropped = true; continue; }   // old tables are replaced
        chunk = bytes.subarray(start, nextBoundary(e.offset));
        const last = chunk[chunk.length - 1];
        if (last !== 10 && last !== 13) chunk = concat([chunk, strBytes("\n")]);
      }
      newOffset.set(num, pos);
      parts.push(chunk); pos += chunk.length;
    }

    const xrefNum = size;
    const rows = new Uint8Array((size + 1) * 7);
    const put = (n, t, a, b) => {
      const o = n * 7;
      rows[o] = t;
      rows[o + 1] = (a / 16777216) & 255; rows[o + 2] = (a >> 16) & 255; rows[o + 3] = (a >> 8) & 255; rows[o + 4] = a & 255;
      rows[o + 5] = (b >> 8) & 255; rows[o + 6] = b & 255;
    };
    put(0, 0, 0, 65535);
    for (const [num, e] of ctx.entries) {
      if (num === 0) continue;
      if (e.type === 1 && newOffset.has(num)) put(num, 1, newOffset.get(num), e.gen || 0);
      else if (e.type === 2) put(num, 2, e.offset, e.gen || 0);
    }
    const xrefPos = pos;
    put(xrefNum, 1, xrefPos, 0);
    let td = "<< /Type /XRef /Size " + (size + 1) + " /W [1 4 2] /Root " + ctx.trailer.Root.raw;
    if (ctx.trailer.Info) td += " /Info " + ctx.trailer.Info.raw;
    if (ctx.trailer.ID) td += " /ID " + ctx.trailer.ID.raw;
    td += " /Length " + rows.length + " >>";
    parts.push(strBytes(xrefNum + " 0 obj\n" + td + "\nstream\n"), rows, strBytes("\nendstream\nendobj\nstartxref\n" + xrefPos + "\n%%EOF\n"));
    const out = concat(parts);

    // check our own work before trusting it
    const check = newContext(out);
    await readXrefChain(check);
    for (const [num, e] of check.entries) {
      if (e.type !== 1) continue;
      const m = /^(\d+)\s+(\d+)\s+obj\b/.exec(latin1(out, e.offset, e.offset + 40));
      if (!m || +m[1] !== num) throw new Skip("unreadable");
    }
    for (const num of replaced.keys()) {
      const st = readStreamObject(check, check.entries.get(num).offset);
      if (!st.hasStream || intOf(st.dict.Length) !== st.dataEnd - st.dataStart) throw new Skip("unreadable");
    }
    return { bytes: out, found: jobs.length, shrunk: replaced.size };
  }

  async function toBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (input && typeof input.arrayBuffer === "function") return new Uint8Array(await input.arrayBuffer());
    throw new Error("Unsupported file.");
  }

  function result(bytes, out, level, note, images) {
    const original = bytes.length;
    const smaller = !!out && out.length <= original * (1 - MIN_FILE_SAVING);
    const final = smaller ? out : bytes;
    return {
      blob: typeof Blob !== "undefined" ? new Blob([final], { type: "application/pdf" }) : null,
      bytes: final, originalSize: original, newSize: final.length, changed: smaller, level,
      images: images || { found: 0, shrunk: 0 },
      note: note
    };
  }

  /**
   * @param input  File, Blob, ArrayBuffer or Uint8Array
   * @param level  'off' | 'light' | 'balanced' | 'strong'
   * @param opts   { onProgress({ done, total }), engine }   (engine is only for testing)
   */
  async function compress(input, level, opts) {
    opts = opts || {};
    const bytes = await toBytes(input);
    level = Object.prototype.hasOwnProperty.call(LEVELS, level) ? level : "balanced";
    if (latin1(bytes, 0, 5) !== "%PDF-") throw new Error("This is not a PDF file.");
    if (level === "off") return result(bytes, null, level, "Compression is off.");
    if (bytes.length > MAX_FILE_BYTES) return result(bytes, null, level, "This PDF is very large, so it was kept as it is.");

    try {
      const r = await recompress(bytes, LEVELS[level], opts);
      const res = result(bytes, r.bytes, level, "", { found: r.found, shrunk: r.shrunk });
      res.note = res.changed
        ? "Shrank " + r.shrunk + " of " + r.found + " picture" + (r.found === 1 ? "" : "s") + ". Text is unchanged."
        : "It is already small, so it was kept as it is.";
      return res;
    } catch (err) {
      const friendly = err instanceof Skip && err.message && /[a-z] [a-z]/i.test(err.message) ? err.message : "Could not compress this PDF, so it was kept as it is.";
      return result(bytes, null, level, friendly);
    }
  }

  return { compress, LEVELS: Object.keys(LEVELS) };
});
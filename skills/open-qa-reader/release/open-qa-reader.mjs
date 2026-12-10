var __require = /* @__PURE__ */ ((x2) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x2, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x2)(function(x2) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x2 + '" is not supported');
});

// ../../node_modules/fflate/esm/browser.js
var u8 = Uint8Array;
var u16 = Uint16Array;
var i32 = Int32Array;
var fleb = new u8([
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  2,
  3,
  3,
  3,
  3,
  4,
  4,
  4,
  4,
  5,
  5,
  5,
  5,
  0,
  /* unused */
  0,
  0,
  /* impossible */
  0
]);
var fdeb = new u8([
  0,
  0,
  0,
  0,
  1,
  1,
  2,
  2,
  3,
  3,
  4,
  4,
  5,
  5,
  6,
  6,
  7,
  7,
  8,
  8,
  9,
  9,
  10,
  10,
  11,
  11,
  12,
  12,
  13,
  13,
  /* unused */
  0,
  0
]);
var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
var freb = function(eb, start) {
  var b = new u16(31);
  for (var i2 = 0; i2 < 31; ++i2) {
    b[i2] = start += 1 << eb[i2 - 1];
  }
  var r = new i32(b[30]);
  for (var i2 = 1; i2 < 30; ++i2) {
    for (var j = b[i2]; j < b[i2 + 1]; ++j) {
      r[j] = j - b[i2] << 5 | i2;
    }
  }
  return { b, r };
};
var _a = freb(fleb, 2);
var fl = _a.b;
var revfl = _a.r;
fl[28] = 258, revfl[258] = 28;
var _b = freb(fdeb, 0);
var fd = _b.b;
var revfd = _b.r;
var rev = new u16(32768);
for (i = 0; i < 32768; ++i) {
  x = (i & 43690) >> 1 | (i & 21845) << 1;
  x = (x & 52428) >> 2 | (x & 13107) << 2;
  x = (x & 61680) >> 4 | (x & 3855) << 4;
  rev[i] = ((x & 65280) >> 8 | (x & 255) << 8) >> 1;
}
var x;
var i;
var hMap = (function(cd, mb, r) {
  var s = cd.length;
  var i2 = 0;
  var l = new u16(mb);
  for (; i2 < s; ++i2) {
    if (cd[i2])
      ++l[cd[i2] - 1];
  }
  var le2 = new u16(mb);
  for (i2 = 1; i2 < mb; ++i2) {
    le2[i2] = le2[i2 - 1] + l[i2 - 1] << 1;
  }
  var co;
  if (r) {
    co = new u16(1 << mb);
    var rvb = 15 - mb;
    for (i2 = 0; i2 < s; ++i2) {
      if (cd[i2]) {
        var sv = i2 << 4 | cd[i2];
        var r_1 = mb - cd[i2];
        var v = le2[cd[i2] - 1]++ << r_1;
        for (var m = v | (1 << r_1) - 1; v <= m; ++v) {
          co[rev[v] >> rvb] = sv;
        }
      }
    }
  } else {
    co = new u16(s);
    for (i2 = 0; i2 < s; ++i2) {
      if (cd[i2]) {
        co[i2] = rev[le2[cd[i2] - 1]++] >> 15 - cd[i2];
      }
    }
  }
  return co;
});
var flt = new u8(288);
for (i = 0; i < 144; ++i)
  flt[i] = 8;
var i;
for (i = 144; i < 256; ++i)
  flt[i] = 9;
var i;
for (i = 256; i < 280; ++i)
  flt[i] = 7;
var i;
for (i = 280; i < 288; ++i)
  flt[i] = 8;
var i;
var fdt = new u8(32);
for (i = 0; i < 32; ++i)
  fdt[i] = 5;
var i;
var flrm = /* @__PURE__ */ hMap(flt, 9, 1);
var fdrm = /* @__PURE__ */ hMap(fdt, 5, 1);
var max = function(a) {
  var m = a[0];
  for (var i2 = 1; i2 < a.length; ++i2) {
    if (a[i2] > m)
      m = a[i2];
  }
  return m;
};
var bits = function(d, p, m) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8) >> (p & 7) & m;
};
var bits16 = function(d, p) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8 | d[o + 2] << 16) >> (p & 7);
};
var shft = function(p) {
  return (p + 7) / 8 | 0;
};
var slc = function(v, s, e) {
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  return new u8(v.subarray(s, e));
};
var ec = [
  "unexpected EOF",
  "invalid block type",
  "invalid length/literal",
  "invalid distance",
  "stream finished",
  "no stream handler",
  ,
  // determined by compression function
  "no callback",
  "invalid UTF-8 data",
  "invalid extra field",
  "date not in range 1980-2099",
  "filename too long",
  "stream finishing",
  "invalid zip data",
  // determined by unknown compression method
  "comment too long"
];
var err = function(ind, msg, nt2) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt2)
    throw e;
  return e;
};
var inflt = function(dat, st2, buf, dict) {
  var sl = dat.length, dl = dict ? dict.length : 0, tbts = sl * 8;
  var noBuf = !buf, fst = st2.i;
  var resize = noBuf || fst != 2;
  var final = st2.f || 0, pos = st2.p || 0, bt2 = st2.b || 0, lm = st2.l, dm = st2.d, lbt = st2.m, dbt = st2.n;
  if (!sl || final && !lm)
    return noBuf ? new u8(0) : buf.subarray(0, st2.b || 0);
  if (noBuf)
    buf = new u8(sl * 3);
  var cbuf = function(l2) {
    var bl = buf.length;
    if (l2 > bl) {
      var nbuf = new u8(Math.max(bl * 2, l2));
      nbuf.set(buf);
      buf = nbuf;
    }
  };
  do {
    if (!lm) {
      final = bits(dat, pos, 1);
      var type = bits(dat, pos + 1, 3);
      pos += 3;
      if (!type) {
        var s = shft(pos) + 4, l = dat[s - 4] | dat[s - 3] << 8, t = s + l;
        if (t > sl) {
          if (fst)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt2 + l);
        buf.set(dat.subarray(s, Math.min(t, s + buf.length - bt2)), bt2);
        st2.b = bt2 += l, st2.p = pos = t * 8, st2.f = final;
        continue;
      } else if (type == 1)
        lm = flrm, dm = fdrm, lbt = 9, dbt = 5;
      else if (type == 2) {
        var hLit = bits(dat, pos, 31) + 257, hcLen = bits(dat, pos + 10, 15) + 4;
        var tl = hLit + bits(dat, pos + 5, 31) + 1;
        pos += 14;
        var ldt = new u8(tl);
        var clt = new u8(19);
        for (var i2 = 0; i2 < hcLen; ++i2) {
          clt[clim[i2]] = bits(dat, pos + i2 * 3, 7);
        }
        pos += hcLen * 3;
        var clb = max(clt), clbmsk = (1 << clb) - 1;
        var clm = hMap(clt, clb, 1);
        for (var i2 = 0; i2 < tl; ) {
          var r = clm[bits(dat, pos, clbmsk)];
          pos += r & 15;
          var s = r >> 4;
          if (s < 16) {
            ldt[i2++] = s;
          } else {
            var c = 0, n = 0;
            if (s == 16)
              n = 3 + bits(dat, pos, 3), pos += 2, c = ldt[i2 - 1];
            else if (s == 17)
              n = 3 + bits(dat, pos, 7), pos += 3;
            else if (s == 18)
              n = 11 + bits(dat, pos, 127), pos += 7;
            while (n--)
              ldt[i2++] = c;
          }
        }
        var lt2 = ldt.subarray(0, hLit), dt = ldt.subarray(hLit);
        lbt = max(lt2);
        dbt = max(dt);
        lm = hMap(lt2, lbt, 1);
        dm = hMap(dt, dbt, 1);
      } else
        err(1);
      if (pos > tbts) {
        if (fst)
          err(0);
        break;
      }
    }
    if (resize)
      cbuf(bt2 + 131072);
    var lms = (1 << lbt) - 1, dms = (1 << dbt) - 1;
    var lpos = pos;
    for (; ; lpos = pos) {
      var c = lm[bits16(dat, pos) & lms], sym = c >> 4;
      pos += c & 15;
      if (pos > tbts) {
        if (fst)
          err(0);
        break;
      }
      if (!c)
        err(2);
      if (sym < 256)
        buf[bt2++] = sym;
      else if (sym == 256) {
        lpos = pos, lm = null;
        break;
      } else {
        var add = sym - 254;
        if (sym > 264) {
          var i2 = sym - 257, b = fleb[i2];
          add = bits(dat, pos, (1 << b) - 1) + fl[i2];
          pos += b;
        }
        var d = dm[bits16(dat, pos) & dms], dsym = d >> 4;
        if (!d)
          err(3);
        pos += d & 15;
        var dt = fd[dsym];
        if (dsym > 3) {
          var b = fdeb[dsym];
          dt += bits16(dat, pos) & (1 << b) - 1, pos += b;
        }
        if (pos > tbts) {
          if (fst)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt2 + 131072);
        var end = bt2 + add;
        if (bt2 < dt) {
          var shift = dl - dt, dend = Math.min(dt, end);
          if (shift + bt2 < 0)
            err(3);
          for (; bt2 < dend; ++bt2)
            buf[bt2] = dict[shift + bt2];
        }
        for (; bt2 < end; ++bt2)
          buf[bt2] = buf[bt2 - dt];
      }
    }
    st2.l = lm, st2.p = lpos, st2.b = bt2, st2.f = final;
    if (lm)
      final = 1, st2.m = lbt, st2.d = dm, st2.n = dbt;
  } while (!final && (resize || bt2 < buf.length));
  return bt2 != buf.length && noBuf ? slc(buf, 0, bt2) : buf.subarray(0, bt2);
};
var et = /* @__PURE__ */ new u8(0);
var b2 = function(d, b) {
  return d[b] | d[b + 1] << 8;
};
var b4 = function(d, b) {
  return (d[b] | d[b + 1] << 8 | d[b + 2] << 16 | d[b + 3] << 24) >>> 0;
};
var b8 = function(d, b) {
  return b4(d, b) + b4(d, b + 4) * 4294967296;
};
function inflateSync(data, opts) {
  return inflt(data, { i: 2 }, opts && opts.out, opts && opts.dictionary);
}
var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder();
var tds = 0;
try {
  td.decode(et, { stream: true });
  tds = 1;
} catch (e) {
}
var dutf8 = function(d) {
  for (var r = "", i2 = 0; ; ) {
    var c = d[i2++];
    var eb = (c > 127) + (c > 223) + (c > 239);
    if (i2 + eb > d.length)
      return { s: r, r: slc(d, i2 - 1) };
    if (!eb)
      r += String.fromCharCode(c);
    else if (eb == 3) {
      c = ((c & 15) << 18 | (d[i2++] & 63) << 12 | (d[i2++] & 63) << 6 | d[i2++] & 63) - 65536, r += String.fromCharCode(55296 | c >> 10, 56320 | c & 1023);
    } else if (eb & 1)
      r += String.fromCharCode((c & 31) << 6 | d[i2++] & 63);
    else
      r += String.fromCharCode((c & 15) << 12 | (d[i2++] & 63) << 6 | d[i2++] & 63);
  }
};
function strFromU8(dat, latin1) {
  if (latin1) {
    var r = "";
    for (var i2 = 0; i2 < dat.length; i2 += 16384)
      r += String.fromCharCode.apply(null, dat.subarray(i2, i2 + 16384));
    return r;
  } else if (td) {
    return td.decode(dat);
  } else {
    var _a2 = dutf8(dat), s = _a2.s, r = _a2.r;
    if (r.length)
      err(8);
    return s;
  }
}
var slzh = function(d, b) {
  return b + 30 + b2(d, b + 26) + b2(d, b + 28);
};
var dzs = function(d, u, c) {
  return u ? strFromU8(d) : c ? c(d) : strFromU8(d, true);
};
var rzd = function(e) {
  return new Date((e >> 25) + 1980, (e >> 21 & 15) - 1, e >> 16 & 31, e >> 11 & 31, e >> 5 & 63, (e & 31) << 1);
};
var zh = function(d, b, c) {
  var fnl = b2(d, b + 28), efl = b2(d, b + 30), fn2 = dzs(d.subarray(b + 46, b + 46 + fnl), b2(d, b + 8) & 2048, c), es = b + 46 + fnl;
  var _a2 = z64hs(d, es, efl, b4(d, b + 20), b4(d, b + 24), b4(d, b + 42)), sc = _a2[0], su = _a2[1], off = _a2[2];
  return [b2(d, b + 10), rzd(b4(d, b + 12)), sc, su, fn2, es + efl + b2(d, b + 32), b4(d, b + 38), off];
};
var z64hs = function(d, b, l, sc, su, off) {
  var nsc = sc == 4294967295, nsu = su == 4294967295, noff = off == 4294967295, e = b + l;
  var nf = nsc + nsu + noff;
  if (nf) {
    for (; b + 4 < e; b += 4 + b2(d, b + 2)) {
      if (b2(d, b) == 1) {
        return [
          nsc ? b8(d, b + 4 + 8 * nsu) : sc,
          nsu ? b8(d, b + 4) : su,
          noff ? b8(d, b + 4 + 8 * (nsu + nsc)) : off,
          1
        ];
      }
    }
  }
  return [sc, su, off, 0];
};
function unzipSync(data, opts) {
  var files = /* @__PURE__ */ Object.create(null);
  var l = data.length;
  var e = l - 22;
  for (; b4(data, e) != 101010256; --e) {
    if (e < 0 || l - e > 65558)
      err(13);
  }
  ;
  var c = b2(data, e + 8);
  var o = b4(data, e + 16);
  if (b4(data, e - 20) == 117853008) {
    var ze = b8(data, e - 12);
    if (b4(data, ze) == 101075792) {
      c = b4(data, ze + 32);
      o = b8(data, ze + 48);
    }
  }
  if (!c)
    return files;
  var fltr = opts && opts.filter;
  var fnd = opts && opts.filenameDecoder;
  for (var i2 = 0; i2 < c; ++i2) {
    var _a2 = zh(data, o, fnd), c_1 = _a2[0], mtm = _a2[1], sc = _a2[2], su = _a2[3], fn2 = _a2[4], no = _a2[5], ea = _a2[6], off = _a2[7], b = slzh(data, off);
    o = no;
    if (o > l || b + sc > l || c_1 == 8 && su > sc * 1032)
      err(13);
    if (!fltr || fltr({
      name: fn2,
      compression: c_1,
      mtime: mtm,
      attrs: ea,
      size: sc,
      originalSize: su
    })) {
      if (!c_1)
        files[fn2] = slc(data, b, b + sc);
      else if (c_1 == 8)
        files[fn2] = inflateSync(data.subarray(b, b + sc), { out: new u8(su) });
      else
        err(14, "unknown compression type " + c_1);
    }
  }
  return files;
}

// ../passage-qa/vendor/ort-wasm.mjs
var ortWasmThreaded = (() => {
  var _scriptName = import.meta.url;
  return (async function(moduleArg = {}) {
    var moduleRtn;
    var f = moduleArg, aa, ba, ca = new Promise((a, b) => {
      aa = a;
      ba = b;
    }), da = "object" == typeof window, k = "undefined" != typeof WorkerGlobalScope, l = "object" == typeof process && "object" == typeof process.versions && "string" == typeof process.versions.node && "renderer" != process.type, m = k && self.name?.startsWith("em-pthread");
    if (l) {
      const { createRequire: a } = await import("node:module");
      var require2 = a(import.meta.url), n = require2("worker_threads");
      global.Worker = n.Worker;
      m = (k = !n.jb) && "em-pthread" == n.workerData;
    }
    f.mountExternalData = (a, b) => {
      a.startsWith("./") && (a = a.substring(2));
      (f.Sa || (f.Sa = /* @__PURE__ */ new Map())).set(a, b);
    };
    f.unmountExternalData = () => {
      delete f.Sa;
    };
    var SharedArrayBuffer2 = globalThis.SharedArrayBuffer ?? new WebAssembly.Memory({ initial: 0, maximum: 0, lb: true }).buffer.constructor, ea = Object.assign({}, f), fa = "./this.program", q2 = (a, b) => {
      throw b;
    }, r = "", ha, t;
    if (l) {
      var fs = require2("fs"), ia = require2("path");
      import.meta.url.startsWith("data:") || (r = ia.dirname(require2("url").fileURLToPath(import.meta.url)) + "/");
      t = (a) => {
        a = u(a) ? new URL(a) : a;
        return fs.readFileSync(a);
      };
      ha = async (a) => {
        a = u(a) ? new URL(a) : a;
        return fs.readFileSync(a, void 0);
      };
      !f.thisProgram && 1 < process.argv.length && (fa = process.argv[1].replace(/\\/g, "/"));
      process.argv.slice(2);
      q2 = (a, b) => {
        process.exitCode = a;
        throw b;
      };
    } else if (da || k) k ? r = self.location.href : "undefined" != typeof document && document.currentScript && (r = document.currentScript.src), _scriptName && (r = _scriptName), r.startsWith("blob:") ? r = "" : r = r.slice(0, r.replace(/[?#].*/, "").lastIndexOf("/") + 1), l || (k && (t = (a) => {
      var b = new XMLHttpRequest();
      b.open("GET", a, false);
      b.responseType = "arraybuffer";
      b.send(null);
      return new Uint8Array(b.response);
    }), ha = async (a) => {
      if (u(a)) return new Promise((c, d) => {
        var e = new XMLHttpRequest();
        e.open("GET", a, true);
        e.responseType = "arraybuffer";
        e.onload = () => {
          200 == e.status || 0 == e.status && e.response ? c(e.response) : d(e.status);
        };
        e.onerror = d;
        e.send(null);
      });
      var b = await fetch(a, { credentials: "same-origin" });
      if (b.ok) return b.arrayBuffer();
      throw Error(b.status + " : " + b.url);
    });
    var ja = console.log.bind(console), ka = console.error.bind(console);
    l && (ja = (...a) => fs.writeSync(1, a.join(" ") + "\n"), ka = (...a) => fs.writeSync(2, a.join(" ") + "\n"));
    var la = ja, w = ka;
    Object.assign(f, ea);
    ea = null;
    var x2 = f.wasmBinary, y, ma, z = false, A2, B, na, oa, pa, qa, ra, C2, sa, u = (a) => a.startsWith("file://");
    function D() {
      y.buffer != B.buffer && E2();
      return B;
    }
    function F2() {
      y.buffer != B.buffer && E2();
      return na;
    }
    function ta() {
      y.buffer != B.buffer && E2();
      return oa;
    }
    function G() {
      y.buffer != B.buffer && E2();
      return pa;
    }
    function H() {
      y.buffer != B.buffer && E2();
      return qa;
    }
    function va() {
      y.buffer != B.buffer && E2();
      return ra;
    }
    function I2() {
      y.buffer != B.buffer && E2();
      return sa;
    }
    if (m) {
      let a = function(b) {
        try {
          var c = b.data, d = c.Ra;
          if ("load" === d) {
            let e = [];
            self.onmessage = (g) => e.push(g);
            self.startWorker = () => {
              postMessage({ Ra: "loaded" });
              for (let g of e) a(g);
              self.onmessage = a;
            };
            for (const g of c.Za) if (!f[g] || f[g].proxy) f[g] = (...h) => {
              postMessage({ Ra: "callHandler", Ya: g, args: h });
            }, "print" == g && (la = f[g]), "printErr" == g && (w = f[g]);
            y = c.gb;
            E2();
            wa(c.hb);
          } else if ("run" === d) {
            za(c.Qa);
            Aa(c.Qa, 0, 0, 1, 0, 0);
            Ba();
            Ca(c.Qa);
            ya ||= true;
            try {
              Da(c.bb, c.Va);
            } catch (e) {
              if ("unwind" != e) throw e;
            }
          } else "setimmediate" !== c.target && ("checkMailbox" === d ? ya && K2() : d && (w(`worker: received unknown command ${d}`), w(c)));
        } catch (e) {
          throw Ea(), e;
        }
      };
      var wa;
      if (l) {
        var xa = n.parentPort;
        xa.on("message", (b) => onmessage({ data: b }));
        Object.assign(globalThis, { self: global, postMessage: (b) => xa.postMessage(b) });
      }
      var ya = false;
      w = function(...b) {
        b = b.join(" ");
        l ? fs.writeSync(2, b + "\n") : console.error(b);
      };
      self.alert = function(...b) {
        postMessage({ Ra: "alert", text: b.join(" "), eb: J2() });
      };
      self.onunhandledrejection = (b) => {
        throw b.reason || b;
      };
      self.onmessage = a;
    }
    function E2() {
      var a = y.buffer;
      f.HEAP8 = B = new Int8Array(a);
      f.HEAP16 = oa = new Int16Array(a);
      f.HEAPU8 = na = new Uint8Array(a);
      f.HEAPU16 = new Uint16Array(a);
      f.HEAP32 = pa = new Int32Array(a);
      f.HEAPU32 = qa = new Uint32Array(a);
      f.HEAPF32 = ra = new Float32Array(a);
      f.HEAPF64 = sa = new Float64Array(a);
      f.HEAP64 = C2 = new BigInt64Array(a);
      f.HEAPU64 = new BigUint64Array(a);
    }
    m || (y = new WebAssembly.Memory({ initial: 256, maximum: 65536, shared: true }), E2());
    function Fa() {
      m ? startWorker(f) : L.$();
    }
    var M = 0, N2 = null;
    function Ga() {
      M--;
      if (0 == M && N2) {
        var a = N2;
        N2 = null;
        a();
      }
    }
    function O(a) {
      a = "Aborted(" + a + ")";
      w(a);
      z = true;
      a = new WebAssembly.RuntimeError(a + ". Build with -sASSERTIONS for more info.");
      ba(a);
      throw a;
    }
    var Ha;
    async function Ia(a) {
      if (!x2) try {
        var b = await ha(a);
        return new Uint8Array(b);
      } catch {
      }
      if (a == Ha && x2) a = new Uint8Array(x2);
      else if (t) a = t(a);
      else throw "both async and sync fetching of the wasm failed";
      return a;
    }
    async function Ja(a, b) {
      try {
        var c = await Ia(a);
        return await WebAssembly.instantiate(c, b);
      } catch (d) {
        w(`failed to asynchronously prepare wasm: ${d}`), O(d);
      }
    }
    async function Ka(a) {
      var b = Ha;
      if (!x2 && "function" == typeof WebAssembly.instantiateStreaming && !u(b) && !l) try {
        var c = fetch(b, { credentials: "same-origin" });
        return await WebAssembly.instantiateStreaming(c, a);
      } catch (d) {
        w(`wasm streaming compile failed: ${d}`), w("falling back to ArrayBuffer instantiation");
      }
      return Ja(b, a);
    }
    function La() {
      Ma = { j: Na, b: Oa, E: Pa, f: Qa, U: Ra, A: Sa, C: Ta, V: Ua, S: Va, L: Wa, R: Xa, n: Ya, B: Za, y: $a, T: ab, z: bb, _: cb, O: db, w: eb, F: fb, t: gb, i: hb, N: Ca, X: ib, I: jb, J: kb, K: lb, G: mb, H: nb, u: ob, q: pb, Z: qb, o: rb, k: sb, Y: tb, d: ub, W: vb, x: wb, c: xb, e: yb, h: zb, v: Ab, s: Bb, r: Cb, P: Db, Q: Eb, D: Fb, g: Gb, m: Hb, M: Ib, l: Jb, a: y, p: Kb };
      return { a: Ma };
    }
    var Mb = { 802156: (a, b, c, d, e) => {
      if ("undefined" == typeof f || !f.Sa) return 1;
      a = Lb(Number(a >>> 0));
      a.startsWith("./") && (a = a.substring(2));
      a = f.Sa.get(a);
      if (!a) return 2;
      b = Number(b >>> 0);
      c = Number(c >>> 0);
      d = Number(d >>> 0);
      if (b + c > a.byteLength) return 3;
      try {
        const g = a.subarray(b, b + c);
        switch (e) {
          case 0:
            F2().set(g, d >>> 0);
            break;
          case 1:
            f.ib ? f.ib(d, g) : f.kb(d, g);
            break;
          default:
            return 4;
        }
        return 0;
      } catch {
        return 4;
      }
    }, 802980: () => "undefined" !== typeof wasmOffsetConverter };
    function Na() {
      return "undefined" !== typeof wasmOffsetConverter;
    }
    class Nb {
      name = "ExitStatus";
      constructor(a) {
        this.message = `Program terminated with exit(${a})`;
        this.status = a;
      }
    }
    var Ob = (a) => {
      a.terminate();
      a.onmessage = () => {
      };
    }, Pb = [], Sb = (a) => {
      0 == Q.length && (Qb(), Rb(Q[0]));
      var b = Q.pop();
      if (!b) return 6;
      R2.push(b);
      S[a.Qa] = b;
      b.Qa = a.Qa;
      var c = { Ra: "run", bb: a.ab, Va: a.Va, Qa: a.Qa };
      l && b.unref();
      b.postMessage(c, a.Xa);
      return 0;
    }, T2 = 0, V = (a, b, ...c) => {
      for (var d = 2 * c.length, e = Tb(), g = Ub(8 * d), h = g >>> 3, p = 0; p < c.length; p++) {
        var v = c[p];
        "bigint" == typeof v ? (C2[h + 2 * p] = 1n, C2[h + 2 * p + 1] = v) : (C2[h + 2 * p] = 0n, I2()[h + 2 * p + 1 >>> 0] = v);
      }
      a = Vb(a, 0, d, g, b);
      U2(e);
      return a;
    };
    function Kb(a) {
      if (m) return V(0, 1, a);
      A2 = a;
      if (!(0 < T2)) {
        for (var b of R2) Ob(b);
        for (b of Q) Ob(b);
        Q = [];
        R2 = [];
        S = {};
        z = true;
      }
      q2(a, new Nb(a));
    }
    function Wb(a) {
      if (m) return V(1, 0, a);
      Fb(a);
    }
    var Fb = (a) => {
      A2 = a;
      if (m) throw Wb(a), "unwind";
      Kb(a);
    }, Q = [], R2 = [], Xb = [], S = {};
    function Yb() {
      for (var a = f.numThreads - 1; a--; ) Qb();
      Pb.unshift(() => {
        M++;
        Zb(() => Ga());
      });
    }
    var ac = (a) => {
      var b = a.Qa;
      delete S[b];
      Q.push(a);
      R2.splice(R2.indexOf(a), 1);
      a.Qa = 0;
      $b(b);
    };
    function Ba() {
      Xb.forEach((a) => a());
    }
    var Rb = (a) => new Promise((b) => {
      a.onmessage = (g) => {
        g = g.data;
        var h = g.Ra;
        if (g.Ta && g.Ta != J2()) {
          var p = S[g.Ta];
          p ? p.postMessage(g, g.Xa) : w(`Internal error! Worker sent a message "${h}" to target pthread ${g.Ta}, but that thread no longer exists!`);
        } else if ("checkMailbox" === h) K2();
        else if ("spawnThread" === h) Sb(g);
        else if ("cleanupThread" === h) ac(S[g.cb]);
        else if ("loaded" === h) a.loaded = true, l && !a.Qa && a.unref(), b(a);
        else if ("alert" === h) alert(`Thread ${g.eb}: ${g.text}`);
        else if ("setimmediate" === g.target) a.postMessage(g);
        else if ("callHandler" === h) f[g.Ya](...g.args);
        else h && w(`worker sent an unknown command ${h}`);
      };
      a.onerror = (g) => {
        w(`${"worker sent an error!"} ${g.filename}:${g.lineno}: ${g.message}`);
        throw g;
      };
      l && (a.on("message", (g) => a.onmessage({ data: g })), a.on("error", (g) => a.onerror(g)));
      var c = [], d = [], e;
      for (e of d) f.propertyIsEnumerable(e) && c.push(e);
      a.postMessage({ Ra: "load", Za: c, gb: y, hb: ma });
    });
    function Zb(a) {
      m ? a() : Promise.all(Q.map(Rb)).then(a);
    }
    function Qb() {
      var a = new Worker(new URL(import.meta.url), { type: "module", workerData: "em-pthread", name: "em-pthread" });
      Q.push(a);
    }
    var za = (a) => {
      E2();
      var b = H()[a + 52 >>> 2 >>> 0];
      a = H()[a + 56 >>> 2 >>> 0];
      bc(b, b - a);
      U2(b);
    }, W2 = [], cc, Da = (a, b) => {
      T2 = 0;
      var c = W2[a];
      c || (a >= W2.length && (W2.length = a + 1), W2[a] = c = cc.get(a));
      a = c(b);
      0 < T2 ? A2 = a : dc(a);
    };
    class ec2 {
      constructor(a) {
        this.Ua = a - 24;
      }
    }
    var fc = 0, gc = 0;
    function Oa(a, b, c) {
      a >>>= 0;
      var d = new ec2(a);
      b >>>= 0;
      c >>>= 0;
      H()[d.Ua + 16 >>> 2 >>> 0] = 0;
      H()[d.Ua + 4 >>> 2 >>> 0] = b;
      H()[d.Ua + 8 >>> 2 >>> 0] = c;
      fc = a;
      gc++;
      throw fc;
    }
    function hc(a, b, c, d) {
      return m ? V(2, 1, a, b, c, d) : Pa(a, b, c, d);
    }
    function Pa(a, b, c, d) {
      a >>>= 0;
      b >>>= 0;
      c >>>= 0;
      d >>>= 0;
      if ("undefined" == typeof SharedArrayBuffer2) return 6;
      var e = [];
      if (m && 0 === e.length) return hc(a, b, c, d);
      a = { ab: c, Qa: a, Va: d, Xa: e };
      return m ? (a.Ra = "spawnThread", postMessage(a, e), 0) : Sb(a);
    }
    var ic = "undefined" != typeof TextDecoder ? new TextDecoder() : void 0, jc = (a, b = 0, c = NaN) => {
      b >>>= 0;
      var d = b + c;
      for (c = b; a[c] && !(c >= d); ) ++c;
      if (16 < c - b && a.buffer && ic) return ic.decode(a.buffer instanceof ArrayBuffer ? a.subarray(b, c) : a.slice(b, c));
      for (d = ""; b < c; ) {
        var e = a[b++];
        if (e & 128) {
          var g = a[b++] & 63;
          if (192 == (e & 224)) d += String.fromCharCode((e & 31) << 6 | g);
          else {
            var h = a[b++] & 63;
            e = 224 == (e & 240) ? (e & 15) << 12 | g << 6 | h : (e & 7) << 18 | g << 12 | h << 6 | a[b++] & 63;
            65536 > e ? d += String.fromCharCode(e) : (e -= 65536, d += String.fromCharCode(55296 | e >> 10, 56320 | e & 1023));
          }
        } else d += String.fromCharCode(e);
      }
      return d;
    }, Lb = (a, b) => (a >>>= 0) ? jc(F2(), a, b) : "";
    function Qa(a, b, c) {
      return m ? V(3, 1, a, b, c) : 0;
    }
    function Ra(a, b) {
      if (m) return V(4, 1, a, b);
    }
    var X2 = (a, b, c) => {
      var d = F2();
      b >>>= 0;
      if (0 < c) {
        var e = b;
        c = b + c - 1;
        for (var g = 0; g < a.length; ++g) {
          var h = a.charCodeAt(g);
          if (55296 <= h && 57343 >= h) {
            var p = a.charCodeAt(++g);
            h = 65536 + ((h & 1023) << 10) | p & 1023;
          }
          if (127 >= h) {
            if (b >= c) break;
            d[b++ >>> 0] = h;
          } else {
            if (2047 >= h) {
              if (b + 1 >= c) break;
              d[b++ >>> 0] = 192 | h >> 6;
            } else {
              if (65535 >= h) {
                if (b + 2 >= c) break;
                d[b++ >>> 0] = 224 | h >> 12;
              } else {
                if (b + 3 >= c) break;
                d[b++ >>> 0] = 240 | h >> 18;
                d[b++ >>> 0] = 128 | h >> 12 & 63;
              }
              d[b++ >>> 0] = 128 | h >> 6 & 63;
            }
            d[b++ >>> 0] = 128 | h & 63;
          }
        }
        d[b >>> 0] = 0;
        a = b - e;
      } else a = 0;
      return a;
    };
    function Sa(a, b) {
      if (m) return V(5, 1, a, b);
    }
    function Ta(a, b, c) {
      if (m) return V(6, 1, a, b, c);
    }
    function Ua(a, b, c) {
      return m ? V(7, 1, a, b, c) : 0;
    }
    function Va(a, b) {
      if (m) return V(8, 1, a, b);
    }
    function Wa(a, b, c) {
      if (m) return V(9, 1, a, b, c);
    }
    function Xa(a, b, c, d) {
      if (m) return V(10, 1, a, b, c, d);
    }
    function Ya(a, b, c, d) {
      if (m) return V(11, 1, a, b, c, d);
    }
    function Za(a, b, c, d) {
      if (m) return V(12, 1, a, b, c, d);
    }
    function $a(a) {
      if (m) return V(13, 1, a);
    }
    function ab(a, b) {
      if (m) return V(14, 1, a, b);
    }
    function bb(a, b, c) {
      if (m) return V(15, 1, a, b, c);
    }
    var cb = () => O("");
    function db(a) {
      Aa(a >>> 0, !k, 1, !da, 131072, false);
      Ba();
    }
    var kc = (a) => {
      if (!z) try {
        if (a(), !(0 < T2)) try {
          m ? dc(A2) : Fb(A2);
        } catch (b) {
          b instanceof Nb || "unwind" == b || q2(1, b);
        }
      } catch (b) {
        b instanceof Nb || "unwind" == b || q2(1, b);
      }
    };
    function Ca(a) {
      a >>>= 0;
      "function" === typeof Atomics.fb && (Atomics.fb(G(), a >>> 2, a).value.then(K2), a += 128, Atomics.store(G(), a >>> 2, 1));
    }
    var K2 = () => {
      var a = J2();
      a && (Ca(a), kc(lc));
    };
    function eb(a, b) {
      a >>>= 0;
      a == b >>> 0 ? setTimeout(K2) : m ? postMessage({ Ta: a, Ra: "checkMailbox" }) : (a = S[a]) && a.postMessage({ Ra: "checkMailbox" });
    }
    var mc = [];
    function fb(a, b, c, d, e) {
      b >>>= 0;
      d /= 2;
      mc.length = d;
      c = e >>> 0 >>> 3;
      for (e = 0; e < d; e++) mc[e] = C2[c + 2 * e] ? C2[c + 2 * e + 1] : I2()[c + 2 * e + 1 >>> 0];
      return (b ? Mb[b] : nc[a])(...mc);
    }
    var gb = () => {
      T2 = 0;
    };
    function hb(a) {
      a >>>= 0;
      m ? postMessage({ Ra: "cleanupThread", cb: a }) : ac(S[a]);
    }
    function ib(a) {
      l && S[a >>> 0].ref();
    }
    function jb(a, b) {
      a = -9007199254740992 > a || 9007199254740992 < a ? NaN : Number(a);
      b >>>= 0;
      a = new Date(1e3 * a);
      G()[b >>> 2 >>> 0] = a.getUTCSeconds();
      G()[b + 4 >>> 2 >>> 0] = a.getUTCMinutes();
      G()[b + 8 >>> 2 >>> 0] = a.getUTCHours();
      G()[b + 12 >>> 2 >>> 0] = a.getUTCDate();
      G()[b + 16 >>> 2 >>> 0] = a.getUTCMonth();
      G()[b + 20 >>> 2 >>> 0] = a.getUTCFullYear() - 1900;
      G()[b + 24 >>> 2 >>> 0] = a.getUTCDay();
      a = (a.getTime() - Date.UTC(a.getUTCFullYear(), 0, 1, 0, 0, 0, 0)) / 864e5 | 0;
      G()[b + 28 >>> 2 >>> 0] = a;
    }
    var oc = (a) => 0 === a % 4 && (0 !== a % 100 || 0 === a % 400), pc = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335], qc = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    function kb(a, b) {
      a = -9007199254740992 > a || 9007199254740992 < a ? NaN : Number(a);
      b >>>= 0;
      a = new Date(1e3 * a);
      G()[b >>> 2 >>> 0] = a.getSeconds();
      G()[b + 4 >>> 2 >>> 0] = a.getMinutes();
      G()[b + 8 >>> 2 >>> 0] = a.getHours();
      G()[b + 12 >>> 2 >>> 0] = a.getDate();
      G()[b + 16 >>> 2 >>> 0] = a.getMonth();
      G()[b + 20 >>> 2 >>> 0] = a.getFullYear() - 1900;
      G()[b + 24 >>> 2 >>> 0] = a.getDay();
      var c = (oc(a.getFullYear()) ? pc : qc)[a.getMonth()] + a.getDate() - 1 | 0;
      G()[b + 28 >>> 2 >>> 0] = c;
      G()[b + 36 >>> 2 >>> 0] = -(60 * a.getTimezoneOffset());
      c = new Date(a.getFullYear(), 6, 1).getTimezoneOffset();
      var d = new Date(a.getFullYear(), 0, 1).getTimezoneOffset();
      a = (c != d && a.getTimezoneOffset() == Math.min(d, c)) | 0;
      G()[b + 32 >>> 2 >>> 0] = a;
    }
    function lb(a) {
      a >>>= 0;
      var b = new Date(G()[a + 20 >>> 2 >>> 0] + 1900, G()[a + 16 >>> 2 >>> 0], G()[a + 12 >>> 2 >>> 0], G()[a + 8 >>> 2 >>> 0], G()[a + 4 >>> 2 >>> 0], G()[a >>> 2 >>> 0], 0), c = G()[a + 32 >>> 2 >>> 0], d = b.getTimezoneOffset(), e = new Date(b.getFullYear(), 6, 1).getTimezoneOffset(), g = new Date(b.getFullYear(), 0, 1).getTimezoneOffset(), h = Math.min(g, e);
      0 > c ? G()[a + 32 >>> 2 >>> 0] = Number(e != g && h == d) : 0 < c != (h == d) && (e = Math.max(g, e), b.setTime(b.getTime() + 6e4 * ((0 < c ? h : e) - d)));
      G()[a + 24 >>> 2 >>> 0] = b.getDay();
      c = (oc(b.getFullYear()) ? pc : qc)[b.getMonth()] + b.getDate() - 1 | 0;
      G()[a + 28 >>> 2 >>> 0] = c;
      G()[a >>> 2 >>> 0] = b.getSeconds();
      G()[a + 4 >>> 2 >>> 0] = b.getMinutes();
      G()[a + 8 >>> 2 >>> 0] = b.getHours();
      G()[a + 12 >>> 2 >>> 0] = b.getDate();
      G()[a + 16 >>> 2 >>> 0] = b.getMonth();
      G()[a + 20 >>> 2 >>> 0] = b.getYear();
      a = b.getTime();
      return BigInt(isNaN(a) ? -1 : a / 1e3);
    }
    function mb(a, b, c, d, e, g, h) {
      return m ? V(16, 1, a, b, c, d, e, g, h) : -52;
    }
    function nb(a, b, c, d, e, g) {
      if (m) return V(17, 1, a, b, c, d, e, g);
    }
    var Y2 = {}, xb = () => performance.timeOrigin + performance.now();
    function ob(a, b) {
      if (m) return V(18, 1, a, b);
      Y2[a] && (clearTimeout(Y2[a].id), delete Y2[a]);
      if (!b) return 0;
      var c = setTimeout(() => {
        delete Y2[a];
        kc(() => rc(a, performance.timeOrigin + performance.now()));
      }, b);
      Y2[a] = { id: c, mb: b };
      return 0;
    }
    function pb(a, b, c, d) {
      a >>>= 0;
      b >>>= 0;
      c >>>= 0;
      d >>>= 0;
      var e = (/* @__PURE__ */ new Date()).getFullYear(), g = new Date(e, 0, 1).getTimezoneOffset();
      e = new Date(e, 6, 1).getTimezoneOffset();
      var h = Math.max(g, e);
      H()[a >>> 2 >>> 0] = 60 * h;
      G()[b >>> 2 >>> 0] = Number(g != e);
      b = (p) => {
        var v = Math.abs(p);
        return `UTC${0 <= p ? "-" : "+"}${String(Math.floor(v / 60)).padStart(2, "0")}${String(v % 60).padStart(2, "0")}`;
      };
      a = b(g);
      b = b(e);
      e < g ? (X2(a, c, 17), X2(b, d, 17)) : (X2(a, d, 17), X2(b, c, 17));
    }
    var tb = () => Date.now(), sc = 1;
    function qb(a, b, c) {
      if (!(0 <= a && 3 >= a)) return 28;
      if (0 === a) a = Date.now();
      else if (sc) a = performance.timeOrigin + performance.now();
      else return 52;
      C2[c >>> 0 >>> 3] = BigInt(Math.round(1e6 * a));
      return 0;
    }
    var tc = [];
    function rb(a, b, c) {
      a >>>= 0;
      b >>>= 0;
      c >>>= 0;
      tc.length = 0;
      for (var d; d = F2()[b++ >>> 0]; ) {
        var e = 105 != d;
        e &= 112 != d;
        c += e && c % 8 ? 4 : 0;
        tc.push(112 == d ? H()[c >>> 2 >>> 0] : 106 == d ? C2[c >>> 3] : 105 == d ? G()[c >>> 2 >>> 0] : I2()[c >>> 3 >>> 0]);
        c += e ? 8 : 4;
      }
      return Mb[a](...tc);
    }
    var sb = () => {
    };
    function ub(a, b) {
      return w(Lb(a >>> 0, b >>> 0));
    }
    var vb = () => {
      T2 += 1;
      throw "unwind";
    };
    function wb() {
      return 4294901760;
    }
    var yb = () => l ? require2("os").cpus().length : navigator.hardwareConcurrency;
    function zb() {
      O("Cannot use emscripten_pc_get_function without -sUSE_OFFSET_CONVERTER");
      return 0;
    }
    function Ab(a) {
      a >>>= 0;
      var b = F2().length;
      if (a <= b || 4294901760 < a) return false;
      for (var c = 1; 4 >= c; c *= 2) {
        var d = b * (1 + 0.2 / c);
        d = Math.min(d, a + 100663296);
        a: {
          d = (Math.min(4294901760, 65536 * Math.ceil(Math.max(a, d) / 65536)) - y.buffer.byteLength + 65535) / 65536 | 0;
          try {
            y.grow(d);
            E2();
            var e = 1;
            break a;
          } catch (g) {
          }
          e = void 0;
        }
        if (e) return true;
      }
      return false;
    }
    var uc = () => {
      O("Cannot use convertFrameToPC (needed by __builtin_return_address) without -sUSE_OFFSET_CONVERTER");
      return 0;
    }, Z2 = {}, vc = (a) => {
      a.forEach((b) => {
        var c = uc();
        c && (Z2[c] = b);
      });
    };
    function Bb() {
      var a = Error().stack.toString().split("\n");
      "Error" == a[0] && a.shift();
      vc(a);
      Z2.Wa = uc();
      Z2.$a = a;
      return Z2.Wa;
    }
    function Cb(a, b, c) {
      a >>>= 0;
      b >>>= 0;
      if (Z2.Wa == a) var d = Z2.$a;
      else d = Error().stack.toString().split("\n"), "Error" == d[0] && d.shift(), vc(d);
      for (var e = 3; d[e] && uc() != a; ) ++e;
      for (a = 0; a < c && d[a + e]; ++a) G()[b + 4 * a >>> 2 >>> 0] = uc();
      return a;
    }
    var wc = {}, yc = () => {
      if (!xc) {
        var a = { USER: "web_user", LOGNAME: "web_user", PATH: "/", PWD: "/", HOME: "/home/web_user", LANG: ("object" == typeof navigator && navigator.languages && navigator.languages[0] || "C").replace("-", "_") + ".UTF-8", _: fa || "./this.program" }, b;
        for (b in wc) void 0 === wc[b] ? delete a[b] : a[b] = wc[b];
        var c = [];
        for (b in a) c.push(`${b}=${a[b]}`);
        xc = c;
      }
      return xc;
    }, xc;
    function Db(a, b) {
      if (m) return V(19, 1, a, b);
      a >>>= 0;
      b >>>= 0;
      var c = 0;
      yc().forEach((d, e) => {
        var g = b + c;
        e = H()[a + 4 * e >>> 2 >>> 0] = g;
        for (g = 0; g < d.length; ++g) D()[e++ >>> 0] = d.charCodeAt(g);
        D()[e >>> 0] = 0;
        c += d.length + 1;
      });
      return 0;
    }
    function Eb(a, b) {
      if (m) return V(20, 1, a, b);
      a >>>= 0;
      b >>>= 0;
      var c = yc();
      H()[a >>> 2 >>> 0] = c.length;
      var d = 0;
      c.forEach((e) => d += e.length + 1);
      H()[b >>> 2 >>> 0] = d;
      return 0;
    }
    function Gb(a) {
      return m ? V(21, 1, a) : 52;
    }
    function Hb(a, b, c, d) {
      return m ? V(22, 1, a, b, c, d) : 52;
    }
    function Ib(a, b, c, d) {
      return m ? V(23, 1, a, b, c, d) : 70;
    }
    var zc = [null, [], []];
    function Jb(a, b, c, d) {
      if (m) return V(24, 1, a, b, c, d);
      b >>>= 0;
      c >>>= 0;
      d >>>= 0;
      for (var e = 0, g = 0; g < c; g++) {
        var h = H()[b >>> 2 >>> 0], p = H()[b + 4 >>> 2 >>> 0];
        b += 8;
        for (var v = 0; v < p; v++) {
          var P = F2()[h + v >>> 0], ua = zc[a];
          0 === P || 10 === P ? ((1 === a ? la : w)(jc(ua)), ua.length = 0) : ua.push(P);
        }
        e += p;
      }
      H()[d >>> 2 >>> 0] = e;
      return 0;
    }
    m || Yb();
    var nc = [Kb, Wb, hc, Qa, Ra, Sa, Ta, Ua, Va, Wa, Xa, Ya, Za, $a, ab, bb, mb, nb, ob, Db, Eb, Gb, Hb, Ib, Jb], Ma, L;
    (async function() {
      function a(d, e) {
        L = d.exports;
        L = Ac();
        Xb.push(L.Da);
        cc = L.Ea;
        ma = e;
        Ga();
        return L;
      }
      M++;
      var b = La();
      if (f.instantiateWasm) return new Promise((d) => {
        f.instantiateWasm(b, (e, g) => {
          a(e, g);
          d(e.exports);
        });
      });
      if (m) return new Promise((d) => {
        wa = (e) => {
          var g = new WebAssembly.Instance(e, La());
          d(a(g, e));
        };
      });
      Ha ??= f.locateFile ? f.locateFile ? f.locateFile("ort-wasm-simd-threaded.wasm", r) : r + "ort-wasm-simd-threaded.wasm" : new URL("ort-wasm-simd-threaded.wasm", import.meta.url).href;
      try {
        var c = await Ka(b);
        return a(
          c.instance,
          c.module
        );
      } catch (d) {
        return ba(d), Promise.reject(d);
      }
    })();
    f._OrtInit = (a, b) => (f._OrtInit = L.aa)(a, b);
    f._OrtGetLastError = (a, b) => (f._OrtGetLastError = L.ba)(a, b);
    f._OrtCreateSessionOptions = (a, b, c, d, e, g, h, p, v, P) => (f._OrtCreateSessionOptions = L.ca)(a, b, c, d, e, g, h, p, v, P);
    f._OrtAppendExecutionProvider = (a, b, c, d, e) => (f._OrtAppendExecutionProvider = L.da)(a, b, c, d, e);
    f._OrtAddFreeDimensionOverride = (a, b, c) => (f._OrtAddFreeDimensionOverride = L.ea)(a, b, c);
    f._OrtAddSessionConfigEntry = (a, b, c) => (f._OrtAddSessionConfigEntry = L.fa)(a, b, c);
    f._OrtReleaseSessionOptions = (a) => (f._OrtReleaseSessionOptions = L.ga)(a);
    f._OrtCreateSession = (a, b, c) => (f._OrtCreateSession = L.ha)(a, b, c);
    f._OrtReleaseSession = (a) => (f._OrtReleaseSession = L.ia)(a);
    f._OrtGetInputOutputCount = (a, b, c) => (f._OrtGetInputOutputCount = L.ja)(a, b, c);
    f._OrtGetInputOutputMetadata = (a, b, c, d) => (f._OrtGetInputOutputMetadata = L.ka)(a, b, c, d);
    f._OrtFree = (a) => (f._OrtFree = L.la)(a);
    f._OrtCreateTensor = (a, b, c, d, e, g) => (f._OrtCreateTensor = L.ma)(a, b, c, d, e, g);
    f._OrtGetTensorData = (a, b, c, d, e) => (f._OrtGetTensorData = L.na)(a, b, c, d, e);
    f._OrtReleaseTensor = (a) => (f._OrtReleaseTensor = L.oa)(a);
    f._OrtCreateRunOptions = (a, b, c, d) => (f._OrtCreateRunOptions = L.pa)(a, b, c, d);
    f._OrtAddRunConfigEntry = (a, b, c) => (f._OrtAddRunConfigEntry = L.qa)(a, b, c);
    f._OrtReleaseRunOptions = (a) => (f._OrtReleaseRunOptions = L.ra)(a);
    f._OrtCreateBinding = (a) => (f._OrtCreateBinding = L.sa)(a);
    f._OrtBindInput = (a, b, c) => (f._OrtBindInput = L.ta)(a, b, c);
    f._OrtBindOutput = (a, b, c, d) => (f._OrtBindOutput = L.ua)(a, b, c, d);
    f._OrtClearBoundOutputs = (a) => (f._OrtClearBoundOutputs = L.va)(a);
    f._OrtReleaseBinding = (a) => (f._OrtReleaseBinding = L.wa)(a);
    f._OrtRunWithBinding = (a, b, c, d, e) => (f._OrtRunWithBinding = L.xa)(a, b, c, d, e);
    f._OrtRun = (a, b, c, d, e, g, h, p) => (f._OrtRun = L.ya)(a, b, c, d, e, g, h, p);
    f._OrtEndProfiling = (a) => (f._OrtEndProfiling = L.za)(a);
    var J2 = () => (J2 = L.Aa)();
    f._free = (a) => (f._free = L.Ba)(a);
    f._malloc = (a) => (f._malloc = L.Ca)(a);
    var Aa = (a, b, c, d, e, g) => (Aa = L.Fa)(a, b, c, d, e, g), Ea = () => (Ea = L.Ga)(), Vb = (a, b, c, d, e) => (Vb = L.Ha)(a, b, c, d, e), $b = (a) => ($b = L.Ia)(a), dc = (a) => (dc = L.Ja)(a), rc = (a, b) => (rc = L.Ka)(a, b), lc = () => (lc = L.La)(), bc = (a, b) => (bc = L.Ma)(a, b), U2 = (a) => (U2 = L.Na)(a), Ub = (a) => (Ub = L.Oa)(a), Tb = () => (Tb = L.Pa)();
    function Ac() {
      var a = L;
      a = Object.assign({}, a);
      var b = (d) => () => d() >>> 0, c = (d) => (e) => d(e) >>> 0;
      a.Aa = b(a.Aa);
      a.Ca = c(a.Ca);
      a.Oa = c(a.Oa);
      a.Pa = b(a.Pa);
      a.__cxa_get_exception_ptr = c(a.__cxa_get_exception_ptr);
      return a;
    }
    f.stackSave = () => Tb();
    f.stackRestore = (a) => U2(a);
    f.stackAlloc = (a) => Ub(a);
    f.setValue = function(a, b, c = "i8") {
      c.endsWith("*") && (c = "*");
      switch (c) {
        case "i1":
          D()[a >>> 0] = b;
          break;
        case "i8":
          D()[a >>> 0] = b;
          break;
        case "i16":
          ta()[a >>> 1 >>> 0] = b;
          break;
        case "i32":
          G()[a >>> 2 >>> 0] = b;
          break;
        case "i64":
          C2[a >>> 3] = BigInt(b);
          break;
        case "float":
          va()[a >>> 2 >>> 0] = b;
          break;
        case "double":
          I2()[a >>> 3 >>> 0] = b;
          break;
        case "*":
          H()[a >>> 2 >>> 0] = b;
          break;
        default:
          O(`invalid type for setValue: ${c}`);
      }
    };
    f.getValue = function(a, b = "i8") {
      b.endsWith("*") && (b = "*");
      switch (b) {
        case "i1":
          return D()[a >>> 0];
        case "i8":
          return D()[a >>> 0];
        case "i16":
          return ta()[a >>> 1 >>> 0];
        case "i32":
          return G()[a >>> 2 >>> 0];
        case "i64":
          return C2[a >>> 3];
        case "float":
          return va()[a >>> 2 >>> 0];
        case "double":
          return I2()[a >>> 3 >>> 0];
        case "*":
          return H()[a >>> 2 >>> 0];
        default:
          O(`invalid type for getValue: ${b}`);
      }
    };
    f.UTF8ToString = Lb;
    f.stringToUTF8 = X2;
    f.lengthBytesUTF8 = (a) => {
      for (var b = 0, c = 0; c < a.length; ++c) {
        var d = a.charCodeAt(c);
        127 >= d ? b++ : 2047 >= d ? b += 2 : 55296 <= d && 57343 >= d ? (b += 4, ++c) : b += 3;
      }
      return b;
    };
    function Bc() {
      if (0 < M) N2 = Bc;
      else if (m) aa(f), Fa();
      else {
        for (; 0 < Pb.length; ) Pb.shift()(f);
        0 < M ? N2 = Bc : (f.calledRun = true, z || (Fa(), aa(f)));
      }
    }
    Bc();
    f.PTR_SIZE = 4;
    moduleRtn = ca;
    return moduleRtn;
  });
})();
var ort_wasm_default = ortWasmThreaded;
var isPthread = globalThis.self?.name?.startsWith("em-pthread");
var isNode = typeof globalThis.process?.versions?.node == "string";
if (isNode) isPthread = (await import("node:worker_threads")).workerData === "em-pthread";
isPthread && ortWasmThreaded();

// ../passage-qa/vendor/ort.mjs
var He = Object.defineProperty;
var An = Object.getOwnPropertyDescriptor;
var On = Object.getOwnPropertyNames;
var In = Object.prototype.hasOwnProperty;
var je = ((e) => typeof __require < "u" ? __require : typeof Proxy < "u" ? new Proxy(e, { get: (t, n) => (typeof __require < "u" ? __require : t)[n] }) : e)(function(e) {
  if (typeof __require < "u") return __require.apply(this, arguments);
  throw Error('Dynamic require of "' + e + '" is not supported');
});
var E = (e, t) => () => (e && (t = e(e = 0)), t);
var Ve = (e, t) => {
  for (var n in t) He(e, n, { get: t[n], enumerable: true });
};
var Pn = (e, t, n, o) => {
  if (t && typeof t == "object" || typeof t == "function") for (let r of On(t)) !In.call(e, r) && r !== n && He(e, r, { get: () => t[r], enumerable: !(o = An(t, r)) || o.enumerable });
  return e;
};
var lt = (e) => Pn(He({}, "__esModule", { value: true }), e);
var be;
var Y;
var ce;
var xn;
var pt;
var Ye = E(() => {
  "use strict";
  be = /* @__PURE__ */ new Map(), Y = [], ce = (e, t, n) => {
    if (t && typeof t.init == "function" && typeof t.createInferenceSessionHandler == "function") {
      let o = be.get(e);
      if (o === void 0) be.set(e, { backend: t, priority: n });
      else {
        if (o.priority > n) return;
        if (o.priority === n && o.backend !== t) throw new Error(`cannot register backend "${e}" using priority ${n}`);
      }
      if (n >= 0) {
        let r = Y.indexOf(e);
        r !== -1 && Y.splice(r, 1);
        for (let i2 = 0; i2 < Y.length; i2++) if (be.get(Y[i2]).priority <= n) {
          Y.splice(i2, 0, e);
          return;
        }
        Y.push(e);
      }
      return;
    }
    throw new TypeError("not a valid backend");
  }, xn = async (e) => {
    let t = be.get(e);
    if (!t) return "backend not found.";
    if (t.initialized) return t.backend;
    if (t.aborted) return t.error;
    {
      let n = !!t.initPromise;
      try {
        return n || (t.initPromise = t.backend.init(e)), await t.initPromise, t.initialized = true, t.backend;
      } catch (o) {
        return n || (t.error = `${o}`, t.aborted = true), t.error;
      } finally {
        delete t.initPromise;
      }
    }
  }, pt = async (e) => {
    let t = e.executionProviders || [], n = t.map((u) => typeof u == "string" ? u : u.name), o = n.length === 0 ? Y : n, r, i2 = [], a = /* @__PURE__ */ new Set();
    for (let u of o) {
      let f = await xn(u);
      typeof f == "string" ? i2.push({ name: u, err: f }) : (r || (r = f), r === f && a.add(u));
    }
    if (!r) throw new Error(`no available backend found. ERR: ${i2.map((u) => `[${u.name}] ${u.err}`).join(", ")}`);
    for (let { name: u, err: f } of i2) n.includes(u) && console.warn(`removing requested execution provider "${u}" from session options because it is not available: ${f}`);
    let s = t.filter((u) => a.has(typeof u == "string" ? u : u.name));
    return [r, new Proxy(e, { get: (u, f) => f === "executionProviders" ? s : Reflect.get(u, f) })];
  };
});
var mt = E(() => {
  "use strict";
  Ye();
});
var wt;
var ht = E(() => {
  "use strict";
  wt = "1.22.0";
});
var yt;
var C;
var qe = E(() => {
  "use strict";
  ht();
  yt = "warning", C = { wasm: {}, webgl: {}, webgpu: {}, versions: { common: wt }, set logLevel(e) {
    if (e !== void 0) {
      if (typeof e != "string" || ["verbose", "info", "warning", "error", "fatal"].indexOf(e) === -1) throw new Error(`Unsupported logging level: ${e}`);
      yt = e;
    }
  }, get logLevel() {
    return yt;
  } };
  Object.defineProperty(C, "logLevel", { enumerable: true });
});
var I;
var bt = E(() => {
  "use strict";
  qe();
  I = C;
});
var gt;
var Et;
var Tt = E(() => {
  "use strict";
  gt = (e, t) => {
    let n = typeof document < "u" ? document.createElement("canvas") : new OffscreenCanvas(1, 1);
    n.width = e.dims[3], n.height = e.dims[2];
    let o = n.getContext("2d");
    if (o != null) {
      let r, i2;
      t?.tensorLayout !== void 0 && t.tensorLayout === "NHWC" ? (r = e.dims[2], i2 = e.dims[3]) : (r = e.dims[3], i2 = e.dims[2]);
      let a = t?.format !== void 0 ? t.format : "RGB", s = t?.norm, u, f;
      s === void 0 || s.mean === void 0 ? u = [255, 255, 255, 255] : typeof s.mean == "number" ? u = [s.mean, s.mean, s.mean, s.mean] : (u = [s.mean[0], s.mean[1], s.mean[2], 0], s.mean[3] !== void 0 && (u[3] = s.mean[3])), s === void 0 || s.bias === void 0 ? f = [0, 0, 0, 0] : typeof s.bias == "number" ? f = [s.bias, s.bias, s.bias, s.bias] : (f = [s.bias[0], s.bias[1], s.bias[2], 0], s.bias[3] !== void 0 && (f[3] = s.bias[3]));
      let c = i2 * r, l = 0, d = c, p = c * 2, w = -1;
      a === "RGBA" ? (l = 0, d = c, p = c * 2, w = c * 3) : a === "RGB" ? (l = 0, d = c, p = c * 2) : a === "RBG" && (l = 0, p = c, d = c * 2);
      for (let b = 0; b < i2; b++) for (let O = 0; O < r; O++) {
        let m = (e.data[l++] - f[0]) * u[0], h = (e.data[d++] - f[1]) * u[1], P = (e.data[p++] - f[2]) * u[2], g = w === -1 ? 255 : (e.data[w++] - f[3]) * u[3];
        o.fillStyle = "rgba(" + m + "," + h + "," + P + "," + g + ")", o.fillRect(O, b, 1, 1);
      }
      if ("toDataURL" in n) return n.toDataURL();
      throw new Error("toDataURL is not supported");
    } else throw new Error("Can not access image data");
  }, Et = (e, t) => {
    let n = typeof document < "u" ? document.createElement("canvas").getContext("2d") : new OffscreenCanvas(1, 1).getContext("2d"), o;
    if (n != null) {
      let r, i2, a;
      t?.tensorLayout !== void 0 && t.tensorLayout === "NHWC" ? (r = e.dims[2], i2 = e.dims[1], a = e.dims[3]) : (r = e.dims[3], i2 = e.dims[2], a = e.dims[1]);
      let s = t !== void 0 && t.format !== void 0 ? t.format : "RGB", u = t?.norm, f, c;
      u === void 0 || u.mean === void 0 ? f = [255, 255, 255, 255] : typeof u.mean == "number" ? f = [u.mean, u.mean, u.mean, u.mean] : (f = [u.mean[0], u.mean[1], u.mean[2], 255], u.mean[3] !== void 0 && (f[3] = u.mean[3])), u === void 0 || u.bias === void 0 ? c = [0, 0, 0, 0] : typeof u.bias == "number" ? c = [u.bias, u.bias, u.bias, u.bias] : (c = [u.bias[0], u.bias[1], u.bias[2], 0], u.bias[3] !== void 0 && (c[3] = u.bias[3]));
      let l = i2 * r;
      if (t !== void 0 && (t.format !== void 0 && a === 4 && t.format !== "RGBA" || a === 3 && t.format !== "RGB" && t.format !== "BGR")) throw new Error("Tensor format doesn't match input tensor dims");
      let d = 4, p = 0, w = 1, b = 2, O = 3, m = 0, h = l, P = l * 2, g = -1;
      s === "RGBA" ? (m = 0, h = l, P = l * 2, g = l * 3) : s === "RGB" ? (m = 0, h = l, P = l * 2) : s === "RBG" && (m = 0, P = l, h = l * 2), o = n.createImageData(r, i2);
      for (let S = 0; S < i2 * r; p += d, w += d, b += d, O += d, S++) o.data[p] = (e.data[m++] - c[0]) * f[0], o.data[w] = (e.data[h++] - c[1]) * f[1], o.data[b] = (e.data[P++] - c[2]) * f[2], o.data[O] = g === -1 ? 255 : (e.data[g++] - c[3]) * f[3];
    } else throw new Error("Can not access image data");
    return o;
  };
});
var Je;
var St;
var At;
var Ot;
var It;
var Pt;
var xt = E(() => {
  "use strict";
  ge();
  Je = (e, t) => {
    if (e === void 0) throw new Error("Image buffer must be defined");
    if (t.height === void 0 || t.width === void 0) throw new Error("Image height and width must be defined");
    if (t.tensorLayout === "NHWC") throw new Error("NHWC Tensor layout is not supported yet");
    let { height: n, width: o } = t, r = t.norm ?? { mean: 255, bias: 0 }, i2, a;
    typeof r.mean == "number" ? i2 = [r.mean, r.mean, r.mean, r.mean] : i2 = [r.mean[0], r.mean[1], r.mean[2], r.mean[3] ?? 255], typeof r.bias == "number" ? a = [r.bias, r.bias, r.bias, r.bias] : a = [r.bias[0], r.bias[1], r.bias[2], r.bias[3] ?? 0];
    let s = t.format !== void 0 ? t.format : "RGBA", u = t.tensorFormat !== void 0 && t.tensorFormat !== void 0 ? t.tensorFormat : "RGB", f = n * o, c = u === "RGBA" ? new Float32Array(f * 4) : new Float32Array(f * 3), l = 4, d = 0, p = 1, w = 2, b = 3, O = 0, m = f, h = f * 2, P = -1;
    s === "RGB" && (l = 3, d = 0, p = 1, w = 2, b = -1), u === "RGBA" ? P = f * 3 : u === "RBG" ? (O = 0, h = f, m = f * 2) : u === "BGR" && (h = 0, m = f, O = f * 2);
    for (let S = 0; S < f; S++, d += l, w += l, p += l, b += l) c[O++] = (e[d] + a[0]) / i2[0], c[m++] = (e[p] + a[1]) / i2[1], c[h++] = (e[w] + a[2]) / i2[2], P !== -1 && b !== -1 && (c[P++] = (e[b] + a[3]) / i2[3]);
    return u === "RGBA" ? new U("float32", c, [1, 4, n, o]) : new U("float32", c, [1, 3, n, o]);
  }, St = async (e, t) => {
    let n = typeof HTMLImageElement < "u" && e instanceof HTMLImageElement, o = typeof ImageData < "u" && e instanceof ImageData, r = typeof ImageBitmap < "u" && e instanceof ImageBitmap, i2 = typeof e == "string", a, s = t ?? {}, u = () => {
      if (typeof document < "u") return document.createElement("canvas");
      if (typeof OffscreenCanvas < "u") return new OffscreenCanvas(1, 1);
      throw new Error("Canvas is not supported");
    }, f = (c) => typeof HTMLCanvasElement < "u" && c instanceof HTMLCanvasElement || c instanceof OffscreenCanvas ? c.getContext("2d") : null;
    if (n) {
      let c = u();
      c.width = e.width, c.height = e.height;
      let l = f(c);
      if (l != null) {
        let d = e.height, p = e.width;
        if (t !== void 0 && t.resizedHeight !== void 0 && t.resizedWidth !== void 0 && (d = t.resizedHeight, p = t.resizedWidth), t !== void 0) {
          if (s = t, t.tensorFormat !== void 0) throw new Error("Image input config format must be RGBA for HTMLImageElement");
          s.tensorFormat = "RGBA", s.height = d, s.width = p;
        } else s.tensorFormat = "RGBA", s.height = d, s.width = p;
        l.drawImage(e, 0, 0), a = l.getImageData(0, 0, p, d).data;
      } else throw new Error("Can not access image data");
    } else if (o) {
      let c, l;
      if (t !== void 0 && t.resizedWidth !== void 0 && t.resizedHeight !== void 0 ? (c = t.resizedHeight, l = t.resizedWidth) : (c = e.height, l = e.width), t !== void 0 && (s = t), s.format = "RGBA", s.height = c, s.width = l, t !== void 0) {
        let d = u();
        d.width = l, d.height = c;
        let p = f(d);
        if (p != null) p.putImageData(e, 0, 0), a = p.getImageData(0, 0, l, c).data;
        else throw new Error("Can not access image data");
      } else a = e.data;
    } else if (r) {
      if (t === void 0) throw new Error("Please provide image config with format for Imagebitmap");
      let c = u();
      c.width = e.width, c.height = e.height;
      let l = f(c);
      if (l != null) {
        let d = e.height, p = e.width;
        return l.drawImage(e, 0, 0, p, d), a = l.getImageData(0, 0, p, d).data, s.height = d, s.width = p, Je(a, s);
      } else throw new Error("Can not access image data");
    } else {
      if (i2) return new Promise((c, l) => {
        let d = u(), p = f(d);
        if (!e || !p) return l();
        let w = new Image();
        w.crossOrigin = "Anonymous", w.src = e, w.onload = () => {
          d.width = w.width, d.height = w.height, p.drawImage(w, 0, 0, d.width, d.height);
          let b = p.getImageData(0, 0, d.width, d.height);
          s.height = d.height, s.width = d.width, c(Je(b.data, s));
        };
      });
      throw new Error("Input data provided is not supported - aborted tensor creation");
    }
    if (a !== void 0) return Je(a, s);
    throw new Error("Input data provided is not supported - aborted tensor creation");
  }, At = (e, t) => {
    let { width: n, height: o, download: r, dispose: i2 } = t, a = [1, o, n, 4];
    return new U({ location: "texture", type: "float32", texture: e, dims: a, download: r, dispose: i2 });
  }, Ot = (e, t) => {
    let { dataType: n, dims: o, download: r, dispose: i2 } = t;
    return new U({ location: "gpu-buffer", type: n ?? "float32", gpuBuffer: e, dims: o, download: r, dispose: i2 });
  }, It = (e, t) => {
    let { dataType: n, dims: o, download: r, dispose: i2 } = t;
    return new U({ location: "ml-tensor", type: n ?? "float32", mlTensor: e, dims: o, download: r, dispose: i2 });
  }, Pt = (e, t, n) => new U({ location: "cpu-pinned", type: e, data: t, dims: n ?? [t.length] });
});
var q;
var de;
var Lt;
var vt;
var Bt = E(() => {
  "use strict";
  q = /* @__PURE__ */ new Map([["float32", Float32Array], ["uint8", Uint8Array], ["int8", Int8Array], ["uint16", Uint16Array], ["int16", Int16Array], ["int32", Int32Array], ["bool", Uint8Array], ["float64", Float64Array], ["uint32", Uint32Array], ["int4", Uint8Array], ["uint4", Uint8Array]]), de = /* @__PURE__ */ new Map([[Float32Array, "float32"], [Uint8Array, "uint8"], [Int8Array, "int8"], [Uint16Array, "uint16"], [Int16Array, "int16"], [Int32Array, "int32"], [Float64Array, "float64"], [Uint32Array, "uint32"]]), Lt = false, vt = () => {
    if (!Lt) {
      Lt = true;
      let e = typeof BigInt64Array < "u" && BigInt64Array.from, t = typeof BigUint64Array < "u" && BigUint64Array.from, n = globalThis.Float16Array, o = typeof n < "u" && n.from;
      e && (q.set("int64", BigInt64Array), de.set(BigInt64Array, "int64")), t && (q.set("uint64", BigUint64Array), de.set(BigUint64Array, "uint64")), o ? (q.set("float16", n), de.set(n, "float16")) : q.set("float16", Uint16Array);
    }
  };
});
var Ut;
var _t;
var Mt = E(() => {
  "use strict";
  ge();
  Ut = (e) => {
    let t = 1;
    for (let n = 0; n < e.length; n++) {
      let o = e[n];
      if (typeof o != "number" || !Number.isSafeInteger(o)) throw new TypeError(`dims[${n}] must be an integer, got: ${o}`);
      if (o < 0) throw new RangeError(`dims[${n}] must be a non-negative integer, got: ${o}`);
      t *= o;
    }
    return t;
  }, _t = (e, t) => {
    switch (e.location) {
      case "cpu":
        return new U(e.type, e.data, t);
      case "cpu-pinned":
        return new U({ location: "cpu-pinned", data: e.data, type: e.type, dims: t });
      case "texture":
        return new U({ location: "texture", texture: e.texture, type: e.type, dims: t });
      case "gpu-buffer":
        return new U({ location: "gpu-buffer", gpuBuffer: e.gpuBuffer, type: e.type, dims: t });
      case "ml-tensor":
        return new U({ location: "ml-tensor", mlTensor: e.mlTensor, type: e.type, dims: t });
      default:
        throw new Error(`tensorReshape: tensor location ${e.location} is not supported`);
    }
  };
});
var U;
var ge = E(() => {
  "use strict";
  Tt();
  xt();
  Bt();
  Mt();
  U = class {
    constructor(t, n, o) {
      vt();
      let r, i2;
      if (typeof t == "object" && "location" in t) switch (this.dataLocation = t.location, r = t.type, i2 = t.dims, t.location) {
        case "cpu-pinned": {
          let s = q.get(r);
          if (!s) throw new TypeError(`unsupported type "${r}" to create tensor from pinned buffer`);
          if (!(t.data instanceof s)) throw new TypeError(`buffer should be of type ${s.name}`);
          this.cpuData = t.data;
          break;
        }
        case "texture": {
          if (r !== "float32") throw new TypeError(`unsupported type "${r}" to create tensor from texture`);
          this.gpuTextureData = t.texture, this.downloader = t.download, this.disposer = t.dispose;
          break;
        }
        case "gpu-buffer": {
          if (r !== "float32" && r !== "float16" && r !== "int32" && r !== "int64" && r !== "uint32" && r !== "uint8" && r !== "bool" && r !== "uint4" && r !== "int4") throw new TypeError(`unsupported type "${r}" to create tensor from gpu buffer`);
          this.gpuBufferData = t.gpuBuffer, this.downloader = t.download, this.disposer = t.dispose;
          break;
        }
        case "ml-tensor": {
          if (r !== "float32" && r !== "float16" && r !== "int32" && r !== "int64" && r !== "uint32" && r !== "uint64" && r !== "int8" && r !== "uint8" && r !== "bool" && r !== "uint4" && r !== "int4") throw new TypeError(`unsupported type "${r}" to create tensor from MLTensor`);
          this.mlTensorData = t.mlTensor, this.downloader = t.download, this.disposer = t.dispose;
          break;
        }
        default:
          throw new Error(`Tensor constructor: unsupported location '${this.dataLocation}'`);
      }
      else {
        let s, u;
        if (typeof t == "string") if (r = t, u = o, t === "string") {
          if (!Array.isArray(n)) throw new TypeError("A string tensor's data must be a string array.");
          s = n;
        } else {
          let f = q.get(t);
          if (f === void 0) throw new TypeError(`Unsupported tensor type: ${t}.`);
          if (Array.isArray(n)) {
            if (t === "float16" && f === Uint16Array || t === "uint4" || t === "int4") throw new TypeError(`Creating a ${t} tensor from number array is not supported. Please use ${f.name} as data.`);
            t === "uint64" || t === "int64" ? s = f.from(n, BigInt) : s = f.from(n);
          } else if (n instanceof f) s = n;
          else if (n instanceof Uint8ClampedArray) if (t === "uint8") s = Uint8Array.from(n);
          else throw new TypeError("A Uint8ClampedArray tensor's data must be type of uint8");
          else if (t === "float16" && n instanceof Uint16Array && f !== Uint16Array) s = new globalThis.Float16Array(n.buffer, n.byteOffset, n.length);
          else throw new TypeError(`A ${r} tensor's data must be type of ${f}`);
        }
        else if (u = n, Array.isArray(t)) {
          if (t.length === 0) throw new TypeError("Tensor type cannot be inferred from an empty array.");
          let f = typeof t[0];
          if (f === "string") r = "string", s = t;
          else if (f === "boolean") r = "bool", s = Uint8Array.from(t);
          else throw new TypeError(`Invalid element type of data array: ${f}.`);
        } else if (t instanceof Uint8ClampedArray) r = "uint8", s = Uint8Array.from(t);
        else {
          let f = de.get(t.constructor);
          if (f === void 0) throw new TypeError(`Unsupported type for tensor data: ${t.constructor}.`);
          r = f, s = t;
        }
        if (u === void 0) u = [s.length];
        else if (!Array.isArray(u)) throw new TypeError("A tensor's dims must be a number array");
        i2 = u, this.cpuData = s, this.dataLocation = "cpu";
      }
      let a = Ut(i2);
      if (this.cpuData && a !== this.cpuData.length && !((r === "uint4" || r === "int4") && Math.ceil(a / 2) === this.cpuData.length)) throw new Error(`Tensor's size(${a}) does not match data length(${this.cpuData.length}).`);
      this.type = r, this.dims = i2, this.size = a;
    }
    static async fromImage(t, n) {
      return St(t, n);
    }
    static fromTexture(t, n) {
      return At(t, n);
    }
    static fromGpuBuffer(t, n) {
      return Ot(t, n);
    }
    static fromMLTensor(t, n) {
      return It(t, n);
    }
    static fromPinnedBuffer(t, n, o) {
      return Pt(t, n, o);
    }
    toDataURL(t) {
      return gt(this, t);
    }
    toImageData(t) {
      return Et(this, t);
    }
    get data() {
      if (this.ensureValid(), !this.cpuData) throw new Error("The data is not on CPU. Use `getData()` to download GPU data to CPU, or use `texture` or `gpuBuffer` property to access the GPU data directly.");
      return this.cpuData;
    }
    get location() {
      return this.dataLocation;
    }
    get texture() {
      if (this.ensureValid(), !this.gpuTextureData) throw new Error("The data is not stored as a WebGL texture.");
      return this.gpuTextureData;
    }
    get gpuBuffer() {
      if (this.ensureValid(), !this.gpuBufferData) throw new Error("The data is not stored as a WebGPU buffer.");
      return this.gpuBufferData;
    }
    get mlTensor() {
      if (this.ensureValid(), !this.mlTensorData) throw new Error("The data is not stored as a WebNN MLTensor.");
      return this.mlTensorData;
    }
    async getData(t) {
      switch (this.ensureValid(), this.dataLocation) {
        case "cpu":
        case "cpu-pinned":
          return this.data;
        case "texture":
        case "gpu-buffer":
        case "ml-tensor": {
          if (!this.downloader) throw new Error("The current tensor is not created with a specified data downloader.");
          if (this.isDownloading) throw new Error("The current tensor is being downloaded.");
          try {
            this.isDownloading = true;
            let n = await this.downloader();
            return this.downloader = void 0, this.dataLocation = "cpu", this.cpuData = n, t && this.disposer && (this.disposer(), this.disposer = void 0), n;
          } finally {
            this.isDownloading = false;
          }
        }
        default:
          throw new Error(`cannot get data from location: ${this.dataLocation}`);
      }
    }
    dispose() {
      if (this.isDownloading) throw new Error("The current tensor is being downloaded.");
      this.disposer && (this.disposer(), this.disposer = void 0), this.cpuData = void 0, this.gpuTextureData = void 0, this.gpuBufferData = void 0, this.mlTensorData = void 0, this.downloader = void 0, this.isDownloading = void 0, this.dataLocation = "none";
    }
    ensureValid() {
      if (this.dataLocation === "none") throw new Error("The tensor is disposed.");
    }
    reshape(t) {
      if (this.ensureValid(), this.downloader || this.disposer) throw new Error("Cannot reshape a tensor that owns GPU resource.");
      return _t(this, t);
    }
  };
});
var W;
var Ze = E(() => {
  "use strict";
  ge();
  W = U;
});
var Dt;
var Ct;
var J;
var Z;
var Xe = E(() => {
  "use strict";
  qe();
  Dt = (e, t) => {
    (typeof C.trace > "u" ? !C.wasm.trace : !C.trace) || console.timeStamp(`${e}::ORT::${t}`);
  }, Ct = (e, t) => {
    let n = new Error().stack?.split(/\r\n|\r|\n/g) || [], o = false;
    for (let r = 0; r < n.length; r++) {
      if (o && !n[r].includes("TRACE_FUNC")) {
        let i2 = `FUNC_${e}::${n[r].trim().split(" ")[1]}`;
        t && (i2 += `::${t}`), Dt("CPU", i2);
        return;
      }
      n[r].includes("TRACE_FUNC") && (o = true);
    }
  }, J = (e) => {
    (typeof C.trace > "u" ? !C.wasm.trace : !C.trace) || Ct("BEGIN", e);
  }, Z = (e) => {
    (typeof C.trace > "u" ? !C.wasm.trace : !C.trace) || Ct("END", e);
  };
});
var Ee;
var Rt = E(() => {
  "use strict";
  Ye();
  Ze();
  Xe();
  Ee = class e {
    constructor(t) {
      this.handler = t;
    }
    async run(t, n, o) {
      J();
      let r = {}, i2 = {};
      if (typeof t != "object" || t === null || t instanceof W || Array.isArray(t)) throw new TypeError("'feeds' must be an object that use input names as keys and OnnxValue as corresponding values.");
      let a = true;
      if (typeof n == "object") {
        if (n === null) throw new TypeError("Unexpected argument[1]: cannot be null.");
        if (n instanceof W) throw new TypeError("'fetches' cannot be a Tensor");
        if (Array.isArray(n)) {
          if (n.length === 0) throw new TypeError("'fetches' cannot be an empty array.");
          a = false;
          for (let f of n) {
            if (typeof f != "string") throw new TypeError("'fetches' must be a string array or an object.");
            if (this.outputNames.indexOf(f) === -1) throw new RangeError(`'fetches' contains invalid output name: ${f}.`);
            r[f] = null;
          }
          if (typeof o == "object" && o !== null) i2 = o;
          else if (typeof o < "u") throw new TypeError("'options' must be an object.");
        } else {
          let f = false, c = Object.getOwnPropertyNames(n);
          for (let l of this.outputNames) if (c.indexOf(l) !== -1) {
            let d = n[l];
            (d === null || d instanceof W) && (f = true, a = false, r[l] = d);
          }
          if (f) {
            if (typeof o == "object" && o !== null) i2 = o;
            else if (typeof o < "u") throw new TypeError("'options' must be an object.");
          } else i2 = n;
        }
      } else if (typeof n < "u") throw new TypeError("Unexpected argument[1]: must be 'fetches' or 'options'.");
      for (let f of this.inputNames) if (typeof t[f] > "u") throw new Error(`input '${f}' is missing in 'feeds'.`);
      if (a) for (let f of this.outputNames) r[f] = null;
      let s = await this.handler.run(t, r, i2), u = {};
      for (let f in s) if (Object.hasOwnProperty.call(s, f)) {
        let c = s[f];
        c instanceof W ? u[f] = c : u[f] = new W(c.type, c.data, c.dims);
      }
      return Z(), u;
    }
    async release() {
      return this.handler.dispose();
    }
    static async create(t, n, o, r) {
      J();
      let i2, a = {};
      if (typeof t == "string") {
        if (i2 = t, typeof n == "object" && n !== null) a = n;
        else if (typeof n < "u") throw new TypeError("'options' must be an object.");
      } else if (t instanceof Uint8Array) {
        if (i2 = t, typeof n == "object" && n !== null) a = n;
        else if (typeof n < "u") throw new TypeError("'options' must be an object.");
      } else if (t instanceof ArrayBuffer || typeof SharedArrayBuffer < "u" && t instanceof SharedArrayBuffer) {
        let c = t, l = 0, d = t.byteLength;
        if (typeof n == "object" && n !== null) a = n;
        else if (typeof n == "number") {
          if (l = n, !Number.isSafeInteger(l)) throw new RangeError("'byteOffset' must be an integer.");
          if (l < 0 || l >= c.byteLength) throw new RangeError(`'byteOffset' is out of range [0, ${c.byteLength}).`);
          if (d = t.byteLength - l, typeof o == "number") {
            if (d = o, !Number.isSafeInteger(d)) throw new RangeError("'byteLength' must be an integer.");
            if (d <= 0 || l + d > c.byteLength) throw new RangeError(`'byteLength' is out of range (0, ${c.byteLength - l}].`);
            if (typeof r == "object" && r !== null) a = r;
            else if (typeof r < "u") throw new TypeError("'options' must be an object.");
          } else if (typeof o < "u") throw new TypeError("'byteLength' must be a number.");
        } else if (typeof n < "u") throw new TypeError("'options' must be an object.");
        i2 = new Uint8Array(c, l, d);
      } else throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");
      let [s, u] = await pt(a), f = await s.createInferenceSessionHandler(i2, u);
      return Z(), new e(f);
    }
    startProfiling() {
      this.handler.startProfiling();
    }
    endProfiling() {
      this.handler.endProfiling();
    }
    get inputNames() {
      return this.handler.inputNames;
    }
    get outputNames() {
      return this.handler.outputNames;
    }
    get inputMetadata() {
      return this.handler.inputMetadata;
    }
    get outputMetadata() {
      return this.handler.outputMetadata;
    }
  };
});
var Ln;
var Ft = E(() => {
  "use strict";
  Rt();
  Ln = Ee;
});
var kt = E(() => {
  "use strict";
});
var Nt = E(() => {
  "use strict";
});
var Wt = E(() => {
  "use strict";
});
var Gt = E(() => {
  "use strict";
});
var Ke = {};
Ve(Ke, { InferenceSession: () => Ln, TRACE: () => Dt, TRACE_FUNC_BEGIN: () => J, TRACE_FUNC_END: () => Z, Tensor: () => W, env: () => I, registerBackend: () => ce });
var X = E(() => {
  "use strict";
  mt();
  bt();
  Ft();
  Ze();
  kt();
  Nt();
  Xe();
  Wt();
  Gt();
});
var Te = E(() => {
  "use strict";
});
var jt = {};
Ve(jt, { default: () => vn });
var zt;
var Ht;
var vn;
var Vt = E(() => {
  "use strict";
  Qe();
  K();
  Se();
  zt = "ort-wasm-proxy-worker", Ht = globalThis.self?.name === zt;
  Ht && (self.onmessage = (e) => {
    let { type: t, in: n } = e.data;
    try {
      switch (t) {
        case "init-wasm":
          Ae(n.wasm).then(() => {
            Oe(n).then(() => {
              postMessage({ type: t });
            }, (o) => {
              postMessage({ type: t, err: o });
            });
          }, (o) => {
            postMessage({ type: t, err: o });
          });
          break;
        case "init-ep": {
          let { epName: o, env: r } = n;
          Ie(r, o).then(() => {
            postMessage({ type: t });
          }, (i2) => {
            postMessage({ type: t, err: i2 });
          });
          break;
        }
        case "copy-from": {
          let { buffer: o } = n, r = le(o);
          postMessage({ type: t, out: r });
          break;
        }
        case "create": {
          let { model: o, options: r } = n;
          Pe(o, r).then((i2) => {
            postMessage({ type: t, out: i2 });
          }, (i2) => {
            postMessage({ type: t, err: i2 });
          });
          break;
        }
        case "release":
          xe(n), postMessage({ type: t });
          break;
        case "run": {
          let { sessionId: o, inputIndices: r, inputs: i2, outputIndices: a, options: s } = n;
          Le(o, r, i2, a, new Array(a.length).fill(null), s).then((u) => {
            u.some((f) => f[3] !== "cpu") ? postMessage({ type: t, err: "Proxy does not support non-cpu tensor location." }) : postMessage({ type: t, out: u }, Be([...i2, ...u]));
          }, (u) => {
            postMessage({ type: t, err: u });
          });
          break;
        }
        case "end-profiling":
          ve(n), postMessage({ type: t });
          break;
        default:
      }
    } catch (o) {
      postMessage({ type: t, err: o });
    }
  });
  vn = Ht ? null : (e) => new Worker(e ?? R, { type: "module", name: zt });
});
var Jt;
var Bn;
var Un;
var R;
var Ue;
var et2;
var _n;
var Mn;
var Zt;
var Dn;
var Yt;
var Xt;
var qt;
var Kt;
var Se = E(() => {
  "use strict";
  Te();
  Jt = typeof location > "u" ? void 0 : location.origin, Bn = import.meta.url > "file:" && import.meta.url < "file;", Un = () => {
    if (true) {
      if (Bn) {
        let e = URL;
        return new URL(new e("ort.wasm.bundle.min.mjs", import.meta.url).href, Jt).href;
      }
      return import.meta.url;
    }
  }, R = Un(), Ue = () => {
    if (R && !R.startsWith("blob:")) return R.substring(0, R.lastIndexOf("/") + 1);
  }, et2 = (e, t) => {
    try {
      let n = t ?? R;
      return (n ? new URL(e, n) : new URL(e)).origin === Jt;
    } catch {
      return false;
    }
  }, _n = (e, t) => {
    let n = t ?? R;
    try {
      return (n ? new URL(e, n) : new URL(e)).href;
    } catch {
      return;
    }
  }, Mn = (e, t) => `${t ?? "./"}${e}`, Zt = async (e) => {
    let n = await (await fetch(e, { credentials: "same-origin" })).blob();
    return URL.createObjectURL(n);
  }, Dn = async (e) => (await import(
    /*webpackIgnore:true*/
    e
  )).default, Yt = (Vt(), lt(jt)).default, Xt = async () => {
    if (!R) throw new Error("Failed to load proxy worker: cannot determine the script source URL.");
    if (et2(R)) return [void 0, Yt()];
    let e = await Zt(R);
    return [e, Yt(e)];
  }, qt = ort_wasm_default, Kt = async (e, t, n) => {
    if (!e && !t && qt) return [void 0, qt];
    {
      let o = "ort-wasm-simd-threaded.mjs", r = e ?? _n(o, t), i2 = n && r && !et2(r, t), a = i2 ? await Zt(r) : r ?? Mn(o, t);
      return [i2 ? a : void 0, await Dn(a)];
    }
  };
});
var tt;
var nt;
var _e;
var Qt;
var Cn;
var Rn;
var Fn;
var Ae;
var A;
var K = E(() => {
  "use strict";
  Se();
  nt = false, _e = false, Qt = false, Cn = () => {
    if (typeof SharedArrayBuffer > "u") return false;
    try {
      return typeof MessageChannel < "u" && new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)), WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 5, 4, 1, 3, 1, 1, 10, 11, 1, 9, 0, 65, 0, 254, 16, 2, 0, 26, 11]));
    } catch {
      return false;
    }
  }, Rn = () => {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 30, 1, 28, 0, 65, 0, 253, 15, 253, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 186, 1, 26, 11]));
    } catch {
      return false;
    }
  }, Fn = () => {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 19, 1, 17, 0, 65, 1, 253, 15, 65, 2, 253, 15, 65, 3, 253, 15, 253, 147, 2, 11]));
    } catch {
      return false;
    }
  }, Ae = async (e) => {
    if (nt) return Promise.resolve();
    if (_e) throw new Error("multiple calls to 'initializeWebAssembly()' detected.");
    if (Qt) throw new Error("previous call to 'initializeWebAssembly()' failed.");
    _e = true;
    let t = e.initTimeout, n = e.numThreads;
    if (e.simd !== false) {
      if (e.simd === "relaxed") {
        if (!Fn()) throw new Error("Relaxed WebAssembly SIMD is not supported in the current environment.");
      } else if (!Rn()) throw new Error("WebAssembly SIMD is not supported in the current environment.");
    }
    let o = Cn();
    n > 1 && !o && (typeof self < "u" && !self.crossOriginIsolated && console.warn("env.wasm.numThreads is set to " + n + ", but this will not work unless you enable crossOriginIsolated mode. See https://web.dev/cross-origin-isolation-guide/ for more info."), console.warn("WebAssembly multi-threading is not supported in the current environment. Falling back to single-threading."), e.numThreads = n = 1);
    let r = e.wasmPaths, i2 = typeof r == "string" ? r : void 0, a = r?.mjs, s = a?.href ?? a, u = r?.wasm, f = u?.href ?? u, c = e.wasmBinary, [l, d] = await Kt(s, i2, n > 1), p = false, w = [];
    if (t > 0 && w.push(new Promise((b) => {
      setTimeout(() => {
        p = true, b();
      }, t);
    })), w.push(new Promise((b, O) => {
      let m = { numThreads: n };
      if (c) m.wasmBinary = c;
      else if (f || i2) m.locateFile = (h) => f ?? i2 + h;
      else if (s && s.indexOf("blob:") !== 0) m.locateFile = (h) => new URL(h, s).href;
      else if (l) {
        let h = Ue();
        h && (m.locateFile = (P) => h + P);
      }
      d(m).then((h) => {
        _e = false, nt = true, tt = h, b(), l && URL.revokeObjectURL(l);
      }, (h) => {
        _e = false, Qt = true, O(h);
      });
    })), await Promise.race(w), p) throw new Error(`WebAssembly backend initializing failed due to timeout: ${t}ms`);
  }, A = () => {
    if (nt && tt) return tt;
    throw new Error("WebAssembly is not initialized yet.");
  };
});
var F;
var pe;
var T;
var Me = E(() => {
  "use strict";
  K();
  F = (e, t) => {
    let n = A(), o = n.lengthBytesUTF8(e) + 1, r = n._malloc(o);
    return n.stringToUTF8(e, r, o), t.push(r), r;
  }, pe = (e, t, n, o) => {
    if (typeof e == "object" && e !== null) {
      if (n.has(e)) throw new Error("Circular reference in options");
      n.add(e);
    }
    Object.entries(e).forEach(([r, i2]) => {
      let a = t ? t + r : r;
      if (typeof i2 == "object") pe(i2, a + ".", n, o);
      else if (typeof i2 == "string" || typeof i2 == "number") o(a, i2.toString());
      else if (typeof i2 == "boolean") o(a, i2 ? "1" : "0");
      else throw new Error(`Can't handle extra config type: ${typeof i2}`);
    });
  }, T = (e) => {
    let t = A(), n = t.stackSave();
    try {
      let o = t.PTR_SIZE, r = t.stackAlloc(2 * o);
      t._OrtGetLastError(r, r + o);
      let i2 = Number(t.getValue(r, o === 4 ? "i32" : "i64")), a = t.getValue(r + o, "*"), s = a ? t.UTF8ToString(a) : "";
      throw new Error(`${e} ERROR_CODE: ${i2}, ERROR_MESSAGE: ${s}`);
    } finally {
      t.stackRestore(n);
    }
  };
});
var en;
var tn = E(() => {
  "use strict";
  K();
  Me();
  en = (e) => {
    let t = A(), n = 0, o = [], r = e || {};
    try {
      if (e?.logSeverityLevel === void 0) r.logSeverityLevel = 2;
      else if (typeof e.logSeverityLevel != "number" || !Number.isInteger(e.logSeverityLevel) || e.logSeverityLevel < 0 || e.logSeverityLevel > 4) throw new Error(`log serverity level is not valid: ${e.logSeverityLevel}`);
      if (e?.logVerbosityLevel === void 0) r.logVerbosityLevel = 0;
      else if (typeof e.logVerbosityLevel != "number" || !Number.isInteger(e.logVerbosityLevel)) throw new Error(`log verbosity level is not valid: ${e.logVerbosityLevel}`);
      e?.terminate === void 0 && (r.terminate = false);
      let i2 = 0;
      return e?.tag !== void 0 && (i2 = F(e.tag, o)), n = t._OrtCreateRunOptions(r.logSeverityLevel, r.logVerbosityLevel, !!r.terminate, i2), n === 0 && T("Can't create run options."), e?.extra !== void 0 && pe(e.extra, "", /* @__PURE__ */ new WeakSet(), (a, s) => {
        let u = F(a, o), f = F(s, o);
        t._OrtAddRunConfigEntry(n, u, f) !== 0 && T(`Can't set a run config entry: ${a} - ${s}.`);
      }), [n, o];
    } catch (i2) {
      throw n !== 0 && t._OrtReleaseRunOptions(n), o.forEach((a) => t._free(a)), i2;
    }
  };
});
var kn;
var Nn;
var Wn;
var De;
var Gn;
var nn;
var rn = E(() => {
  "use strict";
  K();
  Me();
  kn = (e) => {
    switch (e) {
      case "disabled":
        return 0;
      case "basic":
        return 1;
      case "extended":
        return 2;
      case "all":
        return 99;
      default:
        throw new Error(`unsupported graph optimization level: ${e}`);
    }
  }, Nn = (e) => {
    switch (e) {
      case "sequential":
        return 0;
      case "parallel":
        return 1;
      default:
        throw new Error(`unsupported execution mode: ${e}`);
    }
  }, Wn = (e) => {
    e.extra || (e.extra = {}), e.extra.session || (e.extra.session = {});
    let t = e.extra.session;
    t.use_ort_model_bytes_directly || (t.use_ort_model_bytes_directly = "1"), e.executionProviders && e.executionProviders.some((n) => (typeof n == "string" ? n : n.name) === "webgpu") && (e.enableMemPattern = false);
  }, De = (e, t, n, o) => {
    let r = F(t, o), i2 = F(n, o);
    A()._OrtAddSessionConfigEntry(e, r, i2) !== 0 && T(`Can't set a session config entry: ${t} - ${n}.`);
  }, Gn = async (e, t, n) => {
    for (let o of t) {
      let r = typeof o == "string" ? o : o.name, i2 = [];
      switch (r) {
        case "webnn":
          if (r = "WEBNN", typeof o != "string") {
            let l = o?.deviceType;
            l && De(e, "deviceType", l, n);
          }
          break;
        case "webgpu":
          if (r = "JS", typeof o != "string") {
            let c = o;
            if (c?.preferredLayout) {
              if (c.preferredLayout !== "NCHW" && c.preferredLayout !== "NHWC") throw new Error(`preferredLayout must be either 'NCHW' or 'NHWC': ${c.preferredLayout}`);
              De(e, "preferredLayout", c.preferredLayout, n);
            }
          }
          break;
        case "wasm":
        case "cpu":
          continue;
        default:
          throw new Error(`not supported execution provider: ${r}`);
      }
      let a = F(r, n), s = i2.length, u = 0, f = 0;
      if (s > 0) {
        u = A()._malloc(s * A().PTR_SIZE), n.push(u), f = A()._malloc(s * A().PTR_SIZE), n.push(f);
        for (let c = 0; c < s; c++) A().setValue(u + c * A().PTR_SIZE, i2[c][0], "*"), A().setValue(f + c * A().PTR_SIZE, i2[c][1], "*");
      }
      await A()._OrtAppendExecutionProvider(e, a, u, f, s) !== 0 && T(`Can't append execution provider: ${r}.`);
    }
  }, nn = async (e) => {
    let t = A(), n = 0, o = [], r = e || {};
    Wn(r);
    try {
      let i2 = kn(r.graphOptimizationLevel ?? "all"), a = Nn(r.executionMode ?? "sequential"), s = typeof r.logId == "string" ? F(r.logId, o) : 0, u = r.logSeverityLevel ?? 2;
      if (!Number.isInteger(u) || u < 0 || u > 4) throw new Error(`log serverity level is not valid: ${u}`);
      let f = r.logVerbosityLevel ?? 0;
      if (!Number.isInteger(f) || f < 0 || f > 4) throw new Error(`log verbosity level is not valid: ${f}`);
      let c = typeof r.optimizedModelFilePath == "string" ? F(r.optimizedModelFilePath, o) : 0;
      if (n = t._OrtCreateSessionOptions(i2, !!r.enableCpuMemArena, !!r.enableMemPattern, a, !!r.enableProfiling, 0, s, u, f, c), n === 0 && T("Can't create session options."), r.executionProviders && await Gn(n, r.executionProviders, o), r.enableGraphCapture !== void 0) {
        if (typeof r.enableGraphCapture != "boolean") throw new Error(`enableGraphCapture must be a boolean value: ${r.enableGraphCapture}`);
        De(n, "enableGraphCapture", r.enableGraphCapture.toString(), o);
      }
      if (r.freeDimensionOverrides) for (let [l, d] of Object.entries(r.freeDimensionOverrides)) {
        if (typeof l != "string") throw new Error(`free dimension override name must be a string: ${l}`);
        if (typeof d != "number" || !Number.isInteger(d) || d < 0) throw new Error(`free dimension override value must be a non-negative integer: ${d}`);
        let p = F(l, o);
        t._OrtAddFreeDimensionOverride(n, p, d) !== 0 && T(`Can't set a free dimension override: ${l} - ${d}.`);
      }
      return r.extra !== void 0 && pe(r.extra, "", /* @__PURE__ */ new WeakSet(), (l, d) => {
        De(n, l, d, o);
      }), [n, o];
    } catch (i2) {
      throw n !== 0 && t._OrtReleaseSessionOptions(n) !== 0 && T("Can't release session options."), o.forEach((a) => t._free(a)), i2;
    }
  };
});
var re;
var Ce;
var oe;
var on;
var sn;
var Re;
var Fe;
var an;
var rt = E(() => {
  "use strict";
  re = (e) => {
    switch (e) {
      case "int8":
        return 3;
      case "uint8":
        return 2;
      case "bool":
        return 9;
      case "int16":
        return 5;
      case "uint16":
        return 4;
      case "int32":
        return 6;
      case "uint32":
        return 12;
      case "float16":
        return 10;
      case "float32":
        return 1;
      case "float64":
        return 11;
      case "string":
        return 8;
      case "int64":
        return 7;
      case "uint64":
        return 13;
      case "int4":
        return 22;
      case "uint4":
        return 21;
      default:
        throw new Error(`unsupported data type: ${e}`);
    }
  }, Ce = (e) => {
    switch (e) {
      case 3:
        return "int8";
      case 2:
        return "uint8";
      case 9:
        return "bool";
      case 5:
        return "int16";
      case 4:
        return "uint16";
      case 6:
        return "int32";
      case 12:
        return "uint32";
      case 10:
        return "float16";
      case 1:
        return "float32";
      case 11:
        return "float64";
      case 8:
        return "string";
      case 7:
        return "int64";
      case 13:
        return "uint64";
      case 22:
        return "int4";
      case 21:
        return "uint4";
      default:
        throw new Error(`unsupported data type: ${e}`);
    }
  }, oe = (e, t) => {
    let n = [-1, 4, 1, 1, 2, 2, 4, 8, -1, 1, 2, 8, 4, 8, -1, -1, -1, -1, -1, -1, -1, 0.5, 0.5][e], o = typeof t == "number" ? t : t.reduce((r, i2) => r * i2, 1);
    return n > 0 ? Math.ceil(o * n) : void 0;
  }, on = (e) => {
    switch (e) {
      case "float16":
        return typeof Float16Array < "u" && Float16Array.from ? Float16Array : Uint16Array;
      case "float32":
        return Float32Array;
      case "uint8":
        return Uint8Array;
      case "int8":
        return Int8Array;
      case "uint16":
        return Uint16Array;
      case "int16":
        return Int16Array;
      case "int32":
        return Int32Array;
      case "bool":
        return Uint8Array;
      case "float64":
        return Float64Array;
      case "uint32":
        return Uint32Array;
      case "int64":
        return BigInt64Array;
      case "uint64":
        return BigUint64Array;
      default:
        throw new Error(`unsupported type: ${e}`);
    }
  }, sn = (e) => {
    switch (e) {
      case "verbose":
        return 0;
      case "info":
        return 1;
      case "warning":
        return 2;
      case "error":
        return 3;
      case "fatal":
        return 4;
      default:
        throw new Error(`unsupported logging level: ${e}`);
    }
  }, Re = (e) => e === "float32" || e === "float16" || e === "int32" || e === "int64" || e === "uint32" || e === "uint8" || e === "bool" || e === "uint4" || e === "int4", Fe = (e) => e === "float32" || e === "float16" || e === "int32" || e === "int64" || e === "uint32" || e === "uint64" || e === "int8" || e === "uint8" || e === "bool" || e === "uint4" || e === "int4", an = (e) => {
    switch (e) {
      case "none":
        return 0;
      case "cpu":
        return 1;
      case "cpu-pinned":
        return 2;
      case "texture":
        return 3;
      case "gpu-buffer":
        return 4;
      case "ml-tensor":
        return 5;
      default:
        throw new Error(`unsupported data location: ${e}`);
    }
  };
});
var me;
var ot = E(() => {
  "use strict";
  Te();
  me = async (e) => {
    if (typeof e == "string") if (false) try {
      let { readFile: t } = je("node:fs/promises");
      return new Uint8Array(await t(e));
    } catch (t) {
      if (t.code === "ERR_FS_FILE_TOO_LARGE") {
        let { createReadStream: n } = je("node:fs"), o = n(e), r = [];
        for await (let i2 of o) r.push(i2);
        return new Uint8Array(Buffer.concat(r));
      }
      throw t;
    }
    else {
      let t = await fetch(e);
      if (!t.ok) throw new Error(`failed to load external data file: ${e}`);
      let n = t.headers.get("Content-Length"), o = n ? parseInt(n, 10) : 0;
      if (o < 1073741824) return new Uint8Array(await t.arrayBuffer());
      {
        if (!t.body) throw new Error(`failed to load external data file: ${e}, no response body.`);
        let r = t.body.getReader(), i2;
        try {
          i2 = new ArrayBuffer(o);
        } catch (s) {
          if (s instanceof RangeError) {
            let u = Math.ceil(o / 65536);
            i2 = new WebAssembly.Memory({ initial: u, maximum: u }).buffer;
          } else throw s;
        }
        let a = 0;
        for (; ; ) {
          let { done: s, value: u } = await r.read();
          if (s) break;
          let f = u.byteLength;
          new Uint8Array(i2, a, f).set(u), a += f;
        }
        return new Uint8Array(i2, 0, o);
      }
    }
    else return e instanceof Blob ? new Uint8Array(await e.arrayBuffer()) : e instanceof Uint8Array ? e : new Uint8Array(e);
  };
});
var $n;
var Oe;
var Ie;
var se;
var zn;
var un;
var le;
var Pe;
var xe;
var fn;
var Le;
var ve;
var Be;
var Qe = E(() => {
  "use strict";
  tn();
  rn();
  rt();
  K();
  Me();
  ot();
  $n = (e, t) => {
    A()._OrtInit(e, t) !== 0 && T("Can't initialize onnxruntime.");
  }, Oe = async (e) => {
    $n(e.wasm.numThreads, sn(e.logLevel));
  }, Ie = async (e, t) => {
    A().asyncInit?.();
  }, se = /* @__PURE__ */ new Map(), zn = (e) => {
    let t = A(), n = t.stackSave();
    try {
      let o = t.PTR_SIZE, r = t.stackAlloc(2 * o);
      t._OrtGetInputOutputCount(e, r, r + o) !== 0 && T("Can't get session input/output count.");
      let a = o === 4 ? "i32" : "i64";
      return [Number(t.getValue(r, a)), Number(t.getValue(r + o, a))];
    } finally {
      t.stackRestore(n);
    }
  }, un = (e, t) => {
    let n = A(), o = n.stackSave(), r = 0;
    try {
      let i2 = n.PTR_SIZE, a = n.stackAlloc(2 * i2);
      n._OrtGetInputOutputMetadata(e, t, a, a + i2) !== 0 && T("Can't get session input/output metadata.");
      let u = Number(n.getValue(a, "*"));
      r = Number(n.getValue(a + i2, "*"));
      let f = n.HEAP32[r / 4];
      if (f === 0) return [u, 0];
      let c = n.HEAPU32[r / 4 + 1], l = [];
      for (let d = 0; d < c; d++) {
        let p = Number(n.getValue(r + 8 + d * i2, "*"));
        l.push(p !== 0 ? n.UTF8ToString(p) : Number(n.getValue(r + 8 + (d + c) * i2, "*")));
      }
      return [u, f, l];
    } finally {
      n.stackRestore(o), r !== 0 && n._OrtFree(r);
    }
  }, le = (e) => {
    let t = A(), n = t._malloc(e.byteLength);
    if (n === 0) throw new Error(`Can't create a session. failed to allocate a buffer of size ${e.byteLength}.`);
    return t.HEAPU8.set(e, n), [n, e.byteLength];
  }, Pe = async (e, t) => {
    let n, o, r = A();
    Array.isArray(e) ? [n, o] = e : e.buffer === r.HEAPU8.buffer ? [n, o] = [e.byteOffset, e.byteLength] : [n, o] = le(e);
    let i2 = 0, a = 0, s = 0, u = [], f = [], c = [];
    try {
      if ([a, u] = await nn(t), t?.externalData && r.mountExternalData) {
        let g = [];
        for (let S of t.externalData) {
          let B = typeof S == "string" ? S : S.path;
          g.push(me(typeof S == "string" ? S : S.data).then((D) => {
            r.mountExternalData(B, D);
          }));
        }
        await Promise.all(g);
      }
      for (let g of t?.executionProviders ?? []) if ((typeof g == "string" ? g : g.name) === "webnn") {
        if (r.shouldTransferToMLTensor = false, typeof g != "string") {
          let B = g, D = B?.context, _ = B?.gpuDevice, te = B?.deviceType, ue = B?.powerPreference;
          D ? r.currentContext = D : _ ? r.currentContext = await r.webnnCreateMLContext(_) : r.currentContext = await r.webnnCreateMLContext({ deviceType: te, powerPreference: ue });
        } else r.currentContext = await r.webnnCreateMLContext();
        break;
      }
      i2 = await r._OrtCreateSession(n, o, a), r.webgpuOnCreateSession?.(i2), i2 === 0 && T("Can't create a session."), r.jsepOnCreateSession?.(), r.currentContext && (r.webnnRegisterMLContext(i2, r.currentContext), r.currentContext = void 0, r.shouldTransferToMLTensor = true);
      let [l, d] = zn(i2), p = !!t?.enableGraphCapture, w = [], b = [], O = [], m = [], h = [];
      for (let g = 0; g < l; g++) {
        let [S, B, D] = un(i2, g);
        S === 0 && T("Can't get an input name."), f.push(S);
        let _ = r.UTF8ToString(S);
        w.push(_), O.push(B === 0 ? { name: _, isTensor: false } : { name: _, isTensor: true, type: Ce(B), shape: D });
      }
      for (let g = 0; g < d; g++) {
        let [S, B, D] = un(i2, g + l);
        S === 0 && T("Can't get an output name."), c.push(S);
        let _ = r.UTF8ToString(S);
        b.push(_), m.push(B === 0 ? { name: _, isTensor: false } : { name: _, isTensor: true, type: Ce(B), shape: D });
      }
      return se.set(i2, [i2, f, c, null, p, false]), [i2, w, b, O, m];
    } catch (l) {
      throw f.forEach((d) => r._OrtFree(d)), c.forEach((d) => r._OrtFree(d)), s !== 0 && r._OrtReleaseBinding(s) !== 0 && T("Can't release IO binding."), i2 !== 0 && r._OrtReleaseSession(i2) !== 0 && T("Can't release session."), l;
    } finally {
      r._free(n), a !== 0 && r._OrtReleaseSessionOptions(a) !== 0 && T("Can't release session options."), u.forEach((l) => r._free(l)), r.unmountExternalData?.();
    }
  }, xe = (e) => {
    let t = A(), n = se.get(e);
    if (!n) throw new Error(`cannot release session. invalid session id: ${e}`);
    let [o, r, i2, a, s] = n;
    a && (s && t._OrtClearBoundOutputs(a.handle) !== 0 && T("Can't clear bound outputs."), t._OrtReleaseBinding(a.handle) !== 0 && T("Can't release IO binding.")), t.jsepOnReleaseSession?.(e), t.webnnOnReleaseSession?.(e), t.webgpuOnReleaseSession?.(e), r.forEach((u) => t._OrtFree(u)), i2.forEach((u) => t._OrtFree(u)), t._OrtReleaseSession(o) !== 0 && T("Can't release session."), se.delete(e);
  }, fn = async (e, t, n, o, r, i2, a = false) => {
    if (!e) {
      t.push(0);
      return;
    }
    let s = A(), u = s.PTR_SIZE, f = e[0], c = e[1], l = e[3], d = l, p, w;
    if (f === "string" && (l === "gpu-buffer" || l === "ml-tensor")) throw new Error("String tensor is not supported on GPU.");
    if (a && l !== "gpu-buffer") throw new Error(`External buffer must be provided for input/output index ${i2} when enableGraphCapture is true.`);
    if (l === "gpu-buffer") {
      let m = e[2].gpuBuffer;
      w = oe(re(f), c);
      {
        let h = s.jsepRegisterBuffer;
        if (!h) throw new Error('Tensor location "gpu-buffer" is not supported without using WebGPU.');
        p = h(o, i2, m, w);
      }
    } else if (l === "ml-tensor") {
      let m = e[2].mlTensor;
      w = oe(re(f), c);
      let h = s.webnnRegisterMLTensor;
      if (!h) throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');
      p = h(o, m, re(f), c);
    } else {
      let m = e[2];
      if (Array.isArray(m)) {
        w = u * m.length, p = s._malloc(w), n.push(p);
        for (let h = 0; h < m.length; h++) {
          if (typeof m[h] != "string") throw new TypeError(`tensor data at index ${h} is not a string`);
          s.setValue(p + h * u, F(m[h], n), "*");
        }
      } else {
        let h = s.webnnIsGraphInput, P = s.webnnIsGraphOutput;
        if (f !== "string" && h && P) {
          let g = s.UTF8ToString(r);
          if (h(o, g) || P(o, g)) {
            let S = re(f);
            w = oe(S, c), d = "ml-tensor";
            let B = s.webnnCreateTemporaryTensor, D = s.webnnUploadTensor;
            if (!B || !D) throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');
            let _ = await B(o, S, c);
            D(_, new Uint8Array(m.buffer, m.byteOffset, m.byteLength)), p = _;
          } else w = m.byteLength, p = s._malloc(w), n.push(p), s.HEAPU8.set(new Uint8Array(m.buffer, m.byteOffset, w), p);
        } else w = m.byteLength, p = s._malloc(w), n.push(p), s.HEAPU8.set(new Uint8Array(m.buffer, m.byteOffset, w), p);
      }
    }
    let b = s.stackSave(), O = s.stackAlloc(4 * c.length);
    try {
      c.forEach((h, P) => s.setValue(O + P * u, h, u === 4 ? "i32" : "i64"));
      let m = s._OrtCreateTensor(re(f), p, w, O, c.length, an(d));
      m === 0 && T(`Can't create tensor for input/output. session=${o}, index=${i2}.`), t.push(m);
    } finally {
      s.stackRestore(b);
    }
  }, Le = async (e, t, n, o, r, i2) => {
    let a = A(), s = a.PTR_SIZE, u = se.get(e);
    if (!u) throw new Error(`cannot run inference. invalid session id: ${e}`);
    let f = u[0], c = u[1], l = u[2], d = u[3], p = u[4], w = u[5], b = t.length, O = o.length, m = 0, h = [], P = [], g = [], S = [], B = a.stackSave(), D = a.stackAlloc(b * s), _ = a.stackAlloc(b * s), te = a.stackAlloc(O * s), ue = a.stackAlloc(O * s);
    try {
      [m, h] = en(i2);
      for (let y = 0; y < b; y++) await fn(n[y], P, S, e, c[t[y]], t[y], p);
      for (let y = 0; y < O; y++) await fn(r[y], g, S, e, l[o[y]], b + o[y], p);
      for (let y = 0; y < b; y++) a.setValue(D + y * s, P[y], "*"), a.setValue(_ + y * s, c[t[y]], "*");
      for (let y = 0; y < O; y++) a.setValue(te + y * s, g[y], "*"), a.setValue(ue + y * s, l[o[y]], "*");
      a.jsepOnRunStart?.(f), a.webnnOnRunStart?.(f);
      let k;
      k = await a._OrtRun(f, _, D, b, ue, O, te, m), k !== 0 && T("failed to call OrtRun().");
      let $ = [], ut = [];
      for (let y = 0; y < O; y++) {
        let z = Number(a.getValue(te + y * s, "*"));
        if (z === g[y]) {
          $.push(r[y]);
          continue;
        }
        let ft = a.stackSave(), G = a.stackAlloc(4 * s), ne = false, L, M = 0;
        try {
          a._OrtGetTensorData(z, G, G + s, G + 2 * s, G + 3 * s) !== 0 && T(`Can't access output tensor data on index ${y}.`);
          let ze = s === 4 ? "i32" : "i64", he = Number(a.getValue(G, ze));
          M = a.getValue(G + s, "*");
          let ct = a.getValue(G + s * 2, "*"), Sn = Number(a.getValue(G + s * 3, ze)), H = [];
          for (let v = 0; v < Sn; v++) H.push(Number(a.getValue(ct + v * s, ze)));
          a._OrtFree(ct) !== 0 && T("Can't free memory for tensor dims.");
          let j = H.reduce((v, x2) => v * x2, 1);
          L = Ce(he);
          let fe = d?.outputPreferredLocations[o[y]];
          if (L === "string") {
            if (fe === "gpu-buffer" || fe === "ml-tensor") throw new Error("String tensor is not supported on GPU.");
            let v = [];
            for (let x2 = 0; x2 < j; x2++) {
              let V = a.getValue(M + x2 * s, "*"), ye = a.getValue(M + (x2 + 1) * s, "*"), dt = x2 === j - 1 ? void 0 : ye - V;
              v.push(a.UTF8ToString(V, dt));
            }
            $.push([L, H, v, "cpu"]);
          } else if (fe === "gpu-buffer" && j > 0) {
            let v = a.jsepGetBuffer;
            if (!v) throw new Error('preferredLocation "gpu-buffer" is not supported without using WebGPU.');
            let x2 = v(M), V = oe(he, j);
            if (V === void 0 || !Re(L)) throw new Error(`Unsupported data type: ${L}`);
            ne = true, $.push([L, H, { gpuBuffer: x2, download: a.jsepCreateDownloader(x2, V, L), dispose: () => {
              a._OrtReleaseTensor(z) !== 0 && T("Can't release tensor.");
            } }, "gpu-buffer"]);
          } else if (fe === "ml-tensor" && j > 0) {
            let v = a.webnnEnsureTensor, x2 = a.webnnIsGraphInputOutputTypeSupported;
            if (!v || !x2) throw new Error('preferredLocation "ml-tensor" is not supported without using WebNN.');
            if (oe(he, j) === void 0 || !Fe(L)) throw new Error(`Unsupported data type: ${L}`);
            if (!x2(e, L, false)) throw new Error(`preferredLocation "ml-tensor" for ${L} output is not supported by current WebNN Context.`);
            let ye = await v(e, M, he, H, false);
            ne = true, $.push([L, H, { mlTensor: ye, download: a.webnnCreateMLTensorDownloader(M, L), dispose: () => {
              a.webnnReleaseTensorId(M), a._OrtReleaseTensor(z);
            } }, "ml-tensor"]);
          } else if (fe === "ml-tensor-cpu-output" && j > 0) {
            let v = a.webnnCreateMLTensorDownloader(M, L)(), x2 = $.length;
            ne = true, ut.push((async () => {
              let V = [x2, await v];
              return a.webnnReleaseTensorId(M), a._OrtReleaseTensor(z), V;
            })()), $.push([L, H, [], "cpu"]);
          } else {
            let v = on(L), x2 = new v(j);
            new Uint8Array(x2.buffer, x2.byteOffset, x2.byteLength).set(a.HEAPU8.subarray(M, M + x2.byteLength)), $.push([L, H, x2, "cpu"]);
          }
        } finally {
          a.stackRestore(ft), L === "string" && M && a._free(M), ne || a._OrtReleaseTensor(z);
        }
      }
      d && !p && (a._OrtClearBoundOutputs(d.handle) !== 0 && T("Can't clear bound outputs."), se.set(e, [f, c, l, d, p, false]));
      for (let [y, z] of await Promise.all(ut)) $[y][2] = z;
      return $;
    } finally {
      a.webnnOnRunEnd?.(f), a.stackRestore(B), P.forEach((k) => a._OrtReleaseTensor(k)), g.forEach((k) => a._OrtReleaseTensor(k)), S.forEach((k) => a._free(k)), m !== 0 && a._OrtReleaseRunOptions(m), h.forEach((k) => a._free(k));
    }
  }, ve = (e) => {
    let t = A(), n = se.get(e);
    if (!n) throw new Error("invalid session id");
    let o = n[0], r = t._OrtEndProfiling(o);
    r === 0 && T("Can't get an profile file name."), t._OrtFree(r);
  }, Be = (e) => {
    let t = [];
    for (let n of e) {
      let o = n[2];
      !Array.isArray(o) && "buffer" in o && t.push(o.buffer);
    }
    return t;
  };
});
var ee;
var N;
var we;
var Ne;
var We;
var ke;
var st;
var at;
var ae;
var ie;
var jn;
var cn;
var dn;
var ln;
var pn;
var mn;
var wn;
var hn;
var it = E(() => {
  "use strict";
  X();
  Qe();
  K();
  Se();
  ee = () => !!I.wasm.proxy && typeof document < "u", we = false, Ne = false, We = false, at = /* @__PURE__ */ new Map(), ae = (e, t) => {
    let n = at.get(e);
    n ? n.push(t) : at.set(e, [t]);
  }, ie = () => {
    if (we || !Ne || We || !N) throw new Error("worker not ready");
  }, jn = (e) => {
    switch (e.data.type) {
      case "init-wasm":
        we = false, e.data.err ? (We = true, st[1](e.data.err)) : (Ne = true, st[0]()), ke && (URL.revokeObjectURL(ke), ke = void 0);
        break;
      case "init-ep":
      case "copy-from":
      case "create":
      case "release":
      case "run":
      case "end-profiling": {
        let t = at.get(e.data.type);
        e.data.err ? t.shift()[1](e.data.err) : t.shift()[0](e.data.out);
        break;
      }
      default:
    }
  }, cn = async () => {
    if (!Ne) {
      if (we) throw new Error("multiple calls to 'initWasm()' detected.");
      if (We) throw new Error("previous call to 'initWasm()' failed.");
      if (we = true, ee()) return new Promise((e, t) => {
        N?.terminate(), Xt().then(([n, o]) => {
          try {
            N = o, N.onerror = (i2) => t(i2), N.onmessage = jn, st = [e, t];
            let r = { type: "init-wasm", in: I };
            if (!r.in.wasm.wasmPaths && n) {
              let i2 = Ue();
              i2 && (r.in.wasm.wasmPaths = i2);
            }
            N.postMessage(r), ke = n;
          } catch (r) {
            t(r);
          }
        }, t);
      });
      try {
        await Ae(I.wasm), await Oe(I), Ne = true;
      } catch (e) {
        throw We = true, e;
      } finally {
        we = false;
      }
    }
  }, dn = async (e) => {
    if (ee()) return ie(), new Promise((t, n) => {
      ae("init-ep", [t, n]);
      let o = { type: "init-ep", in: { epName: e, env: I } };
      N.postMessage(o);
    });
    await Ie(I, e);
  }, ln = async (e) => ee() ? (ie(), new Promise((t, n) => {
    ae("copy-from", [t, n]);
    let o = { type: "copy-from", in: { buffer: e } };
    N.postMessage(o, [e.buffer]);
  })) : le(e), pn = async (e, t) => {
    if (ee()) {
      if (t?.preferredOutputLocation) throw new Error('session option "preferredOutputLocation" is not supported for proxy.');
      return ie(), new Promise((n, o) => {
        ae("create", [n, o]);
        let r = { type: "create", in: { model: e, options: { ...t } } }, i2 = [];
        e instanceof Uint8Array && i2.push(e.buffer), N.postMessage(r, i2);
      });
    } else return Pe(e, t);
  }, mn = async (e) => {
    if (ee()) return ie(), new Promise((t, n) => {
      ae("release", [t, n]);
      let o = { type: "release", in: e };
      N.postMessage(o);
    });
    xe(e);
  }, wn = async (e, t, n, o, r, i2) => {
    if (ee()) {
      if (n.some((a) => a[3] !== "cpu")) throw new Error("input tensor on GPU is not supported for proxy.");
      if (r.some((a) => a)) throw new Error("pre-allocated output tensor is not supported for proxy.");
      return ie(), new Promise((a, s) => {
        ae("run", [a, s]);
        let u = n, f = { type: "run", in: { sessionId: e, inputIndices: t, inputs: u, outputIndices: o, options: i2 } };
        N.postMessage(f, Be(u));
      });
    } else return Le(e, t, n, o, r, i2);
  }, hn = async (e) => {
    if (ee()) return ie(), new Promise((t, n) => {
      ae("end-profiling", [t, n]);
      let o = { type: "end-profiling", in: e };
      N.postMessage(o);
    });
    ve(e);
  };
});
var yn;
var Vn;
var Ge;
var bn = E(() => {
  "use strict";
  X();
  it();
  rt();
  Te();
  ot();
  yn = (e, t) => {
    switch (e.location) {
      case "cpu":
        return [e.type, e.dims, e.data, "cpu"];
      case "gpu-buffer":
        return [e.type, e.dims, { gpuBuffer: e.gpuBuffer }, "gpu-buffer"];
      case "ml-tensor":
        return [e.type, e.dims, { mlTensor: e.mlTensor }, "ml-tensor"];
      default:
        throw new Error(`invalid data location: ${e.location} for ${t()}`);
    }
  }, Vn = (e) => {
    switch (e[3]) {
      case "cpu":
        return new W(e[0], e[2], e[1]);
      case "gpu-buffer": {
        let t = e[0];
        if (!Re(t)) throw new Error(`not supported data type: ${t} for deserializing GPU tensor`);
        let { gpuBuffer: n, download: o, dispose: r } = e[2];
        return W.fromGpuBuffer(n, { dataType: t, dims: e[1], download: o, dispose: r });
      }
      case "ml-tensor": {
        let t = e[0];
        if (!Fe(t)) throw new Error(`not supported data type: ${t} for deserializing MLTensor tensor`);
        let { mlTensor: n, download: o, dispose: r } = e[2];
        return W.fromMLTensor(n, { dataType: t, dims: e[1], download: o, dispose: r });
      }
      default:
        throw new Error(`invalid data location: ${e[3]}`);
    }
  }, Ge = class {
    async fetchModelAndCopyToWasmMemory(t) {
      return ln(await me(t));
    }
    async loadModel(t, n) {
      J();
      let o;
      typeof t == "string" ? o = await this.fetchModelAndCopyToWasmMemory(t) : o = t, [this.sessionId, this.inputNames, this.outputNames, this.inputMetadata, this.outputMetadata] = await pn(o, n), Z();
    }
    async dispose() {
      return mn(this.sessionId);
    }
    async run(t, n, o) {
      J();
      let r = [], i2 = [];
      Object.entries(t).forEach((d) => {
        let p = d[0], w = d[1], b = this.inputNames.indexOf(p);
        if (b === -1) throw new Error(`invalid input '${p}'`);
        r.push(w), i2.push(b);
      });
      let a = [], s = [];
      Object.entries(n).forEach((d) => {
        let p = d[0], w = d[1], b = this.outputNames.indexOf(p);
        if (b === -1) throw new Error(`invalid output '${p}'`);
        a.push(w), s.push(b);
      });
      let u = r.map((d, p) => yn(d, () => `input "${this.inputNames[i2[p]]}"`)), f = a.map((d, p) => d ? yn(d, () => `output "${this.outputNames[s[p]]}"`) : null), c = await wn(this.sessionId, i2, u, s, f, o), l = {};
      for (let d = 0; d < c.length; d++) l[this.outputNames[s[d]]] = a[d] ?? Vn(c[d]);
      return Z(), l;
    }
    startProfiling() {
    }
    endProfiling() {
      hn(this.sessionId);
    }
  };
});
var En = {};
Ve(En, { OnnxruntimeWebAssemblyBackend: () => $e, initializeFlags: () => gn, wasmBackend: () => Yn });
var gn;
var $e;
var Yn;
var Tn = E(() => {
  "use strict";
  X();
  it();
  bn();
  gn = () => {
    (typeof I.wasm.initTimeout != "number" || I.wasm.initTimeout < 0) && (I.wasm.initTimeout = 0);
    let e = I.wasm.simd;
    if (typeof e != "boolean" && e !== void 0 && e !== "fixed" && e !== "relaxed" && (console.warn(`Property "env.wasm.simd" is set to unknown value "${e}". Reset it to \`false\` and ignore SIMD feature checking.`), I.wasm.simd = false), typeof I.wasm.proxy != "boolean" && (I.wasm.proxy = false), typeof I.wasm.trace != "boolean" && (I.wasm.trace = false), typeof I.wasm.numThreads != "number" || !Number.isInteger(I.wasm.numThreads) || I.wasm.numThreads <= 0) if (typeof self < "u" && !self.crossOriginIsolated) I.wasm.numThreads = 1;
    else {
      let t = typeof navigator > "u" ? je("node:os").cpus().length : navigator.hardwareConcurrency;
      I.wasm.numThreads = Math.min(4, Math.ceil((t || 1) / 2));
    }
  }, $e = class {
    async init(t) {
      gn(), await cn(), await dn(t);
    }
    async createInferenceSessionHandler(t, n) {
      let o = new Ge();
      return await o.loadModel(t, n), o;
    }
  }, Yn = new $e();
});
X();
X();
X();
var $t = "1.22.0";
{
  let e = (Tn(), lt(En)).wasmBackend;
  ce("cpu", e, 10), ce("wasm", e, 10);
}
Object.defineProperty(I.versions, "web", { value: $t, enumerable: true });

// ../../knowledge/sha256.mjs
async function sha256(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ../passage-qa/assets.mjs
var hashes = { "ort.wasm": "71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4", "vocab.txt": "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3", "model.int8.onnx": "713c8d573fb380c729bf2cc2638fde12b5afb51527ba72a2eddeb2cdde924e28" };

// ../passage-qa/tokenizer.mjs
function wordPiece(vocabulary) {
  const vocab = new Map(vocabulary.trimEnd().split("\n").map((token, i2) => [token, i2]));
  const special = Object.fromEntries(["PAD", "UNK", "CLS", "SEP"].map((key) => [key, vocab.get("[" + key + "]")]));
  if (vocab.size !== 30522 || special.PAD !== 0 || special.UNK !== 100 || special.CLS !== 101 || special.SEP !== 102) {
    throw Error("Invalid MiniLM vocabulary");
  }
  function pieces(text) {
    const output = [];
    for (const { 0: word, index } of text.matchAll(/\p{Script=Han}|(?:[\p{L}\p{N}\p{M}](?!\p{Script=Han}))+|[^\s\p{Cc}\p{Cf}]/gu)) {
      const normalized = [], offsets = [];
      let start = index;
      for (const char of word) {
        const end = start + char.length;
        const lowered = char.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
        if (!lowered && offsets.length) offsets.at(-1)[1] = end;
        for (const part2 of lowered) {
          normalized.push(part2);
          offsets.push([start, end]);
        }
        start = end;
      }
      if (!normalized.length) continue;
      const part = [];
      let at2 = 0;
      while (at2 < normalized.length && normalized.length <= 100) {
        let end = normalized.length, id;
        while (end > at2) {
          id = vocab.get((at2 ? "##" : "") + normalized.slice(at2, end).join(""));
          if (id !== void 0) break;
          end--;
        }
        if (id === void 0) break;
        part.push({ id, start: offsets[at2][0], end: offsets[end - 1][1] });
        at2 = end;
      }
      if (at2 === normalized.length) output.push(...part);
      else output.push({ id: special.UNK, start: index, end: index + word.length });
    }
    return output;
  }
  return { pieces, special };
}

// ../passage-qa/index.mjs
var MAX_PASSAGES = 6;
var MAX_CONTEXT = 16e3;
var MAX_SEQUENCE = 384;
var MAX_QUESTION = 64;
var MAX_WINDOWS = 12;
var BATCH = 4;
var OVERLAP = 96;
var MAX_ANSWER = 28;
var MAX_SPAN = 240;
var DEFAULT_MARGIN = 10;
var CONFLICT_MARGIN = 2;
var names = Object.keys(hashes);
var decoder = new TextDecoder("utf-8", { fatal: true });
var textField = (value, bound) => typeof value === "string" && value.trim() && value.length <= bound;
var abstain = (reason, margin) => ({ status: "abstained", reason, ...Number.isFinite(margin) && { margin } });
async function unpack(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 8e7) throw TypeError("Expected a bounded local passage QA ZIP");
  let expanded = 0;
  const files = unzipSync(bytes, { filter(entry) {
    expanded += entry.originalSize;
    if (expanded > 8e7) throw Error("Passage QA ZIP expansion exceeds its budget");
    return names.includes(entry.name);
  } });
  await Promise.all(names.map(async (name) => {
    if (!files[name] || await sha256(files[name]) !== hashes[name]) throw Error("Passage QA ZIP digest mismatch for " + name);
  }));
  return files;
}
function eligible({ question, passages }) {
  return textField(question, 512) && Array.isArray(passages) && passages.length > 0 && passages.length <= MAX_PASSAGES && passages.every((p) => textField(p?.id, 200) && textField(p.text, MAX_CONTEXT) && textField(p.source, 1e3) && (p.title === void 0 || textField(p.title, 1e3)) && (p.url === void 0 || textField(p.url, 2e3))) && new Set(passages.map((p) => p.id)).size === passages.length && passages.reduce((size, p) => size + p.text.length, 0) <= MAX_CONTEXT;
}
var numericTokens = (text) => new Set(text.toLowerCase().match(/\b[0-9]+\b/gu) ?? []);
function carriesNumbers(question, passage) {
  const numbers = numericTokens(passage);
  return [...numericTokens(question)].every((number) => numbers.has(number));
}
function plausibleSpan(question, answer) {
  const q2 = question.trim().toLowerCase();
  if (/^(?:in )?what year\b/u.test(q2)) return /\b[0-9]{3,4}\b/u.test(answer);
  if (/^when\b|^what date\b/u.test(q2)) {
    return /[0-9]|\b(?:century|centuries|during|before|after|spring|summer|autumn|winter|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)\b/iu.test(answer);
  }
  return /[\p{L}\p{N}]/u.test(answer);
}
function windowsFor(tokenize, query, passages, question) {
  const width = MAX_SEQUENCE - query.length - 3, windows = [];
  for (const passage of passages) {
    if (!carriesNumbers(question, passage.text)) continue;
    const words = tokenize.pieces(passage.text);
    for (let start = 0; start < words.length; ) {
      const block = words.slice(start, start + width);
      windows.push({ block, passage });
      if (windows.length > MAX_WINDOWS) return null;
      if (start + width >= words.length) break;
      start += width - OVERLAP;
    }
  }
  return windows;
}
function encodeBatch(batch, query, special) {
  const prefix = [special.CLS, ...query.map((piece) => piece.id), special.SEP];
  const width = prefix.length + Math.max(...batch.map((item) => item.block.length)) + 1;
  const dims = [batch.length, width];
  const ids = new BigInt64Array(batch.length * width), masks = ids.slice(), segments = ids.slice();
  for (const [i2, { block }] of batch.entries()) {
    const base = i2 * width;
    let cursor = base;
    for (const id of prefix) ids[cursor++] = BigInt(id);
    for (const { id } of block) ids[cursor++] = BigInt(id);
    ids[cursor++] = BigInt(special.SEP);
    masks.fill(1n, base, cursor);
    segments.fill(1n, base + prefix.length, cursor);
  }
  return { width, first: prefix.length, inputs: {
    input_ids: new W("int64", ids, dims),
    attention_mask: new W("int64", masks, dims),
    token_type_ids: new W("int64", segments, dims)
  } };
}
function bestSpan(startLogits, endLogits, { block, passage }, base, first, question) {
  const noAnswer = startLogits[base] + endLogits[base];
  let best = null;
  for (let start = 0; start < block.length; start++) {
    const offset = block[start].start;
    for (let end = start; end < Math.min(block.length, start + MAX_ANSWER); end++) {
      const last = block[end].end;
      if (last - offset > MAX_SPAN) break;
      const margin = startLogits[base + first + start] + endLogits[base + first + end] - noAnswer;
      if (!Number.isFinite(margin) || best && margin <= best.margin) continue;
      const text = passage.text.slice(offset, last);
      if (plausibleSpan(question, text)) best = { passage, start: offset, end: last, text, margin };
    }
  }
  return best;
}
var wasmInitialized = false;
async function openPassageQA({ assets, minimumMargin = DEFAULT_MARGIN } = {}) {
  if (!Number.isFinite(minimumMargin) || minimumMargin < -40 || minimumMargin > 40) {
    throw RangeError("Invalid passage QA answer margin");
  }
  const files = await unpack(assets);
  const tokenize = wordPiece(decoder.decode(files["vocab.txt"]));
  if (!wasmInitialized) {
    I.wasm.numThreads = 1;
    I.wasm.proxy = false;
    I.wasm.wasmBinary = files["ort.wasm"];
    wasmInitialized = true;
  }
  const session = await Ln.create(files["model.int8.onnx"], { executionProviders: ["wasm"] });
  let closed = false, pending = Promise.resolve();
  async function run(input, signal) {
    signal?.throwIfAborted();
    if (!eligible(input ?? {})) return abstain("input-budget");
    const { question, passages } = input, query = tokenize.pieces(question);
    if (!query.length || query.length > MAX_QUESTION) return abstain("question-budget");
    const windows = windowsFor(tokenize, query, passages, question);
    if (!windows) return abstain("passage-budget");
    if (!windows.length) return abstain("missing-context");
    const results = [];
    for (let at2 = 0; at2 < windows.length; at2 += BATCH) {
      signal?.throwIfAborted();
      const batch = windows.slice(at2, at2 + BATCH);
      const { first, width, inputs } = encodeBatch(batch, query, tokenize.special);
      const output = await session.run(inputs);
      signal?.throwIfAborted();
      for (const [i2, window2] of batch.entries()) {
        const candidate = bestSpan(output.start_logits.data, output.end_logits.data, window2, i2 * width, first, question);
        if (candidate) results.push(candidate);
      }
    }
    results.sort((a, b) => b.margin - a.margin);
    const best = results[0];
    if (!best || best.margin < minimumMargin) return abstain("low-margin", best?.margin);
    const conflicting = results.find((item) => item.passage.id !== best.passage.id && item.text.normalize("NFC").toLowerCase() !== best.text.normalize("NFC").toLowerCase() && item.margin >= minimumMargin && best.margin - item.margin < CONFLICT_MARGIN);
    if (conflicting) return abstain("conflicting-passages", best.margin);
    const { id: passageId, source, title, url } = best.passage;
    return {
      status: "answered",
      answer: best.text,
      margin: best.margin,
      confidence: 1 / (1 + Math.exp(-(best.margin - minimumMargin))),
      evidence: {
        passageId,
        source,
        ...title && { title },
        ...url && { url },
        start: best.start,
        end: best.end,
        text: best.text
      }
    };
  }
  return {
    answer(input, { signal } = {}) {
      if (closed) throw Error("Passage QA is closed");
      const operation = pending.then(() => run(input, signal));
      pending = operation.catch(() => {
      });
      return operation;
    },
    async close() {
      if (closed) return;
      closed = true;
      await pending;
      await session.release();
    }
  };
}

// <stdin>
function openPassageQA2(options = {}) {
  return openPassageQA({ minimumMargin: 14, ...options });
}
export {
  openPassageQA2 as openPassageQA
};
/*!
 * ONNX Runtime Web v1.22.0
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */

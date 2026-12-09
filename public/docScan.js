/* สแกนเอกสารจากรูปถ่ายในเบราว์เซอร์ — หาขอบกระดาษ ดัดให้ตรง ปรับสีแบบเครื่องสแกน แล้วรวมเป็น PDF
   ทำงานในเครื่องผู้ใช้ทั้งหมด ไม่ส่งรูปไปที่ไหนจนกว่าจะกดแนบ/ส่ง AI
   ฟังก์ชันคำนวณล้วนไม่แตะ DOM เทสใน node ได้ (test/doc_scan.test.js) */
(function (root) {
  'use strict';

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function grayOf(rgba, w, h) {
    var g = new Uint8ClampedArray(w * h);
    for (var i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000;
    return g;
  }

  function otsu(gray) {
    var hist = new Array(256).fill(0), n = gray.length, sum = 0, i;
    for (i = 0; i < n; i++) hist[gray[i]]++;
    for (i = 0; i < 256; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, best = 0, t = 128;
    for (i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      var wF = n - wB; if (!wF) break;
      sumB += i * hist[i];
      var mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; t = i; }
    }
    return t;
  }

  function quadArea(q) {
    var a = 0;
    for (var i = 0; i < 4; i++) { var p = q[i], r = q[(i + 1) % 4]; a += p.x * r.y - r.x * p.y; }
    return Math.abs(a) / 2;
  }

  function isConvex(q) {
    var sign = 0;
    for (var i = 0; i < 4; i++) {
      var a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      var z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(z) < 1e-9) return false;
      var s = z > 0 ? 1 : -1;
      if (sign && s !== sign) return false;
      sign = s;
    }
    return true;
  }

  function fullQuad(w, h) { return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]; }

  /* หาขอบกระดาษ: กระดาษคือก้อนสว่างที่ใหญ่ที่สุด แล้วเอามุมจากจุดสุดขั้ว (x+y, x−y)
     ไม่เจอหรือดูไม่น่าใช่กระดาษ = คืนทั้งภาพ (found:false) ให้คนลากมุมเอง */
  function detectQuad(rgba, w, h) {
    var gray = grayOf(rgba, w, h), t = otsu(gray), n = w * h;
    var label = new Int32Array(n), stack = new Int32Array(n), best = 0, bestId = 0, id = 0;
    for (var s = 0; s < n; s++) {
      if (label[s] || gray[s] <= t) continue;
      id++; var sp = 0, size = 0; stack[sp++] = s; label[s] = id;
      while (sp) {
        var p = stack[--sp]; size++;
        var x = p % w, y = (p - x) / w;
        if (x > 0 && !label[p - 1] && gray[p - 1] > t) { label[p - 1] = id; stack[sp++] = p - 1; }
        if (x < w - 1 && !label[p + 1] && gray[p + 1] > t) { label[p + 1] = id; stack[sp++] = p + 1; }
        if (y > 0 && !label[p - w] && gray[p - w] > t) { label[p - w] = id; stack[sp++] = p - w; }
        if (y < h - 1 && !label[p + w] && gray[p + w] > t) { label[p + w] = id; stack[sp++] = p + w; }
      }
      if (size > best) { best = size; bestId = id; }
    }
    if (!bestId || best < n * 0.12) return { quad: fullQuad(w, h), found: false };
    var tl = null, tr = null, br = null, bl = null, mTl = Infinity, mBr = -Infinity, mTr = -Infinity, mBl = Infinity;
    for (var q = 0; q < n; q++) {
      if (label[q] !== bestId) continue;
      var qx = q % w, qy = (q - qx) / w, sum = qx + qy, diff = qx - qy;
      if (sum < mTl) { mTl = sum; tl = { x: qx, y: qy }; }
      if (sum > mBr) { mBr = sum; br = { x: qx + 1, y: qy + 1 }; }
      if (diff > mTr) { mTr = diff; tr = { x: qx + 1, y: qy }; }
      if (diff < mBl) { mBl = diff; bl = { x: qx, y: qy + 1 }; }
    }
    var quad = [tl, tr, br, bl], area = quadArea(quad);
    if (!isConvex(quad) || area < n * 0.15) return { quad: fullQuad(w, h), found: false };
    return { quad: quad, found: area < n * 0.97 };
  }

  /* homography ที่พา (0,0)(W,0)(W,H)(0,H) ไปหา quad ในภาพต้นฉบับ */
  function homography(W, H, q) {
    var src = [[0, 0], [W, 0], [W, H], [0, H]], A = [], i;
    for (i = 0; i < 4; i++) {
      var u = src[i][0], v = src[i][1], x = q[i].x, y = q[i].y;
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
    }
    for (var c = 0; c < 8; c++) {
      var piv = c;
      for (var r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      var tmp = A[c]; A[c] = A[piv]; A[piv] = tmp;
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (r = 0; r < 8; r++) {
        if (r === c) continue;
        var f = A[r][c] / A[c][c];
        for (var k = c; k < 9; k++) A[r][k] -= f * A[c][k];
      }
    }
    var hm = [];
    for (i = 0; i < 8; i++) hm.push(A[i][8] / A[i][i]);
    hm.push(1);
    return hm;
  }

  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  /* ขนาดผลลัพธ์จากความยาวขอบ จำกัดด้านยาวไม่เกิน maxSide */
  function outputSize(q, maxSide) {
    var W = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
    var k = Math.min(1, (maxSide || 2000) / Math.max(W, H, 1));
    return { w: Math.max(1, Math.round(W * k)), h: Math.max(1, Math.round(H * k)) };
  }

  /* ดัดภาพ quad ให้เป็นสี่เหลี่ยมตรง (bilinear) */
  function warp(rgba, sw, sh, q, W, H) {
    var hm = homography(W, H, q), out = new Uint8ClampedArray(W * H * 4);
    if (!hm) return out;
    for (var v = 0; v < H; v++) {
      for (var u = 0; u < W; u++) {
        var uc = u + 0.5, vc = v + 0.5, d = hm[6] * uc + hm[7] * vc + 1;
        var x = (hm[0] * uc + hm[1] * vc + hm[2]) / d - 0.5, y = (hm[3] * uc + hm[4] * vc + hm[5]) / d - 0.5;
        x = clamp(x, 0, sw - 1); y = clamp(y, 0, sh - 1);
        var x0 = x | 0, y0 = y | 0, x1 = Math.min(x0 + 1, sw - 1), y1 = Math.min(y0 + 1, sh - 1), fx = x - x0, fy = y - y0;
        var a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4, c = (y1 * sw + x0) * 4, e = (y1 * sw + x1) * 4, o = (v * W + u) * 4;
        for (var ch = 0; ch < 3; ch++) {
          var top = rgba[a + ch] + (rgba[b + ch] - rgba[a + ch]) * fx, bot = rgba[c + ch] + (rgba[e + ch] - rgba[c + ch]) * fx;
          out[o + ch] = top + (bot - top) * fy;
        }
        out[o + 3] = 255;
      }
    }
    return out;
  }

  /* ความสว่างของ "พื้นกระดาษ" รายจุด: percentile 90 ต่อบล็อก แล้วเกลี่ย — ใช้ลบเงาและแก้สีเหลือง */
  function backgroundMap(gray, w, h) {
    var B = 32, bw = Math.ceil(w / B), bh = Math.ceil(h / B), grid = new Float32Array(bw * bh), hist = new Int32Array(256);
    for (var by = 0; by < bh; by++) for (var bx = 0; bx < bw; bx++) {
      hist.fill(0); var cnt = 0;
      for (var y = by * B; y < Math.min(h, by * B + B); y++) for (var x = bx * B; x < Math.min(w, bx * B + B); x++) { hist[gray[y * w + x]]++; cnt++; }
      var target = cnt * 0.9, acc = 0, val = 255;
      for (var i = 0; i < 256; i++) { acc += hist[i]; if (acc >= target) { val = i; break; } }
      grid[by * bw + bx] = val;
    }
    // บล็อกที่มีแต่ตัวหนังสือ/ตราประทับจะมืด เอาค่าสว่างสุดของเพื่อนบ้านมาแทน แล้วค่อยเกลี่ยเรียบ
    var mx = new Float32Array(grid.length), sm = new Float32Array(grid.length);
    for (by = 0; by < bh; by++) for (bx = 0; bx < bw; bx++) {
      var m = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var yy = by + dy, xx = bx + dx; if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue;
        m = Math.max(m, grid[yy * bw + xx]);
      }
      mx[by * bw + bx] = m;
    }
    for (by = 0; by < bh; by++) for (bx = 0; bx < bw; bx++) {
      var s = 0, k = 0;
      for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) {
        yy = by + dy; xx = bx + dx; if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue;
        s += mx[yy * bw + xx]; k++;
      }
      sm[by * bw + bx] = Math.max(40, s / k);
    }
    return { grid: sm, bw: bw, bh: bh, B: B };
  }

  function bgAt(bg, x, y) {
    var gx = clamp(x / bg.B - 0.5, 0, bg.bw - 1), gy = clamp(y / bg.B - 0.5, 0, bg.bh - 1);
    var x0 = gx | 0, y0 = gy | 0, x1 = Math.min(x0 + 1, bg.bw - 1), y1 = Math.min(y0 + 1, bg.bh - 1), fx = gx - x0, fy = gy - y0, g = bg.grid;
    var top = g[y0 * bg.bw + x0] + (g[y0 * bg.bw + x1] - g[y0 * bg.bw + x0]) * fx;
    var bot = g[y1 * bg.bw + x0] + (g[y1 * bg.bw + x1] - g[y1 * bg.bw + x0]) * fx;
    return top + (bot - top) * fy;
  }

  /* mode: 'bw' ขาวดำแบบสแกน · 'color' สีแต่พื้นขาว · 'none' ไม่ปรับ — แก้ rgba ในที่ */
  function enhance(rgba, w, h, mode) {
    if (mode !== 'bw' && mode !== 'color') return rgba;
    var gray = grayOf(rgba, w, h), bg = backgroundMap(gray, w, h);
    var lo = mode === 'bw' ? 0.5 : 0.35, hi = 0.9;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var p = y * w + x, o = p * 4, b = bgAt(bg, x, y);
      if (mode === 'bw') {
        var v = clamp((gray[p] / b - lo) / (hi - lo), 0, 1);
        var g = Math.round(255 * Math.pow(v, 1.6));
        rgba[o] = rgba[o + 1] = rgba[o + 2] = g;
      } else {
        for (var c = 0; c < 3; c++) rgba[o + c] = Math.round(255 * clamp((rgba[o + c] / b - lo) / (hi - lo), 0, 1));
      }
    }
    return rgba;
  }

  function rotate90(rgba, w, h, turns) {
    turns = ((turns % 4) + 4) % 4;
    if (!turns) return { data: rgba, w: w, h: h };
    var nw = turns % 2 ? h : w, nh = turns % 2 ? w : h, out = new Uint8ClampedArray(rgba.length);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var nx, ny;
      if (turns === 1) { nx = h - 1 - y; ny = x; } else if (turns === 2) { nx = w - 1 - x; ny = h - 1 - y; } else { nx = y; ny = w - 1 - x; }
      var s = (y * w + x) * 4, d = (ny * nw + nx) * 4;
      out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; out[d + 3] = rgba[s + 3];
    }
    return { data: out, w: nw, h: nh };
  }

  /* PDF จากภาพ JPEG หน้าละใบ — ไม่พึ่งไลบรารีภายนอก ขนาดหน้าเท่า A4 ตามด้านยาวของภาพ */
  function buildPdf(pages) {
    var chunks = [], offset = 0, offsets = [];
    function ascii(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }
    function push(b) { if (typeof b === 'string') b = ascii(b); chunks.push(b); offset += b.length; }
    function obj(n, body) { offsets[n] = offset; push(n + ' 0 obj\n'); body(); push('\nendobj\n'); }
    var count = pages.length, kids = [];
    for (var i = 0; i < count; i++) kids.push((3 + i * 3) + ' 0 R');
    push('%PDF-1.4\n'); push(new Uint8Array([37, 226, 227, 207, 211, 10]));
    obj(1, function () { push('<< /Type /Catalog /Pages 2 0 R >>'); });
    obj(2, function () { push('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + count + ' >>'); });
    pages.forEach(function (pg, idx) {
      var n = 3 + idx * 3, k = 841.89 / Math.max(pg.width, pg.height);
      var pw = (pg.width * k).toFixed(2), ph = (pg.height * k).toFixed(2), content = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im0 Do Q';
      obj(n, function () { push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 ' + (n + 2) + ' 0 R >> >> /Contents ' + (n + 1) + ' 0 R >>'); });
      obj(n + 1, function () { push('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'); });
      obj(n + 2, function () {
        push('<< /Type /XObject /Subtype /Image /Width ' + pg.width + ' /Height ' + pg.height + ' /ColorSpace /' + (pg.gray ? 'DeviceGray' : 'DeviceRGB') + ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + pg.jpeg.length + ' >>\nstream\n');
        push(pg.jpeg); push('\nendstream');
      });
    });
    var total = 3 + count * 3, xref = offset, lines = ['xref', '0 ' + total, '0000000000 65535 f '];
    for (i = 1; i < total; i++) lines.push(String(offsets[i]).padStart(10, '0') + ' 00000 n ');
    push(lines.join('\n') + '\ntrailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(offset), at = 0;
    chunks.forEach(function (c) { out.set(c, at); at += c.length; });
    return out;
  }

  var api = { otsu: otsu, detectQuad: detectQuad, homography: homography, outputSize: outputSize, warp: warp, enhance: enhance, rotate90: rotate90, buildPdf: buildPdf, fullQuad: fullQuad, quadArea: quadArea, isConvex: isConvex };

  /* ----- ส่วนที่ใช้ canvas (เบราว์เซอร์เท่านั้น) ----- */
  if (typeof document !== 'undefined') {
    api.loadImage = function (file) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () { resolve({ img: img, url: url }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดรูปนี้ไม่ได้ · ใช้ไฟล์ JPG หรือ PNG')); };
        img.src = url;
      });
    };
    api.drawScaled = function (img, maxSide) {
      var k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c;
    };
    /* ประมวลผล 1 หน้า: quad อยู่ในพิกัดสัดส่วน 0..1 ของภาพ */
    api.renderPage = function (img, page, maxSide) {
      var src = api.drawScaled(img, 2600), sw = src.width, sh = src.height;
      var q = page.quad.map(function (p) { return { x: p.x * sw, y: p.y * sh }; });
      var size = outputSize(q, maxSide || 2000), sdata = src.getContext('2d').getImageData(0, 0, sw, sh).data;
      var px = warp(sdata, sw, sh, q, size.w, size.h);
      enhance(px, size.w, size.h, page.mode);
      var r = rotate90(px, size.w, size.h, page.turns || 0), c = document.createElement('canvas');
      c.width = r.w; c.height = r.h;
      c.getContext('2d').putImageData(new ImageData(r.data, r.w, r.h), 0, 0);
      return c;
    };
    api.canvasToJpeg = function (canvas, quality) {
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (b) {
          if (!b) { reject(new Error('แปลงภาพไม่สำเร็จ')); return; }
          b.arrayBuffer().then(function (buf) { resolve({ blob: b, bytes: new Uint8Array(buf) }); }, reject);
        }, 'image/jpeg', quality || 0.8);
      });
    };
  }

  root.PssmsDocScan = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

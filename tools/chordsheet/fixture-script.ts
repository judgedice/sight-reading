/**
 * Browser-side painter for a page plan (a plain string evaluated in Chromium): staff lines, barlines, a clef glyph and
 * noteheads with stems as clutter, and the chord symbols set in real fonts (fonts from the repo: Inter, Source Serif 4,
 * the music text subset for the flat and sharp signs, and a drawn triangle for the delta). Then the degradation a phone
 * photo brings: rotation, blur, uneven light, sensor noise and JPEG quality. Ground truth boxes follow the rotation.
 *   window.loadFont(name, base64, weight)
 *   window.makePage(plan, style) -> Promise<{ blob: Blob; truth: {systemIndex, text, box}[] }>
 */
export const FIXTURE_SCRIPT = `
(() => {
  window.loadFont = async (name, b64, weight) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const f = new FontFace(name, bin.buffer, { weight: String(weight || '100 900') });
    await f.load();
    document.fonts.add(f);
  };
  const rngOf = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  function drawChord(ctx, text, x, baseline, px, style) {
    const fam = style.family, weight = style.weight;
    ctx.font = weight + ' ' + px + 'px "' + fam + '"';
    const cap = ctx.measureText('H').actualBoundingBoxAscent;
    const track = px * style.tracking;
    let cx = x, top = baseline - cap;
    let seenRoot = false;
    for (const ch of text) {
      const sup = style.sup && seenRoot && /[0-9ø°Δ♭♯]/.test(ch);
      if (ch === 'Δ') {
        const w = cap * 0.85, h = cap * (sup ? 0.75 : 1);
        ctx.lineWidth = Math.max(1, px * 0.075); ctx.beginPath();
        const y0 = sup ? baseline - cap : baseline - h;
        ctx.moveTo(cx + w / 2, y0 + 1); ctx.lineTo(cx + w - 1, y0 + h); ctx.lineTo(cx + 1, y0 + h); ctx.closePath(); ctx.stroke();
        cx += w + track * 2;
      } else if (ch === '♭' || ch === '♯') {
        const size = px * (sup ? 0.75 : 1.0);
        ctx.font = size + 'px "MusicText"';
        const y = sup ? baseline - cap * 0.3 : baseline;
        ctx.fillText(ch, cx, y);
        top = Math.min(top, y - size * 0.85);
        cx += ctx.measureText(ch).width + track * 2;
        ctx.font = weight + ' ' + px + 'px "' + fam + '"';
      } else {
        const size = sup ? px * 0.7 : px;
        ctx.font = weight + ' ' + size + 'px "' + fam + '"';
        const y = sup ? baseline - cap * 0.3 : baseline;
        ctx.fillText(ch, cx, y);
        cx += ctx.measureText(ch).width + track;
        ctx.font = weight + ' ' + px + 'px "' + fam + '"';
      }
      if (/[A-G]/.test(ch)) seenRoot = true;
    }
    return { x, w: cx - x - track, top, cap };
  }

  window.makePage = async (plan, style) => {
    const W = plan.width, H = plan.height;
    const rand = rngOf(style.seed);
    const page = document.createElement('canvas'); page.width = W; page.height = H;
    const ctx = page.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#111'; ctx.strokeStyle = '#111';
    const truth = [];
    for (const [si, s] of plan.systems.entries()) {
      const d = s.spacing, lw = Math.max(1.5, d / 7);
      ctx.lineWidth = lw;
      for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.moveTo(s.left, s.top + k * d); ctx.lineTo(s.right, s.top + k * d); ctx.stroke(); }
      for (const bx of [s.left, ...s.barlines]) { ctx.beginPath(); ctx.moveTo(bx, s.top); ctx.lineTo(bx, s.top + 4 * d); ctx.stroke(); }
      ctx.font = (d * 4.2) + 'px "Bravura"'; ctx.fillText('\\uE050', s.left + 0.4 * d, s.top + 3 * d);
      for (const n of s.notes) {
        const y = s.top + n.pos * d / 2;
        ctx.save(); ctx.translate(n.x, y); ctx.rotate(-0.35); ctx.beginPath(); ctx.ellipse(0, 0, 0.72 * d, 0.5 * d, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        ctx.beginPath();
        if (n.stemUp) { ctx.moveTo(n.x + 0.66 * d, y); ctx.lineTo(n.x + 0.66 * d, y - 3.3 * d); } else { ctx.moveTo(n.x - 0.66 * d, y); ctx.lineTo(n.x - 0.66 * d, y + 3.3 * d); }
        ctx.stroke();
        if (n.pos < 0) for (let p = -2; p >= n.pos - 1; p -= 2) { ctx.beginPath(); ctx.moveTo(n.x - d, s.top + p * d / 2); ctx.lineTo(n.x + d, s.top + p * d / 2); ctx.stroke(); }
        if (n.pos > 8) for (let p = 10; p <= n.pos + 1; p += 2) { ctx.beginPath(); ctx.moveTo(n.x - d, s.top + p * d / 2); ctx.lineTo(n.x + d, s.top + p * d / 2); ctx.stroke(); }
      }
      for (const c of s.chords) {
        const baseline = s.top - 2.3 * d;
        const m = drawChord(ctx, c.text, c.x, baseline, plan.chordFontPx, style);
        truth.push({ systemIndex: si, text: c.text, box: { x: m.x, y: m.top - 0.05 * m.cap, w: m.w, h: baseline - m.top + 0.3 * m.cap } });
      }
    }
    // Degradation: rotate about the centre, then blur, light, noise, JPEG.
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const octx = out.getContext('2d', { willReadFrequently: true });
    octx.fillStyle = '#fff'; octx.fillRect(0, 0, W, H);
    const rot = (style.rotateDeg || 0) * Math.PI / 180;
    octx.save();
    if (style.blur > 0) octx.filter = 'blur(' + style.blur + 'px)';
    octx.translate(W / 2, H / 2); octx.rotate(rot); octx.translate(-W / 2, -H / 2);
    octx.drawImage(page, 0, 0);
    octx.restore();
    const map = (px, py) => ({ x: Math.cos(rot) * (px - W / 2) - Math.sin(rot) * (py - H / 2) + W / 2, y: Math.sin(rot) * (px - W / 2) + Math.cos(rot) * (py - H / 2) + H / 2 });
    const rotated = truth.map((t) => {
      const pts = [map(t.box.x, t.box.y), map(t.box.x + t.box.w, t.box.y), map(t.box.x, t.box.y + t.box.h), map(t.box.x + t.box.w, t.box.y + t.box.h)];
      const x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
      return { systemIndex: t.systemIndex, text: t.text, box: { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) } };
    });
    const img = octx.getImageData(0, 0, W, H);
    const shade = style.shading || 0, noise = style.noise || 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const light = 1 - shade * (0.5 * x / W + 0.5 * y / H);
      const g = (rand() + rand() + rand() - 1.5) * 2 * noise;
      const i = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) img.data[i + k] = Math.max(0, Math.min(255, img.data[i + k] * light * 0.97 + g));
    }
    octx.putImageData(img, 0, 0);
    const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/jpeg', style.quality || 0.8));
    return { blob, truth: rotated };
  };
})();
`;

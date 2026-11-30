/**
 * Browser-side script (a plain string, so no bundler helper leaks into the page) that draws one glyph or one clutter
 * shape per job on a 110 x 110 canvas and returns the grey bytes. Used by train-glyphs.ts to rasterise fonts with the
 * real text engine.
 */
export const CANVAS_SIZE = 110;

export const GLYPH_RENDER_SCRIPT = `
(() => {
  const SIZE = ${CANVAS_SIZE}, BASE = 84, X0 = 22;
  const cv = document.createElement('canvas');
  cv.width = SIZE; cv.height = SIZE;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const grab = () => {
    const d = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const out = new Uint8Array(SIZE * SIZE);
    for (let i = 0; i < out.length; i++) out[i] = 255 - d[i * 4 + 3];
    let s = '';
    for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode.apply(null, out.subarray(i, i + 8192));
    return btoa(s);
  };
  window.loadFont = async (name, b64, weight) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const f = new FontFace(name, bin.buffer, { weight: String(weight || 400) });
    await f.load();
    document.fonts.add(f);
  };
  window.renderJobs = async (jobs) => {
    const res = [];
    for (const j of jobs) {
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.fillStyle = '#000'; ctx.strokeStyle = '#000'; ctx.lineCap = 'butt';
      if (j.kind === 'glyph') {
        const spec = (px) => (j.style || 'normal') + ' ' + j.weight + ' ' + px + 'px "' + j.family + '"';
        await document.fonts.load(spec(64), j.ch);
        ctx.font = spec(64);
        ctx.textBaseline = 'alphabetic';
        const cap = ctx.measureText('H').actualBoundingBoxAscent;
        let size = 64, base = BASE;
        if (j.variant === 'sup') { size = 64 * 0.66; base = BASE - cap * (1 - 0.66); }
        ctx.font = spec(size);
        ctx.fillText(j.ch, X0, base);
        res.push({ cap, data: grab() });
      } else {
        const cap = 44, p = j.p;
        ctx.lineWidth = cap * (0.07 + 0.06 * p[0]);
        if (j.shape === 'head' || j.shape === 'headstem') {
          const rx = cap * (0.45 + 0.25 * p[1]), ry = cap * (0.3 + 0.15 * p[2]);
          ctx.save(); ctx.translate(55, BASE - ry); ctx.rotate(-0.2 - 0.3 * p[3]);
          ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
          if (j.shape === 'headstem') { const len = cap * (0.6 + 1.1 * p[4]); ctx.fillRect(55 + rx * 0.8, BASE - ry - len, ctx.lineWidth, len); }
        } else if (j.shape === 'accent') {
          const w = cap * (0.3 + 0.2 * p[1]), h = cap * (0.4 + 0.3 * p[2]);
          ctx.beginPath(); ctx.moveTo(55 - w, BASE); ctx.lineTo(55, BASE - h); ctx.lineTo(55 + w, BASE); ctx.stroke();
        } else if (j.shape === 'arc') {
          const r = cap * (0.6 + 0.8 * p[1]);
          ctx.beginPath(); ctx.arc(55, BASE - cap * 0.3 + r * 0.6, r, Math.PI * (1.15 + 0.2 * p[2]), Math.PI * (1.85 - 0.2 * p[3])); ctx.stroke();
        } else if (j.shape === 'bar') {
          const len = cap * (0.5 + 1.2 * p[1]); ctx.fillRect(55, BASE - len, ctx.lineWidth, len);
        } else if (j.shape === 'hline') {
          const len = cap * (0.3 + 0.8 * p[1]); ctx.fillRect(40, BASE - cap * 0.5, len, ctx.lineWidth);
        } else if (j.shape === 'tri') {
          // An outlined triangle (the delta some books draw instead of a letter).
          const w = cap * (0.5 + 0.2 * p[1]);
          ctx.lineWidth = cap * (0.07 + 0.05 * p[0]);
          ctx.beginPath(); ctx.moveTo(X0 + w, BASE - cap); ctx.lineTo(X0 + 2 * w, BASE); ctx.lineTo(X0, BASE); ctx.closePath(); ctx.stroke();
        }
        res.push({ cap, data: grab() });
      }
    }
    return res;
  };
})();
`;

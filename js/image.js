// The drawing engine for saved pictures: a flat list of drawing operations, drawn to a
// high-resolution canvas (PNG) or written out as an SVG document.
//
// spec = { width, height, bg, colors, ops } in CSS pixels. Colours are token names, looked up
// in `colors`. Each op is one of
//   { t: "rect",  x, y, w, h, fill?, stroke?, sw? }
//   { t: "path",  d, stroke?, sw?, dash?, fill?, cap? }               d is SVG path data
//   { t: "text",  x, y, text, size, weight?, color, anchor?, halo?, wide? }    y = baseline
//   { t: "group", x, y, k?, clip?: [w, h], ops }      moved, scaled, cut to a box

// Browsers refuse canvases past ~16k px a side; Safari also caps the total area.
const MAX_SIDE = 16000, MAX_AREA = 120e6;
const FAMILY = '"Encode Sans", "Segoe UI", system-ui, sans-serif';
// The stretch is a word in the font itself: setting ctx.font resets ctx.fontStretch.
const fontStr = (op) => `${op.wide ? "expanded" : "semi-expanded"} ${op.weight || 400} ${op.size}px ${FAMILY}`;

/** The largest scale up to `wanted` that keeps the canvas inside browser limits. */
export function fitScale(w, h, wanted) {
  const s = Math.min(wanted, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_AREA / (w * h)));
  return Math.max(0.1, Math.floor(s * 100) / 100);
}

function paint(ctx, ops, c) {
  for (const op of ops) {
    ctx.setLineDash(op.dash || []);
    if (op.t === "group") {
      ctx.save();
      ctx.translate(op.x, op.y);
      if (op.k) ctx.scale(op.k, op.k);
      if (op.clip) { ctx.beginPath(); ctx.rect(0, 0, ...op.clip); ctx.clip(); }
      paint(ctx, op.ops, c);
      ctx.restore();
    } else if (op.t === "rect") {
      if (op.fill) { ctx.fillStyle = c[op.fill]; ctx.fillRect(op.x, op.y, op.w, op.h); }
      if (op.stroke) { const w = op.sw || 1; ctx.lineJoin = "miter"; ctx.strokeStyle = c[op.stroke]; ctx.lineWidth = w; ctx.strokeRect(op.x + w / 2, op.y + w / 2, op.w - w, op.h - w); }
    } else if (op.t === "path") {
      const p = new Path2D(op.d);
      if (op.fill) { ctx.fillStyle = c[op.fill]; ctx.fill(p); }
      if (op.stroke) { ctx.lineCap = op.cap ?? "butt"; ctx.lineJoin = "miter"; ctx.strokeStyle = c[op.stroke]; ctx.lineWidth = op.sw || 1; ctx.stroke(p); }
    } else if (op.t === "text") {
      ctx.font = fontStr(op);
      ctx.textAlign = op.anchor === "end" ? "right" : op.anchor === "middle" ? "center" : "left";
      ctx.textBaseline = "alphabetic";
      if (op.halo) { ctx.lineJoin = "round"; ctx.strokeStyle = c[op.halo]; ctx.lineWidth = 4; ctx.strokeText(op.text, op.x, op.y); }
      ctx.fillStyle = c[op.color];
      ctx.fillText(op.text, op.x, op.y);
    }
  }
}

export async function toCanvas(spec, scale) {
  try { await Promise.all([400, 650].flatMap((weight) => [false, true].map((wide) => document.fonts.load(fontStr({ weight, size: 12, wide }))))); } catch { /* system fonts, then */ }
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(spec.width * scale));
  cv.height = Math.max(1, Math.round(spec.height * scale));
  const ctx = cv.getContext("2d");
  if (!ctx) throw new Error("This browser couldn’t make a picture that large.");
  ctx.scale(scale, scale);
  ctx.fillStyle = spec.colors[spec.bg];
  ctx.fillRect(0, 0, spec.width + 1, spec.height + 1);
  paint(ctx, spec.ops, spec.colors);
  return cv;
}

/** A PNG, stepping the scale down if the browser refuses the canvas. */
export async function toPNG(spec, wanted) {
  let scale = fitScale(spec.width, spec.height, wanted);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const cv = await toCanvas(spec, scale);
      const blob = await new Promise((res) => cv.toBlob(res, "image/png"));
      const w = cv.width, h = cv.height;
      cv.width = cv.height = 0;
      if (blob && blob.size > 1000) return { blob, scale, w, h };
    } catch { /* try smaller */ }
    scale = Math.max(0.1, Math.floor(scale * 0.7 * 100) / 100);
  }
  throw new Error("The picture is too large for this browser. Choose a smaller size, or less in it.");
}

const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const n2 = (v) => Math.round(v * 100) / 100;

/** A standalone SVG document. `font` is the font file as base64, to carry inside it. */
export function toSVG(spec, font) {
  const c = spec.colors, clips = [];
  const draw = (op) => {
    if (op.t === "group") {
      const clip = op.clip ? ` clip-path="url(#c${clips.push(op.clip) - 1})"` : "";
      return `<g transform="translate(${n2(op.x)} ${n2(op.y)})${op.k ? ` scale(${Math.round(op.k * 1e4) / 1e4})` : ""}"${clip}>${op.ops.map(draw).join("")}</g>`;
    }
    const stroke = op.stroke ? ` stroke="${c[op.stroke]}" stroke-width="${op.sw || 1}"` : "", fill = op.fill ? c[op.fill] : "none";
    if (op.t === "rect") { const o = op.stroke ? (op.sw || 1) / 2 : 0; return `<rect x="${n2(op.x + o)}" y="${n2(op.y + o)}" width="${n2(op.w - 2 * o)}" height="${n2(op.h - 2 * o)}" fill="${fill}"${stroke}/>`; }
    if (op.t === "path") return `<path d="${op.d}" fill="${fill}"${stroke}${op.cap ? ` stroke-linecap="${op.cap}"` : ""}${op.dash?.length ? ` stroke-dasharray="${op.dash.join(" ")}"` : ""}/>`;
    return `<text x="${n2(op.x)}" y="${n2(op.y)}" font-size="${op.size}"${op.weight && op.weight !== 400 ? ` font-weight="${op.weight}"` : ""}${op.wide ? ' font-stretch="125%"' : ""} fill="${c[op.color]}"${op.anchor && op.anchor !== "start" ? ` text-anchor="${op.anchor}"` : ""}${op.halo ? ` stroke="${c[op.halo]}" stroke-width="4" stroke-linejoin="round" paint-order="stroke"` : ""}>${esc(op.text)}</text>`;
  };
  const body = spec.ops.map(draw).join("\n"), w = n2(spec.width), h = n2(spec.height);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<style>${font ? `@font-face{font-family:"Encode Sans";font-weight:100 900;font-stretch:75% 125%;src:url(data:font/woff2;base64,${font}) format("woff2")}` : ""}svg{font-stretch:112.5%}text{font-family:${FAMILY.replace(/"/g, "'")};white-space:pre}</style>
${clips.length ? `<defs>${clips.map(([cw, ch], i) => `<clipPath id="c${i}"><rect width="${n2(cw)}" height="${n2(ch)}"/></clipPath>`).join("")}</defs>\n` : ""}<rect width="100%" height="100%" fill="${c[spec.bg]}"/>
${body}
</svg>`;
}

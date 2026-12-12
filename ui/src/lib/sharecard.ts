/**
 * Share cards (Q89, Flashy: "sharing a picture is quite a good idea"): a
 * match, a season, a profile, a record or a Wrapped card as a PNG in the
 * app's look, for Discord. Drawn on a canvas from a plain description, in
 * the theme's own colours and fonts, so every card is one layout and nothing
 * depends on how a page happens to be laid out.
 */
import { api } from "../api/client";
import { t } from "./i18n";
import { toast, toastError } from "./toast";

export type Tone = "pos" | "neg" | "even" | "accent" | "red" | "blu" | null;

export interface CardSpec {
  /** Small capitals above the title: "MATCH · PRODUCT". */
  kicker: string;
  title: string;
  subtitle?: string;
  /** The one number the card is about. */
  big?: { value: string; label: string; tone?: Tone };
  /** Up to eight label and value pairs, in a grid. */
  stats?: Array<{ label: string; value: string; tone?: Tone }>;
  /** A short list: a table's rows, a record's games. */
  rows?: Array<{ left: string; right: string; tone?: Tone }>;
  /** A small heading over the rows. */
  rowsTitle?: string;
  /** A small bar chart: months, maps. A null bar is drawn empty. */
  bars?: { title: string; items: Array<{ label: string; value: number | null }>; base?: number; highlight?: number | null; decimals?: number };
  /** The player or team it is about, bottom left. */
  who?: string;
  /** A picture (same origin) behind the card, toned down. */
  backdrop?: string;
}

export const CARD_W = 1200;
export const CARD_H = 675;

function css(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function toneColour(tone: Tone | undefined, text: string): string {
  switch (tone) {
    case "pos":
      return css("--rt-pos", "#5fbf4f");
    case "neg":
      return css("--rt-neg", "#e05a4e");
    case "even":
      return css("--rt-even", "#9a9da3");
    case "accent":
      return css("--accent-text", "#f09a64");
    case "red":
      return css("--red", "#e86a62");
    case "blu":
      return css("--blu", "#86abc9");
    default:
      return text;
  }
}

/** A rating's tone, as RatingValue colours it. */
export function ratingTone(v: number | null | undefined): Tone {
  if (v === null || v === undefined) return null;
  const r = Math.round(v * 100);
  return r > 105 ? "pos" : r < 95 ? "neg" : "even";
}

/** Cut `s` with an ellipsis to fit `w` pixels in the context's font. */
function fit(ctx: CanvasRenderingContext2D, s: string, w: number): string {
  if (ctx.measureText(s).width <= w) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(s.slice(0, mid) + "…").width <= w) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo) + "…";
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draw a card. Exported for the preview, which shows the same canvas. */
export async function drawCard(spec: CardSpec, canvas: HTMLCanvasElement = document.createElement("canvas")): Promise<HTMLCanvasElement> {
  await document.fonts?.ready;
  const scale = 1;
  canvas.width = CARD_W * scale;
  canvas.height = CARD_H * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.scale(scale, scale);

  const bg = css("--bg", "#1b1714");
  const panel = css("--panel", "#25201c");
  const panel2 = css("--panel-2", "#2f2924");
  const border = css("--border", "#3d342d");
  const text = css("--text", "#f2e6d9");
  const muted = css("--muted", "#a8998b");
  const accent = css("--accent", "#e0763a");
  const display = css("--font-display", "Bahnschrift, sans-serif");
  const body = css("--font-text", "Segoe UI, sans-serif");

  // Ground: the theme's background, a soft accent glow top right, a panel.
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  if (spec.backdrop) {
    const img = await loadImage(spec.backdrop).catch(() => null);
    if (img) {
      // Cover the card, then darken it so the text reads.
      const k = Math.max(CARD_W / img.width, CARD_H / img.height);
      ctx.globalAlpha = 0.55;
      ctx.drawImage(img, (CARD_W - img.width * k) / 2, (CARD_H - img.height * k) / 2, img.width * k, img.height * k);
      ctx.globalAlpha = 1;
      const shade = ctx.createLinearGradient(0, 0, CARD_W, 0);
      shade.addColorStop(0, "rgba(0,0,0,0.75)");
      shade.addColorStop(1, "rgba(0,0,0,0.35)");
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, CARD_W, CARD_H);
    }
  }
  const glow = ctx.createRadialGradient(CARD_W - 120, 40, 20, CARD_W - 120, 40, 620);
  const rgb = css("--accent-rgb", "224, 118, 58");
  glow.addColorStop(0, `rgba(${rgb}, 0.25)`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const P = 40;
  roundRect(ctx, P, P, CARD_W - 2 * P, CARD_H - 2 * P, 18);
  ctx.fillStyle = panel;
  ctx.globalAlpha = spec.backdrop ? 0.62 : 0.92;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.stroke();
  // The accent edge along the top, as the app's setup card has.
  ctx.save();
  roundRect(ctx, P, P, CARD_W - 2 * P, CARD_H - 2 * P, 18);
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(P, P, CARD_W - 2 * P, 6);
  ctx.restore();

  const L = P + 44;
  const R = CARD_W - P - 44;
  let y = P + 66;

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = accent;
  ctx.font = `700 22px ${display}`;
  ctx.fillText(fit(ctx, spec.kicker.toUpperCase(), R - L), L, y);
  y += 58;
  ctx.fillStyle = text;
  ctx.font = `700 52px ${display}`;
  const bigW = spec.big ? 300 : 0;
  ctx.fillText(fit(ctx, spec.title, R - L - bigW), L, y);
  if (spec.subtitle) {
    y += 38;
    ctx.fillStyle = muted;
    ctx.font = `400 26px ${body}`;
    ctx.fillText(fit(ctx, spec.subtitle, R - L - bigW), L, y);
  }

  // The big number, top right.
  if (spec.big) {
    ctx.textAlign = "right";
    ctx.fillStyle = toneColour(spec.big.tone, text);
    ctx.font = `700 112px ${display}`;
    ctx.fillText(spec.big.value, R, P + 150);
    ctx.fillStyle = muted;
    ctx.font = `600 22px ${body}`;
    ctx.fillText(fit(ctx, spec.big.label.toUpperCase(), 300), R, P + 186);
    ctx.textAlign = "left";
  }

  y = Math.max(y, P + 200) + 34;
  const bottom = CARD_H - P - 70;

  // Stats: a grid of tiles, four to a row.
  const stats = (spec.stats ?? []).slice(0, 8);
  if (stats.length > 0) {
    const cols = Math.min(4, stats.length);
    const gap = 16;
    const w = (R - L - gap * (cols - 1)) / cols;
    const h = 96;
    stats.forEach((s, i) => {
      const x = L + (i % cols) * (w + gap);
      const yy = y + Math.floor(i / cols) * (h + gap);
      roundRect(ctx, x, yy, w, h, 12);
      ctx.fillStyle = panel2;
      ctx.fill();
      ctx.fillStyle = muted;
      ctx.font = `600 18px ${body}`;
      ctx.fillText(fit(ctx, s.label.toUpperCase(), w - 32), x + 18, yy + 34);
      ctx.fillStyle = toneColour(s.tone, text);
      ctx.font = `700 40px ${display}`;
      ctx.fillText(fit(ctx, s.value, w - 32), x + 18, yy + 78);
    });
    y += Math.ceil(stats.length / cols) * (h + gap) + 8;
  }

  // Bars: a small chart, one bar per item.
  if (spec.bars && spec.bars.items.length > 0 && bottom - y > 120) {
    const items = spec.bars.items;
    ctx.fillStyle = muted;
    ctx.font = `600 18px ${body}`;
    ctx.fillText(spec.bars.title.toUpperCase(), L, y + 8);
    const top = y + 24;
    const h = Math.min(170, bottom - top - 26);
    const vals = items.map((i) => i.value).filter((v): v is number => v !== null);
    const base = spec.bars.base ?? Math.min(...vals, 0);
    const max = Math.max(...vals, base + 0.01);
    const gap = 10;
    const w = (R - L - gap * (items.length - 1)) / items.length;
    items.forEach((it, i) => {
      const x = L + i * (w + gap);
      roundRect(ctx, x, top, w, h, 6);
      ctx.fillStyle = panel2;
      ctx.fill();
      const hl = spec.bars?.highlight;
      const lit = hl === undefined || hl === null || hl === i;
      if (it.value !== null) {
        const bh = Math.max(4, ((it.value - base) / (max - base)) * h);
        roundRect(ctx, x, top + h - bh, w, bh, 6);
        ctx.fillStyle = lit ? accent : css("--line-2", "#5c4f44");
        ctx.fill();
        if (spec.bars?.decimals !== undefined) {
          ctx.fillStyle = lit ? text : muted;
          ctx.font = `700 15px ${body}`;
          ctx.textAlign = "center";
          ctx.fillText(it.value.toFixed(spec.bars.decimals), x + w / 2, top + h - bh - 8 < top + 14 ? top + h - bh + 18 : top + h - bh - 8);
          ctx.textAlign = "left";
        }
      }
      ctx.fillStyle = muted;
      ctx.font = `600 16px ${body}`;
      ctx.textAlign = "center";
      ctx.fillText(fit(ctx, it.label, w), x + w / 2, top + h + 22);
      ctx.textAlign = "left";
    });
    y = top + h + 34;
  }

  // Rows: a short list, left and right.
  const rows = spec.rows ?? [];
  if (rows.length > 0 && spec.rowsTitle) {
    ctx.fillStyle = muted;
    ctx.font = `600 18px ${body}`;
    ctx.fillText(spec.rowsTitle.toUpperCase(), L, y + 8);
    y += 18;
  }
  if (rows.length > 0) {
    const lineH = 40;
    const room = Math.max(0, Math.floor((bottom - y) / lineH));
    rows.slice(0, room).forEach((r, i) => {
      const yy = y + i * lineH + 26;
      if (i > 0) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(L, yy - 28);
        ctx.lineTo(R, yy - 28);
        ctx.stroke();
      }
      ctx.font = `600 24px ${body}`;
      ctx.textAlign = "right";
      ctx.fillStyle = toneColour(r.tone, text);
      const rw = ctx.measureText(r.right).width;
      ctx.fillText(r.right, R, yy);
      ctx.textAlign = "left";
      ctx.fillStyle = text;
      ctx.font = `400 24px ${body}`;
      ctx.fillText(fit(ctx, r.left, R - L - rw - 24), L, yy);
    });
  }

  // Footer: who it is about, and the wordmark.
  const fy = CARD_H - P - 30;
  ctx.fillStyle = muted;
  ctx.font = `600 22px ${body}`;
  if (spec.who) ctx.fillText(fit(ctx, spec.who, R - L - 260), L, fy);
  ctx.textAlign = "right";
  ctx.font = `700 26px ${display}`;
  ctx.fillStyle = text;
  const tf = ".tf";
  const tfW = ctx.measureText(tf).width;
  ctx.fillText("Flashwave", R - tfW, fy);
  ctx.fillStyle = accent;
  ctx.fillText(tf, R, fy);
  ctx.textAlign = "left";
  return canvas;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = fail;
    i.src = src;
  });
}

async function png(spec: CardSpec): Promise<Uint8Array> {
  const canvas = await drawCard(spec);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
  if (!blob) throw new Error("the card could not be drawn");
  return new Uint8Array(await blob.arrayBuffer());
}

/** A file name from a title: "flashwave-product-4138738.png". */
export function cardFileName(...parts: Array<string | number | null | undefined>): string {
  const slug = parts
    .filter((p) => p !== null && p !== undefined && p !== "")
    .map((p) => String(p).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""))
    .filter(Boolean)
    .join("-");
  return `flashwave-${slug || "card"}.png`;
}

export async function copyCard(spec: CardSpec) {
  try {
    await api.copyImage(await png(spec));
    toast(t("Image copied"), t("Paste it into Discord or anywhere else."));
  } catch (e) {
    toastError(e);
  }
}

export async function saveCard(spec: CardSpec, name: string) {
  try {
    const path = await api.savePng(await png(spec), name);
    if (path) toast(t("Image saved"), path);
  } catch (e) {
    toastError(e);
  }
}

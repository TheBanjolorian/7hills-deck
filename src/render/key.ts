/**
 * Draws one key as a 144×144 SVG.
 *
 * State keys are filled with their state's color (green good, amber warning, red alarm, gray
 * off) and carry the part's name as the big text, so a glance reads the color and the name.
 * Info keys (ship, crew, speed…) are dark blue. Page tiles use their own colors.
 */
export type Tone = "on" | "off" | "ok" | "warn" | "alarm" | "plan" | "info" | "none";

export type KeyView = {
	/** Small text at the top; empty for keys whose name is the big text. */
	label: string;
	value: string;
	sub?: string;
	tone: Tone;
	/** 0–1 fill bar along the bottom. */
	bar?: number;
	/** Segments: n lit out of max (1–12), e.g. power bars. */
	segs?: { n: number; max: number };
	/** Blink between the tone and a dark key. */
	flash?: boolean;
	/** Four shield faces as a small cross (front, rear, left, right order as given). */
	cross?: { values: (number | null)[]; hit: number | null };
	/** One big centered glyph (an arrow) instead of the value. */
	glyph?: string;
	/** Page dots: i of n, drawn under the value. */
	dots?: { i: number; n: number };
	/** Overrides the tone's colors: [background, edge, text]. */
	colors?: [string, string, string];
	/** Thick white frame (the selected item in a list). */
	selected?: boolean;
};

const C: Record<Tone, [bg: string, edge: string, fg: string]> = {
	on: ["#1F8A4C", "#2FB466", "#FFFFFF"],
	ok: ["#1F8A4C", "#2FB466", "#FFFFFF"],
	warn: ["#C77D10", "#F0A43A", "#FFFFFF"],
	alarm: ["#B3261E", "#E2483F", "#FFFFFF"],
	off: ["#1B232C", "#2C3946", "#7D8A98"],
	info: ["#0F1A24", "#24506E", "#9FD8FF"],
	plan: ["#2A2350", "#7F77DD", "#E4DDFF"],
	none: ["#0A0F14", "#141C25", "#2A3846"],
};
const FILLED: Tone[] = ["on", "ok", "warn", "alarm"];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function fit(text: string, max: number, base: number, em = 0.62): number {
	// Rough width of one character at size 1: ~0.6em monospace, ~0.75em bold sans with spacing.
	const w = text.length * em;
	return Math.max(13, Math.min(base, Math.floor(max / Math.max(w, 1))));
}

/** Long values with a space ("SABRE FIREBIRD") go on two lines so they stay readable. */
export function wrap(text: string): string[] {
	if (text.length <= 9 || !text.includes(" ")) return [text];
	const mid = text.length / 2;
	let best = -1;
	for (let i = 0; i < text.length; i++) {
		if (text[i] !== " " || text[i + 1] === "·" || text[i + 1] === "/") continue; // keep "A · B" and "8 / 6" together on the second line's side
		if (best < 0 || Math.abs(i - mid) < Math.abs(best - mid)) best = i;
	}
	if (best < 0) return [text];
	return [text.slice(0, best).replace(/\s*[·/]$/, ""), text.slice(best + 1)];
}

/** Longer than fits at the smallest size: cut with an ellipsis. */
const clip = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1).trimEnd() + "…");

function toneFor(v: number | null): Tone {
	if (v == null) return "off";
	return v < 0.25 ? "alarm" : v < 0.5 ? "warn" : "ok";
}

export function renderKey(v: KeyView, phase = 0): string {
	const dim = v.flash && phase % 2 === 1;
	const [bg, edge, fg] = dim ? C.off : v.colors ?? C[v.tone];
	const filled = !v.colors && FILLED.includes(v.tone) && !dim;
	const soft = filled ? "rgba(255,255,255,0.85)" : v.tone === "off" || v.tone === "none" ? "#5A6878" : "#8B9BAD";
	const labelColor = filled ? "rgba(255,255,255,0.8)" : v.tone === "off" || v.tone === "none" ? "#5A6878" : "#AEBBC9";
	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">`,
		`<rect x="3" y="3" width="138" height="138" rx="18" fill="${bg}" stroke="${v.selected ? "#FFFFFF" : edge}" stroke-width="${v.selected ? 8 : 5}"/>`,
	];
	if (v.label) parts.push(`<text x="14" y="30" font-family="Segoe UI, Arial, sans-serif" font-size="${fit(v.label, 118, 17, 0.76)}" font-weight="700" letter-spacing="1" fill="${labelColor}">${esc(v.label)}</text>`);

	if (v.cross) {
		const pos: [number, number][] = [[57, 38], [57, 96], [22, 67], [92, 67]]; // front, rear, left, right
		v.cross.values.forEach((f, i) => {
			if (i > 3) return;
			const [x, y] = pos[i];
			const [, e, c] = C[toneFor(f)];
			const fillC = toneFor(f) === "off" ? "#5A6878" : e;
			const hit = v.cross!.hit === i;
			parts.push(`<rect x="${x}" y="${y}" width="30" height="26" rx="5" fill="${fillC}" fill-opacity="${f == null ? 0.15 : 0.3 + 0.7 * f}" stroke="${hit ? "#FF6B6E" : c === "#FFFFFF" ? e : c}" stroke-width="${hit ? 4 : 2}"/>`);
		});
		parts.push(`<text x="72" y="134" text-anchor="middle" font-family="Consolas, monospace" font-size="16" font-weight="700" fill="${fg}">${esc(v.value)}</text>`);
	} else if (v.glyph) {
		parts.push(`<text x="72" y="${v.sub ? 92 : 100}" text-anchor="middle" font-family="Segoe UI Symbol, Segoe UI, Arial, sans-serif" font-size="72" font-weight="700" fill="${fg}">${esc(v.glyph)}</text>`);
		if (v.sub) parts.push(`<text x="72" y="124" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="${fit(v.sub, 118, 17, 0.58)}" font-weight="600" fill="${soft}">${esc(v.sub)}</text>`);
	} else {
		const top = v.label ? 0 : -10; // name keys have no label: use the room
		const lines = wrap(v.value);
		if (lines.length === 2) {
			const size = Math.min(fit(lines[0], 118, v.label ? 24 : 27), fit(lines[1], 118, v.label ? 24 : 27));
			const y2 = (v.sub ? 88 : 94) + top;
			parts.push(`<text x="14" y="${y2 - size - 2}" font-family="Consolas, monospace" font-size="${size}" font-weight="700" fill="${fg}">${esc(lines[0])}</text>`);
			parts.push(`<text x="14" y="${y2}" font-family="Consolas, monospace" font-size="${size}" font-weight="700" fill="${fg}">${esc(lines[1])}</text>`);
		} else {
			const size = fit(v.value, 118, v.value.length <= 4 ? 40 : 30);
			parts.push(`<text x="14" y="${(v.sub ? 86 : 92) + top}" font-family="Consolas, monospace" font-size="${size}" font-weight="700" fill="${fg}">${esc(v.value)}</text>`);
		}
		if (v.sub) {
			const sub = clip(v.sub, 19);
			parts.push(`<text x="14" y="${110 + (v.label ? 0 : -2)}" font-family="Segoe UI, Arial, sans-serif" font-size="${fit(sub, 118, 15, 0.58)}" font-weight="600" fill="${soft}">${esc(sub)}</text>`);
		}
	}
	if (v.dots && v.dots.n > 1) {
		const n = Math.min(v.dots.n, 9);
		const w = n * 12;
		for (let i = 0; i < n; i++) parts.push(`<circle cx="${14 + 5 + i * 12}" cy="126" r="4.5" fill="${fg}" fill-opacity="${i === v.dots.i ? 1 : 0.3}"/>`);
		void w;
	} else if (v.segs && v.segs.max > 0) {
		const max = Math.min(v.segs.max, 12);
		const gap = max > 6 ? 3 : 5;
		const w = (116 - gap * (max - 1)) / max;
		const track = filled ? "rgba(0,0,0,0.3)" : "#141C25";
		for (let i = 0; i < max; i++) {
			const lit = i < v.segs.n;
			parts.push(`<rect x="${(14 + i * (w + gap)).toFixed(1)}" y="119" width="${w.toFixed(1)}" height="12" rx="2" fill="${lit ? fg : track}" stroke="${lit || filled ? "none" : "#2A3846"}"/>`);
		}
	} else if (v.bar != null) {
		const b = Math.max(0, Math.min(1, v.bar));
		parts.push(`<rect x="14" y="122" width="116" height="7" rx="3" fill="${filled ? "rgba(0,0,0,0.3)" : "#1A2430"}"/>`);
		if (b > 0) parts.push(`<rect x="14" y="122" width="${(116 * b).toFixed(1)}" height="7" rx="3" fill="${fg}"/>`);
	}
	parts.push("</svg>");
	return parts.join("");
}

export function svgDataUrl(svg: string): string {
	return `data:image/svg+xml;charset=utf8,${encodeURIComponent(svg)}`;
}

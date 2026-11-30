/**
 * Draws one key as a 144×144 SVG, in the look of the mockup (7Net dark, cyan = on).
 */
export type Tone = "on" | "off" | "ok" | "warn" | "alarm" | "plan" | "none";

export type KeyView = {
	label: string;
	value: string;
	sub?: string;
	tone: Tone;
	/** 0–1 fill bar along the bottom. */
	bar?: number;
	/** Pip-style segments: n lit out of max (2–12). */
	segs?: { n: number; max: number };
	/** Blink between the tone and a dark key. */
	flash?: boolean;
	/** Four shield faces as a small cross (front, rear, left, right order as given). */
	cross?: { values: (number | null)[]; hit: number | null };
};

const C: Record<Tone, [bg: string, edge: string, fg: string]> = {
	on: ["#0F2A31", "#2B6B75", "#7FDCEA"],
	off: ["#0E141A", "#1F2B38", "#5A6878"],
	ok: ["#0F2A20", "#2E6B4E", "#5FD39A"],
	warn: ["#2A1F0E", "#7A5520", "#F0A23B"],
	alarm: ["#3A1215", "#C2363B", "#FF6B6E"],
	plan: ["#1E1630", "#4A3A70", "#C9A8FF"],
	none: ["#0A0F14", "#141C25", "#2A3846"],
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function fit(text: string, max: number, base: number, em = 0.62): number {
	// Rough width of one character at size 1: ~0.6em monospace, ~0.75em bold sans with spacing.
	const w = text.length * em;
	return Math.max(14, Math.min(base, Math.floor(max / Math.max(w, 1))));
}

/** Long values with a space ("SABRE FIREBIRD") go on two lines so they stay readable. */
export function wrap(text: string): string[] {
	if (text.length <= 9 || !text.includes(" ")) return [text];
	const mid = text.length / 2;
	let best = -1;
	for (let i = 0; i < text.length; i++) if (text[i] === " " && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
	return [text.slice(0, best), text.slice(best + 1)];
}

function toneFor(v: number | null): Tone {
	if (v == null) return "off";
	return v < 0.25 ? "alarm" : v < 0.5 ? "warn" : "on";
}

export function renderKey(v: KeyView, phase = 0): string {
	const dim = v.flash && phase % 2 === 1;
	const [bg, edge, fg] = dim ? C.off : C[v.tone];
	const labelColor = v.tone === "off" || v.tone === "none" ? "#5A6878" : "#AEBBC9";
	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">`,
		`<rect x="3" y="3" width="138" height="138" rx="18" fill="${bg}" stroke="${edge}" stroke-width="5"/>`,
		`<text x="14" y="30" font-family="Segoe UI, Arial, sans-serif" font-size="${fit(v.label, 118, 17, 0.76)}" font-weight="700" letter-spacing="1" fill="${labelColor}">${esc(v.label)}</text>`,
	];
	if (v.cross) {
		const pos: [number, number][] = [[57, 38], [57, 96], [22, 67], [92, 67]]; // front, rear, left, right
		v.cross.values.forEach((f, i) => {
			if (i > 3) return;
			const [x, y] = pos[i];
			const [, e, c] = C[toneFor(f)];
			const hit = v.cross!.hit === i;
			parts.push(`<rect x="${x}" y="${y}" width="30" height="26" rx="5" fill="${c}" fill-opacity="${f == null ? 0.15 : 0.25 + 0.75 * f}" stroke="${hit ? "#FF6B6E" : e}" stroke-width="${hit ? 4 : 2}"/>`);
		});
		parts.push(`<text x="72" y="134" text-anchor="middle" font-family="Consolas, monospace" font-size="16" font-weight="700" fill="${fg}">${esc(v.value)}</text>`);
	} else {
		const lines = wrap(v.value);
		if (lines.length === 2) {
			const size = Math.min(fit(lines[0], 118, 24), fit(lines[1], 118, 24));
			const y2 = v.sub ? 88 : 94;
			parts.push(`<text x="14" y="${y2 - size - 2}" font-family="Consolas, monospace" font-size="${size}" font-weight="700" fill="${fg}">${esc(lines[0])}</text>`);
			parts.push(`<text x="14" y="${y2}" font-family="Consolas, monospace" font-size="${size}" font-weight="700" fill="${fg}">${esc(lines[1])}</text>`);
		} else {
			const size = fit(v.value, 118, v.value.length <= 4 ? 40 : 30);
			parts.push(`<text x="14" y="${v.sub ? 86 : 92}" font-family="Consolas, monospace" font-size="${size}" font-weight="700" fill="${fg}">${esc(v.value)}</text>`);
		}
		if (v.sub) parts.push(`<text x="14" y="110" font-family="Segoe UI, Arial, sans-serif" font-size="${fit(v.sub, 118, 14, 0.58)}" fill="#8B9BAD">${esc(v.sub)}</text>`);
	}
	if (v.segs && v.segs.max > 0) {
		const gap = v.segs.max > 6 ? 3 : 5;
		const w = (116 - gap * (v.segs.max - 1)) / v.segs.max;
		for (let i = 0; i < v.segs.max; i++) {
			const lit = i < v.segs.n;
			parts.push(`<rect x="${(14 + i * (w + gap)).toFixed(1)}" y="119" width="${w.toFixed(1)}" height="12" rx="2" fill="${lit ? fg : "#141C25"}" stroke="${lit ? "none" : "#2A3846"}"/>`);
		}
	} else if (v.bar != null) {
		const b = Math.max(0, Math.min(1, v.bar));
		parts.push(`<rect x="14" y="122" width="116" height="7" rx="3" fill="#1A2430"/>`);
		if (b > 0) parts.push(`<rect x="14" y="122" width="${(116 * b).toFixed(1)}" height="7" rx="3" fill="${fg}"/>`);
	}
	parts.push("</svg>");
	return parts.join("");
}

export function svgDataUrl(svg: string): string {
	return `data:image/svg+xml;charset=utf8,${encodeURIComponent(svg)}`;
}

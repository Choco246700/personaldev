/**
 * The Living Sky.
 *
 * Maps a moment of the day to a sky: gradient stops, the sun or moon's
 * position on its arc, star visibility, and whether foreground surfaces
 * should switch to their night treatment. Interpolation happens in OKLab so
 * transitions (dawn → morning, sunset → dusk) stay luminous instead of muddy.
 *
 * Pure and platform-free: the web app turns it into CSS variables, the mobile
 * app can feed the same values to a native gradient.
 */

export type SkyPhase = "night" | "dawn" | "morning" | "day" | "golden" | "dusk";

export interface Sky {
  hour: number;
  phase: SkyPhase;
  phaseLabel: string;
  zenith: string;
  mid: string;
  horizon: string;
  glow: string;
  /** Position on the arc: x 0→1 left to right, y 0→1 horizon to apex. */
  body: { kind: "sun" | "moon"; x: number; y: number };
  /** 0–1 */
  stars: number;
  /** Foreground surfaces and text use their night treatment (decided by sky brightness, for contrast). */
  dark: boolean;
}

export interface SkyOptions {
  sunrise?: number;
  sunset?: number;
}

type Stop = [hour: number, zenith: string, mid: string, horizon: string, glow: string];

const STOPS: Stop[] = [
  [0.0, "#050A1E", "#0B1638", "#1B2656", "#2E3A86"],
  [4.5, "#07102A", "#142052", "#2A2D6E", "#4A3F8E"],
  [5.6, "#1B2A66", "#5A4E96", "#E8968A", "#FFB38A"],
  [6.4, "#3E66C2", "#9AAEE6", "#FFC9A3", "#FFD7A8"],
  [8.0, "#4E8AEE", "#93BDF8", "#DDEBFF", "#FFF1D6"],
  [12.0, "#3F7DEB", "#86B6F6", "#D6E8FF", "#FFFFFF"],
  [15.5, "#4378E0", "#93B3EE", "#E8EEFF", "#FFF1D9"],
  [17.3, "#4E6FC8", "#A8A9DA", "#FFD3A6", "#FFC48A"],
  [18.1, "#34408F", "#8A5FA6", "#FF9070", "#FF8A5C"],
  [18.8, "#1A2160", "#3F3486", "#A65A94", "#C46A8E"],
  [19.8, "#0A1234", "#17205A", "#303472", "#4A3F8E"],
  [24.0, "#050A1E", "#0B1638", "#1B2656", "#2E3A86"],
];

// ── OKLab ────────────────────────────────────────────────────────────────
type Lab = [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function hexToLab(hex: string): Lab {
  const n = parseInt(hex.slice(1), 16);
  const r = toLinear(((n >> 16) & 255) / 255);
  const g = toLinear(((n >> 8) & 255) / 255);
  const b = toLinear((n & 255) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function labToHex([L, A, B]: Lab): string {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return (
    "#" +
    rgb
      .map((c) => Math.round(Math.min(1, Math.max(0, toGamma(c))) * 255).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

export function mixColor(a: string, b: string, t: number): string {
  const x = hexToLab(a);
  const y = hexToLab(b);
  return labToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** WCAG relative luminance of a hex colour. */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * Below this luminance of the sky's middle band, ink text drops under 4.5:1
 * contrast and light text takes over (ink needs ≥ 0.23, white needs ≤ 0.18).
 */
const DARK_BELOW = 0.2;

// ── Sky ──────────────────────────────────────────────────────────────────
export function hourOf(date: Date): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

const PHASE_LABEL: Record<SkyPhase, string> = {
  night: "Night",
  dawn: "Dawn",
  morning: "Morning",
  day: "Daytime",
  golden: "Golden hour",
  dusk: "Dusk",
};

function phaseAt(h: number, sunrise: number, sunset: number): SkyPhase {
  if (h < sunrise - 0.6 || h >= sunset + 1.4) return "night";
  if (h < sunrise + 0.6) return "dawn";
  if (h < 11) return "morning";
  if (h < sunset - 1.2) return "day";
  if (h < sunset + 0.4) return "golden";
  return "dusk";
}

/** The sky's colour stops are drawn for a day with these sun times. */
export const CANONICAL_SUNRISE = 6;
export const CANONICAL_SUNSET = 18.25;

/**
 * Maps an hour on a real day (sunrise `sr`, sunset `ss`) to the matching hour
 * on the canonical day the colour stops are drawn for. Twilight keeps its
 * real length (90 minutes either side of sunrise and sunset, less on very
 * short days or nights); the middle of the day and of the night stretch or
 * shrink. Written as plain source so the pre-hydration script in the web app
 * runs exactly this code; `warpHour` below is the same function.
 */
export const WARP_SOURCE =
  "function(h,sr,ss){var d=((ss-sr)%24+24)%24,t=Math.min(1.5,d/4,(24-d)/4),a=[sr-t,sr+t,sr+d-t,sr+d+t,sr-t+24],c=[4.5,7.5,16.75,19.75,28.5];h=((h-a[0])%24+24)%24+a[0];for(var i=0;i<4;i++){if(h<=a[i+1])return(c[i]+((h-a[i])/(a[i+1]-a[i]))*(c[i+1]-c[i]))%24}return h%24}";

export function warpHour(h: number, sr: number, ss: number): number {
  const d = (((ss - sr) % 24) + 24) % 24;
  const t = Math.min(1.5, d / 4, (24 - d) / 4);
  const a = [sr - t, sr + t, sr + d - t, sr + d + t, sr - t + 24];
  const c = [4.5, 7.5, 16.75, 19.75, 28.5];
  const x = ((((h - a[0]!) % 24) + 24) % 24) + a[0]!;
  for (let i = 0; i < 4; i++) {
    if (x <= a[i + 1]!) return (c[i]! + ((x - a[i]!) / (a[i + 1]! - a[i]!)) * (c[i + 1]! - c[i]!)) % 24;
  }
  return x % 24;
}

/**
 * Where the sun or moon is: x 0→1 across its arc (rise to set), y 0→1 up to
 * the top. Works when the times cross midnight.
 */
export function bodyAt(hour: number, sunrise: number, sunset: number): Sky["body"] {
  const daySpan = (((sunset - sunrise) % 24) + 24) % 24 || 24;
  const sinceRise = (((hour - sunrise) % 24) + 24) % 24;
  const isDay = sinceRise <= daySpan;
  const x = isDay ? sinceRise / daySpan : (sinceRise - daySpan) / (24 - daySpan);
  return { kind: isDay ? "sun" : "moon", x, y: Math.sin(Math.PI * x) };
}

/**
 * @param at a Date, or a fractional hour 0–24
 * @param opts the day's real sunrise and sunset as fractional hours; the
 *   colours, stars and phase follow them. Defaults to the canonical day.
 */
export function skyAt(at: Date | number, opts: SkyOptions = {}): Sky {
  const sunrise = opts.sunrise ?? CANONICAL_SUNRISE;
  const sunset = opts.sunset ?? CANONICAL_SUNSET;
  const hour = (((typeof at === "number" ? at : hourOf(at)) % 24) + 24) % 24;
  // Colours, stars and phase are worked out on the canonical day.
  const c = warpHour(hour, sunrise, sunset);

  let i = STOPS.findIndex((s) => s[0] > c) - 1;
  if (i < 0) i = STOPS.length - 2;
  const a = STOPS[i]!;
  const b = STOPS[i + 1]!;
  const t = smooth((c - a[0]) / (b[0] - a[0]));

  const starsIn = Math.min(1, Math.max(0, (c - (CANONICAL_SUNSET + 0.5)) / 1.2));
  const starsOut = Math.min(1, Math.max(0, (CANONICAL_SUNRISE - 0.2 - c) / 1.2));
  const stars = c > 12 ? starsIn : starsOut;

  const phase = phaseAt(c, CANONICAL_SUNRISE, CANONICAL_SUNSET);
  const mid = mixColor(a[2], b[2], t);
  return {
    hour,
    phase,
    phaseLabel: PHASE_LABEL[phase],
    zenith: mixColor(a[1], b[1], t),
    mid,
    horizon: mixColor(a[3], b[3], t),
    glow: mixColor(a[4], b[4], t),
    body: bodyAt(hour, sunrise, sunset),
    stars,
    dark: luminance(mid) < DARK_BELOW,
  };
}

/** A pinned hour for each sky mode. `live` follows the clock. */
export const PINNED_HOURS = { day: 11, night: 22 } as const;

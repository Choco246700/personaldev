/**
 * The fixed sky behind every page: gradient, sun/moon glow (positioned by CSS
 * variables), grain, and a deterministic star field that fades in at night.
 */
function stars(count: number, seed: number) {
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  return Array.from({ length: count }, () => ({
    x: rnd() * 100,
    y: rnd() * 62,
    r: rnd() < 0.08 ? 1.4 : rnd() * 0.8 + 0.35,
    d: (rnd() * 6 + 3).toFixed(1),
  }));
}

const FIELD = stars(140, 20261203);

export function SkyBackdrop() {
  return (
    <div className="sky" aria-hidden>
      <svg className="sky-stars" width="100%" height="100%" preserveAspectRatio="none">
        {FIELD.map((st, i) => (
          <circle
            key={i}
            cx={`${st.x}%`}
            cy={`${st.y}%`}
            r={st.r}
            fill="white"
            style={st.r > 1 ? { animation: `twinkle ${st.d}s ease-in-out infinite` } : undefined}
          />
        ))}
      </svg>
    </div>
  );
}

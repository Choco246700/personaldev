/**
 * Where the tour's card goes: next to what it's pointing at, on the first side
 * with room for it, never off screen. With nothing to point at, or no room on
 * any side, it sits centred (large screens) or along the bottom (phones).
 */

export type Box = { top: number; left: number; width: number; height: number };
export type Side = "below" | "above" | "right" | "left";
export type Placement = { top: number; left: number; side: Side | "center" | "dock" };

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));

export function placeCard(
  target: Box | null,
  card: { width: number; height: number },
  view: { width: number; height: number },
  { prefer = ["below", "above", "right", "left"] as Side[], gap = 14, margin = 12 } = {},
): Placement {
  const centered = { top: Math.max(margin, (view.height - card.height) / 2), left: Math.max(margin, (view.width - card.width) / 2) };
  if (!target) return { ...centered, side: "center" };

  const hCentre = clamp(target.left + target.width / 2 - card.width / 2, margin, view.width - card.width - margin);
  const vCentre = clamp(target.top + target.height / 2 - card.height / 2, margin, view.height - card.height - margin);
  const tries: Record<Side, () => Placement | null> = {
    below: () => {
      const top = target.top + target.height + gap;
      return top + card.height <= view.height - margin ? { top, left: hCentre, side: "below" } : null;
    },
    above: () => {
      const top = target.top - gap - card.height;
      return top >= margin ? { top, left: hCentre, side: "above" } : null;
    },
    right: () => {
      const left = target.left + target.width + gap;
      return left + card.width <= view.width - margin ? { top: vCentre, left, side: "right" } : null;
    },
    left: () => {
      const left = target.left - gap - card.width;
      return left >= margin ? { top: vCentre, left, side: "left" } : null;
    },
  };
  for (const side of [...prefer, ...(["below", "above", "right", "left"] as Side[]).filter((s) => !prefer.includes(s))]) {
    const p = tries[side]();
    if (p) return p;
  }
  // No side has room (a big target on a small screen): along the bottom, out of the target's way where possible.
  const bottom = view.height - card.height - margin;
  const top = target.top + target.height / 2 > view.height / 2 ? margin : bottom;
  return { top: Math.max(margin, top), left: centered.left, side: "dock" };
}

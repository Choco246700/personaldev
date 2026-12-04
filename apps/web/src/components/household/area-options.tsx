import type { AreaDTO } from "@/lib/types";

/**
 * The <option>s for an area picker: the user's own areas, then those others
 * share with them. `sharedOnly` is for someone else's item, which can only
 * move between shared areas.
 */
export function AreaOptions({ areas, sharedOnly, noneLabel = "No area" }: { areas?: AreaDTO[]; sharedOnly?: boolean; noneLabel?: string | null }) {
  const usable = (areas ?? []).filter((a) => !sharedOnly || a.householdId);
  const mine = usable.filter((a) => a.mine);
  const others = usable.filter((a) => !a.mine);
  return (
    <>
      {noneLabel !== null && !sharedOnly ? <option value="">{noneLabel}</option> : null}
      {mine.map((a) => (
        <option key={a.id} value={a.id}>
          {a.householdId ? `${a.name} (shared)` : a.name}
        </option>
      ))}
      {others.length ? (
        <optgroup label="Shared with you">
          {others.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}, from {a.ownerName?.split(" ")[0]}
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  );
}

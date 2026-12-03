"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** False during SSR and hydration, true afterwards. Use to gate clock-dependent UI. */
export function useMounted() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

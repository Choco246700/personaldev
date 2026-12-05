"use client";

import type { ReminderSound } from "@lifepilot/core/schemas";

/**
 * Reminder sounds, made in the browser with the Web Audio API: no audio
 * files to download, and each one short and soft.
 *
 * Browsers only let a page make sound once the person has clicked or typed
 * on it. `unlockSoundOnFirstTouch` starts the audio on that first touch, so
 * a reminder later on can be heard; until then a reminder still shows, just
 * silently.
 */

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === "undefined" || typeof AudioContext === "undefined") return null;
  ctx ??= new AudioContext();
  return ctx;
}

/** Starts audio on the first click, tap or key press in the page. */
export function unlockSoundOnFirstTouch() {
  const unlock = () => {
    void context()?.resume();
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  return unlock;
}

/** One note: a quick rise, then a gentle fade. */
function tone(ac: AudioContext, out: AudioNode, { freq, at, length, peak, type = "sine" }: { freq: number; at: number; length: number; peak: number; type?: OscillatorType }) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

const SOUNDS: Record<Exclude<ReminderSound, "none">, (ac: AudioContext, out: AudioNode, t: number) => void> = {
  // Two rising notes, like a soft doorbell.
  chime: (ac, out, t) => {
    tone(ac, out, { freq: 659.25, at: t, length: 0.9, peak: 0.5 });
    tone(ac, out, { freq: 1318.5, at: t, length: 0.4, peak: 0.08 });
    tone(ac, out, { freq: 880, at: t + 0.18, length: 1.3, peak: 0.5 });
    tone(ac, out, { freq: 1760, at: t + 0.18, length: 0.5, peak: 0.08 });
  },
  // A single struck bell: a few out-of-step overtones that fade at different speeds.
  bell: (ac, out, t) => {
    const f = 523.25;
    tone(ac, out, { freq: f, at: t, length: 2.2, peak: 0.45 });
    tone(ac, out, { freq: f * 2.76, at: t, length: 1.2, peak: 0.14 });
    tone(ac, out, { freq: f * 5.4, at: t, length: 0.6, peak: 0.06 });
    tone(ac, out, { freq: f * 0.5, at: t, length: 1.6, peak: 0.12 });
  },
  // Two short, quiet beeps.
  beep: (ac, out, t) => {
    tone(ac, out, { freq: 880, at: t, length: 0.14, peak: 0.35, type: "triangle" });
    tone(ac, out, { freq: 880, at: t + 0.2, length: 0.14, peak: 0.35, type: "triangle" });
  },
};

export const SOUND_LABELS: Record<ReminderSound, string> = {
  chime: "Soft chime",
  bell: "Bell",
  beep: "Gentle beep",
  none: "No sound",
};

/**
 * Plays a reminder sound. Returns whether it could be heard: false when it's
 * set to none, or the page hasn't been touched yet so the browser blocks it.
 */
export async function playSound(sound: ReminderSound): Promise<boolean> {
  if (sound === "none") return false;
  const ac = context();
  if (!ac) return false;
  if (ac.state !== "running") {
    // Works when called from a click (the test button). Otherwise the browser may never answer, so don't wait long.
    await Promise.race([ac.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 150))]);
    // The state can change during the wait above.
    if ((ac.state as AudioContextState) !== "running") return false;
  }
  const out = ac.createGain();
  out.gain.value = 0.6;
  out.connect(ac.destination);
  SOUNDS[sound](ac, out, ac.currentTime + 0.02);
  return true;
}

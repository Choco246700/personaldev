"use client";

import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/misc";
import { useUI } from "./ui-context";

/** Keyboard shortcuts, and what the capture box understands. Opens with "?" or from Settings. */

const KEYS: { keys: string[][]; what: string }[] = [
  { keys: [["C"], ["N"]], what: "Capture a task, event, reminder or note" },
  { keys: [["⌘", "K"], ["/"]], what: "Search everything" },
  { keys: [["?"]], what: "Show this list" },
  { keys: [["Esc"]], what: "Close a window or panel" },
];

// Each one checked against the capture parser (packages/core/src/capture.ts).
const EXAMPLES: { say: string; get: string }[] = [
  { say: "Dentist Thursday 3pm", get: "A task due Thursday at 3:00 pm" },
  { say: "Team meeting tomorrow 2pm-3pm", get: "An event on your calendar, from 2 to 3" },
  { say: "Remind me to call Mum at 6pm", get: "A task with a reminder at 6:00 pm" },
  { say: "Water the plants every Monday", get: "A task that repeats every Monday" },
  { say: "Read chapter 4 #school p1 for 45m", get: "Tagged “school”, top priority, about 45 minutes" },
  { say: "idea: a garden on the balcony", get: "A note instead of a task" },
];

export function HelpDialog() {
  const { helpOpen, setHelpOpen } = useUI();
  return (
    <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
      <DialogContent title="Shortcuts and tips" description="Ways to get around faster." className="veil-solid w-[min(640px,calc(100vw-24px))]">
        <section aria-labelledby="help-keys">
          <h3 id="help-keys" className="text-[13px] font-semibold text-fg-muted">
            Keyboard
          </h3>
          <dl className="mt-2 divide-y divide-line">
            {KEYS.map((k) => (
              <div key={k.what} className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-[14.5px]">{k.what}</dt>
                <dd className="flex shrink-0 items-center gap-1.5 text-[13px] text-fg-faint">
                  {k.keys.map((combo, i) => (
                    <span key={combo.join("+")} className="flex items-center gap-1">
                      {i > 0 ? <span className="mx-0.5">or</span> : null}
                      {combo.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-labelledby="help-capture" className="mt-6">
          <h3 id="help-capture" className="text-[13px] font-semibold text-fg-muted">
            Type it the way you’d say it
          </h3>
          <dl className="mt-2 divide-y divide-line">
            {EXAMPLES.map((x) => (
              <div key={x.say} className="grid grid-cols-1 gap-x-6 gap-y-0.5 py-2.5 sm:grid-cols-2">
                <dt className="font-mono text-[13.5px]">{x.say}</dt>
                <dd className="text-[14px] text-fg-muted">{x.get}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[13px] text-fg-faint">When something could mean two things, like which Thursday, LifePilot asks instead of guessing.</p>
        </section>
      </DialogContent>
    </Dialog>
  );
}

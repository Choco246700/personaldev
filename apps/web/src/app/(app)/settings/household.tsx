"use client";

import { format } from "date-fns";
import { Mail, Users, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/household/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Chip } from "@/components/ui/misc";
import { cn } from "@/lib/cn";
import { useHousehold, useHouseholdAction } from "@/lib/queries";
import type { HouseholdDTO } from "@/lib/types";
import { Section } from "./settings-ui";

const first = (name: string) => name.split(" ")[0] || name;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function HouseholdSection() {
  const { data } = useHousehold();
  return (
    <Section
      id="household"
      title="Household"
      description="Share parts of LifePilot with the people you live with. Members can see and edit the areas you choose to share, with their tasks, events, notes and bills, and read the documents you share. Reminders, habits, goals and spending stay yours."
    >
      {!data ? (
        <div className="h-24 animate-pulse rounded-[16px] bg-well" />
      ) : data.household ? (
        <Members data={data} household={data.household} />
      ) : (
        <NoHousehold data={data} />
      )}
    </Section>
  );
}

function NoHousehold({ data }: { data: HouseholdDTO }) {
  const act = useHouseholdAction();
  const [name, setName] = useState("");
  return (
    <div className="flex flex-col gap-6">
      {data.invitations.length ? (
        <ul className="flex flex-col gap-2">
          {data.invitations.map((inv) => (
            <li key={inv.id} className="flex flex-wrap items-center gap-3 rounded-[16px] bg-[color-mix(in_oklab,var(--accent)_9%,transparent)] px-4 py-3">
              <Mail className="size-4 text-accent" />
              <p className="min-w-0 flex-1 text-[15px]">
                {inv.invitedBy ? `${inv.invitedBy} invited you to ` : "You're invited to "}
                <span className="font-semibold">{inv.household}</span>
                <span className="block text-[12.5px] text-fg-faint">Open until {format(new Date(inv.expiresAt), "d MMMM")}</span>
              </p>
              <Button size="sm" variant="ghost" disabled={act.isPending} onClick={() => act.mutate({ path: `/invitations/${inv.id}`, method: "DELETE" })}>
                Decline
              </Button>
              <Button
                size="sm"
                variant="primary"
                loading={act.isPending && act.variables?.method === "POST"}
                onClick={() => act.mutate({ path: `/invitations/${inv.id}` }, { onSuccess: () => toast.success(`You've joined ${inv.household}`) })}
              >
                Join
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex max-w-md flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) act.mutate({ body: { name: name.trim() } }, { onSuccess: () => setName("") });
        }}
      >
        <p className="text-[15px]">{data.invitations.length ? "Or start your own" : "Start a household"}</p>
        <p className="text-[13px] text-fg-faint">You can invite people once it's set up.</p>
        <div className="mt-1 flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Household name, like The Mensah home" aria-label="Household name" maxLength={60} />
          <Button type="submit" disabled={!name.trim()} loading={act.isPending && !act.variables?.path}>
            <Users className="size-4" />
            Start
          </Button>
        </div>
      </form>
    </div>
  );
}

function Members({ data, household }: { data: HouseholdDTO; household: NonNullable<HouseholdDTO["household"]> }) {
  const act = useHouseholdAction();
  const owner = household.role === "owner";
  const [email, setEmail] = useState("");
  const [removing, setRemoving] = useState<{ userId: string; name: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [items, setItems] = useState<"take" | "leave">("take");
  const others = household.members.filter((m) => m.userId !== data.you);
  const heir = owner ? others[0] : undefined;

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex -space-x-2">
          {household.members.map((m) => (
            <Avatar key={m.userId} name={m.name} size={40} />
          ))}
        </div>
        <div className="min-w-0 flex-1">
          {owner ? (
            <input
              aria-label="Household name"
              defaultValue={household.name}
              maxLength={60}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== household.name) act.mutate({ method: "PATCH", body: { name: v } }, { onSuccess: () => toast.success("Renamed", { id: "household" }) });
              }}
              className="-ml-2 h-10 w-full max-w-sm rounded-lg bg-transparent px-2 font-display text-[22px] outline-none focus:bg-pane"
            />
          ) : (
            <p className="font-display text-[22px]">{household.name}</p>
          )}
          <p className="text-[13px] text-fg-faint">
            {plural(household.members.length, "person", "people")}
            {household.sharedAreas || household.sharedDocuments
              ? ` · sharing ${[household.sharedAreas && plural(household.sharedAreas, "area"), household.sharedDocuments && plural(household.sharedDocuments, "document")].filter(Boolean).join(" and ")}`
              : " · nothing shared yet"}
          </p>
        </div>
      </div>

      <ul className="flex flex-col">
        {household.members.map((m) => (
          <li key={m.userId} className="group flex items-center gap-3 rounded-[12px] px-2 py-2 hover:bg-well">
            <Avatar name={m.name} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px]">
                {m.name}
                {m.userId === data.you ? <span className="ml-2 text-xs text-fg-faint">You</span> : null}
              </span>
              <span className="block truncate text-[12.5px] text-fg-faint">{m.email}</span>
            </span>
            {m.role === "owner" ? <Chip tone="accent">Owner</Chip> : null}
            {owner && m.userId !== data.you ? (
              <Button size="sm" variant="ghost" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => setRemoving({ userId: m.userId, name: m.name })}>
                Remove
              </Button>
            ) : null}
          </li>
        ))}
        {household.invites.map((inv) => (
          <li key={inv.id} className="group flex items-center gap-3 rounded-[12px] px-2 py-2 hover:bg-well">
            <span aria-hidden className="grid size-[30px] place-items-center rounded-full border border-dashed border-line-strong text-fg-faint">
              <Mail className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px]">{inv.email}</span>
              <span className="block text-[12.5px] text-fg-faint">Invited {format(new Date(inv.createdAt), "d MMM")} · open until {format(new Date(inv.expiresAt), "d MMM")}</span>
            </span>
            <button
              type="button"
              aria-label={`Cancel the invitation to ${inv.email}`}
              onClick={() => act.mutate({ path: `/invites/${inv.id}`, method: "DELETE" })}
              className="grid size-8 place-items-center rounded-lg text-fg-faint hover:text-danger"
            >
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>

      {owner ? (
        <form
          className="flex max-w-md flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const to = email.trim();
            if (!to) return;
            act.mutate(
              { path: "/invites", body: { email: to } },
              {
                onSuccess: () => {
                  setEmail("");
                  toast.success(`Invitation sent to ${to}`);
                },
              },
            );
          }}
        >
          <p className="text-[15px]">Invite someone</p>
          <p className="text-[13px] text-fg-faint">They'll get an email, and can join once they've signed in with that address. No account yet? They can create one with it.</p>
          <div className="mt-1 flex gap-2">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their email address" aria-label="Email address to invite" autoComplete="off" />
            <Button type="submit" disabled={!email.trim()} loading={act.isPending && act.variables?.path === "/invites"}>
              Invite
            </Button>
          </div>
        </form>
      ) : null}

      <div>
        <p className="text-[13px] text-fg-muted">
          To share an area, turn on sharing for it under <a href="#areas" className="text-accent hover:underline">Areas</a>. To share a document, open it and choose Share.
        </p>
        <Button size="sm" variant="ghost" className="mt-4 -ml-3 text-danger" onClick={() => setLeaving(true)}>
          Leave {household.name}
        </Button>
      </div>

      <Dialog open={removing !== null} onOpenChange={(v) => !v && setRemoving(null)}>
        <DialogContent
          title={removing ? `Remove ${first(removing.name)}?` : ""}
          description={removing ? `${first(removing.name)} takes what they added to shared areas with them. Areas and documents they shared stop being shared.` : ""}
        >
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={act.isPending}
              onClick={() => removing && act.mutate({ path: `/members/${removing.userId}`, method: "DELETE" }, { onSuccess: () => setRemoving(null) })}
            >
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={leaving} onOpenChange={setLeaving}>
        <DialogContent
          title={`Leave ${household.name}?`}
          description={[
            "Your shared areas and documents go back to being just yours, and everyone takes back what they added to your areas.",
            owner ? (heir ? `${first(heir.name)} will look after the household.` : "You're the only one in it, so the household will be deleted.") : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {others.length ? <ItemsChoice value={items} onChange={setItems} household={household.name} /> : null}
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setLeaving(false)}>Stay</Button>
            <Button variant="danger" loading={act.isPending} onClick={() => act.mutate({ path: "/leave", body: { items } }, { onSuccess: () => setLeaving(false) })}>
              Leave
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * What happens to what someone added to other people's shared areas when
 * they go: they take it with them, or leave it for the household.
 */
export function ItemsChoice({ value, onChange, household, deleting }: { value: "take" | "leave"; onChange: (v: "take" | "leave") => void; household: string; deleting?: boolean }) {
  const options = [
    {
      value: "take" as const,
      title: deleting ? "Delete them with my account" : "Take them with me",
      hint: deleting ? "Tasks, events, notes and bills you added to shared areas go too." : "Tasks, events, notes and bills you added to shared areas become just yours again.",
    },
    {
      value: "leave" as const,
      title: `Leave them for ${household}`,
      hint: "They stay in the shared areas, looked after by each area's owner.",
    },
  ];
  return (
    <fieldset className="mt-1 flex flex-col gap-2">
      <legend className="mb-2 text-[13px] font-medium text-fg-muted">What you added to shared areas</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            "flex cursor-pointer items-start gap-3 rounded-[14px] px-3.5 py-3 ring-1 transition-colors",
            value === o.value ? "bg-[color-mix(in_oklab,var(--accent)_8%,transparent)] ring-accent" : "ring-line hover:bg-well",
          )}
        >
          <input type="radio" name="household-items" value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-1 accent-[var(--accent)]" />
          <span>
            <span className="block text-[15px]">{o.title}</span>
            <span className="block text-[12.5px] text-fg-faint">{o.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

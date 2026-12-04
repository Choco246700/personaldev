"use client";

import { FileText, ImageIcon, TriangleAlert, Users } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { useAddedBy } from "@/lib/queries";
import type { DocumentDTO } from "@/lib/types";

export const fileUrl = (d: Pick<DocumentDTO, "id">, opts: { preview?: boolean; download?: boolean; v?: string | null } = {}) => {
  const p = new URLSearchParams();
  if (opts.preview) p.set("preview", "1");
  if (opts.download) p.set("download", "1");
  if (opts.v) p.set("v", opts.v);
  const qs = p.toString();
  return `/api/v1/documents/${d.id}/file${qs ? `?${qs}` : ""}`;
};

export const isReading = (d: Pick<DocumentDTO, "status">) => d.status === "queued" || d.status === "processing";

const TYPE_SHORT: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
  "text/plain": "TXT",
};

/**
 * A document drawn as a sheet of paper: its preview when there is one, while
 * it's being read a band of light passes down the page.
 */
export function Paper({ doc, className, children }: { doc: DocumentDTO; className?: string; children?: React.ReactNode }) {
  const reading = isReading(doc);
  // Pages fill the sheet from the top; landscape scans (cards, receipts photographed sideways) are shown whole.
  const [landscape, setLandscape] = useState(false);
  const sharedBy = useAddedBy()(doc.userId);
  return (
    <div
      className={cn(
        "relative aspect-[3/4] overflow-hidden rounded-[10px] bg-[#FBFAF7] text-[#1B2240] shadow-[0_1px_0_rgb(255_255_255/0.6)_inset,0_1px_2px_rgb(10_20_60/0.12),0_12px_28px_-14px_rgb(10_20_60/0.45)] ring-1 ring-[rgb(10_20_60/0.07)] night:brightness-[0.88]",
        className,
      )}
    >
      {doc.thumbKey ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={fileUrl(doc, { preview: true, v: doc.processedAt })}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={(e) => setLandscape(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight * 1.05)}
          className={cn("size-full", landscape ? "object-contain p-[7%]" : "object-cover object-top")}
        />
      ) : (
        <div className="flex size-full flex-col justify-between p-[9%]">
          <div className="flex flex-col gap-[7%]" aria-hidden>
            {[86, 64, 92, 48, 78, 70].map((w, i) => (
              <span key={i} className="h-[3px] rounded-full bg-[#1B2240]/10" style={{ width: `${w}%` }} />
            ))}
          </div>
          <div className="flex items-end justify-between text-[#1B2240]/45">
            {doc.mimeType.startsWith("image/") ? <ImageIcon className="size-5" /> : <FileText className="size-5" />}
            <span className="text-[11px] font-semibold tracking-wide">{TYPE_SHORT[doc.mimeType] ?? "FILE"}</span>
          </div>
        </div>
      )}

      {reading ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          <div className="absolute inset-0 bg-[#FBFAF7]/35" />
          <div className="absolute inset-x-0 h-1/2 animate-[read-sweep_1.8s_var(--ease-glide)_infinite] bg-[linear-gradient(to_bottom,transparent,color-mix(in_oklab,var(--accent)_28%,transparent)_70%,color-mix(in_oklab,var(--accent)_70%,white)_96%,transparent)]" />
        </div>
      ) : null}

      {doc.status === "failed" ? (
        <div className="absolute inset-x-2 top-2 flex items-center gap-1.5 rounded-full bg-[#FFF1EC] px-2 py-1 text-[11px] font-medium text-[#B4361C] shadow-sm">
          <TriangleAlert className="size-3 shrink-0" />
          Couldn’t read
        </div>
      ) : null}
      {doc.householdId ? (
        <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-[#1B2240]/75 px-2 py-1 text-[10.5px] font-medium text-white shadow-sm backdrop-blur-sm">
          <Users className="size-3 shrink-0" />
          {sharedBy ? `From ${sharedBy}` : "Shared"}
        </div>
      ) : null}
      {children}
    </div>
  );
}

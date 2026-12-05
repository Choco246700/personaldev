import { MAX_DOCUMENT_BYTES } from "@lifepilot/core/schemas";

/**
 * The largest document that can be uploaded here. 25 MB by default; hosting
 * with a smaller request limit sets NEXT_PUBLIC_MAX_DOCUMENT_MB (Vercel
 * refuses request bodies over about 4.5 MB, so it's set to 4 there). Read at
 * build time, so the upload screen and the server agree.
 */
const configured = Number(process.env.NEXT_PUBLIC_MAX_DOCUMENT_MB);
export const maxDocumentBytes = Number.isFinite(configured) && configured > 0 ? Math.min(configured * 1024 * 1024, MAX_DOCUMENT_BYTES) : MAX_DOCUMENT_BYTES;
export const maxDocumentLabel = `${Math.round((maxDocumentBytes / 1024 / 1024) * 10) / 10} MB`;

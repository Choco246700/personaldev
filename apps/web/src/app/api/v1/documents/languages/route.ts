import { OCR_LANGUAGES } from "@lifepilot/core/schemas";
import { route } from "@/server/http";
import { installedOcrLanguages } from "@/server/services/documents";

/** The languages documents can be read in, and which of them the worker has installed. */
export const GET = route(async () => {
  const { installed, reportedAt } = await installedOcrLanguages();
  return {
    languages: OCR_LANGUAGES.map((l) => ({ ...l, installed: installed ? installed.includes(l.code) : null })),
    reportedAt,
  };
});

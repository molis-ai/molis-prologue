import { DEFAULT_SEGMENT_LIMITS, type ContextCompactor, type SegmentLimits, type StretchRequest } from "../../src/context/core/index.js";

type PageRequest = Parameters<NonNullable<ContextCompactor["segments"]>["page"]>[0];
/** Writes stretches and the page without a model, and remembers what it was asked. Each stretch names the marks its records hold. */
export function segmentWriter(options: {
  readonly limits?: Partial<SegmentLimits>;
  readonly stretch?: (request: StretchRequest, count: number) => string | undefined | Promise<string | undefined>;
  readonly page?: (request: PageRequest, count: number) => string | undefined | Promise<string | undefined>;
} = {}) {
  const stretches: StretchRequest[] = [], pages: PageRequest[] = [];
  const marks = (request: StretchRequest): string => [...new Set(request.records.flatMap((one) => one.text.match(/\b[A-Z]{3,}-FACT\b/gu) ?? []))].join(" ");
  const compactor: ContextCompactor = Object.assign(() => Promise.reject(new Error("a whole snapshot was asked for")), { segments: {
    limits: { ...DEFAULT_SEGMENT_LIMITS, leastTokens: 40, ...options.limits },
    async stretch(request: StretchRequest) {
      stretches.push(request);
      return await options.stretch?.(request, stretches.length) ?? `${request.merged ? "Merged" : "Stretch"} ${String(stretches.length)}\nIt held ${marks(request)}.`;
    },
    async page(request: PageRequest) {
      pages.push(request);
      return await options.page?.(request, pages.length) ?? `PAGE-${String(pages.length)}`;
    },
  } });
  return { compactor, stretches, pages, marks };
}

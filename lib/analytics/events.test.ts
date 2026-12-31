import { describe, expect, it } from "vitest";
import { TOOLS } from "@/lib/tools";
import {
  ANNOTATION_KINDS,
  COMPRESS_LEVELS,
  EVENT_DATA_KEYS,
  FAILURE_REASONS,
  FILE_COUNT_BUCKETS,
  MARK_KINDS,
  PAGE_COUNT_BUCKETS,
  TOOL_ACTIONS,
  TRACKED_TOOLS,
  failureReason,
  fileCountBucket,
  pageCountBucket,
  toolEvent,
} from "./events";

describe("fileCountBucket", () => {
  it.each([
    [0, "1"],
    [1, "1"],
    [2, "2"],
    [3, "3-5"],
    [5, "3-5"],
    [6, "6-10"],
    [10, "6-10"],
    [11, "11+"],
    [500, "11+"],
  ])("%i files -> %s", (n, bucket) => {
    expect(fileCountBucket(n)).toBe(bucket);
  });
});

describe("pageCountBucket", () => {
  it.each([
    [0, "1-10"],
    [1, "1-10"],
    [10, "1-10"],
    [11, "11-50"],
    [50, "11-50"],
    [51, "51-200"],
    [200, "51-200"],
    [201, "201+"],
    [100000, "201+"],
  ])("%i pages -> %s", (n, bucket) => {
    expect(pageCountBucket(n)).toBe(bucket);
  });
});

describe("failureReason", () => {
  it("keeps known categories", () => {
    for (const reason of FAILURE_REASONS) expect(failureReason(reason)).toBe(reason);
  });

  it("maps anything else to unknown, so free text never reaches analytics", () => {
    expect(failureReason("cancelled")).toBe("unknown");
    expect(failureReason("secret-report.pdf is damaged")).toBe("unknown");
    expect(failureReason("")).toBe("unknown");
  });
});

describe("toolEvent", () => {
  it("builds a named event with bucketed counts", () => {
    expect(toolEvent("merge-pdf", "completed", { files: 3, pages: 42 })).toEqual({
      name: "merge-pdf-completed",
      data: { tool: "merge-pdf", files: "3-5", pages: "11-50" },
    });
  });

  it("builds split events from output-file and source-page counts", () => {
    expect(toolEvent("split-pdf", "completed", { files: 12, pages: 12 })).toEqual({
      name: "split-pdf-completed",
      data: { tool: "split-pdf", files: "11+", pages: "11-50" },
    });
    // Split's own "range" guard has no category of its own.
    expect(toolEvent("split-pdf", "failed", { files: 1, pages: 3, reason: "range" }).data.reason).toBe("unknown");
  });

  it("builds organize events from the result's page count, with no file count", () => {
    expect(toolEvent("organize-pdf", "completed", { pages: 14 })).toEqual({
      name: "organize-pdf-completed",
      data: { tool: "organize-pdf", pages: "11-50" },
    });
    expect(toolEvent("organize-pdf", "failed", { pages: 3, reason: "encrypted" }).data).toEqual({
      tool: "organize-pdf",
      pages: "1-10",
      reason: "encrypted",
    });
  });

  it("builds rotate events from the page count, with no file count", () => {
    expect(toolEvent("rotate-pdf", "completed", { pages: 60 })).toEqual({
      name: "rotate-pdf-completed",
      data: { tool: "rotate-pdf", pages: "51-200" },
    });
  });

  it("builds watermark events with the page count and the kind of watermark only", () => {
    expect(toolEvent("watermark-pdf", "completed", { pages: 60, mark: "image" })).toEqual({
      name: "watermark-pdf-completed",
      data: { tool: "watermark-pdf", pages: "51-200", mark: "image" },
    });
  });

  it("builds annotate events with each type of annotation once, in a fixed order", () => {
    expect(toolEvent("annotate-pdf", "completed", { pages: 3, kinds: ["pen", "highlight", "pen"] })).toEqual({
      name: "annotate-pdf-completed",
      data: { tool: "annotate-pdf", pages: "1-10", kinds: "highlight,pen" },
    });
  });

  it("drops annotation types that are not on the list", () => {
    const kinds = ["secret words", "note"] as unknown as ["note"];
    expect(toolEvent("annotate-pdf", "started", { kinds }).data.kinds).toBe("note");
  });

  it("builds extract-text events, including copies and pages without text", () => {
    expect(toolEvent("extract-text", "copied", { pages: 14 })).toEqual({
      name: "extract-text-copied",
      data: { tool: "extract-text", pages: "11-50" },
    });
    expect(toolEvent("extract-text", "failed", { pages: 3, reason: "no-text" }).data).toEqual({
      tool: "extract-text",
      pages: "1-10",
      reason: "no-text",
    });
  });

  it("builds remove-pdf-password events, with a wrong password as a category only", () => {
    expect(toolEvent("remove-pdf-password", "failed", { reason: "wrong-password" })).toEqual({
      name: "remove-pdf-password-failed",
      data: { tool: "remove-pdf-password", reason: "wrong-password" },
    });
  });

  it("builds images-to-pdf events with the image count, and unsupported HEIC photos as a category", () => {
    expect(toolEvent("images-to-pdf", "completed", { files: 7 })).toEqual({
      name: "images-to-pdf-completed",
      data: { tool: "images-to-pdf", files: "6-10" },
    });
    expect(toolEvent("images-to-pdf", "failed", { files: 1, reason: "heic-unsupported" }).data).toEqual({
      tool: "images-to-pdf",
      files: "1",
      reason: "heic-unsupported",
    });
  });

  it("includes only the counts it is given", () => {
    expect(toolEvent("merge-pdf", "started", { files: 2 }).data).toEqual({ tool: "merge-pdf", files: "2" });
    expect(toolEvent("merge-pdf", "cancelled").data).toEqual({ tool: "merge-pdf" });
  });

  it("sends a failure category, not the raw value", () => {
    expect(toolEvent("merge-pdf", "failed", { files: 2, reason: "timeout" }).data.reason).toBe("timeout");
    expect(toolEvent("merge-pdf", "failed", { reason: "a.pdf: bad xref" }).data.reason).toBe("unknown");
  });

  it("keeps every value inside the allowed lists and names within 50 characters", () => {
    const allowed = new Set<string>([
      ...TRACKED_TOOLS,
      ...FILE_COUNT_BUCKETS,
      ...PAGE_COUNT_BUCKETS,
      ...MARK_KINDS,
      ...ANNOTATION_KINDS,
      ...COMPRESS_LEVELS,
      ...FAILURE_REASONS,
    ]);
    for (const tool of TRACKED_TOOLS) {
      for (const action of TOOL_ACTIONS) {
        const event = toolEvent(tool, action, { files: 7, pages: 300, mark: "text", kinds: ANNOTATION_KINDS, level: "target-size", reason: "no-gain" });
        expect(event.name.length).toBeLessThanOrEqual(50);
        for (const [key, value] of Object.entries(event.data)) {
          expect(EVENT_DATA_KEYS).toContain(key);
          for (const part of value.split(",")) expect(allowed.has(part)).toBe(true);
        }
      }
    }
  });
});

describe("TRACKED_TOOLS", () => {
  it("lists every available tool, so new tools are not forgotten", () => {
    const available = TOOLS.filter((t) => t.available).map((t) => t.slug);
    expect([...TRACKED_TOOLS].sort()).toEqual(available.sort());
  });
});

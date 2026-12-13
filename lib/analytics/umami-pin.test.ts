import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The self-hosted tracker must match the hash recorded when it was reviewed (public/analytics/README.md).
const dir = path.resolve(import.meta.dirname, "../../public/analytics");

describe("pinned Umami tracker", () => {
  it("matches the reviewed sha256", () => {
    const readme = readFileSync(path.join(dir, "README.md"), "utf8");
    const recorded = /\| sha256 \| `([0-9a-f]{64})` \|/.exec(readme)?.[1];
    expect(recorded, "README.md records a sha256").toBeTruthy();
    const actual = createHash("sha256").update(readFileSync(path.join(dir, "umami.js"))).digest("hex");
    expect(actual).toBe(recorded);
  });

  it("ships with its license", () => {
    expect(readFileSync(path.join(dir, "LICENSE"), "utf8")).toContain("MIT License");
  });
});

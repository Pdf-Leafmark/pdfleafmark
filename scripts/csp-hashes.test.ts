import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { inlineScriptHashes, inlineStyleProblems } from "./csp-hashes.mjs";

const sha = (s: string) => `'sha256-${createHash("sha256").update(s, "utf8").digest("base64")}'`;

describe("inlineScriptHashes", () => {
  it("hashes executable inline scripts and skips external, data and empty ones", () => {
    const html = [
      `<script>self.a=1</script>`,
      `<script id="x" type="module">import "./m.js"</script>`,
      `<script src="/_next/static/chunk.js"></script>`,
      `<script type="application/json">{"a":1}</script>`,
      `<script></script>`,
      `<script>self.a=1</script>`,
    ].join("");
    expect(inlineScriptHashes(html)).toEqual([sha("self.a=1"), sha(`import "./m.js"`)].sort());
  });
});

describe("inlineStyleProblems", () => {
  it("flags <style> elements and style attributes", () => {
    expect(inlineStyleProblems(`<div class="a">ok</div>`)).toEqual([]);
    expect(inlineStyleProblems(`<style>a{}</style>`)).toEqual(["<style> element"]);
    expect(inlineStyleProblems(`<div style="color:red">x</div>`)).toEqual(['style="" attribute']);
  });
});

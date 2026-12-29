import { describe, expect, it } from "vitest";
import { keptFields, readAnswersFile, writeAnswersFile } from "./answers-file";
import type { Answers, FormField } from "./fields";

const base = (id: string) => ({
  id, name: `Form.${id}`, label: id, required: false, readOnly: false, undrawn: false,
  widgets: [{ page: 0, rect: { x: 0, y: 0, width: 9, height: 9 } }],
});
const text = {
  type: "text", multiline: false, password: false, maxLength: null, comb: false, fontSize: null, align: "left", dateFormat: null, color: "#000000",
} as const;

const FIELDS: readonly FormField[] = [
  { ...base("name"), ...text },
  { ...base("short"), ...text, maxLength: 2 },
  { ...base("pin"), ...text, password: true },
  { ...base("fixed"), ...text, readOnly: true },
  { ...base("nameless"), ...text, name: "" },
  { ...base("days"), type: "list", multiple: true, fontSize: null, color: "#000000", options: [{ value: "m", label: "Mon" }, { value: "t", label: "Tue" }] },
  { ...base("sign"), type: "signature", signed: false },
];
const ANSWERS: Answers = { name: "Zoë", short: "ab", pin: "1234", fixed: "x", nameless: "y", days: ["m", "t"], sign: "picture-1" };

const file = (answers: unknown, rest: object = {}) => JSON.stringify({ format: "pdf-form-answers", version: 1, answers, ...rest });

describe("writeAnswersFile", () => {
  it("leaves out passwords, signatures, fixed and nameless fields", () => {
    expect(JSON.parse(writeAnswersFile(FIELDS, ANSWERS))).toEqual({
      format: "pdf-form-answers",
      version: 1,
      answers: [
        { name: "Form.name", type: "text", value: "Zoë" },
        { name: "Form.short", type: "text", value: "ab" },
        { name: "Form.days", type: "list", value: ["m", "t"] },
      ],
    });
    expect(keptFields(FIELDS, { pin: "1", sign: "p" })).toEqual([]);
  });

  it("can be read again", () => {
    const { answers, matched, total } = readAnswersFile(writeAnswersFile(FIELDS, ANSWERS), FIELDS)!;
    expect(answers).toEqual({ name: "Zoë", short: "ab", days: ["m", "t"] });
    expect([matched, total]).toEqual([3, 3]);
  });
});

describe("readAnswersFile", () => {
  it.each(["", "{", "null", "[]", '"text"', "{}", file("x"), file([], { version: 2 }), file([], { format: "other" })])(
    "refuses %j",
    (content) => {
      expect(readAnswersFile(content, FIELDS)).toBeNull();
    },
  );

  it("uses only answers that fit", () => {
    const entries = [
      { name: "Form.name", type: "text", value: "<img src=x onerror=alert(1)>" },
      { name: "Form.name", type: "check", value: "x" },
      { name: "Form.short", type: "text", value: "too long" },
      { name: "Form.pin", type: "text", value: "1" },
      { name: "Form.fixed", type: "text", value: "1" },
      { name: "", type: "text", value: "1" },
      { name: "Form.days", type: "list", value: ["m", 5] },
      { name: "Form.sign", type: "signature", value: "picture-1" },
      { name: "__proto__", type: "text", value: "1" },
      { name: "constructor", type: "text", value: "1" },
      null,
      7,
      { name: 1, type: [], value: {} },
    ];
    const result = readAnswersFile(file(entries), FIELDS)!;
    // Kept as plain text, which is all that is ever done with it.
    expect(result).toEqual({ answers: { name: "<img src=x onerror=alert(1)>" }, matched: 1, total: entries.length });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

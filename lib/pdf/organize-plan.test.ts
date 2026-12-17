import { describe, expect, it } from "vitest";
import {
  canRemove,
  duplicateItems,
  initialItems,
  insertBlank,
  isUnchanged,
  moveItems,
  pushHistory,
  removeItems,
  rotateItems,
  toOrganizePages,
  type OrganizeItem,
} from "./organize-plan";

/** A compact view of a list: "3" for page 3, "3c" for a copy, "B2" for a blank sized like page 2, "@90" for rotation. */
const view = (items: readonly OrganizeItem[]) =>
  items.map((item) => {
    const base = item.kind === "page" ? `${item.source + 1}${item.copy ? "c" : ""}` : `B${item.sizeOf + 1}`;
    return item.rotation ? `${base}@${item.rotation}` : base;
  });

function ids() {
  let n = 0;
  return () => `n${++n}`;
}

const set = (...values: string[]) => new Set(values);

describe("initialItems", () => {
  it("lists every page in order, unrotated, with unique ids", () => {
    const items = initialItems(3);
    expect(view(items)).toEqual(["1", "2", "3"]);
    expect(new Set(items.map((i) => i.id)).size).toBe(3);
  });

  it("is empty for zero pages", () => {
    expect(initialItems(0)).toEqual([]);
  });
});

describe("isUnchanged", () => {
  it("is true for the original list only", () => {
    const items = initialItems(3);
    expect(isUnchanged(items, 3)).toBe(true);
    expect(isUnchanged(moveItems(items, 0, 2), 3)).toBe(false);
    expect(isUnchanged(rotateItems(items, set("p1")), 3)).toBe(false);
    expect(isUnchanged(removeItems(items, set("p2")), 3)).toBe(false);
    expect(isUnchanged(insertBlank(items, 3, ids()), 3)).toBe(false);
  });

  it("is true again after rotating a page all the way round", () => {
    let items = initialItems(2);
    for (let i = 0; i < 4; i++) items = rotateItems(items, set("p0"));
    expect(isUnchanged(items, 2)).toBe(true);
  });
});

describe("moveItems", () => {
  it("moves a page forwards and backwards", () => {
    const items = initialItems(4);
    expect(view(moveItems(items, 0, 3))).toEqual(["2", "3", "4", "1"]);
    expect(view(moveItems(items, 3, 0))).toEqual(["4", "1", "2", "3"]);
  });

  it("ignores moves out of range", () => {
    const items = initialItems(3);
    expect(view(moveItems(items, -1, 0))).toEqual(["1", "2", "3"]);
    expect(view(moveItems(items, 0, 3))).toEqual(["1", "2", "3"]);
  });

  it("does not change the input list", () => {
    const items = initialItems(3);
    moveItems(items, 0, 2);
    expect(view(items)).toEqual(["1", "2", "3"]);
  });
});

describe("rotateItems", () => {
  it("turns only the given pages 90° clockwise, wrapping at 360", () => {
    let items = initialItems(3);
    items = rotateItems(items, set("p0", "p2"));
    expect(view(items)).toEqual(["1@90", "2", "3@90"]);
    items = rotateItems(rotateItems(rotateItems(items, set("p0")), set("p0")), set("p0"));
    expect(view(items)).toEqual(["1", "2", "3@90"]);
  });
});

describe("duplicateItems", () => {
  it("puts each copy right after its original, with a new id", () => {
    const items = duplicateItems(rotateItems(initialItems(3), set("p1")), set("p0", "p1"), ids());
    expect(view(items)).toEqual(["1", "1c", "2@90", "2c@90", "3"]);
    expect(items.map((i) => i.id)).toEqual(["p0", "n1", "p1", "n2", "p2"]);
  });

  it("duplicates blank pages too", () => {
    const newId = ids();
    const items = insertBlank(initialItems(1), 1, newId);
    expect(view(duplicateItems(items, set("n1"), newId))).toEqual(["1", "B1", "B1"]);
  });
});

describe("removeItems / canRemove", () => {
  it("removes the given pages", () => {
    expect(view(removeItems(initialItems(4), set("p1", "p3")))).toEqual(["1", "3"]);
  });

  it("never removes every page", () => {
    const items = initialItems(2);
    expect(canRemove(items, set("p0", "p1"))).toBe(false);
    expect(view(removeItems(items, set("p0", "p1")))).toEqual(["1", "2"]);
    expect(canRemove(initialItems(1), set("p0"))).toBe(false);
  });

  it("needs something to remove", () => {
    expect(canRemove(initialItems(2), set())).toBe(false);
    expect(canRemove(initialItems(2), set("p0"))).toBe(true);
  });
});

describe("insertBlank", () => {
  it("sizes a blank page like the page before it", () => {
    const items = rotateItems(initialItems(3), set("p1"));
    expect(view(insertBlank(items, 2, ids()))).toEqual(["1", "2@90", "B2@90", "3"]);
  });

  it("sizes a first blank page like the page after it", () => {
    const items = moveItems(initialItems(3), 2, 0);
    expect(view(insertBlank(items, 0, ids()))).toEqual(["B3", "3", "1", "2"]);
  });

  it("follows a blank page's own size when inserted after it", () => {
    const newId = ids();
    const items = insertBlank(initialItems(2), 2, newId);
    expect(view(insertBlank(items, 3, newId))).toEqual(["1", "2", "B2", "B2"]);
  });

  it("clamps the position to the list", () => {
    expect(view(insertBlank(initialItems(2), 99, ids()))).toEqual(["1", "2", "B2"]);
    expect(view(insertBlank(initialItems(2), -5, ids()))).toEqual(["B1", "1", "2"]);
  });
});

describe("toOrganizePages", () => {
  it("keeps only what the worker needs", () => {
    const items = insertBlank(duplicateItems(rotateItems(initialItems(2), set("p1")), set("p0"), ids()), 4, ids());
    expect(toOrganizePages(items)).toEqual([
      { kind: "page", source: 0, rotate: 0 },
      { kind: "page", source: 0, rotate: 0 },
      { kind: "page", source: 1, rotate: 90 },
      { kind: "blank", sizeOf: 1, rotate: 90 },
    ]);
  });
});

describe("pushHistory", () => {
  it("appends and keeps only the newest entries", () => {
    expect(pushHistory([1, 2], 3)).toEqual([1, 2, 3]);
    expect(pushHistory([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
  });
});

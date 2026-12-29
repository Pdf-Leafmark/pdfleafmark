import { describe, expect, it } from "vitest";
import type { Item } from "./annotate/items";
import { canRedo, canUndo, historyReducer, newHistory, type History as HistoryOf, type HistoryAction as ActionOn } from "./history";

type Items = readonly Item[];
type History = HistoryOf<Items>;
type HistoryAction = ActionOn<Items>;

const EMPTY_HISTORY: History = newHistory<Items>([]);
const item = (id: number): Item => ({
  id, page: 0, kind: "rectangle", x: 0, y: 0, width: 9, height: 9, color: "#000000", thickness: 1,
});
const add = (id: number) => (items: Items) => [...items, item(id)];
const run = (actions: HistoryAction[], start: History = EMPTY_HISTORY) => actions.reduce<History>(historyReducer, start);
const ids = (history: History) => history.value.map((i) => i.id);

describe("historyReducer", () => {
  it("undoes and redoes changes in order", () => {
    const two = run([{ type: "change", change: add(1) }, { type: "change", change: add(2) }]);
    const undone = run([{ type: "undo" }], two);
    expect(ids(undone)).toEqual([1]);
    expect([canUndo(undone), canRedo(undone)]).toEqual([true, true]);
    expect(ids(run([{ type: "redo" }], undone))).toEqual([1, 2]);
    expect(canRedo(run([{ type: "change", change: add(3) }], undone))).toBe(false);
  });

  it("turns live changes into one step", () => {
    const live = run([{ type: "live", change: add(1) }, { type: "live", change: add(2) }]);
    expect(canUndo(live)).toBe(true);
    const settled = run([{ type: "settle" }], live);
    expect(settled.past).toHaveLength(1);
    // Also when undo comes before they settle.
    for (const start of [live, settled]) expect(ids(run([{ type: "undo" }], start))).toEqual([]);
  });

  it("drops abandoned changes and ignores empty ones", () => {
    const one = run([{ type: "change", change: add(1) }]);
    expect(run([{ type: "live", change: add(2) }, { type: "abandon" }], one)).toEqual(one);
    expect(run([{ type: "abandon" }], one)).toBe(one);
    const same = run([{ type: "live", change: (i) => i }], one);
    expect(run([{ type: "settle" }], same).past).toHaveLength(1);
    expect(run([{ type: "change", change: (i) => i }], one).past).toHaveLength(1);
  });

  it("does not make corrections a step", () => {
    const adjusted = run([{ type: "adjust", change: add(1) }]);
    expect(ids(adjusted)).toEqual([1]);
    expect(canUndo(adjusted)).toBe(false);
  });

  it("does nothing when there is nothing to undo or redo, and can be cleared", () => {
    expect(run([{ type: "undo" }, { type: "redo" }])).toEqual(EMPTY_HISTORY);
    expect(run([{ type: "change", change: add(1) }, { type: "reset", value: [] }])).toEqual(EMPTY_HISTORY);
  });

  it("remembers a limited number of steps", () => {
    const actions = Array.from({ length: 250 }, (_, i): HistoryAction => ({ type: "change", change: add(i) }));
    expect(run(actions).past).toHaveLength(200);
  });
});

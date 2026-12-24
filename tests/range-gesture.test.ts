import assert from "node:assert/strict";
import test from "node:test";
import { bindRangeGesture } from "../src/editor/range-gesture.ts";

test("range previews commit once across pointer, keyboard and cancellation events", () => {
  const input = new EventTarget();
  let inputs = 0;
  let commits = 0;
  bindRangeGesture(input as HTMLInputElement, () => { inputs += 1; }, () => { commits += 1; });
  const send = (type: string, key?: string) => input.dispatchEvent(Object.assign(new Event(type), { key }));

  send("input");
  send("input");
  send("change");
  send("blur");
  assert.equal(commits, 1);

  send("keydown", "ArrowRight");
  for (let repeat = 0; repeat < 3; repeat += 1) {
    send("input");
    send("change");
  }
  assert.equal(commits, 1);
  send("keyup", "ArrowRight");
  assert.equal(commits, 2);

  send("input");
  send("pointercancel");
  send("change");
  assert.equal(commits, 3);
  assert.equal(inputs, 6);
});

const rangeKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

export function bindRangeGesture(input: HTMLInputElement, update: () => void, finish: () => void): void {
  const heldKeys = new Set<string>();
  let active = false;
  const commit = () => {
    if (!active) return;
    active = false;
    finish();
  };
  input.addEventListener("input", () => {
    active = true;
    update();
  });
  input.addEventListener("change", () => {
    if (heldKeys.size === 0) commit();
  });
  input.addEventListener("keydown", (event) => {
    if (rangeKeys.has(event.key)) heldKeys.add(event.key);
  });
  input.addEventListener("keyup", (event) => {
    if (heldKeys.delete(event.key) && heldKeys.size === 0) commit();
  });
  input.addEventListener("pointercancel", commit);
  input.addEventListener("blur", () => {
    heldKeys.clear();
    commit();
  });
}

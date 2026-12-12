import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const exporter = readFileSync(new URL("../src/editor/export-image.ts", import.meta.url), "utf8");

test("surface debug colors distinguish registered primitives in the editor", () => {
  assert.match(app, /data-surface-debug-colors[^>]*\/>표면 종류 색상<\/label>/);
  assert.match(styles, /data-render-primitive="point"[^}]*#4dabf7/);
  assert.match(styles, /data-render-primitive="line"[^}]*#f6ae2d/);
  assert.match(styles, /data-render-primitive="face"[^}]*#72c472/);
  assert.doesNotMatch(styles, /show-surface-debug-colors[^}]*body-composite-fill[^}]*display:\s*none/);
});

test("the legacy spherical head render option is available in the toolbar", () => {
  assert.match(app, /data-legacy-spherical-head[^>]*\/>구형 두상<\/label>/);
});

test("drawing export removes the editor-only surface debug color class", () => {
  assert.match(exporter, /exportedBody\.classList\.remove\("show-surface-debug-colors"\)/);
});

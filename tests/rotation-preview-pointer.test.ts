import assert from "node:assert/strict";
import test from "node:test";

import { enablePointerInput } from "../src/editor/pointer-input.ts";
import { createDefaultRig } from "../src/rig/default-rig.ts";
import { RigState } from "../src/rig/rig-state.ts";

const rotations = [
  {
    name: "joint",
    dataset: { jointId: "right-elbow" },
    attribute: "data-child-rotation",
  },
  {
    name: "axis",
    dataset: (state: RigState) => ({
      jointId: "right-elbow",
      axisId: state.getJoint("right-elbow").axes[0].id,
    }),
    attribute: "data-rotation-handle",
  },
  {
    name: "multi-selection",
    dataset: { pivotX: "300", pivotY: "300" },
    attribute: "data-selection-rotation",
  },
  {
    name: "peer capsule",
    dataset: { peerGroupId: "shoulder-band" },
    attribute: "data-peer-rotation",
  },
] as const;

for (const rotation of rotations) {
  test(`${rotation.name} rotation uses the lightweight preview for every live rig update`, () => {
    const state = new RigState(createDefaultRig());
    const hostEvents = new Map<string, (event: any) => void>();
    const windowEvents = new Map<string, (event: any) => void>();
    const host = {
      addEventListener: (name: string, listener: (event: any) => void) => hostEvents.set(name, listener),
      removeEventListener: () => {},
      createSVGPoint: () => ({ x: 0, y: 0 }),
      getScreenCTM: () => null,
      classList: { toggle: () => {}, remove: () => {} },
    } as unknown as SVGSVGElement;
    const originalWindow = globalThis.window;
    Object.assign(globalThis, { window: {
      addEventListener: (name: string, listener: (event: any) => void) => windowEvents.set(name, listener),
      removeEventListener: (name: string) => windowEvents.delete(name),
    } });

    let previewActive = false;
    let previewStarts = 0;
    let previewEnds = 0;
    const liveUpdatePreviewStates: boolean[] = [];
    state.subscribe(() => liveUpdatePreviewStates.push(previewActive));

    try {
      const controller = enablePointerInput(host, {
        state,
        onRotationPreviewStart: () => {
          previewActive = true;
          previewStarts += 1;
        },
        onRotationPreviewEnd: () => {
          previewActive = false;
          previewEnds += 1;
        },
        getSelection: () => ({
          jointId: "right-elbow",
          axisId: state.getJoint("right-elbow").axes[0].id,
          jointIds: ["left-elbow", "right-elbow"],
        }),
        getEditBodyProportions: () => false,
        getPaintColor: () => null,
        getLayerToolActive: () => false,
        setSelection: () => {},
        setSelectedFace: () => {},
      });
      const dataset = typeof rotation.dataset === "function" ? rotation.dataset(state) : rotation.dataset;
      hostEvents.get("pointerdown")!({
        button: 0,
        clientX: 420,
        clientY: 300,
        target: {
          dataset,
          hasAttribute: (name: string) => name === rotation.attribute,
        },
        preventDefault: () => {},
      });

      assert.equal(previewStarts, 0);
      windowEvents.get("pointermove")!({ clientX: 425, clientY: 315, shiftKey: false });
      assert.equal(previewStarts, 1);
      assert.ok(liveUpdatePreviewStates.length > 0);
      assert.ok(liveUpdatePreviewStates.every(Boolean), "a full render was requested during live rotation");

      windowEvents.get("pointerup")!({ type: "pointerup" });
      assert.equal(previewEnds, 1);
      assert.equal(previewActive, false);
      controller.destroy();
    } finally {
      if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else Object.assign(globalThis, { window: originalWindow });
    }
  });
}

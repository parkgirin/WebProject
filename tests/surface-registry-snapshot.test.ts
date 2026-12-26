import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { renderSvgEditor } from "../src/editor/svg-editor.ts";
import type { EditorViewState } from "../src/editor/types.ts";
import { applyAvatarProportionPreset } from "../src/presets/avatar-presets.ts";
import { applyArmsDownPose } from "../src/presets/pose-presets.ts";
import { createDefaultRig } from "../src/rig/default-rig.ts";
import { RigState } from "../src/rig/rig-state.ts";
import { surfaceDepthAt, type RenderSurface } from "../src/rig/surface-geometry.ts";

const viewState: EditorViewState = {
  outlinesVisible: true, selectedFaceId: null, selectedTarget: "joint",
  inspectorTab: "selection", editBodyProportions: false, activeTool: "select",
  paintColor: "#dca27b", paintPaletteId: null,
};

// Hash the complete projected geometry and a 3x3 grid of local-depth
// samples for every registered surface. IDs are sorted so paint order does
// not obscure a change to the inputs. Six decimals avoid insignificant noise.
function snapshot(surfaces: readonly RenderSurface[]): string {
  const data = [...surfaces].sort((a, b) => a.id.localeCompare(b.id)).map((surface) => {
    const { minX, maxX, minY, maxY } = surface.bounds;
    const depths = [0.25, 0.5, 0.75].flatMap((y) => [0.25, 0.5, 0.75].map((x) =>
      surfaceDepthAt(surface, { x: minX + (maxX - minX) * x, y: minY + (maxY - minY) * y })));
    return { surface, depths };
  });
  const serialized = JSON.stringify(data, (_key, value) => typeof value === "number"
    ? Number(value.toFixed(6)) : value);
  return createHash("sha256").update(serialized).digest("hex");
}

const expected: Record<string, string> = {
  "0:rest": "83cf8e90ca728cac846386fc2742d4b7bdf15ff6d811256b18c4f92c01143962",
  "0:down": "8692b0a06d70c52064d178f416d5a8efa54c1b1a24b02ac2d3dc74acc2eec771",
  "26:rest": "1feddacdd40c48ec0525efbc0a3b75fece1846863bc93633d084c59ae3fbb6ca",
  "26:down": "67787a0db9fcaeb58e288e1c5ef284575b53aa90a54e9057b817dc2d79b916bc",
  "-26:rest": "6a21f9fc2e81507958b955507b51168756cca7300c4854445cc9a04e8821006b",
  "-26:down": "085b83faf4159228ebaeb7fd9ea22b325b96c8d4f92cdaf0a26785f3d984bfc2",
  "51:rest": "17a41f371a33dd019ed52f431b7efa96be760baa02596b7f804c8e78955016e9",
  "51:down": "33ea1975ec95564f0df345212cf56620ba67d61475e0419ca1fea880eecd19d3",
  "-51:rest": "9e34babbbf2d339c213e38a9a6c96c6d2297e4c66809549eb458d88b15b05142",
  "-51:down": "95cdfbdf5edf74226d3ff47f892e2d0bfa983c7259458214193fcaad62c30dd7",
  "80:rest": "85cfacd717c3fb4acdf64f0dec600640dddfa0c16326df1df5a44af11c9e1373",
  "80:down": "9912a72377c45ebbe3f2d22f98fcf3e143782bbcfedddc6faf0012c9d89b97bd",
  "-80:rest": "c3535cae75900284a2e1fd1ada3a85106e0808e76808e0f9e4a482cb76837f42",
  "-80:down": "8bc4b2fbedbc24f905299caa30418f6a9c07fdb51fb3f9d47d703bd37dd5a8d8",
  "90:rest": "62dd219b477b1c534f894bb036a892efa6a7b484c500123f82f6e55532b64062",
  "90:down": "fd73dea6fd832cd6ad9708d1c0aa40926d9beea7b3acb8a3072fc527f71fb58b",
  "-120:rest": "fd89a04aa7f919848b99152292d97a1f35e89aa9e4bc6e56679c5c5b5d1c52f5",
  "-120:down": "1e0848eb9bceb2b193ca1ed30ed0eaace0b76a65d4153a157eff09d5ada51d15",
};

for (const angle of [0, 26, -26, 51, -51, 80, -80, 90, -120]) {
  for (const arms of ["rest", "down"] as const) {
    test(`registered surfaces and mask ownership: Y ${angle}, arms ${arms}`, () => {
      const state = new RigState(createDefaultRig());
      applyAvatarProportionPreset(state, "female-trapezoid");
      if (arms === "down") applyArmsDownPose(state);
      state.rig.viewYRotation = angle;
      const render = (masksEnabled: boolean) => {
        const host = { innerHTML: "" } as SVGSVGElement;
        let surfaces: readonly RenderSurface[] = [];
        renderSvgEditor(host, state.rig, { jointId: null, axisId: null, jointIds: [] },
          { ...viewState, masksEnabled }, { onSurfacesRegistered: (value) => { surfaces = value; } });
        return { surfaces, markup: host.innerHTML };
      };
      const masked = render(true);
      const unmasked = render(false);
      const ids = masked.surfaces.map((surface) => surface.id);
      assert.ok(ids.length > 0);
      assert.equal(new Set(ids).size, ids.length, "registered surface IDs must be unique");
      assert.deepEqual(masked.surfaces, unmasked.surfaces, "mask mode must not change registered geometry or depths");
      const key = `${angle}:${arms}`;
      const actual = snapshot(masked.surfaces);
      assert.equal(actual, expected[key], `surface input snapshot changed for ${key}`);

      const definitions = [...masked.markup.matchAll(/<mask id="([^"]+)"[^>]*data-surface-visibility-id="([^"]+)"/g)];
      assert.ok(definitions.length > 0);
      const maskIds = definitions.map((match) => match[1]);
      assert.equal(new Set(maskIds).size, maskIds.length, "visibility mask IDs must be unique");
      const maskOwners = definitions.map((match) => match[2]);
      assert.equal(new Set(maskOwners).size, maskOwners.length, "each registered surface owns one visibility mask");
      for (const [, , owner] of definitions) assert.ok(ids.includes(owner), `unknown mask owner ${owner}`);
      const ownersByMask = new Map(definitions.map(([, id, owner]) => [id, owner]));
      const referencedMasks = new Set<string>();
      for (const [, owner, maskId] of masked.markup.matchAll(
        /data-render-surface="([^"]+)"[^>]* mask="url\(#([^)]*)\)"/g,
      )) {
        if (ownersByMask.has(maskId)) {
          assert.equal(ownersByMask.get(maskId), owner, `incorrect mask reference for ${owner}`);
          referencedMasks.add(maskId);
        }
      }
      for (const maskId of maskIds) assert.ok(referencedMasks.has(maskId), `unapplied visibility mask ${maskId}`);
      assert.doesNotMatch(unmasked.markup, /data-surface-visibility-id=/);
    });
  }
}

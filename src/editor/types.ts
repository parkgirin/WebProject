import type { PolygonDraftPoint } from "../rig/rig-state.ts";

export interface EditorSelection {
  jointId: string | null;
  axisId: string | null;
  jointIds: string[];
}

export interface EditorViewState {
  outlinesVisible: boolean;
  /** Build and apply every SVG mask; disabled source-geometry renders skip mask calculation entirely. */
  masksEnabled?: boolean;
  /** Color registered sphere, tube, and face surfaces in the editor only. */
  surfaceDebugColorsEnabled?: boolean;
  /** Render the former joint-centred radius-60 sphere instead of the authored face frame. */
  legacySphericalHeadEnabled?: boolean;
  /** @deprecated Interim field kept for view-state compatibility. */
  occlusionMasksEnabled?: boolean;
  /** @deprecated Legacy outline field; its presence keeps masks enabled for old callers. */
  hideSameJointEdges?: boolean;
  /** Extend two adjacent faces to their boundary intersections when their shared joint is hidden. */
  extendHiddenJointFaces?: boolean;
  selectedFaceId: string;
  selectedShapeId?: string | null;
  selectedShapeIds?: string[];
  selectedShapeVertexId?: string | null;
  /** Selected render-only capsule derived from a peer group. */
  selectedDerivedCapsuleId?: string | null;
  /** Selected structural peer capsule; independent from its member joints. */
  selectedPeerGroupId?: string | null;
  polygonDraft?: PolygonDraftPoint[];
  lineDraft?: PolygonDraftPoint[];
  selectedTarget: "joint" | "face";
  inspectorTab: "selection" | "layers" | "color";
  headEditMode?: "basic" | "advanced";
  /** Optional editor-only filter for the sphere/tube/face lists in the layer panel. */
  layerGroupFilterId?: string | null;
  /** Joint-map coordinates use either the stored rest offsets or the current pose. */
  poseNavigatorMode?: "rest" | "current";
  /** Independent joint-map Y camera rotation, restricted by the UI to 30 degree steps. */
  poseNavigatorYRotation?: number;
  editBodyProportions: boolean;
  /** Move one selected joint while keeping its direct children in place. */
  moveSelectedIndividually: boolean;
  activeTool: "select" | "color" | "layer-order" | "polygon" | "line" | "circle" | "sphere" | "vertex-add" | "vertex-bind";
  paintColor: string;
  paintPaletteId: string | null;
  /** Temporary interaction mode: render only projected rig primitives. */
  rigPreviewOnly?: boolean;
}

export type AxisPointSide = -1 | 1;

export type AxisExpansionMode = "centered" | "directional";

/** Shared rule for extending geometry along any authored or derived axis. */
export interface AxisExpansionRule {
  mode: AxisExpansionMode;
  /** Endpoint retained by directional expansion. Defaults to the negative endpoint. */
  fixedSide?: AxisPointSide;
}

export interface JointAxis {
  id: string;
  angle: number;
  /** Endpoint distance from the joint centre. Defaults to the joint radius. */
  length?: number;
  pointSides: AxisPointSide[];
  /** Derives the axis from a connection direction or a reference-axis tangent. */
  alignment?: "parent-perpendicular" | "parent-parallel" | "parent-peer-perpendicular" | "parent-peer-parallel"
    | "child-perpendicular" | "reference-axis-outer-tangent";
  /** Reference-axis endpoint and this axis endpoint used by tangent alignment. */
  referenceAxisId?: string;
  referenceAxisSide?: AxisPointSide;
  alignedPointSide?: AxisPointSide;
  /** Geometry attached to this axis can share the common expansion rule. */
  expansionRule?: AxisExpansionRule;
}

export interface Joint {
  id: string;
  /** Parent-relative position. Root joints use world coordinates. */
  x: number;
  y: number;
  /** Rotation inherited by children, in degrees. */
  localRotation: number;
  /** Local single-axis rotations. Z remains localRotation for compatibility. */
  localRotationX?: number;
  localRotationY?: number;
  parentJointId?: string;
  /** Optional derived point on the parent used as this joint's transform origin. */
  parentAnchor?: { type: "capsule-end"; role: "outer" };
  /** Optional reference for automatically aligned axes, independent of the transform parent. */
  axisReferenceJointId?: string;
  /** Non-body transform control, such as a pelvis or scene pivot. */
  isVirtual?: boolean;
  radius: number;
  /** Optional reusable local surface outline for this otherwise generic joint. */
  surfaceProfileId?: string;
  /** Per-joint local scaling for a reusable surface profile. */
  surfaceScale?: { x: number; y: number; z: number };
  /** Up to two local axes can expose a flat capsule/rounded-rect span. */
  capsuleFlatAxes?: Array<"x" | "y" | "z">;
  capsuleFlatLengths?: Partial<Record<"x" | "y" | "z", number>>;
  /** Expansion origin for each local capsule axis. */
  capsuleAxisExpansionRules?: Partial<Record<"x" | "y" | "z", AxisExpansionRule>>;
  /**
   * A peer-aligned capsule keeps this joint at one sphere and derives the
   * other sphere toward or away from the paired joint. Omitted capsules
   * remain centred on the joint transform.
   */
  capsuleFlatAlignment?: "peer-inward" | "peer-outward";
  /** Optional radius used at a full left or right side view (±90°). */
  sideRadius?: number;
  /** Local Z coordinate. Positive values are closer to the viewer. */
  z: number;
  /** Structural depth supplied by the active body type. The difference from z is pose-only. */
  baseZ?: number;
  /** Structural parent-relative distance supplied by the active body type. */
  baseDistance?: number;
  /** Parent-relative neutral vector captured when the body type is authored. */
  baseOffset?: { x: number; y: number; z: number };
  /** Pose-only multiplier of baseDistance. 100 keeps the body type's length. */
  distancePercent?: number;
  /** Temporary preview output size; migrate to a joint-bound ArtShape. */
  bodyRadius?: number;
  color?: string;
  /** Palette-linked paint remains live when its palette swatch changes. */
  paletteId?: string;
  groupId?: string;
  axes: JointAxis[];
  renderOrder: number;
  guideVisible: boolean;
  bodyVisible: boolean;
  /** Controls the joint circle and hidden-joint closing outline. Missing values are visible. */
  outlineVisible?: boolean;
  /** Allows connected faces to extend to their boundary intersection. Missing values are enabled. */
  faceExtensionEnabled?: boolean;
}

export type BodyViewId = "front" | "side" | "back";

/**
 * Per-view shape correction, kept separate from the skeletal pose. A value of
 * 1 retains the joint's current radius (or legacy sideRadius at side view).
 */
export interface BodyViewProfile {
  jointRadiusScale: Record<string, number>;
}

export type BodyViewProfiles = Record<BodyViewId, BodyViewProfile>;

const BODY_VIEW_IDS: readonly BodyViewId[] = ["front", "side", "back"];

export function createNeutralBodyViewProfiles(joints: readonly Joint[]): BodyViewProfiles {
  const jointRadiusScale = () => Object.fromEntries(joints.map((joint) => [joint.id, 1]));
  return {
    front: { jointRadiusScale: jointRadiusScale() },
    side: { jointRadiusScale: jointRadiusScale() },
    back: { jointRadiusScale: jointRadiusScale() },
  };
}

/** Migrates missing view data while preserving all existing body dimensions. */
export function normalizeBodyViewProfiles(rig: Pick<Rig, "joints"> & Partial<Pick<Rig, "bodyViewProfiles">>): void {
  const profiles = rig.bodyViewProfiles ??= createNeutralBodyViewProfiles(rig.joints);
  for (const view of BODY_VIEW_IDS) {
    const profile = profiles[view] ??= { jointRadiusScale: {} };
    profile.jointRadiusScale ??= {};
    for (const joint of rig.joints) profile.jointRadiusScale[joint.id] ??= 1;
  }
}

export interface PeerGroup {
  id: string;
  jointIds: string[];
  /** Peer groups are symmetric; parent-child capsules keep their origin fixed. */
  relationship?: "peer" | "parent-child";
  /** Fixed start joint for a parent-child capsule. Must be one of jointIds. */
  originJointId?: string;
  /** Existing face retained for rotation/compatibility while this capsule renders it. */
  sourceFaceId?: string;
  /** Optional virtual parent used as the group's rotation center. */
  centerJointId?: string;
  /** Draw the two member spheres and their camera-facing bridge as one derived capsule. */
  virtualCapsule?: boolean;
  /** Expansion origin for the derived first-to-second peer axis. */
  axisExpansionRule?: AxisExpansionRule;
  /** False omits the bridge while retaining the two member joint spheres. */
  tubeVisible?: boolean;
  /** False leaves member joints visible but removes their direct canvas controls. */
  memberJointsSelectable?: boolean;
  /** Visual representation of a virtual capsule; peer behavior is unchanged. */
  virtualCapsuleDisplay?: "capsule" | "joints";
  /** Preferred direct-manipulation unit, independent from visual representation. */
  interactionMode?: "capsule" | "joints";
  /** Output-only capsule sections derived from this peer band. */
  derivedCapsules?: DerivedCapsuleSection[];
}

export interface DerivedCapsuleSection {
  id: string;
  /** Output visibility for this derived section. Missing values are visible. */
  visible?: boolean;
  /** Optional derived capsule whose local frame is this section's frame. */
  parentSectionId?: string;
  offset: { x: number; y: number; z: number };
  negativeDistance: number;
  positiveDistance: number;
  radius: number;
  /** False keeps the two endpoint spheres but omits their connecting tube. */
  tubeVisible?: boolean;
  /** False keeps the section rendered but removes its direct canvas hit target. */
  selectionEnabled?: boolean;
}

export interface JointPointRef {
  jointId: string;
  axisId: string;
  side: AxisPointSide;
}

export type FaceRotationTarget =
  | { type: "child"; childJointId: string }
  | { type: "peer"; peerGroupId: string; referenceJointId: string };

export type ProceduralSectionRef =
  | { type: "joint"; jointId: string }
  | { type: "peer-group"; peerGroupId: string };

export interface ProceduralConnection {
  start: ProceduralSectionRef;
  end: ProceduralSectionRef;
}

export interface TorsoExpansion {
  /** Legacy distance from the retained shoulder edge to the derived chest edge. */
  length: number;
  /** Small rotation toward the body's front, in degrees. */
  forwardAngle: number;
  /** Rectangle width axis. Centered mode keeps both side distances equal. */
  widthAxis?: AxisExpansion;
  /** Shoulder-to-chest axis. Directional mode allows each end to move independently. */
  lengthAxis?: AxisExpansion;
}

/** Optional signed extents used by surfaces that author both axis endpoints. */
export interface AxisExpansion extends AxisExpansionRule {
  negativeDistance: number;
  positiveDistance: number;
}

export interface Face {
  id: string;
  /** Output visibility. Missing values from older projects are visible. */
  visible?: boolean;
  vertices: JointPointRef[];
  /** Polygon edge indexes omitted from the output stroke while retaining the closed fill. */
  hiddenOutlineEdges?: number[];
  /** Procedural surfaces retain face styling/selection without authored axis endpoints. */
  proceduralSurface?: "torso" | "peer-capsule" | "waist-hip";
  /** Sections joined by a procedural torso connection, independent of anatomical ids. */
  proceduralConnection?: ProceduralConnection;
  /** Optional intermediate chest edge used by the procedural torso surface. */
  torsoExpansion?: TorsoExpansion;
  /**
   * Renders this face from the camera-facing great circles of the two joint
   * spheres. The authored axis points remain available for editing and for
   * legacy connections; only the rendered boundary is view dependent.
   */
  cameraFacingLimb?: {
    startJointId: string;
    endJointId: string;
  };
  /**
   * A single exposed common tangent between an actual art-sphere and a joint
   * circle.  It may also supply the small planar wedge immediately inside that
   * tangent; this is not a capsule and therefore cannot add rounded end caps.
   */
  sphereTangent?: {
    shapeId: string;
    jointId: string;
    side: "left" | "right";
    /** Fill the outer cheek/jaw wedge bounded by this tangent. */
    fill?: "wedge";
  };
  /** A topological frame triangle with a fixed winding and three shared edges. */
  frameTriangle?: {
    jointIds: [string, string, string];
    /** Existing edge faces in the same cyclic order, if the triangle shares them. */
    edgeFaceIds?: [string | undefined, string | undefined, string | undefined];
    /** Both sides are useful for open cells; closed shells retain only the tangent facing away from their interior. */
    tangentMode?: "both" | "exterior";
    /** Joint whose world position lies inside the framed volume. */
    interiorJointId?: string;
  };
  rotationTarget: FaceRotationTarget;
  color?: string;
  paletteId?: string;
  groupId?: string;
  /** Explicit order inside the assigned layer group. */
  layerOrder?: number;
  orderOffset: number;
}

export interface LayerGroup {
  id: string;
  name: string;
  visible: boolean;
  order: number;
}

export interface ColorPaletteEntry {
  id: string;
  color: string;
}

export type ArtShapeVertex =
  | { id: string; source: "self"; x: number; y: number }
  | { id: string; source: "root"; rootJointId: string; x: number; y: number }
  | { id: string; source: "joint-center"; jointId: string; offsetX: number; offsetY: number }
  | { id: string; source: "axis-point"; jointId: string; axisId: string; side: AxisPointSide; offsetX: number; offsetY: number };

export type ArtCompositeMode = "paint" | "cutout" | "overlay";

export interface ArtShape {
  id: string;
  /** Output visibility. Missing values from older projects are visible. */
  visible?: boolean;
  kind: "polygon" | "line" | "circle" | "sphere";
  vertices: ArtShapeVertex[];
  /** Line thickness in model units. Used only when kind is line. */
  strokeWidth?: number;
  /** Horizontal and vertical radii for circle shapes. */
  radiusX?: number;
  radiusY?: number;
  /** Model-space radius for a camera-facing 3D sphere. */
  radius?: number;
  /** Optional local depth applied to every vertex, primarily for body attachments. */
  depthOffset?: number;
  /** Binds an appearance-only shape to a derived body frame instead of world depth. */
  bodyAttachment?: "chest-band" | "chest-band-negative" | "chest-band-positive";
  color?: string;
  paletteId?: string;
  groupId?: string;
  layerOrder: number;
  /** Missing values from older files are treated as paint. */
  compositeMode?: ArtCompositeMode;
  /** Editing-only composition identity, independent from the output layer group. */
  compositeGroupId?: string;
}

export interface ArtCompositeGroup {
  id: string;
  /** Parent composition. Missing values make this a root output group. */
  parentGroupId?: string;
  /** Operation used when this group's result participates in its parent. */
  compositeMode?: ArtCompositeMode;
}

export type ElementLayerId = "spheres" | "tubes" | "faces";

export type ElementLayerVisibility = Record<ElementLayerId, boolean> & {
  /** Legacy source-category switches, read only while migrating old projects. */
  joints?: boolean;
  axes?: boolean;
  shapes?: boolean;
};

export interface OutputPivot {
  mode: "auto" | "manual";
  /** Fixed coordinates in the editor's output canvas (600 × 780 viewBox). */
  space: "output-canvas";
  x: number;
  y: number;
  /** Optional joint binding evaluated independently for each animation frame. */
  jointId?: string;
}

export interface Rig {
  defaultColor: string;
  /** False uses orthographic size while retaining camera rotation and depth ordering. Defaults to true. */
  perspectiveEnabled?: boolean;
  /** 0..100: how strongly camera-space Z affects the rendered 2.5D projection. */
  projectionStrength: number;
  /** -180..180: camera rotation around the canvas' vertical (Y) axis. */
  viewYRotation: number;
  /** Scene transform, kept separate from character pose and pose animation. */
  worldRotation?: { x: number; y: number; z: number };
  /** Project-wide sprite placement anchor, separate from body and pose data. */
  outputPivot?: OutputPivot;
  /** Independent body-shape corrections for front, side, and back views. */
  bodyViewProfiles: BodyViewProfiles;
  surfaceProfiles?: SurfaceProfile[];
  palette: ColorPaletteEntry[];
  groups: LayerGroup[];
  joints: Joint[];
  peerGroups: PeerGroup[];
  faces: Face[];
  artShapes?: ArtShape[];
  artCompositeGroups?: ArtCompositeGroup[];
  /** Photo-editor style global visibility for each element category. */
  elementLayers?: ElementLayerVisibility;
  /** Visibility overrides for generated render surfaces keyed by stable surface id. */
  surfaceVisibility?: Record<string, boolean>;
}

/** A normalized XY outline extruded symmetrically along local Z. */
export interface SurfaceProfile {
  id: string;
  outline: Array<{ x: number; y: number }>;
  depthScale: number;
}

export interface RigLimits {
  maxAxesPerJoint: number;
}

// The schema uses an array so this policy can be raised without another data migration.
export const DEFAULT_RIG_LIMITS: Readonly<RigLimits> = {
  maxAxesPerJoint: 8,
};

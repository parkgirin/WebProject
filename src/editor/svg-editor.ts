import type { ArtCompositeMode, ArtShape, ArtShapeVertex, Face, Rig } from "../rig/types.ts";
import { getArtShapeVertexPoint, getAxisPoint, getAxisWorldAngle, getCameraBasis, getCameraFacingFaceSurface, getCameraZ, getCommonSphereTangentPlane, getCommonSphereTangentPlanes, getFacePoints, getJointParentWorldTransform, getJointViewRadius, getJointWorldTransform, getPeerGroupPivot, getProjectedCircleConnectionSurface, getProjectedTubeGeometry, getProjectionScale, projectPoint, projectSphereCircle, type Point, type Point3, type ProjectedCircle, type ProjectedTubeGeometry } from "../rig/geometry.ts";
import { boundsOf, boundsOverlap, renderPrimitiveOf, surfaceDepthAt, surfaceDepthRange, vectorGraphicElementOf, type CapsuleSurfaceSet, type PolygonRenderSurface, type RenderSurface, type SphereRenderSurface, type TubeRenderSurface } from "../rig/surface-geometry.ts";
import type { EditorSelection, EditorViewState } from "./types.ts";
import { createLegacySphericalHeadRenderRig } from "../rig/head-silhouette.ts";

export function renderSvgEditor(
  host: SVGSVGElement,
  rig: Rig,
  selection: EditorSelection,
  viewState: EditorViewState,
  diagnostics?: { onSurfacesRegistered: (surfaces: readonly RenderSurface[]) => void },
): void {
  if (viewState.legacySphericalHeadEnabled) rig = createLegacySphericalHeadRenderRig(rig);
  const masksEnabled = viewState.masksEnabled
    ?? viewState.occlusionMasksEnabled
    ?? (viewState.hideSameJointEdges !== undefined ? true : false);
  const showSphereLayer = rig.elementLayers?.spheres !== false;
  const showTubeLayer = rig.elementLayers?.tubes !== false;
  const showFaceLayer = rig.elementLayers?.faces !== false;
  const showJointLayer = true;
  const showAxisLayer = true;
  const showStructuralLayers = showSphereLayer || showTubeLayer || showFaceLayer;
  const showShapeLayer = (shape: ArtShape) => shape.kind === "sphere" ? showSphereLayer
    : shape.kind === "line" ? showTubeLayer : showFaceLayer;
  const faceVisible = (face: Rig["faces"][number]) => face.visible !== false;
  // A face participates in the renderer only when it is both individually
  // enabled and present on screen.  Keeping this separate from faceVisible
  // lets the global face layer remove its surfaces from geometry and masking,
  // rather than merely hiding their SVG after they have affected the frame.
  const screenFaceVisible = (face: Rig["faces"][number]) => showFaceLayer && faceVisible(face);
  const shapeVisible = (shape: ArtShape) => shape.visible !== false;
  const generatedSurfaceVisible = (surfaceId: string) => rig.surfaceVisibility?.[surfaceId] !== false;
  const bodyAttachmentShapeIds = new Set((rig.artShapes ?? [])
    .filter((shape) => shapeVisible(shape) && shape.bodyAttachment)
    .map((shape) => shape.id));
  const bodyAttachmentBaseDepths = new Map<string, number>();
  const zOf = (jointId: string) => rig.joints.find((joint) => joint.id === jointId)?.z ?? 0;
  const vertexDepth = (vertex: ArtShapeVertex) => {
    const jointId = vertex.source === "axis-point" ? vertex.jointId
      : vertex.source === "root" ? vertex.rootJointId : vertex.source === "joint-center" ? vertex.jointId : null;
    return jointId ? zOf(jointId) : 0;
  };
  const artVertex = (shape: ArtShape, vertex: ArtShapeVertex) => {
    if (shape.bodyAttachment?.startsWith("chest-band") && vertex.source === "joint-center") {
      const shoulderGroup = rig.peerGroups.find((group) => group.id === "shoulder-band" && group.jointIds.length === 2);
      const chestBand = shoulderGroup?.derivedCapsules?.find((section) => section.id === "chest-band");
      const waist = rig.joints.find((joint) => joint.id === "waist");
      const left = shoulderGroup ? rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[0]) : undefined;
      const right = shoulderGroup ? rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[1]) : undefined;
      if (chestBand && waist && left && right) {
        const leftWorld = getJointWorldTransform(rig, left.id);
        const rightWorld = getJointWorldTransform(rig, right.id);
        const waistWorld = getJointWorldTransform(rig, waist.id);
        const midpoint = { x: (leftWorld.x + rightWorld.x) / 2, y: (leftWorld.y + rightWorld.y) / 2, z: (left.z + right.z) / 2 };
        const normalize = (value: Point3, fallback: Point3) => {
          const length = Math.hypot(value.x, value.y, value.z);
          return length > 1e-9 ? { x: value.x / length, y: value.y / length, z: value.z / length } : fallback;
        };
        const shoulderAxis = normalize({ x: rightWorld.x - leftWorld.x, y: rightWorld.y - leftWorld.y, z: right.z - left.z }, { x: 1, y: 0, z: 0 });
        const torsoAxis = normalize({ x: waistWorld.x - midpoint.x, y: waistWorld.y - midpoint.y, z: waist.z - midpoint.z }, { x: 0, y: 1, z: 0 });
        const depthAxis = normalize({
          x: shoulderAxis.y * torsoAxis.z - shoulderAxis.z * torsoAxis.y,
          y: shoulderAxis.z * torsoAxis.x - shoulderAxis.x * torsoAxis.z,
          z: shoulderAxis.x * torsoAxis.y - shoulderAxis.y * torsoAxis.x,
        }, { x: 0, y: 0, z: 1 });
        const endpointOffset = shape.bodyAttachment === "chest-band-negative"
          ? -chestBand.negativeDistance
          : shape.bodyAttachment === "chest-band-positive" ? chestBand.positiveDistance : 0;
        const localX = chestBand.offset.x + endpointOffset + vertex.offsetX;
        const localY = chestBand.offset.y + vertex.offsetY;
        const localZ = chestBand.offset.z + (shape.depthOffset ?? 0);
        const attachmentDepth = midpoint.z + shoulderAxis.z * localX + torsoAxis.z * localY + depthAxis.z * chestBand.offset.z;
        const attachmentPoint = {
          x: midpoint.x + shoulderAxis.x * localX + torsoAxis.x * localY + depthAxis.x * chestBand.offset.z,
          y: midpoint.y + shoulderAxis.y * localX + torsoAxis.y * localY + depthAxis.y * chestBand.offset.z,
        };
        return {
          point: {
            x: midpoint.x + shoulderAxis.x * localX + torsoAxis.x * localY + depthAxis.x * localZ,
            y: midpoint.y + shoulderAxis.y * localX + torsoAxis.y * localY + depthAxis.y * localZ,
          },
          depth: midpoint.z + shoulderAxis.z * localX + torsoAxis.z * localY + depthAxis.z * localZ,
          attachmentDepth,
          attachmentPoint,
        };
      }
    }
    return { point: getArtShapeVertexPoint(rig, vertex), depth: vertexDepth(vertex) + (shape.depthOffset ?? 0) };
  };
  const project = (point: Point, depth = 0) => projectPoint(rig, point, depth);
  const vectorPathKind = (surface: RenderSurface) => vectorGraphicElementOf(surface).closed ? "closed" : "open";
  const vectorPaintPriority = (surface: RenderSurface) => {
    const primitive = renderPrimitiveOf(surface);
    return primitive === "line" ? 10 : primitive === "face" ? 20 : 30;
  };
  const projectJoint = (jointId: string) => project(getJointWorldTransform(rig, jointId), zOf(jointId));
  const scaleOf = (jointId: string) => {
    const world = getJointWorldTransform(rig, jointId);
    return getProjectionScale(rig, getCameraZ(rig, world, zOf(jointId)));
  };
  const viewRadiusOf = (jointId: string) => getJointViewRadius(rig, rig.joints.find((joint) => joint.id === jointId)!);
  const bodyRadiusOf = (jointId: string) => {
    const joint = rig.joints.find((candidate) => candidate.id === jointId)!;
    const bodyRadius = joint.bodyRadius ?? joint.radius;
    return bodyRadius * viewRadiusOf(jointId) / joint.radius;
  };
  type CapsuleSphere = { center: Point3; radius: number };
  const jointCapsuleSpheres = (jointId: string): [CapsuleSphere, CapsuleSphere] | null => {
    const joint = rig.joints.find((candidate) => candidate.id === jointId);
    const flatAxes = joint?.capsuleFlatAxes ?? [];
    if (!joint || flatAxes.length !== 1) return null;
    const surfaceScale = joint.surfaceScale ?? { x: 1, y: 1, z: 1 };
    if (Math.max(surfaceScale.x, surfaceScale.y, surfaceScale.z)
      - Math.min(surfaceScale.x, surfaceScale.y, surfaceScale.z) > 1e-9) return null;
    const axis = flatAxes[0];
    const flatLength = joint.capsuleFlatLengths?.[axis] ?? 0;
    const expansionRule = joint.capsuleAxisExpansionRules?.[axis] ?? { mode: "centered" as const };
    const center = getJointWorldTransform(rig, joint.id);
    const sphere = (world: Point, depth: number): CapsuleSphere => ({
      center: { x: world.x, y: world.y, z: depth },
      radius: bodyRadiusOf(joint.id) * surfaceScale.x,
    });
    if (joint.capsuleFlatAlignment === "peer-inward" || joint.capsuleFlatAlignment === "peer-outward") {
      const peerGroup = rig.peerGroups.find((group) => group.jointIds.length === 2
        && group.jointIds.includes(joint.id));
      const otherId = peerGroup?.jointIds.find((candidate) => candidate !== joint.id);
      const other = otherId ? rig.joints.find((candidate) => candidate.id === otherId) : undefined;
      if (other) {
        const otherCenter = getJointWorldTransform(rig, other.id);
        const dx = otherCenter.x - center.x;
        const dy = otherCenter.y - center.y;
        const dz = other.z - joint.z;
        const distance = Math.hypot(dx, dy, dz);
        if (distance > 1e-9) {
          const direction = joint.capsuleFlatAlignment === "peer-inward" ? 1 : -1;
          const axisVector = {
            x: dx / distance * direction,
            y: dy / distance * direction,
            z: dz / distance * direction,
          };
          const negativeDistance = expansionRule.mode === "centered" ? -flatLength / 2
            : (expansionRule.fixedSide ?? -1) === -1 ? 0 : -flatLength;
          const positiveDistance = expansionRule.mode === "centered" ? flatLength / 2
            : (expansionRule.fixedSide ?? -1) === -1 ? flatLength : 0;
          const endpoint = (axisDistance: number) => sphere({
            x: center.x + axisVector.x * axisDistance,
            y: center.y + axisVector.y * axisDistance,
          }, joint.z + axisVector.z * axisDistance);
          return [endpoint(negativeDistance), endpoint(positiveDistance)];
        }
      }
    }
    const halfLength = flatLength / 2;
    const radiansX = (joint.localRotationX ?? 0) * Math.PI / 180;
    const radiansY = (joint.localRotationY ?? 0) * Math.PI / 180;
    const radiansZ = center.rotation * Math.PI / 180;
    const endpoint = (side: -1 | 1): CapsuleSphere => {
      const axisDistance = expansionRule.mode === "centered"
        ? halfLength * side
        : side === (expansionRule.fixedSide ?? -1) ? 0 : flatLength * side;
      let x = axis === "x" ? axisDistance : 0;
      let y = axis === "y" ? axisDistance : 0;
      let z = axis === "z" ? axisDistance : 0;
      [y, z] = [y * Math.cos(radiansX) - z * Math.sin(radiansX), y * Math.sin(radiansX) + z * Math.cos(radiansX)];
      [x, z] = [x * Math.cos(radiansY) + z * Math.sin(radiansY), -x * Math.sin(radiansY) + z * Math.cos(radiansY)];
      [x, y] = [x * Math.cos(radiansZ) - y * Math.sin(radiansZ), x * Math.sin(radiansZ) + y * Math.cos(radiansZ)];
      const world = { x: center.x + x, y: center.y + y };
      const depth = joint.z + z;
      return sphere(world, depth);
    };
    return [endpoint(-1), endpoint(1)];
  };
  const projectedJointCapsuleCircles = (jointId: string): [ProjectedCircle, ProjectedCircle] | null => {
    const spheres = jointCapsuleSpheres(jointId);
    if (!spheres) return null;
    return spheres.map(({ center, radius }) => projectSphereCircle(rig, center, center.z, radius)) as [ProjectedCircle, ProjectedCircle];
  };
  const projectedJointCircle = (jointId: string): ProjectedCircle => {
    const joint = rig.joints.find((candidate) => candidate.id === jointId);
    if (!joint) throw new Error(`Unknown joint: ${jointId}`);
    return projectSphereCircle(rig, getJointWorldTransform(rig, jointId), joint.z, bodyRadiusOf(jointId));
  };
  const projectedJointTubeGeometry = (startJointId: string, endJointId: string): ProjectedTubeGeometry | null => {
    const startJoint = rig.joints.find((joint) => joint.id === startJointId);
    const endJoint = rig.joints.find((joint) => joint.id === endJointId);
    if (!startJoint || !endJoint) return null;
    const startWorld = getJointWorldTransform(rig, startJoint.id);
    let startCenter: Point3 = { x: startWorld.x, y: startWorld.y, z: startJoint.z };
    let startRadius = bodyRadiusOf(startJoint.id);
    if (endJoint.parentJointId === startJoint.id && endJoint.parentAnchor?.type === "capsule-end") {
      const spheres = jointCapsuleSpheres(startJoint.id);
      const anchoredSphere = spheres?.[1];
      if (anchoredSphere) {
        startCenter = anchoredSphere.center;
        startRadius = anchoredSphere.radius;
      }
    }
    const endWorld = getJointWorldTransform(rig, endJoint.id);
    return getProjectedTubeGeometry(
      rig,
      startCenter,
      { x: endWorld.x, y: endWorld.y, z: endJoint.z },
      startRadius,
      bodyRadiusOf(endJoint.id),
    );
  };
  if (viewState.rigPreviewOnly) {
    // Project the editing guides without registering or compositing surfaces.
    const previewLinks = rig.joints
      .filter((joint) => joint.guideVisible && joint.parentJointId)
      .map((joint) => {
        const parentWorld = getJointParentWorldTransform(rig, joint.id)
          ?? getJointWorldTransform(rig, joint.parentJointId!);
        const parent = project(parentWorld, zOf(joint.parentJointId!));
        const child = projectJoint(joint.id);
        return { id: joint.id, parent, child };
      });
    const previewNodes = new Map<string, Point>();
    for (const link of previewLinks) {
      previewNodes.set(link.id, link.child);
      const joint = rig.joints.find((candidate) => candidate.id === link.id);
      if (joint?.parentJointId) previewNodes.set(joint.parentJointId, link.parent);
    }
    const peer = rig.peerGroups.find((group) => group.id === viewState.selectedPeerGroupId);
    const previewJointIds = new Set([...selection.jointIds, ...(peer?.jointIds ?? [])]);
    if (previewJointIds.has("head") || previewJointIds.has("face-frame")) {
      for (const joint of rig.joints) {
        if (joint.parentJointId === "face-frame" && joint.bodyVisible !== false) previewJointIds.add(joint.id);
      }
    }
    const previewCircles = [...previewJointIds].flatMap((id) => {
      if (!rig.joints.some((joint) => joint.id === id)) return [];
      return projectedJointCapsuleCircles(id) ?? [projectedJointCircle(id)];
    });
    const selectedJoint = rig.joints.find((joint) => joint.id === selection.jointId);
    const axis = selectedJoint?.axes.find((candidate) => candidate.id === selection.axisId);
    const guideLine = (first: Point, second: Point) =>
      `<line class="rig-preview-link" x1="${first.x}" y1="${first.y}" x2="${second.x}" y2="${second.y}" />`;
    const derivedId = viewState.selectedDerivedCapsuleId ?? peer?.derivedCapsules?.[0]?.id;
    const derivedGuide = derivedId ? (() => {
      const group = rig.peerGroups.find((candidate) => candidate.derivedCapsules?.some(({ id }) => id === derivedId));
      const connection = rig.faces.find(({ proceduralConnection }) => proceduralConnection?.start.type === "peer-group"
        && proceduralConnection.start.peerGroupId === group?.id)?.proceduralConnection;
      if (group?.jointIds.length !== 2 || connection?.end.type !== "joint") return "";
      const world = (id: string): Point3 => ({ ...getJointWorldTransform(rig, id), z: zOf(id) });
      const [left, right] = group.jointIds.map(world);
      const end = world(connection.end.jointId);
      const midpoint = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, z: (left.z + right.z) / 2 };
      const unit = (x: number, y: number, z: number): Point3 => {
        const length = Math.hypot(x, y, z) || 1;
        return { x: x / length, y: y / length, z: z / length };
      };
      const across = unit(right.x - left.x, right.y - left.y, right.z - left.z);
      const down = unit(end.x - midpoint.x, end.y - midpoint.y, end.z - midpoint.z);
      const depth = unit(across.y * down.z - across.z * down.y, across.z * down.x - across.x * down.z, across.x * down.y - across.y * down.x);
      const centers = new Map<string, Point3>();
      for (const section of group.derivedCapsules ?? []) {
        const parent = section.parentSectionId ? centers.get(section.parentSectionId) : midpoint;
        if (!parent) continue;
        const { x, y, z } = section.offset;
        const center = {
          x: parent.x + across.x * x + down.x * y + depth.x * z,
          y: parent.y + across.y * x + down.y * y + depth.y * z,
          z: parent.z + across.z * x + down.z * y + depth.z * z,
        };
        centers.set(section.id, center);
        if (section.id !== derivedId) continue;
        const [first, last] = [-section.negativeDistance, section.positiveDistance].map((distance) => {
          const point = { x: center.x + across.x * distance, y: center.y + across.y * distance };
          return projectSphereCircle(rig, point, center.z + across.z * distance, section.radius);
        });
        previewCircles.push(first, last);
        return guideLine(first.center, last.center);
      }
      return "";
    })() : "";
    const axisGuide = selectedJoint && axis ? guideLine(
      project(getAxisPoint(rig, selectedJoint, axis, -1), selectedJoint.z),
      project(getAxisPoint(rig, selectedJoint, axis, 1), selectedJoint.z),
    ) : "";
    const selectedShapeIds = new Set(viewState.selectedShapeIds ?? [viewState.selectedShapeId]);
    const shapeGuides = (rig.artShapes ?? []).filter((shape) => selectedShapeIds.has(shape.id) && shapeVisible(shape))
      .map((shape) => {
        const vertices = shape.vertices.map((vertex) => artVertex(shape, vertex));
        const points = vertices.map(({ point, depth }) => project(point, depth));
        if (points.length === 0) return "";
        if (shape.kind === "circle" || shape.kind === "sphere") {
          const scale = shape.kind === "sphere"
            ? getProjectionScale(rig, getCameraZ(rig, vertices[0].point, vertices[0].depth))
            : 1;
          return `<ellipse class="rig-preview-detail" cx="${points[0].x}" cy="${points[0].y}" rx="${(shape.radiusX ?? shape.radius ?? 1) * scale}" ry="${(shape.radiusY ?? shape.radius ?? 1) * scale}" />`;
        }
        if (shape.kind === "polygon") points.push(points[0]);
        return `<polyline class="rig-preview-detail" points="${points.map(({ x, y }) => `${x},${y}`).join(" ")}" />`;
      }).join("");
    const pivot = rig.outputPivot?.mode === "manual"
      ? rig.outputPivot.jointId && rig.joints.some((joint) => joint.id === rig.outputPivot?.jointId)
        ? projectJoint(rig.outputPivot.jointId) : rig.outputPivot
      : null;
    host.innerHTML = `
      <g data-layer="grid">
        ${[80, 200, 320, 440, 560, 680].map((y) => `<line x1="60" y1="${y}" x2="540" y2="${y}" />`).join("")}
        <line x1="300" y1="40" x2="300" y2="740" />
      </g>
      <g data-layer="rig-preview" class="rig-preview" data-rig-preview>
        ${previewLinks.map((link) => `<line class="rig-preview-link" data-rig-preview-link="${escapeXml(link.id)}" x1="${link.parent.x}" y1="${link.parent.y}" x2="${link.child.x}" y2="${link.child.y}" />`).join("")}
        ${[...previewNodes.entries()].map(([id, point]) => `<circle class="rig-preview-node" data-rig-preview-node="${escapeXml(id)}" cx="${point.x}" cy="${point.y}" r="3" />`).join("")}
        ${previewCircles.map(({ center, radius }) => `<circle class="rig-preview-detail" cx="${center.x}" cy="${center.y}" r="${radius}" />`).join("")}
        ${axisGuide}${shapeGuides}${derivedGuide}
        ${pivot ? `<circle class="rig-preview-detail" cx="${pivot.x}" cy="${pivot.y}" r="6" />` : ""}
      </g>
      <text class="rig-preview-status" x="300" y="62" text-anchor="middle">조작 중 · 경량 미리보기</text>`;
    return;
  }
  const sampleCircle = (circle: ProjectedCircle, sides = 24): Point[] => Array.from({ length: sides }, (_, index) => {
    const angle = Math.PI * 2 * index / sides;
    return {
      x: circle.center.x + Math.cos(angle) * circle.radius,
      y: circle.center.y + Math.sin(angle) * circle.radius,
    };
  });
  const connectionOutlinePath = (points: readonly Point[], layout: "limb" | "strip"): string => {
    if (points.length !== 4) return "";
    // Endpoint caps overlap their connected capsules. Keep only the two
    // longitudinal silhouette edges; the vertex winding differs by source.
    const edges = layout === "limb" ? [[0, 1], [2, 3]] : [[1, 2], [3, 0]];
    return edges.map(([start, end]) => `M ${points[start].x} ${points[start].y} L ${points[end].x} ${points[end].y}`).join(" ");
  };
  // A section that ends at a rendered sphere is an internal construction
  // surface. Keep it registered for depth math, but never emit it as a cap.
  const joinedTubeCapKeys = new Set<string>();
  const connectedSphereOutlinePaths = new Map<string, string>();
  const endpointOutlinePolygons = new Map<string, Point[]>();
  const connectedTubeOutlinePaths = new Map<string, string>();
  /**
   * The only body-output rule for registered point/line/face surfaces.
   * Callers supply selection and semantic data attributes, but not their own
   * SVG geometry. This keeps capsules and connection strips on the same
   * primitive contract as ordinary rig surfaces.
   */
  const emitRegisteredSurface = (
    surface: RenderSurface,
    options: {
      fill: string;
      fillClass?: string;
      fillAttributes?: string;
      outline?: boolean;
      outlineAttributes?: string;
      outlineMask?: string;
      outlineLayout?: "limb" | "strip";
      tubeParts?: "all" | "side" | "caps";
    },
  ): string => {
    const fillClass = options.fillClass ?? "body-face";
    const fill = escapeXml(options.fill);
    const fillAttributes = options.fillAttributes ?? "";
    const outlineAttributes = options.outlineAttributes ?? "";
    const outlineMask = options.outlineMask ? ` mask="url(#${escapeXml(options.outlineMask)})"` : "";
    if (surface.kind === "sphere") {
      const hasConnectedOutline = connectedSphereOutlinePaths.has(surface.id);
      const connectedOutline = connectedSphereOutlinePaths.get(surface.id) ?? "";
      const outline = options.outline === false ? ""
        : hasConnectedOutline
          ? connectedOutline ? `<path class="body-face-outline" data-connected-tube-sphere-outline${outlineAttributes} d="${connectedOutline}"${outlineMask} />` : ""
          : `<circle class="body-face-outline"${outlineAttributes} cx="${surface.center.x}" cy="${surface.center.y}" r="${surface.projectedRadius}"${outlineMask} />`;
      return `<circle class="${fillClass}"${fillAttributes} cx="${surface.center.x}" cy="${surface.center.y}" r="${surface.projectedRadius}" fill="${fill}" />${options.outline === false ? "" : `
        ${outline}`}`;
    }
    const points = surface.points.map((point) => `${point.x},${point.y}`).join(" ");
    const tubeCaps = surface.kind === "tube" ? (["start", "end"] as const).flatMap((end) => {
      const cap = end === "start" ? surface.startCap : surface.endCap;
      if (!cap || joinedTubeCapKeys.has(`${surface.id}:${end}`)) return [];
      const capPoints = cap.points.map((point) => `${point.x},${point.y}`).join(" ");
      return [{ depth: cap.centerDepth, markup: `<g class="body-tube-cap-item" data-tube-cap="${end}">
        <polygon class="${fillClass} body-tube-cap" points="${capPoints}" fill="${fill}" />
        ${options.outline === false ? "" : `<polygon class="body-face-outline tube-section-outline"${outlineAttributes} points="${capPoints}"${outlineMask} />`}
      </g>` }];
    }) : [];
    const hasConnectedTubeOutline = surface.kind === "tube" && connectedTubeOutlinePaths.has(surface.id);
    const tubeOutlinePath = surface.kind === "tube" && hasConnectedTubeOutline
      ? connectedTubeOutlinePaths.get(surface.id) ?? ""
      : surface.kind === "tube" ? connectionOutlinePath(surface.points, options.outlineLayout ?? "limb") : "";
    const outline = surface.kind === "tube"
      ? tubeOutlinePath ? `<path class="body-face-outline"${hasConnectedTubeOutline ? " data-connected-sphere-tube-outline" : ""}${outlineAttributes} d="${tubeOutlinePath}"${outlineMask} />` : ""
      : options.outline === false ? "" : `<polygon class="body-face-outline"${outlineAttributes} points="${points}"${outlineMask} />`;
    const polygonFill = surface.kind === "polygon" && surface.renderPatches
      ? [...surface.patches]
        .sort((first, second) => first.depth - second.depth)
        .map((patch) => `<polygon class="${fillClass}"${fillAttributes} data-render-patch="${escapeXml(patch.id)}" points="${patch.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="${fill}" />`)
        .join("")
      : `<polygon class="${fillClass}"${fillAttributes} points="${points}" fill="${fill}" />`;
    const sideMarkup = `${polygonFill}${options.outline === false ? "" : `
      ${outline}`}`;
    if (surface.kind !== "tube") return sideMarkup;
    const sideDepth = (surface.startDepth + surface.endDepth) / 2;
    const capsBefore = tubeCaps.filter((cap) => cap.depth <= sideDepth).map((cap) => cap.markup).join("");
    const capsAfter = tubeCaps.filter((cap) => cap.depth > sideDepth).map((cap) => cap.markup).join("");
    if (options.tubeParts === "side") return sideMarkup;
    if (options.tubeParts === "caps") return `${capsBefore}${capsAfter}`;
    return `${capsBefore}${sideMarkup}${capsAfter}`;
  };
  const exposedSegmentPath = (
    start: Point,
    end: Point,
    occluders: readonly Point[][],
    unionPolygons?: readonly Point[][],
    depthOccluders: readonly { points: Point[]; hidesAt: (point: Point) => boolean }[] = [],
    continuousSeamPolygons: readonly Point[][] = [],
  ): string => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 1e-9) return "";
    const pointAt = (amount: number): Point => ({ x: start.x + dx * amount, y: start.y + dy * amount });
    const pointOnSegment = (point: Point, first: Point, second: Point) => {
      const edgeX = second.x - first.x;
      const edgeY = second.y - first.y;
      const edgeLengthSquared = edgeX * edgeX + edgeY * edgeY;
      if (edgeLengthSquared < 1e-12) return Math.hypot(point.x - first.x, point.y - first.y) <= 1e-6;
      const cross = edgeX * (point.y - first.y) - edgeY * (point.x - first.x);
      if (Math.abs(cross) > 1e-6) return false;
      const dot = (point.x - first.x) * edgeX + (point.y - first.y) * edgeY;
      return dot >= -1e-6 && dot <= edgeLengthSquared + 1e-6;
    };
    const inside = (point: Point, polygon: readonly Point[]) => {
      for (let index = 0; index < polygon.length; index += 1) {
        if (pointOnSegment(point, polygon[index], polygon[(index + 1) % polygon.length])) return true;
      }
      let result = false;
      for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
        const first = polygon[index];
        const second = polygon[previous];
        if ((first.y > point.y) !== (second.y > point.y)
          && point.x < (second.x - first.x) * (point.y - first.y) / (second.y - first.y) + first.x) result = !result;
      }
      return result;
    };
    const strictlyInside = (point: Point, polygon: readonly Point[]) => {
      for (let index = 0; index < polygon.length; index += 1) {
        if (pointOnSegment(point, polygon[index], polygon[(index + 1) % polygon.length])) return false;
      }
      return inside(point, polygon);
    };
    const boundaries = [0, 1];
    for (const polygon of occluders) {
      for (let index = 0; index < polygon.length; index += 1) {
        const first = polygon[index];
        const second = polygon[(index + 1) % polygon.length];
        const edgeX = second.x - first.x;
        const edgeY = second.y - first.y;
        const denominator = dx * edgeY - dy * edgeX;
        if (Math.abs(denominator) > 1e-9) {
          const offsetX = first.x - start.x;
          const offsetY = first.y - start.y;
          const amount = (offsetX * edgeY - offsetY * edgeX) / denominator;
          const edgeAmount = (offsetX * dy - offsetY * dx) / denominator;
          if (amount > 1e-7 && amount < 1 - 1e-7 && edgeAmount >= -1e-7 && edgeAmount <= 1 + 1e-7) {
            boundaries.push(amount);
          }
        } else {
          for (const point of [first, second]) {
            const amount = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
            if (amount > 1e-7 && amount < 1 - 1e-7 && pointOnSegment(point, start, end)) boundaries.push(amount);
          }
        }
      }
    }
    const sorted = [...new Set(boundaries.map((amount) => Math.round(amount * 1e9) / 1e9))].sort((a, b) => a - b);
    const visible: string[] = [];
    for (let index = 0; index < sorted.length - 1; index += 1) {
      const first = sorted[index];
      const second = sorted[index + 1];
      if (second - first < 1e-7) continue;
      const midpoint = pointAt((first + second) / 2);
      // A frame patch and its authored boundary tube are the same continuous
      // surface even when projection places both fills on one side of their
      // tangent.  Topology therefore removes the shared segment before the
      // two-sided 2D-union test.
      if (continuousSeamPolygons.some((polygon) => polygon.some((point, edgeIndex) =>
        pointOnSegment(midpoint, point, polygon[(edgeIndex + 1) % polygon.length])))) continue;
      if (unionPolygons) {
        if (unionPolygons.some((polygon) => strictlyInside(midpoint, polygon))) continue;
        // A shared edge is internal only when both of its sides remain within
        // the filled union.  Merely touching another polygon must not erase a
        // real silhouette segment.
        const length = Math.sqrt(lengthSquared);
        const offset = { x: -dy / length * .25, y: dx / length * .25 };
        const covers = (point: Point) => unionPolygons.some((polygon) => strictlyInside(point, polygon));
        if (covers({ x: midpoint.x + offset.x, y: midpoint.y + offset.y })
          && covers({ x: midpoint.x - offset.x, y: midpoint.y - offset.y })) continue;
      } else if (occluders.some((polygon) => inside(midpoint, polygon))) continue;
      if (depthOccluders.some((occluder) => inside(midpoint, occluder.points) && occluder.hidesAt(midpoint))) continue;
      const firstPoint = pointAt(first);
      const secondPoint = pointAt(second);
      visible.push(`M ${firstPoint.x} ${firstPoint.y} L ${secondPoint.x} ${secondPoint.y}`);
    }
    return visible.join(" ");
  };
  // The shoulder band, torso loft, and waist-to-hip loft form one visual
  // torso group. Their union is used to derive one exposed outer contour;
  // individual pieces never need a torso-only outline mask.
  const torsoConnectionSurfaces: Array<{ id: string; points: Point[] }> = [];
  // Connected limb/neck tubes clip a frame endpoint or centre attachment, but
  // do not donate all four of their own edges to the frame outline. Their
  // longitudinal silhouettes remain owned by the ordinary tube renderer.
  const torsoConnectionOutlineOccluders: Array<{
    points: Point[];
    sharedEndpointIds: string[];
  }> = [];
  let torsoRectangleGuide: {
    faceId: string;
    corners: [Point, Point, Point, Point];
    shoulderCenter: Point;
    chestCenter: Point;
  } | null = null;
  // A face meets each sphere at the point reached by travelling from that
  // sphere's centre toward the face centre by one projected radius. These
  // four contact points, in boundary order, define the face polygon.
  const faceContactPoints = (circles: readonly ProjectedCircle[]): Point[] => {
    const faceCenter = circles.reduce(
      (sum, circle) => ({ x: sum.x + circle.center.x / circles.length, y: sum.y + circle.center.y / circles.length }),
      { x: 0, y: 0 },
    );
    return circles.map((circle) => {
      const dx = faceCenter.x - circle.center.x;
      const dy = faceCenter.y - circle.center.y;
      const length = Math.hypot(dx, dy);
      return length > 1e-9
        ? { x: circle.center.x + dx / length * circle.radius, y: circle.center.y + dy / length * circle.radius }
        : circle.center;
    });
  };
  type SectionContact = {
    front: { point: Point; depth: number };
    back: { point: Point; depth: number };
  };
  const normalizedVector = (value: Point3): Point3 | null => {
    const length = Math.hypot(value.x, value.y, value.z);
    return length > 1e-9
      ? { x: value.x / length, y: value.y / length, z: value.z / length }
      : null;
  };
  const normalizedAxis = (start: Point3, end: Point3): Point3 | null => {
    return normalizedVector({ x: end.x - start.x, y: end.y - start.y, z: end.z - start.z });
  };
  const crossAxes = (first: Point3, second: Point3): Point3 => ({
    x: first.y * second.z - first.z * second.y,
    y: first.z * second.x - first.x * second.z,
    z: first.x * second.y - first.y * second.x,
  });
  const midpoint3 = (first: Point3, second: Point3): Point3 => ({
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    z: (first.z + second.z) / 2,
  });
  const connectionFrontAxis = (
    sectionAxis: Point3 | null,
    sectionStart: Point3,
    sectionEnd: Point3,
  ): Point3 | null => {
    const lengthAxis = normalizedAxis(sectionStart, sectionEnd);
    return sectionAxis && lengthAxis ? normalizedVector(crossAxes(sectionAxis, lengthAxis)) : null;
  };
  // Two tube sections meeting at one sphere are great circles whose plane
  // normals are the tube axes. Their two shared points are therefore the
  // antipodal sphere points along cross(axisA, axisB). Computing them in 3D
  // keeps the connection stable while the camera rotates.
  const tubeSectionContact = (
    center: Point3,
    radius: number,
    firstAxis: Point3 | null,
    secondAxis: Point3 | null,
    frontAxis: Point3 | null,
  ): SectionContact | null => {
    if (!firstAxis || !secondAxis || !frontAxis) return null;
    let unit = normalizedVector(crossAxes(firstAxis, secondAxis));
    if (!unit) return null;
    if (unit.x * frontAxis.x + unit.y * frontAxis.y + unit.z * frontAxis.z < 0) {
      unit = { x: -unit.x, y: -unit.y, z: -unit.z };
    }
    const candidate = (side: -1 | 1) => {
      const modelPoint: Point3 = {
        x: center.x + unit.x * radius * side,
        y: center.y + unit.y * radius * side,
        z: center.z + unit.z * radius * side,
      };
      return {
        point: projectPoint(rig, modelPoint, modelPoint.z),
        depth: getCameraZ(rig, modelPoint, modelPoint.z),
      };
    };
    return { front: candidate(1), back: candidate(-1) };
  };
  const sectionConnectionGeometry = (
    id: string,
    contacts: readonly (SectionContact | null)[],
  ): Pick<PolygonRenderSurface, "points" | "patches" | "bounds" | "renderPatches"> | null => {
    if (contacts.some((contact) => !contact)) return null;
    const resolved = contacts as SectionContact[];
    const frontPoints = resolved.map((contact) => contact.front.point);
    const backPoints = resolved.map((contact) => contact.back.point);
    const frontDepths = resolved.map((contact) => contact.front.depth);
    const backDepths = resolved.map((contact) => contact.back.depth);
    // A non-planar quad has no unique plane. Keep one model-topology diagonal
    // (0 -> 2) and paint the same two triangles used by depth interpolation,
    // so SVG fill and occlusion cannot disagree when the sheet twists.
    const sheetPatches = (side: "front" | "back", points: Point[], depths: number[]) => (
      [[0, 1, 2], [0, 2, 3]] as const
    ).map((indices, index) => {
      const patchPoints = indices.map((pointIndex) => points[pointIndex]);
      const patchDepths = indices.map((pointIndex) => depths[pointIndex]);
      return {
        id: `${id}:${side}:${index}`,
        points: patchPoints,
        depths: patchDepths,
        depth: patchDepths.reduce((sum, depth) => sum + depth, 0) / patchDepths.length,
      };
    });
    const points = getOuterPoints([...frontPoints, ...backPoints]);
    return {
      points,
      patches: [...sheetPatches("back", backPoints, backDepths), ...sheetPatches("front", frontPoints, frontDepths)],
      bounds: boundsOf(points),
      renderPatches: true,
    };
  };
  const frontConnectionPatches = (
    id: string,
    points: readonly Point[],
    boundaries: readonly { circle: ProjectedCircle; centerDepth: number; radius: number }[],
  ): PolygonRenderSurface["patches"] => {
    if (points.length < 3 || boundaries.length !== points.length) return [];
    const center = points.reduce((sum, point) => ({
      x: sum.x + point.x / points.length,
      y: sum.y + point.y / points.length,
    }), { x: 0, y: 0 });
    const boundaryDepths = points.map((point, index) => {
      const boundary = boundaries[index];
      const normalized = Math.hypot(
        point.x - boundary.circle.center.x,
        point.y - boundary.circle.center.y,
      ) / Math.max(boundary.circle.radius, 1e-9);
      return boundary.centerDepth
        + boundary.radius * Math.sqrt(Math.max(0, 1 - normalized * normalized));
    });
    // The face is a camera-facing skin proxy, not a physical mesh. Its centre
    // follows the surrounding front hemispheres while its boundary meets the
    // sphere/tube contact depths exactly. A tiny bias resolves equal-depth
    // joins in favour of the skin without visibly moving the geometry.
    const centerDepth = boundaries.reduce(
      (sum, boundary) => sum + (boundary.centerDepth + boundary.radius) / boundaries.length,
      0,
    ) + 1e-4;
    return points.map((point, index) => {
      const next = (index + 1) % points.length;
      const depths = [boundaryDepths[index] + 1e-4, boundaryDepths[next] + 1e-4, centerDepth];
      return {
        id: `${id}:front:${index}`,
        points: [point, points[next], center],
        depths,
        depth: depths.reduce((sum, value) => sum + value, 0) / depths.length,
      };
    });
  };
  const renderedDepthOf = (jointId: string) => {
    const world = getJointWorldTransform(rig, jointId);
    return getCameraZ(rig, world, zOf(jointId));
  };
  // Project every axis endpoint with the same X/Z transform as its joint
  // centre. Keeping endpoints in screen space makes the connecting faces
  // appear to move independently while the view rotates.
  const projectedAxisPoint = (jointId: string, axisId: string, side: -1 | 1): Point => {
    const joint = rig.joints.find((candidate) => candidate.id === jointId)!;
    const axis = joint.axes.find((candidate) => candidate.id === axisId)!;
    return project(getAxisPoint(rig, joint, axis, side), zOf(jointId));
  };
  const visibleJoints = rig.joints
    .filter((joint) => showSphereLayer && joint.bodyVisible && isGroupVisible(rig, joint.groupId));
  const continuousFrameFaces = rig.faces.filter((face) => face.proceduralConnection && faceVisible(face));
  const continuousFramePeerGroupIds = new Set(continuousFrameFaces.flatMap((face) => {
    const connection = face.proceduralConnection!;
    return [connection.start, connection.end].flatMap((section) =>
      section.type === "peer-group" ? [section.peerGroupId] : []);
  }));
  const continuousFrameJointIds = new Set(continuousFrameFaces.flatMap((face) => {
    const connection = face.proceduralConnection!;
    return [connection.start, connection.end].flatMap((section) => {
      if (section.type === "joint") return [section.jointId];
      return rig.peerGroups.find((group) => group.id === section.peerGroupId)?.jointIds ?? [];
    });
  }));
  const virtualCapsuleFaceIds = new Set(rig.peerGroups
    .filter((group) => group.virtualCapsule && group.jointIds.length === 2)
    .flatMap((group) => {
      const hasBridge = group.tubeVisible !== false;
      // Structural peer bands own their output surface.  Their display mode
      // changes only the editor guide; `tubeVisible` is the one explicit
      // switch that may remove the rendered bridge.
      const replacesPeerFace = group.relationship !== "parent-child" || !hasBridge;
      const replacesSourceFace = group.relationship === "parent-child"
        && (group.virtualCapsuleDisplay !== "joints" || !hasBridge);
      return [
        ...(replacesPeerFace ? [group.id] : []),
        // A parent-child source face remains visible only when it is the
        // active bridge; hiding a capsule bridge must not leave that legacy
        // tube behind.
        ...(replacesSourceFace && group.sourceFaceId ? [group.sourceFaceId] : []),
      ];
    }));
  const faceDefinitions = rig.faces.filter((face) => !face.proceduralConnection
    && !virtualCapsuleFaceIds.has(face.id)
    && faceVisible(face)
    && ((face.cameraFacingLimb || face.sphereTangent) ? showTubeLayer : showFaceLayer)
    && isGroupVisible(rig, face.groupId));
  const tubeGeometries = new Map<string, ProjectedTubeGeometry>();
  const frameVertexCache = new Map<string, { world: Point3; point: Point; depth: number }>();
  const frameVertex = (jointId: string) => {
    const cached = frameVertexCache.get(jointId);
    if (cached) return cached;
    const joint = rig.joints.find((candidate) => candidate.id === jointId);
    if (!joint) return null;
    const transform = getJointWorldTransform(rig, joint.id);
    const world = { x: transform.x, y: transform.y, z: joint.z };
    const value = { world, point: project(world, world.z), depth: getCameraZ(rig, world, world.z) };
    frameVertexCache.set(jointId, value);
    return value;
  };
  const frameTriangleSurfaces = (
    jointIds: [string, string, string],
    edgeFaceIds?: [string | undefined, string | undefined, string | undefined],
    tangentMode: "both" | "exterior" = "both",
    interiorJointId?: string,
  ) => {
    const vertices = jointIds.map(frameVertex);
    if (vertices.some((vertex) => !vertex)) return [];
    const [first, second, third] = vertices as [NonNullable<typeof vertices[0]>, NonNullable<typeof vertices[0]>, NonNullable<typeof vertices[0]>];
    const frameEdges = [[0, 1], [1, 2], [2, 0]].map(([start, end], index) => {
      const matchesPair = (candidate: Face) => {
        const edge = candidate.cameraFacingLimb;
        return Boolean(edge && ((edge.startJointId === jointIds[start] && edge.endJointId === jointIds[end])
          || (edge.startJointId === jointIds[end] && edge.endJointId === jointIds[start])));
      };
      return edgeFaceIds?.[index]
        ? faceDefinitions.find((candidate) => candidate.id === edgeFaceIds[index] && matchesPair(candidate))
        : faceDefinitions.find(matchesPair);
    });
    if (!frameEdges.every(Boolean)) return [];
    const firstRadius = bodyRadiusOf(jointIds[0]);
    const secondRadius = bodyRadiusOf(jointIds[1]);
    const thirdRadius = bodyRadiusOf(jointIds[2]);
    const tangentSpheres = [
      { center: first.world, radius: firstRadius },
      { center: second.world, radius: secondRadius },
      { center: third.world, radius: thirdRadius },
    ] as const;
    const interiorJoint = interiorJointId ? frameVertex(interiorJointId) : null;
    const exteriorPlane = tangentMode === "exterior" && interiorJoint
      ? getCommonSphereTangentPlane([...tangentSpheres], interiorJoint.world)
      : null;
    const tangentPlanes = exteriorPlane ? [exteriorPlane] : getCommonSphereTangentPlanes([...tangentSpheres]);
    return tangentPlanes.map((tangentPlane, index) => {
      const surfaceVertices = tangentPlane.contacts.map((world) => ({
        point: project(world, world.z), depth: getCameraZ(rig, world, world.z),
      }));
      return {
        side: tangentPlanes.length === 1 ? "single" as const : index === 0 ? "positive" as const : "negative" as const,
        points: surfaceVertices.map((vertex) => vertex.point),
        depths: surfaceVertices.map((vertex) => vertex.depth),
        contacts: tangentPlane.contacts,
        plane: { normal: tangentPlane.normal, offset: tangentPlane.offset },
      };
    });
  };
  type VisibleFace = {
    face: Face;
    surfaceId: string;
    points: Point[];
    depths?: number[];
    frameSurfaceSide?: "positive" | "negative" | "single";
    frameContacts?: Map<string, Point3>;
    frameWorldPoints?: Point3[];
    framePlane?: { normal: Point3; offset: number };
    frameClipped?: boolean;
    frameOrderDepth?: number;
  };
  const visibleFaces: VisibleFace[] = faceDefinitions.flatMap(
    (face): VisibleFace[] => {
    // A sphere tangent is a stroke-only structural boundary. Its geometry is
    // emitted after the actual art sphere is registered, never as a tube.
    if (face.sphereTangent) return [];
    if (face.cameraFacingLimb) {
      const geometry = projectedJointTubeGeometry(
        face.cameraFacingLimb.startJointId,
        face.cameraFacingLimb.endJointId,
      );
      if (!geometry) return [];
      tubeGeometries.set(face.id, geometry);
      return [{ face, surfaceId: `face:${face.id}`, points: geometry.side }];
    }
    if (face.frameTriangle) {
      const surfaces = frameTriangleSurfaces(
        face.frameTriangle.jointIds,
        face.frameTriangle.edgeFaceIds,
        face.frameTriangle.tangentMode,
        face.frameTriangle.interiorJointId,
      );
      return surfaces.map((surface) => ({
        face,
        surfaceId: `face:${face.id}:${surface.side}`,
        points: surface.points,
        depths: surface.depths,
        frameSurfaceSide: surface.side,
        frameContacts: new Map(face.frameTriangle!.jointIds.map((jointId, index) => (
          [jointId, surface.contacts[index]]
        ))),
        frameWorldPoints: [...surface.contacts],
        framePlane: surface.plane,
        frameOrderDepth: surface.depths.reduce((sum, depth) => sum + depth, 0) / surface.depths.length,
      }));
    }
    const surface = getCameraFacingFaceSurface(rig, face);
    return [{
      face,
      surfaceId: `face:${face.id}`,
      points: surface.map((point) => project(point, point.z)),
      depths: surface.map((point) => getCameraZ(rig, point, point.z)),
    }];
    },
  );
  const frameSurfaceEntries = visibleFaces.filter((entry) => entry.face.frameTriangle);
  const frameFaces = [...new Map(frameSurfaceEntries.map((entry) => [entry.face.id, entry.face])).values()];
  const visibleSurfaceIdsByFaceId = new Map<string, string[]>();
  for (const entry of visibleFaces) {
    const ids = visibleSurfaceIdsByFaceId.get(entry.face.id) ?? [];
    if (!ids.includes(entry.surfaceId)) ids.push(entry.surfaceId);
    visibleSurfaceIdsByFaceId.set(entry.face.id, ids);
  }
  // Frame topology, not projected overlap, defines which tube is the
  // continuous boundary of which tangent patch.  Store the relationship in
  // both directions so masking and final contour generation use the same
  // contract.
  const continuousFrameAdjacency = new Map<string, Set<string>>();
  const addContinuousFrameAdjacency = (first: string, second: string) => {
    if (first === second) return;
    const firstLinks = continuousFrameAdjacency.get(first) ?? new Set<string>();
    const secondLinks = continuousFrameAdjacency.get(second) ?? new Set<string>();
    firstLinks.add(second);
    secondLinks.add(first);
    continuousFrameAdjacency.set(first, firstLinks);
    continuousFrameAdjacency.set(second, secondLinks);
  };
  for (const entry of frameSurfaceEntries) {
    const triangle = entry.face.frameTriangle!;
    triangle.jointIds.forEach((startJointId, index) => {
      const endJointId = triangle.jointIds[(index + 1) % triangle.jointIds.length];
      const explicitEdgeId = triangle.edgeFaceIds?.[index];
      const edgeFace = explicitEdgeId
        ? faceDefinitions.find((candidate) => candidate.id === explicitEdgeId)
        : faceDefinitions.find((candidate) => {
          const edge = candidate.cameraFacingLimb;
          return Boolean(edge && ((edge.startJointId === startJointId && edge.endJointId === endJointId)
            || (edge.startJointId === endJointId && edge.endJointId === startJointId)));
        });
      if (!edgeFace) return;
      for (const edgeSurfaceId of visibleSurfaceIdsByFaceId.get(edgeFace.id) ?? []) {
        addContinuousFrameAdjacency(entry.surfaceId, edgeSurfaceId);
      }
    });
  }
  const contactDistanceSquared = (first: Point3, second: Point3) => (
    (first.x - second.x) ** 2 + (first.y - second.y) ** 2 + (first.z - second.z) ** 2
  );
  const planeDistance = (plane: { normal: Point3; offset: number }, point: Point3) => (
    plane.normal.x * point.x + plane.normal.y * point.y + plane.normal.z * point.z - plane.offset
  );
  const clipFramePolygon = (
    points: readonly Point3[],
    plane: { normal: Point3; offset: number },
    reference: Point3,
  ) => {
    const referenceDistance = planeDistance(plane, reference);
    if (Math.abs(referenceDistance) <= 1e-8 || points.length < 3) return [...points];
    const keepSign = referenceDistance > 0 ? 1 : -1;
    let output: Point3[] = [];
    let start = points[points.length - 1];
    let startDistance = keepSign * planeDistance(plane, start);
    for (const end of points) {
      const endDistance = keepSign * planeDistance(plane, end);
      const startInside = startDistance >= -1e-8;
      const endInside = endDistance >= -1e-8;
      if (startInside !== endInside) {
        const amount = startDistance / (startDistance - endDistance);
        output.push({
          x: start.x + (end.x - start.x) * amount,
          y: start.y + (end.y - start.y) * amount,
          z: start.z + (end.z - start.z) * amount,
        });
      }
      if (endInside) output.push(end);
      start = end;
      startDistance = endDistance;
    }
    return output;
  };
  for (let firstIndex = 0; firstIndex < frameFaces.length; firstIndex += 1) {
    const firstFace = frameFaces[firstIndex];
    for (let secondIndex = firstIndex + 1; secondIndex < frameFaces.length; secondIndex += 1) {
      const secondFace = frameFaces[secondIndex];
      const sharedJointIds = firstFace.frameTriangle!.jointIds
        .filter((jointId) => secondFace.frameTriangle!.jointIds.includes(jointId));
      if (sharedJointIds.length !== 2) continue;
      const firstSurfaces = frameSurfaceEntries.filter((entry) => entry.face.id === firstFace.id);
      const secondSurfaces = frameSurfaceEntries.filter((entry) => entry.face.id === secondFace.id);
      const tangentPairs = firstSurfaces.flatMap((first) => secondSurfaces.map((second) => ({
        first,
        second,
        distance: sharedJointIds.reduce((sum, jointId) => {
          const firstContact = first.frameContacts?.get(jointId);
          const secondContact = second.frameContacts?.get(jointId);
          return sum + (firstContact && secondContact
            ? contactDistanceSquared(firstContact, secondContact)
            : Number.POSITIVE_INFINITY);
        }, 0),
      }))).sort((first, second) => first.distance - second.distance);
      const connectedTangents = tangentPairs[0];
      if (!connectedTangents || !Number.isFinite(connectedTangents.distance)) continue;
      const firstUniqueJointId = firstFace.frameTriangle!.jointIds.find((jointId) => !sharedJointIds.includes(jointId));
      const secondUniqueJointId = secondFace.frameTriangle!.jointIds.find((jointId) => !sharedJointIds.includes(jointId));
      const firstReference = firstUniqueJointId
        ? connectedTangents.first.frameContacts?.get(firstUniqueJointId) : null;
      const secondReference = secondUniqueJointId
        ? connectedTangents.second.frameContacts?.get(secondUniqueJointId) : null;
      const firstPlane = connectedTangents.first.framePlane;
      const secondPlane = connectedTangents.second.framePlane;
      if (!firstReference || !secondReference || !firstPlane || !secondPlane) continue;
      const firstWorldPoints = connectedTangents.first.frameWorldPoints ?? [];
      const secondWorldPoints = connectedTangents.second.frameWorldPoints ?? [];
      const clippedFirst = clipFramePolygon(firstWorldPoints, secondPlane, firstReference);
      const clippedSecond = clipFramePolygon(secondWorldPoints, firstPlane, secondReference);
      const polygonChanged = (before: readonly Point3[], after: readonly Point3[]) => before.length !== after.length
        || before.some((point, index) => !after[index]
          || Math.hypot(point.x - after[index].x, point.y - after[index].y, point.z - after[index].z) > 1e-7);
      if (clippedFirst.length >= 3 && polygonChanged(firstWorldPoints, clippedFirst)) {
        connectedTangents.first.frameWorldPoints = clippedFirst;
        connectedTangents.first.frameClipped = true;
      }
      if (clippedSecond.length >= 3 && polygonChanged(secondWorldPoints, clippedSecond)) {
        connectedTangents.second.frameWorldPoints = clippedSecond;
        connectedTangents.second.frameClipped = true;
      }
    }
  }
  for (const entry of frameSurfaceEntries) {
    if (!entry.frameWorldPoints) continue;
    entry.points = entry.frameWorldPoints.map((point) => project(point, point.z));
    entry.depths = entry.frameWorldPoints.map((point) => getCameraZ(rig, point, point.z));
  }
  // Tube adjacency is topological, not directional.  A frame edge may be
  // authored in either winding direction, so two edges that both start (or
  // both end) at a vertex are still one joined junction.
  const tubeFacesAtJoint = new Map<string, Set<string>>();
  for (const { face } of visibleFaces) {
    if (!face.cameraFacingLimb) continue;
    for (const jointId of [face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId]) {
      const faceIds = tubeFacesAtJoint.get(jointId) ?? new Set<string>();
      faceIds.add(face.id);
      tubeFacesAtJoint.set(jointId, faceIds);
    }
  }
  const terminalTubeFaceIds = new Set(visibleFaces.flatMap(({ face }) => {
    if (!face.cameraFacingLimb) return [];
    const { endJointId } = face.cameraFacingLimb;
    if ((tubeFacesAtJoint.get(endJointId)?.size ?? 0) > 1) return [];
    const endJoint = rig.joints.find((joint) => joint.id === endJointId);
    const attachedSphereVisible = (rig.artShapes ?? []).some((shape) => shape.kind === "sphere"
      && shapeVisible(shape)
      && (shape.compositeMode ?? "paint") === "paint"
      && showShapeLayer(shape) && isGroupVisible(rig, shape.groupId)
      && shape.vertices[0]?.source === "joint-center" && shape.vertices[0].jointId === endJointId);
    if (!endJoint || attachedSphereVisible
      || (showSphereLayer && endJoint.bodyVisible && isGroupVisible(rig, endJoint.groupId))) return [];
    return [face.id];
  }));
  // Terminal joints that previously relied on a separate end-cap pass still
  // suppress bridge synthesis. Their cap is now emitted by the tube itself.
  const tubeSectionJointIds = new Set(visibleFaces.flatMap(({ face }) =>
    face.cameraFacingLimb && terminalTubeFaceIds.has(face.id)
      ? [face.cameraFacingLimb.endJointId]
      : []));
  const jointProfileGeometry = new Map<string, { points: Point[]; capsule: boolean }>();
  for (const joint of visibleJoints) {
    const profile = joint.surfaceProfileId
      ? rig.surfaceProfiles?.find((candidate) => candidate.id === joint.surfaceProfileId)
      : undefined;
    if (!profile) continue;
    const capsuleCircles = projectedJointCapsuleCircles(joint.id);
    if (capsuleCircles) {
      jointProfileGeometry.set(joint.id, {
        points: getOuterPoints(capsuleCircles.flatMap((circle) => sampleCircle(circle))),
        capsule: true,
      });
      continue;
    }
    const center = getJointWorldTransform(rig, joint.id);
    const surfaceScale = joint.surfaceScale ?? { x: 1, y: 1, z: 1 };
    const flatAxes = new Set(joint.capsuleFlatAxes ?? []);
    const flatLength = (axis: "x" | "y" | "z") => flatAxes.has(axis) ? joint.capsuleFlatLengths?.[axis] ?? 0 : 0;
    const flatShift = (axis: "x" | "y" | "z") => {
      const length = flatLength(axis);
      const rule = joint.capsuleAxisExpansionRules?.[axis];
      if (!rule || rule.mode === "centered") return 0;
      return (rule.fixedSide ?? -1) === -1 ? length / 2 : -length / 2;
    };
    const depth = bodyRadiusOf(joint.id) * profile.depthScale * surfaceScale.z + flatLength("z") / 2;
    const radiansX = (joint.localRotationX ?? 0) * Math.PI / 180;
    const radiansY = (joint.localRotationY ?? 0) * Math.PI / 180;
    const radiansZ = center.rotation * Math.PI / 180;
    const rotateProfilePoint = (vertex: { x: number; y: number }, side: number) => {
      let x = vertex.x * bodyRadiusOf(joint.id) * surfaceScale.x + Math.sign(vertex.x) * flatLength("x") / 2 + flatShift("x");
      let y = vertex.y * bodyRadiusOf(joint.id) * surfaceScale.y + Math.sign(vertex.y) * flatLength("y") / 2 + flatShift("y");
      let z = side * depth + flatShift("z");
      [y, z] = [y * Math.cos(radiansX) - z * Math.sin(radiansX), y * Math.sin(radiansX) + z * Math.cos(radiansX)];
      [x, z] = [x * Math.cos(radiansY) + z * Math.sin(radiansY), -x * Math.sin(radiansY) + z * Math.cos(radiansY)];
      [x, y] = [x * Math.cos(radiansZ) - y * Math.sin(radiansZ), x * Math.sin(radiansZ) + y * Math.cos(radiansZ)];
      return { x: center.x + x, y: center.y + y, z: zOf(joint.id) + z };
    };
    const rings = [-1, 1].map((side) => profile.outline.map((vertex) => rotateProfilePoint(vertex, side)));
    jointProfileGeometry.set(joint.id, {
      points: getOuterPoints(rings.flat().map((point) => project(point, point.z))),
      capsule: false,
    });
  }
  const sphereSurfaces: SphereRenderSurface[] = [
    ...visibleJoints.map((joint): SphereRenderSurface => {
      const circle = projectedJointCircle(joint.id);
      const radius = bodyRadiusOf(joint.id);
      return {
        kind: "sphere",
        id: `joint:${joint.id}`,
        source: "joint",
        sourceId: joint.id,
        endpointId: `joint:${joint.id}`,
        attachedJointId: joint.id,
        center: circle.center,
        projectedRadius: circle.radius,
        centerDepth: renderedDepthOf(joint.id),
        radius,
        groupId: joint.groupId,
        order: joint.renderOrder,
        bounds: {
          minX: circle.center.x - circle.radius,
          minY: circle.center.y - circle.radius,
          maxX: circle.center.x + circle.radius,
          maxY: circle.center.y + circle.radius,
        },
      };
    }),
    ...(rig.artShapes ?? []).flatMap((shape): SphereRenderSurface[] => {
      const vertex = shape.vertices[0];
      if (!shapeVisible(shape) || !showShapeLayer(shape) || shape.kind !== "sphere" || !vertex
        || (shape.compositeMode ?? "paint") !== "paint" || !isGroupVisible(rig, shape.groupId)) return [];
      const { point: center, depth, attachmentDepth, attachmentPoint } = artVertex(shape, vertex);
      if (attachmentDepth !== undefined && attachmentPoint) {
        bodyAttachmentBaseDepths.set(`shape:${shape.id}`, getCameraZ(rig, attachmentPoint, attachmentDepth));
      }
      const radius = shape.radius ?? 1;
      const circle = projectSphereCircle(rig, center, depth, radius);
      return [{
        kind: "sphere",
        id: `shape:${shape.id}`,
        source: "shape",
        sourceId: shape.id,
        // A sphere bound to a joint centre is that joint's rendered endpoint,
        // regardless of the shape or tube name.  The shared endpoint rule
        // below then removes only its internal overlap with connected tubes
        // and preserves every exposed part of the combined silhouette.
        endpointId: vertex.source === "joint-center" ? `joint:${vertex.jointId}` : undefined,
        attachedJointId: vertex.source === "joint-center" ? vertex.jointId : undefined,
        center: circle.center,
        projectedRadius: circle.radius,
        centerDepth: getCameraZ(rig, center, depth),
        radius,
        groupId: shape.groupId,
        order: shape.layerOrder,
        bounds: {
          minX: circle.center.x - circle.radius,
          minY: circle.center.y - circle.radius,
          maxX: circle.center.x + circle.radius,
          maxY: circle.center.y + circle.radius,
        },
      }];
    }),
  ];
  // Registration has exactly three primitive kinds. Capsules are only a
  // geometry-construction convenience; their spheres and tube are submitted
  // independently and no separate capsule registry exists.
  const registeredSurfaces = new Map<string, RenderSurface>();
  const auxiliarySurfaceIds = new Set<string>();
  const initialSphereSurfaces = [...sphereSurfaces];
  sphereSurfaces.length = 0;
  const polygonSurfaces: PolygonRenderSurface[] = [];
  const registerSurface = <Surface extends RenderSurface>(surface: Surface): Surface => {
    const existing = registeredSurfaces.get(surface.id);
    if (existing) {
      if (existing.kind !== surface.kind || JSON.stringify(existing) !== JSON.stringify(surface)) {
        throw new Error(`Render surface registration changed after first submission: ${surface.id}`);
      }
      return existing as Surface;
    }
    registeredSurfaces.set(surface.id, surface);
    if (surface.kind === "sphere") sphereSurfaces.push(surface);
    else if (surface.kind === "tube") limbSurfaces.push(surface as TubeSurface);
    else polygonSurfaces.push(surface);
    return surface;
  };
  const registerAuxiliarySurface = <Surface extends RenderSurface>(surface: Surface): Surface => {
    const existing = registeredSurfaces.get(surface.id);
    if (existing) {
      if (existing.kind !== surface.kind || JSON.stringify(existing) !== JSON.stringify(surface)) {
        throw new Error(`Render surface registration changed after first submission: ${surface.id}`);
      }
      return existing as Surface;
    }
    registeredSurfaces.set(surface.id, surface);
    auxiliarySurfaceIds.add(surface.id);
    return surface;
  };
  const requireRegisteredSurface = (id: string): RenderSurface => {
    const surface = registeredSurfaces.get(id);
    if (!surface) throw new Error(`Render surface was not registered before output: ${id}`);
    return surface;
  };
  initialSphereSurfaces.forEach((surface) => registerSurface(surface));
  const registerPolygonSurface = (surface: PolygonRenderSurface): PolygonRenderSurface => {
    return registerSurface(surface) as PolygonRenderSurface;
  };
  const registeredJointProfileSurfaces = new Map<string, PolygonRenderSurface>();
  for (const joint of visibleJoints) {
    const geometry = jointProfileGeometry.get(joint.id);
    if (!geometry || geometry.points.length < 3) continue;
    const depth = renderedDepthOf(joint.id);
    const surface = registerAuxiliarySurface({
      kind: "polygon",
      id: `joint-profile:${joint.id}`,
      points: geometry.points,
      patches: [{ id: `joint-profile:${joint.id}:patch`, points: geometry.points, depth }],
      bounds: boundsOf(geometry.points),
      jointIds: [joint.id],
      groupId: joint.groupId,
      order: joint.renderOrder,
    }) as PolygonRenderSurface;
    registeredJointProfileSurfaces.set(joint.id, surface);
  }
  const registeredSphereTangentEdges = new Map<string, readonly [Point, Point]>();
  const registeredSphereTangentSurfaces = new Map<string, PolygonRenderSurface>();
  for (const face of faceDefinitions) {
    const tangent = face.sphereTangent;
    if (!tangent) continue;
    const shape = (rig.artShapes ?? []).find((candidate) => candidate.id === tangent.shapeId
      && candidate.kind === "sphere" && shapeVisible(candidate) && showShapeLayer(candidate));
    const vertex = shape?.vertices[0];
    const jaw = rig.joints.find((joint) => joint.id === tangent.jointId);
    if (!shape || !vertex || !jaw) continue;
    const art = artVertex(shape, vertex);
    const skullCircle = projectSphereCircle(rig, art.point, art.depth, shape.radius ?? 1);
    const jawCircle = projectedJointCircle(jaw.id);
    const connection = getProjectedCircleConnectionSurface(
      skullCircle.center,
      jawCircle.center,
      skullCircle.radius,
      jawCircle.radius,
    );
    if (!connection) continue;
    const first: readonly [Point, Point] = [connection[0], connection[1]];
    const second: readonly [Point, Point] = [connection[3], connection[2]];
    const firstX = first[0].x + first[1].x;
    const secondX = second[0].x + second[1].x;
    const edge = tangent.side === "left"
      ? firstX <= secondX ? first : second
      : firstX >= secondX ? first : second;
    registeredSphereTangentEdges.set(face.id, edge);
    if (tangent.fill !== "wedge") continue;
    const points = [edge[0], edge[1], jawCircle.center];
    const depth = (getCameraZ(rig, art.point, art.depth) + renderedDepthOf(jaw.id)) / 2;
    const surface = registerPolygonSurface({
      kind: "polygon",
      id: `face:${face.id}`,
      points,
      patches: [{ id: `face:${face.id}:patch`, points, depth }],
      bounds: boundsOf(points),
      jointIds: [jaw.id],
      groupId: face.groupId,
      order: getFaceOrder(rig, face),
    });
    registeredSphereTangentSurfaces.set(face.id, surface);
  }
  const registeredBridgeSurfaces = new Map<string, {
    surface?: PolygonRenderSurface;
    points: Point[];
    order: number;
    depth: number;
  }>();
  for (const joint of rig.joints) {
    if (joint.isVirtual || joint.bodyVisible
      || tubeSectionJointIds.has(joint.id)
      || !isGroupVisible(rig, joint.groupId)) continue;
    const connected = visibleFaces.filter(({ face }) => face.cameraFacingLimb
      ? face.cameraFacingLimb.startJointId === joint.id || face.cameraFacingLimb.endJointId === joint.id
      : face.vertices.some((vertex) => vertex.jointId === joint.id));
    const points = getOuterPoints(connected.flatMap(({ face, points: facePoints }) => {
      if (face.cameraFacingLimb?.startJointId === joint.id) return [facePoints[0], facePoints[3]];
      if (face.cameraFacingLimb?.endJointId === joint.id) return [facePoints[1], facePoints[2]];
      return face.vertices.flatMap((vertex, index) => vertex.jointId === joint.id ? [facePoints[index]] : []);
    }));
    if (points.length < 2 || !connected.length) continue;
    const order = Math.min(...connected.map(({ face }) => getFaceOrder(rig, face))) - 0.001;
    const depth = renderedDepthOf(joint.id);
    const surface = points.length > 2 ? registerPolygonSurface({
      kind: "polygon",
      id: `bridge:${joint.id}`,
      points,
      patches: [{ id: `bridge:${joint.id}:patch`, points, depth }],
      bounds: boundsOf(points),
      jointIds: [joint.id],
      groupId: joint.groupId,
      order,
    }) : undefined;
    registeredBridgeSurfaces.set(joint.id, { surface, points, order, depth });
  }
  const registeredConnectionSurfaces = new Map<string, PolygonRenderSurface>();
  const registeredConnectionCoverageSurfaces = new Map<string, PolygonRenderSurface>();
  // A centre face is authored from its four sphere contact points. Final 2D
  // composition may additionally need a broad backing surface so unused tube
  // corners cannot expose the canvas. That backing is registered below as a
  // polygon surface; it is never emitted as an untracked SVG exception.
  const connectionCoveragePoints = (surfaceId: string): Point[] => {
    const surface = registeredConnectionSurfaces.get(surfaceId);
    if (!surface) return [];
    const tubePrefix = `${surfaceId.replace(/-surface$/, "")}-tube:`;
    const tubePoints = [...registeredConnectionTubes.values()]
      .filter((tube) => tube.id.startsWith(tubePrefix))
      .flatMap((tube) => tube.points);
    return getOuterPoints([...surface.points, ...tubePoints]);
  };
  const isBodyAttachmentSphere = (surface: SphereRenderSurface) => surface.source === "shape"
    && bodyAttachmentShapeIds.has(surface.sourceId);
  const surfaceOcclusionMaskIds = new Map<string, string>();
  const surfaceOcclusionMaskDefs: string[] = [];
  const connectedSphereOutlineMaskIds = new Map<string, string>();
  const connectedSphereOutlineMaskDefs: string[] = [];
  const lerpPoint = (start: Point, end: Point, amount: number): Point => ({
    x: start.x + (end.x - start.x) * amount,
    y: start.y + (end.y - start.y) * amount,
  });
  const connectedSphereShapes = (jointIds: readonly string[]) => sphereSurfaces.filter((surface) =>
    surface.source === "shape" && surface.attachedJointId && jointIds.includes(surface.attachedJointId));
  // Mask-disabled editing is a source-geometry mode. Do not merely remove
  // mask attributes after building them: skip every sampled occlusion pass so
  // posing remains cheap, then rebuild the masks once when the toggle returns.
  for (const { face, points } of (masksEnabled ? visibleFaces : [])) {
    if (!face.cameraFacingLimb || points.length !== 4) continue;
    const { startJointId, endJointId } = face.cameraFacingLimb;
    const connectedSpheres = connectedSphereShapes([startJointId, endJointId]);
    if (!connectedSpheres.length) continue;
    const outlineMaskId = `connected-sphere-outline-mask-${face.id}`;
    connectedSphereOutlineMaskIds.set(face.id, outlineMaskId);
    connectedSphereOutlineMaskDefs.push(`<mask id="${escapeXml(outlineMaskId)}" data-connected-sphere-outline-face-id="${escapeXml(face.id)}" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4600" height="4780" mask-type="luminance">
      <rect x="-2000" y="-2000" width="4600" height="4780" fill="#fff" />
      ${connectedSpheres.map((surface) => `<circle cx="${surface.center.x}" cy="${surface.center.y}" r="${surface.projectedRadius}" fill="#000" />`).join("")}
    </mask>`);
    const startDepth = renderedDepthOf(startJointId);
    const endDepth = renderedDepthOf(endJointId);
    const startRadius = bodyRadiusOf(startJointId);
    const endRadius = bodyRadiusOf(endJointId);
    const slices: Array<{ left: Point; right: Point } | null> = [];
    const longitudinalSteps = 36;
    const crossSteps = 28;
    const isSphereInFront = (point: Point, t: number, cross: number) => {
      const tubeRadius = startRadius + (endRadius - startRadius) * t;
      const radial = Math.abs(cross * 2 - 1);
      const tubeDepth = startDepth + (endDepth - startDepth) * t
        + tubeRadius * Math.sqrt(Math.max(0, 1 - radial * radial));
      return connectedSpheres.some((surface) => (surfaceDepthAt(surface, point) ?? Number.NEGATIVE_INFINITY)
        > tubeDepth + 1e-5);
    };
    for (let step = 0; step <= longitudinalSteps; step += 1) {
      const t = step / longitudinalSteps;
      const edgeA = lerpPoint(points[0], points[1], t);
      const edgeB = lerpPoint(points[3], points[2], t);
      const samples = Array.from({ length: crossSteps + 1 }, (_, index) => {
        const cross = index / crossSteps;
        const point = lerpPoint(edgeA, edgeB, cross);
        return { cross, point, hidden: isSphereInFront(point, t, cross) };
      });
      const hiddenIndexes = samples.flatMap((sample, index) => sample.hidden ? [index] : []);
      if (!hiddenIndexes.length) {
        slices.push(null);
        continue;
      }
      const refineBoundary = (outside: number, inside: number) => {
        let outsideCross = samples[outside]?.cross ?? samples[inside].cross;
        let insideCross = samples[inside].cross;
        for (let iteration = 0; iteration < 8; iteration += 1) {
          const middle = (outsideCross + insideCross) / 2;
          const point = lerpPoint(edgeA, edgeB, middle);
          if (isSphereInFront(point, t, middle)) insideCross = middle;
          else outsideCross = middle;
        }
        return lerpPoint(edgeA, edgeB, insideCross);
      };
      const first = hiddenIndexes[0];
      const last = hiddenIndexes[hiddenIndexes.length - 1];
      const left = first === 0 ? samples[first].point : refineBoundary(first - 1, first);
      const right = last === crossSteps ? samples[last].point : refineBoundary(last + 1, last);
      slices.push({ left, right });
    }
    const polygons: Point[][] = [];
    let segment: Array<{ left: Point; right: Point }> = [];
    for (const slice of [...slices, null]) {
      if (slice) {
        segment.push(slice);
        continue;
      }
      if (segment.length >= 2) polygons.push([
        ...segment.map(({ left }) => left),
        ...segment.map(({ right }) => right).reverse(),
      ]);
      segment = [];
    }
    if (!polygons.length) continue;
    // Do not apply this legacy camera-facing limb mask to the fill.  It is
    // computed from a face-local surrogate tube and can extend beyond the
    // registered art sphere, leaving a transparent wedge below the head.
    // The registered sphere/tube draw order and their common masks remain the
    // only fill-visibility path; this pass still supplies the intersection
    // and outline data calculated above.
  }
  type TubeSurface = TubeRenderSurface & {
    /** Render-stack data is deliberately independent from a legacy Face. */
    label: string;
    /** Present only for a structural peer capsule submitted to this pass. */
    peerGroupId?: string;
    sourceFaceId?: string;
  };
  type RegisteredCapsuleSurfaceSet = CapsuleSurfaceSet<TubeSurface>;
  type CompleteCapsuleSurfaceSet = RegisteredCapsuleSurfaceSet & {
    startSphere: SphereRenderSurface;
    endSphere: SphereRenderSurface;
  };
  const limbSurfaces: TubeSurface[] = [];
  const registeredCapsuleSurfaceSets = new Map<string, RegisteredCapsuleSurfaceSet>();
  const registerCapsuleSurfaceSet = <Set extends RegisteredCapsuleSurfaceSet>(surfaceSet: Set): Set => {
    if (registeredCapsuleSurfaceSets.has(surfaceSet.id)) {
      throw new Error(`Capsule surface set was registered twice: ${surfaceSet.id}`);
    }
    const startSphere = surfaceSet.startSphere
      ? registerSurface(surfaceSet.startSphere) as SphereRenderSurface : undefined;
    const endSphere = surfaceSet.endSphere
      ? registerSurface(surfaceSet.endSphere) as SphereRenderSurface : undefined;
    const tube = surfaceSet.tubeVisible
      ? registerSurface(surfaceSet.tube) as TubeSurface : surfaceSet.tube;
    const registered = { ...surfaceSet, startSphere, tube, endSphere } as Set;
    registeredCapsuleSurfaceSets.set(surfaceSet.id, registered);
    return registered;
  };
  const sphereAtEndpoint = (endpointId: string) => sphereSurfaces.find((surface) =>
    surface.endpointId === endpointId);
  const registerDerivedCapsuleSurfaceSet = (
    id: string,
    start: Point3,
    end: Point3,
    geometry: ProjectedTubeGeometry,
    radius: number,
    groupId: string | undefined,
    order: number,
    tubeVisible = true,
  ): CompleteCapsuleSurfaceSet => {
    const startCircle = projectSphereCircle(rig, start, start.z, radius);
    const endCircle = projectSphereCircle(rig, end, end.z, radius);
    const sphere = (endpoint: "start" | "end", circle: ProjectedCircle, centerDepth: number): SphereRenderSurface => ({
      kind: "sphere",
      id: `derived-capsule:${id}:sphere:${endpoint}`,
      source: "capsule",
      sourceId: id,
      endpointId: `capsule:${id}:${endpoint}`,
      center: circle.center,
      projectedRadius: circle.radius,
      centerDepth,
      radius,
      groupId,
      order: order + .001,
      bounds: {
        minX: circle.center.x - circle.radius,
        minY: circle.center.y - circle.radius,
        maxX: circle.center.x + circle.radius,
        maxY: circle.center.y + circle.radius,
      },
    });
    const surfaces: CompleteCapsuleSurfaceSet = {
      id,
      sourceKind: "derived",
      startEndpointId: `capsule:${id}:start`,
      startSphere: sphere("start", startCircle, geometry.startCenterDepth),
      tube: {
        kind: "tube",
        id: `derived-capsule:${id}:tube`,
        points: geometry.side,
        startDepth: geometry.startCenterDepth,
        endDepth: geometry.endCenterDepth,
        startRadius: radius,
        endRadius: radius,
        bounds: boundsOf([...geometry.startSection, ...geometry.side, ...geometry.endSection]),
        jointIds: [`${id}:start`, `${id}:end`],
        endpointIds: [`capsule:${id}:start`, `capsule:${id}:end`],
        startCap: {
          center: geometry.startCenter, centerDepth: geometry.startCenterDepth,
          points: geometry.startSection, depths: geometry.startSectionDepths,
          bounds: boundsOf(geometry.startSection),
        },
        endCap: {
          center: geometry.endCenter, centerDepth: geometry.endCenterDepth,
          points: geometry.endSection, depths: geometry.endSectionDepths,
          bounds: boundsOf(geometry.endSection),
        },
        groupId,
        order,
        label: `derived-capsule:${id}:tube`,
      },
      tubeVisible,
      endEndpointId: `capsule:${id}:end`,
      endSphere: sphere("end", endCircle, geometry.endCenterDepth),
    };
    return registerCapsuleSurfaceSet(surfaces) as CompleteCapsuleSurfaceSet;
  };
  const requireRegisteredCapsuleSurfaceSet = (id: string): CompleteCapsuleSurfaceSet => {
    const surfaceSet = registeredCapsuleSurfaceSets.get(id);
    if (!surfaceSet?.startSphere || !surfaceSet.endSphere) {
      throw new Error(`Complete capsule surface set was not registered before output: ${id}`);
    }
    return surfaceSet as CompleteCapsuleSurfaceSet;
  };
  const registerJointCapsuleSurfaceSet = (options: {
    id: string;
    sourceKind: "face" | "peer-group";
    surfaceId: string;
    label: string;
    startJointId: string;
    endJointId: string;
    geometry: ProjectedTubeGeometry;
    groupId?: string;
    order: number;
    peerGroupId?: string;
    sourceFaceId?: string;
  }): RegisteredCapsuleSurfaceSet => {
    const startEndpointId = `joint:${options.startJointId}`;
    const endEndpointId = `joint:${options.endJointId}`;
    const tube: TubeSurface = {
      kind: "tube",
      id: options.surfaceId,
      label: options.label,
      points: options.geometry.side,
      jointIds: [options.startJointId, options.endJointId],
      endpointIds: [startEndpointId, endEndpointId],
      groupId: options.groupId,
      order: options.order,
      startDepth: options.geometry.startCenterDepth,
      endDepth: options.geometry.endCenterDepth,
      // Keep the endpoint sphere radii in the depth/occlusion contract. The
      // projected tube itself uses geometry's smaller tangent rings.
      startRadius: bodyRadiusOf(options.startJointId),
      endRadius: bodyRadiusOf(options.endJointId),
      bounds: boundsOf([
        ...options.geometry.startSection,
        ...options.geometry.side,
        ...options.geometry.endSection,
      ]),
      startCap: {
        center: options.geometry.startCenter,
        centerDepth: options.geometry.startCenterDepth,
        points: options.geometry.startSection,
        depths: options.geometry.startSectionDepths,
        bounds: boundsOf(options.geometry.startSection),
      },
      endCap: {
        center: options.geometry.endCenter,
        centerDepth: options.geometry.endCenterDepth,
        points: options.geometry.endSection,
        depths: options.geometry.endSectionDepths,
        bounds: boundsOf(options.geometry.endSection),
      },
      ...(options.peerGroupId ? { peerGroupId: options.peerGroupId } : {}),
      ...(options.sourceFaceId ? { sourceFaceId: options.sourceFaceId } : {}),
    };
    return registerCapsuleSurfaceSet({
      id: options.id,
      sourceKind: options.sourceKind,
      startEndpointId,
      startSphere: sphereAtEndpoint(startEndpointId),
      tube,
      tubeVisible: true,
      endEndpointId,
      endSphere: sphereAtEndpoint(endEndpointId),
    });
  };
  for (const { face, points } of visibleFaces) {
    if (!face.cameraFacingLimb || points.length !== 4) continue;
    const jointIds: [string, string] = [face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId];
    const geometry = tubeGeometries.get(face.id);
    if (!geometry) continue;
    registerJointCapsuleSurfaceSet({
      id: `face:${face.id}`,
      sourceKind: "face",
      surfaceId: `face:${face.id}`,
      label: face.id,
      startJointId: jointIds[0],
      endJointId: jointIds[1],
      geometry,
      groupId: face.groupId,
      order: getFaceOrder(rig, face),
      sourceFaceId: face.id,
    });
  }
  for (const shape of rig.artShapes ?? []) {
    if (!shapeVisible(shape) || !showShapeLayer(shape) || shape.kind === "sphere" || !isGroupVisible(rig, shape.groupId)) continue;
    const resolved = shape.vertices.map((vertex) => artVertex(shape, vertex));
    const points = resolved.map(({ point, depth }) => project(point, depth));
    if (shape.kind === "line" && points.length >= 2) {
      const [start, end] = points;
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      if (length < 1e-9) continue;
      const halfWidth = (shape.strokeWidth ?? 1) / 2;
      const normal = { x: -(end.y - start.y) / length * halfWidth, y: (end.x - start.x) / length * halfWidth };
      const side: [Point, Point, Point, Point] = [
        { x: start.x + normal.x, y: start.y + normal.y },
        { x: end.x + normal.x, y: end.y + normal.y },
        { x: end.x - normal.x, y: end.y - normal.y },
        { x: start.x - normal.x, y: start.y - normal.y },
      ];
      const startCapPoints = sampleCircle({ center: start, radius: halfWidth });
      const endCapPoints = sampleCircle({ center: end, radius: halfWidth });
      const startDepth = getCameraZ(rig, resolved[0].point, resolved[0].depth);
      const endDepth = getCameraZ(rig, resolved[1].point, resolved[1].depth);
      registerSurface({
        kind: "tube", id: `shape:${shape.id}`, label: `shape:${shape.id}`,
        points: side, jointIds: [`shape:${shape.id}:start`, `shape:${shape.id}:end`],
        groupId: shape.groupId, order: shape.layerOrder,
        startDepth, endDepth,
        startRadius: halfWidth, endRadius: halfWidth,
        bounds: boundsOf([...startCapPoints, ...side, ...endCapPoints]),
        startCap: {
          center: start, centerDepth: startDepth, points: startCapPoints,
          depths: startCapPoints.map(() => startDepth), bounds: boundsOf(startCapPoints),
        },
        endCap: {
          center: end, centerDepth: endDepth, points: endCapPoints,
          depths: endCapPoints.map(() => endDepth), bounds: boundsOf(endCapPoints),
        },
      } as TubeSurface);
      continue;
    }
    const circleRadii = shape.kind === "circle" ? { x: shape.radiusX ?? 1, y: shape.radiusY ?? 1 } : null;
    const facePoints = circleRadii && points[0]
      ? Array.from({ length: 32 }, (_, index) => {
        const angle = Math.PI * 2 * index / 32;
        return { x: points[0].x + Math.cos(angle) * circleRadii.x, y: points[0].y + Math.sin(angle) * circleRadii.y };
      })
      : points;
    if (facePoints.length < 3) continue;
    const depths = resolved.map(({ point, depth }) => getCameraZ(rig, point, depth));
    const depth = depths.reduce((sum, value) => sum + value, 0) / depths.length;
    registerPolygonSurface({
      kind: "polygon", id: `shape:${shape.id}`, points: facePoints,
      patches: [{ id: `shape:${shape.id}:patch`, points: facePoints, depth }],
      bounds: boundsOf(facePoints), jointIds: [], groupId: shape.groupId, order: shape.layerOrder,
    });
  }
  for (const { face, surfaceId, points, depths } of visibleFaces) {
    if (face.cameraFacingLimb || points.length < 3) continue;
    const jointIds = face.frameTriangle?.jointIds ?? [...new Set(face.vertices.map((vertex) => vertex.jointId))];
    const depth = depths?.length
      ? depths.reduce((sum, value) => sum + value, 0) / depths.length
      : jointIds.reduce((sum, jointId) => sum + renderedDepthOf(jointId), 0) / Math.max(1, jointIds.length);
    registerPolygonSurface({
      kind: "polygon",
      id: surfaceId,
      points,
      patches: [{ id: `${surfaceId}:patch`, points, depth, ...(depths ? { depths } : {}) }],
      bounds: boundsOf(points),
      jointIds,
      groupId: face.groupId,
      order: getFaceOrder(rig, face),
    });
  }
  const registeredConnectionTubes = new Map<string, TubeSurface>();
  const registerConnectionTube = (
    id: string,
    start: Point3,
    end: Point3,
    startRadius: number,
    endRadius: number,
    groupId: string | undefined,
    order: number,
    endpointIds: [string, string],
  ): TubeSurface | null => {
    if (!showTubeLayer || !generatedSurfaceVisible(id)) return null;
    const existing = registeredConnectionTubes.get(id);
    if (existing) return existing;
    const geometry = getProjectedTubeGeometry(rig, start, end, startRadius, endRadius);
    if (!geometry) return null;
    const surface: TubeSurface = {
      kind: "tube", id, label: id,
      points: geometry.side,
      jointIds: [`${id}:start`, `${id}:end`],
      endpointIds,
      groupId, order,
      startDepth: geometry.startCenterDepth, endDepth: geometry.endCenterDepth,
      startRadius, endRadius,
      bounds: boundsOf([...geometry.startSection, ...geometry.side, ...geometry.endSection]),
      startCap: {
        center: geometry.startCenter, centerDepth: geometry.startCenterDepth,
        points: geometry.startSection, depths: geometry.startSectionDepths,
        bounds: boundsOf(geometry.startSection),
      },
      endCap: {
        center: geometry.endCenter, centerDepth: geometry.endCenterDepth,
        points: geometry.endSection, depths: geometry.endSectionDepths,
        bounds: boundsOf(geometry.endSection),
      },
    };
    const registered = registerSurface(surface) as TubeSurface;
    registeredConnectionTubes.set(id, registered);
    return registered;
  };
  // Virtual peer bands use the same capsule-set registration as ordinary
  // limb capsules. Their member spheres are shared joint surfaces rather than
  // synthetic endpoints, but the registered set and tube path are identical.
  if (showTubeLayer) {
    for (const group of rig.peerGroups) {
      if (!group.virtualCapsule || group.tubeVisible === false || !generatedSurfaceVisible(`peer-capsule:${group.id}`)
        || (group.relationship === "parent-child" && group.virtualCapsuleDisplay === "joints")
        || group.jointIds.length !== 2) continue;
      const [startJointId, endJointId] = group.jointIds;
      const startJoint = rig.joints.find((joint) => joint.id === startJointId);
      const endJoint = rig.joints.find((joint) => joint.id === endJointId);
      if (!startJoint || !endJoint) continue;
      const sourceFace = rig.faces.find((face) => face.id === (group.sourceFaceId ?? group.id));
      if (sourceFace && !faceVisible(sourceFace)) continue;
      const groupId = sourceFace?.groupId
        ?? (startJoint.groupId === endJoint.groupId ? startJoint.groupId : undefined);
      if (!isGroupVisible(rig, groupId)) continue;
      const geometry = projectedJointTubeGeometry(startJointId, endJointId);
      if (!geometry) continue;
      registerJointCapsuleSurfaceSet({
        id: `peer-capsule:${group.id}`,
        sourceKind: "peer-group",
        surfaceId: `peer-capsule:${group.id}`,
        label: `peer-capsule:${group.id}`,
        startJointId,
        endJointId,
        geometry,
        groupId,
        order: sourceFace ? getFaceOrder(rig, sourceFace) : 20,
        peerGroupId: group.id,
        sourceFaceId: sourceFace?.id,
      });
    }
  }
  // Submit torso-attached capsules before the shared occlusion pass. Their
  // SVG is still emitted by the torso pass below, but its depth masks now see
  // the same three surfaces as any other capsule.
  if (showStructuralLayers) {
    const torsoFace = rig.faces.find((face) => face.proceduralSurface === "torso");
    const connection = torsoFace?.proceduralConnection;
    if (torsoFace && connection?.start.type === "peer-group" && connection.end.type === "joint"
      && isGroupVisible(rig, torsoFace.groupId)) {
      const startSection = connection.start;
      const endSection = connection.end;
      const shoulderGroup = rig.peerGroups.find((group) => group.id === startSection.peerGroupId);
      const waist = rig.joints.find((joint) => joint.id === endSection.jointId);
      const left = shoulderGroup ? rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[0]) : undefined;
      const right = shoulderGroup ? rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[1]) : undefined;
      if (shoulderGroup && waist && left && right) {
        const leftCenter = getJointWorldTransform(rig, left.id);
        const rightCenter = getJointWorldTransform(rig, right.id);
        const waistCenter = getJointWorldTransform(rig, waist.id);
        const shoulderMidpoint = {
          x: (leftCenter.x + rightCenter.x) / 2,
          y: (leftCenter.y + rightCenter.y) / 2,
          z: (left.z + right.z) / 2,
        };
        const normalize = (value: Point3, fallback: Point3): Point3 => {
          const length = Math.hypot(value.x, value.y, value.z);
          return length > 1e-9 ? { x: value.x / length, y: value.y / length, z: value.z / length } : fallback;
        };
        const axis = normalize({ x: rightCenter.x - leftCenter.x, y: rightCenter.y - leftCenter.y, z: right.z - left.z }, { x: 1, y: 0, z: 0 });
        const torsoAxis = normalize({ x: waistCenter.x - shoulderMidpoint.x, y: waistCenter.y - shoulderMidpoint.y, z: waist.z - shoulderMidpoint.z }, { x: 0, y: 1, z: 0 });
        const depthAxis = normalize({
          x: axis.y * torsoAxis.z - axis.z * torsoAxis.y,
          y: axis.z * torsoAxis.x - axis.x * torsoAxis.z,
          z: axis.x * torsoAxis.y - axis.y * torsoAxis.x,
        }, { x: 0, y: 0, z: 1 });
        const centers = new Map<string, Point3>();
        for (const section of shoulderGroup.derivedCapsules ?? []) {
          const parentCenter = section.parentSectionId ? centers.get(section.parentSectionId) : shoulderMidpoint;
          if (!parentCenter) continue;
          const center = {
            x: parentCenter.x + axis.x * section.offset.x + torsoAxis.x * section.offset.y + depthAxis.x * section.offset.z,
            y: parentCenter.y + axis.y * section.offset.x + torsoAxis.y * section.offset.y + depthAxis.y * section.offset.z,
            z: parentCenter.z + axis.z * section.offset.x + torsoAxis.z * section.offset.y + depthAxis.z * section.offset.z,
          };
          centers.set(section.id, center);
          if (section.visible === false && section.id !== "chest-band") continue;
          const start = { x: center.x - axis.x * section.negativeDistance, y: center.y - axis.y * section.negativeDistance, z: center.z - axis.z * section.negativeDistance };
          const end = { x: center.x + axis.x * section.positiveDistance, y: center.y + axis.y * section.positiveDistance, z: center.z + axis.z * section.positiveDistance };
          const geometry = getProjectedTubeGeometry(rig, start, end, section.radius, section.radius);
          if (!geometry) continue;
          if (section.visible !== false) {
            registerDerivedCapsuleSurfaceSet(section.id, start, end, geometry, section.radius, torsoFace.groupId,
              getFaceOrder(rig, torsoFace) + .03, section.tubeVisible !== false);
          }
          if (section.id === "chest-band") {
            const shoulderPoints: [Point3, Point3] = [
              { x: leftCenter.x, y: leftCenter.y, z: left.z },
              { x: rightCenter.x, y: rightCenter.y, z: right.z },
            ];
            const chestPoints: [Point3, Point3] = [start, end];
            shoulderPoints.forEach((shoulderPoint, index) => {
              registerConnectionTube(
                `shoulder-chest-tube:${index}`, shoulderPoint, chestPoints[index],
                bodyRadiusOf(index === 0 ? left.id : right.id), section.radius,
                torsoFace.groupId, getFaceOrder(rig, torsoFace) + .01,
                [`joint:${index === 0 ? left.id : right.id}`, `capsule:${section.id}:${index === 0 ? "start" : "end"}`],
              );
            });
            // The shoulder capsule, chest capsule, and their two side tubes
            // bound one closed upper-torso surface. Submit that centre patch
            // independently so it can join the common polygon pipeline.
            const shoulderCircles = shoulderPoints.map((point, index) =>
              projectSphereCircle(rig, point, point.z, bodyRadiusOf(index === 0 ? left.id : right.id)));
            const chestCircles = chestPoints.map((point) => projectSphereCircle(rig, point, point.z, section.radius));
            const fallbackPoints = faceContactPoints([
              shoulderCircles[0], shoulderCircles[1], chestCircles[1], chestCircles[0],
            ]);
            const depth = (renderedDepthOf(left.id) + renderedDepthOf(right.id)
              + geometry.startCenterDepth + geometry.endCenterDepth) / 4;
            const fallbackPatches = frontConnectionPatches("shoulder-chest-center", fallbackPoints, [
              { circle: shoulderCircles[0], centerDepth: renderedDepthOf(left.id), radius: bodyRadiusOf(left.id) },
              { circle: shoulderCircles[1], centerDepth: renderedDepthOf(right.id), radius: bodyRadiusOf(right.id) },
              { circle: chestCircles[1], centerDepth: geometry.endCenterDepth, radius: section.radius },
              { circle: chestCircles[0], centerDepth: geometry.startCenterDepth, radius: section.radius },
            ]);
            const shoulderAxis = normalizedAxis(shoulderPoints[0], shoulderPoints[1]);
            const sideAxes = shoulderPoints.map((point, index) => normalizedAxis(point, chestPoints[index]));
            const shoulderChestFront = connectionFrontAxis(
              shoulderAxis,
              midpoint3(shoulderPoints[0], shoulderPoints[1]),
              midpoint3(chestPoints[0], chestPoints[1]),
            );
            const sectionGeometry = sectionConnectionGeometry("shoulder-chest-center", [
              tubeSectionContact(shoulderPoints[0], bodyRadiusOf(left.id), shoulderAxis, sideAxes[0], shoulderChestFront),
              tubeSectionContact(shoulderPoints[1], bodyRadiusOf(right.id), shoulderAxis, sideAxes[1], shoulderChestFront),
              tubeSectionContact(chestPoints[1], section.radius, geometry.axis, sideAxes[1], shoulderChestFront),
              tubeSectionContact(chestPoints[0], section.radius, geometry.axis, sideAxes[0], shoulderChestFront),
            ]);
            const surface: PolygonRenderSurface = {
              kind: "polygon", id: "shoulder-chest-surface",
              ...(sectionGeometry ?? {
                points: fallbackPoints,
                patches: fallbackPatches.length
                  ? fallbackPatches : [{ id: "shoulder-chest-center", points: fallbackPoints, depth }],
                bounds: boundsOf(fallbackPoints),
              }),
              jointIds: [left.id, right.id],
              // Paint the centre before the side tubes so their outlines
              // remain the visible boundary of the closed connection.
              groupId: torsoFace.groupId, order: getFaceOrder(rig, torsoFace) + .009,
            };
            if (screenFaceVisible(torsoFace)) {
              const registered = registerPolygonSurface(surface);
              registeredConnectionSurfaces.set(registered.id, registered);
            }

            // The chest capsule and the waist's two capsule spheres form the
            // next closed torso section. Register both side tubes and its
            // centre surface before constructing the common depth masks.
            const waistSpheres = jointCapsuleSpheres(waist.id);
            if (waistSpheres) {
              const waistPoints: [Point3, Point3] = [waistSpheres[0].center, waistSpheres[1].center];
              chestPoints.forEach((chestPoint, index) => {
                registerConnectionTube(
                  `chest-waist-tube:${index}`, chestPoint, waistPoints[index],
                  section.radius, waistSpheres[index].radius,
                  torsoFace.groupId, getFaceOrder(rig, torsoFace) + .02,
                  [`capsule:${section.id}:${index === 0 ? "start" : "end"}`, `joint:${waist.id}`],
                );
              });
              const waistCircles = waistPoints.map((point, index) =>
                projectSphereCircle(rig, point, point.z, waistSpheres[index].radius));
              const fallbackWaistPoints = faceContactPoints([
                chestCircles[0], chestCircles[1], waistCircles[1], waistCircles[0],
              ]);
              const waistDepth = (geometry.startCenterDepth + geometry.endCenterDepth
                + getCameraZ(rig, waistPoints[0], waistPoints[0].z)
                + getCameraZ(rig, waistPoints[1], waistPoints[1].z)) / 4;
              const fallbackWaistPatches = frontConnectionPatches("chest-waist-center", fallbackWaistPoints, [
                { circle: chestCircles[0], centerDepth: geometry.startCenterDepth, radius: section.radius },
                { circle: chestCircles[1], centerDepth: geometry.endCenterDepth, radius: section.radius },
                {
                  circle: waistCircles[1],
                  centerDepth: getCameraZ(rig, waistPoints[1], waistPoints[1].z),
                  radius: waistSpheres[1].radius,
                },
                {
                  circle: waistCircles[0],
                  centerDepth: getCameraZ(rig, waistPoints[0], waistPoints[0].z),
                  radius: waistSpheres[0].radius,
                },
              ]);
              const waistAxis = normalizedAxis(waistPoints[0], waistPoints[1]);
              const waistSideAxes = chestPoints.map((point, index) => normalizedAxis(point, waistPoints[index]));
              const chestWaistFront = connectionFrontAxis(
                geometry.axis,
                midpoint3(chestPoints[0], chestPoints[1]),
                midpoint3(waistPoints[0], waistPoints[1]),
              );
              const waistConnectionGeometry = sectionConnectionGeometry("chest-waist-center", [
                tubeSectionContact(chestPoints[0], section.radius, geometry.axis, waistSideAxes[0], chestWaistFront),
                tubeSectionContact(chestPoints[1], section.radius, geometry.axis, waistSideAxes[1], chestWaistFront),
                tubeSectionContact(waistPoints[1], waistSpheres[1].radius, waistAxis, waistSideAxes[1], chestWaistFront),
                tubeSectionContact(waistPoints[0], waistSpheres[0].radius, waistAxis, waistSideAxes[0], chestWaistFront),
              ]);
              const waistSurface: PolygonRenderSurface = {
                kind: "polygon", id: "chest-waist-surface",
                ...(waistConnectionGeometry ?? {
                  points: fallbackWaistPoints,
                  patches: fallbackWaistPatches.length
                    ? fallbackWaistPatches
                    : [{ id: "chest-waist-center", points: fallbackWaistPoints, depth: waistDepth }],
                  bounds: boundsOf(fallbackWaistPoints),
                }),
                jointIds: [waist.id],
                groupId: torsoFace.groupId, order: getFaceOrder(rig, torsoFace) + .019,
              };
              if (screenFaceVisible(torsoFace)) {
                const registered = registerPolygonSurface(waistSurface);
                registeredConnectionSurfaces.set(registered.id, registered);
              }
            }
          }
        }
      }
    }
  }
  // Waist-to-hip is the same topology as the torso sections above: two
  // paired capsules, two side tubes, and one closed centre surface. Submit
  // it before shared masking instead of leaving it as a direct SVG exception.
  if (showStructuralLayers) {
    const face = rig.faces.find((candidate) => candidate.proceduralSurface === "waist-hip");
    const connection = face?.proceduralConnection;
    if (face && connection?.start.type === "joint" && connection.end.type === "peer-group"
      && isGroupVisible(rig, face.groupId)) {
      const waistJointId = connection.start.jointId;
      const hipPeerGroupId = connection.end.peerGroupId;
      const waist = rig.joints.find((joint) => joint.id === waistJointId);
      const hipGroup = rig.peerGroups.find((group) => group.id === hipPeerGroupId
        && group.virtualCapsule && group.jointIds.length === 2);
      const firstHip = hipGroup ? rig.joints.find((joint) => joint.id === hipGroup.jointIds[0]) : undefined;
      const secondHip = hipGroup ? rig.joints.find((joint) => joint.id === hipGroup.jointIds[1]) : undefined;
      const waistSpheres = waist ? jointCapsuleSpheres(waist.id) : null;
      if (waist && firstHip && secondHip && waistSpheres) {
        const hipPoints: [Point3, Point3] = [
          { ...getJointWorldTransform(rig, firstHip.id), z: firstHip.z },
          { ...getJointWorldTransform(rig, secondHip.id), z: secondHip.z },
        ];
        const waistPoints: [Point3, Point3] = [waistSpheres[0].center, waistSpheres[1].center];
        waistPoints.forEach((waistPoint, index) => {
          registerConnectionTube(
            `waist-hip-tube:${index}`, waistPoint, hipPoints[index],
            waistSpheres[index].radius, bodyRadiusOf(index === 0 ? firstHip.id : secondHip.id),
            face.groupId, getFaceOrder(rig, face) + .01,
            [`joint:${waist.id}`, `joint:${index === 0 ? firstHip.id : secondHip.id}`],
          );
        });
        const waistCircles = waistPoints.map((point, index) =>
          projectSphereCircle(rig, point, point.z, waistSpheres[index].radius));
        const hipCircles = hipPoints.map((point, index) =>
          projectSphereCircle(rig, point, point.z, bodyRadiusOf(index === 0 ? firstHip.id : secondHip.id)));
        const fallbackPoints = faceContactPoints([
          waistCircles[0], waistCircles[1], hipCircles[1], hipCircles[0],
        ]);
        const depth = [...waistPoints, ...hipPoints].reduce((sum, point) =>
          sum + getCameraZ(rig, point, point.z), 0) / 4;
        const fallbackPatches = frontConnectionPatches("waist-hip-center", fallbackPoints, [
          {
            circle: waistCircles[0],
            centerDepth: getCameraZ(rig, waistPoints[0], waistPoints[0].z),
            radius: waistSpheres[0].radius,
          },
          {
            circle: waistCircles[1],
            centerDepth: getCameraZ(rig, waistPoints[1], waistPoints[1].z),
            radius: waistSpheres[1].radius,
          },
          {
            circle: hipCircles[1],
            centerDepth: getCameraZ(rig, hipPoints[1], hipPoints[1].z),
            radius: bodyRadiusOf(secondHip.id),
          },
          {
            circle: hipCircles[0],
            centerDepth: getCameraZ(rig, hipPoints[0], hipPoints[0].z),
            radius: bodyRadiusOf(firstHip.id),
          },
        ]);
        const waistAxis = normalizedAxis(waistPoints[0], waistPoints[1]);
        const hipAxis = normalizedAxis(hipPoints[0], hipPoints[1]);
        const sideAxes = waistPoints.map((point, index) => normalizedAxis(point, hipPoints[index]));
        const waistHipFront = connectionFrontAxis(
          waistAxis,
          midpoint3(waistPoints[0], waistPoints[1]),
          midpoint3(hipPoints[0], hipPoints[1]),
        );
        const sectionGeometry = sectionConnectionGeometry("waist-hip-center", [
          tubeSectionContact(waistPoints[0], waistSpheres[0].radius, waistAxis, sideAxes[0], waistHipFront),
          tubeSectionContact(waistPoints[1], waistSpheres[1].radius, waistAxis, sideAxes[1], waistHipFront),
          tubeSectionContact(hipPoints[1], bodyRadiusOf(secondHip.id), hipAxis, sideAxes[1], waistHipFront),
          tubeSectionContact(hipPoints[0], bodyRadiusOf(firstHip.id), hipAxis, sideAxes[0], waistHipFront),
        ]);
        const surface: PolygonRenderSurface = {
          kind: "polygon", id: "waist-hip-surface",
          ...(sectionGeometry ?? {
            points: fallbackPoints,
            patches: fallbackPatches.length
              ? fallbackPatches : [{ id: "waist-hip-center", points: fallbackPoints, depth }],
            bounds: boundsOf(fallbackPoints),
          }),
          jointIds: [waist.id, firstHip.id, secondHip.id],
          groupId: face.groupId, order: getFaceOrder(rig, face) + .009,
        };
        if (screenFaceVisible(face)) {
          const registered = registerPolygonSurface(surface);
          registeredConnectionSurfaces.set(registered.id, registered);
        }
      }
    }
  }
  // The procedural torso is emitted later with its visual controls, but its
  // actual surface must exist before shared mask construction.  Register the
  // same six-point, depth-varying sheet here so ordering is based on complete
  // geometry rather than on whichever SVG fragment happens to be emitted
  // first.
  if (showStructuralLayers) {
    const torsoFace = rig.faces.find((face) => face.proceduralSurface === "torso");
    const connection = torsoFace?.proceduralConnection;
    if (torsoFace && connection?.start.type === "peer-group" && connection.end.type === "joint"
      && screenFaceVisible(torsoFace) && isGroupVisible(rig, torsoFace.groupId)) {
      const startSection = connection.start;
      const endSection = connection.end;
      const shoulderGroup = rig.peerGroups.find((group) => group.id === startSection.peerGroupId);
      const waist = rig.joints.find((joint) => joint.id === endSection.jointId);
      const left = shoulderGroup ? rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[0]) : undefined;
      const right = shoulderGroup ? rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[1]) : undefined;
      const waistSpheres = waist ? jointCapsuleSpheres(waist.id) : null;
      if (shoulderGroup && waist && left && right && waistSpheres) {
        const leftCenter = getJointWorldTransform(rig, left.id);
        const rightCenter = getJointWorldTransform(rig, right.id);
        const waistCenter = getJointWorldTransform(rig, waist.id);
        const shoulderMidpoint = {
          x: (leftCenter.x + rightCenter.x) / 2,
          y: (leftCenter.y + rightCenter.y) / 2,
          z: (left.z + right.z) / 2,
        };
        const shoulderVector = { x: rightCenter.x - leftCenter.x, y: rightCenter.y - leftCenter.y, z: right.z - left.z };
        const shoulderDistance = Math.hypot(shoulderVector.x, shoulderVector.y, shoulderVector.z);
        if (shoulderDistance > 1e-9) {
          const normalize = (vector: Point3) => {
            const length = Math.hypot(vector.x, vector.y, vector.z);
            return length > 1e-9 ? { x: vector.x / length, y: vector.y / length, z: vector.z / length } : { x: 0, y: 0, z: 0 };
          };
          const down = normalize({ x: waistCenter.x - shoulderMidpoint.x, y: waistCenter.y - shoulderMidpoint.y, z: waist.z - shoulderMidpoint.z });
          const width = normalize(shoulderVector);
          let front = normalize({
            x: width.y * down.z - width.z * down.y,
            y: width.z * down.x - width.x * down.z,
            z: width.x * down.y - width.y * down.x,
          });
          if (Math.hypot(front.x, front.y, front.z) < 1e-9) front = { x: 0, y: 0, z: 1 };
          if (front.z < 0) front = { x: -front.x, y: -front.y, z: -front.z };
          const torsoExpansion = torsoFace.torsoExpansion ?? { length: 0, forwardAngle: 7 };
          const radians = torsoExpansion.forwardAngle * Math.PI / 180;
          const lengthDirection = normalize({
            x: down.x * Math.cos(radians) + front.x * Math.sin(radians),
            y: down.y * Math.cos(radians) + front.y * Math.sin(radians),
            z: down.z * Math.cos(radians) + front.z * Math.sin(radians),
          });
          const widthAxis = torsoExpansion.widthAxis ?? { mode: "centered" as const, negativeDistance: shoulderDistance / 2, positiveDistance: shoulderDistance / 2 };
          const lengthAxis = torsoExpansion.lengthAxis ?? { mode: "directional" as const, negativeDistance: 0, positiveDistance: torsoExpansion.length };
          const rectanglePoint = (widthDistance: number, lengthDistance: number): Point3 => ({
            x: shoulderMidpoint.x + width.x * widthDistance + lengthDirection.x * lengthDistance,
            y: shoulderMidpoint.y + width.y * widthDistance + lengthDirection.y * lengthDistance,
            z: shoulderMidpoint.z + width.z * widthDistance + lengthDirection.z * lengthDistance,
          });
          const shoulderNegative3 = rectanglePoint(widthAxis.positiveDistance, -lengthAxis.negativeDistance);
          const shoulderPositive3 = rectanglePoint(-widthAxis.negativeDistance, -lengthAxis.negativeDistance);
          const chestPositive3 = rectanglePoint(-widthAxis.negativeDistance, lengthAxis.positiveDistance);
          const chestNegative3 = rectanglePoint(widthAxis.positiveDistance, lengthAxis.positiveDistance);
          const shoulderNegative = project(shoulderNegative3, shoulderNegative3.z);
          const shoulderPositive = project(shoulderPositive3, shoulderPositive3.z);
          const torsoChestPositive = project(chestPositive3, chestPositive3.z);
          const torsoChestNegative = project(chestNegative3, chestNegative3.z);
          const fixedFrontPoint = (sphere: CapsuleSphere) => {
            const point = { x: sphere.center.x + front.x * sphere.radius, y: sphere.center.y + front.y * sphere.radius, z: sphere.center.z + front.z * sphere.radius };
            return { point: project(point, point.z), depth: getCameraZ(rig, point, point.z) };
          };
          const waistPositive = fixedFrontPoint(waistSpheres[0]);
          const waistNegative = fixedFrontPoint(waistSpheres[1]);
          const shoulderMid = { x: (shoulderNegative3.x + shoulderPositive3.x) / 2, y: (shoulderNegative3.y + shoulderPositive3.y) / 2, z: (shoulderNegative3.z + shoulderPositive3.z) / 2 };
          const chestMid = { x: (chestNegative3.x + chestPositive3.x) / 2, y: (chestNegative3.y + chestPositive3.y) / 2, z: (chestNegative3.z + chestPositive3.z) / 2 };
          const shoulderMidProjected = project(shoulderMid, shoulderMid.z);
          const chestMidProjected = project(chestMid, chestMid.z);
          const waistProjected = project(waistCenter, waist.z);
          // The torso rectangle remains an editor control frame. It is not a
          // render surface: only the frame's constituent capsules, tubes and
          // connection sheets are allowed to contribute visible geometry.
        }
      }
    }
  }
  // The backing area that closes a procedural connection is itself a real
  // registered polygon, rather than an untracked direct-SVG exception.  It
  // stays behind the authored connection face and participates in the same
  // bounds/depth registration as every other surface.
  for (const surface of registeredConnectionSurfaces.values()) {
    const points = connectionCoveragePoints(surface.id);
    if (points.length < 3) continue;
    const depths = surface.patches.flatMap((patch) => patch.depths?.length === patch.points.length
      ? patch.depths : [patch.depth]);
    const coverage = registerPolygonSurface({
      kind: "polygon",
      id: `${surface.id}:coverage`,
      points,
      patches: [{ id: `${surface.id}:coverage`, points, depth: Math.min(...depths) }],
      bounds: boundsOf(points),
      jointIds: surface.jointIds,
      groupId: surface.groupId,
      order: surface.order - 0.001,
    });
    registeredConnectionCoverageSurfaces.set(surface.id, coverage);
  }
  // Capture the exact registry consumed by the depth pass, before any masks
  // are built. A copy keeps diagnostics from changing the rendered frame.
  diagnostics?.onSurfacesRegistered(structuredClone([...registeredSurfaces.values()]));
  // Only an endpoint sphere belonging to the same capsule replaces its cap.
  // An authored sphere is an independent surface: retain the cap so the
  // tube has complete source geometry before the pair-depth mask trims it.
  for (const tube of limbSurfaces) {
    for (const end of ["start", "end"] as const) {
      const cap = end === "start" ? tube.startCap : tube.endCap;
      const endpointId = tube.endpointIds?.[end === "start" ? 0 : 1];
      if (!cap || !endpointId) continue;
      const sphere = sphereSurfaces.find((candidate) => candidate.endpointId === endpointId);
      if (!sphere || sphere.source === "shape") continue;
      joinedTubeCapKeys.add(`${tube.id}:${end}`);
    }
  }
  const canOcclude = (target: RenderSurface, candidate: RenderSurface) => (
    boundsOverlap(target.bounds, candidate.bounds)
    && surfaceDepthRange(candidate).max > surfaceDepthRange(target).min + 1e-5
  );
  const continuousPeerGroupsForTube = (tube: TubeRenderSurface) => rig.peerGroups.filter((group) => (
    continuousFramePeerGroupIds.has(group.id)
    && (("peerGroupId" in tube && tube.peerGroupId === group.id)
      || Boolean(group.centerJointId && tube.jointIds.includes(group.centerJointId)))
  ));
  const tubesShareContinuousFrame = (first: TubeRenderSurface, second: TubeRenderSurface) => {
    const firstGroupIds = new Set(continuousPeerGroupsForTube(first).map((group) => group.id));
    return continuousPeerGroupsForTube(second).some((group) => firstGroupIds.has(group.id));
  };
  const isContinuousPeerConnection = (tube: TubeRenderSurface, jointIds: readonly string[]) => (
    continuousPeerGroupsForTube(tube).some((group) =>
      group.jointIds.length === 2 && group.jointIds.every((jointId) => jointIds.includes(jointId)))
  );
  const isContinuousCapsuleEndpoint = (tube: TubeRenderSurface, sphere: SphereRenderSurface) => {
    // Authored shape spheres remain independent render elements even when
    // bound to a tube's joint. Only a joint/capsule sphere is an inseparable
    // endpoint of that capsule and may omit the overlap mask.
    if (sphere.source === "shape") return false;
    return Boolean(
      sphere.endpointId && tube.endpointIds?.includes(sphere.endpointId)
      || sphere.attachedJointId && tube.jointIds.includes(sphere.attachedJointId),
    );
  };
  // Coverage polygons close tiny visual gaps around procedural connections.
  // They stay registered and rendered, but are a lower-depth backing fill,
  // not an authored surface that should launch another sampled depth pass.
  const coverageSurfaceIds = new Set([...registeredConnectionCoverageSurfaces.values()]
    .map((surface) => surface.id));
  type SurfaceRelationKind = "independent" | "continuous" | "attached" | "composite-helper";
  type SurfaceRelation = { kind: SurfaceRelationKind; depthOcclusion: boolean };
  const surfaceRelationGraph = new Map<string, SurfaceRelation>();
  const surfaceRelationKey = (target: RenderSurface, candidate: RenderSurface) => `${target.id}\u0000${candidate.id}`;
  const classifySurfaceRelation = (target: RenderSurface, candidate: RenderSurface): SurfaceRelation => {
    if (coverageSurfaceIds.has(target.id) || coverageSurfaceIds.has(candidate.id)) {
      return { kind: "composite-helper", depthOcclusion: false };
    }
    if (continuousFrameAdjacency.get(target.id)?.has(candidate.id)) {
      return { kind: "continuous", depthOcclusion: false };
    }
    if (target.kind === "tube" && candidate.kind === "sphere") {
      if (isContinuousCapsuleEndpoint(target, candidate)) {
        return { kind: "continuous", depthOcclusion: false };
      }
      if (candidate.source === "shape" && candidate.attachedJointId
        && target.jointIds.includes(candidate.attachedJointId)) {
        return { kind: "attached", depthOcclusion: true };
      }
    }
    if (target.kind === "sphere" && candidate.kind === "tube") {
      if (isContinuousCapsuleEndpoint(candidate, target)) {
        return { kind: "continuous", depthOcclusion: false };
      }
      if (target.source === "shape" && target.attachedJointId
        && candidate.jointIds.includes(target.attachedJointId)) {
        return { kind: "attached", depthOcclusion: true };
      }
    }
    if (target.kind === "tube" && candidate.kind === "tube" && tubesShareContinuousFrame(target, candidate)) {
      return { kind: "continuous", depthOcclusion: false };
    }
    if (target.kind === "tube" && candidate.kind === "polygon"
      && isContinuousPeerConnection(target, candidate.jointIds)) {
      return { kind: "continuous", depthOcclusion: false };
    }
    if (target.kind === "polygon" && candidate.kind === "tube"
      && candidate.jointIds.every((jointId) => target.jointIds.includes(jointId))) {
      return { kind: "continuous", depthOcclusion: false };
    }
    if (target.kind === "sphere" && candidate.kind === "polygon"
      && target.source !== "shape" && target.attachedJointId
      && candidate.jointIds.includes(target.attachedJointId)) {
      return { kind: "continuous", depthOcclusion: false };
    }
    if (target.kind === "polygon" && candidate.kind === "sphere"
      && candidate.attachedJointId && target.jointIds.includes(candidate.attachedJointId)) {
      return { kind: "attached", depthOcclusion: true };
    }
    return { kind: "independent", depthOcclusion: true };
  };
  const surfaceRelation = (target: RenderSurface, candidate: RenderSurface) => {
    const key = surfaceRelationKey(target, candidate);
    const existing = surfaceRelationGraph.get(key);
    if (existing) return existing;
    const relation = classifySurfaceRelation(target, candidate);
    surfaceRelationGraph.set(key, relation);
    return relation;
  };
  const canSurfaceOcclude = (target: RenderSurface, candidate: RenderSurface) => (
    surfaceRelation(target, candidate).depthOcclusion && canOcclude(target, candidate)
  );
  const tubeOcclusionMaskIds = new Map<string, string>();
  const tubeOcclusionMaskDefs: string[] = [];
  // Mask ownership always follows the registered surface ID. `label` and the
  // source references remain diagnostics only and never select another
  // surface's visibility mask.
  const tubeDiagnosticId = (surface: TubeSurface) => surface.sourceFaceId
    ?? surface.peerGroupId
    ?? surface.label;
  for (const target of (masksEnabled ? limbSurfaces : [])) {
    const occlusionPolygons: Array<{ faceId: string; points: Point[]; region?: "start-cap" | "end-cap" }> = [];
    const sphereCandidates = sphereSurfaces
      .filter((surface) => canSurfaceOcclude(target, surface))
      .map((surface) => ({
        id: surface.id,
        // A shape attached to a tube endpoint is the authored outer skin at
        // that end.  It owns its projected disk, so the tube must not remain
        // visible inside the disk even when their interpolated depths tie.
        endpointCover: surface.source === "shape"
          && Boolean(surface.attachedJointId && target.jointIds.includes(surface.attachedJointId)),
        groupId: surface.groupId,
        vectorPriority: vectorPaintPriority(surface),
        order: surface.order,
        depthAt: (point: Point) => surfaceDepthAt(surface, point),
      }));
    // Tubes may pass through a depth-varying connection sheet (for example
    // the breast capsule across the chest surface).  Include registered
    // polygons so visibility is decided at each sampled point, rather than
    // by the tube's one average depth.
    const polygonCandidates = polygonSurfaces
      .filter((surface) => canSurfaceOcclude(target, surface))
      .map((surface) => ({
        id: surface.id,
        groupId: surface.groupId,
        order: surface.order,
        depthAt: (point: Point) => surfaceDepthAt(surface, point),
      }));
    // Independent tubes can exchange front/back order within one overlap.
    // Compare their local surface depths just like spheres and polygons;
    // continuous connections are excluded by the shared relation graph.
    const tubeCandidates = limbSurfaces
      .filter((surface) => surface.id !== target.id && canSurfaceOcclude(target, surface))
      .map((surface) => ({
        id: surface.id,
        groupId: surface.groupId,
        order: surface.order,
        depthAt: (point: Point) => surfaceDepthAt(surface, point),
      }));
    const candidates = [...sphereCandidates, ...polygonCandidates, ...tubeCandidates];
    for (const candidate of candidates) {
      const slices: Array<{ left: Point; right: Point } | null> = [];
      const isCandidateDepthInFront = (point: Point, targetDepth: number) => {
        const candidateDepth = candidate.depthAt(point);
        if (candidateDepth === null) return false;
        if ("endpointCover" in candidate && candidate.endpointCover) return true;
        const difference = candidateDepth - targetDepth;
        if (Math.abs(difference) > 1e-5) return difference > 0;
        return compareItemStackOrder(rig, {
          groupId: target.groupId, order: target.order, depth: targetDepth,
        }, {
          groupId: candidate.groupId, order: candidate.order, depth: candidateDepth,
        }) < 0;
      };
      const isCandidateInFront = (point: Point) => {
        const targetDepth = surfaceDepthAt(target, point, "tube-side");
        return targetDepth !== null && isCandidateDepthInFront(point, targetDepth);
      };
      const longitudinalSteps = 28;
      const crossSteps = 20;
      for (let step = 0; step <= longitudinalSteps; step += 1) {
        const t = step / longitudinalSteps;
        const edgeA = lerpPoint(target.points[0], target.points[1], t);
        const edgeB = lerpPoint(target.points[3], target.points[2], t);
        const samples = Array.from({ length: crossSteps + 1 }, (_, index) => {
          const cross = index / crossSteps;
          const point = lerpPoint(edgeA, edgeB, cross);
          return { cross, point, hidden: isCandidateInFront(point) };
        });
        const hiddenIndexes = samples.flatMap((sample, index) => sample.hidden ? [index] : []);
        if (!hiddenIndexes.length) {
          slices.push(null);
          continue;
        }
        const boundary = (outside: number, inside: number) => {
          let outsideCross = samples[outside]?.cross ?? samples[inside].cross;
          let insideCross = samples[inside].cross;
          for (let iteration = 0; iteration < 7; iteration += 1) {
            const middle = (outsideCross + insideCross) / 2;
            const point = lerpPoint(edgeA, edgeB, middle);
            if (isCandidateInFront(point)) insideCross = middle;
            else outsideCross = middle;
          }
          return lerpPoint(edgeA, edgeB, insideCross);
        };
        const first = hiddenIndexes[0];
        const last = hiddenIndexes[hiddenIndexes.length - 1];
        slices.push({
          left: first === 0 ? samples[first].point : boundary(first - 1, first),
          right: last === crossSteps ? samples[last].point : boundary(last + 1, last),
        });
      }
      let segment: Array<{ left: Point; right: Point }> = [];
      for (const slice of [...slices, null]) {
        if (slice) {
          segment.push(slice);
          continue;
        }
        if (segment.length >= 2) occlusionPolygons.push({
          faceId: candidate.id,
          points: [...segment.map(({ left }) => left), ...segment.map(({ right }) => right).reverse()],
        });
        segment = [];
      }
      for (const capEnd of ["start", "end"] as const) {
        const cap = capEnd === "start" ? target.startCap : target.endCap;
        if (!cap) continue;
        const capSlices: Array<{ left: Point; right: Point } | null> = [];
        const steps = 24;
        const { bounds } = cap;
        const isCapHidden = (point: Point) => {
          const targetDepth = surfaceDepthAt(target, point, capEnd === "start" ? "tube-start-cap" : "tube-end-cap");
          return targetDepth !== null && isCandidateDepthInFront(point, targetDepth);
        };
        for (let yStep = 0; yStep <= steps; yStep += 1) {
          const y = bounds.minY + (bounds.maxY - bounds.minY) * yStep / steps;
          const samples = Array.from({ length: steps + 1 }, (_, index) => {
            const amount = index / steps;
            const point = { x: bounds.minX + (bounds.maxX - bounds.minX) * amount, y };
            return { amount, point, hidden: isCapHidden(point) };
          });
          const hiddenIndexes = samples.flatMap((sample, index) => sample.hidden ? [index] : []);
          if (!hiddenIndexes.length) {
            capSlices.push(null);
            continue;
          }
          const boundary = (outside: number, inside: number) => {
            let outsideAmount = samples[outside]?.amount ?? samples[inside].amount;
            let insideAmount = samples[inside].amount;
            for (let iteration = 0; iteration < 7; iteration += 1) {
              const middle = (outsideAmount + insideAmount) / 2;
              const point = { x: bounds.minX + (bounds.maxX - bounds.minX) * middle, y };
              if (isCapHidden(point)) insideAmount = middle;
              else outsideAmount = middle;
            }
            return { x: bounds.minX + (bounds.maxX - bounds.minX) * insideAmount, y };
          };
          const first = hiddenIndexes[0];
          const last = hiddenIndexes[hiddenIndexes.length - 1];
          capSlices.push({
            left: first === 0 ? samples[first].point : boundary(first - 1, first),
            right: last === steps ? samples[last].point : boundary(last + 1, last),
          });
        }
        let capSegment: Array<{ left: Point; right: Point }> = [];
        for (const slice of [...capSlices, null]) {
          if (slice) {
            capSegment.push(slice);
            continue;
          }
          if (capSegment.length >= 2) occlusionPolygons.push({
            faceId: candidate.id,
            region: `${capEnd}-cap`,
            points: [...capSegment.map(({ left }) => left), ...capSegment.map(({ right }) => right).reverse()],
          });
          capSegment = [];
        }
      }
    }
    if (!occlusionPolygons.length) continue;
    const diagnosticId = tubeDiagnosticId(target);
    const maskId = `tube-surface-occlusion-mask-${diagnosticId}`;
    tubeOcclusionMaskIds.set(target.id, maskId);
    tubeOcclusionMaskDefs.push(`<mask id="${escapeXml(maskId)}" data-tube-occlusion-face-id="${escapeXml(diagnosticId)}" data-surface-visibility-id="${escapeXml(target.id)}" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4600" height="4780" mask-type="luminance">
      <rect x="-2000" y="-2000" width="4600" height="4780" fill="#fff" />
      ${occlusionPolygons.map((polygon) => `<polygon data-tube-depth-occluder="${escapeXml(polygon.faceId)}"${polygon.region ? ` data-tube-cap-occluder="${polygon.region === "start-cap" ? "start" : "end"}"` : ""} points="${polygon.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="#000" />`).join("")}
    </mask>`);
  }
  const sphereSurfaceOcclusionMaskIds = new Map<string, string>();
  const sphereSurfaceOcclusionMaskDefs: string[] = [];
  const spheresOverlapInSpace = (first: SphereRenderSurface, second: SphereRenderSurface) => {
    // Reconstruct camera-plane distance from the projected radii. This keeps
    // merely overlapping screen circles out of the expensive sampled mask;
    // only spheres whose volumes actually intersect use the union rule.
    const firstScale = first.radius > 1e-9 ? first.projectedRadius / first.radius : 1;
    const secondScale = second.radius > 1e-9 ? second.projectedRadius / second.radius : 1;
    const scale = Math.max(1e-9, (firstScale + secondScale) / 2);
    const x = (first.center.x - second.center.x) / scale;
    const y = (first.center.y - second.center.y) / scale;
    const z = first.centerDepth - second.centerDepth;
    const combinedRadius = first.radius + second.radius;
    return x * x + y * y + z * z < combinedRadius * combinedRadius - 1e-5;
  };
  for (const sphere of (masksEnabled ? sphereSurfaces : [])) {
    // Overlapping spheres form one curved surface. Resolve their visible
    // portions per pixel-depth just like tubes and polygons so neither full
    // projected circle survives as an interior construction outline.
    const sphereCandidates = sphereSurfaces.filter((candidate) =>
      candidate.id !== sphere.id && canSurfaceOcclude(sphere, candidate)
      && spheresOverlapInSpace(sphere, candidate));
    const tubeCandidates = limbSurfaces.filter((surface) =>
      // An authored sphere attached at a tube endpoint has one shared
      // circle/tube intersection. The tube's sampled mask owns that boundary
      // so only the rear side is removed. Masking the sphere against the same
      // tube independently would let two approximations cut a white crack.
      !(sphere.source === "shape"
        && Boolean(sphere.endpointId && surface.endpointIds?.includes(sphere.endpointId)))
      && canSurfaceOcclude(sphere, surface));
    // A registered face can cross only part of a sphere.  Keep it as a
    // sampled depth candidate instead of reducing the whole sphere to the
    // face's average depth; this is required for breast/chest inversions.
    const polygonCandidates = polygonSurfaces.filter((surface) =>
      canSurfaceOcclude(sphere, surface));
    const polygons: Array<{ id: string; points: Point[] }> = [];
    // Appearance attachments use their parent body's depth as the occluding
    // surface.  A rear-facing breast is therefore masked by the torso rather
    // than hidden by a view-specific rule.
    const attachmentBaseDepth = isBodyAttachmentSphere(sphere) ? bodyAttachmentBaseDepths.get(sphere.id) : undefined;
    if (attachmentBaseDepth !== undefined && attachmentBaseDepth > sphere.centerDepth + 1e-5) {
      const sides = 32;
      polygons.push({
        id: "body-attachment-parent",
        points: Array.from({ length: sides }, (_, index) => {
          const angle = Math.PI * 2 * index / sides;
          return { x: sphere.center.x + Math.cos(angle) * sphere.projectedRadius, y: sphere.center.y + Math.sin(angle) * sphere.projectedRadius };
        }),
      });
    }
    for (const candidate of [...sphereCandidates, ...tubeCandidates, ...polygonCandidates]) {
      const slices: Array<{ left: Point; right: Point } | null> = [];
      const isSurfaceInFront = (point: Point) => {
        const candidateDepth = surfaceDepthAt(candidate, point);
        if (candidateDepth === null) return false;
        const depth = surfaceDepthAt(sphere, point);
        return depth !== null && candidateDepth > depth + 1e-5;
      };
      const steps = candidate.kind === "sphere" ? 16 : 24;
      // Preserve the normal sampling density, but only visit the part of the
      // projected sphere that can intersect this candidate.  A torso sheet
      // often covers only a small arc of a joint or capsule sphere.
      const yStart = Math.max(0, Math.ceil((candidate.bounds.minY - sphere.bounds.minY)
        / (sphere.bounds.maxY - sphere.bounds.minY) * steps));
      const yEnd = Math.min(steps, Math.floor((candidate.bounds.maxY - sphere.bounds.minY)
        / (sphere.bounds.maxY - sphere.bounds.minY) * steps));
      for (let yStep = yStart; yStep <= yEnd; yStep += 1) {
        const normalizedY = yStep / steps * 2 - 1;
        const y = sphere.center.y + normalizedY * sphere.projectedRadius;
        const halfWidth = Math.sqrt(Math.max(0, 1 - normalizedY * normalizedY)) * sphere.projectedRadius;
        if (halfWidth < 1e-9) {
          slices.push(null);
          continue;
        }
        const leftAmount = Math.max(0, Math.min(1,
          (candidate.bounds.minX - (sphere.center.x - halfWidth)) / (halfWidth * 2)));
        const rightAmount = Math.max(0, Math.min(1,
          (candidate.bounds.maxX - (sphere.center.x - halfWidth)) / (halfWidth * 2)));
        if (leftAmount > rightAmount) {
          slices.push(null);
          continue;
        }
        const amounts = [...new Set([
          0,
          leftAmount,
          rightAmount,
          1,
          ...Array.from({ length: steps + 1 }, (_, index) => index / steps)
            .filter((amount) => amount > leftAmount && amount < rightAmount),
        ])].sort((first, second) => first - second);
        const samples = amounts.map((amount) => {
          const point = { x: sphere.center.x - halfWidth + halfWidth * 2 * amount, y };
          return { amount, point, hidden: isSurfaceInFront(point) };
        });
        const hiddenIndexes = samples.flatMap((sample, index) => sample.hidden ? [index] : []);
        if (!hiddenIndexes.length) {
          slices.push(null);
          continue;
        }
        const boundary = (outside: number, inside: number) => {
          let outsideAmount = samples[outside]?.amount ?? samples[inside].amount;
          let insideAmount = samples[inside].amount;
          for (let iteration = 0; iteration < 7; iteration += 1) {
            const middle = (outsideAmount + insideAmount) / 2;
            const point = { x: sphere.center.x - halfWidth + halfWidth * 2 * middle, y };
            if (isSurfaceInFront(point)) insideAmount = middle;
            else outsideAmount = middle;
          }
          return { x: sphere.center.x - halfWidth + halfWidth * 2 * insideAmount, y };
        };
        const first = hiddenIndexes[0];
        const last = hiddenIndexes[hiddenIndexes.length - 1];
        slices.push({
          left: first === 0 ? samples[first].point : boundary(first - 1, first),
          right: last === samples.length - 1 ? samples[last].point : boundary(last + 1, last),
        });
      }
      let segment: Array<{ left: Point; right: Point }> = [];
      for (const slice of [...slices, null]) {
        if (slice) {
          segment.push(slice);
          continue;
        }
        if (segment.length >= 2) polygons.push({
          id: candidate.kind === "tube" ? candidate.label : candidate.id,
          points: [...segment.map(({ left }) => left), ...segment.map(({ right }) => right).reverse()],
        });
        segment = [];
      }
    }
    if (!polygons.length) continue;
    // A source may emit multiple spheres (the two ends of a capsule, for
    // example). Their sampled occlusion regions differ, so the SVG mask must
    // be keyed by the individual render surface rather than the shared source.
    const maskId = `sphere-surface-occlusion-mask-${sphere.id}`;
    sphereSurfaceOcclusionMaskIds.set(sphere.id, maskId);
    sphereSurfaceOcclusionMaskDefs.push(`<mask id="${escapeXml(maskId)}" data-sphere-surface-occlusion-id="${escapeXml(sphere.id)}" data-surface-visibility-id="${escapeXml(sphere.id)}" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4600" height="4780" mask-type="luminance">
      <rect x="-2000" y="-2000" width="4600" height="4780" fill="#fff" />
      ${polygons.map((polygon) => `<polygon data-sphere-tube-occluder="${escapeXml(polygon.id)}" points="${polygon.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="#000" />`).join("")}
    </mask>`);
  }
  // Polygon faces are ordinary registered surfaces too. Sample their visible
  // area against every overlapping sphere, tube and polygon instead of relying
  // on one representative depth for the whole face. This is especially
  // important for the two model-space tangent surfaces of a frame triangle.
  for (const target of (masksEnabled ? polygonSurfaces : [])) {
    if (coverageSurfaceIds.has(target.id)) continue;
    const candidates: Array<{
      id: string;
      bounds: RenderSurface["bounds"];
      depthAt: (point: Point) => number | null;
    }> = [
      ...sphereSurfaces.filter((candidate) => canSurfaceOcclude(target, candidate)).map((candidate) => ({
        id: candidate.id,
        bounds: candidate.bounds,
        depthAt: (point: Point) => surfaceDepthAt(candidate, point),
      })),
      ...limbSurfaces.filter((candidate) => {
        return canSurfaceOcclude(target, candidate);
      }).map((candidate) => ({
        id: candidate.id,
        bounds: candidate.bounds,
        depthAt: (point: Point) => surfaceDepthAt(candidate, point),
      })),
      ...polygonSurfaces.filter((candidate) => candidate.id !== target.id
        && canSurfaceOcclude(target, candidate)).map((candidate) => ({
          id: candidate.id,
          bounds: candidate.bounds,
          depthAt: (point: Point) => surfaceDepthAt(candidate, point),
        })),
    ];
    const occlusionPolygons: Array<{ id: string; points: Point[] }> = [];
    for (const candidate of candidates) {
      const bounds = {
        minX: Math.max(target.bounds.minX, candidate.bounds.minX),
        minY: Math.max(target.bounds.minY, candidate.bounds.minY),
        maxX: Math.min(target.bounds.maxX, candidate.bounds.maxX),
        maxY: Math.min(target.bounds.maxY, candidate.bounds.maxY),
      };
      if (bounds.maxX - bounds.minX <= 1e-7 || bounds.maxY - bounds.minY <= 1e-7) continue;
      const rows = 28;
      const columns = 28;
      const slices: Array<{ left: Point; right: Point } | null> = [];
      const isCandidateInFront = (point: Point) => {
        const targetDepth = surfaceDepthAt(target, point);
        const candidateDepth = candidate.depthAt(point);
        return targetDepth !== null && candidateDepth !== null
          && candidateDepth > targetDepth + 1e-5;
      };
      for (let row = 0; row <= rows; row += 1) {
        const y = bounds.minY + (bounds.maxY - bounds.minY) * row / rows;
        const samples = Array.from({ length: columns + 1 }, (_, column) => {
          const amount = column / columns;
          const point = { x: bounds.minX + (bounds.maxX - bounds.minX) * amount, y };
          return { amount, point, hidden: isCandidateInFront(point) };
        });
        const hiddenIndexes = samples.flatMap((sample, index) => sample.hidden ? [index] : []);
        if (!hiddenIndexes.length) {
          slices.push(null);
          continue;
        }
        const boundary = (outside: number, inside: number) => {
          let outsideAmount = samples[outside]?.amount ?? samples[inside].amount;
          let insideAmount = samples[inside].amount;
          for (let iteration = 0; iteration < 7; iteration += 1) {
            const middle = (outsideAmount + insideAmount) / 2;
            const point = { x: bounds.minX + (bounds.maxX - bounds.minX) * middle, y };
            if (isCandidateInFront(point)) insideAmount = middle;
            else outsideAmount = middle;
          }
          return { x: bounds.minX + (bounds.maxX - bounds.minX) * insideAmount, y };
        };
        const first = hiddenIndexes[0];
        const last = hiddenIndexes[hiddenIndexes.length - 1];
        slices.push({
          left: first === 0 ? samples[first].point : boundary(first - 1, first),
          right: last === columns ? samples[last].point : boundary(last + 1, last),
        });
      }
      let segment: Array<{ left: Point; right: Point }> = [];
      for (const slice of [...slices, null]) {
        if (slice) {
          segment.push(slice);
          continue;
        }
        if (segment.length >= 2) occlusionPolygons.push({
          id: candidate.id,
          points: [...segment.map(({ left }) => left), ...segment.map(({ right }) => right).reverse()],
        });
        segment = [];
      }
    }
    if (!occlusionPolygons.length) continue;
    const maskId = `surface-occlusion-mask-${target.id}`;
    surfaceOcclusionMaskIds.set(target.id, maskId);
    surfaceOcclusionMaskDefs.push(`<mask id="${escapeXml(maskId)}" data-surface-occlusion-id="${escapeXml(target.id)}" data-surface-visibility-id="${escapeXml(target.id)}" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4600" height="4780" mask-type="luminance">
      <rect x="-2000" y="-2000" width="4600" height="4780" fill="#fff" />
      ${occlusionPolygons.map((polygon) => `<polygon data-surface-depth-occluder="${escapeXml(polygon.id)}" points="${polygon.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="#000" />`).join("")}
    </mask>`);
  }
  // Internal lines are reserved for actual surface intersections. Do not
  // synthesize a crease merely because two tube axes meet at a joint: that
  // heuristic recreates the construction seam the joined contour removes.
  const bendCreasePaths = new Map<string, string>();
  for (const sphere of sphereSurfaces) {
    if (!sphere.endpointId) continue;
    endpointOutlinePolygons.set(
      sphere.endpointId,
      sampleCircle({ center: sphere.center, radius: sphere.projectedRadius }, 72),
    );
  }
  for (const sphere of sphereSurfaces) {
    if (!sphere.endpointId) continue;
    const connectedTubes = limbSurfaces.filter((surface) => surface.endpointIds?.includes(sphere.endpointId!));
    if (!connectedTubes.length) continue;
    const boundary = sampleCircle({ center: sphere.center, radius: sphere.projectedRadius }, 72);
    const tubePolygons = connectedTubes.map((surface) => surface.points);
    const depthOccluders = connectedTubes.map((tube) => ({
      points: tube.points,
      hidesAt: (point: Point) => {
        // The endpoint sphere of one capsule has no seam. An authored sphere
        // is independent, so it loses its outline only where the tube is
        // actually in front at this projected point.
        if (isContinuousCapsuleEndpoint(tube, sphere)) return true;
        const tubeDepth = surfaceDepthAt(tube, point);
        const sphereDepth = surfaceDepthAt(sphere, point);
        return tubeDepth !== null && sphereDepth !== null && tubeDepth > sphereDepth + 1e-5;
      },
    }));
    const path = boundary.map((point, index) => exposedSegmentPath(
      point,
      boundary[(index + 1) % boundary.length],
      tubePolygons,
      [],
      depthOccluders,
    )).filter(Boolean).join(" ");
    connectedSphereOutlinePaths.set(sphere.id, path);
  }
  const exposedSharedTubeJointOutline = (jointId: string, boundary: readonly Point[]): string | null => {
    const endpointId = `joint:${jointId}`;
    const connectedTubes = limbSurfaces.filter((surface) => surface.endpointIds?.includes(endpointId));
    if (!connectedTubes.length) return null;
    const tubePolygons = connectedTubes.map((surface) => surface.points);
    return boundary.map((point, index) => exposedSegmentPath(
      point,
      boundary[(index + 1) % boundary.length],
      tubePolygons,
    )).filter(Boolean).join(" ");
  };
  const connectionSurfaceOccluders: {
    points: Point[];
    depths?: number[];
    jointIds: string[];
    groupId?: string;
    order: number;
    depth: number;
    id: string;
  }[] = [];
  const addConnectionSurfaceOccluders = (surface: PolygonRenderSurface) => {
    connectionSurfaceOccluders.push(...surface.patches.map((patch) => ({
      points: patch.points,
      ...(patch.depths ? { depths: patch.depths } : {}),
      jointIds: surface.jointIds,
      groupId: surface.groupId,
      order: surface.order,
      depth: patch.depth,
      id: surface.id,
    })));
  };
  // Use the frame hierarchy and face references so the chin sheet and its
  // edge tubes participate in the same contour as the cheek and nose.
  const lowerHeadJointIds = new Set(rig.joints.some((joint) => joint.id === "face-frame") ? ["face-frame"] : []);
  for (const jointId of lowerHeadJointIds) {
    for (const child of rig.joints) {
      if (child.parentJointId === jointId) lowerHeadJointIds.add(child.id);
    }
  }
  const lowerHeadContinuousSurfaceIds = new Set<string>([
    ...visibleJoints
      .filter((joint) => lowerHeadJointIds.has(joint.id))
      .map((joint) => registeredJointProfileSurfaces.get(joint.id)?.id ?? `joint:${joint.id}`),
    ...visibleFaces
      .filter(({ face }) => {
        const jointIds = face.cameraFacingLimb
          ? [face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId]
          : face.frameTriangle?.jointIds ?? face.vertices.map((vertex) => vertex.jointId);
        return jointIds.length > 0 && jointIds.every((jointId) => lowerHeadJointIds.has(jointId));
      })
      .map(({ surfaceId }) => surfaceId),
  ]);
  // A joint used as the shared end section of continuous structural sheets
  // belongs to that frame's contour. Its own circle/capsule outline would be
  // an internal seam, while its fill remains a normal registered surface.
  const jointItems = visibleJoints
    .map((joint, index) => {
      const isContinuousFrameJoint = continuousFrameJointIds.has(joint.id);
      const world = projectJoint(joint.id);
      const radius = bodyRadiusOf(joint.id) * scaleOf(joint.id);
      const outlineMarkup = (boundary: readonly Point[], fallback: string) => {
        const exposedPath = exposedSharedTubeJointOutline(joint.id, boundary);
        if (exposedPath === null) return fallback;
        if (!exposedPath) return "";
        return `<path class="body-joint-outline" data-joint-outline data-shared-tube-joint-outline data-joint-id="${escapeXml(joint.id)}" d="${exposedPath}" mask="url(#joint-outline-mask-${index})" />`;
      };
      const profileGeometry = jointProfileGeometry.get(joint.id);
      const surface = requireRegisteredSurface(`joint:${joint.id}`);
      const fillSurface = registeredJointProfileSurfaces.get(joint.id) ?? surface;
      const isContinuousLowerHeadJoint = lowerHeadContinuousSurfaceIds.has(fillSurface.id);
      const silhouette = profileGeometry?.points ?? sampleCircle({ center: world, radius }, 72);
      endpointOutlinePolygons.set(`joint:${joint.id}`, silhouette);
      const fillMarkup = emitRegisteredSurface(fillSurface, {
        fill: resolveColor(rig, joint.color, joint.paletteId),
        fillClass: "body-joint",
        fillAttributes: ` data-body-joint${profileGeometry?.capsule ? " data-joint-capsule" : ""} data-joint-id="${escapeXml(joint.id)}"${profileGeometry ? ` data-registered-profile-surface="${escapeXml(fillSurface.id)}"` : ""}`,
        outline: false,
      });
      const profileOutline = profileGeometry && joint.outlineVisible !== false
        && !isContinuousFrameJoint && !isContinuousLowerHeadJoint
        ? outlineMarkup(silhouette, `<polygon class="body-joint-outline" data-joint-outline data-joint-id="${escapeXml(joint.id)}" points="${silhouette.map((point) => `${point.x},${point.y}`).join(" ")}" mask="url(#joint-outline-mask-${index})" />`)
        : "";
      return {
        id: `joint:${joint.id}`,
        groupId: joint.groupId,
        order: joint.renderOrder,
        markup: `<g class="body-joint-item" data-render-surface="joint:${escapeXml(joint.id)}" data-render-primitive="point" data-vector-path="open"${sphereSurfaceOcclusionMaskIds.has(surface.id) ? ` mask="url(#${sphereSurfaceOcclusionMaskIds.get(surface.id)})"` : ""}>
          ${fillMarkup}
          ${profileOutline}
          ${joint.outlineVisible !== false && !isContinuousFrameJoint && !isContinuousLowerHeadJoint && !profileGeometry ? outlineMarkup(
            sampleCircle({ center: world, radius }, 72),
            `<circle class="body-joint-outline" cx="${world.x}" cy="${world.y}" r="${radius}" mask="url(#joint-outline-mask-${index})" />`,
          ) : ""}
          ${joint.outlineVisible !== false && !isContinuousFrameJoint && !isContinuousLowerHeadJoint && bendCreasePaths.has(joint.id) ? `<path class="body-joint-outline body-bend-crease" data-bend-crease-joint-id="${escapeXml(joint.id)}" d="${bendCreasePaths.get(joint.id)}" mask="url(#joint-bend-mask-${index})" />` : ""}
        </g>`,
      };
    });

  // Tube fills may be in front of their endpoint sphere, but their side
  // strokes still describe a construction boundary. Clip only those strokes
  // against the connected sphere/capsule projection, independent of depth.
  for (const surface of limbSurfaces) {
    const endpointPolygons = (surface.endpointIds ?? []).flatMap((endpointId) => {
      const polygon = endpointOutlinePolygons.get(endpointId);
      return polygon ? [polygon] : [];
    });
    const centerAttachmentPolygons = continuousPeerGroupsForTube(surface).flatMap((group) => {
      if (!group.centerJointId || !surface.jointIds.includes(group.centerJointId)) return [];
      const peerSurface = limbSurfaces.find((candidate) => candidate.peerGroupId === group.id);
      return peerSurface ? [peerSurface.points] : [];
    });
    endpointPolygons.push(...centerAttachmentPolygons);
    if (!endpointPolygons.length) continue;
    const edges = [[0, 1], [2, 3]] as const;
    const path = edges.map(([start, end]) => exposedSegmentPath(
      surface.points[start],
      surface.points[end],
      endpointPolygons,
    )).filter(Boolean).join(" ");
    connectedTubeOutlinePaths.set(surface.id, path);
  }

  const surfaceIntersectionItems: never[] = [];

  // A peer capsule may be painted only after its bridge has been submitted to
  // `limbSurfaces`. Do not re-evaluate the rig here: registration is the
  // single visibility/eligibility decision for both depth masking and output.
  const peerCapsuleItems = [...registeredCapsuleSurfaceSets.values()].flatMap((surfaceSet) => {
    if (surfaceSet.sourceKind !== "peer-group" || !surfaceSet.tubeVisible) return [];
    const surface = surfaceSet.tube;
    if (!surface.peerGroupId) return [];
    const group = rig.peerGroups.find((candidate) => candidate.id === surface.peerGroupId);
    if (!group) return [];
    const [startJointId, endJointId] = surface.jointIds;
    const startJoint = rig.joints.find((joint) => joint.id === startJointId);
    const endJoint = rig.joints.find((joint) => joint.id === endJointId);
    if (!startJoint || !endJoint) return [];
    const sourceFace = surface.sourceFaceId ? rig.faces.find((face) => face.id === surface.sourceFaceId) : undefined;
    const groupId = surface.groupId;
    const points = surface.points;
    const selected = sourceFace && viewState.selectedTarget === "face" && viewState.selectedFaceId === sourceFace.id
      ? " is-selected" : "";
    const color = resolveColor(rig, sourceFace?.color ?? startJoint.color, sourceFace?.paletteId ?? startJoint.paletteId);
    const depth = (surface.startDepth + surface.endDepth) / 2;
    const surfaceDepth = surfaceDepthRange(surface).max;
    connectionSurfaceOccluders.push({
      points, jointIds: [startJointId, endJointId], groupId,
      order: surface.order,
      depth: surfaceDepth, id: `peer-capsule:${group.id}`,
    });
    if (continuousFramePeerGroupIds.has(group.id)) {
      // A peer-group section contributes its complete capsule boundary to the
      // connected frame. Omitting the endpoint spheres while also suppressing
      // their individual joint outlines leaves sheet corners and short seams
      // at the shoulder/hip junctions.
      torsoConnectionSurfaces.push(
        { id: surface.id, points },
        ...(surface.endpointIds ?? []).flatMap((endpointId) => {
          const boundary = endpointOutlinePolygons.get(endpointId);
          return boundary ? [{ id: endpointId, points: boundary }] : [];
        }),
      );
      const frameEndpointIds = new Set(surface.endpointIds ?? []);
      for (const candidate of limbSurfaces) {
        if (candidate === surface) continue;
        const sharedEndpointIds = candidate.endpointIds?.filter((endpointId) => frameEndpointIds.has(endpointId)) ?? [];
        if (sharedEndpointIds.length) torsoConnectionOutlineOccluders.push({
          points: candidate.points,
          sharedEndpointIds,
        });
      }
    }
    const tubeMask = tubeOcclusionMaskIds.get(surface.id);
    return [{
      id: `peer-capsule:${group.id}`,
      groupId,
      order: surface.order,
      depth,
      markup: `<g class="body-face-item peer-capsule-item" data-render-surface="${escapeXml(surface.id)}" data-render-primitive="line" data-vector-path="open"${tubeMask ? ` mask="url(#${tubeMask})"` : ""}>
        ${emitRegisteredSurface(surface, {
          fill: color,
          fillClass: `body-face${selected}`,
          fillAttributes: ` data-peer-capsule data-peer-group-id="${escapeXml(group.id)}"${sourceFace ? ` data-face-id="${escapeXml(sourceFace.id)}"` : ""}`,
          // A peer capsule referenced by a procedural frame owns fill and
          // depth, while the frame union owns its one exposed outline.
          outline: !continuousFramePeerGroupIds.has(group.id),
        })}
      </g>`,
    }];
  });

  const torsoStripItems = showStructuralLayers ? (() => {
    const torsoFace = rig.faces.find((face) => face.proceduralSurface === "torso");
    if (!torsoFace || !isGroupVisible(rig, torsoFace.groupId)) return [];
    const connection = torsoFace.proceduralConnection;
    if (connection?.start.type !== "peer-group" || connection.end.type !== "joint") return [];
    const shoulderPeerGroupId = connection.start.peerGroupId;
    const waistJointId = connection.end.jointId;
    const shoulderGroup = rig.peerGroups.find((group) => group.id === shoulderPeerGroupId);
    const waist = rig.joints.find((joint) => joint.id === waistJointId);
    if (!waist || !shoulderGroup || shoulderGroup.jointIds.length !== 2) return [];
    const left = rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[0]);
    const right = rig.joints.find((joint) => joint.id === shoulderGroup.jointIds[1]);
    if (!left || !right) return [];
    const waistCenter = getJointWorldTransform(rig, waist.id);
    const leftCenter = getJointWorldTransform(rig, left.id);
    const rightCenter = getJointWorldTransform(rig, right.id);
    const waistSpheres = jointCapsuleSpheres(waist.id);
    if (!waistSpheres) return [];
    const shoulderMidpoint = {
      x: (leftCenter.x + rightCenter.x) / 2,
      y: (leftCenter.y + rightCenter.y) / 2,
      z: (left.z + right.z) / 2,
    };
    const shoulderProjected = project(shoulderMidpoint, shoulderMidpoint.z);
    const waistProjected = project(waistCenter, waist.z);
    const connectionX = waistProjected.x - shoulderProjected.x;
    const connectionY = waistProjected.y - shoulderProjected.y;
    const connectionLength = Math.hypot(connectionX, connectionY);
    // The torso meets the inner edge of each outward shoulder capsule. Those
    // two inset sphere centres form the upper capsule for the connection.
    const shoulderDx = rightCenter.x - leftCenter.x;
    const shoulderDy = rightCenter.y - leftCenter.y;
    const shoulderDz = right.z - left.z;
    const shoulderDistance = Math.hypot(shoulderDx, shoulderDy, shoulderDz);
    if (shoulderDistance < 1e-9) return [];
    const torsoExpansion = torsoFace.torsoExpansion ?? { length: connectionLength / 2, forwardAngle: 7 };
    const normalize3 = (vector: Point3): Point3 => {
      const length = Math.hypot(vector.x, vector.y, vector.z);
      return length > 1e-9
        ? { x: vector.x / length, y: vector.y / length, z: vector.z / length }
        : { x: 0, y: 0, z: 0 };
    };
    const down = normalize3({
      x: waistCenter.x - shoulderMidpoint.x,
      y: waistCenter.y - shoulderMidpoint.y,
      z: waist.z - shoulderMidpoint.z,
    });
    const width = normalize3({ x: shoulderDx, y: shoulderDy, z: shoulderDz });
    let front = normalize3({
      x: width.y * down.z - width.z * down.y,
      y: width.z * down.x - width.x * down.z,
      z: width.x * down.y - width.y * down.x,
    });
    if (Math.hypot(front.x, front.y, front.z) < 1e-9) front = { x: 0, y: 0, z: 1 };
    if (front.z < 0) front = { x: -front.x, y: -front.y, z: -front.z };
    const expansionRadians = torsoExpansion.forwardAngle * Math.PI / 180;
    const lengthDirection = normalize3({
      x: down.x * Math.cos(expansionRadians) + front.x * Math.sin(expansionRadians),
      y: down.y * Math.cos(expansionRadians) + front.y * Math.sin(expansionRadians),
      z: down.z * Math.cos(expansionRadians) + front.z * Math.sin(expansionRadians),
    });
    const widthAxis = torsoExpansion.widthAxis ?? {
      mode: "centered" as const,
      negativeDistance: shoulderDistance / 2,
      positiveDistance: shoulderDistance / 2,
    };
    const lengthAxis = torsoExpansion.lengthAxis ?? {
      mode: "directional" as const,
      negativeDistance: 0,
      positiveDistance: torsoExpansion.length,
    };
    const rectanglePoint = (widthDistance: number, lengthDistance: number): Point3 => ({
      x: shoulderMidpoint.x + width.x * widthDistance + lengthDirection.x * lengthDistance,
      y: shoulderMidpoint.y + width.y * widthDistance + lengthDirection.y * lengthDistance,
      z: shoulderMidpoint.z + width.z * widthDistance + lengthDirection.z * lengthDistance,
    });
    const shoulderNegative3 = rectanglePoint(widthAxis.positiveDistance, -lengthAxis.negativeDistance);
    const shoulderPositive3 = rectanglePoint(-widthAxis.negativeDistance, -lengthAxis.negativeDistance);
    const chestPositive3 = rectanglePoint(-widthAxis.negativeDistance, lengthAxis.positiveDistance);
    const chestNegative3 = rectanglePoint(widthAxis.positiveDistance, lengthAxis.positiveDistance);
    const shoulderNegative = project(shoulderNegative3, shoulderNegative3.z);
    const shoulderPositive = project(shoulderPositive3, shoulderPositive3.z);
    const torsoChestPositive = project(chestPositive3, chestPositive3.z);
    const torsoChestNegative = project(chestNegative3, chestNegative3.z);
    const fixedFrontPoint = (sphere: CapsuleSphere) => {
      const modelPoint: Point3 = {
        x: sphere.center.x + front.x * sphere.radius,
        y: sphere.center.y + front.y * sphere.radius,
        z: sphere.center.z + front.z * sphere.radius,
      };
      return {
        point: project(modelPoint, modelPoint.z),
        depth: getCameraZ(rig, modelPoint, modelPoint.z),
      };
    };
    // These are model-space front vertices of the two waist spheres. The
    // previous screen-support query could swap sphere identity at a side view.
    const waistPositive = fixedFrontPoint(waistSpheres[0]);
    const waistNegative = fixedFrontPoint(waistSpheres[1]);
    const points = [
      shoulderNegative, shoulderPositive, torsoChestPositive,
      waistPositive.point, waistNegative.point, torsoChestNegative,
    ];
    const shoulderRectangleMidpoint = {
      x: (shoulderNegative3.x + shoulderPositive3.x) / 2,
      y: (shoulderNegative3.y + shoulderPositive3.y) / 2,
      z: (shoulderNegative3.z + shoulderPositive3.z) / 2,
    };
    const chestMidpoint = {
      x: (chestNegative3.x + chestPositive3.x) / 2,
      y: (chestNegative3.y + chestPositive3.y) / 2,
      z: (chestNegative3.z + chestPositive3.z) / 2,
    };
    const shoulderRectangleProjected = project(shoulderRectangleMidpoint, shoulderRectangleMidpoint.z);
    const chestProjected = project(chestMidpoint, chestMidpoint.z);
    torsoRectangleGuide = {
      faceId: torsoFace.id,
      corners: [shoulderNegative, shoulderPositive, torsoChestPositive, torsoChestNegative],
      shoulderCenter: shoulderRectangleProjected,
      chestCenter: chestProjected,
    };
    const sectionDepth = (spheres: readonly CapsuleSphere[]) => spheres.reduce((sum, sphere) =>
      sum + getCameraZ(rig, sphere.center, sphere.center.z) + sphere.radius, 0) / spheres.length;
    const cornerDepth = (point: Point3) => getCameraZ(rig, point, point.z);
    const shoulderFrontDepth = cornerDepth(shoulderRectangleMidpoint);
    const chestFrontDepth = cornerDepth(chestMidpoint);
    const waistFrontDepth = sectionDepth(waistSpheres);
    const torsoPatches = [
      {
        id: "torso-surface",
        points: [shoulderNegative, shoulderRectangleProjected, chestProjected, waistProjected,
          waistNegative.point, torsoChestNegative],
        depths: [cornerDepth(shoulderNegative3), shoulderFrontDepth,
          chestFrontDepth, waistFrontDepth, waistNegative.depth,
          cornerDepth(chestNegative3)],
      },
      {
        id: "torso-surface:opposite",
        points: [shoulderRectangleProjected, shoulderPositive, torsoChestPositive, waistPositive.point,
          waistProjected, chestProjected],
        depths: [shoulderFrontDepth, cornerDepth(shoulderPositive3),
          cornerDepth(chestPositive3), waistPositive.depth,
          waistFrontDepth, chestFrontDepth],
      },
    ].map((patch) => ({
      ...patch,
      depth: patch.depths.reduce((sum, depth) => sum + depth, 0) / patch.depths.length,
    }));
    const exportColor = escapeXml(resolveColor(rig, torsoFace.color, torsoFace.paletteId));
    const color = exportColor;
    const selected = viewState.selectedTarget === "face" && viewState.selectedFaceId === torsoFace.id ? " is-selected" : "";
    const depth = (renderedDepthOf(left.id) + renderedDepthOf(right.id) + renderedDepthOf(waist.id)) / 3;
    // The torso is emitted by this procedural pass rather than visibleFaces,
    // so register its actual six-point surface and depth patches here.  This
    // makes the rendered torso a normal occlusion candidate for every sphere,
    // tube and polygon instead of a direct-SVG exception.
    const rendersTorsoSurface = false;
    const registeredTorsoSurface = null;
    const waistCapsuleCircles = projectedJointCapsuleCircles(waist.id);
    const waistFramePoints = waistCapsuleCircles
      ? getOuterPoints(waistCapsuleCircles.flatMap((circle) => sampleCircle(circle)))
      : sampleCircle(projectedJointCircle(waist.id));
    torsoConnectionSurfaces.push({ id: "joint:waist", points: waistFramePoints });
    const chestSection = shoulderGroup.derivedCapsules?.find((section) => section.id === "chest-band");
    const torsoItem = {
      id: "torso-surface", groupId: torsoFace.groupId, order: getFaceOrder(rig, torsoFace),
      // Patch maxima are used by the sampled mask pass.  Using that frontmost
      // value as this whole item's painter depth makes the torso cover every
      // overlapping capsule before its local mask can reveal the near side.
      depth,
      markup: registeredTorsoSurface ? `<g class="body-face-item procedural-surface-item" data-render-surface="face:${escapeXml(torsoFace.id)}" data-render-primitive="face" data-vector-path="closed">
        <polygon display="none" aria-hidden="true" data-face-id="${escapeXml(torsoFace.id)}" data-torso-surface data-torso-depth-patches="2" data-torso-expansion="${torsoExpansion.length},${torsoExpansion.forwardAngle}" data-torso-width-axis="${widthAxis.mode},${widthAxis.negativeDistance},${widthAxis.positiveDistance}" data-torso-length-axis="${lengthAxis.mode},${lengthAxis.negativeDistance},${lengthAxis.positiveDistance}" points="${points.map((point) => `${point.x},${point.y}`).join(" ")}" />
        ${emitRegisteredSurface(registeredTorsoSurface, {
          fill: color,
          fillClass: `body-face${selected}`,
          fillAttributes: ` data-face-id="${escapeXml(torsoFace.id)}" data-torso-depth-patches="2"`,
          // The torso frame is continuous with the registered connection
          // sheets below. Its exposed boundary is emitted once after every
          // frame sheet has been collected, rather than turning this patch's
          // perimeter into an internal anatomical line.
          outline: false,
        })}
      </g>` : "",
    };
    if (!chestSection) {
      return [torsoItem];
    }
    const axis = { x: shoulderDx / shoulderDistance, y: shoulderDy / shoulderDistance, z: shoulderDz / shoulderDistance };
    // Derived capsule offsets live in the torso frame, not in the fixed
    // canvas/world frame.  This keeps the chest section attached when the
    // upper body rotates: X follows the shoulder band, Y follows the
    // shoulder-to-waist direction, and Z is their perpendicular depth axis.
    const torsoDx = waistCenter.x - shoulderMidpoint.x;
    const torsoDy = waistCenter.y - shoulderMidpoint.y;
    const torsoDz = waist.z - shoulderMidpoint.z;
    const torsoLength = Math.hypot(torsoDx, torsoDy, torsoDz);
    const torsoAxis = torsoLength > 1e-9
      ? { x: torsoDx / torsoLength, y: torsoDy / torsoLength, z: torsoDz / torsoLength }
      : { x: 0, y: 1, z: 0 };
    const rawDepthAxis = {
      x: axis.y * torsoAxis.z - axis.z * torsoAxis.y,
      y: axis.z * torsoAxis.x - axis.x * torsoAxis.z,
      z: axis.x * torsoAxis.y - axis.y * torsoAxis.x,
    };
    const depthLength = Math.hypot(rawDepthAxis.x, rawDepthAxis.y, rawDepthAxis.z);
    const depthAxis = depthLength > 1e-9
      ? { x: rawDepthAxis.x / depthLength, y: rawDepthAxis.y / depthLength, z: rawDepthAxis.z / depthLength }
      : { x: 0, y: 0, z: 1 };
    const center = {
      x: shoulderMidpoint.x + axis.x * chestSection.offset.x + torsoAxis.x * chestSection.offset.y + depthAxis.x * chestSection.offset.z,
      y: shoulderMidpoint.y + axis.y * chestSection.offset.x + torsoAxis.y * chestSection.offset.y + depthAxis.y * chestSection.offset.z,
      z: shoulderMidpoint.z + axis.z * chestSection.offset.x + torsoAxis.z * chestSection.offset.y + depthAxis.z * chestSection.offset.z,
    };
    const chestStart = {
      x: center.x - axis.x * chestSection.negativeDistance,
      y: center.y - axis.y * chestSection.negativeDistance,
      z: center.z - axis.z * chestSection.negativeDistance,
    };
    const chestEnd = {
      x: center.x + axis.x * chestSection.positiveDistance,
      y: center.y + axis.y * chestSection.positiveDistance,
      z: center.z + axis.z * chestSection.positiveDistance,
    };
    // Derived bands use the same 3D ring sections as limb and peer capsules.
    // Their hull now comes from true camera-facing end sections, rather than
    // from two 2D projected circles.
    const chestGeometry = getProjectedTubeGeometry(
      rig, chestStart, chestEnd, chestSection.radius, chestSection.radius,
    );
    if (!chestGeometry) return [torsoItem];
    const chestRenderSurfaces = requireRegisteredCapsuleSurfaceSet(chestSection.id);
    const chestColor = exportColor;
    // chest-band is a structural capsule in the torso frame. Keep its three
    // primitive surfaces available to the depth pass, but include their
    // visible boundary in the same continuous-frame union as the sheets.
    if (chestSection.visible !== false) {
      torsoConnectionSurfaces.push(
        ...(chestSection.tubeVisible === false ? [] : [{ id: chestRenderSurfaces.tube.id, points: chestRenderSurfaces.tube.points }]),
        { id: chestRenderSurfaces.startSphere.id, points: sampleCircle({ center: chestRenderSurfaces.startSphere.center, radius: chestRenderSurfaces.startSphere.projectedRadius }) },
        { id: chestRenderSurfaces.endSphere.id, points: sampleCircle({ center: chestRenderSurfaces.endSphere.center, radius: chestRenderSurfaces.endSphere.projectedRadius }) },
      );
    }
    const chestEndpointCircles = [chestRenderSurfaces.startSphere, chestRenderSurfaces.endSphere]
      .map((surface) => ({ center: surface.center, radius: surface.projectedRadius }));
    // A capsule is a tube joined to two spheres. The tube's ring sections are
    // used only for its own 3D side surface; the torso silhouette must use
    // the two virtual-joint spheres as its real endpoints.
    const hull = getOuterPoints(chestEndpointCircles.flatMap((circle) => sampleCircle(circle)));
    if (hull.length < 3) return [torsoItem];
    // The capsule hull remains a camera-facing silhouette, but face vertices
    // stay attached to fixed model-space front points on its endpoint spheres.
    const chestBandNegativeFront3: Point3 = {
      x: chestEnd.x + front.x * chestSection.radius,
      y: chestEnd.y + front.y * chestSection.radius,
      z: chestEnd.z + front.z * chestSection.radius,
    };
    const chestBandPositiveFront3: Point3 = {
      x: chestStart.x + front.x * chestSection.radius,
      y: chestStart.y + front.y * chestSection.radius,
      z: chestStart.z + front.z * chestSection.radius,
    };
    const chestNegative = project(chestBandNegativeFront3, chestBandNegativeFront3.z);
    const chestPositive = project(chestBandPositiveFront3, chestBandPositiveFront3.z);
    const lowerPoints = [chestNegative, chestPositive, points[2], points[3]];
    const hullPoints = hull.map((point) => `${point.x},${point.y}`).join(" ");
    const chestSelected = viewState.selectedTarget === "joint" && viewState.selectedDerivedCapsuleId === chestSection.id;
    const chestSelectable = chestSection.selectionEnabled !== false;
    const chestCenter = projectSphereCircle(rig, center, center.z, 1).center;
    const chestAxisLength = Math.hypot(chestPositive.x - chestNegative.x, chestPositive.y - chestNegative.y) || 1;
    const chestAxisX = (chestPositive.x - chestNegative.x) / chestAxisLength;
    const chestAxisY = (chestPositive.y - chestNegative.y) / chestAxisLength;
    const shoulderChestTubeItems = [0, 1].flatMap((index) => {
      const surface = registeredConnectionTubes.get(`shoulder-chest-tube:${index}`);
      if (!surface) return [];
      torsoConnectionSurfaces.push({ id: surface.id, points: surface.points });
      return [{
        id: surface.id,
        groupId: surface.groupId,
        connectionGroupId: "shoulder-chest",
        vectorPriority: vectorPaintPriority(surface),
        order: surface.order,
        depth: (surface.startDepth + surface.endDepth) / 2,
        markup: `<g class="body-face-item torso-connection-tube" data-render-surface="${surface.id}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}"${tubeOcclusionMaskIds.has(surface.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(surface.id)})"` : ""}>
          ${emitRegisteredSurface(surface, { fill: exportColor, fillAttributes: ` data-face-id="${escapeXml(torsoFace.id)}" data-shoulder-chest-tube="${index}"`, outline: false })}
        </g>`,
      }];
    });
    const shoulderChestSurfaceItem = (() => {
      const surface = registeredConnectionSurfaces.get("shoulder-chest-surface");
      if (!surface) return [];
      const depth = surfaceDepthRange(surface).max;
      torsoConnectionSurfaces.push({ id: surface.id, points: surface.points });
      // This uses the same occluder registry as the other procedural
      // polygons, so joint outlines acknowledge the registered centre area.
      addConnectionSurfaceOccluders(surface);
      return [{
        id: surface.id,
        groupId: surface.groupId,
        connectionGroupId: "shoulder-chest",
        vectorPriority: vectorPaintPriority(surface),
        order: surface.order,
        depth,
        markup: `<g class="body-face-item torso-connection-surface" data-render-surface="${surface.id}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}">
          ${emitRegisteredSurface(surface, { fill: exportColor, fillAttributes: ` data-face-id="${escapeXml(torsoFace.id)}" data-shoulder-chest-surface`, outline: false })}
        </g>`,
      }];
    })();
    const chestWaistTubeItems = [0, 1].flatMap((index) => {
      const surface = registeredConnectionTubes.get(`chest-waist-tube:${index}`);
      if (!surface) return [];
      torsoConnectionSurfaces.push({ id: surface.id, points: surface.points });
      return [{
        id: surface.id,
        groupId: surface.groupId,
        connectionGroupId: "chest-waist",
        vectorPriority: vectorPaintPriority(surface),
        order: surface.order,
        depth: (surface.startDepth + surface.endDepth) / 2,
        markup: `<g class="body-face-item torso-connection-tube" data-render-surface="${surface.id}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}"${tubeOcclusionMaskIds.has(surface.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(surface.id)})"` : ""}>
          ${emitRegisteredSurface(surface, { fill: exportColor, fillAttributes: ` data-face-id="${escapeXml(torsoFace.id)}" data-chest-waist-tube="${index}"`, outline: false })}
        </g>`,
      }];
    });
    const chestWaistSurfaceItem = (() => {
      const surface = registeredConnectionSurfaces.get("chest-waist-surface");
      if (!surface) return [];
      const depth = surfaceDepthRange(surface).max;
      torsoConnectionSurfaces.push({ id: surface.id, points: surface.points });
      addConnectionSurfaceOccluders(surface);
      return [{
        id: surface.id,
        groupId: surface.groupId,
        connectionGroupId: "chest-waist",
        vectorPriority: vectorPaintPriority(surface),
        order: surface.order,
        depth,
        markup: `<g class="body-face-item torso-connection-surface" data-render-surface="${surface.id}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}">
          ${emitRegisteredSurface(surface, { fill: exportColor, fillAttributes: ` data-face-id="${escapeXml(torsoFace.id)}" data-chest-waist-surface`, outline: false })}
        </g>`,
      }];
    })();
    const chestTubeItem = {
      id: "derived-capsule:chest-band:tube", groupId: torsoFace.groupId, order: getFaceOrder(rig, torsoFace) + .02,
      depth: (chestGeometry.startCenterDepth + chestGeometry.endCenterDepth) / 2,
      markup: `<g class="body-face-item derived-capsule-item" data-render-surface="${escapeXml(chestRenderSurfaces.tube.id)}" data-render-primitive="${renderPrimitiveOf(chestRenderSurfaces.tube)}" data-vector-path="${vectorPathKind(chestRenderSurfaces.tube)}"${tubeOcclusionMaskIds.has(chestRenderSurfaces.tube.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(chestRenderSurfaces.tube.id)})"` : ""}>
        ${emitRegisteredSurface(chestRenderSurfaces.tube, {
          fill: chestColor,
          fillClass: `body-face${chestSelected ? " is-selected" : ""}`,
          fillAttributes: chestSelectable ? ` data-derived-capsule="${escapeXml(chestSection.id)}" data-derived-capsule-surface="chest-band" data-peer-group-id="${escapeXml(shoulderGroup.id)}"` : "",
          outline: false,
        })}
        ${chestSelected ? `<g class="derived-capsule-controls">
          <line class="derived-capsule-link" x1="${shoulderProjected.x}" y1="${shoulderProjected.y}" x2="${chestCenter.x}" y2="${chestCenter.y}" />
          <polygon class="derived-capsule-guide" data-derived-capsule="${escapeXml(chestSection.id)}" data-peer-group-id="${escapeXml(shoulderGroup.id)}" points="${hullPoints}" />
          <circle class="derived-capsule-handle" data-derived-capsule-handle data-derived-handle="negative" data-derived-axis-x="${chestAxisX}" data-derived-axis-y="${chestAxisY}" data-derived-capsule="${escapeXml(chestSection.id)}" data-peer-group-id="${escapeXml(shoulderGroup.id)}" cx="${chestNegative.x}" cy="${chestNegative.y}" r="7" />
          <circle class="derived-capsule-handle" data-derived-capsule-handle data-derived-handle="positive" data-derived-axis-x="${chestAxisX}" data-derived-axis-y="${chestAxisY}" data-derived-capsule="${escapeXml(chestSection.id)}" data-peer-group-id="${escapeXml(shoulderGroup.id)}" cx="${chestPositive.x}" cy="${chestPositive.y}" r="7" />
          <circle class="derived-capsule-handle is-center" data-derived-capsule-handle data-derived-handle="gap" data-derived-capsule="${escapeXml(chestSection.id)}" data-peer-group-id="${escapeXml(shoulderGroup.id)}" cx="${chestCenter.x}" cy="${chestCenter.y}" r="8" />
        </g>` : ""}
      </g>`,
    };
    const chestSphereItems = chestEndpointCircles.map((_, index) => {
      const surface = index === 0 ? chestRenderSurfaces.startSphere : chestRenderSurfaces.endSphere;
      return {
      id: `derived-capsule:chest-band:sphere:${index}`, groupId: torsoFace.groupId, order: getFaceOrder(rig, torsoFace) + .021,
      depth: (index === 0 ? chestGeometry.startCenterDepth : chestGeometry.endCenterDepth) + chestSection.radius,
      markup: `<g class="body-face-item derived-capsule-item" data-render-surface="${surface.id}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}"${sphereSurfaceOcclusionMaskIds.has(surface.id) ? ` mask="url(#${sphereSurfaceOcclusionMaskIds.get(surface.id)})"` : ""}>
        ${emitRegisteredSurface(surface, {
          fill: chestColor,
          fillClass: `body-face${chestSelected ? " is-selected" : ""}`,
          fillAttributes: chestSelectable ? ` data-derived-capsule="${escapeXml(chestSection.id)}" data-derived-capsule-endpoint="${index}" data-peer-group-id="${escapeXml(shoulderGroup.id)}"` : "",
          outline: false,
        })}
      </g>`,
      };
    });
    // A derived capsule may intentionally omit its bridge. This leaves two
    // ordinary projected spheres that inherit the same torso frame, depth,
    // selection and data ownership as any other capsule section.
    const endpointOnlyItems = (shoulderGroup.derivedCapsules ?? [])
      // chest-band is the torso's structural section and already renders in
      // the dedicated torso pass above. All other derived sections (such as
      // breast-band) share the generic capsule renderer below.
      .filter((section) => section.id !== chestSection.id && section.visible !== false)
      .flatMap((section) => {
        const parentCenter = section.parentSectionId === chestSection.id ? center : shoulderMidpoint;
        const sectionCenter = {
          x: parentCenter.x + axis.x * section.offset.x + torsoAxis.x * section.offset.y + depthAxis.x * section.offset.z,
          y: parentCenter.y + axis.y * section.offset.x + torsoAxis.y * section.offset.y + depthAxis.y * section.offset.z,
          z: parentCenter.z + axis.z * section.offset.x + torsoAxis.z * section.offset.y + depthAxis.z * section.offset.z,
        };
        const selected = viewState.selectedTarget === "joint" && viewState.selectedDerivedCapsuleId === section.id;
        const selectable = section.selectionEnabled !== false;
        const start = {
          x: sectionCenter.x - axis.x * section.negativeDistance,
          y: sectionCenter.y - axis.y * section.negativeDistance,
          z: sectionCenter.z - axis.z * section.negativeDistance,
        };
        const end = {
          x: sectionCenter.x + axis.x * section.positiveDistance,
          y: sectionCenter.y + axis.y * section.positiveDistance,
          z: sectionCenter.z + axis.z * section.positiveDistance,
        };
        const geometry = getProjectedTubeGeometry(rig, start, end, section.radius, section.radius);
        if (!geometry) return [];
          const renderSurfaces = requireRegisteredCapsuleSurfaceSet(section.id);
          const sectionColor = exportColor;
          const tubeItem = {
            id: `derived-capsule:${section.id}:tube`,
            groupId: torsoFace.groupId,
            order: getFaceOrder(rig, torsoFace) + .03,
            depth: (geometry.startCenterDepth + geometry.endCenterDepth) / 2,
            markup: `<g class="body-face-item derived-capsule-item" data-render-surface="${escapeXml(renderSurfaces.tube.id)}" data-render-primitive="${renderPrimitiveOf(renderSurfaces.tube)}" data-vector-path="${vectorPathKind(renderSurfaces.tube)}"${tubeOcclusionMaskIds.has(renderSurfaces.tube.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(renderSurfaces.tube.id)})"` : ""}>
              ${emitRegisteredSurface(renderSurfaces.tube, {
                fill: sectionColor,
                fillClass: `body-face${selected ? " is-selected" : ""}`,
                fillAttributes: selectable ? ` data-derived-capsule="${escapeXml(section.id)}" data-derived-capsule-surface="${escapeXml(section.id)}" data-peer-group-id="${escapeXml(shoulderGroup.id)}"` : "",
                outlineAttributes: ` data-derived-capsule-outline="${escapeXml(section.id)}"`,
                outline: true,
              })}
            </g>`,
          };
          const sphereItems = [renderSurfaces.startSphere, renderSurfaces.endSphere].map((surface, index) => ({
            id: `derived-capsule:${section.id}:sphere:${index}`,
            groupId: torsoFace.groupId,
            order: getFaceOrder(rig, torsoFace) + .031,
            depth: (index === 0 ? geometry.startCenterDepth : geometry.endCenterDepth) + section.radius,
            markup: `<g class="body-face-item derived-capsule-item" data-render-surface="${surface.id}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}"${sphereSurfaceOcclusionMaskIds.has(surface.id) ? ` mask="url(#${sphereSurfaceOcclusionMaskIds.get(surface.id)})"` : ""}>
              ${emitRegisteredSurface(surface, {
                fill: sectionColor,
                fillClass: `body-face${selected ? " is-selected" : ""}`,
                fillAttributes: selectable ? ` data-derived-capsule="${escapeXml(section.id)}" data-derived-capsule-endpoint="${index}" data-peer-group-id="${escapeXml(shoulderGroup.id)}"` : "",
                outlineAttributes: ` data-derived-capsule-outline="${escapeXml(section.id)}"`,
                outline: true,
              })}
            </g>`,
          }));
          return section.tubeVisible === false ? sphereItems : [tubeItem, ...sphereItems];
      });
    const visibleChestSpheres = chestSection.visible === false ? [] : chestSphereItems;
    const visibleChestTube = chestSection.visible === false ? [] : [chestTubeItem];
    if (!rendersTorsoSurface) return [
      // `face:torso` is only an editor control frame, but these two
      // trapezoids are authored from its actual sphere/tube frame contacts.
      // Keep them in the body output independently of the control frame.
      ...shoulderChestSurfaceItem, ...shoulderChestTubeItems,
      ...chestWaistSurfaceItem, ...chestWaistTubeItems,
      ...visibleChestTube, ...visibleChestSpheres, ...endpointOnlyItems,
    ];
    return chestSection.tubeVisible === false
      ? [torsoItem, ...visibleChestSpheres, ...endpointOnlyItems]
      : [torsoItem, ...shoulderChestSurfaceItem, ...shoulderChestTubeItems, ...chestWaistSurfaceItem, ...chestWaistTubeItems, ...visibleChestTube, ...visibleChestSpheres, ...endpointOnlyItems];
  })() : [];

  const waistHipStripItems = showStructuralLayers ? (() => {
    const face = rig.faces.find((candidate) => candidate.proceduralSurface === "waist-hip");
    if (!face || !isGroupVisible(rig, face.groupId)) return [];
    const connection = face?.proceduralConnection;
    if (connection?.start.type !== "joint" || connection.end.type !== "peer-group") return [];
    const waistJointId = connection.start.jointId;
    const hipPeerGroupId = connection.end.peerGroupId;
    const waist = rig.joints.find((joint) => joint.id === waistJointId);
    const hipGroup = rig.peerGroups.find((group) => group.id === hipPeerGroupId && group.virtualCapsule);
    if (!waist || !hipGroup || hipGroup.jointIds.length !== 2) return [];
    const firstHip = rig.joints.find((joint) => joint.id === hipGroup.jointIds[0]);
    const secondHip = rig.joints.find((joint) => joint.id === hipGroup.jointIds[1]);
    if (!firstHip || !secondHip) return [];
    const rendersWaistHipSurface = screenFaceVisible(face);
    if (!rendersWaistHipSurface) {
      const fill = escapeXml(resolveColor(rig, face.color, face.paletteId));
      return [0, 1].flatMap((index) => {
        const tube = registeredConnectionTubes.get(`waist-hip-tube:${index}`);
        if (!tube) return [];
        return [{
          id: tube.id, groupId: tube.groupId, order: tube.order,
          depth: (tube.startDepth + tube.endDepth) / 2,
          markup: `<g class="body-face-item torso-connection-tube" data-render-surface="${tube.id}" data-render-primitive="${renderPrimitiveOf(tube)}" data-vector-path="${vectorPathKind(tube)}"${tubeOcclusionMaskIds.has(tube.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(tube.id)})"` : ""}>
            ${emitRegisteredSurface(tube, { fill, fillAttributes: ` data-face-id="${escapeXml(face.id)}" data-waist-hip-tube="${index}"`, outline: true })}
          </g>`,
        }];
      });
    }
    const registeredSurface = registeredConnectionSurfaces.get("waist-hip-surface");
    if (registeredSurface) {
      const exportColor = escapeXml(resolveColor(rig, face.color, face.paletteId));
      const selected = viewState.selectedTarget === "face" && viewState.selectedFaceId === face.id ? " is-selected" : "";
      const depth = surfaceDepthRange(registeredSurface).max;
      addConnectionSurfaceOccluders(registeredSurface);
      torsoConnectionSurfaces.push({ id: registeredSurface.id, points: registeredSurface.points });
      const tubeItems = [0, 1].flatMap((index) => {
        const tube = registeredConnectionTubes.get(`waist-hip-tube:${index}`);
        if (!tube) return [];
        torsoConnectionSurfaces.push({ id: tube.id, points: tube.points });
        // Render the registered geometry directly; depth and SVG output now
        // share the same winding and surface record.
        return [{
          id: tube.id,
          groupId: tube.groupId,
          connectionGroupId: "waist-hip",
          vectorPriority: vectorPaintPriority(tube),
          order: tube.order,
          depth: (tube.startDepth + tube.endDepth) / 2,
          markup: `<g class="body-face-item torso-connection-tube" data-render-surface="${tube.id}" data-render-primitive="${renderPrimitiveOf(tube)}" data-vector-path="${vectorPathKind(tube)}"${tubeOcclusionMaskIds.has(tube.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(tube.id)})"` : ""}>
            ${emitRegisteredSurface(tube, { fill: exportColor, fillClass: `body-face${selected}`, fillAttributes: ` data-face-id="${escapeXml(face.id)}" data-waist-hip-tube="${index}"`, outline: false })}
          </g>`,
        }];
      });
      return [{
        id: registeredSurface.id,
        groupId: registeredSurface.groupId,
        connectionGroupId: "waist-hip",
        vectorPriority: vectorPaintPriority(registeredSurface),
        order: registeredSurface.order,
        depth,
        markup: `<g class="body-face-item torso-connection-surface" data-render-surface="${registeredSurface.id}" data-render-primitive="${renderPrimitiveOf(registeredSurface)}" data-vector-path="${vectorPathKind(registeredSurface)}">
          ${emitRegisteredSurface(registeredSurface, { fill: exportColor, fillClass: `body-face${selected}`, fillAttributes: ` data-face-id="${escapeXml(face.id)}" data-waist-hip-surface data-waist-hip-center`, outline: false })}
        </g>`,
      }, ...tubeItems];
    }
    // A disabled or unavailable centre face must not resurrect the previous
    // direct-SVG polygon. Its independently enabled boundary tubes remain.
    const fill = escapeXml(resolveColor(rig, face.color, face.paletteId));
    return [0, 1].flatMap((index) => {
      const tube = registeredConnectionTubes.get(`waist-hip-tube:${index}`);
      if (!tube) return [];
      return [{
        id: tube.id, groupId: tube.groupId, order: tube.order,
        depth: (tube.startDepth + tube.endDepth) / 2,
        markup: `<g class="body-face-item torso-connection-tube" data-render-surface="${tube.id}" data-render-primitive="${renderPrimitiveOf(tube)}" data-vector-path="${vectorPathKind(tube)}"${tubeOcclusionMaskIds.has(tube.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(tube.id)})"` : ""}>
          ${emitRegisteredSurface(tube, { fill, fillAttributes: ` data-face-id="${escapeXml(face.id)}" data-waist-hip-tube="${index}"`, outline: true })}
        </g>`,
      }];
    });
  })() : [];

  // Procedural polygon patches participate in the same local-depth rule as
  // spheres and tubes. Anatomical names and torso membership do not remove a
  // registered surface from this comparison; only a tube's own endpoint
  // identity is excluded earlier when its seamless capsule join is built.
  const polygonTubeOcclusionMaskIds = new Map<string, string>();
  const polygonTubeOcclusionMaskDefs: string[] = [];
  for (const target of (masksEnabled ? limbSurfaces : [])) {
    const occlusionPolygons: Array<{ id: string; points: Point[]; region?: "start-cap" | "end-cap" }> = [];
    for (const candidate of connectionSurfaceOccluders) {
      // Peer capsules are already registered as TubeRenderSurface entries and
      // handled by the common tube/tube depth pass.  Recasting one as a
      // polygon here applies a second, differently sampled mask to the same
      // overlap and can leave a wedge at the neck/shoulder-band junction.
      if (limbSurfaces.some((tube) => tube.id === candidate.id || tube.label === candidate.id)) continue;
      const registeredCandidate = registeredSurfaces.get(candidate.id);
      if (!registeredCandidate || registeredCandidate.kind !== "polygon") continue;
      const polygon: PolygonRenderSurface = {
        kind: "polygon",
        id: candidate.id,
        points: candidate.points,
        patches: [{
          id: candidate.id, points: candidate.points, depth: candidate.depth,
          ...(candidate.depths ? { depths: candidate.depths } : {}),
        }],
        jointIds: candidate.jointIds,
        groupId: candidate.groupId,
        order: candidate.order,
        bounds: boundsOf(candidate.points),
      };
      if (!canSurfaceOcclude(target, registeredCandidate) || !canOcclude(target, polygon)) continue;
      const candidateIsInFront = (point: Point, targetDepth: number) => {
        const candidateDepth = surfaceDepthAt(polygon, point);
        if (candidateDepth === null) return false;
        const difference = candidateDepth - targetDepth;
        if (Math.abs(difference) > 1e-5) return difference > 0;
        return compareItemStackOrder(rig, {
          groupId: target.groupId, order: target.order, depth: targetDepth,
        }, {
          groupId: candidate.groupId, order: candidate.order, depth: candidateDepth,
        }) < 0;
      };
      const sideSlices: Array<{ left: Point; right: Point } | null> = [];
      const longitudinalSteps = 28;
      const crossSteps = 20;
      const sideHidden = (point: Point) => {
        const depth = surfaceDepthAt(target, point, "tube-side");
        return depth !== null && candidateIsInFront(point, depth);
      };
      for (let step = 0; step <= longitudinalSteps; step += 1) {
        const amount = step / longitudinalSteps;
        const edgeA = lerpPoint(target.points[0], target.points[1], amount);
        const edgeB = lerpPoint(target.points[3], target.points[2], amount);
        const samples = Array.from({ length: crossSteps + 1 }, (_, index) => {
          const cross = index / crossSteps;
          const point = lerpPoint(edgeA, edgeB, cross);
          return { cross, point, hidden: sideHidden(point) };
        });
        const hiddenIndexes = samples.flatMap((sample, index) => sample.hidden ? [index] : []);
        if (!hiddenIndexes.length) {
          sideSlices.push(null);
          continue;
        }
        const boundary = (outside: number, inside: number) => {
          let outsideCross = samples[outside]?.cross ?? samples[inside].cross;
          let insideCross = samples[inside].cross;
          for (let iteration = 0; iteration < 7; iteration += 1) {
            const middle = (outsideCross + insideCross) / 2;
            const point = lerpPoint(edgeA, edgeB, middle);
            if (sideHidden(point)) insideCross = middle;
            else outsideCross = middle;
          }
          return lerpPoint(edgeA, edgeB, insideCross);
        };
        const first = hiddenIndexes[0];
        const last = hiddenIndexes[hiddenIndexes.length - 1];
        sideSlices.push({
          left: first === 0 ? samples[first].point : boundary(first - 1, first),
          right: last === crossSteps ? samples[last].point : boundary(last + 1, last),
        });
      }
      let sideSegment: Array<{ left: Point; right: Point }> = [];
      for (const slice of [...sideSlices, null]) {
        if (slice) {
          sideSegment.push(slice);
          continue;
        }
        if (sideSegment.length >= 2) occlusionPolygons.push({
          id: candidate.id,
          points: [...sideSegment.map(({ left }) => left), ...sideSegment.map(({ right }) => right).reverse()],
        });
        sideSegment = [];
      }
      for (const capEnd of ["start", "end"] as const) {
        const cap = capEnd === "start" ? target.startCap : target.endCap;
        if (!cap) continue;
        const capSlices: Array<{ left: Point; right: Point } | null> = [];
        const capSteps = 24;
        const capHidden = (point: Point) => {
          const depth = surfaceDepthAt(target, point, capEnd === "start" ? "tube-start-cap" : "tube-end-cap");
          return depth !== null && candidateIsInFront(point, depth);
        };
        for (let yStep = 0; yStep <= capSteps; yStep += 1) {
          const y = cap.bounds.minY + (cap.bounds.maxY - cap.bounds.minY) * yStep / capSteps;
          const samples = Array.from({ length: capSteps + 1 }, (_, index) => {
            const amount = index / capSteps;
            const point = {
              x: cap.bounds.minX + (cap.bounds.maxX - cap.bounds.minX) * amount,
              y,
            };
            return { amount, point, hidden: capHidden(point) };
          });
          const hiddenIndexes = samples.flatMap((sample, index) => sample.hidden ? [index] : []);
          if (!hiddenIndexes.length) {
            capSlices.push(null);
            continue;
          }
          const first = hiddenIndexes[0];
          const last = hiddenIndexes[hiddenIndexes.length - 1];
          capSlices.push({ left: samples[first].point, right: samples[last].point });
        }
        let capSegment: Array<{ left: Point; right: Point }> = [];
        for (const slice of [...capSlices, null]) {
          if (slice) {
            capSegment.push(slice);
            continue;
          }
          if (capSegment.length >= 2) occlusionPolygons.push({
            id: candidate.id,
            region: `${capEnd}-cap`,
            points: [...capSegment.map(({ left }) => left), ...capSegment.map(({ right }) => right).reverse()],
          });
          capSegment = [];
        }
      }
    }
    if (!occlusionPolygons.length) continue;
    const diagnosticId = tubeDiagnosticId(target);
    const maskId = `polygon-tube-occlusion-mask-${diagnosticId}`;
    polygonTubeOcclusionMaskIds.set(target.id, maskId);
    polygonTubeOcclusionMaskDefs.push(`<mask id="${escapeXml(maskId)}" data-polygon-tube-occlusion-face-id="${escapeXml(diagnosticId)}" data-surface-visibility-id="${escapeXml(target.id)}" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4600" height="4780" mask-type="luminance">
      <rect x="-2000" y="-2000" width="4600" height="4780" fill="#fff" />
      ${occlusionPolygons.map((polygon) => `<polygon data-polygon-depth-occluder="${escapeXml(polygon.id)}"${polygon.region ? ` data-tube-cap-occluder="${polygon.region === "start-cap" ? "start" : "end"}"` : ""} points="${polygon.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="#000" />`).join("")}
    </mask>`);
  }

  const faceItems = visibleFaces.map(({ face, surfaceId, frameSurfaceSide, frameClipped, points }) => {
    const parentChildCapsule = rig.peerGroups.find((group) => group.relationship === "parent-child"
      && group.virtualCapsule && group.interactionMode !== "joints"
      && group.virtualCapsuleDisplay === "joints" && group.sourceFaceId === face.id);
    // Camera-facing limbs were registered before mask construction.  Plain
    // polygon faces are materialized as the same face primitive here, so the
    // emitter never has a separate tube-vs-polygon SVG rule.
    const surface = face.cameraFacingLimb
      ? registeredCapsuleSurfaceSets.get(`face:${face.id}`)?.tube
        ?? requireRegisteredSurface(surfaceId)
      : requireRegisteredSurface(surfaceId);
    const hasConnectedTubeOutline = surface.kind === "tube" && connectedTubeOutlinePaths.has(surface.id);
    const outlinePath = face.frameTriangle || lowerHeadContinuousSurfaceIds.has(surface.id) ? "" : surface.kind === "tube"
      ? hasConnectedTubeOutline
        ? connectedTubeOutlinePaths.get(surface.id) ?? ""
        : connectionOutlinePath(surface.points, "limb")
      : points.map((point, index) => {
          const nextIndex = (index + 1) % points.length;
          const nextPoint = points[nextIndex];
          if (face.hiddenOutlineEdges?.includes(index)) return "";
          const sharedGroupEdge = face.vertices.length === points.length && visibleFaces.some(({ face: candidate }) => (
            candidate.id !== face.id
            && candidate.groupId === face.groupId
            && hasMatchingEdge(candidate, face.vertices[index], face.vertices[nextIndex])
          ));
          if (sharedGroupEdge) return "";
          return `M ${point.x} ${point.y} L ${nextPoint.x} ${nextPoint.y}`;
        }).filter(Boolean).join(" ");
    const outlineMarkup = !outlinePath ? "" : `<path class="body-face-outline"${hasConnectedTubeOutline ? " data-connected-sphere-tube-outline" : ""} data-face-outline-id="${escapeXml(face.id)}" d="${outlinePath}"${connectedSphereOutlineMaskIds.has(face.id) ? ` mask="url(#${connectedSphereOutlineMaskIds.get(face.id)})"` : ""} />`;
    const polygonMask = polygonTubeOcclusionMaskIds.get(surface.id);
    const fill = resolveColor(rig, face.color, face.paletteId);
    const fillClass = `body-face${viewState.selectedTarget === "face" && face.id === viewState.selectedFaceId ? " is-selected" : ""}`;
    const fillAttributes = ` data-face-id="${escapeXml(face.id)}"${frameSurfaceSide ? ` data-frame-surface-side="${frameSurfaceSide}"` : ""}${frameClipped ? " data-adjacent-frame-clipped" : ""}${parentChildCapsule ? ` data-peer-capsule data-peer-group-id="${escapeXml(parentChildCapsule.id)}"` : ""}`;
    const tubeMarkup = `<g${tubeOcclusionMaskIds.has(surface.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(surface.id)})"` : ""}>
      ${emitRegisteredSurface(surface, {
        fill, fillClass, fillAttributes,
        outline: false,
        tubeParts: surface.kind === "tube" ? "side" : "all",
      })}
      ${outlineMarkup}
    </g>`;
    const capMarkup = surface.kind !== "tube" ? "" : `<g${tubeOcclusionMaskIds.has(surface.id) ? ` mask="url(#${tubeOcclusionMaskIds.get(surface.id)})"` : ""}>
      ${emitRegisteredSurface(surface, { fill, fillClass, fillAttributes, outline: false, tubeParts: "caps" })}
    </g>`;
    return {
      id: surfaceId,
      sourceFaceId: face.id,
      groupId: face.groupId,
      order: getFaceOrder(rig, face),
      markup: `<g class="body-face-item" data-render-surface="${escapeXml(surface.id)}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}"${surfaceOcclusionMaskIds.has(surface.id) ? ` mask="url(#${surfaceOcclusionMaskIds.get(surface.id)})"` : ""}>
        ${polygonMask ? `<g mask="url(#${polygonMask})">${tubeMarkup}</g>` : tubeMarkup}
      </g>${capMarkup ? (polygonMask ? `<g mask="url(#${polygonMask})">${capMarkup}</g>` : capMarkup) : ""}`,
    };
  });

  // A connected frame is composed from several independently registered
  // depth surfaces. They keep their own fills and masks, but a shared edge is
  // not an anatomical boundary: draw only the union's exposed contour.
  const buildContinuousFrameOutlineItem = (
    componentId: string,
    componentSurfaces: ReadonlyArray<{ id: string; points: Point[] }>,
  ) => {
    if (componentSurfaces.length < 2) return [];
    const framePolygons = componentSurfaces.map((surface) => surface.points);
    const frameSurfaceIds = new Set(componentSurfaces.map((surface) => surface.id));
    const continuousSeamPairCount = [...frameSurfaceIds].reduce((count, surfaceId) => (
      count + [...(continuousFrameAdjacency.get(surfaceId) ?? [])]
        .filter((adjacentId) => frameSurfaceIds.has(adjacentId) && surfaceId < adjacentId).length
    ), 0);
    const frameOwners = [...frameSurfaceIds].flatMap((surfaceId) => {
      const surface = registeredSurfaces.get(surfaceId);
      return surface ? [surface] : [];
    });
    const frameDepths = frameOwners.map((surface) => {
      const range = surfaceDepthRange(surface);
      return (range.min + range.max) / 2;
    });
    const frameDepth = frameDepths.reduce((sum, depth) => sum + depth, 0) / Math.max(1, frameDepths.length);
    const frameGroupId = frameOwners.find((surface) => surface.groupId)?.groupId;
    const frameOrder = Math.max(0, ...frameOwners.map((surface) => surface.order)) + 1;
    const outlinePolygon = (surface: RenderSurface): Point[] => {
      if (surface.kind === "sphere") return sampleCircle({ center: surface.center, radius: surface.projectedRadius }, 72);
      return surface.points;
    };
    const depthAt = (surface: RenderSurface, point: Point): number | null => {
      return surfaceDepthAt(surface, point);
    };
    // The continuous frame owns its shared seams, but every other registered
    // surface can still cover a visible segment.  Use the same local-depth
    // comparison for this final contour as for fills: each overlap boundary
    // splits the path, then only the part behind the other surface is masked.
    const externalOccluders = [...registeredSurfaces.values()]
      .filter((candidate) => !frameSurfaceIds.has(candidate.id)
        && !coverageSurfaceIds.has(candidate.id)
        && !auxiliarySurfaceIds.has(candidate.id))
      .map((surface) => ({ surface, points: outlinePolygon(surface) }));
    const path = componentSurfaces.flatMap((surface) => surface.points.map((point, index) => {
      const next = surface.points[(index + 1) % surface.points.length];
      const owner = registeredSurfaces.get(surface.id);
      // External tubes may remove only the arc of the structural endpoint
      // sphere they actually share. Their projected overlap with torso sheets
      // and other frame surfaces is ordinary paint/depth overlap and never a
      // reason to delete those surfaces' authored silhouette.
      const endpointOccluders = torsoConnectionOutlineOccluders
        .filter((occluder) => occluder.sharedEndpointIds.includes(surface.id));
      const eligibleExternalOccluders = masksEnabled && owner
        ? externalOccluders.filter((candidate) => surfaceRelation(owner, candidate.surface).depthOcclusion)
        : [];
      const depthOccluders: Array<{ points: Point[]; hidesAt: (point: Point) => boolean }> = [
        ...endpointOccluders.map((occluder) => ({
          points: occluder.points,
          // A shared endpoint sphere and its tube are one continuous surface.
          // Their internal arc is topological, not a camera-depth boundary.
          hidesAt: (_point: Point): boolean => true,
        })),
        ...eligibleExternalOccluders.map((candidate) => ({
          points: candidate.points,
          hidesAt: (sample: Point) => {
            const ownerDepth = owner ? depthAt(owner, sample) : frameDepth;
            const candidateDepth = depthAt(candidate.surface, sample);
            if (candidateDepth === null || ownerDepth === null) return false;
            if (Math.abs(candidateDepth - ownerDepth) > 1e-5) return candidateDepth > ownerDepth;
            return compareItemStackOrder(rig, {
              groupId: owner?.groupId, order: owner?.order ?? 0, depth: ownerDepth,
            }, {
              groupId: candidate.surface.groupId, order: candidate.surface.order, depth: candidateDepth,
            }) < 0;
          },
        })),
      ];
      const continuousSeamPolygons = [...(continuousFrameAdjacency.get(surface.id) ?? [])]
        .flatMap((adjacentSurfaceId) => componentSurfaces
          .filter((candidate) => candidate.id === adjacentSurfaceId)
          .map((candidate) => candidate.points));
      return exposedSegmentPath(point, next, componentSurfaces
        .filter((candidate) => candidate !== surface)
        .map((candidate) => candidate.points)
        .concat(endpointOccluders.map((occluder) => occluder.points), eligibleExternalOccluders.map((occluder) => occluder.points)),
      framePolygons, depthOccluders, continuousSeamPolygons);
    })).filter(Boolean).join(" ");
    if (!path) return [];
    return [{
      id: `continuous-frame:${componentId}:outline`,
      groupId: frameGroupId,
      order: frameOrder,
      // The final torso silhouette uses the torso's representative camera
      // depth. External limbs can therefore still paint over it when nearer.
      depth: frameDepth,
      markup: `<path class="body-face-outline" data-continuity-outline="${escapeXml(componentId)}" data-continuity-seam-pairs="${continuousSeamPairCount}" data-continuity-surface-ids="${escapeXml([...frameSurfaceIds].join(" "))}" d="${path}" />`,
    }];
  };
  const registeredFrameBoundary = (surfaceId: string) => {
    const surface = registeredSurfaces.get(surfaceId);
    if (!surface) return null;
    return {
      id: surface.id,
      points: surface.kind === "sphere"
        ? sampleCircle({ center: surface.center, radius: surface.projectedRadius }, 72)
        : surface.points,
    };
  };
  const lowerHeadFrameSurfaces = [...lowerHeadContinuousSurfaceIds].flatMap((surfaceId) => {
    const boundary = registeredFrameBoundary(surfaceId);
    return boundary ? [boundary] : [];
  });
  const continuousFrameOutlineItems = [
    ...buildContinuousFrameOutlineItem("torso-frame", torsoConnectionSurfaces),
    ...buildContinuousFrameOutlineItem("lower-head-frame", lowerHeadFrameSurfaces),
  ];

  const noseTipOutline = (() => {
    if (!masksEnabled || !viewState.outlinesVisible) return "";
    const tip = registeredSurfaces.get("joint:face-profile-nose-tip");
    const tipJoint = visibleJoints.find(({ id }) => id === "face-profile-nose-tip");
    if (tip?.kind !== "sphere" || !tipJoint || tipJoint.outlineVisible === false || tip.projectedRadius < 2) return "";
    const { center, projectedRadius } = tip;
    const root = rig.joints.find(({ id }) => id === "face-profile-nasal-root");
    const chin = rig.joints.find(({ id }) => id === "face-front-chin");
    const leftJaw = rig.joints.find(({ id }) => id === "face-front-left-jaw");
    const rightJaw = rig.joints.find(({ id }) => id === "face-front-right-jaw");
    if (!root || !chin || !leftJaw || !rightJaw) return "";
    const directionBetween = (first: { id: string; z: number }, second: { id: string; z: number }): Point3 => {
      const a = getJointWorldTransform(rig, first.id);
      const b = getJointWorldTransform(rig, second.id);
      return { x: b.x - a.x, y: b.y - a.y, z: second.z - first.z };
    };
    const normalize = ({ x, y, z }: Point3): Point3 | null => {
      const length = Math.hypot(x, y, z);
      return length > 1e-6 ? { x: x / length, y: y / length, z: z / length } : null;
    };
    const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
    const cross = (a: Point3, b: Point3): Point3 => ({
      x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x,
    });
    const across = normalize(directionBetween(leftJaw, rightJaw));
    if (!across) return "";
    const forward = normalize(cross(across, directionBetween(root, chin)));
    if (!forward) return "";
    const down = cross(forward, across);
    // The nose mark has a fixed forward-and-down direction in face space.
    // Its projection can point upward when the camera sees the underside.
    const camera = getCameraBasis(rig);
    const noseDirection = {
      x: forward.x + down.x * 0.45,
      y: forward.y + down.y * 0.45,
      z: forward.z + down.z * 0.45,
    };
    const projectedX = dot(noseDirection, camera.right);
    const projectedY = dot(noseDirection, camera.up);
    const projectedLength = Math.hypot(projectedX, projectedY);
    if (projectedLength < 0.04) return "";
    const sideView = dot(across, camera.forward);
    const candidates = [...registeredSurfaces.values()].filter((surface) => surface.id !== tip.id
      && !coverageSurfaceIds.has(surface.id) && !auxiliarySurfaceIds.has(surface.id)
      && boundsOverlap(surface.bounds, tip.bounds));
    const rim = sampleCircle({ center, radius: projectedRadius }, 96);
    if (rim.some((point) => !candidates.some((surface) => surfaceDepthAt(surface, point) !== null))) return "";
    // Connected nose tubes and their tangent patches are part of this feature.
    // They can support the inset stroke without acting as external occluders.
    const occluders = candidates.filter((surface) => {
      if (surface.kind === "tube") return !surface.endpointIds?.includes(tip.id);
      if (surface.kind === "polygon") return !surface.jointIds.includes(tipJoint.id);
      return true;
    });
    const pointAt = (angle: number, radius: number): Point => ({
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
    });
    const radius = projectedRadius * 0.78;
    const steps = 28;
    const arcCenter = Math.atan2(projectedY, projectedX);
    const transition = Math.min(1, (projectedLength - 0.04) / 0.14);
    const halfSpan = Math.PI * (0.27 - 0.15 * Math.abs(sideView)) * transition;
    const firstAngle = arcCenter - halfSpan;
    const step = 2 * halfSpan / steps;
    const path: string[] = [];
    let drawing = false;
    for (let index = 0; index < steps; index += 1) {
      const angle = firstAngle + step * (index + 0.5);
      const sample = pointAt(angle, radius);
      const depth = surfaceDepthAt(tip, sample);
      const hidden = depth === null || occluders.some((surface) =>
        (surfaceDepthAt(surface, sample) ?? -Infinity) > depth + 1e-5);
      if (hidden) {
        drawing = false;
        continue;
      }
      const end = pointAt(firstAngle + step * (index + 1), radius);
      if (!drawing) {
        const start = pointAt(firstAngle + step * index, radius);
        path.push(`M ${start.x} ${start.y}`);
      }
      path.push(`L ${end.x} ${end.y}`);
      drawing = true;
    }
    return path.length
      ? `<path class="body-face-outline" data-nose-tip-outline d="${path.join(" ")}" />`
      : "";
  })();

  const shapeRecords = (rig.artShapes ?? [])
    .filter((shape) => shapeVisible(shape) && showShapeLayer(shape) && isGroupVisible(rig, shape.groupId))
    .map((shape) => ({
    shape,
    points: shape.vertices.map((vertex) => {
      const resolved = artVertex(shape, vertex);
      return project(resolved.point, resolved.depth);
    }),
    sphereRadius: shape.kind === "sphere" && shape.vertices[0]
      ? (shape.radius ?? 1) * (() => {
        const resolved = artVertex(shape, shape.vertices[0]);
        return getProjectionScale(rig, getCameraZ(rig, resolved.point, resolved.depth));
      })()
      : 0,
    compositeMode: shape.compositeMode ?? "paint",
    compositeGroupId: shape.compositeGroupId ?? `composite-${shape.id}`,
    stackOrder: shape.layerOrder,
  }));
  const compositeGeometry = (record: (typeof shapeRecords)[number], color: string) => {
    const surface = requireRegisteredSurface(`shape:${record.shape.id}`);
    if (surface.kind === "sphere") {
      return `<circle cx="${surface.center.x}" cy="${surface.center.y}" r="${surface.projectedRadius}" fill="${color}" />`;
    }
    const polygon = (points: readonly Point[]) => `<polygon points="${points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="${color}" />`;
    if (surface.kind === "tube") {
      return `${surface.startCap ? polygon(surface.startCap.points) : ""}${polygon(surface.points)}${surface.endCap ? polygon(surface.endCap.points) : ""}`;
    }
    return surface.renderPatches
      ? surface.patches.map((patch) => polygon(patch.points)).join("")
      : polygon(surface.points);
  };
  const compositeMaskDefs: string[] = [];
  const maskBounds = `x="-2000" y="-2000" width="4600" height="4780"`;
  const selectedShapeIds = new Set(viewState.selectedShapeIds ?? [viewState.selectedShapeId].filter(Boolean) as string[]);
  const shapeActualMarkup = (record: (typeof shapeRecords)[number]) => {
    const { shape } = record;
    const resolvedColor = resolveColor(rig, shape.color, shape.paletteId);
    const selectedClass = selectedShapeIds.has(shape.id) ? " is-selected" : "";
    const surface = requireRegisteredSurface(`shape:${shape.id}`);
    const maskId = sphereSurfaceOcclusionMaskIds.get(surface.id);
    const kindClass = shape.kind === "line" ? " body-art-line"
      : shape.kind === "sphere" ? " body-art-sphere" : "";
    return `<g class="body-art-shape-item" data-render-surface="${escapeXml(surface.id)}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}" data-shape-id="${escapeXml(shape.id)}"${maskId ? ` mask="url(#${maskId})"` : ""}>
      ${emitRegisteredSurface(surface, {
        fill: resolvedColor,
        fillClass: `body-art-shape${kindClass}${selectedClass}`,
        fillAttributes: ` data-shape-id="${escapeXml(shape.id)}"${shape.kind === "sphere" ? " data-art-sphere" : ""}`,
        outline: true,
        outlineAttributes: ` data-shape-outline-id="${escapeXml(shape.id)}"`,
      })}
    </g>`;
  };
  const shapeDepth = (record: (typeof shapeRecords)[number]) => {
    if (record.shape.kind === "sphere" && record.shape.vertices[0]) {
      const center = record.shape.vertices[0];
      const resolved = artVertex(record.shape, center);
      return getCameraZ(rig, resolved.point, resolved.depth);
    }
    return record.shape.vertices
      .reduce((sum, vertex) => sum + artVertex(record.shape, vertex).depth, 0) / record.shape.vertices.length;
  };
  const shapeMaskIds = new Map<string, string>();
  for (const [index, record] of (masksEnabled ? shapeRecords : []).entries()) {
    const maskId = `art-shape-mask-${index}`;
    shapeMaskIds.set(record.shape.id, maskId);
    compositeMaskDefs.push(`<mask id="${maskId}" maskUnits="userSpaceOnUse" ${maskBounds} mask-type="luminance"><rect ${maskBounds} fill="#000" />${compositeGeometry(record, "#fff")}</mask>`);
  }
  const groupDefinitions = new Map((rig.artCompositeGroups ?? []).map((group) => [group.id, group]));
  const directGroupId = (record: (typeof shapeRecords)[number]) => record.compositeGroupId;
  const allGroupIds = new Set([
    ...shapeRecords.map(directGroupId),
    ...(rig.artCompositeGroups ?? []).map((group) => group.id),
  ]);
  const groupIndexes = new Map([...allGroupIds].map((id, index) => [id, index]));
  type CompositeResult = { actual: string; maskId: string; order: number; depth: number; outputGroupId?: string };
  const renderedGroups = new Map<string, CompositeResult | null>();
  const renderGroup = (groupId: string, visiting = new Set<string>()): CompositeResult | null => {
    if (renderedGroups.has(groupId)) return renderedGroups.get(groupId)!;
    if (visiting.has(groupId)) return null;
    const nextVisiting = new Set(visiting).add(groupId);
    const operands: Array<CompositeResult & { id: string; mode: ArtCompositeMode }> = [];
    for (const record of shapeRecords.filter((candidate) => directGroupId(candidate) === groupId)) {
      operands.push({ id: `shape:${record.shape.id}`, mode: record.compositeMode,
        actual: shapeActualMarkup(record), maskId: shapeMaskIds.get(record.shape.id)!,
        order: record.stackOrder, depth: shapeDepth(record), outputGroupId: record.shape.groupId });
    }
    for (const child of (rig.artCompositeGroups ?? []).filter((group) => group.parentGroupId === groupId)) {
      const result = renderGroup(child.id, nextVisiting);
      if (result) operands.push({ ...result, id: `group:${child.id}`, mode: child.compositeMode ?? "paint" });
    }
    operands.sort((first, second) => first.order - second.order || first.id.localeCompare(second.id));
    const baseIndex = operands.findIndex((operand) => operand.mode === "paint");
    if (baseIndex < 0) {
      renderedGroups.set(groupId, null);
      return null;
    }
    const base = operands[baseIndex];
    let actual = base.actual;
    let resultMaskContent = `<rect ${maskBounds} fill="#fff" mask="url(#${base.maskId})" />`;
    const groupIndex = groupIndexes.get(groupId) ?? renderedGroups.size;
    for (const [operationIndex, operand] of operands.slice(baseIndex + 1).entries()) {
      if (operand.mode === "overlay") {
        const overlayClipId = `art-composite-overlay-clip-${groupIndex}-${operationIndex}`;
        compositeMaskDefs.push(`<mask id="${overlayClipId}" maskUnits="userSpaceOnUse" ${maskBounds} mask-type="luminance"><rect ${maskBounds} fill="#000" />${resultMaskContent}</mask>`);
        actual = `<g>${actual}<g mask="url(#${overlayClipId})">${operand.actual}</g></g>`;
        continue;
      }
      let operationMaskId = operand.maskId;
      if (operand.mode === "cutout") {
        operationMaskId = `art-composite-subtract-${groupIndex}-${operationIndex}`;
        compositeMaskDefs.push(`<mask id="${operationMaskId}" maskUnits="userSpaceOnUse" ${maskBounds} mask-type="luminance"><rect ${maskBounds} fill="#fff" /><rect ${maskBounds} fill="#000" mask="url(#${operand.maskId})" /></mask>`);
      }
      actual = `<g mask="url(#${operationMaskId})">${actual}</g>`;
      resultMaskContent = `<g mask="url(#${operationMaskId})">${resultMaskContent}</g>`;
    }
    const resultMaskId = `art-composite-result-${groupIndex}`;
    compositeMaskDefs.push(`<mask id="${resultMaskId}" maskUnits="userSpaceOnUse" ${maskBounds} mask-type="luminance"><rect ${maskBounds} fill="#000" />${resultMaskContent}</mask>`);
    const result = { actual, maskId: resultMaskId, order: base.order, depth: base.depth, outputGroupId: base.outputGroupId };
    renderedGroups.set(groupId, result);
    return result;
  };
  const rootGroupIds = [...allGroupIds].filter((groupId) => !groupDefinitions.get(groupId)?.parentGroupId);
  const compositeItems = masksEnabled
    ? rootGroupIds.flatMap((groupId) => {
        const result = renderGroup(groupId);
        return result ? [{ id: `composite:${groupId}`, groupId: result.outputGroupId,
          order: result.order,
          depth: result.depth, markup: result.actual }] : [];
      })
    : shapeRecords.map((record) => ({
        id: `shape:${record.shape.id}`,
        groupId: record.shape.groupId,
        order: record.stackOrder,
        depth: shapeDepth(record),
        markup: shapeActualMarkup(record),
      }));
  const shapeHitItems = shapeRecords.map((record) => {
    const { shape, points, sphereRadius } = record;
    const selected = selectedShapeIds.has(shape.id);
    const className = record.compositeMode === "cutout" ? `body-art-cutout-guide${selected ? " is-selected" : ""}`
      : selected ? "body-art-composite-guide is-selected" : "body-art-shape-hit";
    const geometry = shape.kind === "circle"
      ? `<ellipse class="${className}" data-shape-id="${escapeXml(shape.id)}" cx="${points[0].x}" cy="${points[0].y}" rx="${shape.radiusX}" ry="${shape.radiusY}" />`
      : shape.kind === "sphere"
        ? `<circle class="${className}" data-shape-id="${escapeXml(shape.id)}" cx="${points[0].x}" cy="${points[0].y}" r="${sphereRadius}" />`
      : shape.kind === "line"
        ? `<line class="${className}" data-shape-id="${escapeXml(shape.id)}" x1="${points[0].x}" y1="${points[0].y}" x2="${points[1].x}" y2="${points[1].y}" stroke-width="${Math.max(8, shape.strokeWidth ?? 1)}" />`
        : `<polygon class="${className}" data-shape-id="${escapeXml(shape.id)}" points="${points.map((point) => `${point.x},${point.y}`).join(" ")}" />`;
    return { id: `shape-hit:${shape.id}`, groupId: shape.groupId, order: shape.layerOrder,
      depth: shapeDepth(record), markup: `<g class="body-art-shape-hit-item">${geometry}</g>` };
  });
  const shapeItems = [...compositeItems, ...shapeHitItems];

  // Head-base is an art-sphere, not a duplicate joint sphere. Build lower-face
  // contours from that registered circle and the real jaw circle, exactly as
  // the procedural body joins its existing section circles. The selected
  // common tangent supplies the true skull/jaw contour.  When authored as a
  // wedge it fills only the outer cheek region down to the jaw centre; it is
  // deliberately not a capsule between the two circles.
  const sphereTangentItems = showTubeLayer ? faceDefinitions.flatMap((face) => {
    const tangent = face.sphereTangent;
    const edge = registeredSphereTangentEdges.get(face.id);
    if (!tangent || !edge) return [];
    const surface = registeredSphereTangentSurfaces.get(face.id);
    const fill = surface ? emitRegisteredSurface(surface, {
      fill: resolveColor(rig, face.color, face.paletteId),
      fillClass: "body-face",
      fillAttributes: ` data-face-id="${escapeXml(face.id)}" data-registered-sphere-tangent`,
      outline: false,
    }) : "";
    const maskId = surfaceOcclusionMaskIds.get(surface?.id ?? "");
    return [{
      id: surface?.id ?? `outline:${face.id}`,
      groupId: face.groupId,
      order: getFaceOrder(rig, face),
      depth: surface ? surface.patches[0]?.depth ?? renderedDepthOf(tangent.jointId) : renderedDepthOf(tangent.jointId),
      markup: `<g class="body-face-item body-sphere-tangent"${surface ? ` data-render-surface="${escapeXml(surface.id)}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}"${maskId ? ` mask="url(#${maskId})"` : ""}` : ` data-render-role="outline"`}>
        ${fill}
        <path class="body-face-outline" data-face-outline-id="${escapeXml(face.id)}" d="M ${edge[0].x} ${edge[0].y} L ${edge[1].x} ${edge[1].y}" />
      </g>`,
    }];
  }) : [];

  const registeredSurfaceMaskGeometry = (surface: RenderSurface, extraAttributes = "") => {
    const jointId = surface.id.startsWith("joint-profile:")
      ? surface.id.slice("joint-profile:".length)
      : surface.id.startsWith("joint:") ? surface.id.slice("joint:".length) : null;
    const attributes = ` data-mask-surface-id="${escapeXml(surface.id)}"${jointId ? ` data-mask-joint-id="${escapeXml(jointId)}"` : ""}${extraAttributes}`;
    if (surface.kind === "sphere") {
      return `<circle${attributes} cx="${surface.center.x}" cy="${surface.center.y}" r="${surface.projectedRadius}" fill="#000" stroke="#000" stroke-width="3" />`;
    }
    if (surface.kind === "tube") {
      return `<polygon${attributes} points="${surface.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="#000" stroke="#000" stroke-width="3" />`;
    }
    return `<polygon${attributes} points="${surface.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="#000" stroke="#000" stroke-width="3" />`;
  };
  const registeredJointMaskGeometry = (jointId: string) => registeredSurfaceMaskGeometry(
    registeredJointProfileSurfaces.get(jointId) ?? requireRegisteredSurface(`joint:${jointId}`),
  );
  const registeredConnectionMaskGeometry = (candidate: typeof connectionSurfaceOccluders[number]) => {
    // Each entry is created only from a registered surface (or its registered
    // tube projection). Keep the selected patch so a multi-patch surface does
    // not accidentally erase more of the joint than the depth test selected.
    const attributes = ` data-mask-surface-id="${escapeXml(candidate.id)}"`;
    return `<polygon${attributes} points="${candidate.points.map((point) => `${point.x},${point.y}`).join(" ")}" fill="#000" stroke="#000" stroke-width="3" />`;
  };

  const jointOutlineMasks = masksEnabled ? visibleJoints.map((joint, index) => {
    const jointStack = {
      groupId: joint.groupId,
      order: joint.renderOrder,
      depth: renderedDepthOf(joint.id),
    };
    const otherJoints = visibleJoints
      .filter((candidate) => candidate.id !== joint.id)
      .filter((candidate) => compareItemStackOrder(rig, jointStack, {
        groupId: candidate.groupId,
        order: candidate.renderOrder,
        depth: renderedDepthOf(candidate.id),
      }) < 0)
      .map((candidate) => registeredJointMaskGeometry(candidate.id))
      .join("");
    const faces = visibleFaces
      .filter(({ face }) => {
        const jointIds = face.cameraFacingLimb
          ? [face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId]
          : face.frameTriangle?.jointIds ?? [...new Set(face.vertices.map((vertex) => vertex.jointId))];
        if (jointIds.includes(joint.id)) return true;
        const depth = jointIds.reduce((sum, jointId) => sum + renderedDepthOf(jointId), 0)
          / Math.max(1, jointIds.length);
        return compareItemStackOrder(rig, jointStack, {
          groupId: face.groupId,
          order: getFaceOrder(rig, face),
          depth,
        }) < 0;
      })
      .map(({ face, surfaceId }) => registeredSurfaceMaskGeometry(
        requireRegisteredSurface(surfaceId),
        ` data-mask-face-id="${escapeXml(face.id)}"`,
      ))
      .join("");
    const connections = connectionSurfaceOccluders
      .filter((candidate) => candidate.jointIds.includes(joint.id)
        || compareItemStackOrder(rig, jointStack, candidate) < 0)
      .map(registeredConnectionMaskGeometry)
      .join("");
    return `<mask id="joint-outline-mask-${index}" data-outline-mask-joint-id="${escapeXml(joint.id)}" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4600" height="4780" mask-type="luminance">
      <rect x="-2000" y="-2000" width="4600" height="4780" fill="#fff" />
      ${otherJoints}${faces}${connections}
    </mask>`;
  }).join("") : "";
  const jointBendMasks = masksEnabled ? visibleJoints.map((joint, index) => {
    if (!bendCreasePaths.has(joint.id)) return "";
    const jointStack = {
      groupId: joint.groupId,
      order: joint.renderOrder,
      depth: renderedDepthOf(joint.id),
    };
    const otherJoints = visibleJoints
      .filter((candidate) => candidate.id !== joint.id)
      .filter((candidate) => compareItemStackOrder(rig, jointStack, {
        groupId: candidate.groupId,
        order: candidate.renderOrder,
        depth: renderedDepthOf(candidate.id),
      }) < 0)
      .map((candidate) => registeredJointMaskGeometry(candidate.id))
      .join("");
    const faces = visibleFaces
      .filter(({ face }) => {
        const jointIds = face.cameraFacingLimb
          ? [face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId]
          : face.frameTriangle?.jointIds ?? [...new Set(face.vertices.map((vertex) => vertex.jointId))];
        if (jointIds.includes(joint.id)) return false;
        const depth = jointIds.reduce((sum, jointId) => sum + renderedDepthOf(jointId), 0)
          / Math.max(1, jointIds.length);
        return compareItemStackOrder(rig, jointStack, {
          groupId: face.groupId,
          order: getFaceOrder(rig, face),
          depth,
        }) < 0;
      })
      .map(({ face, surfaceId }) => registeredSurfaceMaskGeometry(
        requireRegisteredSurface(surfaceId),
        ` data-mask-face-id="${escapeXml(face.id)}"`,
      ))
      .join("");
    const connections = connectionSurfaceOccluders
      .filter((candidate) => !candidate.jointIds.includes(joint.id)
        && compareItemStackOrder(rig, jointStack, candidate) < 0)
      .map(registeredConnectionMaskGeometry)
      .join("");
    return `<mask id="joint-bend-mask-${index}" data-bend-mask-joint-id="${escapeXml(joint.id)}" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4600" height="4780" mask-type="luminance">
      <rect x="-2000" y="-2000" width="4600" height="4780" fill="#fff" />
      ${otherJoints}${faces}${connections}
    </mask>`;
  }).join("") : "";

  // Complete the exposed boundary of a hidden joint using only endpoints
  // referenced by visible faces. The convex hull avoids self-intersections.
  const bridgeItems = [...registeredBridgeSurfaces.entries()].flatMap(([jointId, record]) => {
    const joint = rig.joints.find((candidate) => candidate.id === jointId);
    if (!joint) return [];
    const { surface, points, order, depth } = record;
    const pointList = points.map((point) => `${point.x},${point.y}`).join(" ");
    const outline = joint.outlineVisible === false ? "" : points.length === 2
      ? `<polyline class="body-face-outline" points="${pointList}" />`
      : `<polygon class="body-face-outline" points="${pointList}" />`;
    const fill = surface ? emitRegisteredSurface(surface, {
      fill: resolveColor(rig, joint.color, joint.paletteId),
      fillClass: "body-face",
      fillAttributes: ` data-bridge-joint-id="${escapeXml(joint.id)}" data-registered-bridge`,
      outline: false,
    }) : "";
    const maskId = surfaceOcclusionMaskIds.get(surface?.id ?? "");
    return [{ id: surface?.id ?? `outline:bridge:${joint.id}`, groupId: joint.groupId, order, depth,
      markup: `<g class="joint-bridge" data-bridge-joint-id="${escapeXml(joint.id)}"${surface ? ` data-render-surface="${escapeXml(surface.id)}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}"${maskId ? ` mask="url(#${maskId})"` : ""}` : ` data-render-role="outline"`}>${fill}${outline}</g>` }];
  });

  const applyPolygonTubeMask = <T extends { id: string; markup: string }>(item: T): T => {
    const maskId = polygonTubeOcclusionMaskIds.get(item.id);
    return maskId ? { ...item, markup: `<g mask="url(#${maskId})">${item.markup}</g>` } : item;
  };
  const maskedSurfaceIntersectionItems = surfaceIntersectionItems.map(applyPolygonTubeMask);
  const maskedPeerCapsuleItems = peerCapsuleItems.map((item) => {
    const maskId = polygonTubeOcclusionMaskIds.get(item.id);
    return maskId ? { ...item, markup: `<g mask="url(#${maskId})">${item.markup}</g>` } : item;
  });
  const applyRegisteredPolygonTubeMask = <T extends { id: string; markup: string }>(item: T): T => {
    const maskId = polygonTubeOcclusionMaskIds.get(item.id);
    return maskId ? { ...item, markup: `<g mask="url(#${maskId})">${item.markup}</g>` } : item;
  };
  const maskedTorsoStripItems = torsoStripItems.map(applyRegisteredPolygonTubeMask);
  const maskedWaistHipStripItems = waistHipStripItems.map(applyRegisteredPolygonTubeMask);
  const connectionCoverageItems = masksEnabled
    ? [...registeredConnectionCoverageSurfaces.entries()].map(([ownerId, surface]) => {
      const sourceFace = ownerId === "waist-hip-surface"
        ? rig.faces.find((face) => face.proceduralSurface === "waist-hip")
        : rig.faces.find((face) => face.proceduralSurface === "torso");
      const fill = resolveColor(rig, sourceFace?.color, sourceFace?.paletteId);
      return {
        id: surface.id,
        groupId: surface.groupId,
        order: surface.order,
        depth: surfaceDepthRange(surface).max,
        markup: `<g class="body-face-item connection-coverage-item" data-render-surface="${escapeXml(surface.id)}" data-render-primitive="${renderPrimitiveOf(surface)}" data-vector-path="${vectorPathKind(surface)}" data-render-role="composite-helper">
          ${emitRegisteredSurface(surface, {
            fill,
            fillClass: "body-face body-composite-fill connection-interior-cover",
            fillAttributes: ` data-connection-coverage="${escapeXml(ownerId)}"`,
            outline: false,
          })}
        </g>`,
      };
    }) : [];
  const bodyItems = [...jointItems.map((item) => {
    const jointId = item.id.slice(6);
    return {
      ...item,
      depth: renderedDepthOf(jointId),
    };
  }), ...faceItems.map((item) => {
    const face = rig.faces.find((candidate) => candidate.id === item.sourceFaceId)!;
    const jointIds = face.cameraFacingLimb
      ? [face.cameraFacingLimb.startJointId, face.cameraFacingLimb.endJointId]
      : face.frameTriangle?.jointIds ?? [...new Set(face.vertices.map((vertex) => vertex.jointId))];
    // Tangent frame faces own a real 3D contact plane. Their ordering must
    // follow that plane's interpolated depth, not the three sphere centres;
    // otherwise a valid cheek triangle is painted behind the skull and looks
    // like a missing face.
    const surface = requireRegisteredSurface(item.id);
    const frameDepth = face.frameTriangle
      ? visibleFaces.find((entry) => entry.surfaceId === item.id)?.frameOrderDepth
      : undefined;
    return {
      ...item,
      depth: frameDepth ?? jointIds.reduce((sum, jointId) => sum + renderedDepthOf(jointId), 0) / Math.max(1, jointIds.length),
    };
  }), ...sphereTangentItems, ...maskedPeerCapsuleItems, ...connectionCoverageItems, ...maskedTorsoStripItems, ...maskedWaistHipStripItems, ...continuousFrameOutlineItems,
  ...maskedSurfaceIntersectionItems, ...shapeItems, ...bridgeItems];
  const renderedBody = bodyItems
    .sort((a, b) => compareItemStackOrder(rig, a, b) || a.id.localeCompare(b.id))
    .map((item) => item.markup)
    .join("") + noseTipOutline;

  const relationshipGuides = showJointLayer ? rig.joints
    .filter((joint) => joint.guideVisible && joint.parentJointId && isGroupVisible(rig, joint.groupId))
    .map((joint) => {
      const parentWorld = getJointParentWorldTransform(rig, joint.id)
        ?? getJointWorldTransform(rig, joint.parentJointId!);
      const parent = project(parentWorld, zOf(joint.parentJointId!));
      const child = projectJoint(joint.id);
      return `<line class="hierarchy-line" x1="${parent.x}" y1="${parent.y}" x2="${child.x}" y2="${child.y}"
        data-child-rotation data-joint-id="${escapeXml(joint.id)}" />`;
    })
    .join("") : "";
  const visiblePeerGroups = rig.peerGroups.filter((group) => group.jointIds.every((jointId) => {
    const joint = rig.joints.find((candidate) => candidate.id === jointId);
    return joint ? isGroupVisible(rig, joint.groupId) : false;
  }));
  const peerLines = showJointLayer ? visiblePeerGroups.map((group) => {
    const pivotDepth = group.jointIds.reduce((sum, jointId) => sum + zOf(jointId), 0) / group.jointIds.length;
    const pivot = project(getPeerGroupPivot(rig, group.id), pivotDepth);
    return group.jointIds.map((jointId) => {
      const point = projectJoint(jointId);
      return `<line class="peer-line" x1="${pivot.x}" y1="${pivot.y}" x2="${point.x}" y2="${point.y}" />`;
    }).join("");
  }).join("") : "";
  const peerHandles = showJointLayer ? visiblePeerGroups.map((group) => {
    const pivotDepth = group.jointIds.reduce((sum, jointId) => sum + zOf(jointId), 0) / group.jointIds.length;
    const pivot = project(getPeerGroupPivot(rig, group.id), pivotDepth);
    const reference = projectJoint(group.jointIds[0]);
    const dx = reference.x - pivot.x;
    const dy = reference.y - pivot.y;
    const distance = Math.hypot(dx, dy);
    const handleDistance = Math.max(55, Math.min(90, distance));
    const handleX = pivot.x + (distance > 1e-8 ? -dy / distance : 0) * handleDistance;
    const handleY = pivot.y + (distance > 1e-8 ? dx / distance : -1) * handleDistance;
    return `<line class="peer-handle-guide" x1="${pivot.x}" y1="${pivot.y}" x2="${handleX}" y2="${handleY}" />
      <rect class="peer-pivot" x="${handleX - 6}" y="${handleY - 6}" width="12" height="12"
        data-peer-rotation data-peer-group-id="${escapeXml(group.id)}" />`;
  }).join("") : "";

  // Peer capsules are derived joints rather than replacements for their
  // member joints. Draw the complete derived capsule faintly behind the
  // regular joint controls so both structures remain visible at once.
  const virtualCapsuleGuides = showJointLayer ? visiblePeerGroups.flatMap((group) => {
    if (!group.virtualCapsule || group.tubeVisible === false || group.virtualCapsuleDisplay === "joints" || group.jointIds.length !== 2) return [];
    const circles = group.jointIds.map(projectedJointCircle);
    const silhouette = getOuterPoints(circles.flatMap((circle) => sampleCircle(circle)));
    if (silhouette.length < 3) return [];
    const points = silhouette.map((point) => `${point.x},${point.y}`).join(" ");
    return [`<polygon class="virtual-capsule-guide" data-virtual-capsule-guide
      data-peer-group-id="${escapeXml(group.id)}" points="${points}" />`];
  }).join("") : "";

  const torsoRectangleGuides = showJointLayer && torsoRectangleGuide ? (() => {
    const guide = torsoRectangleGuide;
    const selected = viewState.selectedTarget === "face" && viewState.selectedFaceId === guide.faceId;
    const points = guide.corners.map((point) => `${point.x},${point.y}`).join(" ");
    return `<g class="torso-rectangle-guide${selected ? " is-selected" : ""}" data-torso-rectangle-guide data-face-id="${escapeXml(guide.faceId)}">
      <polygon class="torso-rectangle-outline" points="${points}" />
      <line class="torso-rectangle-axis" x1="${guide.shoulderCenter.x}" y1="${guide.shoulderCenter.y}" x2="${guide.chestCenter.x}" y2="${guide.chestCenter.y}" />
      <circle class="torso-virtual-joint" data-torso-virtual-joint="shoulder" cx="${guide.shoulderCenter.x}" cy="${guide.shoulderCenter.y}" r="5" />
      <circle class="torso-virtual-joint" data-torso-virtual-joint="chest" cx="${guide.chestCenter.x}" cy="${guide.chestCenter.y}" r="5" />
    </g>`;
  })() : "";

  const selectedPeerCapsule = viewState.selectedTarget === "joint"
    ? (viewState.selectedPeerGroupId
      ? visiblePeerGroups.find((group) => group.id === viewState.selectedPeerGroupId)
      : visiblePeerGroups.find((group) => group.virtualCapsule && group.interactionMode !== "joints"
      && (group.relationship === "parent-child" || group.virtualCapsuleDisplay !== "joints")
      && group.jointIds.length === selection.jointIds.length
      && group.jointIds.every((jointId) => selection.jointIds.includes(jointId))))
    : undefined;
  const selectedCapsuleCircles: Array<{
    capsuleId: string;
    circle: ProjectedCircle;
    resize?: { kind: "joint" | "peer"; id: string; axis?: "x" | "y" | "z" };
  }> = [];
  if (showJointLayer && selectedPeerCapsule) {
    for (const jointId of selectedPeerCapsule.jointIds) {
      selectedCapsuleCircles.push({
        capsuleId: selectedPeerCapsule.id,
        circle: projectedJointCircle(jointId),
        resize: { kind: "peer", id: selectedPeerCapsule.id },
      });
    }
  } else if (showJointLayer && viewState.selectedTarget === "joint") {
    for (const jointId of selection.jointIds) {
      const joint = rig.joints.find((candidate) => candidate.id === jointId);
      const center = joint ? projectJoint(joint.id) : null;
      const axis = joint?.capsuleFlatAxes?.length === 1 ? joint.capsuleFlatAxes[0] : undefined;
      for (const circle of projectedJointCapsuleCircles(jointId) ?? []) {
        const derived = center && Math.hypot(circle.center.x - center.x, circle.center.y - center.y) > 1;
        selectedCapsuleCircles.push({
          capsuleId: jointId,
          circle,
          ...(derived && axis ? { resize: { kind: "joint" as const, id: jointId, axis } } : {}),
        });
      }
    }
  }
  const selectedCapsuleInternals = selectedCapsuleCircles.map(({ capsuleId, circle, resize }) => `
    <g class="capsule-internal-joint" data-capsule-internal-joint data-capsule-id="${escapeXml(capsuleId)}">
      <circle class="capsule-internal-sphere" cx="${circle.center.x}" cy="${circle.center.y}" r="${circle.radius}" />
      <circle class="capsule-internal-center${resize ? " is-resizable" : ""}" cx="${circle.center.x}" cy="${circle.center.y}" r="${resize ? 6 : 3.5}"
        ${resize ? `data-capsule-resize data-capsule-kind="${resize.kind}" ${resize.kind === "peer"
          ? `data-peer-group-id="${escapeXml(resize.id)}"`
          : `data-joint-id="${escapeXml(resize.id)}" data-capsule-axis="${resize.axis}"`}` : ""} />
    </g>`).join("");

  const guides = rig.joints
    .filter((joint) => (showJointLayer || showAxisLayer) && !joint.isVirtual
      && joint.guideVisible && isGroupVisible(rig, joint.groupId))
    .map((joint) => {
      const memberSelectable = !rig.peerGroups.some((group) => group.virtualCapsule
        && group.memberJointsSelectable === false && group.jointIds.includes(joint.id));
      const selectedJoint = viewState.selectedTarget === "joint" && selection.jointIds.includes(joint.id);
      const primaryJoint = viewState.selectedTarget === "joint" && selection.jointId === joint.id;
      const world = projectJoint(joint.id);
      const scale = scaleOf(joint.id);
      const axes = showAxisLayer && memberSelectable ? joint.axes
        .map((axis, axisIndex) => {
          const start = projectedAxisPoint(joint.id, axis.id, -1);
          const end = projectedAxisPoint(joint.id, axis.id, 1);
          const lineStart = axis.pointSides.includes(-1) ? start : world;
          const lineEnd = axis.pointSides.includes(1) ? end : world;
          const selectedAxis = primaryJoint && selection.axisId === axis.id;
          const axisMode = !axis.alignment || axis.alignment === "child-perpendicular" ? "is-editable" : "is-derived";
          return `
            <g class="axis-guide axis-${axisIndex + 1} ${axisMode}${selectedAxis ? " is-selected" : ""}">
              <line class="axis-hit" x1="${lineStart.x}" y1="${lineStart.y}" x2="${lineEnd.x}" y2="${lineEnd.y}"
                data-select-axis data-joint-id="${escapeXml(joint.id)}" data-axis-id="${escapeXml(axis.id)}" />
              <line class="axis-line" x1="${lineStart.x}" y1="${lineStart.y}" x2="${lineEnd.x}" y2="${lineEnd.y}" />
              ${axis.pointSides.includes(-1) ? `<circle class="axis-point" data-axis-point data-joint-id="${escapeXml(joint.id)}" data-axis-id="${escapeXml(axis.id)}" data-axis-side="-1" cx="${start.x}" cy="${start.y}" r="4" />` : ""}
              ${axis.pointSides.includes(1) ? `<circle class="axis-point" data-axis-point data-joint-id="${escapeXml(joint.id)}" data-axis-id="${escapeXml(axis.id)}" data-axis-side="1" cx="${end.x}" cy="${end.y}" r="4" />` : ""}
            </g>`;
        })
        .join("") : "";

      const capsuleCircles = joint.isVirtual ? null : projectedJointCapsuleCircles(joint.id);
      const capsulePoints = capsuleCircles
        ? getOuterPoints(capsuleCircles.flatMap((circle) => sampleCircle(circle)))
            .map((point) => `${point.x},${point.y}`).join(" ")
        : "";
      const jointControl = !showJointLayer || !memberSelectable ? "" : capsulePoints
          ? `<polygon class="joint-hit joint-capsule-hit" points="${capsulePoints}"
                data-drag-joint data-joint-id="${escapeXml(joint.id)}"${joint.bodyVisible ? "" : " data-hidden-joint"} />
             <polygon class="joint-outline joint-capsule-outline" data-joint-capsule-guide
                data-joint-id="${escapeXml(joint.id)}" points="${capsulePoints}" />`
          : `<circle class="joint-hit" cx="${world.x}" cy="${world.y}" r="${viewRadiusOf(joint.id) * scale}"
                data-drag-joint data-joint-id="${escapeXml(joint.id)}"${joint.bodyVisible ? "" : " data-hidden-joint"} />
             <circle class="joint-outline" cx="${world.x}" cy="${world.y}" r="${viewRadiusOf(joint.id) * scale}" />`;

      return `
        <g class="joint-guide${selectedJoint ? " is-selected" : ""}" data-guide-joint-id="${escapeXml(joint.id)}">
          ${jointControl}
          ${axes}
          ${showJointLayer ? `<circle class="joint-center" cx="${world.x}" cy="${world.y}" r="3" /><text class="joint-label" x="${world.x}" y="${world.y - viewRadiusOf(joint.id) * scale - 8}">${escapeXml(joint.id)}</text>` : ""}
        </g>`;
    })
    .join("");

  const selectedJoint = rig.joints.find((joint) => joint.id === selection.jointId);
  const selectedAxis = showAxisLayer ? selectedJoint?.axes.find((axis) => axis.id === selection.axisId) : undefined;
  let rotationHandle = "";
  if (selectedJoint && selectedAxis && (!selectedAxis.alignment || selectedAxis.alignment === "child-perpendicular")) {
    const axisStart = projectedAxisPoint(selectedJoint.id, selectedAxis.id, -1);
    const axisEnd = projectedAxisPoint(selectedJoint.id, selectedAxis.id, 1);
    const world = { x: (axisStart.x + axisEnd.x) / 2, y: (axisStart.y + axisEnd.y) / 2 };
    const directionX = axisEnd.x - axisStart.x;
    const directionY = axisEnd.y - axisStart.y;
    const directionLength = Math.hypot(directionX, directionY) || 1;
    const distance = (viewRadiusOf(selectedJoint.id) + 34) * scaleOf(selectedJoint.id);
    const handle = { x: world.x + directionX / directionLength * distance, y: world.y + directionY / directionLength * distance };
    rotationHandle = `
      <line class="rotation-guide" x1="${world.x}" y1="${world.y}" x2="${handle.x}" y2="${handle.y}" />
      <circle class="rotation-handle" cx="${handle.x}" cy="${handle.y}" r="9"
        data-rotation-handle data-joint-id="${escapeXml(selectedJoint.id)}" data-axis-id="${escapeXml(selectedAxis.id)}" />`;
  }

  const selectedJointBounds = selection.jointIds
    .map((jointId) => rig.joints.find((joint) => joint.id === jointId))
    .filter((joint): joint is Rig["joints"][number] => Boolean(joint))
    .map((joint) => ({ joint, world: projectJoint(joint.id) }));
  let selectionTransform = "";
  if (showJointLayer && selectedJointBounds.length > 1) {
    const left = Math.min(...selectedJointBounds.map(({ joint, world }) => world.x - viewRadiusOf(joint.id) * scaleOf(joint.id))) - 10;
    const right = Math.max(...selectedJointBounds.map(({ joint, world }) => world.x + viewRadiusOf(joint.id) * scaleOf(joint.id))) + 10;
    const top = Math.min(...selectedJointBounds.map(({ joint, world }) => world.y - viewRadiusOf(joint.id) * scaleOf(joint.id))) - 10;
    const bottom = Math.max(...selectedJointBounds.map(({ joint, world }) => world.y + viewRadiusOf(joint.id) * scaleOf(joint.id))) + 10;
    const pivotX = (left + right) / 2;
    const pivotY = (top + bottom) / 2;
    const handleY = top - 34;
    selectionTransform = `
      <g class="selection-transform">
        <rect class="selection-bounds" x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" />
        <line class="selection-rotation-guide" x1="${pivotX}" y1="${top}" x2="${pivotX}" y2="${handleY}" />
        <circle class="selection-rotation-handle" cx="${pivotX}" cy="${handleY}" r="9"
          data-selection-rotation data-pivot-x="${pivotX}" data-pivot-y="${pivotY}" />
        <circle class="selection-pivot" cx="${pivotX}" cy="${pivotY}" r="4" />
      </g>`;
  }

  const shapeGuides = viewState.selectedShapeId ? (() => {
    const shape = rig.artShapes?.find((candidate) => candidate.id === viewState.selectedShapeId);
    if (!shape || !shapeVisible(shape) || !showShapeLayer(shape) || !isGroupVisible(rig, shape.groupId)) return "";
    const points = shape.vertices.map((vertex) => {
      const resolved = artVertex(shape, vertex);
      return project(resolved.point, resolved.depth);
    });
    const edgeVertices = shape.kind === "polygon" ? shape.vertices : [];
    const edges = edgeVertices.map((vertex, index) => {
      const start = points[index];
      const end = points[(index + 1) % points.length];
      return `<line class="art-shape-edge-hit" data-shape-edge data-shape-id="${escapeXml(shape.id)}" data-after-vertex-id="${escapeXml(vertex.id)}" x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" />`;
    }).join("");
    const vertices = shape.vertices.map((vertex, index) => {
      const point = points[index];
      return `<circle class="art-shape-vertex${vertex.id === viewState.selectedShapeVertexId ? " is-selected" : ""}" data-shape-vertex data-shape-id="${escapeXml(shape.id)}" data-vertex-id="${escapeXml(vertex.id)}" cx="${point.x}" cy="${point.y}" r="7" />`;
    }).join("");
    return edges + vertices;
  })() : "";
  const draftPoints = (viewState.polygonDraft ?? []).map((point) => project(point, point.axisPoint ? zOf(point.axisPoint.jointId) : 0));
  const polygonDraft = draftPoints.length ? `<g class="polygon-draft"><polyline points="${draftPoints.map((point) => `${point.x},${point.y}`).join(" ")}" />${draftPoints.map((point, index) => `<circle data-polygon-draft-point${index === 0 ? " data-polygon-draft-start" : ""} cx="${point.x}" cy="${point.y}" r="${index === 0 ? 8 : 5}" />`).join("")}</g>` : "";
  const lineDraftPoints = (viewState.lineDraft ?? []).map((point) => project(point, point.axisPoint ? zOf(point.axisPoint.jointId) : 0));
  const lineDraft = lineDraftPoints.length ? `<g class="line-draft"><polyline points="${lineDraftPoints.map((point) => `${point.x},${point.y}`).join(" ")}" />${lineDraftPoints.map((point) => `<circle cx="${point.x}" cy="${point.y}" r="6" />`).join("")}</g>` : "";
  const outputPivotPoint = rig.outputPivot?.mode === "manual"
    ? rig.outputPivot.jointId && rig.joints.some((joint) => joint.id === rig.outputPivot!.jointId)
      ? projectJoint(rig.outputPivot.jointId)
      : { x: rig.outputPivot.x, y: rig.outputPivot.y }
    : null;
  const outputPivotGuide = outputPivotPoint ? `
    <g class="output-pivot-guide" aria-label="수동 출력 피벗">
      <line x1="${outputPivotPoint.x - 16}" y1="${outputPivotPoint.y}" x2="${outputPivotPoint.x + 16}" y2="${outputPivotPoint.y}" />
      <line x1="${outputPivotPoint.x}" y1="${outputPivotPoint.y - 16}" x2="${outputPivotPoint.x}" y2="${outputPivotPoint.y + 16}" />
      <circle class="output-pivot-hit" data-output-pivot cx="${outputPivotPoint.x}" cy="${outputPivotPoint.y}" r="13" />
      <circle class="output-pivot-center" cx="${outputPivotPoint.x}" cy="${outputPivotPoint.y}" r="4" />
    </g>` : "";

  const displayedBody = masksEnabled ? renderedBody : renderedBody.replace(
    /\s+mask="url\(#[^)]+\)"/g,
    "",
  );
  host.innerHTML = `
    <defs data-export-defs>${jointOutlineMasks}${jointBendMasks}${surfaceOcclusionMaskDefs.join("")}${connectedSphereOutlineMaskDefs.join("")}${tubeOcclusionMaskDefs.join("")}${polygonTubeOcclusionMaskDefs.join("")}${sphereSurfaceOcclusionMaskDefs.join("")}${compositeMaskDefs.join("")}</defs>
    <g data-layer="grid">
      ${[80, 200, 320, 440, 560, 680].map((y) => `<line x1="60" y1="${y}" x2="540" y2="${y}" />`).join("")}
      <line x1="300" y1="40" x2="300" y2="740" />
    </g>
    <g data-layer="body" class="${[
      viewState.outlinesVisible ? "show-outlines" : "",
      viewState.outlinesVisible && !masksEnabled ? "show-source-outlines" : "",
      viewState.surfaceDebugColorsEnabled ? "show-surface-debug-colors" : "",
      !showSphereLayer ? "hide-sphere-layer" : "",
      !showTubeLayer ? "hide-tube-layer" : "",
      !showFaceLayer ? "hide-face-layer" : "",
    ].filter(Boolean).join(" ")}">
      ${displayedBody}
    </g>
    <g data-layer="editor-guides">${relationshipGuides}${peerLines}${virtualCapsuleGuides}${torsoRectangleGuides}${guides}${selectedCapsuleInternals}${rotationHandle}${selectionTransform}${peerHandles}${shapeGuides}${polygonDraft}${lineDraft}${outputPivotGuide}</g>`;
}

function getOuterPoints(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const unique = sorted.filter((point, index) => index === 0
    || Math.hypot(point.x - sorted[index - 1].x, point.y - sorted[index - 1].y) > 1e-7);
  if (unique.length <= 2) return unique;
  const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (values: Point[]) => {
    const result: Point[] = [];
    for (const point of values) {
      while (result.length >= 2 && cross(result[result.length - 2], result[result.length - 1], point) <= 1e-7) result.pop();
      result.push(point);
    }
    return result;
  };
  const lower = half(unique);
  const upper = half([...unique].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Join each side of a two-face hidden joint from one selected outline pair. */
function getHiddenJointFaceExtensions(
  rig: Rig,
  faces: Rig["faces"],
): { points: Map<string, Point>; jointIds: Set<string>; fillOnlyJointIds: Set<string> } {
  const points = new Map<string, Point>();
  const jointIds = new Set<string>();
  const fillOnlyJointIds = new Set<string>();
  for (const joint of rig.joints) {
    if (joint.isVirtual || joint.bodyVisible || joint.faceExtensionEnabled === false || !isGroupVisible(rig, joint.groupId)) continue;
    const allConnected = faces.filter((face) => face.vertices.some((vertex) => vertex.jointId === joint.id));

    // Hips cross the torso/leg group boundary. Join both silhouette pairs:
    // outer pelvis tangent -> outer thigh, central pelvis bottom -> inner thigh.
    const outerPelvisFace = allConnected.find((face) => face.vertices.some((vertex) => (
      vertex.jointId === joint.id && vertex.axisId === "pelvis-horizontal"
    )));
    const centerPelvisFace = allConnected.find((face) => (
      face.vertices.some((vertex) => vertex.jointId === joint.id && vertex.axisId === "pelvis-vertical")
      && face.vertices.some((vertex) => vertex.jointId !== joint.id && vertex.axisId === "pelvis-vertical")
    ));
    const upperLegFace = allConnected.find((face) => face.vertices.some((vertex) => (
      vertex.jointId === joint.id && vertex.axisId === "upper-leg"
    )));
    if (outerPelvisFace && centerPelvisFace && upperLegFace) {
      const outerPelvisPoints = getFacePoints(rig, outerPelvisFace);
      const centerPelvisPoints = getFacePoints(rig, centerPelvisFace);
      const upperLegPoints = getFacePoints(rig, upperLegFace);
      const outerPelvisIndex = outerPelvisFace.vertices.findIndex((vertex) => (
        vertex.jointId === joint.id && vertex.axisId === "pelvis-horizontal"
      ));
      const outerPelvisRemoteIndex = [-1, 1]
        .map((offset) => (outerPelvisIndex + offset + outerPelvisFace.vertices.length) % outerPelvisFace.vertices.length)
        .find((index) => outerPelvisFace.vertices[index].jointId !== joint.id);
      const innerPelvisIndex = centerPelvisFace.vertices.findIndex((vertex) => (
        vertex.jointId === joint.id && vertex.axisId === "pelvis-vertical"
      ));
      const innerPelvisRemoteIndex = [-1, 1]
        .map((offset) => (innerPelvisIndex + offset + centerPelvisFace.vertices.length) % centerPelvisFace.vertices.length)
        .find((index) => centerPelvisFace.vertices[index].jointId !== joint.id
          && centerPelvisFace.vertices[index].axisId === "pelvis-vertical");
      const upperLegEdges = upperLegFace.vertices.flatMap((vertex, index) => {
        if (vertex.jointId !== joint.id || vertex.axisId !== "upper-leg") return [];
        const remoteIndex = [-1, 1]
          .map((offset) => (index + offset + upperLegFace.vertices.length) % upperLegFace.vertices.length)
          .find((candidate) => upperLegFace.vertices[candidate].jointId !== joint.id);
        return remoteIndex === undefined ? [] : [{
          face: upperLegFace,
          index,
          vertex,
          endpoint: upperLegPoints[index],
          remote: upperLegPoints[remoteIndex],
        }];
      });
      const center = getJointWorldTransform(rig, joint.id);
      if (outerPelvisRemoteIndex !== undefined && innerPelvisRemoteIndex !== undefined
        && upperLegEdges.length === 2) {
        const pelvisEdges = [
          {
            side: "outer" as const,
            pelvisFace: outerPelvisFace,
            pelvisPoints: outerPelvisPoints,
            pelvisIndex: outerPelvisIndex,
            pelvisRemoteIndex: outerPelvisRemoteIndex,
          },
          {
            side: "inner" as const,
            pelvisFace: centerPelvisFace,
            pelvisPoints: centerPelvisPoints,
            pelvisIndex: innerPelvisIndex,
            pelvisRemoteIndex: innerPelvisRemoteIndex,
          },
        ];
        const resolvePair = (pelvisEdge: (typeof pelvisEdges)[number], legEdge: (typeof upperLegEdges)[number]) => {
          const pelvisEndpoint = pelvisEdge.pelvisPoints[pelvisEdge.pelvisIndex];
          const intersection = getLineIntersection(
            pelvisEdge.pelvisPoints[pelvisEdge.pelvisRemoteIndex], pelvisEndpoint,
            legEdge.remote, legEdge.endpoint,
          ) ?? (Math.hypot(
            pelvisEndpoint.x - legEdge.endpoint.x,
            pelvisEndpoint.y - legEdge.endpoint.y,
          ) < 1e-7 ? pelvisEndpoint : null);
          return intersection ? {
            side: pelvisEdge.side,
            pelvisVertex: pelvisEdge.pelvisFace.vertices[pelvisEdge.pelvisIndex],
            legVertex: legEdge.vertex,
            intersection,
            pelvisScale: getLineScale(
              pelvisEdge.pelvisPoints[pelvisEdge.pelvisRemoteIndex], pelvisEndpoint, intersection,
            ),
            legScale: getLineScale(legEdge.remote, legEdge.endpoint, intersection),
          } : null;
        };
        const matchings = [upperLegEdges, [...upperLegEdges].reverse()];
        const candidates = matchings.flatMap((legEdges) => {
          const pairs = pelvisEdges.map((pelvisEdge, index) => resolvePair(pelvisEdge, legEdges[index]));
          if (pairs.some((pair) => pair === null)) return [];
          const outerPair = pairs[0]!;
          const innerPair = pairs[1]!;
          const outerDistance = Math.hypot(
            outerPair.intersection.x - center.x, outerPair.intersection.y - center.y,
          );
          const innerDistance = Math.hypot(
            innerPair.intersection.x - center.x, innerPair.intersection.y - center.y,
          );
          if (innerPair.pelvisScale < -1e-7
            || outerDistance > joint.radius * 6 || innerDistance > joint.radius * 4) return [];
          const extensionPenalty = [outerPair, innerPair].reduce((total, pair) => total
            + (pair.pelvisScale >= 1 - 1e-7 ? 0 : 1)
            + (pair.legScale >= 1 - 1e-7 ? 0 : 1), 0);
          return [{ pairs: [outerPair, innerPair], extensionPenalty,
            cost: outerDistance ** 2 + innerDistance ** 2 }];
        }).sort((first, second) => first.extensionPenalty - second.extensionPenalty || first.cost - second.cost);
        const outerCandidates = upperLegEdges.flatMap((legEdge) => {
          const pair = resolvePair(pelvisEdges[0], legEdge);
          if (!pair) return [];
          const distance = Math.hypot(pair.intersection.x - center.x, pair.intersection.y - center.y);
          const extensionPenalty = (pair.pelvisScale >= 1 - 1e-7 ? 0 : 1)
            + (pair.legScale >= 1 - 1e-7 ? 0 : 1);
          return distance <= joint.radius * 6 ? [{ pair, distance, extensionPenalty }] : [];
        }).sort((first, second) => first.extensionPenalty - second.extensionPenalty || first.distance - second.distance);
        const idealOuter = outerCandidates.find((candidate) => candidate.extensionPenalty === 0);
        // A true two-ray outer extension has priority. Use a complete pairing
        // only when its outer leg edge is the same; otherwise retain that outer
        // miter and bridge the unresolved inner side. Without an ideal outer
        // ray, prefer the best complete pairing so a valid inner join is kept.
        const selected = idealOuter
          ? candidates.find((candidate) => samePointRef(candidate.pairs[0].legVertex, idealOuter.pair.legVertex))
          : candidates[0];
        if (selected) {
          for (const pair of selected.pairs) {
            for (const face of allConnected) {
              face.vertices.forEach((vertex, index) => {
                if (samePointRef(vertex, pair.pelvisVertex) || samePointRef(vertex, pair.legVertex)) {
                  points.set(`${face.id}:${index}`, pair.intersection);
                }
              });
            }
          }
          jointIds.add(joint.id);
          continue;
        }

        // If no compatible complete pairing is usable, retain the best outer
        // miter and let a fill-only bridge close the inner gap.
        const outerFallback = (idealOuter ?? outerCandidates[0])?.pair;
        if (outerFallback) {
          for (const face of allConnected) {
            face.vertices.forEach((vertex, index) => {
              if (samePointRef(vertex, outerFallback.pelvisVertex)
                || samePointRef(vertex, outerFallback.legVertex)) {
                points.set(`${face.id}:${index}`, outerFallback.intersection);
              }
            });
          }
          fillOnlyJointIds.add(joint.id);
          continue;
        }
      }
    }

    // Two ordinary axes define two cross-sections even when one section belongs
    // to a compound surface spanning several faces/groups (shoulder band +
    // torso, for example). Collapse that compound side after shared edges are
    // removed, and pair it with the single outgoing child face.
    if (joint.axes.filter((axis) => !axis.alignment).length !== 2) continue;
    const connected = allConnected;
    const outgoingFaces = connected.filter((face) => {
      const target = face.rotationTarget;
      if (target.type !== "child") return false;
      return rig.joints.find((candidate) => candidate.id === target.childJointId)
        ?.parentJointId === joint.id;
    });
    if (outgoingFaces.length !== 1) continue;
    const outgoingFace = outgoingFaces[0];
    const edges = connected.flatMap((face) => {
      const facePoints = getFacePoints(rig, face);
      return face.vertices.flatMap((vertex, index) => {
        if (vertex.jointId !== joint.id) return [];
        const endpoint = facePoints[index];
        return [-1, 1].flatMap((offset) => {
          const remoteIndex = (index + offset + face.vertices.length) % face.vertices.length;
          const remoteVertex = face.vertices[remoteIndex];
          if (remoteVertex.jointId === joint.id) return [];
          // An edge referenced by another face in the same group is internal,
          // so only unshared silhouette edges are candidates for extension.
          if (connected.some((candidate) => candidate.id !== face.id
            && hasMatchingEdge(candidate, vertex, remoteVertex))) return [];
          return [{ face, index, vertex, endpoint, remote: facePoints[remoteIndex] }];
        });
      });
    });
    if (edges.length !== 4) continue;
    const firstEdges = edges.filter((edge) => edge.face.id !== outgoingFace.id);
    const secondEdges = edges.filter((edge) => edge.face.id === outgoingFace.id);
    if (firstEdges.length !== 2 || secondEdges.length !== 2) continue;

    const center = getJointWorldTransform(rig, joint.id);
    const averageRemote = (faceEdges: typeof edges): Point => ({
      x: faceEdges.reduce((total, edge) => total + edge.remote.x, 0) / faceEdges.length,
      y: faceEdges.reduce((total, edge) => total + edge.remote.y, 0) / faceEdges.length,
    });
    const firstRemote = averageRemote(firstEdges);
    const secondRemote = averageRemote(secondEdges);
    // Traverse through the joint: the first face enters it and the second
    // leaves it. Equal cross-product signs are the same silhouette side.
    const firstDirection = { x: center.x - firstRemote.x, y: center.y - firstRemote.y };
    const secondDirection = { x: secondRemote.x - center.x, y: secondRemote.y - center.y };
    const side = (edge: (typeof edges)[number], direction: Point): number => {
      const cross = direction.x * (edge.endpoint.y - center.y)
        - direction.y * (edge.endpoint.x - center.x);
      return Math.abs(cross) < 1e-7 ? 0 : Math.sign(cross);
    };
    const matchings = [
      [[firstEdges[0], secondEdges[0]], [firstEdges[1], secondEdges[1]]],
      [[firstEdges[0], secondEdges[1]], [firstEdges[1], secondEdges[0]]],
    ];
    const candidates = matchings.flatMap((matching) => {
      const pairs = matching.map(([first, second]) => {
        const intersection = getLineIntersection(first.remote, first.endpoint, second.remote, second.endpoint)
          ?? (Math.hypot(first.endpoint.x - second.endpoint.x, first.endpoint.y - second.endpoint.y) < 1e-7
            ? first.endpoint : null);
        return intersection ? { first, second, intersection } : null;
      });
      if (pairs.some((pair) => !pair)) return [];
      const sideMismatch = matching.reduce((total, [first, second]) => {
        const firstSide = side(first, firstDirection);
        const secondSide = side(second, secondDirection);
        return total + (firstSide !== 0 && secondSide !== 0 && firstSide === secondSide ? 0 : 1);
      }, 0);
      const cost = pairs.reduce((total, pair) => total
        + (pair!.first.endpoint.x - pair!.second.endpoint.x) ** 2
        + (pair!.first.endpoint.y - pair!.second.endpoint.y) ** 2, 0);
      return [{ pairs: pairs as Array<NonNullable<(typeof pairs)[number]>>, sideMismatch, cost }];
    }).sort((first, second) => first.sideMismatch - second.sideMismatch || first.cost - second.cost);
    const selected = candidates[0];
    if (!selected) continue;
    for (const { first, second, intersection } of selected.pairs) {
      for (const face of connected) {
        face.vertices.forEach((vertex, index) => {
          if (samePointRef(vertex, first.vertex) || samePointRef(vertex, second.vertex)) {
            points.set(`${face.id}:${index}`, intersection);
          }
        });
      }
    }
    jointIds.add(joint.id);
  }
  return { points, jointIds, fillOnlyJointIds };
}

function getLineScale(start: Point, end: Point, point: Point): number {
  const x = end.x - start.x;
  const y = end.y - start.y;
  const lengthSquared = x * x + y * y;
  if (lengthSquared < 1e-12) return Number.NEGATIVE_INFINITY;
  return ((point.x - start.x) * x + (point.y - start.y) * y) / lengthSquared;
}

function getLineIntersection(firstStart: Point, firstEnd: Point, secondStart: Point, secondEnd: Point): Point | null {
  const firstX = firstEnd.x - firstStart.x;
  const firstY = firstEnd.y - firstStart.y;
  const secondX = secondEnd.x - secondStart.x;
  const secondY = secondEnd.y - secondStart.y;
  const denominator = firstX * secondY - firstY * secondX;
  if (Math.abs(denominator) < 1e-9) return null;
  const offsetX = secondStart.x - firstStart.x;
  const offsetY = secondStart.y - firstStart.y;
  const scale = (offsetX * secondY - offsetY * secondX) / denominator;
  return { x: firstStart.x + firstX * scale, y: firstStart.y + firstY * scale };
}

function compareItemStackOrder(
  rig: Rig,
  first: { groupId?: string; order: number; depth?: number; connectionGroupId?: string; vectorPriority?: number },
  second: { groupId?: string; order: number; depth?: number; connectionGroupId?: string; vectorPriority?: number },
): number {
  // Procedural connection sheets may supply a stable within-connection paint
  // order. Ordinary registered spheres, tubes and faces—including frame-body
  // parts—do not: their actual surface depth determines their order.
  if (first.connectionGroupId && first.connectionGroupId === second.connectionGroupId) {
    const vectorDifference = (first.vectorPriority ?? 0) - (second.vectorPriority ?? 0);
    if (vectorDifference !== 0) return vectorDifference;
  }
  // SVG uses painter's order: draw the camera-farther item first, then let
  // nearer items cover it.
  const depthDifference = (first.depth ?? 0) - (second.depth ?? 0);
  if (Math.abs(depthDifference) > 1e-7) return depthDifference;
  return first.order - second.order;
}

function hasMatchingEdge(
  face: Rig["faces"][number],
  start: Rig["faces"][number]["vertices"][number],
  end: Rig["faces"][number]["vertices"][number],
): boolean {
  return face.vertices.some((candidateStart, index) => {
    const candidateEnd = face.vertices[(index + 1) % face.vertices.length];
    return (samePointRef(candidateStart, start) && samePointRef(candidateEnd, end))
      || (samePointRef(candidateStart, end) && samePointRef(candidateEnd, start));
  });
}

function samePointRef(
  first: Rig["faces"][number]["vertices"][number],
  second: Rig["faces"][number]["vertices"][number],
): boolean {
  return first.jointId === second.jointId
    && first.axisId === second.axisId
    && first.side === second.side;
}

function getFaceOrder(rig: Rig, face: Rig["faces"][number]): number {
  if (face.layerOrder !== undefined) return face.layerOrder;
  const ids = [...new Set(face.vertices.map((vertex) => vertex.jointId))];
  const total = ids.reduce(
    (sum, id) => sum + (rig.joints.find((joint) => joint.id === id)?.renderOrder ?? 0),
    0,
  );
  return total / Math.max(ids.length, 1) + face.orderOffset;
}

function isGroupVisible(rig: Rig, groupId: string | undefined): boolean {
  if (!groupId) return true;
  return rig.groups.find((group) => group.id === groupId)?.visible ?? true;
}

function resolveColor(rig: Rig, color: string | undefined, paletteId: string | undefined): string {
  return paletteId ? rig.palette.find((entry) => entry.id === paletteId)?.color ?? color ?? rig.defaultColor : color ?? rig.defaultColor;
}


function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  })[character] ?? character);
}

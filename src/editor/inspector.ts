import type { RigState } from "../rig/rig-state.ts";
import { getAxisWorldAngle, getJointWorldTransform } from "../rig/geometry.ts";
import {
  DEFAULT_FACE_FRONT_POINTS,
  DEFAULT_FACE_CHEEKBONE_CENTER,
  DEFAULT_FACE_CHEEKBONE_RADIUS,
  DEFAULT_FACE_PROFILE_POINTS,
  DEFAULT_FACE_SKULL_JAW_ATTACH_DEPTH,
  DEFAULT_FACE_SKULL_JAW_ATTACH_HEIGHT,
  DEFAULT_FACE_SKULL_JAW_ATTACH_WIDTH,
  DEFAULT_HEAD_SPHERE_RADIUS,
} from "../rig/head-silhouette.ts";
import type { EditorSelection, EditorViewState } from "./types.ts";
import { COMPACT_WORKSPACE_MEDIA } from "./responsive-layout.ts";
import { bindRangeGesture } from "./range-gesture.ts";
import { getBasicHeadControls } from "./head-basic-controls.ts";

type LivePreview = { start: () => void; end: () => void };

export function createInspector(): HTMLElement {
  const element = document.createElement("aside");
  element.className = "inspector";
  return element;
}

export function renderInspector(
  element: HTMLElement,
  state: RigState,
  selection: EditorSelection,
  setSelection: (selection: EditorSelection) => void,
  viewState: EditorViewState,
  setViewState: (next: Partial<EditorViewState>) => void,
  livePreview?: LivePreview,
): void {
  const compactInspector = typeof window !== "undefined"
    && window.matchMedia?.(COMPACT_WORKSPACE_MEDIA).matches === true;
  const inspectorDataset = element.dataset;
  if (compactInspector && inspectorDataset && inspectorDataset.mobileSectionsInitialized !== "true") {
    inspectorDataset.mobileSectionsInitialized = "true";
    inspectorDataset.collapsedSections = "selection,layers,color";
  } else if (!compactInspector && inspectorDataset?.mobileSectionsInitialized === "true") {
    delete inspectorDataset.mobileSectionsInitialized;
    inspectorDataset.collapsedSections = "";
  }
  const collapsedSections = new Set((inspectorDataset?.collapsedSections ?? "").split(",").filter(Boolean));
  const sectionId = viewState.inspectorTab;
  const joint = selection.jointId ? state.getJoint(selection.jointId) : null;
  const selectedOptionJoints = selection.jointIds
    .map((jointId) => state.getJoint(jointId))
    .filter((candidate) => !candidate.isVirtual);
  const allSelectedBodiesVisible = selectedOptionJoints.every((candidate) => candidate.bodyVisible);
  const someSelectedBodiesVisible = selectedOptionJoints.some((candidate) => candidate.bodyVisible);
  const allSelectedOutlinesVisible = selectedOptionJoints.every((candidate) => candidate.outlineVisible !== false);
  const someSelectedOutlinesVisible = selectedOptionJoints.some((candidate) => candidate.outlineVisible !== false);
  const allSelectedExtensionsEnabled = selectedOptionJoints.every((candidate) => candidate.faceExtensionEnabled !== false);
  const someSelectedExtensionsEnabled = selectedOptionJoints.some((candidate) => candidate.faceExtensionEnabled !== false);
  const selectedAxis = joint?.axes.find((axis) => axis.id === selection.axisId);
  const selectedAxisWorldAngle = joint && selectedAxis
    ? getAxisWorldAngle(state.rig, joint, selectedAxis)
    : null;
  const selectedAxisDisplayAngle = selectedAxisWorldAngle === null ? null : toSignedAngle(selectedAxisWorldAngle);
  const selectedFace = state.getFace(viewState.selectedFaceId);
  const selectedShape = viewState.selectedShapeId ? state.rig.artShapes?.find((shape) => shape.id === viewState.selectedShapeId) ?? null : null;
  const selectedShapeIds = (viewState.selectedShapeIds ?? (selectedShape ? [selectedShape.id] : []))
    .filter((id) => state.rig.artShapes?.some((shape) => shape.id === id));
  const selectedShapeVertex = selectedShape?.vertices.find((vertex) => vertex.id === viewState.selectedShapeVertexId) ?? null;
  const selectedCompositeMode = selectedShape?.compositeMode ?? "paint";
  const selectedCompositeGroup = selectedShape ? selectedShape.compositeGroupId ?? `composite-${selectedShape.id}` : "";
  const compositeGroups = [...new Set((state.rig.artShapes ?? []).map((shape) => shape.compositeGroupId ?? `composite-${shape.id}`))];
  const compositeGroupDefinitions = state.rig.artCompositeGroups ?? [];
  const topCompositeGroup = (groupId: string) => {
    let current = groupId;
    const visited = new Set<string>();
    while (!visited.has(current)) {
      visited.add(current);
      const parent = compositeGroupDefinitions.find((group) => group.id === current)?.parentGroupId;
      if (!parent) return current;
      current = parent;
    }
    return current;
  };
  const selectedTopCompositeGroups = [...new Set(selectedShapeIds.map((shapeId) => {
    const shape = state.rig.artShapes?.find((candidate) => candidate.id === shapeId)!;
    return topCompositeGroup(shape.compositeGroupId ?? `composite-${shape.id}`);
  }))];
  const selectedShapeIdSet = new Set(selectedShapeIds);
  const completeNestedSelection = selectedTopCompositeGroups.length >= 2
    && (state.rig.artShapes ?? []).every((shape) => !selectedTopCompositeGroups.includes(topCompositeGroup(shape.compositeGroupId ?? `composite-${shape.id}`))
      || selectedShapeIdSet.has(shape.id));
  const selectedCompositeDefinition = compositeGroupDefinitions.find((group) => group.id === selectedCompositeGroup);
  const shapeBindingOptions = state.rig.joints.flatMap((candidateJoint) => candidateJoint.axes.flatMap((axis) => (
    axis.pointSides.map((side) => ({ jointId: candidateJoint.id, axisId: axis.id, side }))
  )));
  const selectedFaceColor = selectedFace.color ?? state.rig.defaultColor;
  const hasFaceColorOverride = selectedFace.color !== undefined;
  const selectedJointColor = joint?.color ?? state.rig.defaultColor;
  const hasJointColorOverride = joint?.color !== undefined;
  const faceRotation = state.getFaceRotationAngle(viewState.selectedFaceId);
  const jointWorld = joint ? getJointWorldTransform(state.rig, joint.id) : null;
  const groupOrder = (_groupId: string | undefined) => 0;
  const elementLayers = state.rig.elementLayers ?? { spheres: true, tubes: true, faces: true };
  const isTubeFace = (face: typeof selectedFace) => Boolean(face.cameraFacingLimb || face.proceduralSurface === "peer-capsule");
  const selectedFaceKind = isTubeFace(selectedFace) ? "튜브" : "면";
  const layerGroupFilterId = state.rig.groups.some((group) => group.id === viewState.layerGroupFilterId)
    ? viewState.layerGroupFilterId ?? null : null;
  const isFilteredLayerGroup = (groupId: string | undefined) => !layerGroupFilterId || groupId === layerGroupFilterId;
  const peerLayerGroupId = (peerGroup: typeof state.rig.peerGroups[number]) => {
    const sourceFace = peerGroup.sourceFaceId
      ? state.rig.faces.find((face) => face.id === peerGroup.sourceFaceId)
      : state.rig.faces.find((face) => face.proceduralSurface === "peer-capsule"
        && face.rotationTarget.type === "peer" && face.rotationTarget.peerGroupId === peerGroup.id);
    if (sourceFace?.groupId) return sourceFace.groupId;
    const memberGroupIds = [...new Set(peerGroup.jointIds
      .map((jointId) => state.rig.joints.find((candidate) => candidate.id === jointId)?.groupId)
      .filter((groupId): groupId is string => Boolean(groupId)))];
    return memberGroupIds.length === 1 ? memberGroupIds[0] : undefined;
  };
  const sphereJointItems = state.rig.joints.filter((item) => (!item.isVirtual || item.bodyVisible)
    && isFilteredLayerGroup(item.groupId));
  const sphereShapeItems = (state.rig.artShapes ?? []).filter((item) => item.kind === "sphere" && isFilteredLayerGroup(item.groupId));
  const tubeFaceItems = state.rig.faces.filter((item) => isTubeFace(item) && isFilteredLayerGroup(item.groupId));
  const tubeShapeItems = (state.rig.artShapes ?? []).filter((item) => item.kind === "line" && isFilteredLayerGroup(item.groupId));
  const faceItems = state.rig.faces.filter((item) => !isTubeFace(item) && isFilteredLayerGroup(item.groupId));
  const faceShapeItems = (state.rig.artShapes ?? []).filter((item) => item.kind !== "sphere" && item.kind !== "line"
    && isFilteredLayerGroup(item.groupId));
  const derivedLayerItems = state.rig.peerGroups.flatMap((group) => (group.derivedCapsules ?? [])
    .map((section) => ({ group, section })));
  const filteredDerivedLayerItems = derivedLayerItems.filter(({ group }) => isFilteredLayerGroup(peerLayerGroupId(group)));
  const generatedPeerTubeItems = state.rig.peerGroups.filter((group) => group.virtualCapsule
    && isFilteredLayerGroup(peerLayerGroupId(group))
    && !state.rig.faces.some((face) => face.proceduralSurface === "peer-capsule"
      && face.rotationTarget.type === "peer" && face.rotationTarget.peerGroupId === group.id));
  const connectionTubeLayerItems = [
    ...(state.rig.faces.some((face) => face.proceduralSurface === "torso") ? [
      { id: "shoulder-chest-tube:0", ownerFaceId: "torso" },
      { id: "shoulder-chest-tube:1", ownerFaceId: "torso" },
      { id: "chest-waist-tube:0", ownerFaceId: "torso" },
      { id: "chest-waist-tube:1", ownerFaceId: "torso" },
    ] : []),
    ...(state.rig.faces.some((face) => face.proceduralSurface === "waist-hip") ? [
      { id: "waist-hip-tube:0", ownerFaceId: "waist-hip" },
      { id: "waist-hip-tube:1", ownerFaceId: "waist-hip" },
    ] : []),
  ].filter((item) => isFilteredLayerGroup(state.rig.faces.find((face) => face.id === item.ownerFaceId)?.groupId));
  const faceLayerOrder = state.getFaceLayerOrder(selectedFace.id);
  const faceFinalOrder = groupOrder(selectedFace.groupId) + faceLayerOrder;
  const shapeLayerOrder = selectedShape?.layerOrder ?? 0;
  const shapeFinalOrder = selectedShape ? groupOrder(selectedShape.groupId) + shapeLayerOrder : 0;
  const hasEarlierCompositePaint = selectedShape ? (state.rig.artShapes ?? []).some((shape) => {
    if (shape.id === selectedShape.id || (shape.compositeMode ?? "paint") !== "paint"
      || (shape.compositeGroupId ?? `composite-${shape.id}`) !== selectedCompositeGroup) return false;
    const order = groupOrder(shape.groupId) + shape.layerOrder;
    return order < shapeFinalOrder || order === shapeFinalOrder && shape.id.localeCompare(selectedShape.id) < 0;
  }) : false;
  const relations = joint ? [
    ...(joint.parentJointId ? [{ label: `부모 ${joint.parentJointId}`, movingId: joint.id, anchorId: joint.parentJointId }] : []),
    ...state.rig.joints.filter((candidate) => candidate.parentJointId === joint.id)
      .map((child) => ({ label: `자식 ${child.id}`, movingId: child.id, anchorId: joint.id })),
  ] : [];
  const selectedDerivedCapsule = state.rig.peerGroups.flatMap((group) => (group.derivedCapsules ?? [])
    .map((section) => ({ group, section })))
    .find(({ section }) => section.id === viewState.selectedDerivedCapsuleId);
  const selectedPeerCapsule = viewState.selectedPeerGroupId
    ? state.rig.peerGroups.find((group) => group.id === viewState.selectedPeerGroupId && group.virtualCapsule)
    : undefined;
  const relatedPeerGroups = !selectedDerivedCapsule && !selectedPeerCapsule && joint ? state.rig.peerGroups.filter((group) => group.jointIds.length === 2
    && group.jointIds.includes(joint.id)) : [];
  const selectedTargetType = selectedShape ? "shape" : selectedPeerCapsule ? "capsule" : viewState.selectedTarget;
  const selectedTargetName = selectedShape?.id ?? (viewState.selectedTarget === "joint"
    ? selectedDerivedCapsule ? `${selectedDerivedCapsule.section.id} (가상 캡슐)` : selectedPeerCapsule?.id ?? joint?.id ?? "선택 없음"
    : selectedFace.id);

  const targetSummary = `
    <div class="selection-target-summary is-${selectedTargetType}">
      <span class="target-kind is-${selectedTargetType}">${selectedDerivedCapsule || selectedPeerCapsule ? "가상 캡슐" : selectedTargetType === "joint" ? "관절" : selectedTargetType === "face" ? selectedFaceKind : "도형"}</span>
      <div><small>현재 편집 대상</small><strong>${escapeHtml(selectedTargetName)}</strong></div>
    </div>`;

  const jointMarkup = joint && !selectedPeerCapsule ? `
    <h2>관절 속성</h2>
    <div class="property-group">
      <span class="eyebrow">선택 관절</span>
      <strong class="selection-name">${escapeHtml(joint.id)}</strong>
      ${selection.jointIds.length > 1 ? `<span class="multi-selection-count">${selection.jointIds.length}개 관절 선택됨</span>` : ""}
      ${selectedOptionJoints.length ? `<div class="joint-output-options">
        <strong>선택 관절 일괄 출력</strong>
        <label class="face-override-toggle"><input type="checkbox" data-selected-joint-body${allSelectedBodiesVisible ? " checked" : ""} />관절을 그림에 표시</label>
        <label class="face-override-toggle"><input type="checkbox" data-selected-joint-outlines${allSelectedOutlinesVisible ? " checked" : ""} />관절 외곽선 표시</label>
        <label class="face-override-toggle"><input type="checkbox" data-selected-joint-extension${allSelectedExtensionsEnabled ? " checked" : ""} />숨김 관절의 연결 면 연장</label>
        <p class="hint">${selectedOptionJoints.length}개 관절에 함께 적용합니다. 관절 표시는 관절 원만 숨기며 편집 가이드와 연결 면은 유지합니다. 전역 외곽선·면 연장 스위치가 꺼져 있으면 개별 설정도 화면에 나타나지 않습니다.</p>
      </div>` : ""}
      <div class="numeric-field-grid">
        <label for="joint-world-x"><span>월드 X</span><input id="joint-world-x" type="number" step="1" value="${jointWorld!.x.toFixed(1)}" /></label>
        <label for="joint-world-y"><span>월드 Y</span><input id="joint-world-y" type="number" step="1" value="${jointWorld!.y.toFixed(1)}" /></label>
        <label for="joint-world-z"><span>월드 Z</span><input id="joint-world-z" type="number" step="0.1" value="${joint.z.toFixed(1)}" /></label>
      </div>
      <div class="joint-layer-actions">
        <span>겹침 순서</span>
        <div>${renderLayerStepButtons("joint", true)}</div>
      </div>
      <button type="button" data-face-to-shape>면 데이터로 자유 도형 생성</button>
    </div>
    <label class="field-label" for="parent-joint">부모 관절</label>
    <select id="parent-joint" class="parent-select">
      <option value="">없음 (최상위)</option>
      ${state.getValidParents(joint.id).map((candidateId) => `<option value="${escapeHtml(candidateId)}"${candidateId === joint.parentJointId ? " selected" : ""}>${escapeHtml(candidateId)}</option>`).join("")}
    </select>
    <p class="hint">부모를 변경해도 현재 화면 포즈는 유지됩니다.</p>
    ${joint.parentJointId ? `<label class="joint-distance-field"><span>포즈 거리 비율<small>체형 기준 거리의 백분율 · 100%는 원래 길이</small></span><input type="number" min="0" step="1" value="${state.getJointDistancePercent(joint.id).toFixed(1)}" data-distance-percent="${escapeHtml(joint.id)}" aria-label="${escapeHtml(joint.id)} 포즈 거리 비율" /></label>` : ""}
    ${relatedPeerGroups.map((group) => {
      const distance = state.getPeerGroupDistance(group.id)!;
      const distanceRangeMax = Math.max(300, Math.ceil(distance * 2 / 10) * 10);
      const chestBand = group.derivedCapsules?.find((section) => section.id === "chest-band");
      return `
      <div class="joint-distance-section">
        <strong>${escapeHtml(group.id)} ${group.relationship === "parent-child" ? "원점 고정 가상 캡슐" : group.virtualCapsule ? "가상 캡슐" : "동등 관계"}</strong>
        <label class="face-override-toggle"><input type="checkbox" data-peer-capsule="${escapeHtml(group.id)}"${group.virtualCapsule ? " checked" : ""} />두 관절을 가상 캡슐로 표시</label>
        <label class="field-label"><span>축 확장 기준</span><select data-peer-axis-expansion="${escapeHtml(group.id)}"><option value="centered"${(group.axisExpansionRule?.mode ?? "centered") === "centered" ? " selected" : ""}>중심에서 동등 확장</option><option value="directional"${group.axisExpansionRule?.mode === "directional" ? " selected" : ""}>첫 관절 고정·단방향</option></select></label>
        ${group.virtualCapsule ? `<label class="field-label"><span>편집 가이드 표시</span><select data-peer-capsule-display="${escapeHtml(group.id)}"><option value="capsule"${group.virtualCapsuleDisplay !== "joints" ? " selected" : ""}>하나의 캡슐</option><option value="joints"${group.virtualCapsuleDisplay === "joints" ? " selected" : ""}>양끝 관절</option></select></label>` : ""}
        ${group.virtualCapsule ? `<label class="face-override-toggle"><input type="checkbox" data-peer-tube-visible="${escapeHtml(group.id)}"${group.tubeVisible === false ? "" : " checked"} />연결 튜브 출력</label><label class="face-override-toggle"><input type="checkbox" data-peer-member-selectable="${escapeHtml(group.id)}"${group.memberJointsSelectable === false ? "" : " checked"} />개별 관절 선택</label>` : ""}
        ${group.virtualCapsule ? `<label class="field-label"><span>직접 조작 단위</span><select data-peer-interaction-mode="${escapeHtml(group.id)}"><option value="capsule"${group.interactionMode !== "joints" ? " selected" : ""}>캡슐 단위</option><option value="joints"${group.interactionMode === "joints" ? " selected" : ""}>개별 관절</option></select></label>` : ""}
        <label class="field-label"><span>축 확장 기준</span><select data-peer-axis-expansion="${escapeHtml(group.id)}"><option value="centered"${(group.axisExpansionRule?.mode ?? "centered") === "centered" ? " selected" : ""}>중심에서 동등 확장</option><option value="directional"${group.axisExpansionRule?.mode === "directional" ? " selected" : ""}>첫 관절 고정·단방향</option></select></label>
        <label class="joint-distance-field"><span>${group.virtualCapsule ? "캡슐 길이" : "관절 중심 간격"}<small>${group.relationship === "parent-child" || group.axisExpansionRule?.mode === "directional" ? "양 끝 중심 간격 · 원점 관절 고정" : "양 끝 중심 간격 · 중점 기준 대칭 이동"}</small></span><input type="number" min="0" step="any" value="${distance.toFixed(2)}" data-peer-distance="${escapeHtml(group.id)}" aria-label="${escapeHtml(group.id)} ${group.relationship === "parent-child" ? "원점 고정 캡슐 길이" : "동등 관절 중심 간격"}" /></label>
        <input class="peer-distance-range" type="range" min="0" max="${distanceRangeMax}" step="1" value="${distance.toFixed(2)}" data-peer-distance-range="${escapeHtml(group.id)}" aria-label="${escapeHtml(group.id)} 캡슐 길이 슬라이더" />
        <div class="peer-distance-actions" aria-label="${escapeHtml(group.id)} 간격 빠른 조정">
          <button type="button" data-peer-distance-step="-10" data-peer-group="${escapeHtml(group.id)}">−10</button>
          <button type="button" data-peer-distance-step="-1" data-peer-group="${escapeHtml(group.id)}">−1</button>
          <button type="button" data-peer-distance-step="1" data-peer-group="${escapeHtml(group.id)}">+1</button>
          <button type="button" data-peer-distance-step="10" data-peer-group="${escapeHtml(group.id)}">+10</button>
        </div>
        ${chestBand ? `<div class="numeric-field-grid"><label><span>가슴 폭</span><input type="number" min="0" step="1" value="${(chestBand.negativeDistance + chestBand.positiveDistance).toFixed(1)}" data-chest-band="width" data-peer-group="${escapeHtml(group.id)}" /></label><label><span>가슴 구 반지름</span><input type="number" min="1" step="1" value="${chestBand.radius}" data-chest-band="radius" data-peer-group="${escapeHtml(group.id)}" /></label><label><span>어깨→가슴 간격</span><input type="number" step="1" value="${chestBand.offset.y}" data-chest-band="gap" data-peer-group="${escapeHtml(group.id)}" /></label></div><input class="peer-distance-range" type="range" min="-120" max="160" step="1" value="${chestBand.offset.y}" data-chest-band="gap" data-peer-group="${escapeHtml(group.id)}" aria-label="어깨에서 가슴까지 간격" />` : ""}
      </div>`;
    }).join("")}
    ${relations.length ? `
      <div class="joint-distance-section">
        <div class="section-heading"><h3>관절 간 거리</h3></div>
        ${relations.map((relation) => {
          const moving = getJointWorldTransform(state.rig, relation.movingId);
          const anchor = getJointWorldTransform(state.rig, relation.anchorId);
          const movingJoint = state.getJoint(relation.movingId);
          const distance = movingJoint.parentJointId === relation.anchorId
            ? Math.hypot(movingJoint.x, movingJoint.y, movingJoint.z - state.getJoint(relation.anchorId).z)
            : Math.hypot(moving.x - anchor.x, moving.y - anchor.y,
              movingJoint.z - state.getJoint(relation.anchorId).z);
          return `<label class="joint-distance-field"><span>${escapeHtml(relation.label)}<small>${escapeHtml(relation.movingId)} 이동 · ${escapeHtml(relation.anchorId)} 고정</small></span><input type="number" min="0" step="any" value="${distance.toFixed(2)}" data-distance-moving="${escapeHtml(relation.movingId)}" data-distance-anchor="${escapeHtml(relation.anchorId)}" aria-label="${escapeHtml(relation.label)} 관절 간 거리" /></label>`;
        }).join("")}
        <p class="hint">거리를 바꾸면 이동 관절과 그 하위 관절이 함께 이동합니다. 거리가 0이면 다시 늘릴 때 오른쪽 방향을 사용합니다.</p>
      </div>` : ""}
    <label class="field-label" for="joint-radius">반지름</label>
    <div class="range-number-control">
      <input id="joint-radius" type="range" min="8" max="80" step="1" value="${joint.radius}" />
      <input id="joint-radius-number" type="number" step="any" value="${joint.radius.toFixed(2)}" aria-label="관절 반지름 숫자 입력" />
    </div>
    <div class="joint-surface-profile">
      <strong>표면 프로필: ${escapeHtml(joint.surfaceProfileId ?? "원형 (없음)")}</strong>
      <div class="numeric-field-grid">
        ${(["x", "y", "z"] as const).map((axis) => `<label><span>로컬 ${axis.toUpperCase()} 스케일${axis === "z" ? " (두께)" : ""}</span><input type="number" step="any" value="${(joint.surfaceScale?.[axis] ?? 1).toFixed(2)}" data-surface-scale-axis="${axis}" /></label>`).join("")}
      </div>
      <div class="axis-side-options" aria-label="캡슐 평면 축">${(["x", "y", "z"] as const).map((axis) => {
        const active = joint.capsuleFlatAxes?.includes(axis) ?? false;
        const fixedShoulderAxis = joint.capsuleFlatAlignment === "peer-outward";
        return `<label><input type="checkbox" data-capsule-axis="${axis}"${active ? " checked" : ""}${fixedShoulderAxis || !active && (joint.capsuleFlatAxes?.length ?? 0) >= 2 ? " disabled" : ""} />${axis.toUpperCase()} 평면</label>`;
      }).join("")}</div>
      ${(joint.capsuleFlatAxes ?? []).map((axis) => `<label class="field-label">${joint.capsuleFlatAlignment === "peer-outward" ? "어깨 바깥 길이" : `${axis.toUpperCase()} 평면 길이`}<input type="number" min="0" step="0.5" value="${(joint.capsuleFlatLengths?.[axis] ?? joint.radius).toFixed(1)}" data-capsule-length="${axis}" /></label><label class="field-label"><span>${axis.toUpperCase()} 축 확장 기준</span><select data-capsule-axis-expansion="${axis}"><option value="centered"${(joint.capsuleAxisExpansionRules?.[axis]?.mode ?? "centered") === "centered" ? " selected" : ""}>중심에서 동등 확장</option><option value="directional"${joint.capsuleAxisExpansionRules?.[axis]?.mode === "directional" ? " selected" : ""}>음의 끝 고정·단방향</option></select></label>`).join("")}
      <p class="hint">${joint.capsuleFlatAlignment === "peer-outward" ? "어깨 중심은 몸통 쪽 안쪽 구입니다. 길이를 늘리면 바깥 구와 연결된 팔 전체가 몸 바깥으로 이동합니다." : "X/Y/Z는 표면 크기입니다. 캡슐 평면은 최대 2축까지 선택해 캡슐 또는 둥근사각형 단면으로 확장합니다."}</p>
    </div>
    <div class="axis-section">
      <div class="section-heading"><h3>관절 3D 회전</h3></div>
      ${(["x", "y", "z"] as const).map((axis) => {
        const value = axis === "x" ? joint.localRotationX ?? 0 : axis === "y" ? joint.localRotationY ?? 0 : joint.localRotation;
        return `<label class="field-label" for="joint-rotation-${axis}">로컬 ${axis.toUpperCase()} 축</label><div class="range-number-control angle-control"><input id="joint-rotation-${axis}" type="range" min="-180" max="180" step="1" value="${toSignedAngle(value)}" data-joint-rotation-axis="${axis}" /><span><input type="number" min="-180" max="180" step="1" value="${toSignedAngle(value)}" data-joint-rotation-number="${axis}" />°</span></div>`;
      }).join("")}
      <p class="hint">Z는 기존 평면 회전입니다. X·Y는 3D 관절 회전 데이터로 저장되며 다음 변환 단계에서 하위 체인에 적용됩니다.</p>
    </div>
    <div class="axis-section">
      <div class="section-heading">
        <h3>축선</h3>
        <span>${joint.axes.length}/${state.limits.maxAxesPerJoint}</span>
        <button type="button" data-add-axis${joint.axes.length >= state.limits.maxAxesPerJoint ? " disabled" : ""}>축 추가</button>
      </div>
      ${joint.axes.length === 0 ? `<p class="muted">이 관절에는 연결 축선이 없습니다.</p>` : `
        <div class="axis-tabs">
          ${joint.axes.map((axis) => {
            const editable = !axis.alignment || axis.alignment === "child-perpendicular";
            return `
            <button type="button" class="axis-tab ${editable ? "is-editable" : "is-derived"}${axis.id === selection.axisId ? " is-active" : ""}"
              data-inspector-axis="${escapeHtml(axis.id)}">
              <i class="axis-swatch"></i><span>${escapeHtml(axis.id)}</span><small>${editable ? "연결 기준" : "자동 고정"}</small>
            </button>`;
          }).join("")}
        </div>`}
      ${selectedAxis ? `
        <label class="field-label">축 끝점 길이</label>
        <input type="number" min="1" step="1" value="${(selectedAxis.length ?? joint.radius).toFixed(1)}" data-axis-length />
        <label class="field-label"><span>축 확장 기준</span><select data-joint-axis-expansion><option value="centered"${(selectedAxis.expansionRule?.mode ?? "centered") === "centered" ? " selected" : ""}>중심에서 동등 확장</option><option value="directional"${selectedAxis.expansionRule?.mode === "directional" ? " selected" : ""}>음의 끝 고정·단방향</option></select></label>
        <div class="axis-side-options" aria-label="활성 축 끝점">
          <label><input type="checkbox" data-axis-side="-1"${selectedAxis.pointSides.includes(-1) ? " checked" : ""} />− 끝점</label>
          <label><input type="checkbox" data-axis-side="1"${selectedAxis.pointSides.includes(1) ? " checked" : ""} />＋ 끝점</label>
        </div>
        <label class="field-label" for="axis-angle">선택 축 각도</label>
        <div class="range-number-control angle-control">
          <input id="axis-angle" type="range" min="-180" max="180" step="1" value="${selectedAxisDisplayAngle}"${selectedAxis.alignment && selectedAxis.alignment !== "child-perpendicular" ? " disabled" : ""} />
          <span><input id="axis-angle-number" type="number" min="-180" max="180" step="1" value="${selectedAxisDisplayAngle!.toFixed(0)}" aria-label="선택 축 각도 숫자 입력"${selectedAxis.alignment && selectedAxis.alignment !== "child-perpendicular" ? " disabled" : ""} />°</span>
        </div>
        <p class="hint">관절 반지름과 독립적으로 설정됩니다. 한쪽 끝점만 활성화하면 단일 축, 양쪽을 활성화하면 대칭 축으로 사용합니다.</p>
        <p class="hint">${selectedAxis.alignment === "child-perpendicular"
          ? "연결 면 단면과 일치하도록 표시됩니다. 회전은 위의 관절 3D 회전(X/Y/Z)으로 조절합니다."
          : selectedAxis.alignment
          ? selectedAxis.alignment === "reference-axis-outer-tangent"
            ? "이 축은 허리 축 끝점에서 고관절 원으로 이어지는 외측 접점을 자동 추적합니다."
            : `이 축은 부모 관절${selectedAxis.alignment.includes("peer") ? "과 동등 관절 중심의" : ""} 연결선과 항상 ${selectedAxis.alignment.includes("perpendicular") ? "직교" : "평행"}하도록 자동 계산됩니다.`
          : "연결 축은 관절 연결선과 직교합니다. 회전은 위의 관절 3D 회전(X/Y/Z)으로 조절합니다."}</p>` : ""}
    </div>` : "";

  const torsoExpansionMarkup = selectedFace.proceduralSurface === "torso" && selectedFace.torsoExpansion
    && selectedFace.torsoExpansion.widthAxis && selectedFace.torsoExpansion.lengthAxis ? `
      <section class="property-group torso-axis-expansion-properties">
        <span class="eyebrow">가슴 사각형 축 확장</span>
        <div class="numeric-field-grid">
          <label><span>어깨 폭 확장</span><select data-torso-axis-mode="widthAxis"><option value="centered"${selectedFace.torsoExpansion.widthAxis.mode === "centered" ? " selected" : ""}>중심에서 동등 확장</option><option value="directional"${selectedFace.torsoExpansion.widthAxis.mode === "directional" ? " selected" : ""}>각 변 독립 확장</option></select></label>
          <label><span>가슴 방향 확장</span><select data-torso-axis-mode="lengthAxis"><option value="centered"${selectedFace.torsoExpansion.lengthAxis.mode === "centered" ? " selected" : ""}>중심에서 동등 확장</option><option value="directional"${selectedFace.torsoExpansion.lengthAxis.mode === "directional" ? " selected" : ""}>단일 축·각 변 독립</option></select></label>
          <label><span>왼쪽 변 거리</span><input type="number" min="0" step="1" value="${selectedFace.torsoExpansion.widthAxis.negativeDistance}" data-torso-axis-distance="widthAxis" data-torso-axis-side="negativeDistance" /></label>
          <label><span>오른쪽 변 거리</span><input type="number" min="0" step="1" value="${selectedFace.torsoExpansion.widthAxis.positiveDistance}" data-torso-axis-distance="widthAxis" data-torso-axis-side="positiveDistance" /></label>
          <label><span>어깨쪽 변 거리</span><input type="number" min="0" step="1" value="${selectedFace.torsoExpansion.lengthAxis.negativeDistance}" data-torso-axis-distance="lengthAxis" data-torso-axis-side="negativeDistance" /></label>
          <label><span>가슴쪽 변 거리</span><input type="number" min="0" step="1" value="${selectedFace.torsoExpansion.lengthAxis.positiveDistance}" data-torso-axis-distance="lengthAxis" data-torso-axis-side="positiveDistance" /></label>
        </div>
        <p class="hint">중심 확장은 양쪽 변 거리를 같은 값으로 유지합니다. 단일 축 확장은 반대편을 고정하고 선택한 변만 이동합니다.</p>
      </section>` : "";

  const faceMarkup = `
    <h2>면 속성</h2>
    <div class="property-group">
      <span class="eyebrow">선택 면</span>
      <strong class="selection-name">${escapeHtml(selectedFace.id)}</strong>
      <div class="selection-order-summary">
        <span>면 레이어</span>
        <span>+</span>
        <span>면 ${faceLayerOrder}</span>
        <strong>= 최종 ${faceFinalOrder}</strong>
      </div>
      <div class="joint-layer-actions">
        <span>겹침 순서</span>
        <div>${renderLayerStepButtons("face", true)}</div>
      </div>
    </div>
    ${torsoExpansionMarkup}
    <p class="hint">면을 선택한 상태에서는 순서 변경과 색상 설정이 이 면에 적용됩니다.</p>`;

  const shapeMarkup = selectedShape ? `
    <section class="property-group art-shape-properties">
      <span class="eyebrow">${selectedShape.kind === "line" ? "두께 선분" : selectedShape.kind === "circle" ? "원 도형" : selectedShape.kind === "sphere" ? "구형 도형" : "자유 다각형"}</span><strong class="selection-name">${escapeHtml(selectedShape.id)}</strong>
      ${selectedShapeIds.length > 1 ? `<span class="multi-selection-count">${selectedShapeIds.length}개 도형 선택됨</span>` : ""}
      <p class="hint">${selectedShape.vertices.length}개 ${selectedShape.kind === "line" ? "끝점" : "꼭짓점"} · 선택 점 ${escapeHtml(selectedShapeVertex?.id ?? "없음")} · ${selectedShapeVertex ? escapeHtml(selectedShapeVertex.source) : ""}</p>
      ${selectedShapeVertex ? `
        <div class="shape-vertex-actions">
          <label><span>연결 대상</span><select data-shape-bind-target>
            ${shapeBindingOptions.map((target) => {
              const value = `${target.jointId}|${target.axisId}|${target.side}`;
              const active = selectedShapeVertex.source === "axis-point"
                && selectedShapeVertex.jointId === target.jointId
                && selectedShapeVertex.axisId === target.axisId
                && selectedShapeVertex.side === target.side;
              return `<option value="${escapeHtml(value)}"${active ? " selected" : ""}>${escapeHtml(target.jointId)} / ${escapeHtml(target.axisId)} / ${target.side < 0 ? "−" : "＋"}</option>`;
            }).join("")}
          </select></label>
          <div><button type="button" data-bind-shape-vertex${shapeBindingOptions.length ? "" : " disabled"}>위치 유지 연결</button><button type="button" data-snap-shape-vertex${shapeBindingOptions.length ? "" : " disabled"}>끝점 스냅</button></div>
          <div><button type="button" data-unbind-shape-vertex${selectedShapeVertex.source === "axis-point" ? "" : " disabled"}>연결 해제</button><button type="button" data-delete-shape-vertex${selectedShape.kind === "polygon" && selectedShape.vertices.length > 3 ? "" : " disabled"}>점 삭제</button></div>
        </div>` : ""}
      <label class="color-setting-row"><span>${selectedShape.kind === "line" ? "선 색상" : "채우기"}</span><input type="color" value="${escapeHtml(resolveInspectorColor(state, selectedShape.color, selectedShape.paletteId))}" data-shape-color /></label>
      <div class="shape-composite-settings">
        <label><span>합성 방식</span><select data-shape-composite-mode><option value="paint"${selectedCompositeMode === "paint" ? " selected" : ""}>채움·교차 (paint)</option><option value="overlay"${selectedCompositeMode === "overlay" ? " selected" : ""}>무늬 오버레이 (overlay)</option><option value="cutout"${selectedCompositeMode === "cutout" ? " selected" : ""}${selectedShape.kind === "line" ? " disabled" : ""}>제외 (cutout)</option></select></label>
        <label><span>합성 그룹</span><select data-shape-composite-group>${compositeGroups.map((group) => `<option value="${escapeHtml(group)}"${group === selectedCompositeGroup ? " selected" : ""}>${escapeHtml(group)}</option>`).join("")}</select></label>
        <button type="button" data-new-composite-group>새 합성 그룹</button>
        ${selectedShapeIds.length > 1 ? `<button type="button" data-create-composite-group>선택 도형을 한 그룹으로 묶기</button>
          <button type="button" data-create-nested-composite-group${completeNestedSelection ? "" : " disabled"}>선택 그룹을 상위 그룹으로 중첩</button>` : ""}
        ${selectedCompositeDefinition?.parentGroupId ? `<label><span>상위 합성 방식</span><select data-composite-group-mode><option value="paint"${(selectedCompositeDefinition.compositeMode ?? "paint") === "paint" ? " selected" : ""}>교차 (paint)</option><option value="overlay"${selectedCompositeDefinition.compositeMode === "overlay" ? " selected" : ""}>오버레이 (overlay)</option><option value="cutout"${selectedCompositeDefinition.compositeMode === "cutout" ? " selected" : ""}>제외 (cutout)</option></select></label>
          <p class="hint">상위 그룹 ${escapeHtml(selectedCompositeDefinition.parentGroupId)} 안에서 이 그룹 결과에 적용됩니다.</p>` : ""}
        <p class="hint">합성은 레이어 순서대로 적용합니다. 채움은 현재 영역과 교차하고, 오버레이는 현재 영역 안에 색을 올리며, 제외는 현재 결과에서 빠집니다.</p>
        ${selectedShapeIds.length > 1 && !completeNestedSelection ? `<p class="composite-warning">그룹 중첩은 서로 다른 그룹을 2개 이상 선택하고 각 그룹의 도형을 모두 선택해야 합니다.</p>` : ""}
        ${selectedCompositeMode !== "paint" && !hasEarlierCompositePaint ? `<p class="composite-warning">이 그룹에서 앞선 채움 도형이 없어 출력에서는 ${selectedCompositeMode === "overlay" ? "오버레이" : "제외"} 효과가 적용되지 않습니다.</p>` : ""}
      </div>
      ${selectedShape.kind === "line" ? `<label class="field-label">선 두께</label><input type="number" min="1" step="1" value="${selectedShape.strokeWidth ?? 16}" data-shape-stroke-width />` : ""}
      ${selectedShape.kind === "circle" ? `<div class="numeric-field-grid shape-radius-fields">
        <label><span>가로 반지름</span><input type="number" min="1" step="1" value="${selectedShape.radiusX ?? 1}" data-shape-radius-x /></label>
        <label><span>세로 반지름</span><input type="number" min="1" step="1" value="${selectedShape.radiusY ?? 1}" data-shape-radius-y /></label>
      </div>` : ""}
      ${selectedShape.kind === "sphere" ? `<label class="field-label"><span>구 반지름</span><input type="number" min="1" step="1" value="${selectedShape.radius ?? 1}" data-shape-sphere-radius /></label>` : ""}
      <div class="joint-layer-actions"><span>겹침 순서</span><div><button type="button" data-shape-back>← 뒤로</button><button type="button" data-shape-forward>앞으로 →</button></div></div>
      <button type="button" data-delete-shape>선택 도형${selectedShapeIds.length > 1 ? ` ${selectedShapeIds.length}개` : ""} 삭제</button>
    </section>` : "";

  const derivedCapsuleMarkup = selectedDerivedCapsule ? `
    <section class="property-group derived-capsule-properties">
      <span class="eyebrow">선택 가상 캡슐</span>
      <strong class="selection-name">${escapeHtml(selectedDerivedCapsule.section.id)}</strong>
      <p class="hint">기준: ${escapeHtml(selectedDerivedCapsule.section.parentSectionId ?? selectedDerivedCapsule.group.id)} · ${selectedDerivedCapsule.section.tubeVisible === false ? "양끝 구만 출력" : "양끝 구와 연결 튜브 출력"}</p>
      <div class="numeric-field-grid">
        <label><span>구 반지름</span><input type="number" min="1" step="1" value="${selectedDerivedCapsule.section.radius}" data-derived-section="radius" data-peer-group="${escapeHtml(selectedDerivedCapsule.group.id)}" data-derived-capsule="${escapeHtml(selectedDerivedCapsule.section.id)}" /></label>
        <label><span>가로 간격</span><input type="number" min="0" step="1" value="${(selectedDerivedCapsule.section.negativeDistance + selectedDerivedCapsule.section.positiveDistance).toFixed(1)}" data-derived-section="width" data-peer-group="${escapeHtml(selectedDerivedCapsule.group.id)}" data-derived-capsule="${escapeHtml(selectedDerivedCapsule.section.id)}" /></label>
        <label><span>부모 기준 Y</span><input type="number" step="1" value="${selectedDerivedCapsule.section.offset.y}" data-derived-section="offset-y" data-peer-group="${escapeHtml(selectedDerivedCapsule.group.id)}" data-derived-capsule="${escapeHtml(selectedDerivedCapsule.section.id)}" /></label>
      </div>
      <label class="face-override-toggle"><input type="checkbox" data-derived-section="tube-visible" data-peer-group="${escapeHtml(selectedDerivedCapsule.group.id)}" data-derived-capsule="${escapeHtml(selectedDerivedCapsule.section.id)}"${selectedDerivedCapsule.section.tubeVisible === false ? "" : " checked"} />연결 튜브 출력</label>
      <label class="face-override-toggle"><input type="checkbox" data-derived-section="selection-enabled" data-peer-group="${escapeHtml(selectedDerivedCapsule.group.id)}" data-derived-capsule="${escapeHtml(selectedDerivedCapsule.section.id)}"${selectedDerivedCapsule.section.selectionEnabled === false ? "" : " checked"} />캡슐 선택 허용</label>
    </section>` : "";
  const peerCapsuleMarkup = selectedPeerCapsule ? (() => {
    const distance = state.getPeerGroupDistance(selectedPeerCapsule.id) ?? 0;
    const rangeMax = Math.max(300, Math.ceil(distance * 2 / 10) * 10);
    return `
    <section class="property-group peer-capsule-properties">
      <span class="eyebrow">선택 가상 캡슐</span>
      <strong class="selection-name">${escapeHtml(selectedPeerCapsule.id)}</strong>
      <p class="hint">관절 가이드와 별개인 구조·출력 단위입니다. 양끝 관절의 위치·축·반지름은 관절을 직접 선택해 편집합니다.</p>
      <label class="face-override-toggle"><input type="checkbox" data-peer-capsule="${escapeHtml(selectedPeerCapsule.id)}" checked />가상 캡슐 사용</label>
      <label class="field-label"><span>편집 가이드 표시</span><select data-peer-capsule-display="${escapeHtml(selectedPeerCapsule.id)}"><option value="capsule"${selectedPeerCapsule.virtualCapsuleDisplay !== "joints" ? " selected" : ""}>하나의 캡슐</option><option value="joints"${selectedPeerCapsule.virtualCapsuleDisplay === "joints" ? " selected" : ""}>양끝 관절</option></select></label>
      <label class="face-override-toggle"><input type="checkbox" data-peer-tube-visible="${escapeHtml(selectedPeerCapsule.id)}"${selectedPeerCapsule.tubeVisible === false ? "" : " checked"} />연결 튜브 출력</label>
      <label class="face-override-toggle"><input type="checkbox" data-peer-member-selectable="${escapeHtml(selectedPeerCapsule.id)}"${selectedPeerCapsule.memberJointsSelectable === false ? "" : " checked"} />개별 관절 선택</label>
      <label class="field-label"><span>직접 조작 단위</span><select data-peer-interaction-mode="${escapeHtml(selectedPeerCapsule.id)}"><option value="capsule"${selectedPeerCapsule.interactionMode !== "joints" ? " selected" : ""}>캡슐 단위</option><option value="joints"${selectedPeerCapsule.interactionMode === "joints" ? " selected" : ""}>개별 관절</option></select></label>
      <label class="joint-distance-field"><span>캡슐 길이<small>${selectedPeerCapsule.relationship === "parent-child" ? "양 끝 중심 간격 · 원점 관절 고정" : "양 끝 중심 간격 · 중점 기준 대칭 이동"}</small></span><input type="number" min="0" step="any" value="${distance.toFixed(2)}" data-peer-distance="${escapeHtml(selectedPeerCapsule.id)}" aria-label="${escapeHtml(selectedPeerCapsule.id)} 캡슐 길이" /></label>
      <input class="peer-distance-range" type="range" min="0" max="${rangeMax}" step="1" value="${distance.toFixed(2)}" data-peer-distance-range="${escapeHtml(selectedPeerCapsule.id)}" aria-label="${escapeHtml(selectedPeerCapsule.id)} 캡슐 길이 슬라이더" />
      <div class="peer-distance-actions" aria-label="${escapeHtml(selectedPeerCapsule.id)} 간격 빠른 조정">
        <button type="button" data-peer-distance-step="-10" data-peer-group="${escapeHtml(selectedPeerCapsule.id)}">−10</button>
        <button type="button" data-peer-distance-step="-1" data-peer-group="${escapeHtml(selectedPeerCapsule.id)}">−1</button>
        <button type="button" data-peer-distance-step="1" data-peer-group="${escapeHtml(selectedPeerCapsule.id)}">+1</button>
        <button type="button" data-peer-distance-step="10" data-peer-group="${escapeHtml(selectedPeerCapsule.id)}">+10</button>
      </div>
    </section>`;
  })() : "";
  const jointSelectionMarkup = selectedPeerCapsule ? "" : jointMarkup || `<h2>관절 속성</h2>
      <div class="empty-state"><strong>관절을 선택하세요</strong>
      <p>Shift+클릭이나 빈 공간 드래그로 여러 관절을 선택할 수 있습니다. 축선을 회전하면 연결된 하위 트리가 함께 움직입니다.</p></div>`;

  const head = state.rig.joints.find((candidate) => candidate.id === "head");
  const leftJaw = state.rig.joints.find((candidate) => candidate.id === "face-front-left-jaw");
  const rightJaw = state.rig.joints.find((candidate) => candidate.id === "face-front-right-jaw");
  const leftCheek = state.rig.joints.find((candidate) => candidate.id === "face-front-left-cheek");
  const rightCheek = state.rig.joints.find((candidate) => candidate.id === "face-front-right-cheek");
  const chin = state.rig.joints.find((candidate) => candidate.id === "face-front-chin");
  const leftSkullAttach = state.rig.joints.find((candidate) => candidate.id === "face-front-left-skull-attach");
  const rightSkullAttach = state.rig.joints.find((candidate) => candidate.id === "face-front-right-skull-attach");
  const nasalRoot = state.rig.joints.find((candidate) => candidate.id === "face-profile-nasal-root");
  const noseTip = state.rig.joints.find((candidate) => candidate.id === "face-profile-nose-tip");
  const headSphere = (state.rig.artShapes ?? []).find((shape) => shape.id === "head-base" && shape.kind === "sphere");
  const headCenterOffsetY = headSphere?.vertices[0]?.source === "joint-center"
    ? headSphere.vertices[0].offsetY : 0;
  const headSphereRadius = headSphere?.radius ?? 52;
  const nasalRootDepth = head && nasalRoot ? nasalRoot.z - head.z : 0;
  const nasalRootCenterRadius = Math.max(0, headSphereRadius - (nasalRoot?.radius ?? 0));
  const nasalRootReach = Math.sqrt(Math.max(0,
    nasalRootCenterRadius * nasalRootCenterRadius - nasalRootDepth * nasalRootDepth));
  const faceFrameY = state.rig.joints.find((candidate) => candidate.id === "face-frame")?.y ?? 0;
  const skullAttachDepth = head && leftSkullAttach ? leftSkullAttach.z - head.z : 0;
  const skullAttachRelativeY = leftSkullAttach ? faceFrameY + leftSkullAttach.y - (headCenterOffsetY ?? 0) : 0;
  const skullAttachCenterRadius = Math.max(0, headSphereRadius - (leftSkullAttach?.radius ?? 0));
  const skullAttachWidthLimit = Math.max(0, Math.floor(Math.sqrt(Math.max(0,
    skullAttachCenterRadius * skullAttachCenterRadius - skullAttachRelativeY * skullAttachRelativeY - skullAttachDepth * skullAttachDepth))));
  const skullAttachHeightReach = leftSkullAttach ? Math.sqrt(Math.max(0,
    skullAttachCenterRadius * skullAttachCenterRadius - leftSkullAttach.x * leftSkullAttach.x - skullAttachDepth * skullAttachDepth)) : 0;
  const skullAttachDepthLimit = leftSkullAttach ? Math.floor(Math.sqrt(Math.max(0,
    skullAttachCenterRadius * skullAttachCenterRadius - leftSkullAttach.x * leftSkullAttach.x - skullAttachRelativeY * skullAttachRelativeY))) : 0;
  const headScale = headSphereRadius / DEFAULT_HEAD_SPHERE_RADIUS;
  const defaultJaw = DEFAULT_FACE_FRONT_POINTS.find((point) => point.id === "left-jaw")!;
  const defaultChin = DEFAULT_FACE_FRONT_POINTS.find((point) => point.id === "chin")!;
  const defaultNasalRoot = DEFAULT_FACE_PROFILE_POINTS.find((point) => point.id === "nasal-root")!;
  const defaultNoseTip = DEFAULT_FACE_PROFILE_POINTS.find((point) => point.id === "nose-tip")!;
  const skullLocalY = (value: number) => headCenterOffsetY - faceFrameY + value * headScale;
  const headEditMode = viewState.headEditMode ?? "basic";
  const basicHeadControls = getBasicHeadControls(state.rig);
  const headEditorMarkup = head && leftJaw && rightJaw && leftCheek && rightCheek
    && chin && nasalRoot && noseTip && leftSkullAttach && rightSkullAttach ? `
    <section class="property-group head-workspace-properties" data-head-workspace>
      <div class="section-heading"><h2>두상 프레임</h2><span>광대 · 하관 · 코</span></div>
      <div class="head-edit-modes" role="group" aria-label="두상 편집 방식">
        <button type="button" data-head-edit-mode="basic" aria-pressed="${headEditMode === "basic"}" class="${headEditMode === "basic" ? "is-active" : ""}">기본 편집</button>
        <button type="button" data-head-edit-mode="advanced" aria-pressed="${headEditMode === "advanced"}" class="${headEditMode === "advanced" ? "is-active" : ""}">고급 편집</button>
      </div>
      <button type="button" data-reset-face-frame>두개골 맞춤 초기화</button>
      ${headEditMode === "basic" ? `
      <p class="hint">얼굴 비율을 조절하면 연결된 구가 함께 이동합니다. 슬라이더 중앙은 기본 두상 설정값입니다.</p>
      ${basicHeadControls.map((control) => renderCenteredHeadRange(control.label, `head-basic-${control.id}`, control.min, control.max, control.value, control.defaultValue, 1)).join("")}
      ` : `
      <p class="hint">머리 기준 좌표로 광대·하관·코 프레임을 조절합니다. 좌우 광대와 턱선은 항상 대칭으로 이동합니다.</p>
      <h3>광대</h3>
      ${renderCenteredHeadRange("광대 폭", "head-cheek-width", 14, 34, (Math.abs(leftCheek.x) + Math.abs(rightCheek.x)) / 2, DEFAULT_FACE_CHEEKBONE_CENTER.x * headScale)}
      ${renderCenteredHeadRange("광대 높이", "head-cheek-height", 17, 37, (leftCheek.y + rightCheek.y) / 2, skullLocalY(DEFAULT_FACE_CHEEKBONE_CENTER.y))}
      ${renderCenteredHeadRange("광대 전방", "head-cheek-depth", 20, 44, ((leftCheek.z + rightCheek.z) / 2) - head.z, DEFAULT_FACE_CHEEKBONE_CENTER.z * headScale)}
      ${renderCenteredHeadRange("광대 크기", "head-cheek-radius", 5, 14, (leftCheek.radius + rightCheek.radius) / 2, DEFAULT_FACE_CHEEKBONE_RADIUS * headScale)}
      <h3>하관</h3>
      ${renderCenteredHeadRange("턱 폭", "head-jaw-width", 18, 34, (Math.abs(leftJaw.x) + Math.abs(rightJaw.x)) / 2, Math.abs(defaultJaw.x) * headScale)}
      ${renderCenteredHeadRange("턱선 높이", "head-jaw-height", 32, 52, (leftJaw.y + rightJaw.y) / 2, skullLocalY(defaultJaw.y))}
      ${renderCenteredHeadRange("턱끝 전방", "head-chin-depth", 28, 52, chin.z - head.z, defaultChin.z * headScale)}
      <h3>두개골 접속</h3>
      ${renderCenteredHeadRange("접촉 방향 폭", "head-skull-attach-width", 0, skullAttachWidthLimit, (Math.abs(leftSkullAttach.x) + Math.abs(rightSkullAttach.x)) / 2, DEFAULT_FACE_SKULL_JAW_ATTACH_WIDTH * headScale)}
      ${renderCenteredHeadRange("접촉 방향 높이", "head-skull-attach-height", -skullAttachHeightReach - faceFrameY + (headCenterOffsetY ?? 0), skullAttachHeightReach - faceFrameY + (headCenterOffsetY ?? 0), (leftSkullAttach.y + rightSkullAttach.y) / 2, skullLocalY(DEFAULT_FACE_SKULL_JAW_ATTACH_HEIGHT))}
      ${renderCenteredHeadRange("접촉 방향 전방", "head-skull-attach-depth", -skullAttachDepthLimit, skullAttachDepthLimit, skullAttachDepth, DEFAULT_FACE_SKULL_JAW_ATTACH_DEPTH * headScale)}
      <h3>코</h3>
      ${renderCenteredHeadRange("비근 높이", "head-nasal-root-height", Math.max(-2, -nasalRootReach - faceFrameY + (headCenterOffsetY ?? 0)), Math.min(20, nasalRootReach - faceFrameY + (headCenterOffsetY ?? 0)), nasalRoot.y, skullLocalY(defaultNasalRoot.y))}
      ${renderCenteredHeadRange("코끝 높이", "head-nose-height", 18, 42, noseTip.y, skullLocalY(defaultNoseTip.y))}
      ${renderCenteredHeadRange("코끝 전방", "head-nose-depth", 46, 70, noseTip.z - head.z, defaultNoseTip.z * headScale)}
      `}
    </section>` : "";

  const selectionPanel = `
    ${targetSummary}
    ${headEditorMarkup}
    ${shapeMarkup}
    ${derivedCapsuleMarkup}
    ${peerCapsuleMarkup}
    ${renderPoseNavigator(state, selection, viewState)}
    <label class="face-override-toggle"><input type="checkbox" data-move-selected-individually${viewState.moveSelectedIndividually ? " checked" : ""} />선택 관절만 이동</label>
    <p class="hint">목·허리처럼 부모 관절을 옮겨도 자식 관절은 현재 위치에 남깁니다. 한 관절만 선택했을 때 적용됩니다.</p>
    <label class="face-override-toggle"><input type="checkbox" data-edit-body-proportions${viewState.editBodyProportions ? " checked" : ""} />체형 길이 편집</label>
    <p class="hint">일반 관절 드래그는 연결 거리를 유지합니다. Alt(Option)를 누르거나 이 옵션을 켜면 관절 사이 길이를 변경합니다.</p>
    ${viewState.selectedTarget === "joint" ? jointSelectionMarkup : faceMarkup}`;

  const layerPanel = `
    <div class="layer-section is-tab-root">
      ${targetSummary}
      <div class="section-heading">
        <h2>레이어와 그룹</h2>
        <button type="button" class="add-group-button" data-add-layer-group>그룹 추가</button>
      </div>
      <label class="layer-group-filter">
        <span>레이어 목록 필터</span>
        <select data-layer-group-filter aria-label="레이어 목록 그룹 필터">
          <option value="">모든 그룹</option>
          ${state.rig.groups.map((group) => `<option value="${escapeHtml(group.id)}"${group.id === layerGroupFilterId ? " selected" : ""}>${escapeHtml(group.name)}</option>`).join("")}
        </select>
      </label>
      ${joint ? renderLayerEditorRow({
        type: "joint",
        label: "구",
        id: joint.id,
        active: viewState.selectedTarget === "joint",
        groupOptions: renderGroupOptions(state, joint.groupId),
      }) : ""}
      ${renderLayerEditorRow({
        type: "face",
        label: isTubeFace(selectedFace) ? "튜브" : "면",
        id: selectedFace.id,
        active: viewState.selectedTarget === "face",
        groupOptions: renderGroupOptions(state, selectedFace.groupId),
      })}
      ${selectedShape ? renderLayerEditorRow({
        type: "shape",
        label: selectedShape.kind === "sphere" ? "구" : selectedShape.kind === "line" ? "튜브" : "면",
        id: selectedShape.id,
        active: true,
        groupOptions: renderGroupOptions(state, selectedShape.groupId),
      }) : ""}
      <div class="element-layer-groups">
        <section class="element-layer-group">
          <div class="section-heading"><label class="element-layer-toggle"><input type="checkbox" data-element-layer="spheres"${elementLayers.spheres ? " checked" : ""} /><strong>구</strong></label><span>${sphereJointItems.length + sphereShapeItems.length + filteredDerivedLayerItems.filter(({ section }) => section.tubeVisible === false).length}</span></div>
          ${sphereJointItems.map((item) => `<div class="element-layer-item${item.bodyVisible ? "" : " is-inactive"}"><input type="checkbox" data-item-joint-visible="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.id)} 구 활성화"${item.bodyVisible ? " checked" : ""} /><button type="button" data-stack-joint="${escapeHtml(item.id)}">${escapeHtml(item.id)}</button></div>`).join("")}
          ${sphereShapeItems.map((item) => `<div class="element-layer-item${item.visible === false ? " is-inactive" : ""}"><input type="checkbox" data-item-shape-visible="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.id)} 구 활성화"${item.visible === false ? "" : " checked"} /><button type="button" data-stack-shape="${escapeHtml(item.id)}">${escapeHtml(item.id)}</button></div>`).join("")}
          ${filteredDerivedLayerItems.filter(({ section }) => section.tubeVisible === false).map(({ group, section }) => `<div class="element-layer-item${section.visible === false ? " is-inactive" : ""}"><input type="checkbox" data-item-derived-visible="${escapeHtml(section.id)}" data-peer-group-id="${escapeHtml(group.id)}" aria-label="${escapeHtml(section.id)} 구 활성화"${section.visible === false ? "" : " checked"} /><button type="button" data-stack-derived-capsule="${escapeHtml(section.id)}" data-peer-group-id="${escapeHtml(group.id)}">${escapeHtml(section.id)}</button></div>`).join("")}
          ${sphereJointItems.length + sphereShapeItems.length + filteredDerivedLayerItems.filter(({ section }) => section.tubeVisible === false).length ? "" : `<p class="hint">이 그룹에 등록된 구가 없습니다.</p>`}
        </section>
        <section class="element-layer-group">
          <div class="section-heading"><label class="element-layer-toggle"><input type="checkbox" data-element-layer="tubes"${elementLayers.tubes ? " checked" : ""} /><strong>튜브</strong></label><span>${tubeFaceItems.length + tubeShapeItems.length + filteredDerivedLayerItems.filter(({ section }) => section.tubeVisible !== false).length + generatedPeerTubeItems.length + connectionTubeLayerItems.length}</span></div>
          ${tubeFaceItems.map((item) => `<div class="element-layer-item${item.visible === false ? " is-inactive" : ""}"><input type="checkbox" data-item-face-visible="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.id)} 튜브 활성화"${item.visible === false ? "" : " checked"} /><button type="button" data-stack-face="${escapeHtml(item.id)}">${escapeHtml(item.id)}</button></div>`).join("")}
          ${tubeShapeItems.map((item) => `<div class="element-layer-item${item.visible === false ? " is-inactive" : ""}"><input type="checkbox" data-item-shape-visible="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.id)} 튜브 활성화"${item.visible === false ? "" : " checked"} /><button type="button" data-stack-shape="${escapeHtml(item.id)}">${escapeHtml(item.id)}</button></div>`).join("")}
          ${filteredDerivedLayerItems.filter(({ section }) => section.tubeVisible !== false).map(({ group, section }) => `<div class="element-layer-item${section.visible === false ? " is-inactive" : ""}"><input type="checkbox" data-item-derived-visible="${escapeHtml(section.id)}" data-peer-group-id="${escapeHtml(group.id)}" aria-label="${escapeHtml(section.id)} 튜브 활성화"${section.visible === false ? "" : " checked"} /><button type="button" data-stack-derived-capsule="${escapeHtml(section.id)}" data-peer-group-id="${escapeHtml(group.id)}">${escapeHtml(section.id)}</button></div>`).join("")}
          ${generatedPeerTubeItems.map((group) => `<div class="element-layer-item${group.tubeVisible === false ? " is-inactive" : ""}"><input type="checkbox" data-item-peer-tube-visible="${escapeHtml(group.id)}" aria-label="${escapeHtml(group.id)} 튜브 활성화"${group.tubeVisible === false ? "" : " checked"} /><button type="button" data-stack-peer-capsule="${escapeHtml(group.id)}">${escapeHtml(group.id)}</button></div>`).join("")}
          ${connectionTubeLayerItems.map((item) => `<div class="element-layer-item${state.rig.surfaceVisibility?.[item.id] === false ? " is-inactive" : ""}"><input type="checkbox" data-item-surface-visible="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.id)} 튜브 활성화"${state.rig.surfaceVisibility?.[item.id] === false ? "" : " checked"} /><button type="button" data-stack-generated-surface="${escapeHtml(item.id)}" data-owner-face-id="${escapeHtml(item.ownerFaceId)}">${escapeHtml(item.id)}</button></div>`).join("")}
          ${tubeFaceItems.length || tubeShapeItems.length || filteredDerivedLayerItems.some(({ section }) => section.tubeVisible !== false) || generatedPeerTubeItems.length || connectionTubeLayerItems.length ? "" : `<p class="hint">이 그룹에 등록된 튜브가 없습니다.</p>`}
        </section>
        <section class="element-layer-group">
          <div class="section-heading"><label class="element-layer-toggle"><input type="checkbox" data-element-layer="faces"${elementLayers.faces ? " checked" : ""} /><strong>면</strong></label><span>${faceItems.length + faceShapeItems.length}</span></div>
          ${faceItems.map((item) => `<div class="element-layer-item${item.visible === false ? " is-inactive" : ""}"><input type="checkbox" data-item-face-visible="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.id)} 면 활성화"${item.visible === false ? "" : " checked"} /><button type="button" data-stack-face="${escapeHtml(item.id)}">${escapeHtml(item.id)}</button></div>`).join("")}
          ${faceShapeItems.map((item) => `<div class="element-layer-item${item.visible === false ? " is-inactive" : ""}"><input type="checkbox" data-item-shape-visible="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.id)} 면 활성화"${item.visible === false ? "" : " checked"} /><button type="button" data-stack-shape="${escapeHtml(item.id)}">${escapeHtml(item.id)}</button></div>`).join("")}
          ${faceItems.length || faceShapeItems.length ? "" : `<p class="hint">이 그룹에 등록된 면이 없습니다.</p>`}
        </section>
      </div>
      ${state.rig.groups.length > 0 ? `
        <div class="group-visibility-list">
          ${[...state.rig.groups].map((group) => `
            <div class="group-order-row">
              <label><input type="checkbox" data-layer-group-visible="${escapeHtml(group.id)}"${group.visible ? " checked" : ""} />${escapeHtml(group.name)}</label>
              <button type="button" data-select-layer-group="${escapeHtml(group.id)}">선택</button>
            </div>
          `).join("")}
        </div>` : `<p class="hint">그룹을 추가하면 여러 구·튜브·면의 표시를 함께 전환할 수 있습니다.</p>`}
      <p class="hint">구·튜브·면은 원본 생성 방식과 관계없이 실제 출력 표면 종류로 분류합니다. 편집 축은 출력 표면이 아니므로 레이어 목록에 포함하지 않습니다. 겹침은 카메라 깊이를 우선하고, 같은 깊이에서만 각 요소의 레이어 값으로 정합니다.</p>
    </div>`;

  const colorPanel = `
    <div class="appearance-section is-tab-root">
      <div class="section-heading">
        <h2>색상</h2>
        <span>${state.rig.faces.length}개 면</span>
      </div>
      <p class="panel-intro">페인트 색상을 고른 뒤 캔버스의 면이나 관절을 클릭하면 즉시 적용됩니다.</p>
      <label class="color-setting-row paint-color-row">
        <span>페인트 색상</span>
        <input type="color" aria-label="몸에 칠할 페인트 색상" value="${escapeHtml(viewState.paintColor)}" data-paint-color-panel />
      </label>
      <label class="color-setting-row">
        <span>전체 기본 색상</span>
        <input type="color" aria-label="전체 기본 색상" value="${escapeHtml(state.rig.defaultColor)}" data-default-color />
      </label>
      ${joint ? `
        <label class="color-setting-row">
          <span>선택 관절 색상</span>
          <input type="color" aria-label="선택 관절 색상" value="${escapeHtml(selectedJointColor)}" data-joint-color${hasJointColorOverride ? "" : " disabled"} />
        </label>
        <label class="face-override-toggle">
          <input type="checkbox" data-joint-color-override${hasJointColorOverride ? " checked" : ""} />
          선택 관절에 별도 색상 사용
        </label>` : ""}
      <div class="face-color-row">
        <select aria-label="색상을 변경할 면" data-face-select>
          ${state.rig.faces.map((face) => `<option value="${escapeHtml(face.id)}"${face.id === selectedFace.id ? " selected" : ""}>${escapeHtml(face.id)}</option>`).join("")}
        </select>
        <input type="color" aria-label="선택 면 색상" value="${escapeHtml(selectedFaceColor)}" data-face-color${hasFaceColorOverride ? "" : " disabled"} />
      </div>
      <label class="face-override-toggle">
        <input type="checkbox" data-face-color-override${hasFaceColorOverride ? " checked" : ""} />
        선택 면에 별도 색상 사용
      </label>
      <p class="hint">별도 색상을 끄면 선택 면은 전체 기본 색상을 따라갑니다.</p>
      <div class="face-rotation-section">
        <div class="section-heading"><h3>선택 면 회전</h3></div>
        ${faceRotation === null
          ? `<p class="hint">골반 면의 가상 피벗 회전은 준비 중입니다.</p>`
          : `<label class="field-label" for="face-angle">회전 각도</label>
             <div class="range-number-control angle-control">
               <input id="face-angle" type="range" min="-180" max="180" step="1" value="${toSignedAngle(faceRotation)}" />
               <span><input id="face-angle-number" type="number" min="-180" max="180" step="1" value="${toSignedAngle(faceRotation).toFixed(0)}" aria-label="선택 면 회전 각도 숫자 입력" />°</span>
             </div>
             <p class="hint">연결선을 드래그하는 것과 같은 회전 조작입니다.</p>`}
      </div>
    </div>`;

  const sections = [
    { id: "selection", label: "선택 상세", panel: selectionPanel },
    { id: "layers", label: "레이어 상세", panel: layerPanel },
    { id: "color", label: "색상 상세", panel: colorPanel },
  ] as const;
  const detailsMarkup = (id: typeof sections[number]["id"], label: string, panel: string) => `
    <details class="inspector-details" data-inspector-details="${id}"${collapsedSections.has(id) ? "" : " open"}>
      <summary>${label}</summary>
      <div class="inspector-details-content">${panel}</div>
    </details>`;
  element.innerHTML = compactInspector ? `
    <div class="inspector-panel is-all-sections">
      ${sections.map((section) => detailsMarkup(section.id, section.label, section.panel)).join("")}
    </div>` : `
    <div class="inspector-tabs" role="tablist" aria-label="속성 패널">
      <button type="button" data-inspector-tab="selection" class="${viewState.inspectorTab === "selection" ? "is-active" : ""}">선택</button>
      <button type="button" data-inspector-tab="layers" class="${viewState.inspectorTab === "layers" ? "is-active" : ""}">레이어</button>
      <button type="button" data-inspector-tab="color" class="${viewState.inspectorTab === "color" ? "is-active" : ""}">색상</button>
    </div>
    <div class="inspector-panel">
      ${detailsMarkup(sectionId, sectionId === "selection" ? "선택 상세" : sectionId === "layers" ? "레이어 상세" : "색상 상세",
        viewState.inspectorTab === "selection" ? selectionPanel : viewState.inspectorTab === "layers" ? layerPanel : colorPanel)}
    </div>`;

  const bodyOption = element.querySelector<HTMLInputElement>("[data-selected-joint-body]");
  if (bodyOption) bodyOption.indeterminate = someSelectedBodiesVisible && !allSelectedBodiesVisible;
  const outlineOption = element.querySelector<HTMLInputElement>("[data-selected-joint-outlines]");
  if (outlineOption) outlineOption.indeterminate = someSelectedOutlinesVisible && !allSelectedOutlinesVisible;
  const extensionOption = element.querySelector<HTMLInputElement>("[data-selected-joint-extension]");
  if (extensionOption) extensionOption.indeterminate = someSelectedExtensionsEnabled && !allSelectedExtensionsEnabled;

  element.querySelectorAll<HTMLButtonElement>("[data-inspector-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const inspectorTab = button.dataset.inspectorTab as EditorViewState["inspectorTab"];
      setViewState({ inspectorTab });
    });
  });
  element.querySelectorAll<HTMLDetailsElement>("[data-inspector-details]").forEach((details) => {
    details.addEventListener("toggle", () => {
      const id = details.dataset.inspectorDetails;
      if (!id) return;
      const next = new Set((element.dataset?.collapsedSections ?? "").split(",").filter(Boolean));
      if (details.open) next.delete(id);
      else next.add(id);
      if (element.dataset) element.dataset.collapsedSections = [...next].join(",");
    });
  });
  element.querySelector<HTMLInputElement>("[data-edit-body-proportions]")?.addEventListener("change", (event) => {
    setViewState({ editBodyProportions: (event.target as HTMLInputElement).checked });
  });
  element.querySelector<HTMLInputElement>("[data-move-selected-individually]")?.addEventListener("change", (event) => {
    setViewState({ moveSelectedIndividually: (event.target as HTMLInputElement).checked });
  });
  element.querySelector<HTMLSelectElement>("[data-pose-navigator-mode]")?.addEventListener("change", (event) => {
    setViewState({ poseNavigatorMode: (event.target as HTMLSelectElement).value as "rest" | "current" });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-pose-navigator-rotate]").forEach((button) => {
    button.addEventListener("click", () => {
      const step = Number(button.dataset.poseNavigatorRotate);
      if (!Number.isFinite(step)) return;
      setViewState({ poseNavigatorYRotation: toSignedAngle((viewState.poseNavigatorYRotation ?? 0) + step) });
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-joint-shortcut]").forEach((button) => {
    button.addEventListener("click", (event) => {
      const jointId = button.dataset.jointShortcut;
      if (!jointId) return;
      const selected = new Set(selection.jointIds);
      if (event.shiftKey) {
        if (selected.has(jointId)) selected.delete(jointId);
        else selected.add(jointId);
      } else {
        selected.clear();
        selected.add(jointId);
      }
      const jointIds = [...selected];
      const primaryId = selected.has(jointId) ? jointId : jointIds.at(-1) ?? null;
      setSelection({
        jointId: primaryId,
        axisId: primaryId ? state.getJoint(primaryId).axes[0]?.id ?? null : null,
        jointIds,
      });
    });
  });
  element.querySelector<HTMLInputElement>("[data-axis-length]")?.addEventListener("change", (event) => {
    if (joint && selectedAxis) state.setAxisLength(joint.id, selectedAxis.id, (event.target as HTMLInputElement).valueAsNumber);
  });
  element.querySelector<HTMLButtonElement>("[data-add-axis]")?.addEventListener("click", () => {
    if (!joint) return;
    const axisId = state.addAxis(joint.id);
    setSelection({ jointId: joint.id, axisId, jointIds: selection.jointIds.includes(joint.id) ? selection.jointIds : [joint.id] });
  });
  element.querySelectorAll<HTMLInputElement>("[data-axis-side]").forEach((input) => {
    input.addEventListener("change", () => {
      if (!joint || !selectedAxis) return;
      const sides = [...element.querySelectorAll<HTMLInputElement>("[data-axis-side]:checked")]
        .map((candidate) => Number(candidate.dataset.axisSide))
        .filter((side): side is -1 | 1 => side === -1 || side === 1);
      try {
        state.setAxisPointSides(joint.id, selectedAxis.id, sides);
      } catch (error) {
        input.checked = !input.checked;
        input.setCustomValidity(error instanceof Error ? error.message : "축 끝점을 변경할 수 없습니다.");
        input.reportValidity();
        input.setCustomValidity("");
      }
    });
  });
  element.querySelector<HTMLInputElement>("[data-shape-color]")?.addEventListener("change", (event) => {
    if (selectedShape) state.paintArtShapeWithColor(selectedShape.id, (event.target as HTMLInputElement).value);
  });
  element.querySelector<HTMLInputElement>("[data-shape-stroke-width]")?.addEventListener("change", (event) => {
    if (selectedShape) state.setArtShapeStrokeWidth(selectedShape.id, (event.target as HTMLInputElement).valueAsNumber);
  });
  const radiusXInput = element.querySelector<HTMLInputElement>("[data-shape-radius-x]");
  const radiusYInput = element.querySelector<HTMLInputElement>("[data-shape-radius-y]");
  const applyCircleRadii = () => {
    if (selectedShape && radiusXInput && radiusYInput) {
      state.setArtShapeCircleRadii(selectedShape.id, radiusXInput.valueAsNumber, radiusYInput.valueAsNumber);
    }
  };
  radiusXInput?.addEventListener("change", applyCircleRadii);
  radiusYInput?.addEventListener("change", applyCircleRadii);
  element.querySelector<HTMLInputElement>("[data-shape-sphere-radius]")?.addEventListener("change", (event) => {
    if (selectedShape) state.setArtShapeSphereRadius(selectedShape.id, (event.target as HTMLInputElement).valueAsNumber);
  });
  element.querySelector<HTMLSelectElement>("[data-shape-composite-mode]")?.addEventListener("change", (event) => {
    if (!selectedShape) return;
    const mode = (event.target as HTMLSelectElement).value;
    state.setArtShapeComposite(selectedShape.id, mode === "cutout" ? "cutout" : mode === "overlay" ? "overlay" : "paint", selectedCompositeGroup);
  });
  element.querySelector<HTMLSelectElement>("[data-shape-composite-group]")?.addEventListener("change", (event) => {
    if (!selectedShape) return;
    state.setArtShapeComposite(selectedShape.id, selectedCompositeMode, (event.target as HTMLSelectElement).value);
  });
  element.querySelector<HTMLButtonElement>("[data-new-composite-group]")?.addEventListener("click", () => {
    if (!selectedShape) return;
    const name = window.prompt("새 합성 그룹 이름", `composite-${selectedShape.id}`);
    if (name?.trim()) state.setArtShapeComposite(selectedShape.id, selectedCompositeMode, name);
  });
  element.querySelector<HTMLButtonElement>("[data-create-composite-group]")?.addEventListener("click", () => {
    state.createArtShapeCompositeGroup(selectedShapeIds);
    setViewState({ selectedShapeIds, inspectorTab: "selection" });
  });
  element.querySelector<HTMLButtonElement>("[data-create-nested-composite-group]")?.addEventListener("click", () => {
    state.createNestedArtCompositeGroup(selectedShapeIds);
    setViewState({ selectedShapeIds, inspectorTab: "selection" });
  });
  element.querySelector<HTMLSelectElement>("[data-composite-group-mode]")?.addEventListener("change", (event) => {
    if (!selectedCompositeDefinition) return;
    const mode = (event.target as HTMLSelectElement).value;
    state.setArtCompositeGroupMode(selectedCompositeDefinition.id,
      mode === "cutout" ? "cutout" : mode === "overlay" ? "overlay" : "paint");
  });
  element.querySelector<HTMLButtonElement>("[data-face-to-shape]")?.addEventListener("click", () => {
    const shapeId = state.addArtShapeFromFace(selectedFace.id);
    setViewState({ selectedShapeId: shapeId, selectedShapeVertexId: null, inspectorTab: "selection" });
  });
  element.querySelector<HTMLButtonElement>("[data-shape-back]")?.addEventListener("click", () => {
    if (selectedShape) state.moveBodyItemInStack("shape", selectedShape.id, -1, false);
  });
  element.querySelector<HTMLButtonElement>("[data-shape-forward]")?.addEventListener("click", () => {
    if (selectedShape) state.moveBodyItemInStack("shape", selectedShape.id, 1, false);
  });
  element.querySelector<HTMLButtonElement>("[data-delete-shape]")?.addEventListener("click", () => {
    if (!selectedShapeIds.length) return;
    state.removeArtShapes(selectedShapeIds);
    setViewState({ selectedShapeId: null, selectedShapeIds: [], selectedShapeVertexId: null });
  });
  const readShapeBindingTarget = () => {
    const value = element.querySelector<HTMLSelectElement>("[data-shape-bind-target]")?.value;
    if (!value) return null;
    const [jointId, axisId, rawSide] = value.split("|");
    const side = Number(rawSide);
    return jointId && axisId && (side === -1 || side === 1) ? { jointId, axisId, side: side as -1 | 1 } : null;
  };
  element.querySelector<HTMLButtonElement>("[data-bind-shape-vertex]")?.addEventListener("click", () => {
    const target = readShapeBindingTarget();
    if (selectedShape && selectedShapeVertex && target) {
      state.bindArtShapeVertexToAxis(selectedShape.id, selectedShapeVertex.id, target.jointId, target.axisId, target.side, false);
    }
  });
  element.querySelector<HTMLButtonElement>("[data-snap-shape-vertex]")?.addEventListener("click", () => {
    const target = readShapeBindingTarget();
    if (selectedShape && selectedShapeVertex && target) {
      state.bindArtShapeVertexToAxis(selectedShape.id, selectedShapeVertex.id, target.jointId, target.axisId, target.side, true);
    }
  });
  element.querySelector<HTMLButtonElement>("[data-unbind-shape-vertex]")?.addEventListener("click", () => {
    if (selectedShape && selectedShapeVertex) state.unbindArtShapeVertex(selectedShape.id, selectedShapeVertex.id);
  });
  element.querySelector<HTMLButtonElement>("[data-delete-shape-vertex]")?.addEventListener("click", () => {
    if (!selectedShape || !selectedShapeVertex) return;
    const nextVertexId = state.removeArtShapeVertex(selectedShape.id, selectedShapeVertex.id);
    setViewState({ selectedShapeVertexId: nextVertexId });
  });
  element.querySelectorAll<HTMLInputElement>("[data-peer-distance]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.peerDistance;
      if (!groupId) return;
      state.setPeerGroupDistance(groupId, input.valueAsNumber);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-chest-band]").forEach((input) => {
    const apply = () => {
      const group = state.rig.peerGroups.find((candidate) => candidate.id === input.dataset.peerGroup);
      const chest = group?.derivedCapsules?.find((section) => section.id === "chest-band");
      if (!group || !chest || !Number.isFinite(input.valueAsNumber)) return;
      if (input.dataset.chestBand === "width") state.setDerivedCapsuleSection(group.id, chest.id, {
        negativeDistance: Math.max(0, input.valueAsNumber) / 2,
        positiveDistance: Math.max(0, input.valueAsNumber) / 2,
      });
      if (input.dataset.chestBand === "radius") state.setDerivedCapsuleSection(group.id, chest.id, { radius: input.valueAsNumber });
      if (input.dataset.chestBand === "gap") state.setDerivedCapsuleSection(group.id, chest.id, {
        offset: { ...chest.offset, y: input.valueAsNumber },
      });
    };
    if (input.type === "range") {
      bindInspectorRange(element, state, input, () => {
        const number = element.querySelector<HTMLInputElement>('input[type="number"][data-chest-band="gap"]');
        if (number) number.value = input.value;
        apply();
      }, livePreview);
    } else input.addEventListener("change", apply);
  });
  element.querySelectorAll<HTMLInputElement>("[data-peer-tube-visible]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.peerTubeVisible;
      if (groupId) state.setPeerGroupTubeVisible(groupId, input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-peer-member-selectable]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.peerMemberSelectable;
      if (groupId) state.setPeerGroupMemberJointsSelectable(groupId, input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-derived-section]").forEach((input) => {
    input.addEventListener("change", () => {
      const group = state.rig.peerGroups.find((candidate) => candidate.id === input.dataset.peerGroup);
      const section = group?.derivedCapsules?.find((candidate) => candidate.id === input.dataset.derivedCapsule);
      if (!group || !section) return;
      if (input.dataset.derivedSection === "tube-visible") {
        state.setDerivedCapsuleSection(group.id, section.id, { tubeVisible: input.checked });
        return;
      }
      if (input.dataset.derivedSection === "selection-enabled") {
        state.setDerivedCapsuleSection(group.id, section.id, { selectionEnabled: input.checked });
        return;
      }
      if (!Number.isFinite(input.valueAsNumber)) return;
      if (input.dataset.derivedSection === "radius") state.setDerivedCapsuleSection(group.id, section.id, { radius: input.valueAsNumber });
      if (input.dataset.derivedSection === "width") state.setDerivedCapsuleSection(group.id, section.id, {
        negativeDistance: Math.max(0, input.valueAsNumber) / 2,
        positiveDistance: Math.max(0, input.valueAsNumber) / 2,
      });
      if (input.dataset.derivedSection === "offset-y") state.setDerivedCapsuleSection(group.id, section.id, {
        offset: { ...section.offset, y: input.valueAsNumber },
      });
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-peer-distance-range]").forEach((input) => {
    bindInspectorRange(element, state, input, () => {
      const groupId = input.dataset.peerDistanceRange;
      if (!groupId) return;
      const numberInput = [...element.querySelectorAll<HTMLInputElement>("[data-peer-distance]")]
        .find((candidate) => candidate.dataset.peerDistance === groupId);
      if (numberInput) numberInput.value = input.valueAsNumber.toFixed(2);
      state.setPeerGroupDistance(groupId, input.valueAsNumber);
    }, livePreview);
  });
  element.querySelectorAll<HTMLInputElement>("[data-peer-capsule]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.peerCapsule;
      if (groupId) state.setPeerGroupVirtualCapsule(groupId, input.checked);
    });
  });
  element.querySelectorAll<HTMLSelectElement>("[data-peer-axis-expansion]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.peerAxisExpansion;
      if (groupId && (input.value === "centered" || input.value === "directional")) {
        state.setAxisExpansionRule({ kind: "peer-axis", peerGroupId: groupId }, input.value);
      }
    });
  });
  element.querySelectorAll<HTMLSelectElement>("[data-peer-capsule-display]").forEach((select) => {
    select.addEventListener("change", () => {
      const groupId = select.dataset.peerCapsuleDisplay;
      if (groupId) state.setPeerGroupVirtualCapsuleDisplay(groupId, select.value === "joints" ? "joints" : "capsule");
    });
  });
  element.querySelectorAll<HTMLSelectElement>("[data-peer-interaction-mode]").forEach((select) => {
    select.addEventListener("change", () => {
      const groupId = select.dataset.peerInteractionMode;
      if (groupId) state.setPeerGroupInteractionMode(groupId, select.value === "joints" ? "joints" : "capsule");
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-peer-distance-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const groupId = button.dataset.peerGroup;
      const step = Number(button.dataset.peerDistanceStep);
      const distance = groupId ? state.getPeerGroupDistance(groupId) : null;
      if (groupId && distance !== null && Number.isFinite(step)) {
        state.setPeerGroupDistance(groupId, Math.max(0, distance + step));
      }
    });
  });
  element.querySelector<HTMLSelectElement>("[data-face-shortcut]")?.addEventListener("change", (event) => {
    setViewState({ selectedFaceId: (event.target as HTMLSelectElement).value, selectedTarget: "face", selectedShapeId: null, selectedShapeVertexId: null });
  });

  bindLiveRange(element, state, "#joint-radius", "#joint-radius-number", (value) => {
    if (joint) state.setJointRadius(joint.id, value);
  }, livePreview, false);
  const bindHeadRange = (rangeSelector: string, numberSelector: string, update: (value: number) => void) => {
    bindCenteredHeadRange(element, state, rangeSelector, numberSelector, update, livePreview);
  };
  element.querySelectorAll<HTMLButtonElement>("[data-head-edit-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      setViewState({ headEditMode: button.dataset.headEditMode === "advanced" ? "advanced" : "basic" });
    });
  });
  for (const control of basicHeadControls) {
    bindCenteredHeadRange(element, state, `#head-basic-${control.id}`, `#head-basic-${control.id}-number`, (value) => {
      const edit = control.edit(value);
      state.setFaceFrameJointPositions(edit.positions, edit.skullRadius);
    }, livePreview, 1);
  }
  bindHeadRange("#head-jaw-width", "#head-jaw-width-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-jaw": { x: -value },
      "face-front-right-jaw": { x: value },
    });
  });
  bindHeadRange("#head-cheek-width", "#head-cheek-width-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-cheek": { x: -value },
      "face-front-right-cheek": { x: value },
    });
  });
  bindHeadRange("#head-cheek-height", "#head-cheek-height-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-cheek": { y: value },
      "face-front-right-cheek": { y: value },
    });
  });
  bindHeadRange("#head-cheek-depth", "#head-cheek-depth-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-cheek": { headZ: value },
      "face-front-right-cheek": { headZ: value },
    });
  });
  bindHeadRange("#head-cheek-radius", "#head-cheek-radius-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-cheek": { radius: value },
      "face-front-right-cheek": { radius: value },
    });
  });
  bindHeadRange("#head-jaw-height", "#head-jaw-height-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-jaw": { y: value },
      "face-front-right-jaw": { y: value },
    });
  });
  bindHeadRange("#head-chin-depth", "#head-chin-depth-number", (value) => {
    state.setFaceFrameJointPositions({ "face-front-chin": { headZ: value } });
  });
  bindHeadRange("#head-skull-attach-width", "#head-skull-attach-width-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-skull-attach": { x: -value },
      "face-front-right-skull-attach": { x: value },
    });
  });
  bindHeadRange("#head-skull-attach-height", "#head-skull-attach-height-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-skull-attach": { y: value },
      "face-front-right-skull-attach": { y: value },
    });
  });
  bindHeadRange("#head-skull-attach-depth", "#head-skull-attach-depth-number", (value) => {
    state.setFaceFrameJointPositions({
      "face-front-left-skull-attach": { headZ: value },
      "face-front-right-skull-attach": { headZ: value },
    });
  });
  bindHeadRange("#head-nasal-root-height", "#head-nasal-root-height-number", (value) => {
    state.setFaceFrameJointPositions({ "face-profile-nasal-root": { y: value } });
  });
  bindHeadRange("#head-nose-height", "#head-nose-height-number", (value) => {
    state.setFaceFrameJointPositions({ "face-profile-nose-tip": { y: value } });
  });
  bindHeadRange("#head-nose-depth", "#head-nose-depth-number", (value) => {
    state.setFaceFrameJointPositions({ "face-profile-nose-tip": { headZ: value } });
  });
  element.querySelector<HTMLButtonElement>("[data-reset-face-frame]")?.addEventListener("click", () => {
    state.resetFaceFrame();
  });
  (["x", "y", "z"] as const).forEach((axis) => {
    bindLiveRange(element, state, `#joint-rotation-${axis}`, `[data-joint-rotation-number="${axis}"]`, (value) => {
      if (joint) state.setJointAxisRotation(joint.id, axis, value);
    }, livePreview);
  });
  bindLiveRange(element, state, "#axis-angle", "#axis-angle-number", (value) => {
    if (joint && selection.axisId) state.setAxisAngle(joint.id, selection.axisId, value);
  }, livePreview);
  element.querySelector<HTMLSelectElement>("[data-joint-axis-expansion]")?.addEventListener("change", (event) => {
    const mode = (event.target as HTMLSelectElement).value;
    if (joint && selection.axisId && (mode === "centered" || mode === "directional")) {
      state.setAxisExpansionRule({ kind: "joint-axis", jointId: joint.id, axisId: selection.axisId }, mode);
    }
  });
  element.querySelectorAll<HTMLInputElement>("[data-surface-scale-axis]").forEach((input) => {
    input.addEventListener("change", () => {
      if (joint) state.setJointSurfaceScale(joint.id, input.dataset.surfaceScaleAxis as "x" | "y" | "z", input.valueAsNumber);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-capsule-axis]").forEach((input) => {
    input.addEventListener("change", () => {
      if (joint) state.setJointCapsuleFlatAxis(joint.id, input.dataset.capsuleAxis as "x" | "y" | "z", input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-capsule-length]").forEach((input) => {
    input.addEventListener("change", () => {
      if (joint) state.setJointCapsuleFlatLength(joint.id, input.dataset.capsuleLength as "x" | "y" | "z", input.valueAsNumber);
    });
  });
  element.querySelectorAll<HTMLSelectElement>("[data-capsule-axis-expansion]").forEach((input) => {
    input.addEventListener("change", () => {
      const axis = input.dataset.capsuleAxisExpansion;
      if (joint && (axis === "x" || axis === "y" || axis === "z")
        && (input.value === "centered" || input.value === "directional")) {
        state.setAxisExpansionRule({ kind: "joint-capsule-axis", jointId: joint.id, axis }, input.value);
      }
    });
  });
  element.querySelector<HTMLInputElement>("#joint-world-x")?.addEventListener("change", (event) => {
    if (!joint || !jointWorld) return;
    state.moveJoint(joint.id, (event.target as HTMLInputElement).valueAsNumber, jointWorld.y);
  });
  element.querySelector<HTMLInputElement>("#joint-world-y")?.addEventListener("change", (event) => {
    if (!joint || !jointWorld) return;
    state.moveJoint(joint.id, jointWorld.x, (event.target as HTMLInputElement).valueAsNumber);
  });
  element.querySelector<HTMLInputElement>("#joint-world-z")?.addEventListener("change", (event) => {
    if (!joint) return;
    state.setJointZ(joint.id, (event.target as HTMLInputElement).valueAsNumber);
  });
  bindLayerStepActions(element, "joint", (direction) => {
    state.moveJointsInLayerStack(selection.jointIds, direction);
  });
  element.querySelector<HTMLSelectElement>("#parent-joint")?.addEventListener("change", (event) => {
    if (!joint) return;
    state.setParentJoint(joint.id, (event.target as HTMLSelectElement).value || null);
  });
  element.querySelectorAll<HTMLInputElement>("[data-distance-percent]").forEach((input) => {
    input.addEventListener("change", () => {
      const jointId = input.dataset.distancePercent;
      if (!jointId || !Number.isFinite(input.valueAsNumber)) return;
      state.setJointDistancePercent(jointId, input.valueAsNumber);
      input.value = state.getJointDistancePercent(jointId).toFixed(1);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-distance-moving]").forEach((input) => {
    input.addEventListener("change", () => {
      const movingId = input.dataset.distanceMoving;
      const anchorId = input.dataset.distanceAnchor;
      if (!movingId || !anchorId) return;
      const distance = input.valueAsNumber;
      if (Number.isFinite(distance) && distance >= 0) state.setJointDistance(movingId, anchorId, distance);
      const moving = getJointWorldTransform(state.rig, movingId);
      const anchor = getJointWorldTransform(state.rig, anchorId);
      input.value = Math.hypot(moving.x - anchor.x, moving.y - anchor.y,
        state.getJoint(movingId).z - state.getJoint(anchorId).z).toFixed(2);
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-inspector-axis]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!joint) return;
      setSelection({ jointId: joint.id, axisId: button.dataset.inspectorAxis ?? null, jointIds: selection.jointIds });
    });
  });
  element.querySelector<HTMLSelectElement>("[data-face-select]")?.addEventListener("change", (event) => {
    setViewState({ selectedFaceId: (event.target as HTMLSelectElement).value, selectedTarget: "face", selectedShapeId: null, selectedShapeVertexId: null });
  });
  element.querySelectorAll<HTMLSelectElement>("[data-torso-axis-mode]").forEach((input) => {
    input.addEventListener("change", () => {
      const axisName = input.dataset.torsoAxisMode;
      const mode = input.value;
      if ((axisName === "widthAxis" || axisName === "lengthAxis")
        && (mode === "centered" || mode === "directional")) {
        state.setAxisExpansionRule({ kind: "face-axis", faceId: selectedFace.id, axis: axisName }, mode);
      }
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-torso-axis-distance]").forEach((input) => {
    input.addEventListener("change", () => {
      const axisName = input.dataset.torsoAxisDistance;
      const side = input.dataset.torsoAxisSide;
      if ((axisName === "widthAxis" || axisName === "lengthAxis")
        && (side === "negativeDistance" || side === "positiveDistance")) {
        state.setAxisExpansionDistance(
          { kind: "face-axis", faceId: selectedFace.id, axis: axisName }, side, input.valueAsNumber,
        );
      }
    });
  });
  element.querySelector<HTMLInputElement>("[data-default-color]")?.addEventListener("change", (event) => {
    state.setDefaultColor((event.target as HTMLInputElement).value);
  });
  element.querySelector<HTMLInputElement>("[data-paint-color-panel]")?.addEventListener("change", (event) => {
    const color = (event.target as HTMLInputElement).value;
    const mergedPaletteId = viewState.paintPaletteId
      ? state.setPaletteColor(viewState.paintPaletteId, color)
      : null;
    setViewState({ activeTool: "color", paintColor: color, paintPaletteId: mergedPaletteId ?? viewState.paintPaletteId });
  });
  element.querySelector<HTMLInputElement>("[data-joint-color]")?.addEventListener("change", (event) => {
    if (joint) state.setJointColor(joint.id, (event.target as HTMLInputElement).value);
  });
  element.querySelector<HTMLInputElement>("[data-joint-color-override]")?.addEventListener("change", (event) => {
    if (!joint) return;
    const input = event.target as HTMLInputElement;
    if (input.checked) state.setJointColor(joint.id, selectedJointColor);
    else state.clearJointColor(joint.id);
  });
  element.querySelector<HTMLInputElement>("[data-face-color]")?.addEventListener("change", (event) => {
    state.setFaceColor(viewState.selectedFaceId, (event.target as HTMLInputElement).value);
  });
  element.querySelector<HTMLInputElement>("[data-face-color-override]")?.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.checked) state.setFaceColor(viewState.selectedFaceId, selectedFaceColor);
    else state.clearFaceColor(viewState.selectedFaceId);
  });
  bindLiveRange(element, state, "#face-angle", "#face-angle-number", (value) => {
    state.rotateFace(viewState.selectedFaceId, value);
  }, livePreview);
  bodyOption?.addEventListener("change", () => {
    state.setJointsBodyVisible(selectedOptionJoints.map((candidate) => candidate.id), bodyOption.checked);
  });
  outlineOption?.addEventListener("change", () => {
    state.setJointsOutlineVisible(selectedOptionJoints.map((candidate) => candidate.id), outlineOption.checked);
  });
  extensionOption?.addEventListener("change", () => {
    state.setJointsFaceExtensionEnabled(selectedOptionJoints.map((candidate) => candidate.id), extensionOption.checked);
  });
  element.querySelector<HTMLButtonElement>("[data-add-layer-group]")?.addEventListener("click", () => {
    const name = window.prompt("새 그룹 이름");
    if (name) state.addLayerGroup(name);
  });
  element.querySelector<HTMLSelectElement>("[data-layer-group-filter]")?.addEventListener("change", (event) => {
    setViewState({ layerGroupFilterId: (event.target as HTMLSelectElement).value || null });
  });
  element.querySelector<HTMLSelectElement>("[data-joint-group]")?.addEventListener("change", (event) => {
    if (!joint) return;
    state.setJointGroup(joint.id, (event.target as HTMLSelectElement).value || null);
  });
  element.querySelector<HTMLSelectElement>("[data-face-group]")?.addEventListener("change", (event) => {
    state.setFaceGroup(selectedFace.id, (event.target as HTMLSelectElement).value || null);
  });
  element.querySelector<HTMLSelectElement>("[data-shape-group]")?.addEventListener("change", (event) => {
    if (selectedShape) state.setArtShapeGroup(selectedShape.id, (event.target as HTMLSelectElement).value || null);
  });
  element.querySelector<HTMLInputElement>("[data-joint-layer]")?.addEventListener("change", (event) => {
    if (!joint) return;
    state.setJointRenderOrder(joint.id, (event.target as HTMLInputElement).valueAsNumber);
  });
  element.querySelector<HTMLInputElement>("[data-face-layer]")?.addEventListener("change", (event) => {
    state.setFaceLayerOrder(selectedFace.id, (event.target as HTMLInputElement).valueAsNumber);
  });
  element.querySelector<HTMLInputElement>("[data-shape-layer]")?.addEventListener("change", (event) => {
    if (selectedShape) state.setArtShapeLayerOrder(selectedShape.id, (event.target as HTMLInputElement).valueAsNumber);
  });
  bindLayerStepActions(element, "face", (direction) => {
    state.moveFaceInLayerStack(selectedFace.id, direction);
  });
  bindLayerStepActions(element, "shape", (direction) => {
    if (selectedShape) state.moveBodyItemInStack("shape", selectedShape.id, direction, false);
  });
  element.querySelectorAll<HTMLInputElement>("[data-element-layer]").forEach((input) => {
    input.addEventListener("change", () => {
      const layer = input.dataset.elementLayer;
      if (layer === "spheres" || layer === "tubes" || layer === "faces") {
        state.setElementLayerVisibility(layer, input.checked);
      }
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-item-joint-visible]").forEach((input) => {
    input.addEventListener("change", () => {
      const jointId = input.dataset.itemJointVisible;
      if (jointId) state.setJointBodyVisible(jointId, input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-item-face-visible]").forEach((input) => {
    input.addEventListener("change", () => {
      const faceId = input.dataset.itemFaceVisible;
      if (faceId) state.setFaceVisible(faceId, input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-item-shape-visible]").forEach((input) => {
    input.addEventListener("change", () => {
      const shapeId = input.dataset.itemShapeVisible;
      if (shapeId) state.setArtShapeVisible(shapeId, input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-item-derived-visible]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.peerGroupId;
      const sectionId = input.dataset.itemDerivedVisible;
      if (groupId && sectionId) state.setDerivedCapsuleSection(groupId, sectionId, { visible: input.checked });
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-item-peer-tube-visible]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.itemPeerTubeVisible;
      if (groupId) state.setPeerGroupTubeVisible(groupId, input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-item-surface-visible]").forEach((input) => {
    input.addEventListener("change", () => {
      const surfaceId = input.dataset.itemSurfaceVisible;
      if (surfaceId) state.setGeneratedSurfaceVisible(surfaceId, input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-layer-group-visible]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.layerGroupVisible;
      if (groupId) state.setLayerGroupVisibility(groupId, input.checked);
    });
  });
  element.querySelectorAll<HTMLInputElement>("[data-layer-group-order]").forEach((input) => {
    input.addEventListener("change", () => {
      const groupId = input.dataset.layerGroupOrder;
      if (groupId) state.setLayerGroupOrder(groupId, input.valueAsNumber);
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-move-group-back], [data-move-group-forward]").forEach((button) => {
    button.addEventListener("click", (event) => {
      const groupId = button.dataset.moveGroupBack ?? button.dataset.moveGroupForward;
      if (groupId) state.moveLayerGroupInStack(groupId, button.dataset.moveGroupBack ? -1 : 1, event.shiftKey);
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-select-layer-group]").forEach((button) => {
    button.addEventListener("click", () => {
      const groupId = button.dataset.selectLayerGroup;
      if (!groupId) return;
      const jointIds = state.rig.joints
        .filter((candidate) => candidate.groupId === groupId && !candidate.isVirtual)
        .map((candidate) => candidate.id);
      const jointId = jointIds.at(-1) ?? null;
      setSelection({
        jointId,
        axisId: jointId ? state.getJoint(jointId).axes[0]?.id ?? null : null,
        jointIds,
      });
      setViewState({ layerGroupFilterId: groupId });
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-stack-joint]").forEach((button) => {
    button.addEventListener("click", () => {
      const jointId = button.dataset.stackJoint;
      if (!jointId) return;
      setSelection({
        jointId,
        axisId: state.getJoint(jointId).axes[0]?.id ?? null,
        jointIds: [jointId],
      });
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-stack-face]").forEach((button) => {
    button.addEventListener("click", () => {
      const faceId = button.dataset.stackFace;
      if (faceId) setViewState({ selectedFaceId: faceId, selectedTarget: "face", selectedShapeId: null, selectedShapeVertexId: null });
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-stack-shape]").forEach((button) => {
    button.addEventListener("click", (event) => {
      const shapeId = button.dataset.stackShape;
      if (!shapeId) return;
      const selected = new Set(viewState.selectedShapeIds ?? []);
      if (event.shiftKey && selected.has(shapeId)) selected.delete(shapeId);
      else {
        if (!event.shiftKey) selected.clear();
        selected.add(shapeId);
      }
      const selectedShapeIds = [...selected];
      setViewState({ selectedShapeId: selected.has(shapeId) ? shapeId : selectedShapeIds.at(-1) ?? null,
        selectedShapeIds, selectedShapeVertexId: null, inspectorTab: "layers" });
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-stack-axis]").forEach((button) => {
    button.addEventListener("click", () => {
      const jointId = button.dataset.axisJointId;
      const axisId = button.dataset.axisId;
      if (jointId && axisId) setSelection({ jointId, axisId, jointIds: [jointId] });
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-stack-derived-capsule]").forEach((button) => {
    button.addEventListener("click", () => {
      const sectionId = button.dataset.stackDerivedCapsule;
      const groupId = button.dataset.peerGroupId;
      if (sectionId && groupId) setViewState({
        selectedTarget: "joint", selectedDerivedCapsuleId: sectionId,
        selectedPeerGroupId: null, selectedShapeId: null, selectedShapeIds: [], inspectorTab: "layers",
      });
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-stack-peer-capsule]").forEach((button) => {
    button.addEventListener("click", () => {
      const groupId = button.dataset.stackPeerCapsule;
      if (groupId) setViewState({
        selectedTarget: "joint", selectedPeerGroupId: groupId, selectedDerivedCapsuleId: null,
        selectedShapeId: null, selectedShapeIds: [], inspectorTab: "layers",
      });
    });
  });
  element.querySelectorAll<HTMLButtonElement>("[data-stack-generated-surface]").forEach((button) => {
    button.addEventListener("click", () => {
      const faceId = button.dataset.ownerFaceId;
      if (faceId) setViewState({
        selectedTarget: "face", selectedFaceId: faceId, selectedPeerGroupId: null,
        selectedDerivedCapsuleId: null, selectedShapeId: null, selectedShapeIds: [], inspectorTab: "layers",
      });
    });
  });
}

type LayerTarget = "joint" | "face" | "shape";

interface LayerEditorRowOptions {
  type: LayerTarget;
  label: "구" | "튜브" | "면";
  id: string;
  active: boolean;
  groupOptions: string;
}

function renderLayerEditorRow(options: LayerEditorRowOptions): string {
  const { type, label, id, active, groupOptions } = options;
  return `
    <div class="layer-editor-row${active ? " is-active-target" : ""}">
      <div class="layer-editor-heading"><span class="target-kind is-${type}">${label}</span><strong>${escapeHtml(id)}</strong>${active ? "<em>현재 선택</em>" : ""}</div>
      <select aria-label="선택 ${label} 그룹" data-${type}-group>${groupOptions}</select>
    </div>`;
}

function renderLayerStepButtons(type: LayerTarget, withShortcuts = false): string {
  const label = type === "joint" ? "관절" : type === "face" ? "면" : "도형";
  const backShortcut = withShortcuts ? " ([)" : "";
  const forwardShortcut = withShortcuts ? " (])" : "";
  return `
    <button type="button" data-send-${type}-back title="선택 ${label}을 뒤로${backShortcut}">← 뒤로</button>
    <button type="button" data-bring-${type}-forward title="선택 ${label}을 앞으로${forwardShortcut}">앞으로 →</button>`;
}

function bindLayerStepActions(
  element: HTMLElement,
  type: LayerTarget,
  move: (direction: -1 | 1) => void,
): void {
  element.querySelectorAll<HTMLButtonElement>(`[data-send-${type}-back]`)
    .forEach((button) => button.addEventListener("click", () => move(-1)));
  element.querySelectorAll<HTMLButtonElement>(`[data-bring-${type}-forward]`)
    .forEach((button) => button.addEventListener("click", () => move(1)));
}

function renderGroupOptions(state: RigState, selectedGroupId: string | undefined): string {
  return `
    <option value="">기본 그룹</option>
    ${state.rig.groups.map((group) => `<option value="${escapeHtml(group.id)}"${group.id === selectedGroupId ? " selected" : ""}>${escapeHtml(group.name)}</option>`).join("")}`;
}

function renderPoseNavigator(
  state: RigState,
  selection: EditorSelection,
  viewState: EditorViewState,
): string {
  const isTubeFace = (face: typeof state.rig.faces[number]) => Boolean(face.cameraFacingLimb || face.proceduralSurface === "peer-capsule");
  const selectedJointIds = new Set(selection.jointIds);
  const connectedFaces = state.rig.faces.filter((face) => {
    const connectedJointIds = new Set<string>();
    for (const vertex of face.vertices) connectedJointIds.add(vertex.jointId);
    if (face.cameraFacingLimb) {
      connectedJointIds.add(face.cameraFacingLimb.startJointId);
      connectedJointIds.add(face.cameraFacingLimb.endJointId);
    }
    if (face.proceduralConnection) {
      for (const section of [face.proceduralConnection.start, face.proceduralConnection.end]) {
        if (section.type === "joint") {
          connectedJointIds.add(section.jointId);
        } else {
          const group = state.rig.peerGroups.find((candidate) => candidate.id === section.peerGroupId);
          for (const jointId of group?.jointIds ?? []) connectedJointIds.add(jointId);
        }
      }
    }
    const rotationTarget = face.rotationTarget;
    if (rotationTarget.type === "child") {
      const child = state.rig.joints.find((joint) => joint.id === rotationTarget.childJointId);
      connectedJointIds.add(rotationTarget.childJointId);
      if (child?.parentJointId) connectedJointIds.add(child.parentJointId);
    } else {
      const group = state.rig.peerGroups.find((candidate) => candidate.id === rotationTarget.peerGroupId);
      for (const jointId of group?.jointIds ?? []) connectedJointIds.add(jointId);
      if (group?.centerJointId) connectedJointIds.add(group.centerJointId);
    }
    if (!face.proceduralConnection && face.proceduralSurface === "torso") {
      for (const jointId of ["waist", "left-shoulder", "right-shoulder"]) {
        if (state.rig.joints.some((joint) => joint.id === jointId)) connectedJointIds.add(jointId);
      }
    } else if (!face.proceduralConnection && face.proceduralSurface === "waist-hip") {
      for (const jointId of ["waist", "left-hip", "right-hip"]) {
        if (state.rig.joints.some((joint) => joint.id === jointId)) connectedJointIds.add(jointId);
      }
    }
    return [...connectedJointIds].some((jointId) => selectedJointIds.has(jointId));
  });
  const shortcutFaceId = connectedFaces.some((face) => face.id === viewState.selectedFaceId)
    ? viewState.selectedFaceId
    : connectedFaces[0]?.id ?? "";
  const selectedFace = state.rig.faces.find((face) => face.id === viewState.selectedFaceId);
  const selectedFaceKind = selectedFace && isTubeFace(selectedFace) ? "튜브" : "면";
  const mode = viewState.poseNavigatorMode ?? "current";
  const yRotation = toSignedAngle(viewState.poseNavigatorYRotation ?? 0);
  const restPoints = new Map<string, { x: number; y: number; z: number }>();
  const getRestPoint = (jointId: string): { x: number; y: number; z: number } => {
    const cached = restPoints.get(jointId);
    if (cached) return cached;
    const joint = state.getJoint(jointId);
    const parent = joint.parentJointId ? getRestPoint(joint.parentJointId) : null;
    const offset = joint.baseOffset ?? {
      x: joint.x, y: joint.y,
      z: joint.z - (joint.parentJointId ? state.getJoint(joint.parentJointId).z : 0),
    };
    const point = parent
      ? { x: parent.x + offset.x, y: parent.y + offset.y, z: parent.z + offset.z }
      : { x: joint.x, y: joint.y, z: joint.z };
    restPoints.set(jointId, point);
    return point;
  };
  const yaw = yRotation * Math.PI / 180;
  const projected = state.rig.joints.map((joint) => {
    const source = mode === "rest"
      ? getRestPoint(joint.id)
      : { ...getJointWorldTransform(state.rig, joint.id), z: joint.z };
    return {
      id: joint.id,
      parentJointId: joint.parentJointId,
      isVirtual: joint.isVirtual === true,
      x: source.x * Math.cos(yaw) + source.z * Math.sin(yaw),
      y: source.y,
    };
  });
  const xs = projected.map((point) => point.x);
  const ys = projected.map((point) => point.y);
  const minX = xs.length ? Math.min(...xs) : 0, maxX = xs.length ? Math.max(...xs) : 1;
  const minY = ys.length ? Math.min(...ys) : 0, maxY = ys.length ? Math.max(...ys) : 1;
  const scale = Math.min(72 / Math.max(1, maxX - minX), 80 / Math.max(1, maxY - minY));
  const dynamicPoints = projected.map((point) => ({
    ...point,
    mapX: 46 + (point.x - (minX + maxX) / 2) * scale,
    mapY: 50 + (point.y - (minY + maxY) / 2) * scale,
  }));
  const dynamicById = new Map(dynamicPoints.map((point) => [point.id, point]));
  const dynamicPath = dynamicPoints.map((point) => {
    const parent = point.parentJointId ? dynamicById.get(point.parentJointId) : null;
    return parent ? `M${parent.mapX.toFixed(1)} ${parent.mapY.toFixed(1)} L${point.mapX.toFixed(1)} ${point.mapY.toFixed(1)}` : "";
  }).filter(Boolean).join(" ");
  const points = dynamicPoints.filter((point) => !point.isVirtual);
  return `
    <section class="pose-picker" aria-label="기본 포즈 관절 선택기">
      <div class="section-heading">
        <div><span class="eyebrow">SELECT TARGET</span><h2>관절 및 요소 선택</h2></div>
        <span>${selection.jointIds.length > 1 ? `${selection.jointIds.length}개 선택` : `${mode === "rest" ? "기본 포즈" : "현재 상태"} · Y ${yRotation}°`}</span>
      </div>
      <div class="pose-navigator-controls">
        <select data-pose-navigator-mode aria-label="관절 지도 표시 기준">
          <option value="current"${mode === "current" ? " selected" : ""}>정면 기준 현재 상태</option>
          <option value="rest"${mode === "rest" ? " selected" : ""}>기본 포즈</option>
        </select>
        <div aria-label="관절 지도 Y축 회전">
          <button type="button" data-pose-navigator-rotate="-30" aria-label="관절 지도 Y축 왼쪽으로 30도 회전">−30°</button>
          <output aria-label="관절 지도 Y축 각도">Y ${yRotation}°</output>
          <button type="button" data-pose-navigator-rotate="30" aria-label="관절 지도 Y축 오른쪽으로 30도 회전">+30°</button>
        </div>
      </div>
      <div class="pose-picker-card">
        <div class="pose-navigator-map">
          <svg viewBox="0 0 92 100" aria-hidden="true">
            <path d="${dynamicPath}" />
          </svg>
          ${points.map(({ id, mapX, mapY }) => `<button type="button" class="pose-shortcut${viewState.selectedTarget === "joint" && selection.jointIds.includes(id) ? " is-selected" : ""}" style="--x:${mapX}px;--y:${mapY}px" data-joint-shortcut="${id}" aria-label="${id} 관절 선택" title="${id}"></button>`).join("")}
        </div>
        <div class="pose-picker-current">
          <span class="eyebrow">CURRENT</span>
          <strong>${viewState.selectedTarget === "joint" ? `관절: ${escapeHtml(selection.jointId ?? "선택 없음")}` : `${selectedFaceKind}: ${escapeHtml(viewState.selectedFaceId)}`}</strong>
          <select class="pose-face-shortcut${viewState.selectedTarget === "face" ? " is-selected" : ""}" data-face-shortcut aria-label="선택 관절에 연결된 요소 선택"${connectedFaces.length ? "" : " disabled"}>
            ${connectedFaces.length
              ? connectedFaces.map((face) => `<option value="${escapeHtml(face.id)}"${face.id === shortcutFaceId ? " selected" : ""}>연결 ${isTubeFace(face) ? "튜브" : "면"}: ${escapeHtml(face.id)}</option>`).join("")
              : `<option value="">연결된 요소 없음</option>`}
          </select>
          <small>선택 관절 연결 요소 ${connectedFaces.length}개 · Shift+클릭으로 다중 선택</small>
        </div>
      </div>
    </section>`;
}

function renderCenteredHeadRange(
  label: string,
  id: string,
  min: number,
  max: number,
  value: number,
  defaultValue: number,
  precision = 0,
): string {
  const lower = Math.min(min, max);
  const upper = Math.max(min, max);
  const centre = Math.min(upper, Math.max(lower, defaultValue));
  const rounded = Number(Math.min(upper, Math.max(lower, value)).toFixed(precision));
  const sliderValue = Math.round(centeredRangeToSlider(rounded, lower, upper, centre));
  return `<label class="field-label" for="${id}"><span>${escapeHtml(label)}</span>
    <div class="range-number-control">
      <input id="${id}" type="range" min="0" max="100" step="1" value="${sliderValue}"
        data-centered-range data-centered-min="${lower}" data-centered-max="${upper}" data-centered-default="${centre}" />
      <input id="${id}-number" type="number" min="${lower}" max="${upper}" step="${10 ** -precision}" value="${rounded}" aria-label="${escapeHtml(label)} 숫자 입력" />
    </div>
  </label>`;
}

function centeredRangeToSlider(value: number, min: number, max: number, centre: number): number {
  if (max <= min) return 50;
  if (value <= centre) return centre <= min ? 0 : 50 * (value - min) / (centre - min);
  return centre >= max ? 100 : 50 + 50 * (value - centre) / (max - centre);
}

function centeredSliderToRange(sliderValue: number, min: number, max: number, centre: number): number {
  const normalized = Math.min(100, Math.max(0, sliderValue));
  if (normalized <= 50) return min + (centre - min) * normalized / 50;
  return centre + (max - centre) * (normalized - 50) / 50;
}

function bindInspectorRange(
  element: HTMLElement,
  state: RigState,
  range: HTMLInputElement,
  update: () => void,
  preview?: LivePreview,
): void {
  let editing = false;
  bindRangeGesture(range, () => {
    if (!editing) {
      editing = true;
      element.dataset.liveRangeEditing = "true";
      state.beginHistoryTransaction();
      preview?.start();
    }
    update();
  }, () => {
    editing = false;
    delete element.dataset.liveRangeEditing;
    state.endHistoryTransaction();
    preview?.end();
  });
}

function bindCenteredHeadRange(
  element: HTMLElement,
  state: RigState,
  rangeSelector: string,
  numberSelector: string,
  update: (value: number) => void,
  livePreview?: LivePreview,
  precision = 0,
): void {
  const range = element.querySelector<HTMLInputElement>(rangeSelector);
  const number = element.querySelector<HTMLInputElement>(numberSelector);
  if (!range) return;
  const min = Number(range.dataset.centeredMin);
  const max = Number(range.dataset.centeredMax);
  const centre = Number(range.dataset.centeredDefault);
  if (![min, max, centre].every(Number.isFinite)) return;

  bindInspectorRange(element, state, range, () => {
    const value = Number(centeredSliderToRange(range.valueAsNumber, min, max, centre).toFixed(precision));
    if (number) number.value = String(value);
    update(value);
  }, livePreview);
  number?.addEventListener("change", () => {
    if (!Number.isFinite(number.valueAsNumber)) {
      number.value = centeredSliderToRange(range.valueAsNumber, min, max, centre).toFixed(precision);
      return;
    }
    const value = Math.min(max, Math.max(min, number.valueAsNumber));
    range.value = String(Math.round(centeredRangeToSlider(value, min, max, centre)));
    number.value = String(value);
    state.beginHistoryTransaction();
    update(value);
    state.endHistoryTransaction();
  });
}

function bindLiveRange(
  element: HTMLElement,
  state: RigState,
  rangeSelector: string,
  numberSelector: string,
  update: (value: number) => void,
  livePreview?: LivePreview,
  clampNumberToRange = true,
): void {
  const range = element.querySelector<HTMLInputElement>(rangeSelector);
  const number = element.querySelector<HTMLInputElement>(numberSelector);
  if (!range) return;

  bindInspectorRange(element, state, range, () => {
    const value = range.valueAsNumber;
    if (!Number.isFinite(value)) return;
    if (number) number.value = value.toFixed(0);
    update(value);
  }, livePreview);
  number?.addEventListener("change", () => {
    if (!Number.isFinite(number.valueAsNumber)) {
      number.value = range.value;
      return;
    }
    const minimum = range.min === "" ? -Infinity : Number(range.min);
    const maximum = range.max === "" ? Infinity : Number(range.max);
    const value = clampNumberToRange
      ? Math.min(maximum, Math.max(minimum, number.valueAsNumber))
      : number.valueAsNumber;
    range.value = String(value);
    number.value = String(value);
    state.beginHistoryTransaction();
    update(value);
    state.endHistoryTransaction();
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function toSignedAngle(angle: number): number {
  const normalized = ((angle % 360) + 360) % 360;
  return normalized > 180 ? normalized - 360 : normalized;
}

function resolveInspectorColor(state: RigState, color?: string, paletteId?: string): string {
  return color ?? state.rig.palette.find((entry) => entry.id === paletteId)?.color ?? state.rig.defaultColor;
}

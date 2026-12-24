const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const EXPORT_PADDING = 8;
export const DRAWING_EXPORT_SCALE = 2;

export interface DrawingExportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

type DrawingExportBoundsMode = "content" | "canvas" | DrawingExportBounds;

export async function exportDrawingAsPng(
  source: SVGSVGElement,
  fileName = "pose-mesh.png",
): Promise<void> {
  downloadBlob(await createDrawingPngBlob(source), fileName);
}

export async function createDrawingPngBlob(
  source: SVGSVGElement,
  bounds: DrawingExportBoundsMode = "content",
  options: { scale?: number; preserveDebugColors?: boolean } = {},
): Promise<Blob> {
  const { svg, width, height } = createExportSvg(source, bounds, options.preserveDebugColors);
  const serialized = serializeSvg(svg);
  const svgUrl = URL.createObjectURL(
    new Blob([serialized], { type: "image/svg+xml;charset=utf-8" }),
  );

  try {
    const image = await loadImage(svgUrl);
    const canvas = document.createElement("canvas");
    const scale = options.scale ?? DRAWING_EXPORT_SCALE;
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D context is unavailable");

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await canvasToPngBlob(canvas);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function exportDrawingAsSvg(
  source: SVGSVGElement,
  fileName = "pose-mesh.svg",
): void {
  downloadBlob(createDrawingSvgBlob(source), fileName);
}

export function createDrawingSvgBlob(
  source: SVGSVGElement,
  bounds: DrawingExportBoundsMode = "content",
): Blob {
  const { svg } = createExportSvg(source, bounds);
  return new Blob([serializeSvg(svg)], { type: "image/svg+xml;charset=utf-8" });
}

export function createExportPreview(source: SVGSVGElement): {
  url: string;
  width: number;
  height: number;
} {
  const { svg, width, height } = createExportSvg(source);
  const url = URL.createObjectURL(
    new Blob([serializeSvg(svg)], { type: "image/svg+xml;charset=utf-8" }),
  );
  return { url, width, height };
}

export function getDrawingContentBounds(source: SVGSVGElement): DrawingExportBounds {
  const body = source.querySelector<SVGGElement>('[data-layer="body"]');
  if (!body) throw new Error("Body layer was not found");
  const content = body.getBBox();
  const linePadding = [...body.querySelectorAll<SVGLineElement>(".body-art-line")]
    .reduce((largest, line) => Math.max(largest, Number(line.getAttribute("stroke-width")) / 2 || 0), 0);
  const padding = Math.max(EXPORT_PADDING, linePadding + 2);
  return {
    x: content.x - padding,
    y: content.y - padding,
    width: Math.max(1, content.width + padding * 2),
    height: Math.max(1, content.height + padding * 2),
  };
}

function createExportSvg(source: SVGSVGElement, bounds: DrawingExportBoundsMode = "content", preserveDebugColors = false): {
  svg: SVGSVGElement;
  width: number;
  height: number;
} {
  const body = source.querySelector<SVGGElement>('[data-layer="body"]');
  if (!body) throw new Error("Body layer was not found");

  const viewBox = source.viewBox.baseVal;
  const resolvedBounds = bounds === "content" ? getDrawingContentBounds(source)
    : bounds === "canvas" ? { x: viewBox.x, y: viewBox.y, width: viewBox.width, height: viewBox.height }
      : bounds;
  const { x, y, width, height } = resolvedBounds;

  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("xmlns", SVG_NAMESPACE);
  svg.setAttribute("viewBox", `${x} ${y} ${width} ${height}`);
  svg.setAttribute("width", `${width}`);
  svg.setAttribute("height", `${height}`);

  const defs = source.querySelector<SVGDefsElement>("defs[data-export-defs]");
  if (defs) svg.append(defs.cloneNode(true));

  const style = document.createElementNS(SVG_NAMESPACE, "style");
  style.textContent = `
    .body-face { stroke: none; }
    .body-face-outline { fill: none; stroke: none; pointer-events: none; }
    .body-joint { stroke: none; }
    .body-joint-outline { fill: none; stroke: none; pointer-events: none; }
    .body-art-shape { stroke: none; }
    .body-art-shape-outline { fill: none; stroke: none; pointer-events: none; }
    .body-art-line { fill: none; stroke-linecap: round; }
    .body-art-line-outline { fill: none; stroke: none; stroke-linecap: round; pointer-events: none; }
    .body-art-cutout-guide { display: none; }
    .body-art-composite-guide, .body-art-shape-hit, .body-art-shape-hit-item { display: none; }
    /* Selection-only chest controls live beside the body for pointer access,
       so explicitly remove them from standalone SVG/PNG output. */
    .derived-capsule-controls { display: none; }
    .show-outlines .body-face-outline,
    .show-outlines .body-joint-outline,
    .show-outlines .body-art-shape-outline {
      stroke: #684936;
      stroke-width: 1.5;
      stroke-opacity: .58;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .show-outlines .body-art-line-outline { stroke: #684936; stroke-opacity: .58; }
  `;
  const exportedBody = body.cloneNode(true) as SVGGElement;
  if (preserveDebugColors) {
    style.textContent += `
      .show-surface-debug-colors [data-render-primitive="point"] :is(.body-joint, .body-face, .body-art-shape) { fill: #4dabf7 !important; }
      .show-surface-debug-colors [data-render-primitive="line"] :is(.body-joint, .body-face, .body-art-shape) { fill: #f6ae2d !important; }
      .show-surface-debug-colors [data-render-primitive="face"] :is(.body-joint, .body-face, .body-art-shape) { fill: #72c472 !important; }
      .hide-sphere-layer [data-render-primitive="point"],
      .hide-tube-layer [data-render-primitive="line"],
      .hide-face-layer [data-render-primitive="face"] { display: none; }
    `;
  } else exportedBody.classList.remove("show-surface-debug-colors");
  svg.append(style, exportedBody);
  return { svg, width, height };
}

function serializeSvg(svg: SVGSVGElement): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Export image could not be rendered"));
    image.src = url;
  });
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG data could not be created"));
    }, "image/png");
  });
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

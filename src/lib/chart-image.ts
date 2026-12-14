// Export a rendered chart (an in-DOM <svg>, e.g. from recharts) to a
// downloadable SVG or PNG. Dependency-free.
//
// The one non-obvious problem: our charts color themselves with CSS custom
// properties (stroke="var(--hairline)", fill="var(--ink)"). Once an <svg> is
// serialized out of the page it loses access to :root, so those var() refs
// render as nothing. We resolve every var() against the live computed root
// style before serializing, so the exported image looks identical to screen.

const SVG_NS = "http://www.w3.org/2000/svg";

function rootVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function resolveCssVars(markup: string): string {
  const cs = getComputedStyle(document.documentElement);
  return markup.replace(/var\((--[a-zA-Z0-9-]+)\)/g, (_m, name: string) => {
    const v = cs.getPropertyValue(name).trim();
    return v || "#888888";
  });
}

/** Clone an <svg>, stamp explicit size + a background, resolve var() colors. */
function serialize(svg: SVGSVGElement): { markup: string; width: number; height: number } {
  const rect = svg.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", SVG_NS);
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("viewBox", `0 0 ${width} ${height}`);

  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("x", "0");
  bg.setAttribute("y", "0");
  bg.setAttribute("width", String(width));
  bg.setAttribute("height", String(height));
  bg.setAttribute("fill", rootVar("--bg", "#ffffff"));
  clone.insertBefore(bg, clone.firstChild);

  const markup = resolveCssVars(new XMLSerializer().serializeToString(clone));
  return { markup, width, height };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ensureExt(filename: string, ext: string): string {
  return filename.endsWith(`.${ext}`) ? filename : `${filename}.${ext}`;
}

/** Download the chart as a crisp, infinitely-scalable SVG. */
export function exportChartSvg(svg: SVGSVGElement, filename: string): void {
  const { markup } = serialize(svg);
  triggerDownload(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }), ensureExt(filename, "svg"));
}

/** Download the chart as a PNG, rasterized at `scale`× for retina sharpness. */
export function exportChartPng(svg: SVGSVGElement, filename: string, scale = 2): void {
  const { markup, width, height } = serialize(svg);
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }));
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob((b) => {
        if (b) triggerDownload(b, ensureExt(filename, "png"));
      }, "image/png");
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

/** Find the <svg> inside a chart container element (recharts renders one). */
export function svgIn(el: HTMLElement | null): SVGSVGElement | null {
  return el?.querySelector("svg") ?? null;
}

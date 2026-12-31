// invader.js — The pixel invader drawn on the extension's pages.

const PIXELS = [
  "..#.....#..",
  "...#...#...",
  "..#######..",
  ".##.###.##.",
  "###########",
  "#.#######.#",
  "#.#.....#.#",
  "...##.##...",
];

const SVG_NS = "http://www.w3.org/2000/svg";

/** Creates a decorative invader. Its colour is the CSS "color" it inherits. */
export function createInvader() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "invader");
  svg.setAttribute("viewBox", `0 0 ${PIXELS[0].length} ${PIXELS.length}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute(
    "d",
    PIXELS.flatMap((row, y) =>
      [...row].map((pixel, x) => (pixel === "#" ? `M${x} ${y}h1v1h-1z` : ""))
    ).join("")
  );
  svg.append(path);
  return svg;
}

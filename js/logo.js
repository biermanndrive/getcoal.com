// coal-Zeichen aus dem Design System „coal“ (facettierter Kohlebrocken, zehn Flächen in vier Grautönen,
// Orange glimmt nur von rechts unten). Einmal als <symbol> im Dokument, danach per <use> eingesetzt.
const FACETS = [
  ["600,160 760,128 785,235 705,320 480,305", "#5e5e5e"],
  ["480,305 705,320 740,535 580,470", "#474747"],
  ["705,320 785,235 915,400 920,570 740,535", "#2a2a2a"],
  ["245,430 480,305 580,470 410,790", "#5e5e5e"],
  ["245,430 410,790 230,1095 130,800", "#474747"],
  ["580,470 740,535 790,830 670,1135 470,1050 410,790", "#363636"],
  ["740,535 920,570 1022,810 790,830", "#474747"],
  ["790,830 1022,810 975,1070 880,1180 670,1135", "#2a2a2a"],
  ["410,790 470,1050 455,1225 230,1095", "#2a2a2a"],
  ["470,1050 670,1135 455,1225", "#474747"],
];
const OUTLINE = "600,160 760,128 785,235 915,400 920,570 1022,810 975,1070 880,1180 670,1135 455,1225 230,1095 130,800 245,430 480,305";

export function installLogoSymbol() {
  if (document.getElementById("coal-mark")) return;
  const div = document.createElement("div");
  div.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="coal-glowside" gradientUnits="userSpaceOnUse" x1="1040" y1="1160" x2="760" y2="860">
      <stop offset="0" stop-color="#ff6a1f" stop-opacity="0.55"/><stop offset="0.5" stop-color="#ff6a1f" stop-opacity="0.2"/><stop offset="1" stop-color="#ff6a1f" stop-opacity="0"/>
    </linearGradient>
    <symbol id="coal-mark" viewBox="110 110 930 1160">
      <g stroke-width="2" stroke-linejoin="round">${FACETS.map(([p, c]) => `<polygon points="${p}" fill="${c}" stroke="${c}"/>`).join("")}</g>
      <polygon points="${OUTLINE}" fill="url(#coal-glowside)"/>
    </symbol></defs></svg>`;
  document.body.prepend(div.firstElementChild);
}

/** Das Zeichen in der gewünschten Höhe (Seitenverhältnis 930 : 1160). */
export function logo(height = 30) {
  const w = Math.round((height * 930) / 1160);
  return `<svg class="mark" width="${w}" height="${height}" aria-hidden="true"><use href="#coal-mark"/></svg>`;
}

/** Wortmarke „COAL.“ – der Punkt ist ein gezeichneter Kreis in Orange, kein Satzzeichen. */
export function wordmark(size = 22) {
  return `<span class="wordmark" style="font-size:${size}px">COAL<span class="wm-dot" aria-hidden="true"></span></span>`;
}

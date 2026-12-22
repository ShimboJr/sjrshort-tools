/**
 * Exports the exact SJr Short brand mark (`src/app/icon.svg`) into crisp
 * 16, 32, 48, and 128 px PNG icons under `apps/extension/public/icon/`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootPkg = path.resolve(__dirname, "../../../package.json");
const require = createRequire(rootPkg);
const sharp = require("sharp");

const outDir = path.resolve(__dirname, "../public/icon");
mkdirSync(outDir, { recursive: true });

// Canonical SJr Short brand mark (identical to src/app/icon.svg)
const FALLBACK_BRAND_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none">
  <defs>
    <linearGradient id="sjr-bg" x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#6366F1"/>
      <stop offset="50%" stop-color="#4F46E5"/>
      <stop offset="100%" stop-color="#312E81"/>
    </linearGradient>
    <radialGradient id="sjr-glow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(39 9) rotate(135) scale(32)">
      <stop offset="0%" stop-color="#06B6D4" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#06B6D4" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="sjr-cyan-link" x1="14" y1="35.75" x2="34" y2="27.25" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#22D3EE"/>
      <stop offset="55%" stop-color="#A5F3FC"/>
      <stop offset="100%" stop-color="#FFFFFF"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="44" height="44" rx="12" fill="url(#sjr-bg)"/>
  <rect x="2" y="2" width="44" height="44" rx="12" fill="url(#sjr-glow)"/>
  <rect x="2.6" y="2.6" width="42.8" height="42.8" rx="11.4" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="1.2"/>
  <path
    d="M33.25 12.25H18.75A4.25 4.25 0 0 0 18.75 20.75H28.25"
    stroke="#FFFFFF"
    stroke-width="4.3"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <path
    d="M14.75 35.75H29.25A4.25 4.25 0 0 0 29.25 27.25H19.75"
    stroke="url(#sjr-cyan-link)"
    stroke-width="4.3"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>`;

const appIconPath = path.resolve(__dirname, "../../../src/app/icon.svg");
const ICON_SVG = existsSync(appIconPath)
  ? readFileSync(appIconPath, "utf8")
  : FALLBACK_BRAND_SVG;

writeFileSync(path.join(outDir, "icon.svg"), ICON_SVG, "utf8");

// Scale up the 48x48 SVG viewport cleanly via explicit width/height before rasterizing
const rasterSvg = ICON_SVG.replace(
  "<svg ",
  '<svg width="512" height="512" ',
);

const SIZES = [16, 32, 48, 128];
const svgBuffer = Buffer.from(rasterSvg, "utf8");

for (const size of SIZES) {
  await sharp(svgBuffer, { density: 300 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, `${size}.png`));
}

console.log(`Generated exact SJr Short PNG icons (${SIZES.join(", ")}px) in ${outDir}`);

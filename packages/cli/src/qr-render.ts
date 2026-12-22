import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import type { QrCodeStyle } from "@sjrshort/api-client";
import { CliUsageError } from "./exit-codes.js";

export type QrOutputFormat = "svg" | "png";

export function detectQrFormat(outputPath: string): QrOutputFormat {
  const ext = path.extname(outputPath).toLowerCase();
  if (ext === ".svg") return "svg";
  if (ext === ".png") return "png";
  throw new CliUsageError(
    `Unsupported QR output format "${ext || "(none)"}". Use a .svg or .png file path (e.g. --output qr.svg).`,
  );
}

export async function renderQrToFile(params: {
  encodedUrl: string;
  outputPath: string;
  style?: QrCodeStyle | null;
  size?: number;
}): Promise<{ format: QrOutputFormat; outputPath: string; bytes: number }> {
  const format = detectQrFormat(params.outputPath);
  const resolvedOut = path.resolve(params.outputPath);
  const fgColor = params.style?.fgColor ?? "#0F172A";
  const bgColor = params.style?.transparentBg
    ? "#00000000"
    : (params.style?.bgColor ?? "#FFFFFF");
  const ecLevel = params.style?.ecLevel ?? "M";
  const width = params.size ?? params.style?.size ?? 512;

  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });

  if (format === "svg") {
    const svg = await QRCode.toString(params.encodedUrl, {
      type: "svg",
      width,
      margin: 4,
      errorCorrectionLevel: ecLevel,
      color: {
        dark: fgColor,
        light: bgColor,
      },
    });
    fs.writeFileSync(resolvedOut, svg, "utf8");
    return { format, outputPath: resolvedOut, bytes: Buffer.byteLength(svg, "utf8") };
  }

  const buffer = await QRCode.toBuffer(params.encodedUrl, {
    type: "png",
    width,
    margin: 4,
    errorCorrectionLevel: ecLevel,
    color: {
      dark: fgColor,
      light: bgColor,
    },
  });
  fs.writeFileSync(resolvedOut, buffer);
  return { format, outputPath: resolvedOut, bytes: buffer.byteLength };
}

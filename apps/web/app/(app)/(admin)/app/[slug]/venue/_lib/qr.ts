import { encode } from "uqr";

/** Side of the downloaded PNG, in pixels (about 85 mm at 300 dpi). */
const PNG_SIZE = 1024;

/**
 * The QR code of a payload as modules, with the quiet zone of 4 modules a scanner needs. Error
 * correction Q: a printed code on a table gets scratched and stained.
 */
export function qrMatrix(payload: string) {
  const { size, data } = encode(payload, { ecc: "Q", border: 4 });
  return { size, data };
}

/** One SVG path for every dark module, a run per row. */
export function qrPath(data: boolean[][]): string {
  let path = "";
  data.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let width = 1;
      while (row[x + width]) width++;
      path += `M${x} ${y}h${width}v1h-${width}z`;
      x += width - 1;
    }
  });
  return path;
}

/** A standalone SVG file of the code. Black on white, whatever the theme: it is printed. */
export function qrSvg(payload: string): string {
  const { size, data } = qrMatrix(payload);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${PNG_SIZE}" height="${PNG_SIZE}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="white"/><path d="${qrPath(data)}" fill="black"/></svg>`
  );
}

/** A PNG of the code, drawn on a canvas. Every module is the same whole number of pixels. */
export function qrPng(payload: string): Promise<Blob> {
  const { size, data } = qrMatrix(payload);
  const scale = Math.floor(PNG_SIZE / size);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * scale;
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("no_canvas"));
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "black";
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) context.fillRect(x * scale, y * scale, scale, scale);
    }),
  );
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no_png"))), "image/png"),
  );
}

/** `qr-T1.png`. A label is free text, so anything a file name can't hold becomes a dash. */
export function qrFileName(label: string, extension: "png" | "svg"): string {
  const safe = label.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "");
  return `qr-${safe || "table"}.${extension}`;
}

/** Hands a file made in the browser to the download manager. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the blob after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Splits a list into pages. */
export function chunk<T>(list: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );
}

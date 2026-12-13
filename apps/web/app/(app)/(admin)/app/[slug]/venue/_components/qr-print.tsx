import { chunk } from "../_lib/qr";
import { QrImage } from "./qr-image";

export type PrintCode = { tableId: string; label: string; url: string };

/** Codes on one A4 page: three across, four down. */
export const SHEET_PER_PAGE = 12;

/** A4 sheets of codes with their table labels, to cut apart. */
export function CodeSheet({
  codes,
  codeLabel,
}: {
  codes: PrintCode[];
  codeLabel: (label: string) => string;
}) {
  return chunk(codes, SHEET_PER_PAGE).map((page, index) => (
    <div
      key={index}
      data-testid="sheet-page"
      className="grid break-after-page grid-cols-3 auto-rows-[68mm] last:break-after-auto"
    >
      {page.map((code) => (
        <figure
          key={code.tableId}
          className="flex flex-col items-center justify-center gap-1 overflow-hidden border border-dashed border-black"
        >
          <QrImage url={code.url} label={codeLabel(code.label)} className="w-[52mm]" />
          <figcaption className="max-w-full truncate px-2 text-h4">{code.label}</figcaption>
        </figure>
      ))}
    </div>
  ));
}

/**
 * One table tent per A4 page: two faces around a fold in the middle. The top face is upside down on
 * paper, so both read upright once the sheet stands folded.
 */
export function TableTents({
  codes,
  restaurant,
  codeLabel,
}: {
  codes: PrintCode[];
  restaurant: string;
  codeLabel: (label: string) => string;
}) {
  return codes.map((code) => (
    <div
      key={code.tableId}
      data-testid="tent-page"
      className="break-after-page last:break-after-auto"
    >
      {[true, false].map((flipped) => (
        <div
          key={String(flipped)}
          className={
            "flex h-[137mm] flex-col items-center justify-center gap-4 overflow-hidden text-center " +
            (flipped ? "rotate-180 border-t border-dashed border-black" : "")
          }
        >
          <p className="line-clamp-2 px-4 text-h1 break-words">{restaurant}</p>
          <QrImage url={code.url} label={codeLabel(code.label)} className="w-[80mm]" />
          <p className="max-w-full truncate px-4 text-display">{code.label}</p>
        </div>
      ))}
    </div>
  ));
}

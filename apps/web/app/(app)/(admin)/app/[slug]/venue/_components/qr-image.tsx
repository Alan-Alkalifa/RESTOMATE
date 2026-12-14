import { cn } from "@/components/ui/cn";
import { qrMatrix, qrPath } from "../_lib/qr";

/**
 * The code on screen and on paper: always black on white. `ph-no-capture` because the image holds
 * the table's secret link, which must never reach analytics (venue.md §5).
 */
export function QrImage({
  url,
  label,
  className,
}: {
  url: string;
  label: string;
  className?: string;
}) {
  const { size, data } = qrMatrix(url);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={cn("ph-no-capture aspect-square", className)}
    >
      <rect width={size} height={size} fill="white" />
      <path d={qrPath(data)} fill="black" />
    </svg>
  );
}

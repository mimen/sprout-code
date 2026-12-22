import { cn } from "../../lib/utils";
import type { ForkBotRowView } from "./forkBotRow";

const RAIL_START = { 1: "start-8.75", 2: "start-14.75" } as const;

/**
 * The guide line beside an indented bot row, drawn like the thread group outline: a line that
 * branches into the row with a rounded elbow and ends at the last child.
 */
export function ForkBotRail(props: { readonly bot: Pick<ForkBotRowView, "indent" | "rail"> }) {
  const { indent, rail } = props.bot;
  if (indent === 0) return null;
  const start = RAIL_START[indent];
  return (
    // One opacity group: the line and the elbow share pixels, and two translucent layers add up.
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 text-sidebar-foreground opacity-20"
    >
      {indent === 2 && rail?.outerContinues ? (
        <span className={cn("absolute inset-y-0 w-px bg-current", RAIL_START[1])} />
      ) : null}
      {rail?.last ? null : <span className={cn("absolute inset-y-0 w-px bg-current", start)} />}
      {/* Meets the middle of the title line. */}
      <span
        className={cn(
          "absolute top-0 h-3.5 w-2 rounded-es border-s border-b border-current",
          start,
        )}
      />
    </span>
  );
}

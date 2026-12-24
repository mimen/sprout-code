import type { TodayPage } from "@t3tools/client-runtime/state/fork-today";
import { useGT } from "gt-react";
import { CalendarDaysIcon } from "lucide-react";

import { cn } from "../../lib/utils";

export function TodayAgenda({ day, compact = false }: { day: TodayPage; compact?: boolean }) {
  const gt = useGT();
  const { schedule, upcoming, nowMinute } = day;
  if (!schedule.length && !upcoming.length) return null;
  return (
    <section aria-label={gt`Schedule`} className="flex w-full flex-col gap-6 text-sm">
      {schedule.length > 0 && (
        <ol className="flex flex-col gap-1">
          {schedule.map(({ time, end, title, startMinute, endMinute }, i) => {
            const next = schedule[i + 1];
            const minutes = Math.max(
              0,
              Math.min(endMinute, next?.startMinute ?? endMinute) - startMinute,
            );
            const current = startMinute <= nowMinute && nowMinute < endMinute;
            return (
              <li key={`${startMinute}:${endMinute}:${title}`} className="flex items-start gap-2">
                <div className="flex w-18 shrink-0 flex-col pt-1.5 text-xs text-muted-foreground tabular-nums">
                  <span className={cn(current && "font-medium text-primary")}>{time}</span>
                  {next?.startMinute !== endMinute && <span>{gt`to ${{ end }}`}</span>}
                </div>
                <div
                  className={cn(
                    "flex min-w-0 flex-1 items-start gap-2 rounded-lg border bg-card px-3 py-1.5 shadow-xs",
                    current && "border-primary/40 bg-primary/5 font-medium",
                  )}
                  style={
                    compact
                      ? undefined
                      : { minHeight: Math.max(36, Math.min(144, (minutes * 2) / 3 - 4)) }
                  }
                >
                  <CalendarDaysIcon
                    aria-hidden
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      current ? "text-primary" : "text-muted-foreground",
                    )}
                  />
                  <span dir="auto" className="wrap-anywhere">
                    {title}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {upcoming.length > 0 && (
        <ul aria-label={gt`Coming up`} className="mt-auto flex flex-col gap-2.5">
          {upcoming.map(({ weekday, day: date, title }) => (
            <li key={`${weekday}:${date}:${title}`} className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 flex-col items-center justify-center rounded-lg border bg-card leading-none shadow-xs">
                <span className="text-2xs text-muted-foreground">{weekday}</span>
                <span className="mt-0.5 text-sm font-medium tabular-nums">{date}</span>
              </span>
              <span dir="auto" className="font-medium wrap-anywhere">
                {title}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

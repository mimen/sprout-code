import { countInboxByThread } from "@t3tools/client-runtime/state/fork-bots-section";
import { forkBotItemDueMs } from "@t3tools/contracts/forkBots";
import { Link, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { InboxIcon } from "lucide-react";
import { useForkInbox } from "../state/forkInbox";
import { Badge } from "./ui/badge";
import { SidebarMenuButton, useSidebarMobile } from "./ui/sidebar";

/** What is open now, by bot thread. The Inbox page shows the same entries under the same count. */
export function useForkInboxCounts() {
  const { open, nowMs } = useForkInbox();
  return countInboxByThread(
    open.map(({ environmentId, threadId, due }) => ({
      environmentId,
      threadId,
      due: due ? forkBotItemDueMs(due) : null,
    })),
    nowMs,
  );
}

export function SidebarInbox({ count }: { count: number }) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const active = useLocation({ select: (location) => location.pathname === "/bots/questions" });
  return (
    <div className="mt-1">
      <SidebarMenuButton
        isActive={active}
        render={
          <Link
            to="/bots/questions"
            onClick={() => {
              if (isMobile) setOpenMobile(false);
            }}
          />
        }
      >
        <InboxIcon aria-hidden />
        <span className="min-w-0 flex-1 truncate">{gt({
          context: "sidebar bots section",
        })`Inbox`}</span>
        {count > 0 && (
          <Badge size="sm" variant="input">
            {count}
          </Badge>
        )}
      </SidebarMenuButton>
    </div>
  );
}

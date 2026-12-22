import { useGT } from "gt-react";
import { resolveThreadStatusPresentation, TopStatusIcon } from "../sidebar/SidebarThreadRow";

function useInputStatus() {
  return resolveThreadStatusPresentation(useGT(), {
    status: "input",
    goal: false,
    woke: false,
    unread: false,
  });
}

/** The color the thread list gives a thread that waits on an answer. */
export function useForkInputColor() {
  return useInputStatus()?.className ?? "";
}

export function ForkInputIcon({ className }: { className: string }) {
  const status = useInputStatus();
  return status ? (
    <TopStatusIcon icon={status.icon} className={`${className} ${status.className}`} />
  ) : null;
}

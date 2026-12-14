import { useGT } from "gt-react";
import { resolveThreadStatusPresentation, TopStatusIcon } from "../sidebar/SidebarThreadRow";

export function ForkInputIcon({ className }: { className: string }) {
  const status = resolveThreadStatusPresentation(useGT(), {
    status: "input",
    goal: false,
    woke: false,
    unread: false,
  });
  return status ? (
    <TopStatusIcon icon={status.icon} className={`${className} ${status.className}`} />
  ) : null;
}

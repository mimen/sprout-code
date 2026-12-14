import type { ComponentProps } from "react";
import type { RuntimeRequestId } from "@t3tools/contracts";
import { ForkInboxNavigation } from "./forkInboxCursor";
import { ThreadTimeline } from "./ThreadTimeline";

export function ForkThreadTimeline({
  openRequest,
  ...props
}: ComponentProps<typeof ThreadTimeline> & {
  openRequest: ((id: RuntimeRequestId) => boolean) | null;
}) {
  return (
    <ForkInboxNavigation value={openRequest}>
      <ThreadTimeline {...props} />
    </ForkInboxNavigation>
  );
}

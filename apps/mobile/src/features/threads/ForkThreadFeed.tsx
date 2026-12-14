import type { ComponentProps } from "react";
import type { ForkInboxBarProps } from "./ForkInboxBar";
import { InboxContext } from "./ForkTimelineRequest";
import { ThreadFeed } from "./ThreadFeed";

export function ForkThreadFeed({
  inboxBar,
  ...feed
}: ComponentProps<typeof ThreadFeed> & { readonly inboxBar: ForkInboxBarProps | undefined }) {
  return (
    <InboxContext value={inboxBar}>
      <ThreadFeed {...feed} />
    </InboxContext>
  );
}

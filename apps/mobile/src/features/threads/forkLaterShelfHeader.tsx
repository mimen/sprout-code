import { memo } from "react";

import { toggleLaterShelf, type ThreadListLaterShelfListItem } from "./forkLaterShelf";
import { ThreadListShelfHeader } from "./thread-list-items";

export const ThreadListLaterShelfHeader = memo(function ThreadListLaterShelfHeader(props: {
  readonly item: ThreadListLaterShelfListItem;
  readonly pane?: "screen" | "sidebar";
}) {
  return (
    <ThreadListShelfHeader
      kind="later"
      count={props.item.count}
      disabled={props.item.disabled}
      expanded={props.item.expanded}
      onToggle={toggleLaterShelf}
      pane={props.pane}
    />
  );
});

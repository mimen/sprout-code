import {
  type ForkInboxBriefingEntry,
  forkInboxBriefingId,
} from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT } from "gt-react-native";
import { Keyboard } from "react-native";

import type { AppBarAction } from "../../components/ui/AppBar.types";
import { useInboxNavigation } from "./useInboxNavigation";

type Stop = ForkInboxEntry | ForkInboxBriefingEntry;

export const inboxStopId = (stop: Stop) =>
  "takeaway" in stop ? forkInboxBriefingId(stop) : forkInboxEntryId(stop);

/** The arrows of a page, which follow the list: the requests, and then the reports. */
export function useInboxStep() {
  const gt = useGT();
  const { openEntry, openReport } = useInboxNavigation();
  return (way: "previous" | "next", to: Stop | undefined): AppBarAction => ({
    icon: way === "previous" ? "chevron.up" : "chevron.down",
    accessibilityLabel: way === "previous" ? gt`Previous item` : gt`Next item`,
    disabled: !to,
    separateBackground: false,
    onPress: () => {
      if (!to) return;
      Keyboard.dismiss();
      if ("takeaway" in to) openReport(inboxStopId(to));
      else openEntry(inboxStopId(to));
    },
  });
}

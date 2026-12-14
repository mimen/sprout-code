import { createContext, use } from "react";
import { Keyboard } from "react-native";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts";
import type { ForkInboxBarProps } from "./ForkInboxBar";

export const InboxContext = createContext<ForkInboxBarProps | undefined>(undefined);

export function useOpenForkRequest(row: OrchestrationV2ProjectedTurnItem) {
  const { item } = row;
  if (
    row.visibility !== "local" ||
    item.type !== "user_input_request" ||
    item.status !== "waiting" ||
    item.questionAnswer ||
    row.sourceThreadId !== item.threadId
  )
    return null;
  const bar = use(InboxContext);
  if (!bar) return null;
  const wake = bar.wakeActions.find((action) => action.id === item.requestId);
  if (wake && !wake.disabled)
    return () => {
      Keyboard.dismiss();
      wake.wake();
    };
  if (!bar.choices.some((request) => request.requestId === item.requestId)) return null;
  return () => {
    Keyboard.dismiss();
    bar.select(item.requestId);
  };
}

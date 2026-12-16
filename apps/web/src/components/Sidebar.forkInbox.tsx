import { Badge } from "./ui/badge";
import { useAtomValue } from "@effect/atom-react";
import { Link, useLocation } from "@tanstack/react-router";
import { forkBackgroundActions } from "@t3tools/client-runtime/state/fork-bots";
import { Atom } from "effect/reactivity";
import { countInboxByThread } from "@t3tools/client-runtime/state/fork-bots-section";
import { useGT } from "gt-react";
import { InboxIcon } from "lucide-react";
import { useNowMinute } from "../hooks/useNowMinute";
import { useQuietThreadShells } from "../state/entities";
import { useForkBotQuestions } from "../state/forkBots";
import { environmentThreadDetails } from "../state/threads";
import {
  buildForkBotCards,
  forkBotDraftKey,
  forkBotRequestKey,
  useForkBotQuestionsSession,
} from "./ForkBotQuestions.logic";
import { forkPendingCredentials, type ForkCredentialRef } from "./chat/forkInboxCredentials";
import { SidebarMenuButton, useSidebarMobile } from "./ui/sidebar";

// Older hosts index credentials by thread only. Split them once local detail arrives.
const credentialItemsAtom = Atom.family((refs: readonly ForkCredentialRef[]) =>
  Atom.make((get) =>
    refs.flatMap((ref): ForkCredentialRef[] => {
      if (ref.turnItemId) return [ref];
      const projection = get(environmentThreadDetails.quietThreadAtom(ref))?.projection;
      const pendingItems = forkPendingCredentials(projection, ref.threadId);
      return pendingItems.length
        ? pendingItems.map(({ id }) => ({ ...ref, turnItemId: id }))
        : [ref];
    }),
  ),
);

export function useForkInbox() {
  const { pending, questions, drafts, items, bots, sidebarOrder, secretItems } =
    useForkBotQuestions();
  const credentials = useAtomValue(credentialItemsAtom(secretItems));
  const answeredBots = useForkBotQuestionsSession((state) => state.answeredBots);
  const answeredRequests = useForkBotQuestionsSession((state) => state.answeredRequests);
  const sendingItems = useForkBotQuestionsSession((state) => state.sendingItems);
  const answeredDrafts = useForkBotQuestionsSession((state) => state.answeredDrafts);
  // The minute tick is a UTC time with its `Z` cut off.
  const nowMinute = `${useNowMinute()}Z`;
  const built = buildForkBotCards(
    questions.filter((question) => !answeredRequests.has(forkBotRequestKey(question))),
    items,
    drafts.filter((draft) => !answeredDrafts.has(forkBotDraftKey(draft))),
    {
      sidebarOrder,
      answeredBots,
      sendingItems,
      nowMs: Date.parse(nowMinute),
    },
  );
  const waits = useQuietThreadShells(true).flatMap(forkBackgroundActions);
  const count =
    built.groups.reduce((sum, cards) => sum + cards.length, 0) + credentials.length + waits.length;
  return { pending, credentials, bots, built, nowMinute, waits, count };
}

export function useForkInboxCounts() {
  const { built, credentials, waits, nowMinute } = useForkInbox();
  return countInboxByThread(
    [...built.groups.flat(), ...credentials, ...waits],
    Date.parse(nowMinute),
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
          <Badge size="sm" variant="info">
            {count}
          </Badge>
        )}
      </SidebarMenuButton>
    </div>
  );
}

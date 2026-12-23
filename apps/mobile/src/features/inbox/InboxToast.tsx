import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react-native";
import { useEffect } from "react";
import { View } from "react-native";

import { Toast } from "../../components/ui/Toast";
import { appAtomRegistry } from "../../state/atom-registry";
import { inboxNoticeAtom, inboxSession, undoInboxAnswer } from "../../state/fork-inbox-list";
import { useInboxNavigation } from "./useInboxNavigation";

const NOTICE_MS = 8_000;
const clear = () => appAtomRegistry.set(inboxNoticeAtom, null);

/** The last answer with its Undo, or else what the Inbox last had to say. */
export function InboxToast(props: { readonly bottom: number }) {
  const gt = useGT();
  const { openEntry, openReport, openThread } = useInboxNavigation();
  const pending = useAtomValue(inboxSession.stateAtom, (state) => state.pending.at(-1));
  const notice = useAtomValue(inboxNoticeAtom);
  const shown = pending ? null : notice;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a notice leaves after a while on screen, not after a while of existing
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(clear, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  // An update marked less offers its own Undo, in its row.
  if (pending ? pending.kind === "less" : !shown) return null;
  const done =
    pending &&
    {
      answer: gt`Answered`,
      dismiss: gt`Dismissed`,
      send: gt`Sending`,
      reply: gt`Reply sent`,
      thread: gt`Thread started`,
      more: gt`More like this`,
      less: gt`Less like this`,
      done: gt({ context: "a task the user finished" })`Done`,
    }[pending.kind];
  const thread = shown?.thread;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 26, right: 26, bottom: props.bottom }}
    >
      {pending ? (
        <Toast
          message={pending.held ? gt`Waiting to send` : done!}
          singleLine
          action={{
            label: gt`Undo`,
            onPress: () => {
              const returned = undoInboxAnswer();
              if (!returned) return;
              if (pending.kind === "done") openReport(returned);
              else openEntry(returned);
            },
          }}
        />
      ) : (
        <Toast
          message={shown!.title}
          {...(shown!.description ? { description: shown!.description } : {})}
          tone={shown!.type === "error" ? "danger" : "success"}
          {...(thread
            ? {
                action: {
                  label: gt({ context: "verb, open a link" })`Open`,
                  onPress: () => {
                    clear();
                    openThread(thread);
                  },
                },
              }
            : {})}
          dismissMode="swipe"
          onDismiss={clear}
        />
      )}
    </View>
  );
}

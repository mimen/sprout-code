import { useAtomValue } from "@effect/atom-react";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  forkInboxBotKey,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxReply } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  BanknoteIcon,
  CheckIcon,
  CornerDownRightIcon,
  MessageSquareIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { inboxSession } from "./inboxSession";
import type { InboxActions } from "./useInboxActions";

/** News that asks nothing: read it, answer it if you like, and it is gone. */
export function InboxUpdates(props: {
  updates: readonly ForkInboxUpdateEntry[];
  bots: ReturnType<typeof useInboxBots>;
  actions: InboxActions;
  onBack: (() => void) | undefined;
}) {
  const { updates, bots, actions } = props;
  const gt = useGT();
  const [replying, setReplying] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const errors = useAtomValue(inboxSession.stateAtom, (state) => state.errors);
  const send = (update: ForkInboxUpdateEntry) => {
    if (!reply.trim()) return;
    actions.acknowledge([update], update.text, forkInboxReply(update.text, reply));
    setReplying(null);
    setReply("");
  };
  return (
    <section aria-label={gt`Updates`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3 text-sm font-medium sm:px-5">
        {props.onBack && (
          <Button size="icon-sm" variant="ghost" aria-label={gt`Back`} onClick={props.onBack}>
            <ArrowLeftIcon />
          </Button>
        )}
        <h2>{gt`Updates`}</h2>
      </div>
      <ScrollArea className="min-h-0 flex-1" observeContent>
        <div className="mx-auto w-full max-w-[46rem] px-4 py-5 sm:px-6">
          <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
            <ul className="divide-y">
              {updates.map((update) => {
                const id = forkInboxUpdateId(update);
                const error = errors.get(id);
                const Icon = /\$\s?\d/.test(update.text) ? BanknoteIcon : MessageSquareIcon;
                return (
                  <li key={id} className="group/update px-4 py-2.5 hover:bg-muted/40">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1 basis-48">
                        <p dir="auto" className="text-sm font-medium wrap-anywhere">
                          {update.url ? (
                            <a
                              href={update.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            >
                              {update.text}
                              <ArrowUpRightIcon
                                aria-hidden
                                className="ms-1 inline size-3.5 text-muted-foreground"
                              />
                            </a>
                          ) : (
                            update.text
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {bots.name(forkInboxBotKey(update))}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "flex items-center gap-3 transition-opacity pointer-coarse:opacity-100 group-hover/update:opacity-100 group-focus-within/update:opacity-100",
                          replying !== id && "opacity-0",
                        )}
                      >
                        <Button
                          size="xs"
                          variant="ghost-muted"
                          onClick={() => {
                            setReplying(replying === id ? null : id);
                            setReply("");
                          }}
                        >
                          <CornerDownRightIcon />
                          {gt`Reply`}
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost-muted"
                          onClick={() => actions.acknowledge([update], update.text)}
                        >
                          <CheckIcon />
                          {gt`Got it`}
                        </Button>
                      </span>
                    </div>
                    {replying === id && (
                      <form
                        className="mt-2 flex items-center gap-2 ps-7"
                        onSubmit={(event) => {
                          event.preventDefault();
                          send(update);
                        }}
                      >
                        <Input
                          autoFocus
                          size="sm"
                          aria-label={gt`Reply to ${{ bot: bots.name(forkInboxBotKey(update)) }}`}
                          placeholder={gt`Reply to ${{ bot: bots.name(forkInboxBotKey(update)) }}`}
                          value={reply}
                          onChange={(event) => setReply(event.currentTarget.value)}
                        />
                        <Button type="submit" size="sm" disabled={!reply.trim()}>
                          {gt`Send reply`}
                        </Button>
                      </form>
                    )}
                    {error && (
                      <p role="alert" className="mt-1 ps-7 text-xs text-destructive-foreground">
                        {error}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            {updates.length > 1 && (
              <footer className="flex justify-end border-t bg-muted/40 px-3 py-2">
                <Button
                  size="sm"
                  onClick={() =>
                    actions.acknowledge(updates, gt`${{ count: updates.length }} updates`)
                  }
                >
                  {gt`Got it, all ${{ count: updates.length }}`}
                </Button>
              </footer>
            )}
          </div>
        </div>
      </ScrollArea>
    </section>
  );
}

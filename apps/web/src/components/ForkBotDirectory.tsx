import { useMediaQuery } from "../hooks/useMediaQuery";
import { Kbd } from "./ui/kbd";
import { Button } from "./ui/button";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  botDirectory,
  buildBotTree,
  type BotTreeNode,
} from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/shell";
import { isForkBotChatting, type ForkBot } from "@t3tools/contracts/forkBots";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "../lib/utils";
import { refreshForkBotRanking } from "../state/forkBots";
import { ForkBotIcon } from "./ForkBotIcon";
import { MenuSearchInput } from "./ui/menu";
import { Popover, PopoverTrigger, PopoverPopup, PopoverClose } from "./ui/popover";

type Props = {
  readonly threads: readonly Thread[];
  readonly lookup: (t: Thread) => ForkBot | null;
  readonly onOpenThread: (ref: ScopedThreadRef) => void;
};

export function ForkBotDirectory(
  props: Props & { anchor: React.RefObject<HTMLDivElement | null> },
) {
  const narrow = useMediaQuery("max-md");
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) refreshForkBotRanking(props.threads);
        setOpen(next);
      }}
    >
      <PopoverTrigger render={<Button size="xs" variant="ghost-muted" />}>
        <T>All bots</T>
        <ChevronRightIcon aria-hidden className="size-3" />
      </PopoverTrigger>
      <PopoverPopup
        width="lg"
        side={narrow ? "bottom" : "right"}
        anchor={props.anchor}
        sideOffset={8}
        align="start"
        alignOffset={narrow ? 0 : -4}
        padding="none"
        initialFocus={input}
      >
        <Directory
          {...props}
          inputRef={input}
          onOpenThread={(ref) => {
            setOpen(false);
            props.onOpenThread(ref);
          }}
        />
      </PopoverPopup>
    </Popover>
  );
}

function Directory({
  threads,
  lookup,
  onOpenThread,
  inputRef,
}: Props & { inputRef: React.RefObject<HTMLInputElement | null> }) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string>();
  const results = useRef<HTMLDivElement>(null);
  const groups = botDirectory(threads, lookup, query);
  const searching = Boolean(query.trim());
  const team = groups.find((group) => group.name === selected) ?? groups[0];
  const count = groups.reduce((n, g) => n + g.members.length, 0);
  const choose = (thread: Thread) => onOpenThread(scopeThreadRef(thread.environmentId, thread.id));
  const display = (thread: Thread) => {
    const bot = lookup(thread);
    return (
      <button
        type="button"
        key={scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))}
        data-bot-result=""
        className="flex min-h-7.5 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start text-sm hover:bg-foreground/5 focus-visible:bg-foreground/5"
        onClick={() => choose(thread)}
      >
        <ForkBotIcon bot={bot} />
        <span className="min-w-0 flex-1 truncate">{bot?.name ?? thread.title}</span>
        {isForkBotChatting(thread) ? (
          <span className="text-xs text-muted-foreground">
            <T>Open</T>
          </span>
        ) : null}
      </button>
    );
  };
  const tree = (node: BotTreeNode<Thread>): React.ReactNode =>
    node.thread ? (
      <div
        key={node.key}
        className={node.children.length ? "mb-1 border-b border-border pb-1" : undefined}
      >
        {display(node.thread)}
        {node.children.length ? (
          <div className="ms-3.5 border-s border-border ps-1">{node.children.map(tree)}</div>
        ) : null}
      </div>
    ) : (
      node.children.map(tree)
    );
  return (
    <div
      className="flex h-[min(27rem,var(--available-height))] w-full flex-col"
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const buttons = results.current?.querySelectorAll<HTMLButtonElement>("[data-bot-result]");
        if (!buttons?.length) return;
        const at = Array.from(buttons).findIndex((btn) => btn === e.target);
        e.preventDefault();
        if (at === 0 && e.key === "ArrowUp") inputRef.current?.focus();
        else
          buttons[
            at < 0
              ? e.key === "ArrowDown"
                ? 0
                : buttons.length - 1
              : (at + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
          ]?.focus();
      }}
    >
      <div className="relative shrink-0 px-1 pt-1">
        <MenuSearchInput
          ref={inputRef}
          aria-label={gt`Search bots`}
          placeholder={gt`Search ${{ count }} bots`}
          value={query}
          onValueChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing)
              results.current?.querySelector<HTMLButtonElement>("[data-bot-result]")?.click();
          }}
        />
        <div className="absolute end-3 top-2.5">
          <PopoverClose aria-label={gt`Close directory`}>
            <Kbd>Esc</Kbd>
          </PopoverClose>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        {!searching ? (
          <div className="w-[36%] shrink-0 overflow-y-auto border-e border-border p-1.5">
            {groups.map(({ name, members }) => (
              <button
                type="button"
                key={name}
                aria-pressed={team?.name === name}
                className={cn(
                  "flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-foreground/5",
                  team?.name === name && "bg-foreground/5 font-medium",
                )}
                onClick={() => setSelected(name)}
              >
                <span className="flex-1 truncate text-start">{name || <T>Other</T>}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{members.length}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div
          ref={results}
          key={searching ? query : team?.name}
          className="min-w-0 flex-1 overflow-y-auto p-2"
        >
          {!team ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              <T>No matching bots</T>
            </div>
          ) : searching ? (
            groups.map((group) => (
              <div key={group.name} className="mb-1">
                <div className="px-2 py-1 text-xs text-muted-foreground">
                  {group.name || <T>Other</T>}
                </div>
                {group.members.map(display)}
              </div>
            ))
          ) : (
            buildBotTree(team.members, (t) => ({ parent: lookup(t)?.parent }))
              .sort((a, b) => Number(!!b.children.length) - Number(!!a.children.length))
              .map(tree)
          )}
        </div>
      </div>
    </div>
  );
}

import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Maximize2Icon, Minimize2Icon, MonitorIcon, XIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { composerDraftHasUserContent, useComposerDraftStore } from "../composerDraftStore";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import { cn } from "../lib/utils";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { ComposerHandleContext } from "../composerHandleContext";
import { useQuietThreadShell, useProject } from "../state/entities";
import { useEnvironment } from "../state/environments";
import { useThreadPopout } from "../threadPopoutStore";
import { PoppedOutThreadState } from "./ThreadPopoutHost";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { Spinner } from "./ui/spinner";

const ChatView = lazy(() => import("./ChatView"));

interface Target {
  readonly thread: ScopedThreadRef;
  readonly reference: string;
}

function removeUnusedReference(target: Target | null) {
  if (!target?.reference) return;
  const drafts = useComposerDraftStore.getState();
  if (drafts.getComposerDraft(target.thread)?.prompt === target.reference) {
    drafts.setPrompt(target.thread, "");
  }
}

export function useInboxWorkspace() {
  const [target, setTarget] = useState<Target | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release the untouched reference in the shared Chat draft when leaving the Inbox route.
  useEffect(() => () => removeUnusedReference(target), [target]);
  const open = (thread: ScopedThreadRef, reference: string) => {
    if (
      target?.reference === reference &&
      scopedThreadKey(thread) === scopedThreadKey(target.thread)
    )
      return;
    removeUnusedReference(target);
    const drafts = useComposerDraftStore.getState();
    const empty = !composerDraftHasUserContent(drafts.getComposerDraft(thread));
    if (empty) drafts.setPrompt(thread, reference);
    setTarget({ thread, reference: empty ? reference : "" });
  };
  const close = () => {
    removeUnusedReference(target);
    setTarget(null);
  };
  return {
    open,
    thread: target?.thread ?? null,
    shelf: target && (
      <InboxWorkspace key={scopedThreadKey(target.thread)} thread={target.thread} close={close} />
    ),
  };
}

function InboxWorkspace({ thread, close }: { thread: ScopedThreadRef; close: () => void }) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const phone = useMediaQuery("(max-width: 767px)");
  const shell = useQuietThreadShell(thread);
  const environment = useEnvironment(thread.environmentId);
  const project = useProject(
    shell?.projectId ? scopeProjectRef(thread.environmentId, shell.projectId) : null,
  );
  const cwd = shell?.worktreePath ?? project?.workspaceRoot;
  const poppedOut = useThreadPopout(thread);
  return (
    <section
      data-testid="fork-inbox-workspace"
      aria-label={gt`Thread workspace`}
      className={
        expanded
          ? "absolute inset-0 z-20 flex flex-col bg-background"
          : "relative z-10 flex h-[56%] shrink-0 flex-col border-t bg-background max-md:absolute max-md:inset-0 max-md:h-auto"
      }
    >
      <div
        className={cn(
          "flex h-9 shrink-0 items-center gap-2 border-b bg-muted/30 px-3 text-xs text-muted-foreground",
          (phone || expanded) && [
            "h-(--workspace-topbar-height) wco:pr-(--workspace-native-controls-inset)",
            COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
          ],
        )}
      >
        <MonitorIcon className="size-3.5 shrink-0" />
        <span className="shrink-0 max-w-[44%] truncate font-medium text-foreground">
          {environment?.label ?? thread.environmentId}
        </span>
        {cwd && (
          <SharedTooltipTrigger
            label={cwd}
            render={<span className="min-w-0 truncate">{cwd}</span>}
          />
        )}
        <div className="ms-auto flex shrink-0 gap-1">
          <Button
            size="icon-xs"
            variant="ghost"
            className="max-md:hidden"
            aria-label={expanded ? gt`Restore workspace` : gt`Expand workspace`}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <Minimize2Icon /> : <Maximize2Icon />}
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={gt`Close workspace`} onClick={close}>
            <XIcon />
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 [contain:layout] [--workspace-controls-top:0px]">
        {poppedOut ? (
          <PoppedOutThreadState threadRef={thread} />
        ) : shell === null ? (
          <p
            role="status"
            className="p-3 text-xs text-muted-foreground"
          >{gt`Thread unavailable`}</p>
        ) : (
          <Suspense fallback={<Spinner className="m-auto" />}>
            <ComposerHandleContext value={null}>
              <ChatView
                routeKind="server"
                environmentId={thread.environmentId}
                threadId={thread.threadId}
                reserveTitleBarControlInset={false}
              />
            </ComposerHandleContext>
          </Suspense>
        )}
      </div>
    </section>
  );
}

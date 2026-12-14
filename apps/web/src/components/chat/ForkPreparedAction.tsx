import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  AuthTerminalReadScope,
  AuthTerminalOperateScope,
  forkPreparedActionData,
  type ForkPreparedAction as Action,
  type OrchestrationV2UserInputQuestion,
  type RuntimeRequestId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { TerminalIcon } from "lucide-react";
import { Atom } from "effect/reactivity";
import { isAtomCommandOutcomeUnknown } from "@t3tools/client-runtime/state/runtime";
import { useContext, useState } from "react";
import { useDeadlinePassed } from "../../hooks/useDeadline";
import { randomUUID } from "../../lib/utils";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironment } from "../../state/environments";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { useKnownTerminalSessions } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";
import { TerminalViewport } from "../ThreadTerminalDrawer";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";

type Target = { threadRef: ScopedThreadRef; requestId: RuntimeRequestId; disabled: boolean };

export function ForkPreparedAction({
  question,
  ...target
}: Target & { question: OrchestrationV2UserInputQuestion }) {
  const { forkPreparedAction: action, forkRevision: revision } = question;
  if (
    !action ||
    !revision ||
    !question.forkTask ||
    !question.forkManualAuth ||
    !target.requestId.startsWith("fork:inbox:")
  )
    return null;
  const key = JSON.stringify([
    target.threadRef.environmentId,
    target.threadRef.threadId,
    target.requestId,
    revision,
    forkPreparedActionData(action),
  ]);
  return <ActionCard key={key} launchKey={key} {...target} action={action} revision={revision} />;
}

type Launch = {
  phase: "idle" | "opening" | "sent" | "unknown" | "failed" | "cancelled" | "closing";
  terminalId?: string;
};

// Keep the same terminal available when switching between thread and global Inbox.
const launches = Atom.family((_key: string) =>
  Atom.make<Launch>({ phase: "idle" }).pipe(Atom.setIdleTTL(30 * 60_000)),
);

function ActionCard({
  launchKey,
  threadRef,
  requestId,
  disabled,
  action,
  revision,
}: Target & { launchKey: string; action: Action; revision: number }) {
  const gt = useGT();
  const { environmentId, threadId } = threadRef;
  const environment = useEnvironment(environmentId);
  const thread = useQuietThreadShell(threadRef);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const canRead = useEnvironmentScope(environmentId, AuthTerminalReadScope);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const canWrite = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const machine = environment?.serverConfig?.environment;
  const supported =
    machine?.environmentId === environmentId &&
    (machine.platform.os === "linux" || machine.platform.os === "darwin");
  const authorized = useAtomValue(terminalEnvironment.write.permissionAtom(environmentId));
  const permitted =
    canRead &&
    canOperate &&
    canWrite &&
    authorized &&
    supported &&
    environment?.connection.phase === "connected";
  const open = useAtomCommand(terminalEnvironment.open);
  const write = useAtomCommand(terminalEnvironment.write);
  const close = useAtomCommand(terminalEnvironment.close);
  const expires = action.expiresAt ? Date.parse(action.expiresAt) : null;
  const expired = useDeadlinePassed(expires);
  const registry = useContext(RegistryContext);
  const launch = launches(launchKey);
  const { phase, terminalId } = useAtomValue(launch);
  const [show, setShow] = useState(false);
  const sessions = useKnownTerminalSessions(threadRef);
  const summary = sessions?.find((s) => s.target.terminalId === terminalId)?.state.summary;
  const ended = summary?.status === "exited" || summary?.status === "error";
  const success = summary?.status === "exited" && summary.exitCode === 0 && !summary.exitSignal;
  const running = (phase === "sent" || phase === "unknown") && !ended;
  const busy = phase === "opening" || phase === "closing";
  const run = async () => {
    if (
      disabled ||
      !permitted ||
      registry.get(launch).phase !== phase ||
      running ||
      busy ||
      (expires !== null && expires <= Date.now())
    )
      return;
    const id = "fork-inbox-" + randomUUID();
    registry.set(launch, { phase: "opening" });
    const target = { threadId, terminalId: id };
    const result = await open({ environmentId, input: { ...target, cwd: action.cwd } });
    if (result._tag === "Success") {
      const pid = result.value.pid;
      if (
        pid &&
        result.value.status === "running" &&
        result.value.supportsConditionalWrites &&
        result.value.cwd === action.cwd &&
        result.value.threadId === threadId &&
        result.value.terminalId === id &&
        registry.get(launch).phase === "opening" &&
        (expires === null || expires > Date.now()) &&
        [AuthTerminalReadScope, AuthTerminalOperateScope, AuthOrchestrationOperateScope].every(
          (scope) => readEnvironmentScope(environmentId, scope),
        )
      ) {
        const sent = await write({
          environmentId,
          input: {
            ...target,
            expectedPid: pid,
            data: forkPreparedActionData(action),
            forkInboxAction: { requestId, revision },
          },
        });
        if (
          (sent._tag === "Success" || isAtomCommandOutcomeUnknown(sent)) &&
          registry.get(launch).phase === "opening"
        ) {
          registry.set(launch, {
            phase: sent._tag === "Success" ? "sent" : "unknown",
            terminalId: id,
          });
          setShow(true);
          return;
        }
      }
      const closed = await close({ environmentId, input: target });
      if (closed._tag === "Failure")
        return registry.set(launch, { phase: "unknown", terminalId: id });
    }
    registry.set(launch, {
      phase: registry.get(launch).phase === "closing" ? "cancelled" : "failed",
    });
  };
  const cancel = async () => {
    registry.set(launch, { phase: "closing", ...(terminalId && { terminalId }) });
    if (!terminalId) return;
    const result = await close({ environmentId, input: { threadId, terminalId } });
    if (result._tag === "Failure") return registry.set(launch, { phase: "unknown", terminalId });
    setShow(false);
    registry.set(launch, { phase: "cancelled" });
  };
  function progress() {
    if (!supported) return gt`Requires macOS or Linux`;
    if (environment?.connection.phase !== "connected") return gt`Disconnected`;
    if (!permitted) return gt`Limited permissions`;
    if (phase === "opening") return gt`Opening terminal…`;
    if (phase === "closing") return gt`Stopping…`;
    if (phase === "cancelled") return gt`Cancelled`;
    if (phase === "failed") return gt`Could not start command`;
    if (phase === "unknown") return gt`Check terminal output`;
    if (running) return gt`Running…`;
    if (success) return action.verify ? gt`Verified` : gt`Completed`;
    return ended ? gt`Command failed` : null;
  }
  const status = progress();
  const stop = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!canWrite || phase === "closing"}
      onClick={cancel}
    >{gt`Cancel`}</Button>
  );
  return (
    <div
      dir="ltr"
      className="mx-3 my-2 max-h-[36dvh] overflow-y-auto rounded-lg border bg-background p-3 text-sm"
    >
      <div className="flex items-center gap-2 font-medium wrap-anywhere">
        <TerminalIcon className="size-4 shrink-0" />
        {environment?.label || environmentId} / {thread?.title || threadId}
      </div>
      <code className="block text-xs text-muted-foreground wrap-anywhere">{action.cwd}</code>
      <pre className="my-2 rounded-md bg-muted px-2 py-1.5 text-xs whitespace-pre-wrap wrap-anywhere">
        {action.command}
      </pre>
      {action.verify && (
        <div className="text-xs text-muted-foreground">
          {gt`Verify on success`}{" "}
          <code className="text-foreground whitespace-pre-wrap wrap-anywhere">{action.verify}</code>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span role="status" className={success ? "text-success" : "text-muted-foreground"}>
          {status}
        </span>
        {expires !== null && !running && !success && (
          <span className="text-muted-foreground">
            {expired ? gt`Expired` : gt`Expires ${{ time: new Date(expires).toLocaleString() }}`}
          </span>
        )}
        <div className="ms-auto flex gap-2">
          {terminalId && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShow(true)}
            >{gt`View terminal`}</Button>
          )}
          {running || busy
            ? stop
            : !success && (
                <Button
                  type="button"
                  size="sm"
                  disabled={disabled || !permitted || expired}
                  onClick={run}
                >
                  {phase === "idle" ? gt`Run in terminal` : gt`Retry`}
                </Button>
              )}
        </div>
      </div>
      {terminalId && (
        <Dialog open={show} onOpenChange={setShow}>
          <DialogPopup className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>
                {environment?.label || environmentId} / {thread?.title || threadId}
              </DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <div className="h-[50dvh]">
                <TerminalViewport
                  threadRef={threadRef}
                  threadId={threadId}
                  terminalId={terminalId}
                  cwd={action.cwd}
                  terminalLabel={gt`Terminal`}
                  advancedTypography={false}
                  onSessionExited={() => {}}
                  autoFocus
                  visible={show}
                  keybindings={keybindings}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-sm">
                {status}
                {(busy || running) && stop}
              </div>
            </DialogPanel>
          </DialogPopup>
        </Dialog>
      )}
    </div>
  );
}

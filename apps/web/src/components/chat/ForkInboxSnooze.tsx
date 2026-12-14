import { timedSnoozePresets } from "@t3tools/client-runtime/state/thread-settled";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ForkBotQuestion,
  type ThreadId,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { AlarmClockOffIcon, ClockIcon } from "lucide-react";
import { useState } from "react";
import { useClientSettings } from "../../hooks/useSettings";
import { refreshForkBotQuestions } from "../../state/forkBots";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets, snoozeWakeLabel } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";

export function ForkQuestionSnooze({
  environmentId,
  threadId,
  request,
  wake,
  compact,
  size,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  request: Pick<ForkBotQuestion, "requestId" | "questions">;
  compact?: boolean;
  size?: "xs" | "sm-touch" | undefined;
  wake?: { now: string; until: string; label?: string | undefined };
}) {
  const messages = useMessages();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const run = useOrchestrationCommand(threadEnvironment.snoozeUserInput);
  const [pending, setPending] = useState(false);
  const question = request.questions[0];
  const revision = question?.forkRevision;
  if (!revision) return null;
  const snooze = async (snoozedUntil: string | null) => {
    setPending(true);
    const result = await run({
      environmentId,
      input: { threadId, requestId: request.requestId, revision, snoozedUntil },
    }).finally(() => setPending(false));
    if (result._tag === "Success") refreshForkBotQuestions(environmentId);
  };
  const disabled = pending || !canOperate;
  if (!wake)
    return (
      <SnoozeMenu
        compact={!!compact}
        size={size}
        environmentId={environmentId}
        disabled={disabled}
        snooze={snooze}
      />
    );
  const when = snoozeWakeLabel(wake.until, { now: wake.now }, messages);
  if (wake.label)
    return (
      <MenuItem disabled={disabled} onClick={() => void snooze(null)}>
        <AlarmClockOffIcon />
        <T>Wake</T>
        <span className="max-w-40 truncate">{wake.label}</span>
        <MenuItemDetail>{when}</MenuItemDetail>
      </MenuItem>
    );
  return (
    <>
      <span className="flex shrink-0 items-center gap-1 tabular-nums">
        <ClockIcon className="size-3" />
        {when}
      </span>
      <Button
        size="xs"
        variant="outline"
        title={question.question + " · " + when}
        disabled={disabled}
        onClick={() => void snooze(null)}
      >
        <AlarmClockOffIcon />
        <T>Wake</T>
      </Button>
    </>
  );
}
export function SnoozeMenu(props: {
  compact?: boolean;
  size?: "xs" | "sm-touch" | undefined;
  environmentId: EnvironmentId;
  disabled: boolean;
  snooze: (until: string | null) => void;
}) {
  const gt = useGT();
  const { environmentId, snooze } = props;
  const [open, setOpen] = useState(false);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const messages = useMessages();
  const presets = open
    ? timedSnoozePresets(
        // oxlint-disable-next-line react/purity -- Presets are resolved only while the menu is open, so each opening reads a fresh time.
        resolveSnoozePresets(new Date(), timestampFormat, environmentId, messages),
      )
    : [];
  const items = (
    <>
      {" "}
      {presets.map((preset) => (
        <MenuItem
          key={preset.id}
          onClick={() => {
            const picked = pickSnoozePreset(presets, preset.id, timestampFormat, environmentId);
            if (picked) snooze(picked.snoozedUntil);
          }}
        >
          {preset.label}
          <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
        </MenuItem>
      ))}
      {presets.length > 0 ? <MenuSeparator /> : null}
      <MenuItem
        onClick={async () => {
          const choice = await requestCustomSnooze();
          if (choice) snooze(choice.snoozedUntil);
        }}
      >
        <T>Custom…</T>
      </MenuItem>
    </>
  );
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <Button
            size={props.compact ? "icon-sm" : (props.size ?? "xs")}
            variant="ghost"
            aria-label={gt`Snooze`}
            title={gt`Snooze`}
            disabled={props.disabled}
          />
        }
      >
        <ClockIcon />
        {!props.compact && <T context="verb">Snooze</T>}
      </MenuTrigger>
      <MenuPopup side="top" align="end">
        {items}
      </MenuPopup>
    </Menu>
  );
}

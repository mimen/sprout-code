import { forkInboxLabel, forkInboxKind } from "@t3tools/client-runtime/state/thread-requests";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { KeyRoundIcon, LogInIcon } from "lucide-react";
import { COMMA_DRAFT_ICON } from "./CommaDraftCard";
import type { ForkCommaDraftPlatform, ScopedThreadRef } from "@t3tools/contracts";
import { ForkInputIcon } from "./ForkInputIcon";
import { ForkRequestIcon } from "./ForkRequestIdentity";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import type { PendingUserInput } from "../../session-logic";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { useRightPanelStore } from "~/rightPanelStore";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useThreadShell } from "../../state/entities";
import { useForkBot } from "../../state/forkBots";
import { ForkBotIcon } from "../Sidebar.forkBots";
import {
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";

export function BotBreadcrumb(props: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const botId = useThreadShell(props.threadRef)?.botId ?? null;
  const bot = useForkBot(props.threadRef.environmentId, botId);
  if (botId === null) return null;
  return (
    <>
      <WorkspaceBreadcrumbItem>
        {bot === null ? (
          <WorkspaceBreadcrumbText>{botId}</WorkspaceBreadcrumbText>
        ) : (
          <button
            type="button"
            aria-label={gt`Open bot file: ${{ bot: bot.name }}`}
            onClick={() => useRightPanelStore.getState().openFile(props.threadRef, bot.path)}
            className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ForkBotIcon bot={bot} />
            <WorkspaceBreadcrumbText>{bot.name}</WorkspaceBreadcrumbText>
          </button>
        )}
      </WorkspaceBreadcrumbItem>
      <WorkspaceBreadcrumbSeparator>
        <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
      </WorkspaceBreadcrumbSeparator>
    </>
  );
}

/**
 * A thread a bot owns names that bot, linked to the bot's own thread. A bot thread is skipped: its
 * owner is only whoever launched it, which the sidebar ignores too.
 */
export function OwnerBotBreadcrumb(props: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const navigate = useNavigate();
  const shell = useThreadShell(props.threadRef);
  const ownerId = shell?.botId ? null : (shell?.ownerBotThreadId ?? null);
  const ownerRef = ownerId === null ? null : scopeThreadRef(props.threadRef.environmentId, ownerId);
  const owner = useThreadShell(ownerRef);
  const bot = useForkBot(props.threadRef.environmentId, owner?.botId ?? null);
  if (ownerRef === null || owner === null) return null;
  const name = bot?.name ?? owner.title;
  return (
    <>
      <WorkspaceBreadcrumbItem>
        <button
          type="button"
          aria-label={gt`Owned by ${{ bot: name }}. Open its thread`}
          onClick={() =>
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(ownerRef),
            })
          }
          className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ForkBotIcon bot={bot} />
          <WorkspaceBreadcrumbText>{name}</WorkspaceBreadcrumbText>
        </button>
      </WorkspaceBreadcrumbItem>
      <WorkspaceBreadcrumbSeparator>
        <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
      </WorkspaceBreadcrumbSeparator>
    </>
  );
}

const requestIcons = { task: TaskCrumbIcon, auth: ManualAuthCrumbIcon, question: ForkInputIcon };

function ManualAuthCrumbIcon() {
  return <ForkRequestIcon kind="auth" />;
}

function TaskCrumbIcon() {
  return <ForkRequestIcon kind="task" />;
}

export function useForkQuestionCrumb(
  request:
    | import("../ForkBotQuestions").ThreadInboxExtra
    | PendingUserInput
    | { readonly label: string }
    | { readonly recipientName: string; readonly platform: ForkCommaDraftPlatform }
    | null,
) {
  const phone = useMediaQuery("(max-width: 767px)");
  const gt = useGT();
  if (request && "kind" in request && request.kind !== "draft") {
    const title =
      request.kind === "item"
        ? request.item.summary
        : (request.wait.description ?? gt`Waiting on a background task`);
    return {
      phone,
      title,
      question: title,
      Icon: request.kind === "wait" ? TaskCrumbIcon : requestIcons[forkInboxKind(request.item)],
    };
  }
  if (request && "recipientName" in request)
    return {
      phone,
      Icon: COMMA_DRAFT_ICON[request.platform],
      title: request.recipientName,
      question: request.recipientName,
    };
  if (request && "label" in request)
    return { phone, Icon: KeyRoundIcon, title: request.label, question: request.label };
  const question = request?.questions[0];
  if (!question || !request) return null;
  return {
    phone,
    Icon: question.forkSignInInstanceId ? LogInIcon : requestIcons[forkInboxKind(request)],
    title: forkInboxLabel(request) ?? question.question,
    question: question.question,
  };
}

export function ForkQuestionCrumb({
  topic,
}: {
  topic: NonNullable<ReturnType<typeof useForkQuestionCrumb>>;
}) {
  return (
    <>
      <WorkspaceBreadcrumbSeparator>
        <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
      </WorkspaceBreadcrumbSeparator>
      <WorkspaceBreadcrumbItem current className="min-w-0 flex-1 gap-1.5">
        <topic.Icon className="size-3.5 shrink-0" aria-hidden />
        <WorkspaceBreadcrumbText dir="auto" aria-live="polite" title={topic.question}>
          {topic.title}
        </WorkspaceBreadcrumbText>
      </WorkspaceBreadcrumbItem>
    </>
  );
}

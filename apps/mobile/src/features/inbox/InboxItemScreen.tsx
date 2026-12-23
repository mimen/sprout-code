import { useAtomValue } from "@effect/atom-react";
import { isPendingUserInputOptionSelected } from "@t3tools/client-runtime/state/pending-user-input";
import { recommendedOption } from "@t3tools/client-runtime/work-log/thread-feed";
import {
  forkBotDraftClarificationMessage,
  forkTaskAnswer,
} from "@t3tools/client-runtime/state/fork-bots";
import type {
  ForkInboxPreparedReply,
  ForkInboxSubject,
} from "@t3tools/client-runtime/state/fork-inbox-actions";
import {
  forkInboxBefore,
  type ForkInboxTalkItem,
} from "@t3tools/client-runtime/state/fork-inbox-exchange";
import { forkInboxNeighbors } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  followForkInboxEntry,
  forkInboxTalkId,
  forkInboxVersionId,
  groupForkInbox,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxClosing,
  type ForkInboxDraftItem,
  type ForkInboxQuestionItem,
  type ForkInboxSecretItem,
  splitForkInboxPicture,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkInboxPullRequestLink } from "@t3tools/client-runtime/state/fork-inbox-pull-request";
import {
  AuthOrchestrationOperateScope,
  type ForkInboxItemResult,
  forkInboxReply,
  type OrchestrationV2ProjectedTurnItem,
  type ProviderUserInputAnswers,
  type ScopedThreadRef,
  withoutForkFacts,
} from "@t3tools/contracts";
import type { StaticScreenProps } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import type { AppBarAction, AppBarMenu, AppBarMenuItem } from "../../components/ui/AppBar.types";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { SymbolView } from "../../components/ui/AppSymbol";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { cn } from "../../lib/cn";
import { filePreviewKey } from "../../lib/filePreviewGallery";
import { Toolbar } from "../../components/ui/Toolbar";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { appAtomRegistry } from "../../state/atom-registry";
import { useProject, useThreadShell } from "../../state/entities";
import {
  inboxActions,
  type InboxBots,
  inboxMessageDraftKey,
  useForkInbox,
  useForkInboxHistory,
  useForkInboxItem,
  useInboxBots,
} from "../../state/fork-inbox-list";
import { useEnvironmentScope } from "../../state/session";
import {
  clearComposerDraft,
  setComposerDraftText,
  useComposerDraft,
} from "../../state/use-composer-drafts";
import { questionPicture, QuestionPicture, useQuestionImages } from "../threads/forkQuestionImages";
import { CommaDraftCard } from "../threads/CommaDraftCard";
import { CustomSnoozeSheet } from "../threads/CustomSnoozeSheet";
import { ForkInboxSignIn } from "../threads/ForkInboxSignIn";
import { ForkPreparedAction } from "../threads/ForkPreparedAction";
import { ForkPriorAnswers } from "../threads/ForkPriorAnswers";
import {
  AnswerButton,
  QUESTION_CARD,
  QuestionBody,
  QuestionMarkdown,
} from "../threads/ForkQuestionCard";
import { SecretRequestCard } from "../threads/SecretRequestCard";
import { InboxFactLine, InboxKindIcon, useInboxKinds } from "./InboxFacts";
import {
  InboxClosedCard,
  InboxDraftQuestion,
  InboxEarlierDrafts,
  InboxEarlierVersions,
  InboxItemError,
  InboxSettledDraftCard,
  InboxUnseenOptions,
} from "./InboxItemParts";
import { inboxGroupingAtom } from "./InboxList";
import { InboxPageFrame } from "./InboxPageFrame";
import {
  InboxPullRequestCard,
  InboxPullRequestMerge,
  useInboxPullRequest,
  useSettleInboxPullRequest,
} from "./InboxPullRequest";
import { InboxReplyBox } from "./InboxReplyBox";
import { InboxNews, InboxTalk, talkAbout, useInboxExchange } from "./InboxTalk";
import { InboxSwipe } from "./InboxSwipe";
import { InboxTaskCard } from "./InboxTaskCard";
import { InboxTintedText, isPlainProse } from "./InboxTint";
import { InboxToast } from "./InboxToast";
import { inboxOutcomesAtom, uploadedFiles, useInboxAnswer } from "./useInboxAnswer";
import { useInboxEntryMenu } from "./useInboxEntryMenu";
import { useInboxNavigation } from "./useInboxNavigation";

export type InboxItemParams = {
  readonly item: string;
  /** It is in the history rather than in the list. */
  readonly past?: boolean;
};

const draftText = (answer: { readonly draft: { readonly customAnswer?: string } | undefined }) =>
  answer.draft?.customAnswer ?? "";

type Go = ReturnType<typeof useInboxNavigation>;

/** What the parts of a page need of the page. */
interface Page {
  readonly go: Go;
  readonly bots: InboxBots;
  readonly nowMs: number;
  readonly onBack: () => void;
  readonly toast: (bottom: number) => ReactNode;
}
interface OpenPage extends Page {
  readonly entry: ForkInboxEntry;
  readonly actions: readonly AppBarAction[];
  readonly menus: readonly AppBarMenu[];
  readonly version: string;
  readonly notice: ReactNode;
  readonly onClosed: () => void;
}

export function InboxItemScreen({ route }: StaticScreenProps<InboxItemParams>) {
  return route.params.past ? (
    <PastItem id={route.params.item} />
  ) : (
    <QueueItem id={route.params.item} />
  );
}

function usePage(nowMs: number): Page {
  const go = useInboxNavigation();
  const bots = useInboxBots();
  return {
    go,
    bots,
    nowMs,
    onBack: () =>
      go.navigation.canGoBack() ? go.navigation.goBack() : go.navigation.navigate("Home"),
    toast: (bottom) => (
      <InboxToast bottom={bottom} onReturned={go.openEntry} onOpenThread={go.openThread} />
    ),
  };
}

function QueueItem({ id }: { readonly id: string }) {
  const gt = useGT();
  const inbox = useForkInbox();
  const page = usePage(inbox.nowMs);
  const grouping = useAtomValue(inboxGroupingAtom);
  const [snoozing, setSnoozing] = useState(false);
  // The entry stays readable once it left the list by someone else's hand.
  const [seen, setSeen] = useState<{
    readonly id: string;
    readonly entry: ForkInboxEntry;
  } | null>(null);
  const [place, setPlace] = useState(0);
  const all = [...inbox.open, ...inbox.bots, ...inbox.snoozed, ...inbox.waiting];
  const known = seen?.id === id ? seen.entry : null;
  const { entry, replaced, remember } = followForkInboxEntry(all, id, known);
  if (remember && remember !== known) setSeen({ id, entry: remember });
  const { data: detail, failed } = useForkInboxItem(entry);
  const { go, bots, nowMs } = page;
  const order = groupForkInbox(inbox.open, grouping, nowMs).flatMap(({ entries }) => entries);
  const at = order.findIndex(
    (other) => entry && forkInboxEntryId(other) === forkInboxEntryId(entry),
  );
  if (at >= 0 && at !== place) setPlace(at);
  const around = entry
    ? forkInboxNeighbors(order, entry, place)
    : { previous: undefined, next: undefined };
  const turnTo = (to: ForkInboxEntry) => {
    Keyboard.dismiss();
    go.openEntry(forkInboxEntryId(to));
  };
  const step = (
    icon: "chevron.up" | "chevron.down",
    accessibilityLabel: string,
    to: ForkInboxEntry | undefined,
  ): AppBarAction => ({
    icon,
    accessibilityLabel,
    disabled: !to,
    separateBackground: false,
    onPress: () => to && turnTo(to),
  });
  /** The next one down opens. After the last one, the list. */
  const onClosed = () => {
    Keyboard.dismiss();
    if (around.next) go.openEntry(forkInboxEntryId(around.next));
    else page.onBack();
  };
  if (!entry)
    return (
      <InboxPageFrame
        bot={gt`Inbox`}
        kind=""
        title=""
        version={id}
        onBack={page.onBack}
        renderFloating={page.toast}
      >
        {inbox.reach.pending ? (
          <AppActivityIndicator className="my-12" colorClassName="accent-icon" />
        ) : (
          <AppText className="px-1 text-foreground-muted">{gt`This is no longer open.`}</AppText>
        )}
      </InboxPageFrame>
    );
  const bot = bots.name(forkInboxBotKey(entry));
  return (
    <InboxSwipe id={id} previous={around.previous} next={around.next} onOpen={turnTo}>
      <WithMenu
        key={forkInboxTalkId(entry)}
        entry={entry}
        page={page}
        onClosed={onClosed}
        onCustomSnooze={() => setSnoozing(true)}
      >
        {(menus, menuVersion) => (
          <>
            <OpenItem
              {...page}
              entry={entry}
              detail={detail}
              failed={failed}
              actions={[
                step("chevron.up", gt`Previous item`, around.previous),
                step("chevron.down", gt`Next item`, around.next),
              ]}
              menus={menus}
              version={JSON.stringify([
                forkInboxVersionId(entry),
                around.previous && forkInboxEntryId(around.previous),
                around.next && forkInboxEntryId(around.next),
                menuVersion,
              ])}
              onClosed={onClosed}
              notice={
                replaced ? (
                  <AppText textRole="footnote" className="px-1 pb-3 text-foreground-muted">
                    {gt`${{ bot }} changed this while it was open. This is the current version.`}
                  </AppText>
                ) : null
              }
            />
            {snoozing ? (
              <CustomSnoozeSheet
                onClose={() => setSnoozing(false)}
                onSnooze={(until) => {
                  void inboxActions.snoozeEntry(entry, until);
                  onClosed();
                }}
              />
            ) : null}
          </>
        )}
      </WithMenu>
    </InboxSwipe>
  );
}

/** The same menu a row has, as the page's bar shows it. */
function WithMenu(props: {
  readonly entry: ForkInboxEntry;
  readonly page: Page;
  readonly onClosed: () => void;
  readonly onCustomSnooze: () => void;
  readonly children: (menus: readonly AppBarMenu[], version: string) => ReactElement;
}) {
  const gt = useGT();
  const { entry, page } = props;
  const menu = useInboxEntryMenu({
    entry,
    bots: page.bots,
    nowMs: page.nowMs,
    onShowInChat: page.go.showInChat,
    onCustomSnooze: props.onCustomSnooze,
    onClosed: props.onClosed,
  });
  const toItem = (action: (typeof menu.actions)[number]): AppBarMenuItem => {
    const shared = {
      id: action.id ?? action.title,
      title: action.title,
      ...(typeof action.image === "string" ? { icon: action.image } : {}),
    };
    return action.subactions?.length
      ? {
          ...shared,
          ...(action.displayInline ? { inline: true } : {}),
          items: action.subactions.map(toItem),
        }
      : {
          ...shared,
          ...(action.subtitle ? { subtitle: action.subtitle } : {}),
          disabled: action.attributes?.disabled === true,
          onPress: () => menu.run(shared.id),
        };
  };
  const items: AppBarMenuItem[] = [
    ...menu.actions.map(toItem),
    ...(menu.dismiss.length ? [{ id: "end", inline: true, items: menu.dismiss.map(toItem) }] : []),
  ];
  return props.children(
    [{ title: gt`More actions`, icon: "ellipsis", separateBackground: true, items }],
    JSON.stringify([menu.canOperate, menu.actions.map(({ id }) => id), menu.snooze.length]),
  );
}

function OpenItem(
  props: OpenPage & { readonly detail: ForkInboxItemResult | null; readonly failed: boolean },
) {
  const { entry, detail } = props;
  const gt = useGT();
  const item = detail?.item;
  const news = entry.talk?.news;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the server that what its bot sent back is on screen, however it got there
  useEffect(() => {
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each time it comes back, not for each new entry object
    if (news) void inboxActions.seen(entry);
  }, [entry.environmentId, entry.threadId, entry.key, news]);
  if (entry.type === "wait") return <OtherItem {...props} item={null} />;
  if (!detail)
    return (
      <Framed {...props}>
        {props.failed ? (
          <AppText className="px-1 text-foreground-muted">{gt`Could not be reached`}</AppText>
        ) : (
          <AppActivityIndicator className="my-12" colorClassName="accent-icon" />
        )}
      </Framed>
    );
  if (item?.type === "user_input_request")
    return item.status === "waiting" ? (
      <QuestionItem key={item.requestId} {...props} detail={detail} item={item} />
    ) : (
      <ClosedQuestion {...props} entry={entry} item={item} />
    );
  if (item?.type === "comma_draft" && item.forkSettledAs)
    return <SettledDraft {...props} item={item} />;
  if (item?.type === "comma_draft" || item?.type === "secret_request")
    return <OtherItem key={item.id} {...props} item={item} />;
  return (
    <Framed {...props}>
      <AppText className="px-1 text-foreground-muted">
        {gt`This is no longer open. ${{ bot: props.bots.name(forkInboxBotKey(entry)) }} changed or closed it.`}
      </AppText>
    </Framed>
  );
}

/** What was said about an item, for the page to put on its reply box. */
function useTalk(
  props: Pick<Page, "bots" | "nowMs"> & {
    readonly entry: ForkInboxEntry | ForkInboxHistoryEntry;
  },
  item: ForkInboxTalkItem | null,
  detail: ForkInboxItemResult | null,
  /** Where the user writes about it, for words that come back to be edited. */
  draftKey: string | null,
) {
  const { entry } = props;
  const [open, setOpen] = useState(false);
  const exchange = useInboxExchange(entry, item);
  const run = detail?.talkRun;
  const shown = exchange.latest.length > 0;
  return {
    open: open && shown,
    working: exchange.workingSince !== null,
    before: item && forkInboxBefore(item),
    onStop: run ? () => void inboxActions.stop(entry, run) : undefined,
    /** The bot has the words now, so the box is empty for the next ones. */
    say: (key: string, words: string, attachments: ForkInboxPreparedReply["attachments"]) => {
      if (!item) return;
      inboxActions.say(entry, item, words, { text: words, attachments });
      clearComposerDraft(key);
    },
    block: shown ? (
      <InboxTalk
        entry={entry}
        item={item}
        exchange={exchange}
        run={run}
        bots={props.bots}
        nowMs={props.nowMs}
        open={open}
        onOpen={setOpen}
        onEdit={(words) => draftKey && setComposerDraftText(draftKey, words)}
      />
    ) : null,
  };
}
type Talk = ReturnType<typeof useTalk>;

/** One box for the life of an item, so half a message survives a rewrite. */
const messageDraftKey = (entry: ForkInboxSubject, about: ForkInboxTalkItem | null) =>
  inboxMessageDraftKey(about ? talkAbout(entry, about) : forkInboxVersionId(entry));

/** The brief, with the words tinted that its bot changed since the user last wrote about it. */
function Brief(props: {
  readonly text: string;
  readonly before: Talk["before"];
  readonly environmentId: ForkInboxEntry["environmentId"];
  readonly threadId: ForkInboxEntry["threadId"];
  readonly workspaceRoot: string | null;
}) {
  const { text, before, ...place } = props;
  return (
    <View className="px-1 pb-3.5">
      {before && isPlainProse(text) ? (
        <InboxTintedText before={before.context} text={text} className="text-base" />
      ) : (
        <QuestionMarkdown value={text} {...place} />
      )}
    </View>
  );
}

/** Whose news it is goes first, then the dates. */
function TalkFacts(props: { readonly before: Talk["before"]; readonly children: ReactNode }) {
  return (
    <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
      {props.before ? <InboxNews news="changed" /> : null}
      {props.children}
    </View>
  );
}

/** The bar over an item, with the status bar. */
const BAR = 103;

/** Whether the choices are still below what is on screen, and the way down to them. */
function useOptionsBelow(enabled: boolean) {
  const ref = useRef<ScrollViewInstance>(null);
  const [top, setTop] = useState<number | null>(null);
  const [below, setBelow] = useState(true);
  const { height } = useWindowDimensions();
  // UIKit starts the page a bar's height above zero. What shows ends above the reply box, and one
  // line of the question is not enough to have seen it.
  const seen = height - 142;
  const atRest = seen - BAR;
  return {
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => setTop(nativeEvent.layout.y),
    scroll: enabled
      ? {
          ref,
          onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
            if (top !== null) setBelow(top > nativeEvent.contentOffset.y + seen);
          },
          below: below && top !== null && top > atRest,
          show: () => {
            if (top !== null) ref.current?.scrollTo({ y: top - BAR - 12, animated: true });
          },
        }
      : undefined,
  };
}

function Framed(
  props: Pick<OpenPage, "entry" | "bots" | "onBack" | "toast" | "version" | "actions" | "menus"> & {
    readonly children: ReactNode;
    readonly pinned?: ReactNode;
    readonly scroll?: ReturnType<typeof useOptionsBelow>["scroll"];
    readonly facts?: ReactNode;
    readonly talk?: Talk | undefined;
    readonly renderReply?: ((onHeight: (height: number) => void) => ReactNode) | undefined;
  },
) {
  const gt = useGT();
  const kinds = useInboxKinds();
  const { scroll } = props;
  return (
    <InboxPageFrame
      {...(scroll ? { scrollRef: scroll.ref, onScroll: scroll.onScroll } : {})}
      pinned={props.pinned}
      talk={props.talk?.block}
      raised={props.talk?.open === true}
      bot={props.bots.name(forkInboxBotKey(props.entry))}
      kind={kinds(props.entry.category).one}
      title={props.entry.title}
      facts={props.facts}
      actions={props.actions}
      menus={props.menus}
      version={props.version}
      onBack={props.onBack}
      renderReply={props.renderReply}
      renderFloating={(bottom) => (
        <>
          {scroll?.below ? (
            <View
              pointerEvents="box-none"
              className="absolute inset-x-0 items-center"
              style={{ bottom }}
            >
              <GlassSurface style={{ borderRadius: 22 }}>
                <Pressable
                  accessibilityRole="button"
                  className="h-11 flex-row items-center gap-2 px-5 active:opacity-60"
                  onPress={scroll.show}
                >
                  <SymbolView
                    name="arrow.down"
                    size={15}
                    weight="medium"
                    tintColorClassName="accent-foreground"
                  />
                  <AppText textRole="footnote" className="font-t3-medium">
                    {gt`Show options`}
                  </AppText>
                </Pressable>
              </GlassSurface>
            </View>
          ) : null}
          {props.toast(bottom)}
        </>
      )}
    >
      {props.children}
    </InboxPageFrame>
  );
}

function useWorkspaceRoot(ref: ScopedThreadRef) {
  const thread = useThreadShell(ref);
  const project = useProject(
    thread ? { environmentId: ref.environmentId, projectId: thread.projectId } : null,
  );
  return { thread, workspaceRoot: thread?.worktreePath ?? project?.workspaceRoot ?? null };
}

/** The reply box where the entry is not itself a question: it writes to the bot about it. */
function MessageReply(props: {
  readonly entry: ForkInboxSubject;
  readonly bot: string;
  readonly onSent?: () => void;
  /** How the message names what it is about. */
  readonly write?: (reply: string) => string;
  /** The item to go back and forth about, where the server keeps that. */
  readonly about?: ForkInboxTalkItem | null;
  readonly talk?: Talk;
  readonly onHeight: (height: number) => void;
}) {
  const { entry, talk } = props;
  const about = props.about ?? null;
  const gt = useGT();
  const thread = useThreadShell(entry);
  const canOperate = useEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope);
  const draftKey = messageDraftKey(entry, about);
  const draft = useComposerDraft(draftKey);
  if (!thread) return null;
  return (
    <InboxReplyBox
      thread={thread}
      bot={props.bot}
      draftKey={draftKey}
      ready={draft.text.trim() !== "" || draft.attachments.length > 0}
      disabled={!canOperate}
      onStop={talk?.onStop}
      onHeightChange={props.onHeight}
      onSend={() => {
        const attachments = uploadedFiles(draftKey, entry.environmentId);
        if (attachments === null)
          return Dialog.alert(
            gt`Attachments are not ready`,
            gt`Wait for uploads to finish, or retry failed uploads.`,
          );
        if (about && talk) return talk.say(draftKey, draft.text, attachments);
        const text = props.write
          ? props.write(draft.text)
          : forkInboxReply(entry.title, draft.text);
        inboxActions.reply(entry, { text, attachments });
        props.onSent?.();
      }}
    />
  );
}

/** A decision, a task or a sign-in: everything answered on a request. */
function QuestionItem(
  props: OpenPage & {
    readonly detail: ForkInboxItemResult;
    readonly item: ForkInboxQuestionItem;
  },
) {
  const { entry, item, detail, bots, nowMs } = props;
  const gt = useGT();
  const { environmentId, threadId } = entry;
  const threadRef = { environmentId, threadId };
  const { thread, workspaceRoot } = useWorkspaceRoot(threadRef);
  const bot = bots.name(forkInboxBotKey(entry));
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const answer = useInboxAnswer({
    item,
    detail,
    threadRef,
    thread,
    createdAt: entry.createdAt,
    canOperate,
  });
  const { request, single, answers, blocked, typed, files, outcomeKey } = answer;
  const talk = useTalk(props, item, detail, answer.draftKey ?? messageDraftKey(entry, item));
  const answerable = answer.answerable && !talk.working;
  /** Typed words go to the bot and leave the item open. A live picker blocks its run, so it needs an answer. */
  const talks = detail.talks === true && item.responseMode === "message" && single !== null;
  const outcome = useAtomValue(inboxOutcomesAtom, (outcomes) => outcomes[outcomeKey] ?? "");
  const facts = item.questions[0]?.forkFacts;
  const ready = answerable && answers !== null && !blocked;
  const send = (values: ProviderUserInputAnswers) => {
    const prepared = answer.prepare(values);
    if (!prepared) return;
    inboxActions.answer(entry, item.requestId, prepared);
    props.onClosed();
  };
  /** A task takes its outcome with whatever closes it. */
  const finish = (done: boolean) => {
    if (!single || !answerable || blocked) return;
    const words = [outcome.trim(), typed].filter(Boolean).join("\n\n");
    send({
      [single.id]: forkTaskAnswer(words || (done ? "" : gt`Handing this back to you.`), done),
    });
  };
  const signIn = single?.forkSignInInstanceId;
  const task = single?.forkTask === true && !signIn;
  const context = single?.forkContext
    ? task
      ? withoutForkFacts(single.forkContext, facts?.facts)
      : single.forkContext
    : (detail.context ?? []).join("\n\n");
  const review = useInboxPullRequest(entry, item);
  useSettleInboxPullRequest({ entry, item, review, onClosed: props.onClosed });
  const landing = review?.target.landing;
  const approve = async (headSha: string) => {
    if (!landing) return false;
    const approved = await inboxActions.approveLanding(entry, item, { ...landing, headSha });
    if (approved) props.onClosed();
    return approved;
  };
  const { text, picture } = review
    ? { text: context, picture: null }
    : splitForkInboxPicture(context + forkInboxPullRequestLink(item));
  const markdown = (value: string) => (
    <QuestionMarkdown
      value={value}
      environmentId={environmentId}
      threadId={threadId}
      workspaceRoot={workspaceRoot}
    />
  );
  const stopped = request.responseCapability === "not_resumable";
  const place = { environmentId, threadId, workspaceRoot };
  const images = useQuestionImages(place);
  const { width } = useWindowDimensions();
  // An option that is one picture shows it as wide as the card, and the pictures open as a set.
  const pictures = new Map(
    (single && !task && !review ? single.options : []).flatMap((option) => {
      const picture = option.preview ? questionPicture(option.preview, place) : null;
      const label = recommendedOption(option).label;
      return picture
        ? [[option.value ?? option.label.trim(), { ...picture, name: label }] as const]
        : [];
    }),
  );
  const openPicture = (value: string) => {
    const picture = pictures.get(value);
    if (!picture) return;
    images.open({
      ...picture,
      gallery: [...pictures.values()],
      forkChoose: (chosen) => {
        const found = [...pictures].find(
          ([, each]) => filePreviewKey(each) === filePreviewKey(chosen),
        );
        const option = found && isPendingUserInputOptionSelected(single!, answer.draft, found[0]);
        if (found && !option) answer.select(single!, found[0]);
      },
    });
  };
  const picked = single?.options.filter((option) =>
    isPendingUserInputOptionSelected(single, answer.draft, option.value ?? option.label.trim()),
  );
  const answerButton = (
    <AnswerButton
      sending={false}
      answered={answers !== null}
      ready={ready}
      onPress={() => answers && send(answers)}
    />
  );
  const cardWidth = Math.min(width, 720) - 32;
  // The choices can start below a tall picture, out of sight.
  const options = useOptionsBelow(picture !== null && single !== null && !task);
  return (
    <Framed
      scroll={options.scroll}
      // The card runs on under the page, and its last row stays in view above the reply box.
      pinned={
        review?.pr ? (
          <InboxPullRequestMerge
            review={review}
            pr={review.pr}
            approve={answerable ? approve : null}
          />
        ) : pictures.size > 0 ? (
          <View className="h-[60px] flex-row items-center gap-3 rounded-b-[20px] border border-border bg-subtle pl-4 pr-2.5">
            <AppText textRole="body" numberOfLines={1} className="min-w-0 flex-1">
              {picked?.map((option) => recommendedOption(option).label).join(", ")}
            </AppText>
            {answerButton}
          </View>
        ) : null
      }
      {...props}
      talk={talk}
      facts={
        <TalkFacts before={talk.before}>
          <InboxFactLine
            due={single?.forkReportDue}
            facts={single ? facts : undefined}
            nowMs={nowMs}
          />
        </TalkFacts>
      }
      renderReply={(onHeight) =>
        answer.draftKey && thread ? (
          <InboxReplyBox
            thread={thread}
            bot={bot}
            draftKey={answer.draftKey}
            ready={(typed !== "" || files > 0) && !blocked}
            disabled={talks ? !canOperate : !answerable}
            onStop={talk.onStop}
            onHeightChange={onHeight}
            onSend={() => {
              if (!talks) return task ? finish(false) : answers && send(answers);
              const attachments = uploadedFiles(answer.draftKey!, environmentId);
              if (attachments) return talk.say(answer.draftKey!, draftText(answer), attachments);
              Dialog.alert(
                gt`Attachments are not ready`,
                gt`Wait for uploads to finish, or retry failed uploads.`,
              );
            }}
          />
        ) : (
          <MessageReply
            entry={entry}
            bot={bot}
            about={talks ? item : null}
            talk={talk}
            onSent={props.onClosed}
            onHeight={onHeight}
          />
        )
      }
    >
      {props.notice}
      {text ? <Brief text={text} before={talk.before} {...place} /> : null}
      {picture ? (
        <View className="mb-3.5 overflow-hidden rounded-2xl">{markdown(picture)}</View>
      ) : null}
      <InboxItemError entry={entry} />
      {review ? (
        <>
          {/* Its bot wrote these without knowing T3 shows the pull request and its Merge. */}
          {single && !review.target.named ? (
            <InboxUnseenOptions bot={bot} options={single.options} />
          ) : null}
          <InboxEarlierVersions item={item} bot={bot} nowMs={nowMs} />
          <InboxPullRequestCard review={review} open={review.pr !== null} />
        </>
      ) : task && single?.forkPreparedAction ? (
        <ForkPreparedAction
          threadRef={threadRef}
          requestId={item.requestId}
          question={single}
          page={{ disabled: !answerable, onDone: () => finish(true) }}
        />
      ) : task && single ? (
        <InboxTaskCard
          question={single}
          outcome={outcome}
          onOutcome={(value) =>
            appAtomRegistry.update(inboxOutcomesAtom, (outcomes) => ({
              ...outcomes,
              [outcomeKey]: value,
            }))
          }
          disabled={!answerable || blocked}
          onDone={() => finish(true)}
          onHandBack={() => finish(false)}
        />
      ) : (
        <View className="gap-3" onLayout={options.onLayout}>
          {request.questions.map((question) => (
            <View
              key={question.id}
              className={cn(QUESTION_CARD, pictures.size > 0 && "rounded-b-none border-b-0 pb-1")}
            >
              <QuestionBody
                question={question}
                draft={answer.drafts[question.id]}
                disabled={!answerable}
                stopped={stopped}
                onSelect={(value) => answer.select(question, value)}
                renderPreview={(preview, value) => {
                  const shown = pictures.get(value);
                  return shown ? (
                    <View className="pb-2">
                      <QuestionPicture
                        picture={shown}
                        width={cardWidth - 34}
                        label={shown.name}
                        onPress={() => openPicture(value)}
                      />
                    </View>
                  ) : (
                    <View className="pb-2 pl-8">{markdown(preview)}</View>
                  );
                }}
              />
              {single === null && question.allowCustomAnswer !== false ? (
                <View className="px-4 pb-3">
                  <AppTextInput
                    accessibilityLabel={gt`Other answer for ${{ header: question.header }}`}
                    placeholder={gt`Write your own answer`}
                    value={answer.drafts[question.id]?.customAnswer ?? ""}
                    editable={answerable}
                    onChangeText={(value) => answer.type(question.id, value)}
                  />
                </View>
              ) : null}
              {signIn ? (
                <View className="px-4 pb-4 pt-2">
                  <ForkInboxSignIn
                    threadRef={threadRef}
                    requestId={item.requestId}
                    questionId={question.id}
                    instanceId={signIn}
                  />
                </View>
              ) : single && pictures.size === 0 ? (
                <View className="mt-2 min-h-[60px] flex-row items-center justify-end border-t border-border bg-subtle px-2.5 py-2">
                  {answerButton}
                </View>
              ) : null}
            </View>
          ))}
          {single === null ? (
            <View className="flex-row justify-end">
              <Button
                size="compact"
                tone="primary"
                label={gt`Submit answers`}
                disabled={!ready}
                onPress={() => answers && send(answers)}
              />
            </View>
          ) : null}
        </View>
      )}
      {(single?.forkRevision ?? 0) > 1 && !review ? (
        <View className="px-1 pt-2">
          <ForkPriorAnswers
            disabled={!answerable}
            environmentId={environmentId}
            threadId={threadId}
            request={request}
          />
        </View>
      ) : null}
      {review ? null : <InboxEarlierVersions item={item} bot={bot} nowMs={nowMs} />}
      {stopped ? (
        <AppText textRole="footnote" className="px-1 pt-3 text-foreground-muted">
          {gt`This question can no longer be answered here. Open the thread.`}
        </AppText>
      ) : null}
      {images.viewer}
    </Framed>
  );
}

const projected = (item: ForkInboxDraftItem | ForkInboxSecretItem) =>
  ({
    item,
    visibility: "local",
    sourceThreadId: item.threadId,
  }) as OrchestrationV2ProjectedTurnItem;

/** A message to send, a secret to enter, or work only the user can finish in the thread. */
function OtherItem(
  props: OpenPage & {
    readonly detail: ForkInboxItemResult | null;
    readonly item: ForkInboxDraftItem | ForkInboxSecretItem | null;
  },
) {
  const { entry, item, bots, nowMs, detail } = props;
  const gt = useGT();
  const { environmentId, threadId } = entry;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const { workspaceRoot } = useWorkspaceRoot({ environmentId, threadId });
  const { colors } = useControlTheme();
  const bot = bots.name(forkInboxBotKey(entry));
  const draft = item?.type === "comma_draft" ? item : null;
  const secret = item?.type === "secret_request" ? item : null;
  const about = detail?.talks === true ? draft : null;
  const talk = useTalk(props, draft, detail, messageDraftKey(entry, about));
  const asks = draft?.draftStatus === "open" && !talk.working ? draft.forkQuestion : undefined;
  const context = asks?.forkContext ?? draft?.forkContext ?? secret?.reason;
  return (
    <Framed
      {...props}
      talk={talk}
      facts={
        <TalkFacts before={talk.before}>
          <InboxFactLine due={entry.due} facts={entry} nowMs={nowMs} />
        </TalkFacts>
      }
      renderReply={(onHeight) => (
        <MessageReply
          entry={entry}
          bot={bot}
          about={about}
          talk={talk}
          onSent={props.onClosed}
          onHeight={onHeight}
          {...(draft
            ? { write: (reply: string) => forkBotDraftClarificationMessage(draft, reply) }
            : {})}
        />
      )}
    >
      {props.notice}
      {context?.trim() ? (
        <Brief
          text={context}
          before={asks ? null : talk.before}
          environmentId={environmentId}
          threadId={threadId}
          workspaceRoot={workspaceRoot}
        />
      ) : null}
      <InboxItemError entry={entry} />
      {draft && asks ? (
        <InboxDraftQuestion
          key={asks.question}
          question={asks}
          disabled={!canOperate}
          onAnswer={(words) =>
            inboxActions.say(entry, draft, words, { text: words, attachments: [] })
          }
        />
      ) : draft ? (
        <CommaDraftCard
          threadId={draft.threadId}
          environmentId={environmentId}
          projectedItem={projected(draft)}
          page={{
            before: talk.before?.text ?? null,
            held: talk.working,
            onSend: (action) => {
              inboxActions.sendDraft(entry, draft, action);
              props.onClosed();
            },
          }}
        />
      ) : secret ? (
        <SecretRequestCard
          threadId={secret.threadId}
          environmentId={environmentId}
          projectedItem={projected(secret)}
          iconColor={colors["--color-icon-subtle"]}
          forkPage={{
            onAnswered: props.onClosed,
            header: (
              <View className="flex-row items-center gap-2">
                <InboxKindIcon category="access" />
                <AppText textRole="body" className="min-w-0 flex-1 font-t3-medium">
                  {secret.label}
                </AppText>
              </View>
            ),
          }}
        />
      ) : (
        <View className={`${QUESTION_CARD} flex-row items-center gap-3 px-4 py-3`}>
          <AppText textRole="body" className="min-w-0 flex-1">
            {gt`This waits for you in the bot's thread.`}
          </AppText>
          <Button
            size="compact"
            tone="primary"
            label={gt`Open thread`}
            onPress={() => props.go.openThread({ environmentId, threadId })}
          />
        </View>
      )}
      {draft ? <InboxEarlierDrafts item={draft} bot={bot} nowMs={nowMs} /> : null}
    </Framed>
  );
}

/** A draft that was settled without sending it. It stays in Comma as it was. */
function SettledDraft(
  props: Omit<OpenPage, "entry" | "notice" | "onClosed" | "actions" | "menus"> &
    Partial<Pick<OpenPage, "actions" | "menus">> & {
      readonly entry: ForkInboxEntry | ForkInboxHistoryEntry;
      readonly item: ForkInboxDraftItem;
    },
) {
  const { entry, item, bots } = props;
  const { environmentId, threadId } = entry;
  const { workspaceRoot } = useWorkspaceRoot({ environmentId, threadId });
  const kinds = useInboxKinds();
  const bot = bots.name(forkInboxBotKey(entry));
  const talk = useTalk(props, item, null, messageDraftKey(entry, item));
  return (
    <InboxPageFrame
      bot={bot}
      kind={kinds(entry.category).one}
      title={entry.title}
      {...(props.actions ? { actions: props.actions } : {})}
      {...(props.menus ? { menus: props.menus } : {})}
      version={props.version}
      onBack={props.onBack}
      talk={talk.block}
      raised={talk.open}
      renderReply={(onHeight) => (
        <MessageReply entry={entry} bot={bot} about={item} talk={talk} onHeight={onHeight} />
      )}
      renderFloating={props.toast}
    >
      {item.forkContext ? (
        <View className="px-1 pb-3.5">
          <QuestionMarkdown
            value={item.forkContext}
            environmentId={environmentId}
            threadId={threadId}
            workspaceRoot={workspaceRoot}
          />
        </View>
      ) : null}
      <InboxSettledDraftCard entry={entry} item={item} />
    </InboxPageFrame>
  );
}

function ClosedQuestion(
  props: Omit<OpenPage, "entry" | "notice" | "onClosed"> & {
    readonly entry: ForkInboxEntry | ForkInboxHistoryEntry;
    readonly item: ForkInboxQuestionItem;
    readonly trailing?: ReactNode;
  },
) {
  const { entry, item, bots, nowMs, go } = props;
  const { environmentId, threadId } = entry;
  const { workspaceRoot } = useWorkspaceRoot({ environmentId, threadId });
  const kinds = useInboxKinds();
  const bot = bots.name(forkInboxBotKey(entry));
  const question = item.questions[0];
  const talked = item.forkTalk ? item : null;
  const talk = useTalk(props, item, null, messageDraftKey(entry, talked));
  const review = useInboxPullRequest(entry, item);
  return (
    <InboxPageFrame
      talk={talk.block}
      raised={talk.open}
      bot={bot}
      kind={kinds(entry.category).one}
      title={entry.title}
      actions={props.actions}
      menus={props.menus}
      trailing={props.trailing}
      version={props.version}
      onBack={props.onBack}
      renderReply={(onHeight) => (
        <MessageReply entry={entry} bot={bot} about={talked} talk={talk} onHeight={onHeight} />
      )}
      renderFloating={props.toast}
      facts={
        item.forkExpired ? (
          <InboxFactLine
            due={question?.forkReportDue}
            facts={question?.forkFacts}
            nowMs={nowMs}
            expired
          />
        ) : null
      }
    >
      {question?.forkContext ? (
        <View className="px-1 pb-3.5">
          <QuestionMarkdown
            value={question.forkContext}
            environmentId={environmentId}
            threadId={threadId}
            workspaceRoot={workspaceRoot}
          />
        </View>
      ) : null}
      <InboxClosedCard
        entry={entry}
        item={item}
        bot={bot}
        nowMs={nowMs}
        onShowInChat={(itemId) => go.showInChat({ ...entry, startedThreadId: undefined }, itemId)}
      />
      {review ? (
        <View className="pt-3.5">
          <InboxPullRequestCard review={review} open={false} />
        </View>
      ) : null}
    </InboxPageFrame>
  );
}

/** An entry from the history, which can be taken back. */
function PastItem({ id }: { readonly id: string }) {
  const gt = useGT();
  const m = useMessages();
  const { nowMs } = useForkInbox();
  const page = usePage(nowMs);
  const { rows, pending } = useForkInboxHistory();
  const [undoing, setUndoing] = useState(false);
  const entry = rows.find((row) => forkInboxEntryId(row) === id) ?? null;
  const { data: detail } = useForkInboxItem(entry);
  const canOperate = useEnvironmentScope(
    entry?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const kinds = useInboxKinds();
  const item = detail?.item;
  const bot = entry ? page.bots.name(forkInboxBotKey(entry)) : gt`History`;
  if (entry && item?.type === "user_input_request") {
    const { canTakeBack } = forkInboxClosing(item, { bot, fromHistory: true, m });
    const undo = () => {
      setUndoing(true);
      void inboxActions.takeBackAnswer(entry, item).finally(() => setUndoing(false));
    };
    return (
      <ClosedQuestion
        {...page}
        entry={entry}
        item={item}
        menus={[]}
        // A word says what this does where an arrow alone would not.
        {...(canTakeBack && Platform.OS === "ios"
          ? {
              actions: [],
              trailing: (
                <Toolbar.Button
                  label={gt`Undo`}
                  accessibilityLabel={gt`Undo`}
                  disabled={!canOperate || undoing}
                  separateBackground
                  onPress={undo}
                />
              ),
            }
          : {
              actions: canTakeBack
                ? [
                    {
                      icon: "arrow.uturn.backward",
                      accessibilityLabel: gt`Undo`,
                      disabled: !canOperate || undoing,
                      onPress: undo,
                    },
                  ]
                : [],
            })}
        version={JSON.stringify([id, canTakeBack, canOperate, undoing])}
      />
    );
  }
  if (entry && item?.type === "comma_draft" && item.forkSettledAs)
    return <SettledDraft {...page} entry={entry} item={item} version={id} />;
  return (
    <InboxPageFrame
      bot={bot}
      kind={entry ? kinds(entry.category).one : ""}
      title={entry?.title ?? ""}
      version={id}
      onBack={page.onBack}
      renderFloating={page.toast}
      renderReply={
        entry
          ? (onHeight) => <MessageReply entry={entry} bot={bot} onHeight={onHeight} />
          : undefined
      }
    >
      {entry && item?.type === "comma_draft" ? (
        <CommaDraftCard
          threadId={item.threadId}
          environmentId={entry.environmentId}
          projectedItem={projected(item)}
        />
      ) : pending || (entry && !detail) ? (
        <AppActivityIndicator className="my-12" colorClassName="accent-icon" />
      ) : null}
    </InboxPageFrame>
  );
}

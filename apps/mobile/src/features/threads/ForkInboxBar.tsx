import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { Keyboard, Pressable, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import type { useForkReviewCursor } from "../../state/use-fork-review-cursor";
import type { Task } from "./ForkThreadTasks";
import { ForkSnoozedMenu, forkInboxCopyId } from "./ForkQuestionLater";

export interface ForkInboxBarProps extends ReturnType<typeof useForkReviewCursor> {
  readonly backToChat?: (() => void) | undefined;
  readonly task?: Task | undefined;
  readonly responding?: boolean;
  readonly card?: OrchestrationV2ProjectedTurnItem | undefined;
  readonly wakeActions: readonly {
    readonly id: string;
    readonly title: string;
    readonly disabled?: boolean;
    readonly wake: () => void;
  }[];
  readonly onLater?: ((until: string) => void) | undefined;
}

export function ForkQuestionPager({
  count,
  index,
  move,
}: {
  readonly count: number;
  readonly index: number;
  readonly move: (step: number) => void;
}) {
  const gt = useGT();
  if (count < 2) return null;
  const step = (direction: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction === 1 ? gt`Next question` : gt`Previous question`}
      className="size-9 items-center justify-center active:opacity-60"
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={() => move(direction)}
    >
      <SymbolView
        name={direction === 1 ? "chevron.right" : "chevron.left"}
        size={14}
        weight="semibold"
        tintColorClassName="accent-icon-muted"
      />
    </Pressable>
  );
  return (
    <View className="flex-row items-center">
      {step(-1)}
      <AppText
        textRole="footnote"
        className="font-t3-medium tabular-nums text-foreground-secondary"
      >
        {String(index + 1) + " / " + String(count)}
      </AppText>
      {step(1)}
    </View>
  );
}

function Mode({ bar }: { readonly bar: ForkInboxBarProps }) {
  const gt = useGT();
  const current = bar.choices[bar.index];
  const label = gt`Inbox` + " (" + bar.choices.length + ")";
  const control = (
    <SegmentedControl
      size="compact"
      options={[
        { value: "chat", label: gt`Chat` },
        { value: "inbox", label },
      ]}
      selected={!current || bar.selected === null ? "chat" : "inbox"}
      onSelect={(value) => {
        if (value === "chat") bar.backToChat?.();
        else if (current && bar.selected === null) {
          Keyboard.dismiss();
          bar.select(current.requestId);
        }
      }}
    />
  );
  return (
    <View className="min-w-0 max-w-56 flex-1">
      {current ? (
        control
      ) : (
        <View
          pointerEvents="none"
          accessible
          accessibilityState={{ disabled: true }}
          accessibilityLabel={[gt`Chat`, label].join(", ")}
        >
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="opacity-60"
          >
            {control}
          </View>
        </View>
      )}
    </View>
  );
}

export function ForkInboxBar(props: ForkInboxBarProps) {
  return (
    <View className="flex-row items-center justify-center gap-1 px-4 py-1">
      <Mode bar={props} />
      <ForkSnoozedMenu wakeActions={props.wakeActions} />
    </View>
  );
}

export function ForkReviewHeader({ bar }: { readonly bar: ForkInboxBarProps }) {
  if (!bar.backToChat && bar.choices.length < 2 && !bar.wakeActions.length) return null;
  return (
    <View className="flex-row items-center justify-between gap-1">
      {bar.backToChat && <Mode bar={bar} />}
      <ForkQuestionPager count={bar.choices.length} index={bar.index} move={bar.move} />
      <ForkSnoozedMenu
        wakeActions={bar.wakeActions}
        copyId={bar.backToChat ? forkInboxCopyId(bar) : undefined}
      />
    </View>
  );
}

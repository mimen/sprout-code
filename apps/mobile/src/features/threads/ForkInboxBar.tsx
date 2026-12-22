import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import type { ForkInboxBarProps } from "./forkInboxTypes";
import { ForkSnoozedMenu } from "./ForkQuestionLater";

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
      className="size-[44px] items-center justify-center active:opacity-60"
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

export function ForkReviewHeader({ bar }: { readonly bar: ForkInboxBarProps }) {
  if (bar.choices.length < 2 && !bar.wakeActions.length) return null;
  return (
    <View className="flex-row items-center justify-between gap-1">
      <ForkQuestionPager count={bar.choices.length} index={bar.index} move={bar.move} />
      <ForkSnoozedMenu wakeActions={bar.wakeActions} />
    </View>
  );
}

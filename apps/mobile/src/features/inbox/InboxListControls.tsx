import type { ForkInboxGrouping } from "@t3tools/client-runtime/state/fork-inbox-list";
import { GlassView } from "expo-glass-effect";
import { useGT } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { withUniwind } from "uniwind";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { cn } from "../../lib/cn";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../native/native-glass";

// oxlint-disable-next-line t3code/no-mobile-pull-request-glyph-literals -- layers here are the groups of a list
const GROUP_ICON = "square.3.layers.3d";
const PILL = "h-8 flex-row items-center gap-1.5 rounded-full px-3";
const Glass = withUniwind(GlassView, { style: { fromClassName: "className" } });

function Pill(props: { readonly selected?: boolean; readonly children: ReactNode }) {
  const { colorScheme } = useControlTheme();
  if (props.selected || !NATIVE_LIQUID_GLASS_SUPPORTED)
    return (
      <View className={cn(PILL, props.selected ? "bg-foreground/10" : "bg-subtle")}>
        {props.children}
      </View>
    );
  return (
    <Glass isInteractive colorScheme={colorScheme} className={PILL}>
      {props.children}
    </Glass>
  );
}

const label = (selected: boolean) =>
  cn("font-t3-medium", selected ? "text-foreground" : "text-foreground-muted");

/** All or only the quick ones, and what the list is grouped by. */
export function InboxListControls(props: {
  readonly total: number;
  readonly quick: number;
  readonly quickOnly: boolean;
  readonly onQuickOnly: (quick: boolean) => void;
  readonly grouping: ForkInboxGrouping;
  readonly onGrouping: (grouping: ForkInboxGrouping) => void;
}) {
  const gt = useGT();
  const { quickOnly } = props;
  const groupings = [
    ["priority", gt`Priority`],
    ["kind", gt`Kind`],
    ["bot", gt`Bot`],
  ] as const;
  const count = (value: number) => (
    <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
      {String(value)}
    </AppText>
  );
  return (
    <View className="flex-row items-center gap-2 px-4 pb-2 pt-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: !quickOnly }}
        hitSlop={6}
        onPress={() => props.onQuickOnly(false)}
      >
        <Pill selected={!quickOnly}>
          <AppText textRole="footnote" className={label(!quickOnly)}>
            {gt({ context: "every inbox item" })`All`}
          </AppText>
          {count(props.total)}
        </Pill>
      </Pressable>
      {props.quick > 0 || quickOnly ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: quickOnly }}
          hitSlop={6}
          onPress={() => props.onQuickOnly(true)}
        >
          <Pill selected={quickOnly}>
            <SymbolView
              name="bolt.fill"
              size={12}
              tintColorClassName={quickOnly ? "accent-foreground" : "accent-foreground-muted"}
            />
            <AppText textRole="footnote" className={label(quickOnly)}>
              {gt`Quick`}
            </AppText>
            {count(props.quick)}
          </Pill>
        </Pressable>
      ) : null}
      <View className="flex-1" />
      <Menu
        title={gt`Group by`}
        actions={groupings.map(([id, title]) => ({
          id,
          title,
          state: id === props.grouping ? ("on" as const) : ("off" as const),
        }))}
        onPressAction={({ nativeEvent }) => {
          const picked = groupings.find(([id]) => id === nativeEvent.event);
          if (picked) props.onGrouping(picked[0]);
        }}
      >
        <Pressable accessibilityRole="button" accessibilityLabel={gt`Group by`} hitSlop={6}>
          <Pill>
            <SymbolView
              name={GROUP_ICON}
              size={16}
              weight="medium"
              tintColorClassName="accent-foreground-muted"
            />
            <AppText textRole="footnote" className={label(false)}>
              {groupings.find(([id]) => id === props.grouping)![1]}
            </AppText>
            <SymbolView
              name="chevron.down"
              size={9}
              weight="semibold"
              tintColorClassName="accent-foreground-muted"
            />
          </Pill>
        </Pressable>
      </Menu>
    </View>
  );
}

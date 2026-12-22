import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import { CustomSnoozeSheet } from "./CustomSnoozeSheet";
import type { ForkInboxBarProps } from "./forkInboxTypes";

export function forkInboxCopyId(bar: ForkInboxBarProps) {
  if (bar.card) return bar.card.item.id;
  if (bar.task) return "item" in bar.task ? bar.task.item.id : bar.task.taskId;
  return bar.selected ?? undefined;
}

export function ForkSnoozedMenu({
  wakeActions,
  copyId,
}: Pick<ForkInboxBarProps, "wakeActions"> & { copyId?: string | undefined }) {
  const gt = useGT();
  if (!wakeActions.length && !copyId) return null;
  const copyAction = "copy:" + copyId;
  return (
    <Menu
      accessible
      accessibilityRole="button"
      accessibilityLabel={gt`More actions`}
      actions={[
        ...(copyId ? [{ id: copyAction, title: gt`Copy ID` }] : []),
        ...wakeActions.map(({ id, title, disabled }) => ({
          id: "wake:" + id,
          title: gt`Unsnooze` + " " + title,
          attributes: { disabled: !!disabled },
        })),
      ]}
      onPressAction={({ nativeEvent: { event } }) => {
        if (copyId && event === copyAction) return copyTextWithHaptic(copyId);
        const action = wakeActions.find((a) => "wake:" + a.id === event);
        if (action && !action.disabled) action.wake();
      }}
    >
      <View className="size-[44px] items-center justify-center">
        <SymbolView
          name="ellipsis"
          size={18}
          weight="semibold"
          tintColorClassName="accent-icon-muted"
        />
      </View>
    </Menu>
  );
}

export function ForkRequestActions({
  onLater,
  onDismiss,
  disabled,
}: {
  readonly onLater: (until: string) => void;
  readonly onDismiss?: (() => Promise<unknown>) | undefined;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const action = (icon: "clock" | "slash.circle", label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      className="size-[44px] items-center justify-center active:opacity-60"
      disabled={disabled}
      onPress={onPress}
    >
      <SymbolView
        name={icon}
        size={17}
        weight="medium"
        tintColorClassName={disabled ? "accent-icon-subtle" : "accent-icon-muted"}
      />
    </Pressable>
  );
  return (
    <View className="flex-row items-center">
      {action("clock", gt`Snooze`, () => setOpen(true))}
      {onDismiss && action("slash.circle", gt`Dismiss without answering`, () => void onDismiss())}
      {open && !disabled && <CustomSnoozeSheet onClose={() => setOpen(false)} onSnooze={onLater} />}
    </View>
  );
}

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Chip } from "../../components/ui/Chip";
import { Menu } from "../../components/ui/Menu";
import { Sheet } from "../../components/ui/Sheet";
import { useControlTheme } from "../../components/ui/useControlTheme";
import type { ForkQuestions } from "../../state/use-fork-questions";
import { ForkThreadTaskCards } from "../home/ForkWaitingCards";

const TASKS = "tasks";

/** What waits on this thread without a place in its conversation, and what is snoozed. */
export function ForkThreadInbox({
  questions,
  thread,
}: {
  readonly questions: ForkQuestions;
  readonly thread: EnvironmentThreadShell;
}) {
  const gt = useGT();
  const { colorScheme } = useControlTheme();
  const [open, setOpen] = useState(false);
  const { taskCount, wakeActions } = questions;
  if (taskCount === 0 && wakeActions.length === 0) return null;
  const label =
    taskCount > 0
      ? gt`Tasks` + " · " + taskCount
      : gt({ context: "thread list section" })`Snoozed` + " · " + wakeActions.length;
  return (
    <View className="flex-row justify-center py-1">
      <Menu
        accessible
        accessibilityRole="button"
        accessibilityLabel={gt`Inbox` + ", " + label}
        actions={[
          ...(taskCount > 0
            ? [{ id: TASKS, title: gt`Tasks` + " · " + taskCount, image: "checkmark.square" }]
            : []),
          ...wakeActions.map(({ id, title, disabled }) => ({
            id: "wake:" + id,
            title: gt`Unsnooze` + " " + title,
            image: "clock",
            attributes: { disabled: !!disabled },
          })),
        ]}
        onPressAction={({ nativeEvent: { event } }) => {
          if (event === TASKS) return setOpen(true);
          const action = wakeActions.find(({ id }) => "wake:" + id === event);
          if (action && !action.disabled) action.wake();
        }}
      >
        <View className="min-h-[44px] justify-center">
          <Chip
            glass
            colorScheme={colorScheme}
            icon="tray"
            label={label}
            trailingIcon="chevron.up"
          />
        </View>
      </Menu>
      {open && taskCount > 0 ? (
        <Sheet title={gt`Tasks`} onClose={() => setOpen(false)}>
          <ForkThreadTaskCards thread={thread} />
        </Sheet>
      ) : null}
    </View>
  );
}

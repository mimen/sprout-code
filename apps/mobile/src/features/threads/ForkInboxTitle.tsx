import { forkInboxKind } from "@t3tools/client-runtime/state/thread-requests";
import { Platform, View } from "react-native";
import IconKey from "@tabler/icons-react-native/IconKey";
import IconSquareCheck from "@tabler/icons-react-native/IconSquareCheck";
import type { ForkCommaDraftPlatform } from "@t3tools/contracts";
import { withUniwind } from "uniwind";
import { CommaServiceIcon } from "./CommaDraftCard";
import type { ForkInboxBarProps } from "./ForkInboxBar";
import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../components/ui/menuActionItems";

export type ForkInboxIcon = ForkCommaDraftPlatform | "credential" | "task" | "question";

export function forkInboxIcon(bar: ForkInboxBarProps): ForkInboxIcon {
  const item = bar.card?.item;
  if (item?.type === "comma_draft") return item.platform;
  if (item?.type === "secret_request") return "credential";
  if (bar.task && !("item" in bar.task)) return "task";
  const request = bar.task?.item ?? bar.choices[bar.index];
  if (!request) return "question";
  const kind = forkInboxKind(request);
  return kind === "auth" ? "credential" : kind;
}

const Task = withUniwind(IconSquareCheck);
const Key = withUniwind(IconKey);

export function RequestIcon({ icon }: { icon: ForkInboxIcon }) {
  if (icon === "credential")
    return <Key size={16} colorClassName="accent-adaptive-amber-700-300" />;
  if (icon === "task") return <Task size={16} colorClassName="accent-adaptive-rose-600-400" />;
  if (icon !== "question") return <CommaServiceIcon platform={icon} size={15} />;
  return (
    <SymbolView
      name="questionmark.bubble"
      size={15}
      weight="medium"
      tintColorClassName="accent-adaptive-sky-600-400"
    />
  );
}

export function ForkInboxTitle({
  title,
  icon = "question",
  topic,
  subtitle,
  accent,
  items,
  width,
}: {
  readonly title: string;
  readonly icon?: ForkInboxIcon | undefined;
  readonly topic: string;
  readonly subtitle: string;
  readonly accent: boolean;
  readonly items: readonly AppBarMenuItem[];
  readonly width: number;
}) {
  const label = [title, topic, subtitle].filter(Boolean).join(", ");
  const content = (
    <View
      accessible={!items.length}
      accessibilityLabel={label}
      style={{ maxWidth: width }}
      className={Platform.OS === "ios" ? "items-center" : "items-start"}
    >
      <View className="flex-row items-center gap-1">
        <AppText
          textRole="body"
          className="max-w-[45%] shrink font-t3-medium text-header-foreground"
          numberOfLines={1}
        >
          {title}
        </AppText>
        <AppText textRole="body" className="text-foreground-muted">
          /
        </AppText>
        <RequestIcon icon={icon} />
        <AppText
          textRole="body"
          className="shrink font-t3-medium text-header-foreground"
          numberOfLines={1}
        >
          {topic}
        </AppText>
        {!!items.length && (
          <SymbolView name="chevron.down" size={11} tintColorClassName="accent-icon-muted" />
        )}
      </View>
      {!!subtitle && (
        <AppText
          textRole="caption"
          className={accent ? "text-primary-text" : "text-foreground-muted"}
          numberOfLines={1}
        >
          {subtitle}
        </AppText>
      )}
    </View>
  );
  return items.length ? (
    <Menu
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      actions={menuActionsFromAppBarItems(items)}
      onPressAction={({ nativeEvent }) => {
        const action = findAppBarMenuItem(items, nativeEvent.event);
        if (action && !action.disabled) action.onPress();
      }}
    >
      {content}
    </Menu>
  ) : (
    content
  );
}

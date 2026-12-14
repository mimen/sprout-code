import { Platform, View } from "react-native";
import IconKey from "@tabler/icons-react-native/IconKey";
import IconLogin from "@tabler/icons-react-native/IconLogin";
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

export type ForkInboxIcon = ForkCommaDraftPlatform | "credential" | "sign-in" | "question";

export function forkInboxIcon(bar: ForkInboxBarProps): ForkInboxIcon {
  const item = bar.card?.item;
  if (item?.type === "comma_draft") return item.platform;
  if (item?.type === "secret_request") return "credential";
  return bar.choices[bar.index]?.questions[0]?.forkSignInInstanceId ? "sign-in" : "question";
}

const Login = withUniwind(IconLogin);
const Key = withUniwind(IconKey);

function RequestIcon({ icon }: { icon: ForkInboxIcon }) {
  if (icon === "credential" || icon === "sign-in") {
    const Icon = icon === "credential" ? Key : Login;
    return <Icon size={16} colorClassName="accent-adaptive-indigo-600-300" />;
  }
  if (icon !== "question") return <CommaServiceIcon platform={icon} size={15} />;
  return (
    <SymbolView
      name="questionmark.bubble"
      size={15}
      weight="medium"
      tintColorClassName="accent-adaptive-indigo-600-300"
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
          className="shrink font-t3-medium text-adaptive-indigo-600-300"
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

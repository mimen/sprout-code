import { Platform, View } from "react-native";
import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import {
  findAppBarMenuItem,
  menuActionsFromAppBarItems,
} from "../../components/ui/menuActionItems";

export function ForkInboxTitle({
  title,
  topic,
  subtitle,
  accent,
  items,
  width,
}: {
  readonly title: string;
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
        <SymbolView
          name="questionmark.bubble"
          size={15}
          weight="medium"
          tintColorClassName="accent-adaptive-indigo-600-300"
        />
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

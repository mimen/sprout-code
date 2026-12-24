import type { ExpoConfig } from "expo/config";

import { brandText } from "../../scripts/fork/brand.cjs";

/**
 * fork: mobile-channel. The fork's own iOS app, installed beside the App Store one: its own
 * bundle id on team 458KZD965T, and its own Expo project (owner, slug, updates) so EAS builds
 * and over-the-air updates never touch upstream's. See mimen/sproutcode issue #4.
 */
export const FORK_MOBILE = {
  appName: "SproutCode",
  scheme: "t3code-fork",
  bundleIdentifier: "com.mimen.t3code",
  appleTeamId: "458KZD965T",
  expoOwner: "mimen1994",
  expoSlug: "t3code-fork",
  expoProjectId: "91658657-4d6c-4460-829b-200cb16bce89",
} as const;

// fork: branding. Dev and preview installs use the same art and keep their stage labels.
export const SPROUT_ASSETS = {
  appIcon: "../../assets/sprout/icon-square.png",
  iosIcon: "../../assets/sprout/app-icon.icon",
  androidAdaptiveForeground: "../../assets/sprout/android-foreground.png",
  androidAdaptiveBackgroundColor: "#221C37",
  androidAdaptiveBackgroundImage: undefined,
  androidMonochromeIcon: "../../assets/sprout/android-foreground.png",
  androidNotificationIcon: "../../assets/sprout/android-notification.png",
  androidNotificationColor: "#221C37",
} as const;

const sproutText = (text: string) =>
  brandText(text.replace("connect to T3 Code servers", "connect to servers")).replace(
    "./assets/splash/welcome-",
    "./assets/sprout/splash-",
  );

/** fork: branding. The app's names, permission prompts and splash, so upstream's config keeps its own. */
function withSproutBrand<T>(value: T): T {
  if (typeof value === "string") return sproutText(value) as T;
  if (Array.isArray(value)) return value.map(withSproutBrand) as T;
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, withSproutBrand(entry)]),
  ) as T;
}

/** The finished config. The fork's own channel has its own Expo project, updates and Apple team. */
export function withForkApp(config: ExpoConfig, isForkChannel: boolean): ExpoConfig {
  const app = withSproutBrand(config);
  if (!isForkChannel) return app;
  const { appleTeamId, expoOwner, expoProjectId, expoSlug } = FORK_MOBILE;
  return {
    ...app,
    slug: expoSlug,
    owner: expoOwner,
    updates: { ...app.updates, url: `https://u.expo.dev/${expoProjectId}` },
    ios: { ...app.ios, appleTeamId },
    extra: { ...app.extra, eas: { ...app.extra?.eas, projectId: expoProjectId } },
  };
}

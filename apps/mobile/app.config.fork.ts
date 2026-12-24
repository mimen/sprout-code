/**
 * fork: mobile-channel. The fork's own iOS app, installed beside the App Store one: its own
 * bundle id on team 458KZD965T, and its own Expo project (owner, slug, updates) so EAS builds
 * and over-the-air updates never touch upstream's. See mimen/sprout-code issue #4.
 */
export const FORK_MOBILE = {
  appName: "Sprout Code",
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

import { forkInboxKind } from "@t3tools/client-runtime/state/thread-requests";
import IconKey from "@tabler/icons-react-native/IconKey";
import IconSquareCheck from "@tabler/icons-react-native/IconSquareCheck";
import type { ForkCommaDraftPlatform } from "@t3tools/contracts";
import { withUniwind } from "uniwind";
import { CommaServiceIcon } from "./CommaDraftCard";
import type { ForkInboxBarProps } from "./forkInboxTypes";
import { SymbolView } from "../../components/ui/AppSymbol";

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

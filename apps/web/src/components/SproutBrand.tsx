import logoDark from "../../../../assets/sprout/logo-dark.svg";
import logoLight from "../../../../assets/sprout/logo-light.svg";
import icon from "../../../../assets/sprout/icon.svg";

import { FORK_IDENTITY } from "../../../../scripts/lib/fork-identity";
import { cn } from "../lib/utils";

export function SproutBrand({
  onBackdrop = false,
  className,
}: {
  onBackdrop?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-flex aspect-[1014/188] h-5 shrink-0", className)}
      role="img"
      aria-label={FORK_IDENTITY.productName}
    >
      {onBackdrop ? null : <img className="size-full dark:hidden" src={logoLight} alt="" />}
      <img className={cn("size-full", !onBackdrop && "light:hidden")} src={logoDark} alt="" />
    </span>
  );
}

export function SproutIcon({ className }: { className: string }) {
  return <img className={className} src={icon} alt="" />;
}

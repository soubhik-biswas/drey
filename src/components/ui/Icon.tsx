import { cn } from "./cn";
import { ICON_FILL } from "./icon-fills";
import type { IconName } from "./icon-names";

export type { IconName } from "./icon-names";
export { iconNames } from "./icon-names";

export type IconProps = {
  name: IconName;
  size?: number;
  className?: string;
  label?: string;
  duo?: boolean;
};

export function Icon({ name, size = 18, className, label, duo }: IconProps) {
  const fill = duo ? ICON_FILL[name] : undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cn("shrink-0", className)}
      focusable="false"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {fill && <path d={fill} fill="currentColor" fillOpacity={0.18} />}
      <use href={`/icons.svg#i-${name}`} />
    </svg>
  );
}

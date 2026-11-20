import { cn } from "./cn";
import type { IconName } from "./icon-names";

export type { IconName } from "./icon-names";
export { iconNames } from "./icon-names";

export type IconProps = {
  name: IconName;
  size?: number;
  className?: string;
  label?: string;
};

export function Icon({ name, size = 18, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cn("shrink-0", className)}
      focusable="false"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <use href={`/icons.svg#i-${name}`} />
    </svg>
  );
}

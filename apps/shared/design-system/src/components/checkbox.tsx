import type { InputHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { cx } from "./utils";
import { Label } from "./ui/label";

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { /** Text, or text with an inline link (issue #180: the Terms of Service link in the payment tick). */ label: ReactNode; description?: string; compact?: boolean; wrapperClassName?: string };

/** Rounded checkbox with an optional supporting description. */
export function Checkbox({ label, description, compact = false, wrapperClassName, className, id, ...props }: CheckboxProps) {
  const generated = useId(), inputId = id || "checkbox-" + generated.replaceAll(":", "");
  const labelId = inputId + "-label", descriptionId = inputId + "-description";
  return (
    <Label className={cx("fxp-checkbox", compact && "fxp-checkbox--compact", wrapperClassName)} htmlFor={inputId}>
      <input {...props} className={className} type="checkbox" id={inputId} aria-labelledby={labelId} aria-describedby={description ? descriptionId : undefined} />
      <span className="fxp-checkbox__copy">
        <span id={labelId} className="fxp-checkbox__label">{label}</span>
        {description && <span id={descriptionId} className="fxp-checkbox__description">{description}</span>}
      </span>
    </Label>
  );
}

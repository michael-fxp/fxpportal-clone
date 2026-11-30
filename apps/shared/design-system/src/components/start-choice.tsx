import { Icon, type IconName } from "./icons";
import { cx } from "./utils";

export type StartChoiceOption = { value: string; title: string; description?: string; icon?: IconName; disabled?: boolean };

/**
 * Two or more ways to start a task, as large buttons side by side (stacked below 760px), for example "Upload my CV" or "Start blank" (issue #235). Each button acts at once:
 * nothing stays selected, so use `ChoiceGroup` for a form value. `label` names the group for screen readers; put any notice about the choice under the group.
 */
export function StartChoice({ label, options, onChoose, className }: { label: string; options: readonly StartChoiceOption[]; onChoose: (value: string) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cx("ds-start-choice", className)}>
      {options.map(option => (
        <button key={option.value} type="button" className="ds-start-choice__option" disabled={option.disabled} onClick={() => onChoose(option.value)}>
          {option.icon ? <span className="ds-start-choice__icon"><Icon name={option.icon} size={20} /></span> : null}
          <span className="ds-start-choice__text">
            <span className="ds-start-choice__title">{option.title}</span>
            {option.description ? <span className="ds-start-choice__description">{option.description}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

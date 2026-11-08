"use client";
import type { ReactNode } from "react";
import { Button, buttonClass } from "./button";
import { ChannelLogo } from "./channel-logo";
import { Dropdown } from "./dropdown";
import { Icon } from "./icons";
import { Tooltip } from "./tooltip";
import { cx } from "./utils";
import { Label } from "./ui/label";

export type PaymentChannel = {
  value: string; label: string;
  /** Logo key for `ChannelLogo` ("zoho", "wise", "bank", ...). */
  icon?: string;
  /** The provider's public website. Only https links are used; without one the "Open" button stays disabled. */
  url?: string;
};

export type PaymentChannelFieldProps = {
  channels: readonly PaymentChannel[];
  value: string; onChange: (value: string) => void;
  label?: string; id?: string; name?: string; required?: boolean; placeholder?: string;
  error?: string; help?: ReactNode; wide?: boolean;
  /** Text of the button under the dropdown. */
  openLabel?: string;
  /** Tooltip of the disabled button while nothing is chosen. */
  unselectedHint?: string;
};

const safeUrl = (url?: string) => (url && /^https:\/\//i.test(url) ? url : "");

/**
 * Payment channel picker: a Dropdown whose options (and selected value) show the provider logo on the left, with an "Open payment provider"
 * button under it at the left. The button opens the chosen provider's website in a new tab (`rel="noopener noreferrer"`). It stays disabled
 * (focusable, with a tooltip saying why) until a channel is chosen, and for channels that have no known public website.
 */
export function PaymentChannelField({ channels, value, onChange, label = "Payment channel", id = "payment-channel", name = "paymentChannel", required = false, placeholder = "Select a payment channel", error = "", help, wide = true, openLabel = "Open payment provider", unselectedHint = "Choose a payment channel first" }: PaymentChannelFieldProps) {
  const helpId = id + "-help", errorId = id + "-error";
  const describedBy = [help ? helpId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined;
  const options = channels.map(channel => ({ value: channel.value, label: channel.label, icon: channel.icon ? <ChannelLogo name={channel.icon} /> : undefined }));
  const channel = channels.find(item => item.value === value);
  const href = safeUrl(channel?.url);
  const reason = !channel ? unselectedHint : `${channel.label} has no website to open`;
  return (
    <div className={cx("wizard-field", "channel-field", wide && "wide")}>
      <Label htmlFor={id}>{label}{required ? " *" : ""}</Label>
      <Dropdown id={id} name={name} options={options} value={value} placeholder={placeholder} required={required} onChange={onChange} aria-describedby={describedBy} aria-invalid={error ? true : undefined} />
      {error && <p id={errorId} className="field-error" role="alert">{error}</p>}
      <div className="channel-field__actions">
        {href ? (
          <a className={buttonClass({ variant: "secondary", size: "small" })} href={href} target="_blank" rel="noopener noreferrer">
            <Icon name="arrow-up-right" size={14} />
            {openLabel}
            <span className="sr-only">: {channel?.label}, opens in a new tab</span>
          </a>
        ) : (
          <Tooltip content={reason} placement="bottom">
            <Button type="button" variant="secondary" size="small" icon="arrow-up-right" aria-disabled="true" onClick={event => event.preventDefault()}>
              {openLabel}
            </Button>
          </Tooltip>
        )}
      </div>
      {help && <p id={helpId} className="field-help">{help}</p>}
    </div>
  );
}

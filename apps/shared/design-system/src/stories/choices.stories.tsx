import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ChipToggleGroup, ChoiceGroup, Dropdown, PaymentChannelField, RangeSlider, RadioGroup, SegmentedControl, SelectionDropdown, StartChoice, Switch, TagInput } from "@fxp/design-system";

const channels = [
  { value: "zoho", label: "Zoho", icon: "zoho", url: "https://www.zoho.com/" },
  { value: "shopify", label: "Shopify", icon: "shopify", url: "https://www.shopify.com/" },
  { value: "wise", label: "Wise", icon: "wise", url: "https://wise.com/" },
  { value: "bank_transfer", label: "Bank transfer", icon: "bank" },
];

const positions = ["GK", "CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"];

const meta = {
  title: "Choices and filters",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const SingleDropdown: Story = {
  name: "Dropdown",
  render: () => (
    <div className="story-grid">
      <Dropdown name="language" options={["English", "French", "Spanish"]} defaultValue="English" />
      <Dropdown name="level" options={["Professional", "Amateur"]} placeholder="Choose your level" />
      <Dropdown name="locked" options={["Staff review pending"]} defaultValue="Staff review pending" disabled />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getAllByRole("combobox")[1]);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(canvas.getAllByRole("combobox")[1]).toHaveTextContent("Professional");
  },
};

function MultiDemo() {
  const [value, setValue] = useState<string[]>(["CDM"]);
  return (
    <SelectionDropdown label="Secondary positions" options={positions} multiple maxSelections={3} value={value} onChange={next => setValue(next as string[])} help="Choose up to 3." />
  );
}
export const SelectionMenus: Story = {
  name: "SelectionDropdown (single and multiple)",
  render: () => {
    function Single() {
      const [value, setValue] = useState("CM");
      return <SelectionDropdown label="Primary position" options={positions} required value={value} onChange={next => setValue(next as string)} />;
    }
    return <div className="story-grid"><Single /><MultiDemo /></div>;
  },
};

export const PaymentMethodDropdown: Story = {
  name: "Dropdown with logos and a selected option",
  render: () => {
    function Demo() {
      const [value, setValue] = useState("zoho");
      return <PaymentChannelField channels={channels} value={value} onChange={setValue} label="Payment method" wide={false} />;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("combobox"));
    await expect(canvas.getByRole("option", { name: "Zoho" }).querySelector(".fxp-dropdown__check")).not.toBeNull();
    await expect(canvas.getByRole("option", { name: "Wise" }).querySelector(".fxp-dropdown__check")).toBeNull();
  },
};

export const Buttons: Story = {
  name: "ChoiceGroup and RadioGroup",
  render: () => {
    function Demo() {
      const [choice, setChoice] = useState("monthly");
      const [preset, setPreset] = useState("48h");
      return (
        <div className="story-stack">
          <ChoiceGroup name="billing" label="Billing" options={[{ value: "monthly", label: "Monthly" }, { value: "yearly", label: "Yearly" }, { value: "custom", label: "Custom", disabled: true }]} value={choice} onChange={setChoice} />
          <ChoiceGroup name="onboard-by" label="Onboard by" required variant="segmented" options={[{ value: "48h", label: "48 hours" }, { value: "72h", label: "72 hours" }, { value: "7d", label: "7 days" }, { value: "custom", label: "Custom date" }]} value={preset} onChange={setPreset} helper="Compact segmented pill tray." />
          <ChoiceGroup name="currency" label="Pay in another currency (chips)" variant="chips" options={["EUR", "GBP", "USD", "CAD", "AUD", "NZD", "SGD", "AED", "ILS", "MXN"].map(code => ({ value: code, label: code }))} defaultValue="EUR" helper="Equal chips that wrap onto more rows on a phone." />
          <RadioGroup name="plan" options={[{ value: "basic", label: "Basic" }, { value: "pro", label: "Pro" }]} value={choice === "monthly" ? "basic" : "pro"} onChange={() => undefined} />
        </div>
      );
    }
    return <Demo />;
  },
};

export const Switches: Story = {
  name: "Switch",
  render: () => {
    function Demo() {
      const [on, setOn] = useState(true);
      return <Switch label="Email notifications" checked={on} onChange={setOn} />;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole("switch", { name: "Email notifications" });
    await expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    await expect(toggle).not.toBeChecked();
  },
};

export const Segmented: Story = {
  name: "SegmentedControl",
  render: () => {
    function Demo() {
      const [value, setValue] = useState<"open" | "closed" | "">("open");
      return <SegmentedControl label="Status" options={[{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }]} value={value} onChange={setValue} />;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: "Closed" }));
    await expect(canvas.getByRole("radio", { name: "Closed" })).toHaveAttribute("aria-checked", "true");
  },
};

export const ChipToggles: Story = {
  name: "ChipToggleGroup",
  render: () => {
    function Demo() {
      const [value, setValue] = useState<string[]>(["CB"]);
      return <ChipToggleGroup label="Positions" options={positions.map(code => ({ value: code, label: code }))} value={value} onChange={setValue} />;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "CB" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "ST" }));
    await expect(canvas.getByRole("button", { name: "ST" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "CB" }));
    await expect(canvas.getByRole("button", { name: "CB" })).toHaveAttribute("aria-pressed", "false");
  },
};

export const Range: Story = {
  name: "RangeSlider",
  render: () => {
    function Demo() {
      const [range, setRange] = useState<[number, number]>([20, 70]);
      return <RangeSlider min={0} max={100} value={range} onChange={setRange} labels={["Minimum age", "Maximum age"]} />;
    }
    return <Demo />;
  },
};

export const Tags: Story = {
  name: "TagInput",
  render: () => {
    function Demo() {
      const [tags, setTags] = useState<string[]>(["Winger"]);
      return <TagInput label="Skills" values={tags} onChange={setTags} suggestions={["Pace", "Passing", "Heading", "Set pieces"]} placeholder="Add a skill…" />;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("combobox", { name: /Skills/ }), "Pace{Enter}");
    await expect(canvas.getByText("Pace")).toBeInTheDocument();
  },
};

function StartChoiceDemo() {
  const [chosen, setChosen] = useState("");
  return (
    <div className="story-stack">
      <StartChoice label="How to start your CV" onChoose={setChosen} options={[
        { value: "upload", title: "Upload my CV", description: "We read the facts from your PDF and you fill the gaps.", icon: "upload" },
        { value: "blank", title: "Start blank", description: "Fill in the form yourself.", icon: "edit" },
      ]} />
      <p role="status">{chosen ? `Chosen: ${chosen}` : "Nothing chosen yet"}</p>
    </div>
  );
}

export const StartChoiceStory: Story = {
  name: "Start choice",
  render: () => <StartChoiceDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Start blank/ }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Chosen: blank");
  },
};

export const OrderedChips: Story = {
  name: "ChipToggleGroup, ordered with reasons",
  render: () => {
    function Demo() {
      const [value, setValue] = useState<string[]>(["CM", "ST"]);
      const full = value.length >= 3;
      const reasons = Object.fromEntries(positions.filter(code => !value.includes(code) && (full || (value.includes("GK") && code !== "GK") || (code === "GK" && value.length > 0))).map(code => [code, full ? "All 3 position slots are used. Remove one to pick another." : "A goalkeeper plays in goal only."]));
      return <ChipToggleGroup label="Positions" ordered options={positions.map(code => ({ value: code, label: code }))} value={value} disabledReasons={reasons} onChange={setValue} />;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: /^CM.*position 1/ })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: /^LW/ }));
    await expect(canvas.getByRole("button", { name: /^LW.*position 3/ })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /^CM/ }));
    await expect(canvas.getByRole("button", { name: /^ST.*position 1/ })).toBeInTheDocument();
  },
};

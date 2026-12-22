import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ActionRow, Button, CardNote, Checkbox, ChoiceGroup, CheckboxGroup, FormSection, PriceStrip, SummaryGrid, TextPreview, ToneChip } from "@fxp/design-system";

const meta = {
  title: "Form cockpit",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const SummaryOfARecord: Story = {
  name: "SummaryGrid",
  render: () => (
    <FormSection title="Player" description="Contact details and eligibility." card action={<Button type="button" variant="secondary" size="small" icon="edit">Edit</Button>} errorCount={1}>
      <SummaryGrid aria-label="Player details" items={[
        { key: "first", label: "First name", value: "Ana" },
        { key: "last", label: "Last name", value: "Player" },
        { key: "email", label: "Player's email address", value: "ana.player@example.test", error: "Enter a valid player's email address." },
        { key: "phone", label: "WhatsApp number", value: "", figure: true },
      ]} footer={<Button type="button" variant="secondary" size="small" icon="user-plus">Add player details</Button>} />
    </FormSection>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Ana")).toBeInTheDocument();
    await expect(canvas.getByRole("alert")).toHaveTextContent("Enter a valid player's email address.");
    await expect(canvas.getByRole("status")).toHaveTextContent("1 error");
  },
};

export const ReadOnlyCards: Story = {
  name: "TextPreview, CardNote, ActionRow",
  render: () => {
    function Demo() {
      const [paying, setPaying] = useState(true);
      return (
        <div className="story-grid">
          <TextPreview label="Letter opening" text="You want to move abroad for the first time, so you can get regular men's minutes and get seen by clubs at a higher level. No men's minutes on your CV yet, and no network in Europe." />
          <CardNote label="Why window 1">Regular game time is the fastest way to raise your level.</CardNote>
          <ActionRow action={<Button type="button" variant="secondary" size="small" icon="user-plus">Edit payer</Button>}>
            <Checkbox name="payerIsPlayer" label="Player is paying" description="The payer's name, email and WhatsApp are the player's." checked={paying} onChange={event => setPaying(event.target.checked)} />
          </ActionRow>
        </div>
      );
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("checkbox", { name: /Player is paying/ }));
    await expect(canvas.getByRole("checkbox", { name: /Player is paying/ })).not.toBeChecked();
  },
};

export const PricesOfAList: Story = {
  name: "PriceStrip",
  render: () => (
    <PriceStrip aria-label="Price Book prices" items={[
      { key: "one", label: "One Window", price: "€1,600" },
      { key: "two", label: "Two Window", price: "€2,500", note: "€1,250/window", chosen: true },
    ]} extra="Only €900 more" note="Based on the Price List by FUTXPERFORM. You cannot edit these prices." />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/\(chosen\)/)).toBeInTheDocument();
    await expect(canvas.getByText("Only €900 more")).toBeInTheDocument();
  },
};

export const TilesAndStruckOptions: Story = {
  name: "ChoiceGroup tiles and CheckboxGroup tiles",
  render: () => {
    function Demo() {
      const [level, setLevel] = useState("Semi pro");
      const [purposes, setPurposes] = useState<string[]>(["minutes"]);
      const options = [{ value: "Amateur", label: "Amateur" }, { value: "Low semi pro", label: "Low semi pro" }, { value: "Semi pro", label: "Semi pro" }];
      const reasons = [{ value: "minutes", label: "Get regular men's minutes" }, { value: "seen", label: "Get seen by clubs" }, { value: "living", label: "Earn a living from football" }];
      return (
        <div className="story-grid">
          <ChoiceGroup variant="tiles" label="Current level" name="level" options={options} value={level} onChange={setLevel} />
          <ChoiceGroup variant="segmented" label="Window 2 level" name="window2" aside={<ToneChip>Must be higher</ToneChip>} options={options.map((option, index) => (index < 2 ? { ...option, disabled: true, struck: true } : option))} value="Semi pro" onChange={() => undefined} />
          <CheckboxGroup variant="tiles" columns={1} label="What it's for" name="purposes" aside={`${purposes.length} / 2 selected`} options={reasons} value={purposes} disabledValues={purposes.length >= 2 ? reasons.map(item => item.value).filter(value => !purposes.includes(value)) : []} onChange={(value, checked) => setPurposes(current => (checked ? [...current, value] : current.filter(item => item !== value)))} />
        </div>
      );
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("checkbox", { name: /Get seen by clubs/ }));
    await expect(canvas.getByText("2 / 2 selected")).toBeInTheDocument();
    await expect(canvas.getByRole("checkbox", { name: /Earn a living/ })).toBeDisabled();
  },
};

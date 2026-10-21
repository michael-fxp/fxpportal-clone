import { useState } from "react";
import { SearchField } from "@fxp/design-system";

const columns = [{ label: "Default" }, { label: "Hover", state: "hover" as const }, { label: "Focus", state: "focus" as const }, { label: "Disabled", disabled: true }];

/** The search field in every variant and state, plus one live example. */
export function SearchDemo() {
  const [value, setValue] = useState("");
  return (
    <div style={{ display: "grid", gap: 20 }}>
      {(["filled", "outline"] as const).map(variant => (
        <div key={variant} style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 24 }}>
          {columns.map(column => <SearchField key={column.label} variant={variant} state={column.state} disabled={column.disabled} value="" onChange={() => {}} label={`${variant} ${column.label}`} shortcut={null} hint="/" />)}
        </div>
      ))}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 24 }}>
        {(["filled", "outline"] as const).map(variant => <SearchField key={variant} variant={variant} value="Typing" onChange={() => {}} label={`${variant} typing`} shortcut={null} />)}
        <SearchField variant="filled" value={value} onChange={setValue} placeholder="Try typing here" label="Live example" shortcut="/" />
        <SearchField variant="outline" value="No match" invalid onChange={() => {}} label="Invalid" shortcut={null} />
      </div>
    </div>
  );
}

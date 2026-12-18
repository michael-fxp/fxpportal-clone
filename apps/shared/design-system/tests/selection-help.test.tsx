// The help line under a SelectionDropdown: the caller's text, a default limit hint for several choices, or none when the caller passes null (the Players filter Partners).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SelectionDropdown } from "../src/components/selection-dropdown";

const options = [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }];
const help = (props: { help?: string | null }) => {
  const html = renderToStaticMarkup(createElement(SelectionDropdown, { id: "p", label: "Partners", options, multiple: true, maxSelections: 30, value: [], onChange: () => {}, ...props }));
  return /<div id="p-help" class="fxp-selection__help"( hidden="")?>([^<]*)<\/div>/.exec(html)?.slice(1);
};

test("several choices without help show the limit hint", () => assert.deepEqual(help({}), [undefined, "Choose up to 30 options."]));
test("the caller's help replaces the hint", () => assert.deepEqual(help({ help: "Pick some." }), [undefined, "Pick some."]));
test("help null shows no help line", () => assert.deepEqual(help({ help: null }), [' hidden=""', ""]));

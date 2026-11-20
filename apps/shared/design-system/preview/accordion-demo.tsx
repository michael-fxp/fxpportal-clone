import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@fxp/design-system";

const LONG_NOTE = "Trim the intro to the first 5 seconds.\nUse the second goal as the opener, it is the strongest clip.\nCut the throw-in at 0:42, nothing happens after it.\nMake the name label bigger and keep it on screen for 3 seconds.\nAdd my current club to the end card.\nUse the music from the first version, not the new one.";

/** Several items can be open at once (`type="multiple"`); all start closed. Tab to a header, then Enter or Space. */
export function AccordionDemo() {
  return (
    <div style={{ maxWidth: 640, padding: "16px 8px" }}>
      <Accordion type="multiple" defaultValue={["one"]}>
        <AccordionItem value="one"><AccordionTrigger meta="November 17, 2026">Revision 1 of 3</AccordionTrigger><AccordionContent><p style={{ margin: 0, whiteSpace: "pre-line" }}>{LONG_NOTE}</p></AccordionContent></AccordionItem>
        <AccordionItem value="two"><AccordionTrigger meta="November 18, 2026">Revision 2 of 3</AccordionTrigger><AccordionContent><p style={{ margin: 0 }}>Make the label bigger.</p></AccordionContent></AccordionItem>
        <AccordionItem value="three" disabled><AccordionTrigger meta="Not sent">Revision 3 of 3</AccordionTrigger><AccordionContent>Unavailable</AccordionContent></AccordionItem>
      </Accordion>
    </div>
  );
}

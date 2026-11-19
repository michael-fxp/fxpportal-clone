import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@fxp/design-system";

/** Several items can be open at once (`type="multiple"`); all start closed. Tab to a header, then Enter or Space. */
export function AccordionDemo() {
  return (
    <div style={{ maxWidth: 640, padding: "16px 8px" }}>
      <Accordion type="multiple">
        <AccordionItem value="one"><AccordionTrigger meta="November 17, 2026">Revision 1 of 3</AccordionTrigger><AccordionContent><p style={{ margin: 0, whiteSpace: "pre-line" }}>{"Trim the intro.\nUse the second goal as the opener."}</p></AccordionContent></AccordionItem>
        <AccordionItem value="two"><AccordionTrigger meta="November 18, 2026">Revision 2 of 3</AccordionTrigger><AccordionContent><p style={{ margin: 0 }}>Make the label bigger.</p></AccordionContent></AccordionItem>
        <AccordionItem value="three" disabled><AccordionTrigger meta="Not sent">Revision 3 of 3</AccordionTrigger><AccordionContent>Unavailable</AccordionContent></AccordionItem>
      </Accordion>
    </div>
  );
}

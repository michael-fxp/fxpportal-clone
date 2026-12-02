/** Issue #356: a Manager change's title: "Manager set to <name>", or "Manager cleared" for null. A leaf module, so the activity log and Player Detail share it with no import cycle. */
export const managerTitle = (name: string | null) => (name === null ? "Manager cleared" : `Manager set to ${name}`);

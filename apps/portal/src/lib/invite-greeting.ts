/** Issue #172 (brief 4.1): the set-password greeting, "[First name], welcome to FUTXPERFORM"; without a name, "Welcome to FUTXPERFORM". Never "Welcome back". */
export function inviteGreeting(firstName: string): string {
  const name = firstName.trim();
  return name ? `${name}, welcome to FUTXPERFORM` : "Welcome to FUTXPERFORM";
}

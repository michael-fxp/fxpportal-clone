import { caseStudyChoices, resolveCaseStudy } from "@/lib/letter-fields";
import type { CaseStudy } from "@/lib/letter-fields";

/**
 * The case study library (issue #152, rows 17 and 18). Read only here: stories are added by an admin in D1 (`case_studies`, migration 0040) until a settings page exists.
 * The setup form asks for the choices of a route and package; the server resolves the submitted story against the same rule on every save.
 */
export async function listCaseStudies(database: D1Database): Promise<CaseStudy[]> {
  return (await database.prepare("SELECT id, route_key, package, name, text, url, is_default FROM case_studies ORDER BY name, id").all<CaseStudy>()).results;
}
/** The picker's choices for a route and package (no URL check needed by the caller: invalid links are never offered). */
export async function choicesFor(database: D1Database, route: string, pkg: string) {
  const { choices, preselect } = caseStudyChoices(await listCaseStudies(database), route, pkg);
  return { choices: choices.map(story => ({ id: story.id, name: story.name, text: story.text, match: story.match })), preselect };
}
/** The story to copy onto the plan: null for "no case study", undefined when the choice is not allowed (the save is refused). */
export async function resolveStory(database: D1Database, route: string, pkg: string, chosen: string) {
  return resolveCaseStudy(await listCaseStudies(database), route, pkg, chosen);
}

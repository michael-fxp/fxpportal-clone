/**
 * Local QA only: the default name of the local mock player (`video:player` account and `video:stub` contact). A long name from a seeded faker, so it is the same on every run
 * and is long enough (30+ characters) to show the profile card's one-line truncation. Never used for staging or production data.
 */
import { faker } from "@faker-js/faker";

faker.seed(171);
let name = "";
while (name.length < 30) name = `${faker.person.firstName()} ${faker.person.middleName()} ${faker.person.middleName()} ${faker.person.lastName()}-${faker.person.lastName()}`;
export const LOCAL_PLAYER_NAME = name;

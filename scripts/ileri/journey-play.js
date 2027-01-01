import {play as discover} from "./discovery-play";
import {play as identify} from "./identity-play";
import {play as design} from "./studio-play";

export async function play(capture){
  await discover(capture);
  document.querySelector('[data-testid="naming-open-logo"]:enabled').click();
  await identify(capture);
  await design(capture);
}

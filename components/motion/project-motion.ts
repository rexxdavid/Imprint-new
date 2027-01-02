import type {Screen} from "../../src/lib/studio-live/contract";

export function motionPaper(colours?:readonly {role:string;hex:string}[]) {
  const canvas=colours?.find(c=>c.role==="canvas")?.hex;
  return canvas && /^#[0-9a-f]{6}$/i.test(canvas) ? canvas : "#fffefa";
}

// The receipt, not an optimistic button press, identifies the selected board.
// On a resumed job use the same rule. Never draw an empty bag or curtain frame.
export function projectOpening(s:Pick<Screen,"stage"|"logo"|"selected"|"boards">) {
  if(s.stage==="ready"||s.stage==="research")return "core-elements";
  if(!s.logo||!s.selected||!s.boards.some(b=>b.id===s.selected))return null;
  if(s.stage==="building"||s.stage==="verifying")return "brand-reveal";
  if(s.stage==="planning"||s.stage==="applications")return "brand-applications";
  return null;
}

import {sameChoice, selectableSketch, type CaseRecord, type Choice, type Sketch} from "../../src/lib/identity-engine/logo-case";

export type MotionSource = Choice & {caseId:string;sketch:Sketch};

// Versions only have meaning inside a project. A late decode must also
// belong to this exact immutable sketch, even when the index was reused.
export function currentMotionSource(source:MotionSource|undefined, record:Pick<CaseRecord,"id"|"choice"|"book">, choice:Choice) {
  return !!source && source.caseId===record.id && sameChoice(record.choice,choice) &&
    sameChoice(source,choice) && source.sketch===record.book[choice.index]?.[choice.version] &&
    selectableSketch(source.sketch);
}

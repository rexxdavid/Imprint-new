import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {logoValidationMessage,revealLogoValidation} from "../src/lib/logo-form-validation";
test("A blocked logo submit names the missing field and explains the correction",()=>{
 assert.match(logoValidationMessage({name:"publicTopic",type:"text",validity:{valueMissing:true}}),/Public search terms.*required/i);
 assert.match(logoValidationMessage({name:"name",type:"text",validity:{tooShort:true},minLength:2}),/spelling.*at least 2/i);
 assert.match(logoValidationMessage({name:"scopeChoice",type:"checkbox",validity:{valueMissing:true}}),/Confirm.*new options/i);
});
test("Invalid hidden brief field is revealed, focused and connected to visible alert in both forms",()=>{
 let opened=false,focused=false;
 const details={get open(){return opened;},set open(v:boolean){opened=v;}};
 const field={name:"business",type:"text",validity:{valueMissing:true},closest:()=>details,focus:()=>{focused=true;}};
 const form={querySelector:()=>field};
 assert.match(revealLogoValidation(form as unknown as HTMLFormElement),/offer.*required/i);assert.equal(opened,true);assert.equal(focused,true);
 for(const name of ["ClientLogoBrief","PaidLogoLab"]){const source=readFileSync(new URL("../components/identity/"+name+".tsx",import.meta.url),"utf8");assert.match(source,/onInvalidCapture/);assert.match(source,/logo-validation-error/);assert.match(source,/revealLogoValidation/);}
});

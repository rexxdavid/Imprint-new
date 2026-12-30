import assert from "node:assert/strict";
import test from "node:test";
import {directionIllustration} from "../src/lib/direction-illustration";

test("Directions use the supplied offer and story, independent of tab order",()=>{
  const offer="Parents borrow and return toys.";
  assert.equal(directionIllustration(offer,"Swap the kitchen for a new box."),"toyBox");
  assert.equal(directionIllustration(offer,"A child hugs the bunny after a swap."),"companion");
  assert.equal(directionIllustration(offer,"The child tries out a drum kit."),"discovery");
  const bar="Chocolate with sea salt";
  assert.equal(directionIllustration(bar,"Following each cocoa pod to the bar."),"origin");
  assert.equal(directionIllustration(bar,"Sharing with friends."),"sharing");
  assert.equal(directionIllustration(bar,"Taste the salt crystals."),"salt");
});

test("An ambiguous offer or unsupported detail keeps neutral direction artwork",()=>{
  for(const offer of ["Toy and chocolate gifts","No toys.","Furniture",""]){
    assert.equal(directionIllustration(offer,"Gift a bunny to a friend."),undefined);
  }
  assert.equal(directionIllustration("Chocolate","Taste the salt."),undefined);
  assert.equal(directionIllustration("Toys","The launch is this summer."),undefined);
});

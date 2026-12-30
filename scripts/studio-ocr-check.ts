// Build-time smoke check in the actual runtime image, as its unprivileged user.
// No provider, project credentials, web requests, or persisted image files.
import assert from "node:assert/strict";
import sharp from "sharp";
import {inspectProof} from "../src/lib/studio-live/proof-inspection";

async function check(){
  const identity={name:"Tide Works",core:"Toy library",identity:"{}"};
  const sign={title:"Shop sign",purpose:"Find the workshop"};
  const reminder={title:"Reminder",purpose:"Due 12 January"};
  const picture=(text:string)=>sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024"><rect width="100%" height="100%" fill="white"/><text x="100" y="350" font-family="DejaVu Sans" font-size="105" fill="black">'+text+'</text></svg>')).png().toBuffer();
  const wrong=await inspectProof(identity,sign,await picture("Old Wave"));
  const sale=await inspectProof(identity,reminder,await picture("Buy a train today"));
  const right=await inspectProof(identity,sign,await picture("Tide Works"));
  assert.match(wrong.reviewConflict??"",/sign/);
  assert.match(sale.reviewConflict??"",/sales/);
  assert.equal(right.reviewConflict,undefined);
  console.log("Studio OCR passed artwork checks for a changed sign, rental offer and correct sign.");
}
check().catch(error=>{console.error(error);process.exitCode=1;});

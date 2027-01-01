// Prices may inform positioning in the brief and appear in other deliverables.
// Case-study copy describes the identity without displaying currency amounts.
const units=String.raw`(?:NGN|USD|GBP|EUR|CAD|AUD|NZD|JPY|CNY|INR|GHS|KES|ZAR|XOF|XAF|AED|SAR|CHF|naira|dollars?|pounds?|euros?|cents?|yen|rupees?|cedis?|shillings?|rand)`;
const amount=new RegExp(String.raw`\p{Sc}\s*\p{Nd}|\p{Nd}\s*\p{Sc}|\b${units}\s*\p{Nd}|\p{Nd}\s*${units}\b`,"iu");
const pendingAmount=new RegExp(String.raw`\b(?:from|starting\s+at|priced\s+at|only)\s*(?:\p{Sc}|${units})\s*\.{2,}`,"iu");

export function caseStudyPriceIssue(value:string):string|undefined{
  const text=value.normalize("NFKC").replace(/\p{Cf}/gu,"");
  if(amount.test(text)||pendingAmount.test(text))return "case study price";
}

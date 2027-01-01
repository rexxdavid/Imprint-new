// Prices may inform positioning in the brief and appear in other deliverables.
// Case-study copy describes the identity without displaying currency amounts.
const units=String.raw`(?:NGN|USD|GBP|EUR|CAD|AUD|NZD|JPY|CNY|INR|GHS|KES|ZAR|XOF|XAF|AED|SAR|CHF|naira|dollars?|pounds?|euros?|cents?|yen|rupees?|cedis?|shillings?|rand)`;
const amount=new RegExp(String.raw`\p{Sc}\s*\p{Nd}|\p{Nd}\s*\p{Sc}|\b${units}\s*\p{Nd}|\p{Nd}\s*${units}\b`,"iu");
const pendingAmount=new RegExp(String.raw`\b(?:from|starting\s+at|priced\s+at|only)\s*(?:\p{Sc}|${units})\s*\.{2,}`,"iu");
// Plain "N" plus a number is Naira only with price shape (thousands separator
// or k/m/b suffix) or when it sits next to a price word. Bare labels such as
// "N5", "Route N7" and "N1 highway" stay available.
const nairaPriceShape=String.raw`N\s*(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?\s*[kmb])`;
const nairaToken=String.raw`N\s*\d[\d,.]*\s*[kmb]?`;
const priceWord=String.raw`(?:price|from|only|naira|NGN)`;
const nairaNearPriceWord=String.raw`(?:\b${priceWord}\b\s*[:\-]?\s*${nairaToken}|\b${nairaToken}\s*\b${priceWord}\b)`;
const shortAmount=new RegExp(String.raw`\b(?:${nairaPriceShape}|${nairaNearPriceWord})\b|\b\d[\d,.]*\s*[kmb]\s*${units}\b|\bprice\s*:\s*\d`,"iu");
const numberWord=String.raw`(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)`;
const writtenAmount=new RegExp(String.raw`\b${numberWord}(?:[\s-]+(?:and[\s-]+)?${numberWord})*[\s-]+${units}\b`,"iu");

export function caseStudyPriceIssue(value:string):string|undefined{
  const text=value.normalize("NFKC").replace(/\p{Cf}/gu,"");
  if(amount.test(text)||pendingAmount.test(text)||shortAmount.test(text)||writtenAmount.test(text))return "case study price";
}

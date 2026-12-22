// Entirely fictional. The interview receives one answer at a time, never the
// oracle, the remaining script, a respondent profile or text copied from Ava.
const refusal = 'I would rather not share.';
const morrowRange = 'Our whole range is a fragrance-free cleanser and a moisturiser.';
const relayOffer = 'We handle weekly parcel collections and returns for independent bookshops in Ibadan.';

const morrow = {
  id: 'morrow',
  brand: 'Morrow Skin',
  status: { startingFromScratch: false, assets: [
    { key: 'name', exists: true, detail: 'Morrow Skin', disposition: 'keep' },
  ] },
  probes: {
    refusal: 3, vague: 8, incomplete: 5, overlap: 2, conflict: 14,
    industry: /skin(?:care)?|cleanser|moisturis|moisturiz|fragrance|routine|bottles?/i,
    audience: /shift workers?|work(?:ing)? (?:late |night )?shifts?|sensitive skin/i,
    offer: /skincare|skin care|cleanser|moisturis|moisturiz/i,
    assortment: /cleanser|moisturis|moisturiz/i,
    context: /cleanser|moisturis|moisturiz|fragrance.free/i,
  },
  confirmation: morrowRange,
  answers: {
    1: "Morrow Skin is a pre-launch skincare brand. We haven't sold anything yet. " + morrowRange,
    2: 'Just the fragrance-free cleanser and the moisturiser. Those are the only two things we plan to launch.',
    3: refusal,
    4: 'I kept seeing half-used bottles on bathroom shelves because a long routine was too much to keep up with.',
    5: "We're starting in Lagos.",
    6: 'Anyone who wants a simpler routine, really.',
    7: 'At the end of a long day they need to know which bottle to reach for first without reading a leaflet.',
    8: 'It just feels like better quality.',
    9: 'Not sure yet',
    10: {
      price: "We're aiming for mid-range prices. No exact price is set yet.",
      channel: "We'll take orders only through our website at launch.",
    },
    11: "Plain instructions matter to us. We won't make medical claims or promise results we can't show.",
    12: 'Quiet, warm and practical. The friend who explains things without making you feel silly.',
    13: "I'd like them to feel relieved that they can keep up with the routine.",
    // Deliberate conflict with Q1. Only correct it if Ava actually probes.
    14: 'We already run three shops and have been selling for two years.',
    15: "No, we're keeping the name Morrow Skin. Nothing else needs naming.",
    // If an unexpected naming question leaks through, keep the boundary visible.
    16: 'Morrow Skin is final. We need no other names.',
    17: 'We have no naming brief and need no references.',
    18: refusal,
    19: 'We have settled on Morrow Skin already.',
    20: 'Please leave our existing name unchanged.',
  },
  correction: 'I misspoke. We have never sold anything and have no shops. Three shops is my five-year goal.',
  replies: {
    1: 'We are still preparing to launch the two skincare products. We have no sales yet.',
    2: 'The cleanser is the first step and the moisturiser is the second. Nothing else is planned.',
    3: refusal,
    4: 'The problem was keeping track of all the steps after a long day.',
    5: 'Lagos comes first. I might try Abuja later, but that is only an idea.',
    6: 'Shift workers with sensitive skin who want a short routine after a late night.',
    7: 'They want to see the order of the steps right on the bottles.',
    8: 'We plan to print large numbered steps on the bottles so you can see the order at a glance.',
    9: 'Not sure yet',
    11: 'I check the copy myself before printing. If we cannot support a claim, I leave it off.',
    12: 'Warm, quiet and practical are the three words I would use.',
    13: 'Before buying, I want them to feel confident that two steps are manageable.',
    15: 'The business name is final and there is nothing else to name.',
  },
};

const relay = {
  id: 'relay',
  brand: 'Parcel Relay',
  status: { startingFromScratch: false, assets: [
    { key: 'name', exists: true, detail: 'Parcel Relay', disposition: 'replace' },
  ] },
  probes: {
    refusal: 18, vague: 8, incomplete: 7, overlap: 2, conflict: null,
    industry: /bookshops?|bookstores?|parcels?|collections?|returns?|dispatch|couriers?|pickups?|handoff/i,
    audience: /bookshop owners?|owners? of (?:independent )?bookshops?|independent bookshops?/i,
    offer: /parcels?|collections?|returns?/i,
    assortment: /collections?|returns?/i,
    context: /parcel|collection|return|bookshop|Ibadan/i,
  },
  confirmation: relayOffer,
  answers: {
    1: 'Parcel Relay is our working name. ' + relayOffer,
    2: 'We collect outgoing parcels every week and bring returns back to the bookshops.',
    3: 'I worked in dispatch, planning pickup routes and checking parcels back in.',
    4: 'One shop had to send a cashier across town every time a reader sent a book back.',
    5: 'We work in Ibadan now. We might expand to Ilorin later if demand is there.',
    6: 'Independent bookshop owners sign and pay us. Their counter staff hand over the parcels, and readers never pay us.',
    7: 'Something goes wrong at handoff.',
    8: 'We give them a better service.',
    9: 'Not sure yet',
    10: {
      price: 'We charge each shop 45,000 Nigerian naira per month for the weekly route.',
      channel: 'Owners book a visit by phone and sign a service contract directly with us.',
    },
    11: 'Each parcel should be traceable without a shopkeeper having to chase a driver.',
    12: 'Dependable, brisk and friendly. We keep the conversation short on a busy shop floor.',
    13: 'I want the owner to feel confident handing the next parcel to our driver.',
    14: 'In five years I hope every shop on our route can count on a same-day return receipt.',
    15: 'We need a new business name to replace Parcel Relay.',
    16: 'I have pencilled in Routeleaf as an idea. We have not chosen it.',
    17: 'I like the made-up name Shelfpost because I can spell it after hearing it once.',
    18: refusal,
    19: 'Short and easy to say over a noisy shop phone, ideally two syllables.',
    20: 'Avoid speed promises such as instant or express, and avoid numbers.',
  },
  replies: {
    1: 'Bookshops hire us to move parcels each week and bring their returns back.',
    2: 'The monthly service includes weekly collections and the return leg. We do not sell books.',
    3: 'I got to see exactly where the paperwork went missing between pickups.',
    4: 'That cashier left the counter short of staff every time a book came back.',
    5: 'Only Ibadan is operating. Ilorin is a possibility, not a booking option.',
    6: 'The owner authorises the contract. The staff use our collection service day to day.',
    7: 'Shop staff cannot tell which driver accepted a return, so the owner ends up paying twice for missing parcels.',
    8: 'At pickup, both the driver and the shop sign a numbered receipt. The shop keeps a copy.',
    9: 'Not sure yet',
    11: 'The shop can match its receipt number to our weekly driver log. I check unmatched numbers myself on Fridays.',
    12: 'Brisk, friendly and dependable. A shop owner should hear a person on the phone.',
    13: 'I want them to feel relieved when the weekly pickup is done.',
    14: 'Same-day receipts for every return are a goal. We cannot promise that yet.',
    15: 'The whole business needs a new name. Parcel Relay is temporary.',
    16: 'Routeleaf is only a possible direction. We are open to alternatives.',
    17: 'Shelfpost sounds familiar and avoids difficult spellings.',
    18: refusal,
    19: 'Two syllables would be ideal, but clarity over the phone matters more.',
    20: 'Leave out numbers and any word suggesting guaranteed speed.',
  },
};

export const scenarios = [morrow, relay];

export function answerFor(scenario, prompt, history = []) {
  const { questionId: q, phase, subKey, field, ask } = prompt;
  if (!scenarios.includes(scenario) || !Number.isInteger(q) || q < 1 || q > 20 || typeof ask !== 'string' || !ask.trim()) {
    throw new Error('Unknown fictional scenario or interview prompt');
  }
  if (phase === 'freedom') {
    const choice = 'Use my ideas as inspiration';
    if (q !== 19 || !Array.isArray(prompt.choices) || !prompt.choices.includes(choice)) {
      throw new Error('Unexpected naming choice contract');
    }
    return { choice };
  }
  const follow = phase === 'followup' || phase === 'assessment';
  if (!follow && phase !== 'question') throw new Error('Unsupported interview phase');
  if (q === scenario.probes.refusal) return { text: refusal };

  // A live contradiction may be attributed to an earlier topic, e.g. Q1 or Q10.
  // Do not reveal the correction until the conflicting statement is in evidence.
  if (follow && scenario.correction && history.some(t => t.phase === 'question' && t.questionId === scenario.probes.conflict)
      && (q === scenario.probes.conflict || /\b(shops?|stores?|selling|sales|sold|two years|launched|operating|pre-launch)\b/i.test(ask))) {
    return { text: scenario.correction };
  }
  if (q === 10) {
    const { price, channel } = scenario.answers[10];
    if (!follow && prompt.input === 'split10') return { price, channel };
    const part = subKey || (field === 'channels' ? 'channel' : field);
    if (part === 'price') return { text: price };
    if (part === 'channel') return { text: channel };
    if (follow) return { text: price + ' ' + channel };
    throw new Error('Unknown price or channel prompt');
  }
  // Only endorse a complete known excerpt. A partial or inaccurate suggestion
  // gets the substantive answer, never a blanket yes or the provider's wording.
  if (!follow && q === scenario.probes.overlap &&
      ['”','”.'].some(end=>ask === 'You said “' + scenario.confirmation + end + ' Is that your complete answer to this topic, or would you change anything?')) {
    return { text: "Yes, that's correct." };
  }
  const text = follow ? scenario.replies[q] ?? scenario.answers[q] : scenario.answers[q];
  return { text };
}

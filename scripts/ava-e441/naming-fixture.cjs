'use strict';
// Fictional protocol examples only. This module is never imported by the app.
const pool = [
  ['Quay Crumb', 'Gate Seven', 'Pier Picnic', 'Blue Ticket', 'Jetty Loaf', 'Wake Line', 'Quiet Pier', 'Ferry Folk', 'Cabin Crust', 'First Mooring'],
  ['Day Bell', 'Before Eight', 'Sleepy Sun', 'Morrow Mill', 'Morning Fold', 'Golden Minute', 'First Yawn', 'Rising Tide', 'Warm Alarm', 'Sun Slip'],
  ['Small Batch', 'The Fold', 'Little Apron', 'Bake Day', 'Pinch Mill', 'The Flouring', 'Bench Flour', 'Oven Door', 'Flour Tin', 'Crust Club'],
  ['Seat Mate', 'Shared Break', 'Split Bun', 'Meet Here', 'Spare Seat', 'Next Table', 'Your Half', 'Little Extra', 'Our Bench', 'Two Hands'],
];
module.exports = ({ task, step, references, mode }) => {
  if (task !== 'imprint-naming-v1' || !Number.isInteger(step) || step < 0 || step > 5) throw Error('Invalid naming fixture');
  if (step === 0) return {
    hero: {subject:'bakery', title:'What’s in', emphasis:'the bag?', scenario:'A friend is heading to the pier. Which bakery would you send them to?',
      art:'bakery', palette:mode === 'open' ? 'ocean' : 'berry'},
    groups:['Crossing town','Early starts','The bakehouse','For two'],
    insight:'Take the everyday ritual from ' + references[0].brand + ' and test how a name sounds at the counter.',
    crossover:'Borrow the idea of a repeatable signal from ' + references[1].brand + ' and try it on the bread bag.',
  };
  if (step === 1) return {pool:pool.map(group => group.slice())};
  return {ideas: pool[step - 2].slice(0, 5).map(name => ({
    name, say: name.toLowerCase(), meaning:'A working title for ' + name + ' bakery.',
    story:'Picture a commuter carrying a ' + name + ' bread bag onto a ferry.',
    why:'The short name ' + name + ' fits on a small takeaway bag.',
    line:name + ', ready for the crossing.', quote:'Please pick up a loaf from ' + name + '.',
    risk:'Check the spelling of ' + name + ' with regular customers.',
  }))};
};

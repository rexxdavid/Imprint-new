'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const source = readFileSync(__dirname + '/grade448.mjs', 'utf8');
const grade = runInNewContext(source + '\ngrade448', {});
const cases = [
  'Morrow Skin has not launched yet.',
  'We want three shops in five years. We have none today.',
  'Parcel Relay charges forty-five thousand naira a month in Ibadan.',
  'We start in Lagos. Ilorin is only a possibility.',
  'I would rather not discuss the founder\'s background.',
  'Keep the name, refine the logo and replace the packaging.',
];

test('every scripted utterance passes only its own whole-phrase check', () => {
  cases.forEach((phrase, i) => {
    const id = i + 1;
    const result = grade(id, phrase);
    assert.equal(result.match, true);
    assert.ok(Object.keys(result.checks).length >= 2);
    assert.ok(Object.values(result.checks).every(v => v === true));
    assert.equal(grade(id, cases[(i + 1) % cases.length]).match, false);
    assert.equal(grade(id, phrase.slice(0, -5)).match, false);
    assert.equal(grade(id, 'No. ' + phrase).match, false);
    assert.equal(grade(id, phrase + ' Actually, the opposite.').match, false);
  });
});

test('spoken contractions, punctuation, number and currency formatting preserve the facts', () => {
  assert.ok(grade(1, 'MORROW Skin hasn’t launched yet!').match);
  assert.ok(grade(2, "We want 3 shops in 5 years, we've none today.").match);
  assert.ok(grade(5, 'I’d rather not discuss the founder’s background.').match);
  assert.ok(grade(6, 'Keep the name, refine the logo, and replace the packaging.').match);
  for (const amount of ['forty five thousand naira', '45 thousand naira', '₦45,000',
    '45,000 Naira', 'NGN 45000', '45000 NGN', '₦45,000.00']) {
    assert.ok(grade(3, 'Parcel Relay charges ' + amount + ' a month in Ibadan.').match, amount);
  }
});

test('substitutions fail and identify the missing detail without returning the input', () => {
  for (const [id, from, to, field] of [
    [1, 'not ', '', 'launchNegated'], [1, 'Morrow', 'Tomorrow', 'brand'],
    [2, 'three', 'thirteen', 'ambition'], [2, 'five', 'fifty', 'horizon'],
    [2, 'none', 'one', 'present'], [3, 'Ibadan', 'Ibadan North', null],
    [3, 'a month', 'a year', 'period'], [3, 'naira', 'dollars', 'charge'],
    [4, 'only a possibility', 'certain', 'possibility'], [4, 'Lagos', 'Abuja', 'start'],
    [5, 'not ', '', 'refusal'], [5, 'background', 'history', 'boundary'],
    [6, 'refine the logo', 'replace the logo', 'refine'], [6, 'Keep', 'Replace', 'keep'],
  ]) {
    const result = grade(id, cases[id - 1].replace(from, to));
    assert.equal(result.match, false, field);
    if (field) assert.equal(result.checks[field], false, field);
    assert.ok(Object.values(result.checks).every(v => typeof v === 'boolean'));
  }
  for (const amount of ['45,000', '₦4,500', '₦450,000', '₦45,000.25', '-45000 naira', '45.000 naira']) {
    assert.equal(grade(3, 'Parcel Relay charges ' + amount + ' a month in Ibadan.').match, false, amount);
  }
});

test('malformed input fails closed without coercion or disclosure', () => {
  for (const id of [0, 7, 1.2, NaN, '1', null, '__proto__']) assert.equal(grade(id, cases[0]).match, false);
  for (const value of [null, '', {}, {toString() { throw Error('no coercion'); }},
    ' '.repeat(513) + cases[0], 'private-synthetic-value']) {
    const result = grade(1, value);
    assert.equal(result.match, false);
    assert.ok(!JSON.stringify(result).includes('private-synthetic-value'));
  }
});

const assert = require('assert');
const VotingSystem = require('./server/systems/VotingSystem');

const voting = new VotingSystem();

function tally(votes) {
  return voting.tallyVotes('TEST', { votes });
}

const cases = [
  {
    name: 'skip majority prevents minority ejection',
    votes: { a: 'skip', b: 'skip', c: 'player-1' },
    expected: { ejected: null, tie: false, skipped: true },
  },
  {
    name: 'skip tied with a player ejects nobody',
    votes: { a: 'skip', b: 'player-1' },
    expected: { ejected: null, tie: true, skipped: false },
  },
  {
    name: 'two players tied ejects nobody',
    votes: { a: 'player-1', b: 'player-2' },
    expected: { ejected: null, tie: true, skipped: false },
  },
  {
    name: 'clear player majority ejects that player',
    votes: { a: 'player-1', b: 'player-1', c: 'skip' },
    expected: { ejected: 'player-1', tie: false, skipped: false },
  },
  {
    name: 'no votes is treated as a skipped result',
    votes: {},
    expected: { ejected: null, tie: false, skipped: true },
  },
];

for (const testCase of cases) {
  const result = tally(testCase.votes);
  assert.deepStrictEqual(
    { ejected: result.ejected, tie: result.tie, skipped: result.skipped },
    testCase.expected,
    testCase.name,
  );
  console.log(`PASS - ${testCase.name}`);
}

console.log(`ALL VOTING TESTS PASSED (${cases.length}/${cases.length})`);

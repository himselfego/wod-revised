import type { BotchRule, RollKind } from '../config';

import filter from 'lodash/filter';
import map from 'lodash/map';
import size from 'lodash/size';
import sortBy from 'lodash/sortBy';

interface OutcomeOptions {
  botchRule?: BotchRule;
  doubleTens?: boolean;
  rollKind?: RollKind;
}

interface PoolDie {
  face: number;
  hit: boolean;
  one: boolean;
}

interface PoolOutcome {
  dice: PoolDie[];
  extraDice: PoolDie[];
  successes: number;
  verdict: RollVerdict;
}

type RollVerdict = 'botch' | 'failure' | 'success';

const toDie = (difficulty: number, face: number): PoolDie => ({
  face,
  hit: face >= difficulty,
  one: face === 1,
});

const toExtraDie = (difficulty: number, face: number): PoolDie => ({
  face,
  hit: face >= difficulty,
  one: false,
});

const verdictOf = (
  hits: number,
  ones: number,
  successes: number,
  botchRule: BotchRule,
): RollVerdict => {
  if (successes > 0) {
    return 'success';
  }

  if (botchRule === 'secondEdition') {
    return ones > hits ? 'botch' : 'failure';
  }

  if (hits === 0 && ones > 0) {
    return 'botch';
  }

  return 'failure';
};

const resolvePoolOutcome = (
  faces: readonly number[],
  difficulty: number,
  willSpendWillpower = false,
  extraFaces: readonly number[] = [],
  autoSuccesses = 0,
  options: OutcomeOptions = {},
): PoolOutcome => {
  const { botchRule = 'revised', doubleTens = false, rollKind = 'standard' } = options;

  // В Revised на бросках урона и поглощения единицы не отменяют успехи и не дают провала.
  if (rollKind !== 'standard') {
    const dice = map(sortBy(faces), face => toExtraDie(difficulty, face));
    const successes = size(filter(dice, 'hit')) + autoSuccesses;

    return {
      dice,
      extraDice: [],
      successes,
      verdict: successes > 0 ? 'success' : 'failure',
    };
  }

  const dice = map(sortBy(faces), face => toDie(difficulty, face));
  const extraDice = map(sortBy(extraFaces), face => toExtraDie(difficulty, face));
  const doubleTenHits = doubleTens ? size(filter(dice, die => die.hit && die.face === 10)) : 0;
  const hits = size(filter(dice, 'hit')) + doubleTenHits;
  const ones = size(filter(dice, 'one'));
  const extraHits = size(filter(extraDice, 'hit'));
  // Автоуспехи, как и Сила воли, не сгорают от единиц и не дают провала.
  const successes = Math.max(hits - ones, 0) + extraHits + (willSpendWillpower ? 1 : 0) + autoSuccesses;

  return {
    dice,
    extraDice,
    successes,
    verdict: verdictOf(hits, ones, successes, botchRule),
  };
};

export type {
  OutcomeOptions,
  PoolDie,
  PoolOutcome,
  RollVerdict,
};
export {
  resolvePoolOutcome,
};

import type { RollKind } from '../config';
import type { PoolKind } from './pool';

import every from 'lodash/every';
import includes from 'lodash/includes';
import isNil from 'lodash/isNil';

import { woundLevel } from '../effects/wound/wound';

interface RollWound {
  blocked: boolean;
  labelKey: string | undefined;
  penalty: number;
}

const SOUL_POOL_KINDS: readonly PoolKind[] = ['humanity', 'virtue', 'willpower'];

const NO_WOUND: RollWound = {
  blocked: false,
  labelKey: undefined,
  penalty: 0,
};

const isWoundImmunePool = (
  parts: ReadonlyArray<{ kind: PoolKind }>,
  rollKind: RollKind = 'standard',
  shouldApplyOnSoul = false,
): boolean => {
  if (rollKind !== 'standard') {
    return true;
  }

  if (shouldApplyOnSoul || parts.length === 0) {
    return false;
  }

  return every(parts, part => includes(SOUL_POOL_KINDS, part.kind));
};

const rollWound = (boxes: readonly string[]): RollWound => {
  const level = woundLevel(boxes);

  if (isNil(level) || level.penalty === 0) {
    return { ...NO_WOUND };
  }

  if (level.penalty === undefined) {
    return {
      blocked: true,
      labelKey: undefined,
      penalty: 0,
    };
  }

  return {
    blocked: false,
    labelKey: `WOD.Health.${level.id}`,
    penalty: level.penalty,
  };
};

const rollWoundForPool = (
  boxes: readonly string[],
  parts: ReadonlyArray<{ kind: PoolKind }>,
  rollKind: RollKind = 'standard',
  shouldApplyOnSoul = false,
): RollWound => (
  isWoundImmunePool(parts, rollKind, shouldApplyOnSoul)
    ? { ...NO_WOUND }
    : rollWound(boxes)
);

export type {
  RollWound,
};
export {
  isWoundImmunePool,
  rollWound,
  rollWoundForPool,
};

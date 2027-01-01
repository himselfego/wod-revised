import type { AbilityCategory, UnskilledKnowledgeMode } from '../config';
import type { PoolKind, PoolPart } from './pool';

import clamp from 'lodash/clamp';
import filter from 'lodash/filter';
import includes from 'lodash/includes';
import isNil from 'lodash/isNil';
import reject from 'lodash/reject';
import some from 'lodash/some';

import {
  DIFFICULTY_MAX,
  DIFFICULTY_MIN,
  isAbilityCategory,
} from '../config';

const RATED_ABILITY_KINDS: readonly PoolKind[] = ['ability', 'secondaryAbility'];

interface UnskilledPart extends PoolPart {
  category: AbilityCategory;
}

interface UnskilledState {
  blocked: boolean;
  category: AbilityCategory;
  penalty: 0 | 1;
}

const isUnskilledPart = (part: PoolPart): part is UnskilledPart => {
  if (!includes(RATED_ABILITY_KINDS, part.kind)) {
    return false;
  }

  if (part.value !== 0) {
    return false;
  }

  return isAbilityCategory(part.category);
};

const unskilledStateOf = (
  category: AbilityCategory,
  isUnskilledKnowledgeAllowed: boolean,
  knowledgeMode: UnskilledKnowledgeMode = 'block',
): UnskilledState => {
  if (category === 'knowledges') {
    if (knowledgeMode === 'penalty') {
      return {
        blocked: false,
        category,
        penalty: 1,
      };
    }

    if (knowledgeMode === 'allow') {
      return {
        blocked: false,
        category,
        penalty: 0,
      };
    }

    return {
      blocked: !isUnskilledKnowledgeAllowed,
      category,
      penalty: 0,
    };
  }

  if (category === 'skills') {
    return {
      blocked: false,
      category,
      penalty: 1,
    };
  }

  return {
    blocked: false,
    category,
    penalty: 0,
  };
};

const unskilledParts = (parts: readonly PoolPart[]): UnskilledPart[] => filter(parts, isUnskilledPart);

const hasCategory = (
  parts: readonly UnskilledPart[],
  category: AbilityCategory,
): boolean => some(parts, { category });

const hasUnskilledKnowledge = (parts: readonly PoolPart[]): boolean => hasCategory(
  unskilledParts(parts),
  'knowledges',
);

const isBlockedKnowledge = (
  zeros: readonly UnskilledPart[],
  isUnskilledKnowledgeAllowed: boolean,
  knowledgeMode: UnskilledKnowledgeMode,
): boolean => knowledgeMode === 'block' && !isUnskilledKnowledgeAllowed && hasCategory(zeros, 'knowledges');

const resolveUnskilled = (
  parts: readonly PoolPart[],
  isUnskilledKnowledgeAllowed = false,
  knowledgeMode: UnskilledKnowledgeMode = 'block',
): UnskilledState | undefined => {
  const zeros = unskilledParts(parts);

  if (zeros.length === 0) {
    return undefined;
  }

  if (isBlockedKnowledge(zeros, isUnskilledKnowledgeAllowed, knowledgeMode)) {
    return unskilledStateOf('knowledges', false, knowledgeMode);
  }

  const open = reject(zeros, { category: 'knowledges' });

  if (hasCategory(open, 'skills')) {
    return unskilledStateOf('skills', isUnskilledKnowledgeAllowed, knowledgeMode);
  }

  if (knowledgeMode === 'penalty' && hasCategory(zeros, 'knowledges')) {
    return unskilledStateOf('knowledges', isUnskilledKnowledgeAllowed, knowledgeMode);
  }

  if (hasCategory(open, 'talents')) {
    return unskilledStateOf('talents', isUnskilledKnowledgeAllowed, knowledgeMode);
  }

  return unskilledStateOf('knowledges', true, knowledgeMode);
};

const effectiveDifficulty = (declared: number, penalty = 0, min: number = DIFFICULTY_MIN): number => clamp(
  declared + penalty,
  min,
  DIFFICULTY_MAX,
);

const shouldShowSkillPenalty = (
  declared: number,
  unskilled: UnskilledState | undefined,
  min: number = DIFFICULTY_MIN,
): boolean => !isNil(unskilled) && effectiveDifficulty(declared, unskilled.penalty, min) > declared;

export type {
  UnskilledState,
};
export {
  effectiveDifficulty,
  hasUnskilledKnowledge,
  resolveUnskilled,
  shouldShowSkillPenalty,
};

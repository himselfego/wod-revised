import type { AbilitySetId, DamageState, VirtueId } from '../../config';
import type { ResourceId, ResourceState } from './resources';

import assign from 'lodash/assign';
import clamp from 'lodash/clamp';
import filter from 'lodash/filter';
import get from 'lodash/get';
import isEmpty from 'lodash/isEmpty';
import isNumber from 'lodash/isNumber';
import isObject from 'lodash/isObject';
import set from 'lodash/set';

import { packWoundBoxes, TRAIT_MAX } from '../../config';
import { isRecord } from '../../guards';

interface ArchetypeSystem {
  demeanor: string;
  nature: string;
}

interface BloodPoolValue {
  max?: number;
  perTurn?: number;
  value: number;
}

interface CharacterSystem {
  abilities: Record<string, TraitValue>;
  abilitySet: AbilitySetId;
  attributes: {
    appearance: TraitValue;
    charisma: TraitValue;
    dexterity: TraitValue;
    intelligence: TraitValue;
    manipulation: TraitValue;
    perception: TraitValue;
    stamina: TraitValue;
    strength: TraitValue;
    wits: TraitValue;
  };
  biography?: string;
  concept: string;
  experience?: ExperienceValue;
  health: {
    boxes: DamageState[];
    max?: number;
    value?: number;
  };
  money: number;
  readonly traitMax?: number;
  willpower: WillpowerValue;
  canSpendResource?: (id: ResourceId, amount?: number) => boolean;
  getResource?: (id: ResourceId) => ResourceState | undefined;
  spendResource?: (id: ResourceId, amount?: number) => Promise<boolean>;
}

interface ExperienceValue {
  current: number;
  total: number;
}

interface MoralitySystem {
  humanity: number;
  virtues: Record<VirtueId, TraitValue>;
}

interface TraitValue {
  bonus?: number;
  effective?: number;
  value: number;
}

interface WillpowerValue {
  max?: number;
  permanent: number;
  temporary: number;
  value?: number;
}

const MONEY_CENTS = 100;

const roundMoney = (value: number): number => Math.max(0, Math.round(value * MONEY_CENTS) / MONEY_CENTS);

const isBloodPool = (value: unknown): value is BloodPoolValue => (
  isObject(value)
  && 'value' in value
  && isNumber(value.value)
);

const isWillpower = (value: unknown): value is WillpowerValue => (
  isObject(value)
  && 'permanent' in value
  && 'temporary' in value
  && isNumber(value.permanent)
  && isNumber(value.temporary)
);

const hasMorality = (system: unknown): system is MoralitySystem => (
  isObject(system)
  && 'humanity' in system
  && 'virtues' in system
  && isNumber(system.humanity)
  && isObject(system.virtues)
);

const characterTraitMax = (system?: { readonly traitMax?: number }): number => (
  isNumber(system?.traitMax) ? system.traitMax : TRAIT_MAX
);

const traitBonus = (trait: unknown): number => {
  if (!isObject(trait) || !('bonus' in trait) || !isNumber(trait.bonus)) {
    return 0;
  }

  return Math.trunc(trait.bonus);
};

const effectiveTraitRating = (trait: unknown, cap: number = TRAIT_MAX): number => {
  if (!isObject(trait)) {
    return 0;
  }

  if ('effective' in trait && isNumber(trait.effective)) {
    return Math.max(0, Math.trunc(trait.effective));
  }

  const base = 'value' in trait && isNumber(trait.value) ? Math.min(trait.value, cap) : 0;

  return Math.max(0, base + traitBonus(trait));
};

const healthTrackSummary = (boxes: readonly string[]): { max: number; value: number } => {
  const packed = packWoundBoxes(boxes);
  const emptyCount = filter(packed, box => isEmpty(box)).length;

  return {
    max: packed.length,
    value: emptyCount,
  };
};

/**
 * Число из `changed` апдейта: вложенный `{ system: { … } }` или плоский ключ `'system.…'`.
 */
const changedNumber = (changed: Record<string, unknown>, path: string): number | undefined => {
  const nested: unknown = get(changed, path);

  if (isNumber(nested)) {
    return nested;
  }

  const flat = changed[path];

  if (isNumber(flat)) {
    return flat;
  }

  return undefined;
};

/**
 * Полоска токена Foundry редактирует `system.willpower.value` — перекладываем в `temporary`.
 */
const normalizeWillpowerBarUpdate = (changed: Record<string, unknown>): void => {
  if (Object.hasOwn(changed, 'system.willpower.value')) {
    const raw = changed['system.willpower.value'];

    delete changed['system.willpower.value'];

    if (isNumber(raw)) {
      assign(changed, { 'system.willpower.temporary': Math.max(0, Math.round(raw)) });
    }

    return;
  }

  const { system } = changed;

  if (!isRecord(system) || !isRecord(system['willpower']) || !Object.hasOwn(system['willpower'], 'value')) {
    return;
  }

  const { willpower } = system;
  const raw = willpower['value'];

  delete willpower['value'];

  if (isNumber(raw)) {
    willpower['temporary'] = Math.max(0, Math.round(raw));
  }
};

const clampWillpowerChange = (
  current: WillpowerValue,
  changed: Record<string, unknown>,
): void => {
  normalizeWillpowerBarUpdate(changed);

  const nextPermanent = changedNumber(changed, 'system.willpower.permanent');
  const nextTemporary = changedNumber(changed, 'system.willpower.temporary');

  if (nextPermanent === undefined && nextTemporary === undefined) {
    return;
  }

  const permanent = nextPermanent ?? current.permanent;
  const temporary = nextTemporary ?? current.temporary;
  const clamped = Math.min(temporary, permanent);

  if (clamped === temporary) {
    return;
  }

  const flatTemporary = 'system.willpower.temporary';

  if (Object.hasOwn(changed, 'system.willpower.permanent') || Object.hasOwn(changed, flatTemporary)) {
    assign(changed, { [flatTemporary]: clamped });

    return;
  }

  set(changed, 'system.willpower.temporary', clamped);
};

const clampBloodPoolChange = (
  currentValue: number,
  maxValue: number,
  changed: Record<string, unknown>,
  hasGenerationChange = false,
): void => {
  const nextRaw = changedNumber(changed, 'system.bloodPool.value');

  if (nextRaw === undefined && !hasGenerationChange) {
    return;
  }

  const base = nextRaw ?? currentValue;
  const clamped = clamp(Math.round(base), 0, Math.max(0, maxValue));

  if (nextRaw === undefined && clamped === currentValue) {
    return;
  }

  if (nextRaw !== undefined && clamped === nextRaw) {
    return;
  }

  const flatKey = 'system.bloodPool.value';

  if (Object.hasOwn(changed, flatKey)) {
    assign(changed, { [flatKey]: clamped });

    return;
  }

  set(changed, flatKey, clamped);
};

const clampMoneyChange = (changed: Record<string, unknown>): void => {
  const current = changedNumber(changed, 'system.money');

  if (current === undefined) {
    return;
  }

  const next = roundMoney(current);

  if (next === current) {
    return;
  }

  if (Object.hasOwn(changed, 'system.money')) {
    assign(changed, { 'system.money': next });

    return;
  }

  set(changed, 'system.money', next);
};

export type {
  ArchetypeSystem,
  BloodPoolValue,
  CharacterSystem,
  ExperienceValue,
  MoralitySystem,
  TraitValue,
  WillpowerValue,
};
export {
  changedNumber,
  characterTraitMax,
  clampBloodPoolChange,
  clampMoneyChange,
  clampWillpowerChange,
  effectiveTraitRating,
  hasMorality,
  healthTrackSummary,
  isBloodPool,
  isWillpower,
  normalizeWillpowerBarUpdate,
  roundMoney,
  traitBonus,
};

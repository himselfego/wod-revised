import { describe, expect, it } from 'vitest';

import {
  abilitiesForHost,
  ABILITY_SETS,
  defaultAbilitySetFor,
  defaultVampireGenerationFor,
  difficultiesFor,
  isDifficulty,
  vampireBloodPerTurn,
  vampireBloodPoolMax,
  vampireGenerationLimits,
  vampireTraitMax,
} from '../../config';
import { hasEnoughResource, isResourceId } from './resources';
import {
  characterTraitMax,
  clampBloodPoolChange,
  clampMoneyChange,
  clampWillpowerChange,
  effectiveTraitRating,
  hasMorality,
  healthTrackSummary,
  traitBonus,
} from './rules';

describe('vampire generation limits', () => {
  it.each([
    [15, 5, 10, 1],
    [13, 5, 10, 1],
    [12, 5, 11, 1],
    [10, 5, 13, 1],
    [9, 5, 14, 2],
    [8, 5, 15, 3],
    [7, 6, 20, 4],
    [6, 7, 30, 6],
    [5, 8, 40, 8],
    [4, 9, 50, 10],
    [3, 10, 100, 20],
  ])('generation %i gives traitMax=%i, bloodMax=%i, perTurn=%i', (generation, trait, bloodMax, perTurn) => {
    expect(vampireTraitMax(generation)).toBe(trait);
    expect(vampireBloodPoolMax(generation)).toBe(bloodMax);
    expect(vampireBloodPerTurn(generation)).toBe(perTurn);
    expect(vampireGenerationLimits(generation)).toStrictEqual({
      bloodMax,
      bloodPerTurn: perTurn,
      traitMax: trait,
    });
  });

  it('clamps out-of-range and non-finite generations safely', () => {
    expect(vampireTraitMax(1)).toBe(10);
    expect(vampireTraitMax(20)).toBe(5);
    expect(vampireTraitMax(Infinity)).toBe(5);
    expect(vampireTraitMax(NaN)).toBe(5);
    expect(vampireBloodPoolMax(Infinity)).toBe(10);
    expect(vampireBloodPerTurn(NaN)).toBe(1);
  });

  it('clamps bloodPool updates and re-clamps when generation lowers blood max', () => {
    const overMax: Record<string, unknown> = { 'system.bloodPool.value': 25 };

    clampBloodPoolChange(8, 10, overMax);

    expect(overMax['system.bloodPool.value']).toBe(10);

    const genDowngrade: Record<string, unknown> = { system: { generation: 13 } };

    clampBloodPoolChange(18, 10, genDowngrade, true);

    expect(genDowngrade).toStrictEqual({ system: { bloodPool: { value: 10 }, generation: 13 } });
  });
});

describe('era and difficulty config', () => {
  it('picks ability sets by era, splat and unified override', () => {
    expect(defaultAbilitySetFor('mortal', 'modern')).toBe('revised-modern');
    expect(defaultAbilitySetFor('vampire', 'dark-ages')).toBe('dark-ages');
    expect(defaultAbilitySetFor('vampire', 'modern', 'dark-ages')).toBe('dark-ages');
  });

  it('uses generation 13 in modern and 12 in dark ages', () => {
    expect(defaultVampireGenerationFor('modern')).toBe(13);
    expect(defaultVampireGenerationFor('dark-ages')).toBe(12);
  });

  it('supports minimum difficulty 2 or 3', () => {
    expect(difficultiesFor(3)).toStrictEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect(difficultiesFor(2)).toStrictEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(isDifficulty(2, 3)).toBe(false);
    expect(isDifficulty(2, 2)).toBe(true);
  });
});

describe('character rules', () => {
  it('falls back to human traitMax when unset', () => {
    expect(characterTraitMax()).toBe(5);
    expect(characterTraitMax({})).toBe(5);
    expect(characterTraitMax({ traitMax: 7 })).toBe(7);
  });

  it('computes derived effective trait ratings and bonuses', () => {
    expect(effectiveTraitRating({ bonus: 2, value: 5 }, 5)).toBe(7);
    expect(effectiveTraitRating({ bonus: -4, value: 2 }, 5)).toBe(0);
    expect(effectiveTraitRating({ bonus: 3, effective: 6, value: 3 }, 5)).toBe(6);
    expect(traitBonus({ bonus: -2, value: 3 })).toBe(-2);
    expect(traitBonus({ value: 3 })).toBe(0);
  });

  it('summarizes health remaining boxes for token bars', () => {
    expect(healthTrackSummary([])).toStrictEqual({ max: 7, value: 7 });
    expect(healthTrackSummary(['bashing', 'lethal'])).toStrictEqual({ max: 7, value: 5 });
    expect(healthTrackSummary(['bashing', '', '', '', '', '', '', ''])).toStrictEqual({ max: 8, value: 7 });
  });

  it('detects morality fields on plain and class-like systems', () => {
    expect(hasMorality({ humanity: 7, virtues: {} })).toBe(true);
    expect(hasMorality({ willpower: { permanent: 5, temporary: 5 } })).toBe(false);
    expect(hasMorality(undefined)).toBe(false);
  });

  it('clamps temporary willpower to permanent on updates', () => {
    const nested: Record<string, unknown> = { system: { willpower: { permanent: 4 } } };

    clampWillpowerChange({ permanent: 6, temporary: 6 }, nested);

    expect(nested).toStrictEqual({ system: { willpower: { permanent: 4, temporary: 4 } } });
  });

  it('maps token bar willpower.value updates onto willpower.temporary', () => {
    const flat: Record<string, unknown> = { 'system.willpower.value': 8 };

    clampWillpowerChange({ permanent: 5, temporary: 3 }, flat);

    expect(flat).toStrictEqual({ 'system.willpower.temporary': 5 });

    const nested: Record<string, unknown> = { system: { willpower: { value: 2 } } };

    clampWillpowerChange({ permanent: 5, temporary: 4 }, nested);

    expect(nested).toStrictEqual({ system: { willpower: { temporary: 2 } } });
  });

  it('rounds and clamps negative money changes', () => {
    const changed: Record<string, unknown> = { 'system.money': -12.345 };

    clampMoneyChange(changed);

    expect(changed['system.money']).toBe(0);
  });

  it('validates resource ids and balances', () => {
    expect(isResourceId('willpower')).toBe(true);
    expect(isResourceId('blood')).toBe(true);
    expect(isResourceId('mana')).toBe(false);
    expect(hasEnoughResource({ current: 2, max: 5 }, 2)).toBe(true);
    expect(hasEnoughResource({ current: 1, max: 5 }, 2)).toBe(false);
    expect(hasEnoughResource(undefined, 1)).toBe(false);
  });
});

describe('abilitiesForHost', () => {
  it('returns the host ability set when present', () => {
    expect(abilitiesForHost({ system: { abilitySet: 'dark-ages' } })).toStrictEqual(ABILITY_SETS['dark-ages']);
  });

  it('returns the union of all sets for unowned items', () => {
    const all = abilitiesForHost();

    expect(all.skills).toContain('archery');
    expect(all.skills).toContain('firearms');
    expect(all.knowledges).toContain('hearthWisdom');
    expect(all.knowledges).toContain('computer');
  });
});

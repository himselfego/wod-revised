import constant from 'lodash/constant';
import times from 'lodash/times';
import { describe, expect, it } from 'vitest';

import { isWoundImmunePool, rollWound, rollWoundForPool } from './wound';

describe('rollWound', () => {
  it('ignores an empty track and bruised', () => {
    expect(rollWound([])).toStrictEqual({
      blocked: false,
      labelKey: undefined,
      penalty: 0,
    });
    expect(rollWound(['bashing'])).toStrictEqual({
      blocked: false,
      labelKey: undefined,
      penalty: 0,
    });
  });

  it('reads the current level penalty without stacking', () => {
    expect(rollWound(times(2, constant('bashing')))).toStrictEqual({
      blocked: false,
      labelKey: 'WOD.Health.hurt',
      penalty: 1,
    });
    expect(rollWound(times(6, constant('lethal')))).toStrictEqual({
      blocked: false,
      labelKey: 'WOD.Health.crippled',
      penalty: 5,
    });
  });

  it('closes the roll at incapacitated', () => {
    expect(rollWound(times(7, constant('aggravated')))).toStrictEqual({
      blocked: true,
      labelKey: undefined,
      penalty: 0,
    });
  });

  it('ignores wounds on soul pools, damage and soak by default', () => {
    const crippled = times(6, constant('lethal'));
    const incapacitated = times(7, constant('aggravated'));

    expect(isWoundImmunePool([{ kind: 'willpower' }])).toBe(true);
    expect(isWoundImmunePool([{ kind: 'virtue' }, { kind: 'humanity' }])).toBe(true);
    expect(isWoundImmunePool([{ kind: 'attribute' }, { kind: 'willpower' }])).toBe(false);
    expect(isWoundImmunePool([{ kind: 'attribute' }], 'damage')).toBe(true);
    expect(isWoundImmunePool([{ kind: 'attribute' }], 'soak')).toBe(true);

    expect(rollWoundForPool(incapacitated, [{ kind: 'willpower' }])).toStrictEqual({
      blocked: false,
      labelKey: undefined,
      penalty: 0,
    });
    expect(rollWoundForPool(crippled, [{ kind: 'willpower' }], 'standard', true)).toStrictEqual({
      blocked: false,
      labelKey: 'WOD.Health.crippled',
      penalty: 5,
    });
    expect(rollWoundForPool(incapacitated, [{ kind: 'attribute' }], 'soak')).toStrictEqual({
      blocked: false,
      labelKey: undefined,
      penalty: 0,
    });
  });
});

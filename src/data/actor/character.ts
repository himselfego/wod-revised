import type { AbilitySetId, DamageState } from '../../config';
import type { ResourceId, ResourceState } from './resources';

import constant from 'lodash/constant';
import filter from 'lodash/filter';
import forEach from 'lodash/forEach';
import fromPairs from 'lodash/fromPairs';
import get from 'lodash/get';
import isArray from 'lodash/isArray';
import isNumber from 'lodash/isNumber';
import isObject from 'lodash/isObject';
import isString from 'lodash/isString';
import map from 'lodash/map';
import set from 'lodash/set';
import times from 'lodash/times';

import {
  ABILITY_IDS,
  ABILITY_SET_IDS,
  DEFAULT_ABILITY_SET_ID,
  defaultAbilitySetFor,
  HEALTH_LEVELS,
  isAbilitySetId,
  TRAIT_CEILING,
  TRAIT_MAX,
  WILLPOWER_MAX,
} from '../../config';
import { isRecord } from '../../guards';
import { unifiedAbilitySet, worldEraId } from '../../settings';
import { hasEnoughResource } from './resources';
import {
  clampMoneyChange,
  clampWillpowerChange,
  healthTrackSummary,
  isWillpower,
  roundMoney,
} from './rules';
import { traitField } from './schema';

const emptyHealthBoxes = (): DamageState[] => times(HEALTH_LEVELS.length, constant<DamageState>(''));

const prepareTraitMapBase = (group: unknown, cap: number): void => {
  if (!isRecord(group)) {
    return;
  }

  forEach(group, (entry) => {
    if (!isRecord(entry) || !isNumber(entry['value'])) {
      return;
    }

    const next = Math.min(entry['value'], cap);

    if (next !== entry['value']) {
      set(entry, 'value', next);
    }

    set(entry, 'bonus', 0);
  });
};

const prepareTraitMapDerived = (group: unknown): void => {
  if (!isRecord(group)) {
    return;
  }

  forEach(group, (entry) => {
    if (!isRecord(entry) || !isNumber(entry['value'])) {
      return;
    }

    const rawBonus = entry['bonus'];
    const bonus = isNumber(rawBonus) ? Math.trunc(rawBonus) : 0;

    set(entry, 'bonus', bonus);
    set(entry, 'effective', Math.max(0, entry['value'] + bonus));
  });
};

const hasExplicitField = (data: Record<string, unknown>, key: string): boolean => (
  Object.hasOwn(data, `system.${key}`)
  || (isRecord(data['system']) && Object.hasOwn(data['system'], key))
);

const actorParentOf = (parent: FoundryActor | FoundryItem | null | undefined): FoundryActor | undefined => {
  if (!isObject(parent) || !('documentName' in parent)) {
    return undefined;
  }

  return parent;
};

/**
 * Абстрактная база игровых сплатов WoD Revised.
 * Не регистрируется в `system.json` и `CONFIG.Actor.dataModels` — создать такого актора в Foundry нельзя.
 */
abstract class CharacterDataModel extends foundry.abstract.TypeDataModel {
  public static defaultAbilitySet: AbilitySetId = DEFAULT_ABILITY_SET_ID;

  public static override defineSchema(): Record<string, unknown> {
    const { ArrayField, HTMLField, NumberField, SchemaField, StringField } = foundry.data.fields;

    return {
      abilities: new SchemaField(
        fromPairs(map(ABILITY_IDS, (id): [string, object] => [id, traitField(0, TRAIT_CEILING)])),
      ),
      abilitySet: new StringField({
        choices: ABILITY_SET_IDS,
        initial: this.defaultAbilitySet,
        required: true,
      }),
      attributes: new SchemaField({
        appearance: traitField(1, TRAIT_CEILING),
        charisma: traitField(1, TRAIT_CEILING),
        dexterity: traitField(1, TRAIT_CEILING),
        intelligence: traitField(1, TRAIT_CEILING),
        manipulation: traitField(1, TRAIT_CEILING),
        perception: traitField(1, TRAIT_CEILING),
        stamina: traitField(1, TRAIT_CEILING),
        strength: traitField(1, TRAIT_CEILING),
        wits: traitField(1, TRAIT_CEILING),
      }),
      biography: new HTMLField({ initial: '', required: true }),
      concept: new StringField({ initial: '', required: true }),
      experience: new SchemaField({
        current: new NumberField({
          initial: 0,
          integer: true,
          min: 0,
          required: true,
        }),
        total: new NumberField({
          initial: 0,
          integer: true,
          min: 0,
          required: true,
        }),
      }),
      health: new SchemaField({
        boxes: new ArrayField(
          new StringField({
            blank: true,
            choices: ['bashing', 'lethal', 'aggravated'],
            initial: '',
            required: true,
          }),
          {
            initial: emptyHealthBoxes,
            required: true,
          },
        ),
      }),
      money: new NumberField({
        initial: 0,
        min: 0,
        required: true,
      }),
      willpower: new SchemaField({
        permanent: new NumberField({
          initial: 3,
          integer: true,
          max: WILLPOWER_MAX,
          min: 0,
          required: true,
        }),
        temporary: new NumberField({
          initial: 3,
          integer: true,
          max: WILLPOWER_MAX,
          min: 0,
          required: true,
        }),
      }),
    };
  }

  public override async _preCreate(
    data: Record<string, unknown>,
    options: Record<string, unknown>,
    user: unknown,
  ): Promise<boolean | undefined> {
    if (!hasExplicitField(data, 'abilitySet')) {
      const actor = actorParentOf(this.parent);
      const nextSet = defaultAbilitySetFor(actor?.type, worldEraId(), unifiedAbilitySet());

      if (isAbilitySetId(nextSet)) {
        this.updateSource({ abilitySet: nextSet });
      }
    }

    return super._preCreate(data, options, user);
  }

  public override async _preUpdate(
    changed: Record<string, unknown>,
    options: Record<string, unknown>,
    user: unknown,
  ): Promise<boolean | undefined> {
    clampMoneyChange(changed);

    const willpower = Reflect.get(this, 'willpower');

    if (isWillpower(willpower)) {
      clampWillpowerChange(willpower, changed);
    }

    return super._preUpdate(changed, options, user);
  }

  public canSpendResource(id: ResourceId, amount = 1): boolean {
    return hasEnoughResource(this.getResource(id), amount);
  }

  public getResource(id: ResourceId): ResourceState | undefined {
    if (id !== 'willpower') {
      return undefined;
    }

    const willpower = Reflect.get(this, 'willpower');

    if (!isWillpower(willpower)) {
      return undefined;
    }

    return {
      current: willpower.temporary,
      max: willpower.permanent,
    };
  }

  public override prepareBaseData(): void {
    const cap = this.resolveTraitMax();

    set(this, 'traitMax', cap);
    prepareTraitMapBase(Reflect.get(this, 'attributes'), cap);
    prepareTraitMapBase(Reflect.get(this, 'abilities'), cap);

    const willpower = Reflect.get(this, 'willpower');

    if (isWillpower(willpower)) {
      const nextWillpower = Math.min(willpower.temporary, willpower.permanent);

      if (nextWillpower !== willpower.temporary) {
        set(this, 'willpower.temporary', nextWillpower);
      }
    }

    const money = Reflect.get(this, 'money');

    if (!isNumber(money)) {
      return;
    }

    const nextMoney = roundMoney(money);

    if (nextMoney === money) {
      return;
    }

    set(this, 'money', nextMoney);
  }

  public override prepareDerivedData(): void {
    prepareTraitMapDerived(Reflect.get(this, 'attributes'));
    prepareTraitMapDerived(Reflect.get(this, 'abilities'));

    const rawBoxes: unknown = get(this, 'health.boxes');
    const boxes = isArray(rawBoxes) ? filter(rawBoxes, isString) : [];
    const health = healthTrackSummary(boxes);

    set(this, 'health.max', health.max);
    set(this, 'health.value', health.value);

    const willpower = Reflect.get(this, 'willpower');

    if (isWillpower(willpower)) {
      set(this, 'willpower.max', willpower.permanent);
      set(this, 'willpower.value', willpower.temporary);
    }
  }

  public async spendResource(id: ResourceId, amount = 1): Promise<boolean> {
    if (id !== 'willpower' || !this.canSpendResource(id, amount)) {
      return false;
    }

    const actor = actorParentOf(this.parent);
    const state = this.getResource(id);

    if (actor === undefined || state === undefined) {
      return false;
    }

    await actor.update({
      system: {
        willpower: {
          temporary: state.current - amount,
        },
      },
    });

    return true;
  }

  protected resolveTraitMax(): number {
    return TRAIT_MAX;
  }
}

export { CharacterDataModel, hasExplicitField };

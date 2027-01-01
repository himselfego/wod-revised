import type { ResourceId, ResourceState } from '../actor/resources';
import type { ArchetypeSystem, BloodPoolValue, CharacterSystem, MoralitySystem } from '../actor/rules';

import clamp from 'lodash/clamp';
import isNumber from 'lodash/isNumber';
import isObject from 'lodash/isObject';
import set from 'lodash/set';

import {
  BLOOD_POOL_CEILING,
  BLOOD_POOL_INITIAL,
  defaultVampireGenerationFor,
  GENERATION_INITIAL,
  GENERATION_MAX,
  GENERATION_MIN,
  vampireBloodPerTurn,
  vampireBloodPoolMax,
  vampireTraitMax,
} from '../../config';
import { worldEraId } from '../../settings';
import { CharacterDataModel, hasExplicitField } from '../actor/character';
import { changedNumber, clampBloodPoolChange, isBloodPool } from '../actor/rules';
import { archetypesSchema, moralitySchema } from '../actor/schema';

interface VampireSystem extends ArchetypeSystem, CharacterSystem, MoralitySystem {
  bloodPool: BloodPoolValue;
  clan: string;
  generation: number;
  sire: string;
}

const actorParentOf = (parent: FoundryActor | FoundryItem | null | undefined): FoundryActor | undefined => {
  if (!isObject(parent) || !('documentName' in parent)) {
    return undefined;
  }

  return parent;
};

const currentGenerationOf = (model: object): number => {
  const generation: unknown = Reflect.get(model, 'generation');

  return isNumber(generation) ? generation : GENERATION_INITIAL;
};

class VampireDataModel extends CharacterDataModel {
  public static override defineSchema(): Record<string, unknown> {
    const { NumberField, SchemaField, StringField } = foundry.data.fields;

    return {
      ...super.defineSchema(),
      ...archetypesSchema(),
      ...moralitySchema(),
      bloodPool: new SchemaField({
        value: new NumberField({
          initial: BLOOD_POOL_INITIAL,
          integer: true,
          max: BLOOD_POOL_CEILING,
          min: 0,
          required: true,
        }),
      }),
      clan: new StringField({ initial: '', required: true }),
      generation: new NumberField({
        initial: GENERATION_INITIAL,
        integer: true,
        max: GENERATION_MAX,
        min: GENERATION_MIN,
        required: true,
      }),
      sire: new StringField({ initial: '', required: true }),
    };
  }

  public override async _preCreate(
    data: Record<string, unknown>,
    options: Record<string, unknown>,
    user: unknown,
  ): Promise<boolean | undefined> {
    if (!hasExplicitField(data, 'generation')) {
      this.updateSource({ generation: defaultVampireGenerationFor(worldEraId()) });
    }

    return super._preCreate(data, options, user);
  }

  public override async _preUpdate(
    changed: Record<string, unknown>,
    options: Record<string, unknown>,
    user: unknown,
  ): Promise<boolean | undefined> {
    const nextGeneration = changedNumber(changed, 'system.generation');
    const resolvedGeneration = nextGeneration ?? currentGenerationOf(this);
    const maxBlood = vampireBloodPoolMax(resolvedGeneration);
    const bloodPool = Reflect.get(this, 'bloodPool');
    const currentBlood = isBloodPool(bloodPool) ? bloodPool.value : BLOOD_POOL_INITIAL;

    clampBloodPoolChange(currentBlood, maxBlood, changed, nextGeneration !== undefined);

    return super._preUpdate(changed, options, user);
  }

  public override getResource(id: ResourceId): ResourceState | undefined {
    if (id !== 'blood') {
      return super.getResource(id);
    }

    const bloodPool = Reflect.get(this, 'bloodPool');

    if (!isBloodPool(bloodPool)) {
      return undefined;
    }

    const max = vampireBloodPoolMax(currentGenerationOf(this));

    return {
      current: clamp(bloodPool.value, 0, max),
      max,
    };
  }

  public override prepareBaseData(): void {
    super.prepareBaseData();

    const generation = currentGenerationOf(this);
    const max = vampireBloodPoolMax(generation);
    const perTurn = vampireBloodPerTurn(generation);
    const bloodPool = Reflect.get(this, 'bloodPool');

    if (!isBloodPool(bloodPool)) {
      return;
    }

    set(this, 'bloodPool.max', max);
    set(this, 'bloodPool.perTurn', perTurn);

    const clamped = clamp(bloodPool.value, 0, max);

    if (clamped !== bloodPool.value) {
      set(this, 'bloodPool.value', clamped);
    }
  }

  public override prepareDerivedData(): void {
    super.prepareDerivedData();

    const generation = currentGenerationOf(this);

    set(this, 'bloodPool.max', vampireBloodPoolMax(generation));
    set(this, 'bloodPool.perTurn', vampireBloodPerTurn(generation));
  }

  public override async spendResource(id: ResourceId, amount = 1): Promise<boolean> {
    if (id !== 'blood') {
      return super.spendResource(id, amount);
    }

    if (!this.canSpendResource('blood', amount)) {
      return false;
    }

    const actor = actorParentOf(this.parent);
    const state = this.getResource('blood');

    if (actor === undefined || state === undefined) {
      return false;
    }

    await actor.update({
      system: {
        bloodPool: {
          value: state.current - amount,
        },
      },
    });

    return true;
  }

  protected override resolveTraitMax(): number {
    return vampireTraitMax(currentGenerationOf(this));
  }
}

export type { VampireSystem };
export { VampireDataModel };

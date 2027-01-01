import clamp from 'lodash/clamp';
import isNumber from 'lodash/isNumber';
import map from 'lodash/map';

import {
  BLOOD_POOL_INITIAL,
  GENERATION_INITIAL,
  GENERATIONS,
  vampireGenerationLimits,
  vampireTraitMax,
} from '../config';
import { isBloodPool } from '../data/actor/rules';
import { writeElementAttribute } from '../elements/wod-track';
import { MORALITY_TRACK_SYSTEM_KEYS, prepareMoralityContext } from './morality-context';
import { WodActorSheet } from './wod-sheet';

const VAMPIRE_TRACK_KEYS = ['bloodPool'] as const;

const generationOf = (actor: FoundryActor): number => {
  const value: unknown = Reflect.get(actor.system, 'generation');

  return isNumber(value) ? value : GENERATION_INITIAL;
};

const bloodPoolOf = (actor: FoundryActor): { max: number; perTurn: number; value: number } => {
  const generation = generationOf(actor);
  const { bloodMax, bloodPerTurn } = vampireGenerationLimits(generation);
  const raw: unknown = Reflect.get(actor.system, 'bloodPool');
  const current = isBloodPool(raw) ? raw.value : BLOOD_POOL_INITIAL;

  return {
    max: bloodMax,
    perTurn: bloodPerTurn,
    value: clamp(current, 0, bloodMax),
  };
};

export class VampireActorSheet extends WodActorSheet {
  public static override PARTS = {
    body: { template: 'systems/wod-revised/templates/actor/vampire.hbs' },
  };

  protected override get trackSystemKeys(): readonly string[] {
    return [...super.trackSystemKeys, ...MORALITY_TRACK_SYSTEM_KEYS, ...VAMPIRE_TRACK_KEYS];
  }

  public override async _prepareContext(options: unknown): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    const currentGeneration = generationOf(this.document);
    const bloodPool = bloodPoolOf(this.document);

    return {
      ...context,
      ...prepareMoralityContext(this.document),
      bloodPool,
      generations: map(GENERATIONS, value => ({
        label: game.i18n.format('WOD.Field.generationOption', {
          gen: value,
          max: vampireTraitMax(value),
        }),
        selected: value === currentGeneration,
        value,
      })),
    };
  }

  protected override syncTracks(): void {
    super.syncTracks();

    const { element } = this;
    const blood = bloodPoolOf(this.document);

    for (const track of element.querySelectorAll('wod-blood-pool')) {
      writeElementAttribute(track, 'max', String(blood.max));
      writeElementAttribute(track, 'value', String(blood.value));
    }

    const readout = element.querySelector('.wod-blood-readout');

    if (readout instanceof HTMLElement) {
      readout.textContent = `${blood.value} / ${blood.max}`;
    }
  }
}

import filter from 'lodash/filter';
import isArray from 'lodash/isArray';
import isBoolean from 'lodash/isBoolean';
import isEmpty from 'lodash/isEmpty';
import isString from 'lodash/isString';
import map from 'lodash/map';

import { WOD_STATUS_EFFECTS } from '../config';
import { isRecord } from '../guards';
import { remapSpecializationTargetIds } from '../specialization-links';

const SuperActor = CONFIG.Actor.documentClass;

const CHARACTER_TRACKABLE_ATTRIBUTES = {
  bar: ['health', 'willpower'],
  value: ['experience.current', 'humanity', 'money'],
};

class WodActor extends SuperActor {
  /**
   * Без `save: true` — копия в памяти, как у Foundry: в базу ничего не пишется.
   */
  public override clone(
    data: Record<string, unknown> = {},
    context: Record<string, unknown> = {},
  ): FoundryActor | Promise<FoundryActor> {
    const hasKeepId = Boolean(context['keepId']);
    const hasKeepEmbeddedIds = isBoolean(context['keepEmbeddedIds']) ? context['keepEmbeddedIds'] : hasKeepId;

    if (hasKeepEmbeddedIds || context['save'] !== true) {
      return super.clone(data, context);
    }

    const source = foundry.utils.mergeObject(this.toObject(), data);
    const { items } = source;

    if (!isArray(items)) {
      return super.clone(data, context);
    }

    const idMap = new Map<string, string>();

    for (const raw of items) {
      if (!isRecord(raw) || !isString(raw['_id']) || isEmpty(raw['_id'])) {
        continue;
      }

      const newId = foundry.utils.randomID();

      idMap.set(raw['_id'], newId);
      raw['_id'] = newId;
    }

    remapSpecializationTargetIds(items, idMap);

    if (!hasKeepId) {
      delete source['_id'];
    }

    return SuperActor.create(source, { ...context, keepEmbeddedIds: true });
  }
}

const registerSystemStatuses = (): void => {
  const known = new Set(map(CONFIG.statusEffects, 'id'));
  const additions = filter(WOD_STATUS_EFFECTS, entry => !known.has(entry.id));

  CONFIG.statusEffects = [...CONFIG.statusEffects, ...additions];
};

const registerActorDocument = (): void => {
  CONFIG.Actor.documentClass = WodActor;
  CONFIG.Actor.trackableAttributes = {
    mortal: { ...CHARACTER_TRACKABLE_ATTRIBUTES },
    vampire: {
      bar: [...CHARACTER_TRACKABLE_ATTRIBUTES.bar, 'bloodPool'],
      value: [...CHARACTER_TRACKABLE_ATTRIBUTES.value],
    },
  };
  registerSystemStatuses();
};

export {
  registerActorDocument,
  WodActor,
};

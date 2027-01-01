import map from 'lodash/map';

import { HUMANITY_MAX, TRAIT_MAX, VIRTUE_IDS } from '../config';
import { traitRating } from '../data/traits';

const MORALITY_TRACK_SYSTEM_KEYS = ['humanity', 'virtues'] as const;

const prepareMoralityContext = (actor: FoundryActor): Record<string, unknown> => ({
  humanityMax: HUMANITY_MAX,
  virtues: map(VIRTUE_IDS, key => ({
    key,
    label: `WOD.Virtue.${key}`,
    max: TRAIT_MAX,
    value: traitRating(actor, 'virtue', key),
  })),
});

export {
  MORALITY_TRACK_SYSTEM_KEYS,
  prepareMoralityContext,
};

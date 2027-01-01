import fromPairs from 'lodash/fromPairs';
import map from 'lodash/map';

import {
  HUMANITY_MAX,
  TRAIT_CEILING,
  TRAIT_MAX,
  VIRTUE_IDS,
} from '../../config';

const traitField = (initial: number, max: number = TRAIT_CEILING): object => {
  const { NumberField, SchemaField } = foundry.data.fields;

  return new SchemaField({
    value: new NumberField({
      initial,
      integer: true,
      max,
      min: 0,
      required: true,
    }),
  });
};

const archetypesSchema = (): Record<string, object> => {
  const { StringField } = foundry.data.fields;

  return {
    demeanor: new StringField({ initial: '', required: true }),
    nature: new StringField({ initial: '', required: true }),
  };
};

const moralitySchema = (): Record<string, object> => {
  const { NumberField, SchemaField } = foundry.data.fields;

  return {
    humanity: new NumberField({
      initial: 7,
      integer: true,
      max: HUMANITY_MAX,
      min: 0,
      required: true,
    }),
    virtues: new SchemaField(
      fromPairs(map(VIRTUE_IDS, (id): [string, object] => [id, traitField(1, TRAIT_MAX)])),
    ),
  };
};

export {
  archetypesSchema,
  moralitySchema,
  traitField,
};

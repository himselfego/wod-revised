import type { AbilityCategory } from '../config';
import type { CharacterSystem } from './actor/rules';

import filter from 'lodash/filter';
import get from 'lodash/get';
import includes from 'lodash/includes';
import matches from 'lodash/matches';
import sortBy from 'lodash/sortBy';
import toLower from 'lodash/toLower';

import { characterTraitMax, effectiveTraitRating, hasMorality, traitBonus } from './actor/rules';

const TRAIT_KINDS = [
  'ability',
  'attribute',
  'humanity',
  'secondaryAbility',
  'virtue',
  'willpower',
] as const;

interface TraitHost<Item extends TraitItem = TraitItem> {
  items: {
    contents: readonly Item[];
    get: (id: string) => Item | undefined;
  };
  system: CharacterSystem;
}

interface TraitItem {
  id: string;
  name: string;
  system: {
    category?: string;
    targetId?: string;
    targetKind?: string;
    value?: number;
  };
  type: string;
}

type TraitKind = (typeof TRAIT_KINDS)[number];

const isTraitKind = (value: unknown): value is TraitKind => includes(
  TRAIT_KINDS as readonly unknown[],
  value,
);

const byName = <Item extends TraitItem>(items: readonly Item[]): Item[] => sortBy(items, item => toLower(item.name));

const TRAIT_RATINGS: Record<TraitKind, (host: TraitHost, id: string) => number> = {
  ability: ({ system }, id) => effectiveTraitRating(get(system.abilities, id), characterTraitMax(system)),
  attribute: ({ system }, id) => effectiveTraitRating(get(system.attributes, id), characterTraitMax(system)),
  humanity: ({ system }) => (hasMorality(system) ? Number(system.humanity) : 0),
  secondaryAbility: ({ items, system }, id) => {
    const item = items.get(id);

    if (item?.type !== 'secondaryAbility') {
      return 0;
    }

    return Math.min(Number(get(item.system, 'value', 0)), characterTraitMax(system));
  },
  virtue: ({ system }, id) => (hasMorality(system) ? Number(get(system.virtues, `${id}.value`, 0)) : 0),
  willpower: ({ system }) => Number(system.willpower.permanent),
};

/**
 * Итоговый рейтинг черты (с учётом derived-бонусов от эффектов) для листа, броска и порога спеки.
 * У вторичной `id` — id предмета; у человечности и воли `id` не читается.
 */
const traitRating = (host: TraitHost, kind: TraitKind, id: string): number => TRAIT_RATINGS[kind](host, id);

const traitBaseRating = (host: TraitHost, kind: 'ability' | 'attribute', id: string): number => {
  const map = kind === 'attribute' ? host.system.attributes : host.system.abilities;

  return Math.min(Number(get(map, `${id}.value`, 0)), characterTraitMax(host.system));
};

const traitBonusOf = (host: TraitHost, kind: 'ability' | 'attribute', id: string): number => {
  const map = kind === 'attribute' ? host.system.attributes : host.system.abilities;

  return traitBonus(get(map, id));
};

const secondaryAbilitiesOf = <Item extends TraitItem>(
  items: readonly Item[],
  category: AbilityCategory,
  // eslint-disable-next-line lodash/matches-shorthand -- объектный шорткат lodash не типизируется на дженерике Item
): Item[] => byName(filter(items, matches({ system: { category }, type: 'secondaryAbility' })));

const specializationsOf = <Item extends TraitItem>(
  items: readonly Item[],
  targetKind: string,
  targetId: string,
  // eslint-disable-next-line lodash/matches-shorthand -- объектный шорткат lodash не типизируется на дженерике Item
): Item[] => byName(filter(items, matches({ system: { targetId, targetKind }, type: 'specialization' })));

export type {
  TraitHost,
  TraitItem,
  TraitKind,
};
export {
  isTraitKind,
  secondaryAbilitiesOf,
  specializationsOf,
  TRAIT_KINDS,
  traitBaseRating,
  traitBonusOf,
  traitRating,
};

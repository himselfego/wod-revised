import type { RollKind, SpecializationRule } from '../config';
import type { FormulaView } from './formula';
import type { ActiveModifier } from './modifiers';
import type { OutcomeOptions } from './outcome';
import type { PoolSpecialization } from './specializations';

import concat from 'lodash/concat';
import filter from 'lodash/filter';
import flatMap from 'lodash/flatMap';
import isNil from 'lodash/isNil';
import map from 'lodash/map';
import reject from 'lodash/reject';
import size from 'lodash/size';

import { DIFFICULTY_DEFAULT, isDifficulty } from '../config';
import { traitRating } from '../data/traits';
import {
  botchRule,
  minDifficulty,
  shouldApplyWoundPenaltyOnSoul,
  specializationRule,
  unskilledKnowledgeMode,
} from '../settings';
import { formulaView } from './formula';
import { resolvePoolOutcome } from './outcome';
import { resolvePoolParts } from './pool';
import { resolvePoolSpecialization } from './specializations';
import { resolveUnskilled, shouldShowSkillPenalty } from './unskilled';
import { rollWoundForPool } from './wound';

const CHAT_TEMPLATE = 'systems/wod-revised/templates/chat/pool-roll.hbs';
const INITIATIVE_TEMPLATE = 'systems/wod-revised/templates/chat/initiative-roll.hbs';

interface RollPoolInput {
  actor: FoundryActor;
  bonus?: number;
  difficulty?: number;
  isUnskilledKnowledgeAllowed?: boolean;
  keys: Iterable<string>;
  modifiers?: readonly ActiveModifier[];
  rollKind?: RollKind;
  specializationId?: string;
  willSpendWillpower?: boolean;
}

const facesFromRoll = (roll: Roll): number[] => flatMap(
  roll.terms,
  (term) => {
    const { results } = term;

    if (isNil(results)) {
      return [];
    }

    return map(reject(results, { active: false }), 'result');
  },
);

const tenCount = (faces: readonly number[]): number => size(filter(faces, face => face === 10));

/**
 * Каждая волна — следующий `rollOrder`.
 * Dice So Nice проигрывает их отдельными бросками в том же сообщении. Пул остаётся на 0.
 */
const explodeFromTens = async (
  tens: number,
  rollOrder = 1,
): Promise<{ faces: number[]; rolls: Roll[] }> => {
  if (tens < 1) {
    return {
      faces: [],
      rolls: [],
    };
  }

  const roll = new Roll(`${tens}d10`);

  roll.options = { rollOrder };
  await roll.evaluate();

  const faces = facesFromRoll(roll);
  const nested = await explodeFromTens(tenCount(faces), rollOrder + 1);

  return {
    faces: concat(faces, nested.faces),
    rolls: concat([roll], nested.rolls),
  };
};

const chatContext = (
  view: FormulaView,
  faces: readonly number[],
  extraFaces: readonly number[],
  hasSkillPenalty: boolean,
  outcomeOptions: OutcomeOptions,
): Record<string, unknown> => {
  const { dice, extraDice, successes, verdict } = resolvePoolOutcome(
    faces,
    view.effectiveDifficulty,
    view.willSpendWillpower,
    extraFaces,
    view.autoSuccesses,
    outcomeOptions,
  );

  return {
    ...view,
    dice,
    difficulty: view.effectiveDifficulty,
    extraDice,
    isBotch: verdict === 'botch',
    isFailure: verdict === 'failure',
    shouldShowSkillPenalty: hasSkillPenalty,
    successes,
  };
};

const canSpendWillpower = (actor: FoundryActor): boolean => (
  actor.system.canSpendResource?.('willpower', 1) ?? actor.system.willpower.temporary >= 1
);

const didSpendTemporaryWillpower = async (actor: FoundryActor): Promise<boolean> => {
  if (actor.system.spendResource !== undefined) {
    return actor.system.spendResource('willpower', 1);
  }

  const { temporary } = actor.system.willpower;

  if (temporary < 1) {
    return false;
  }

  await actor.update({
    system: {
      willpower: {
        temporary: temporary - 1,
      },
    },
  });

  return true;
};

const activeSpecFor = (
  actor: FoundryActor,
  poolKeys: ReadonlySet<string>,
  rollKind: RollKind,
  rule: SpecializationRule,
  specializationId: string | undefined,
): PoolSpecialization | undefined => {
  if (rollKind !== 'standard' || rule === 'none') {
    return undefined;
  }

  return resolvePoolSpecialization(actor, poolKeys, specializationId);
};

const resolveSpecializationExplosions = async (
  spec: PoolSpecialization | undefined,
  rule: SpecializationRule,
  faces: readonly number[],
): Promise<{ faces: number[]; rolls: Roll[] }> => {
  if (rule !== 'reroll' || isNil(spec)) {
    return { faces: [], rolls: [] };
  }

  return explodeFromTens(tenCount(faces));
};

const rollPool = async ({
  actor,
  bonus = 0,
  difficulty = DIFFICULTY_DEFAULT,
  isUnskilledKnowledgeAllowed = false,
  keys,
  modifiers = [],
  rollKind = 'standard',
  specializationId,
  willSpendWillpower = false,
}: RollPoolInput): Promise<void> => {
  const minDiff = minDifficulty();
  const poolKeys = new Set(keys);
  const parts = resolvePoolParts(actor, poolKeys);
  const unskilled = rollKind === 'standard'
    ? resolveUnskilled(parts, isUnskilledKnowledgeAllowed, unskilledKnowledgeMode())
    : undefined;
  const wound = rollWoundForPool(actor.system.health.boxes, parts, rollKind, shouldApplyWoundPenaltyOnSoul());

  if (unskilled?.blocked || wound.blocked) {
    return;
  }

  const declared = isDifficulty(difficulty, minDiff) ? difficulty : DIFFICULTY_DEFAULT;
  const specRule = specializationRule();
  const spec = activeSpecFor(actor, poolKeys, rollKind, specRule, specializationId);
  const isSpent = rollKind === 'standard' && willSpendWillpower
    ? await didSpendTemporaryWillpower(actor)
    : false;
  const view = formulaView({
    adjust: bonus,
    bonusLabel: game.i18n.localize('WOD.Roll.bonus'),
    declared,
    minDifficulty: minDiff,
    modifiers,
    parts,
    penalty: unskilled?.penalty ?? 0,
    penaltyLabel: game.i18n.localize('WOD.Roll.penalty'),
    specialization: spec?.label,
    willSpendWillpower: isSpent,
    woundLabel: isNil(wound.labelKey) ? undefined : game.i18n.localize(wound.labelKey),
    woundPenalty: wound.penalty,
  });
  const roll = new Roll(`${view.poolTotal}d10`);

  await roll.evaluate();

  const faces = facesFromRoll(roll);
  const exploded = await resolveSpecializationExplosions(spec, specRule, faces);
  const content = await foundry.applications.handlebars.renderTemplate(
    CHAT_TEMPLATE,
    chatContext(
      view,
      faces,
      exploded.faces,
      shouldShowSkillPenalty(declared, unskilled, minDiff),
      {
        botchRule: botchRule(),
        doubleTens: !isNil(spec) && specRule === 'double',
        rollKind,
      },
    ),
  );

  await ChatMessage.create({
    content,
    rolls: concat([roll], exploded.rolls),
    sound: CONFIG.sounds.dice,
    speaker: ChatMessage.getSpeaker({ actor }),
  });
};

const rollInitiative = async (actor: FoundryActor): Promise<void> => {
  const modifier = traitRating(actor, 'attribute', 'dexterity') + traitRating(actor, 'attribute', 'wits');
  const roll = new Roll(`1d10 + ${modifier}`);

  await roll.evaluate();

  const [die = 0] = facesFromRoll(roll);
  const total = die + modifier;
  const content = await foundry.applications.handlebars.renderTemplate(
    INITIATIVE_TEMPLATE,
    {
      die,
      label: game.i18n.localize('WOD.Field.initiative'),
      modifier,
      total,
    },
  );

  await ChatMessage.create({
    content,
    rolls: [roll],
    sound: CONFIG.sounds.dice,
    speaker: ChatMessage.getSpeaker({ actor }),
  });
};

export {
  canSpendWillpower,
  INITIATIVE_TEMPLATE,
  rollInitiative,
  rollPool,
};

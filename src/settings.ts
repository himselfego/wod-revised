import type {
  AbilitySetId,
  BotchRule,
  EraConfig,
  EraId,
  ShowWoundIconsMode,
  SpecializationRule,
  TargetDifficultyMode,
  UnskilledKnowledgeMode,
} from './config';

import fromPairs from 'lodash/fromPairs';
import isBoolean from 'lodash/isBoolean';
import isString from 'lodash/isString';
import map from 'lodash/map';

import {
  ABILITY_SET_IDS,
  BOTCH_RULES,
  DEFAULT_ERA_ID,
  DIFFICULTY_ABSOLUTE_MIN,
  DIFFICULTY_MIN,
  ERA_CONFIGS,
  ERA_IDS,
  isAbilitySetId,
  isBotchRule,
  isEraId,
  isShowWoundIconsMode,
  isSpecializationRule,
  isTargetDifficultyMode,
  isUnskilledKnowledgeMode,
  SHOW_WOUND_ICONS_MODES,
  SPECIALIZATION_RULES,
  TARGET_DIFFICULTY_MODES,
  UNSKILLED_KNOWLEDGE_MODES,
} from './config';

const SYSTEM_ID = 'wod-revised';

const rerenderActorSheets = (): void => {
  for (const actor of game.actors.contents) {
    if (actor.sheet?.rendered) {
      void actor.sheet.render({ force: true });
    }
  }
};

const readSetting = (key: string): unknown => {
  try {
    return game.settings?.get(SYSTEM_ID, key);
  } catch {
    return undefined;
  }
};

const choicesOf = (prefix: string, ids: readonly string[]): Record<string, string> => fromPairs(
  map(ids, (id): [string, string] => [id, `${prefix}.${id}`]),
);

const worldEraId = (): EraId => {
  const value = readSetting('era');

  return isEraId(value) ? value : DEFAULT_ERA_ID;
};

const worldEra = (): EraConfig => ERA_CONFIGS[worldEraId()];

const chronicleName = (): string => {
  const value = readSetting('chronicle');

  return isString(value) ? value : '';
};

const shouldShowMoney = (): boolean => {
  const value = readSetting('showMoney');

  return isBoolean(value) ? value : true;
};

const currencySymbol = (): string => {
  const value = readSetting('currencySymbol');

  return isString(value) ? value : worldEra().defaultCurrency;
};

const unifiedAbilitySet = (): '' | AbilitySetId => {
  const value = readSetting('unifiedAbilitySet');

  return isAbilitySetId(value) ? value : '';
};

const specializationRule = (): SpecializationRule => {
  const value = readSetting('specializationRule');

  return isSpecializationRule(value) ? value : 'reroll';
};

const botchRule = (): BotchRule => {
  const value = readSetting('botchRule');

  return isBotchRule(value) ? value : 'revised';
};

const unskilledKnowledgeMode = (): UnskilledKnowledgeMode => {
  const value = readSetting('unskilledKnowledge');

  return isUnskilledKnowledgeMode(value) ? value : 'block';
};

const minDifficulty = (): number => (
  readSetting('minDifficulty') === DIFFICULTY_ABSOLUTE_MIN ? DIFFICULTY_ABSOLUTE_MIN : DIFFICULTY_MIN
);

const shouldApplyWoundPenaltyOnSoul = (): boolean => {
  const value = readSetting('woundPenaltyOnSoul');

  return isBoolean(value) ? value : false;
};

const targetDifficultyMode = (): TargetDifficultyMode => {
  const value = readSetting('targetDifficultyMode');

  return isTargetDifficultyMode(value) ? value : 'observer';
};

const showWoundIcons = (): ShowWoundIconsMode => {
  const value = readSetting('showWoundIcons');

  return isShowWoundIconsMode(value) ? value : 'all';
};

const shouldShiftQuickRoll = (): boolean => {
  const value = readSetting('shiftQuickRoll');

  return isBoolean(value) ? value : true;
};

const shouldShowLevelTooltips = (): boolean => {
  const value = readSetting('showLevelTooltips');

  return isBoolean(value) ? value : true;
};

const shouldShowPortraitWoundVignette = (): boolean => {
  const value = readSetting('portraitWoundVignette');

  return isBoolean(value) ? value : true;
};

const registerSettings = (): void => {
  const { settings } = game;

  if (!settings) {
    return;
  }

  settings.register(SYSTEM_ID, 'era', {
    choices: choicesOf('WOD.Era', ERA_IDS),
    config: true,
    default: DEFAULT_ERA_ID,
    hint: 'WOD.Settings.era.hint',
    name: 'WOD.Settings.era.name',
    scope: 'world',
    type: String,
    onChange: rerenderActorSheets,
  });

  settings.register(SYSTEM_ID, 'chronicle', {
    config: true,
    default: '',
    hint: 'WOD.Settings.chronicle.hint',
    name: 'WOD.Settings.chronicle.name',
    scope: 'world',
    type: String,
    onChange: rerenderActorSheets,
  });

  settings.register(SYSTEM_ID, 'showMoney', {
    config: true,
    default: true,
    hint: 'WOD.Settings.showMoney.hint',
    name: 'WOD.Settings.showMoney.name',
    scope: 'world',
    type: Boolean,
    onChange: rerenderActorSheets,
  });

  settings.register(SYSTEM_ID, 'currencySymbol', {
    config: true,
    default: '$',
    hint: 'WOD.Settings.currencySymbol.hint',
    name: 'WOD.Settings.currencySymbol.name',
    scope: 'world',
    type: String,
    onChange: rerenderActorSheets,
  });

  settings.register(SYSTEM_ID, 'unifiedAbilitySet', {
    choices: {
      '': 'WOD.Settings.unifiedAbilitySet.byEra',
      ...choicesOf('WOD.AbilitySet', ABILITY_SET_IDS),
    },
    config: true,
    default: '',
    hint: 'WOD.Settings.unifiedAbilitySet.hint',
    name: 'WOD.Settings.unifiedAbilitySet.name',
    scope: 'world',
    type: String,
  });

  settings.register(SYSTEM_ID, 'specializationRule', {
    choices: choicesOf('WOD.Settings.specializationRule.choice', SPECIALIZATION_RULES),
    config: true,
    default: 'reroll',
    hint: 'WOD.Settings.specializationRule.hint',
    name: 'WOD.Settings.specializationRule.name',
    scope: 'world',
    type: String,
  });

  settings.register(SYSTEM_ID, 'botchRule', {
    choices: choicesOf('WOD.Settings.botchRule.choice', BOTCH_RULES),
    config: true,
    default: 'revised',
    hint: 'WOD.Settings.botchRule.hint',
    name: 'WOD.Settings.botchRule.name',
    scope: 'world',
    type: String,
  });

  settings.register(SYSTEM_ID, 'unskilledKnowledge', {
    choices: choicesOf('WOD.Settings.unskilledKnowledge.choice', UNSKILLED_KNOWLEDGE_MODES),
    config: true,
    default: 'block',
    hint: 'WOD.Settings.unskilledKnowledge.hint',
    name: 'WOD.Settings.unskilledKnowledge.name',
    scope: 'world',
    type: String,
  });

  settings.register(SYSTEM_ID, 'minDifficulty', {
    choices: {
      2: '2',
      3: '3',
    },
    config: true,
    default: DIFFICULTY_MIN,
    hint: 'WOD.Settings.minDifficulty.hint',
    name: 'WOD.Settings.minDifficulty.name',
    scope: 'world',
    type: Number,
  });

  settings.register(SYSTEM_ID, 'woundPenaltyOnSoul', {
    config: true,
    default: false,
    hint: 'WOD.Settings.woundPenaltyOnSoul.hint',
    name: 'WOD.Settings.woundPenaltyOnSoul.name',
    scope: 'world',
    type: Boolean,
  });

  settings.register(SYSTEM_ID, 'targetDifficultyMode', {
    choices: choicesOf('WOD.Settings.targetDifficultyMode.choice', TARGET_DIFFICULTY_MODES),
    config: true,
    default: 'observer',
    hint: 'WOD.Settings.targetDifficultyMode.hint',
    name: 'WOD.Settings.targetDifficultyMode.name',
    scope: 'world',
    type: String,
  });

  settings.register(SYSTEM_ID, 'showWoundIcons', {
    choices: choicesOf('WOD.Settings.showWoundIcons.choice', SHOW_WOUND_ICONS_MODES),
    config: true,
    default: 'all',
    hint: 'WOD.Settings.showWoundIcons.hint',
    name: 'WOD.Settings.showWoundIcons.name',
    scope: 'world',
    type: String,
  });

  settings.register(SYSTEM_ID, 'shiftQuickRoll', {
    config: true,
    default: true,
    hint: 'WOD.Settings.shiftQuickRoll.hint',
    name: 'WOD.Settings.shiftQuickRoll.name',
    scope: 'client',
    type: Boolean,
  });

  settings.register(SYSTEM_ID, 'showLevelTooltips', {
    config: true,
    default: true,
    hint: 'WOD.Settings.showLevelTooltips.hint',
    name: 'WOD.Settings.showLevelTooltips.name',
    scope: 'client',
    type: Boolean,
    onChange: rerenderActorSheets,
  });

  settings.register(SYSTEM_ID, 'portraitWoundVignette', {
    config: true,
    default: true,
    hint: 'WOD.Settings.portraitWoundVignette.hint',
    name: 'WOD.Settings.portraitWoundVignette.name',
    scope: 'client',
    type: Boolean,
    onChange: rerenderActorSheets,
  });
};

export {
  botchRule,
  chronicleName,
  currencySymbol,
  minDifficulty,
  registerSettings,
  shouldApplyWoundPenaltyOnSoul,
  shouldShiftQuickRoll,
  shouldShowLevelTooltips,
  shouldShowMoney,
  shouldShowPortraitWoundVignette,
  showWoundIcons,
  specializationRule,
  targetDifficultyMode,
  unifiedAbilitySet,
  unskilledKnowledgeMode,
  worldEra,
  worldEraId,
};

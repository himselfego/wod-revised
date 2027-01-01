import type { RollKind } from '../config';
import type { WodActorSheet } from '../sheets/wod-sheet';
import type { ModifierChoice } from './modifiers';

import constant from 'lodash/constant';
import filter from 'lodash/filter';
import find from 'lodash/find';
import isEmpty from 'lodash/isEmpty';
import isNil from 'lodash/isNil';
import map from 'lodash/map';
import reject from 'lodash/reject';
import some from 'lodash/some';
import times from 'lodash/times';

import { difficultiesFor, DIFFICULTY_DEFAULT, isDifficulty } from '../config';
import {
  minDifficulty,
  shouldApplyWoundPenaltyOnSoul,
  specializationRule,
  unskilledKnowledgeMode,
} from '../settings';
import { formulaView } from './formula';
import { modifierSummary } from './modifier-labels';
import { modifierAmount, modifierChoices, resolveActiveModifiers } from './modifiers';
import { resolvePoolParts } from './pool';
import { canSpendWillpower, rollPool } from './roll';
import { poolSpecializations, resolvePoolSpecialization } from './specializations';
import { hasUnskilledKnowledge, resolveUnskilled, shouldShowSkillPenalty } from './unskilled';
import { rollWoundForPool } from './wound';

const ROLL_BAR_TEMPLATE = 'systems/wod-revised/templates/actor/shared/roll-bar.hbs';
const MAX_POOL_PIPS = 12;

interface RollBarState {
  adjust: number;
  difficulty: number;
  isDrawerOpen: boolean;
  isManualOpen: boolean;
  isShowingOtherModifiers: boolean;
  isSubmitting: boolean;
  isUnskilledKnowledgeAllowed: boolean;
  modifierAmounts: Map<string, number>;
  rollKind: RollKind;
  specializationId: string | undefined;
  willSpendWillpower: boolean;
}

const barStates = new WeakMap<object, RollBarState>();
const renderSequences = new WeakMap<object, number>();

const createBarState = (): RollBarState => ({
  adjust: 0,
  difficulty: DIFFICULTY_DEFAULT,
  isDrawerOpen: false,
  isManualOpen: false,
  isShowingOtherModifiers: false,
  isSubmitting: false,
  isUnskilledKnowledgeAllowed: false,
  modifierAmounts: new Map(),
  rollKind: 'standard',
  specializationId: undefined,
  willSpendWillpower: false,
});

const stateFor = (sheet: WodActorSheet): RollBarState => {
  const existing = barStates.get(sheet);

  if (!isNil(existing)) {
    return existing;
  }

  const next = createBarState();

  barStates.set(sheet, next);

  return next;
};

const resetRollBarState = (sheet: WodActorSheet): void => {
  barStates.set(sheet, createBarState());
};

const modifierView = (choice: ModifierChoice, selection: ReadonlyMap<string, number>): Record<string, unknown> => {
  const isSelected = selection.has(choice.key);
  const amount = modifierAmount(choice.modifier, selection.get(choice.key));
  const { variable } = choice.modifier;

  return {
    amount,
    canDecrease: amount > 1,
    canIncrease: amount < variable,
    detail: modifierSummary(choice.modifier, isSelected ? amount : 1),
    isVariable: isSelected && variable > 0,
    key: choice.key,
    label: choice.label,
    selected: isSelected,
  };
};

const buildModifierSections = (
  state: RollBarState,
  choices: readonly ModifierChoice[],
): Record<string, unknown> => {
  const relevant = filter(choices, 'relevant');
  const others = reject(choices, 'relevant');
  const isShowingOthers = state.isShowingOtherModifiers
    || some(others, other => state.modifierAmounts.has(other.key));

  return {
    hasModifiers: !isEmpty(choices),
    otherModifiers: isShowingOthers ? map(others, choice => modifierView(choice, state.modifierAmounts)) : [],
    otherModifiersLabel: isShowingOthers
      ? game.i18n.localize('WOD.Roll.hideOtherTraits')
      : game.i18n.format('WOD.Roll.otherTraits', { n: others.length }),
    otherModifiersToggle: !isEmpty(others),
    relevantCount: relevant.length,
    relevantModifiers: map(relevant, choice => modifierView(choice, state.modifierAmounts)),
    showOtherModifiers: isShowingOthers,
  };
};

const formatAdjustLabel = (adjust: number): string => {
  if (adjust > 0) {
    return `+${adjust}`;
  }

  return String(adjust);
};

const resolveBarSpecializations = (
  actor: FoundryActor,
  keys: ReadonlySet<string>,
  canUseSpec: boolean,
  activeId: string | undefined,
): Array<{ label: string; selected: boolean; value: string }> => {
  if (!canUseSpec) {
    return [];
  }

  return map(poolSpecializations(actor, keys), item => ({
    label: item.label,
    selected: item.id === activeId,
    value: item.id,
  }));
};

const resolveBarModifiers = (
  actor: FoundryActor,
  parts: ReturnType<typeof resolvePoolParts>,
  state: RollBarState,
): { active: ReturnType<typeof resolveActiveModifiers>; choices: ModifierChoice[] } => {
  if (state.rollKind === 'soak') {
    return { active: [], choices: [] };
  }

  const choices = modifierChoices(actor.items.contents, parts);

  return {
    active: resolveActiveModifiers(choices, state.modifierAmounts),
    choices,
  };
};

const hasWoundImmunityBadge = (
  actor: FoundryActor,
  parts: ReturnType<typeof resolvePoolParts>,
  appliedPenalty: number,
  isModifierIgnoringWounds: boolean,
): boolean => {
  if (isEmpty(parts)) {
    return false;
  }

  if (isModifierIgnoringWounds) {
    return true;
  }

  if (appliedPenalty > 0) {
    return false;
  }

  return rollWoundForPool(actor.system.health.boxes, parts, 'standard', true).penalty > 0;
};

interface BarRuleContext {
  canSpend: boolean;
  canUseSpec: boolean;
  isSoak: boolean;
  knowledgeMode: ReturnType<typeof unskilledKnowledgeMode>;
  minDiff: number;
  parts: ReturnType<typeof resolvePoolParts>;
  spec: ReturnType<typeof resolvePoolSpecialization>;
  unskilled: ReturnType<typeof resolveUnskilled>;
  willSpendWillpower: boolean;
  wound: ReturnType<typeof rollWoundForPool>;
}

const resolveBarRuleContext = (
  actor: FoundryActor,
  keys: ReadonlySet<string>,
  state: RollBarState,
): BarRuleContext => {
  const minDiff = minDifficulty();
  const isSoak = state.rollKind === 'soak';
  const parts = resolvePoolParts(actor, keys);
  const wound = rollWoundForPool(
    actor.system.health.boxes,
    parts,
    state.rollKind,
    shouldApplyWoundPenaltyOnSoul(),
  );
  const knowledgeMode = unskilledKnowledgeMode();
  const unskilled = isSoak
    ? undefined
    : resolveUnskilled(parts, state.isUnskilledKnowledgeAllowed, knowledgeMode);
  const canUseSpec = !isSoak && specializationRule() !== 'none';
  const spec = canUseSpec ? resolvePoolSpecialization(actor, keys, state.specializationId) : undefined;
  const canSpend = !isSoak && canSpendWillpower(actor);
  const willSpendWillpower = canSpend && state.willSpendWillpower;

  return {
    canSpend,
    canUseSpec,
    isSoak,
    knowledgeMode,
    minDiff,
    parts,
    spec,
    unskilled,
    willSpendWillpower,
    wound,
  };
};

const isBarBlocked = (
  poolTotal: number,
  autoSuccesses: number,
  willSpendWillpower: boolean,
  isUnskilledBlocked: boolean,
  isWoundBlocked: boolean,
): boolean => {
  if (isUnskilledBlocked || isWoundBlocked) {
    return true;
  }

  return poolTotal <= 0 && autoSuccesses <= 0 && !willSpendWillpower;
};

const hasKnowledgeOverrideToggle = (rules: BarRuleContext): boolean => (
  !rules.isSoak && rules.knowledgeMode === 'block' && hasUnskilledKnowledge(rules.parts)
);

const shouldShowBarSkillPenalty = (rules: BarRuleContext, declared: number): boolean => (
  !rules.isSoak && shouldShowSkillPenalty(declared, rules.unskilled, rules.minDiff)
);

const computeBarSnapshot = (
  actor: FoundryActor,
  keys: ReadonlySet<string>,
  state: RollBarState,
): Record<string, unknown> => {
  const rules = resolveBarRuleContext(actor, keys, state);
  const { active, choices } = resolveBarModifiers(actor, rules.parts, state);
  const view = formulaView({
    adjust: state.adjust,
    bonusLabel: game.i18n.localize('WOD.Roll.bonus'),
    declared: state.difficulty,
    minDifficulty: rules.minDiff,
    modifiers: active,
    parts: rules.parts,
    penalty: rules.unskilled?.penalty ?? 0,
    penaltyLabel: game.i18n.localize('WOD.Roll.penalty'),
    specialization: rules.spec?.label,
    willSpendWillpower: rules.willSpendWillpower,
    woundLabel: isNil(rules.wound.labelKey) ? undefined : game.i18n.localize(rules.wound.labelKey),
    woundPenalty: rules.wound.penalty,
  });
  const modifierSections = buildModifierSections(state, choices);
  const activeCount = active.length + (state.adjust === 0 ? 0 : 1);
  const relevantCount = Number(modifierSections['relevantCount'] ?? 0);
  const isUnskilledBlocked = Boolean(rules.unskilled?.blocked);

  return {
    ...modifierSections,
    ...view,
    active,
    adjustLabel: formatAdjustLabel(state.adjust),
    badgeCount: activeCount > 0 ? activeCount : relevantCount,
    blocked: isBarBlocked(
      view.poolTotal,
      view.autoSuccesses,
      rules.willSpendWillpower,
      isUnskilledBlocked,
      rules.wound.blocked,
    ),
    canSpendWillpower: rules.canSpend,
    difficulties: map(difficultiesFor(rules.minDiff), value => ({
      selected: value === state.difficulty,
      value,
    })),
    formulaTitle: view.formula,
    hasActiveCount: activeCount > 0,
    hasEffectiveDiffBadge: view.effectiveDifficulty !== state.difficulty,
    hasMorePips: !rules.wound.blocked && view.poolTotal > MAX_POOL_PIPS,
    hasUnskilledKnowledge: hasKnowledgeOverrideToggle(rules),
    ignoresWoundsBadge: hasWoundImmunityBadge(actor, rules.parts, rules.wound.penalty, view.ignoresWounds),
    isDrawerOpen: state.isDrawerOpen,
    isIncapacitated: rules.wound.blocked,
    isSoak: rules.isSoak,
    isUnskilledBlocked,
    isUnskilledKnowledgeAllowed: state.isUnskilledKnowledgeAllowed,
    poolPips: rules.wound.blocked ? [] : times(Math.min(MAX_POOL_PIPS, Math.max(0, view.poolTotal)), constant(true)),
    shouldShowSkillPenalty: shouldShowBarSkillPenalty(rules, state.difficulty),
    specializations: resolveBarSpecializations(actor, keys, rules.canUseSpec, rules.spec?.id),
    visible: state.isManualOpen || keys.size > 0,
    willSpendWillpower: rules.willSpendWillpower,
  };
};

const renderRollBar = async (sheet: WodActorSheet, keys: ReadonlySet<string>): Promise<void> => {
  if (!(sheet.element instanceof HTMLElement)) {
    return;
  }

  const dock = sheet.element.querySelector('.wod-roll-dock');

  if (!(dock instanceof HTMLElement)) {
    return;
  }

  const state = stateFor(sheet);
  const isVisible = sheet.document.isOwner && (state.isManualOpen || keys.size > 0);
  const trigger = sheet.element.querySelector('.wod-pool-open');

  if (trigger instanceof HTMLElement) {
    trigger.classList.toggle('is-active', isVisible);
  }

  const sequence = (renderSequences.get(sheet) ?? 0) + 1;

  renderSequences.set(sheet, sequence);

  if (!isVisible) {
    dock.replaceChildren();

    return;
  }

  const context = computeBarSnapshot(sheet.document, keys, state);
  const html = await foundry.applications.handlebars.renderTemplate(ROLL_BAR_TEMPLATE, context);

  if (renderSequences.get(sheet) !== sequence || !dock.isConnected) {
    return;
  }

  dock.innerHTML = html;
};

const handleModifierStep = (
  sheet: WodActorSheet,
  keys: ReadonlySet<string>,
  target: HTMLElement,
): void => {
  const state = stateFor(sheet);
  const key = target.dataset['modifier'];

  if (isNil(key) || isEmpty(key) || !state.modifierAmounts.has(key)) {
    return;
  }

  const parts = resolvePoolParts(sheet.document, keys);
  const choice = find(modifierChoices(sheet.document.items.contents, parts), ['key', key]);

  if (isNil(choice)) {
    return;
  }

  const step = Number(target.dataset['step']) || 0;

  state.modifierAmounts.set(key, modifierAmount(choice.modifier, (state.modifierAmounts.get(key) ?? 1) + step));
};

const toggleModifierKey = (state: RollBarState, target: HTMLElement): void => {
  const key = target.dataset['modifier'];

  if (isNil(key) || isEmpty(key)) {
    return;
  }

  if (state.modifierAmounts.has(key)) {
    state.modifierAmounts.delete(key);

    return;
  }

  state.modifierAmounts.set(key, 1);
};

const toggleSpecializationKey = (state: RollBarState, target: HTMLElement): void => {
  const next = target.dataset['specialization'];

  if (isNil(next) || isEmpty(next)) {
    return;
  }

  state.specializationId = next === state.specializationId ? undefined : next;
};

const submitRollBar = async (
  sheet: WodActorSheet,
  keys: ReadonlySet<string>,
  clearPool: () => void,
): Promise<void> => {
  const state = stateFor(sheet);

  if (state.isSubmitting) {
    return;
  }

  const snapshot = computeBarSnapshot(sheet.document, keys, state);

  if (snapshot['blocked'] === true) {
    return;
  }

  const parts = resolvePoolParts(sheet.document, keys);
  const active = state.rollKind === 'soak'
    ? []
    : resolveActiveModifiers(modifierChoices(sheet.document.items.contents, parts), state.modifierAmounts);

  state.isSubmitting = true;

  try {
    await rollPool({
      actor: sheet.document,
      bonus: state.adjust,
      difficulty: state.difficulty,
      isUnskilledKnowledgeAllowed: state.isUnskilledKnowledgeAllowed,
      keys,
      modifiers: active,
      rollKind: state.rollKind,
      specializationId: state.specializationId,
      willSpendWillpower: state.willSpendWillpower,
    });
    resetRollBarState(sheet);
    clearPool();
  } finally {
    state.isSubmitting = false;
  }
};

type RollBarActionHandler = (
  sheet: WodActorSheet,
  state: RollBarState,
  target: HTMLElement,
  keys: ReadonlySet<string>,
  clearPool: () => void,
) => boolean | Promise<boolean>;

const ROLL_BAR_ACTIONS: Record<string, RollBarActionHandler> = {
  clear: (sheet, _state, _target, _keys, clearPool) => {
    resetRollBarState(sheet);
    clearPool();

    return false;
  },
  setDifficulty: (_sheet, state, target) => {
    const next = Number(target.dataset['difficulty']);

    if (isDifficulty(next, minDifficulty())) {
      state.difficulty = next;
    }

    return true;
  },
  stepAdjust: (_sheet, state, target) => {
    state.adjust += Number(target.dataset['step']) || 0;

    return true;
  },
  stepModifier: (sheet, _state, target, keys) => {
    handleModifierStep(sheet, keys, target);

    return true;
  },
  submit: async (sheet, _state, _target, keys, clearPool) => {
    await submitRollBar(sheet, keys, clearPool);

    return false;
  },
  toggleDrawer: (_sheet, state) => {
    state.isDrawerOpen = !state.isDrawerOpen;

    return true;
  },
  toggleModifier: (_sheet, state, target) => {
    toggleModifierKey(state, target);

    return true;
  },
  toggleOtherModifiers: (_sheet, state) => {
    state.isShowingOtherModifiers = !state.isShowingOtherModifiers;

    return true;
  },
  toggleSpecialization: (_sheet, state, target) => {
    toggleSpecializationKey(state, target);

    return true;
  },
  toggleUnskilledKnowledge: (_sheet, state) => {
    state.isUnskilledKnowledgeAllowed = !state.isUnskilledKnowledgeAllowed;

    return true;
  },
  toggleWillpower: (sheet, state) => {
    state.willSpendWillpower = canSpendWillpower(sheet.document) && !state.willSpendWillpower;

    return true;
  },
};

const shouldRedrawAfterRollBarAction = async (
  sheet: WodActorSheet,
  action: string,
  target: HTMLElement,
  keys: ReadonlySet<string>,
  clearPool: () => void,
): Promise<boolean> => {
  const handler = ROLL_BAR_ACTIONS[action];

  if (isNil(handler)) {
    return false;
  }

  return handler(sheet, stateFor(sheet), target, keys, clearPool);
};

const openManualRollBar = (sheet: WodActorSheet): void => {
  const state = stateFor(sheet);

  state.rollKind = 'standard';
  state.isManualOpen = true;
  state.isDrawerOpen = true;
};

const setRollBarKind = (sheet: WodActorSheet, rollKind: RollKind): void => {
  const state = stateFor(sheet);

  state.rollKind = rollKind;
  state.isManualOpen = true;
};

const isRollBarOpen = (sheet: WodActorSheet): boolean => stateFor(sheet).isManualOpen;

export {
  isRollBarOpen,
  openManualRollBar,
  renderRollBar,
  resetRollBarState,
  ROLL_BAR_TEMPLATE,
  setRollBarKind,
  shouldRedrawAfterRollBarAction,
};

import type { SpecializationTargetKind } from '../config';

import every from 'lodash/every';
import filter from 'lodash/filter';
import fromPairs from 'lodash/fromPairs';
import get from 'lodash/get';
import includes from 'lodash/includes';
import indexOf from 'lodash/indexOf';
import isBoolean from 'lodash/isBoolean';
import isEmpty from 'lodash/isEmpty';
import isNil from 'lodash/isNil';
import isNumber from 'lodash/isNumber';
import join from 'lodash/join';
import keys from 'lodash/keys';
import map from 'lodash/map';
import sortBy from 'lodash/sortBy';
import times from 'lodash/times';
import toLower from 'lodash/toLower';
import uniq from 'lodash/uniq';

import {
  ABILITY_CATEGORY_ORDER,
  ABILITY_IDS,
  ABILITY_SETS,
  ATTRIBUTE_GROUP_ORDER,
  ATTRIBUTE_GROUPS,
  DEFAULT_ACTOR_IMG,
  HEALTH_ICON,
  HEALTH_LEVELS,
  isAbilityCategory,
  isAttributeKey,
  isSpecializationTargetKind,
  itemImg,
  MERIT_FLAW_CATEGORY_ORDER,
  MERIT_FLAW_TYPE_ORDER,
  MONEY_ICON,
  packWoundBoxes,
  SPECIALIZATION_MIN_RATING,
  specializationArtworkCategory,
  TRAIT_MAX,
  WILLPOWER_MAX,
  woundVignette,
} from '../config';
import { characterTraitMax } from '../data/actor/rules';
import {
  secondaryAbilitiesOf,
  specializationsOf,
  traitBaseRating,
  traitBonusOf,
  traitRating,
} from '../data/traits';
import { rollInitiative } from '../dice/roll';
import {
  bindPoolUi,
  cancelPoolItemOpen,
  disposePoolUi,
  loadSoakPool,
  syncPoolAfterTracks,
  toggleRollBar,
} from '../dice/sheet';
import { woundLevel } from '../effects/wound/wound';
import { SHEET_PATCH_OPTION, writeElementAttribute } from '../elements/wod-track';
import { isRecord } from '../guards';
import {
  currencySymbol,
  shouldShowLevelTooltips,
  shouldShowMoney,
  shouldShowPortraitWoundVignette,
} from '../settings';
import {
  abilityLevelKey,
  abilityLevelText,
  attributeLevelKey,
  attributeLevelText,
} from './ability-levels';
import { formatMoneyInput, moneyCaret, parseMoneyInput } from './money-format';
import { openSheetSettings, shouldShowSecondaryAbilities } from './sheet-settings';

const SheetBase = foundry.applications.api.HandlebarsApplicationMixin(
  foundry.applications.sheets.ActorSheetV2,
);

const CORE_TRACK_SYSTEM_KEYS = ['abilities', 'attributes', 'health', 'willpower'];

/*
 * Компоновка «Досье-Хроника»: левая колонка 216px + зазор 16px + 3 книжных столбца.
 * 1140px гарантирует полную ширину самых длинных русских способностей без «…».
 * При 6–10 точках Старейшин добавляем шаг 11px (9px точка + 2px зазор) на столбец.
 */
const ELDER_DOT_STEP_PX = 11;
const SHEET_MIN_WIDTH_FIVE_DOTS = 1140;
const TRAIT_COLUMNS = 3;

const actorSheetMinWidth = (dots: number = TRAIT_MAX): number => (
  SHEET_MIN_WIDTH_FIVE_DOTS
  + TRAIT_COLUMNS * ELDER_DOT_STEP_PX * Math.max(0, dots - TRAIT_MAX)
);

const SHEET_TAB_GROUP = 'sheet';
const SHEET_TAB_IDS = ['stats', 'advantages', 'biography'] as const;
const SHEET_TAB_ICONS = {
  advantages: 'fa-solid fa-scale-balanced',
  biography: 'fa-solid fa-book-open',
  stats: 'fa-solid fa-user',
} as const;

const SHARED_PARTIALS: Record<string, string> = {
  'wod-page': 'systems/wod-revised/templates/shared/page.hbs',
};

const ACTOR_PARTIALS: Record<string, string> = {
  'wod-abilities': 'systems/wod-revised/templates/actor/shared/abilities.hbs',
  'wod-archetypes': 'systems/wod-revised/templates/actor/shared/archetypes.hbs',
  'wod-attributes': 'systems/wod-revised/templates/actor/shared/attributes.hbs',
  'wod-biography': 'systems/wod-revised/templates/actor/shared/biography.hbs',
  'wod-header': 'systems/wod-revised/templates/actor/shared/header.hbs',
  'wod-health': 'systems/wod-revised/templates/actor/shared/health.hbs',
  'wod-identity': 'systems/wod-revised/templates/actor/shared/identity.hbs',
  'wod-merits-flaws': 'systems/wod-revised/templates/actor/shared/merits-flaws.hbs',
  'wod-portrait': 'systems/wod-revised/templates/actor/shared/portrait.hbs',
  'wod-secondary-abilities': 'systems/wod-revised/templates/actor/shared/secondary-abilities.hbs',
  'wod-sidebar': 'systems/wod-revised/templates/actor/shared/sidebar.hbs',
  'wod-soul': 'systems/wod-revised/templates/actor/shared/soul.hbs',
  'wod-specializations': 'systems/wod-revised/templates/actor/shared/specializations.hbs',
  'wod-stat': 'systems/wod-revised/templates/actor/shared/stat.hbs',
  'wod-status': 'systems/wod-revised/templates/actor/shared/status.hbs',
  'wod-status-strip': 'systems/wod-revised/templates/actor/shared/status-strip.hbs',
  'wod-tabs': 'systems/wod-revised/templates/actor/shared/tabs.hbs',
  'wod-willpower': 'systems/wod-revised/templates/actor/shared/willpower.hbs',
  'wod-willpower-track': 'systems/wod-revised/templates/actor/shared/willpower-track.hbs',
};

const prepareSheetTabs = (activeId: string): Record<string, object> => fromPairs(
  map(SHEET_TAB_IDS, (id): [string, object] => [
    id,
    {
      cssClass: id === activeId ? 'active' : '',
      group: SHEET_TAB_GROUP,
      icon: SHEET_TAB_ICONS[id],
      id,
      label: game.i18n.localize(`WOD.Tab.${id}`),
    },
  ]),
);

const MERIT_FLAW_ADD_LABEL = {
  flaw: 'WOD.Action.addFlaw',
  merit: 'WOD.Action.addMerit',
} as const;

const healthTooltip = (level: (typeof HEALTH_LEVELS)[number]): string => {
  const name = game.i18n.localize(`WOD.Health.${level.id}`);

  if (!('penalty' in level)) {
    return name;
  }

  return `${name} (−${level.penalty})`;
};

const healthPenaltyLabel = (level: (typeof HEALTH_LEVELS)[number]): string => {
  if (!('penalty' in level)) {
    return game.i18n.localize('WOD.HealthPenalty.none');
  }

  if (level.penalty === 0) {
    return '0';
  }

  return `−${level.penalty}`;
};

const prepareHealthLevels = (boxCount: number = HEALTH_LEVELS.length): readonly object[] => {
  const extraBruised = Math.max(0, boxCount - HEALTH_LEVELS.length);
  const [bruised] = HEALTH_LEVELS;
  const levels = [...times(extraBruised, () => bruised), ...HEALTH_LEVELS];

  return map(levels, (level) => {
    const descKey = `WOD.HealthDesc.${level.id}`;

    return {
      descKey,
      id: level.id,
      labelKey: `WOD.Health.${level.id}`,
      penaltyLabel: healthPenaltyLabel(level),
      sidebarTooltip: `${healthTooltip(level)} — ${game.i18n.localize(descKey)}`,
      title: healthTooltip(level),
    };
  });
};

interface WoundDisplay {
  badgeLabel: string;
  isWounded: boolean;
  penaltyShort: string;
  summaryLabel: string;
}

const describeCurrentWound = (boxes: readonly string[]): WoundDisplay => {
  const wound = woundLevel(boxes);

  if (isNil(wound)) {
    return {
      badgeLabel: '',
      isWounded: false,
      penaltyShort: '0',
      summaryLabel: game.i18n.localize('WOD.HealthSummary.healthy'),
    };
  }

  const name = game.i18n.localize(`WOD.Health.${wound.id}`);

  if (isNil(wound.penalty)) {
    return {
      badgeLabel: name,
      isWounded: true,
      penaltyShort: game.i18n.localize('WOD.HealthSummary.incapacitatedShort'),
      summaryLabel: game.i18n.localize('WOD.HealthSummary.incapacitatedShort'),
    };
  }

  return {
    badgeLabel: `${name} −${wound.penalty}`,
    isWounded: true,
    penaltyShort: `−${wound.penalty}`,
    summaryLabel: game.i18n.format('WOD.HealthSummary.penaltyDice', { n: wound.penalty }),
  };
};

const formatTraitBonus = (bonus: number): string | undefined => {
  if (bonus === 0) {
    return undefined;
  }

  return bonus > 0 ? `+${bonus}` : `−${Math.abs(bonus)}`;
};

const resolveRenderOptions = (options: unknown, extra: unknown): Record<string, unknown> => {
  if (isBoolean(options)) {
    if (isRecord(extra)) {
      return { ...extra, force: options };
    }

    return { force: options };
  }

  if (isRecord(options)) {
    return options;
  }

  return {};
};

const isTrackSystemUpdate = (system: Record<string, unknown>, trackKeys: readonly string[]): boolean => {
  const systemKeys = keys(system);

  return systemKeys.length > 0 && every(systemKeys, key => includes(trackKeys, key));
};

const isTrackOnlyChange = (changed: Record<string, unknown>, trackKeys: readonly string[]): boolean => {
  const extraKeys = filter(keys(changed), key => key !== '_id' && key !== 'system');
  const { system } = changed;

  return extraKeys.length === 0 && isRecord(system) && isTrackSystemUpdate(system, trackKeys);
};

const shouldPatchTracks = (
  options: Record<string, unknown>,
  trackKeys: readonly string[],
): boolean => {
  const renderData = get(options, 'renderData');
  const changed = isRecord(renderData) ? renderData : get(options, 'data');

  if (get(options, 'force') === true) {
    return false;
  }

  if (get(options, SHEET_PATCH_OPTION) === true) {
    return true;
  }

  return isRecord(changed) && isTrackOnlyChange(changed, trackKeys);
};

const categoryRank = (category: string): number => {
  const rank = indexOf(MERIT_FLAW_CATEGORY_ORDER, category);

  if (rank === -1) {
    return MERIT_FLAW_CATEGORY_ORDER.length;
  }

  return rank;
};

const specializationRows = (
  items: ReadonlyArray<WodActorSheet['document']['items']['contents'][number]>,
  targetKind: string,
  targetId: string,
): readonly object[] => map(
  specializationsOf(items, targetKind, targetId),
  item => ({
    id: item.id,
    name: item.name,
  }),
);

const prepareMeritFlawColumns = (
  items: ReadonlyArray<WodActorSheet['document']['items']['contents'][number]>,
): readonly object[] => map(
  MERIT_FLAW_TYPE_ORDER,
  (type) => {
    const owned = sortBy(filter(items, ['type', type]), [
      item => categoryRank(item.system.category),
      item => toLower(item.name),
    ]);
    const groups = map(
      uniq(map(owned, 'system.category')),
      category => ({
        items: map(filter(owned, ['system.category', category]), item => ({
          cost: item.system.cost,
          id: item.id,
          name: item.name,
        })),
        label: `WOD.MeritFlawGroup.${category}`,
      }),
    );

    return {
      addLabel: MERIT_FLAW_ADD_LABEL[type],
      groups,
      label: `WOD.Section.${type}s`,
      type,
    };
  },
);

const prepareSecondaryAbilityColumns = (
  actor: WodActorSheet['document'],
  traitMax: number,
): readonly object[] => map(
  ABILITY_CATEGORY_ORDER,
  category => ({
    addLabel: 'WOD.Action.addSecondaryAbility',
    category,
    items: map(
      secondaryAbilitiesOf(actor.items.contents, category),
      item => ({
        id: item.id,
        max: traitMax,
        name: item.name,
        specializations: specializationRows(actor.items.contents, 'secondaryAbility', item.id),
        uuid: item.uuid,
        value: traitRating(actor, 'secondaryAbility', item.id),
      }),
    ),
    label: `WOD.AbilityCategory.${category}`,
  }),
);

const itemFromTarget = (
  sheet: WodActorSheet,
  target: HTMLElement,
): WodActorSheet['document']['items']['contents'][number] | undefined => {
  const row = target.closest('[data-item-id]');

  if (!(row instanceof HTMLElement)) {
    return undefined;
  }

  const id = row.dataset['itemId'];

  if (isNil(id) || isEmpty(id)) {
    return undefined;
  }

  return sheet.document.items.get(id);
};

const deleteOwnedItem = async (sheet: WodActorSheet, target: HTMLElement): Promise<void> => {
  if (!sheet.isEditable) {
    return;
  }

  const item = itemFromTarget(sheet, target);

  if (isNil(item)) {
    return;
  }

  await item.deleteDialog();
};

const createOwnedItem = async (sheet: WodActorSheet, source: object): Promise<void> => {
  const created = await sheet.document.createEmbeddedDocuments('Item', [source]);
  const [item] = created;

  if (isNil(item)) {
    return;
  }

  await item.sheet.render({ force: true });
};

const isValidSpecializationTarget = (
  sheet: WodActorSheet,
  targetKind: SpecializationTargetKind,
  targetId: string,
): boolean => {
  if (targetKind === 'attribute') {
    return isAttributeKey(targetId);
  }

  if (targetKind === 'ability') {
    return includes(ABILITY_IDS, targetId);
  }

  const host = sheet.document.items.get(targetId);

  return !isNil(host) && host.type === 'secondaryAbility';
};

const specializationSource = (
  sheet: WodActorSheet,
  targetKind: string | undefined,
  targetId: string | undefined,
): object | undefined => {
  if (!isSpecializationTargetKind(targetKind) || isNil(targetId) || isEmpty(targetId)) {
    return undefined;
  }

  if (!isValidSpecializationTarget(sheet, targetKind, targetId)) {
    return undefined;
  }

  if (traitRating(sheet.document, targetKind, targetId) < SPECIALIZATION_MIN_RATING) {
    return undefined;
  }

  const type = 'specialization';
  const img = itemImg(type, specializationArtworkCategory(targetKind, targetId, sheet.document));

  return {
    name: game.i18n.localize(`TYPES.Item.${type}`),
    type,
    ...(!isNil(img) && { img }),
    system: { targetId, targetKind },
  };
};

const traitItemSource = (
  type: 'flaw' | 'merit' | 'secondaryAbility',
  category: string | undefined,
): object | undefined => {
  if (type === 'secondaryAbility' && !isAbilityCategory(category)) {
    return undefined;
  }

  const img = itemImg(type, category);

  return {
    name: game.i18n.localize(`TYPES.Item.${type}`),
    type,
    ...(!isNil(img) && { img }),
    ...(type === 'secondaryAbility' && { system: { category } }),
  };
};

const TRAIT_ITEM_TYPES = ['flaw', 'merit', 'secondaryAbility'] as const;

const isTraitItemType = (value: unknown): value is (typeof TRAIT_ITEM_TYPES)[number] => includes(
  TRAIT_ITEM_TYPES as readonly unknown[],
  value,
);

const ownedTraitSource = (type: string | undefined, category: string | undefined): object | undefined => {
  if (!isTraitItemType(type)) {
    return undefined;
  }

  return traitItemSource(type, category);
};

const createItem = async function (
  this: WodActorSheet,
  event: Event,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();

  if (!this.isEditable) {
    return;
  }

  const { category, targetId, targetKind, type } = target.dataset;
  const source = type === 'specialization'
    ? specializationSource(this, targetKind, targetId)
    : ownedTraitSource(type, category);

  if (isNil(source)) {
    return;
  }

  await createOwnedItem(this, source);
};

const deleteItem = async function (
  this: WodActorSheet,
  event: Event,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();
  event.stopPropagation();
  await deleteOwnedItem(this, target);
};

const openItem = async function (
  this: WodActorSheet,
  event: Event,
  target: HTMLElement,
): Promise<void> {
  event.preventDefault();

  const isDoubleClick = event instanceof MouseEvent && event.detail > 1;

  if (!isDoubleClick) {
    return;
  }

  cancelPoolItemOpen(this);

  const item = itemFromTarget(this, target);

  if (isNil(item)) {
    return;
  }

  await item.sheet.render({ force: true });
};

const playModes = new WeakMap<object, boolean>();

const isPlayModeOf = (sheet: WodActorSheet): boolean => playModes.get(sheet) === true;

const applyPlayModeDom = (root: HTMLElement, isPlayMode: boolean): void => {
  const page = root.querySelector('.wod-page');

  if (page instanceof HTMLElement) {
    page.classList.toggle('is-play-mode', isPlayMode);
  }

  for (const dots of root.querySelectorAll('wod-dots')) {
    dots.toggleAttribute('locked', isPlayMode);
  }

  const button = root.querySelector('.wod-mode-btn');

  if (!(button instanceof HTMLElement)) {
    return;
  }

  button.classList.toggle('is-locked', isPlayMode);
  button.setAttribute('aria-pressed', String(isPlayMode));
  button.title = game.i18n.localize(isPlayMode ? 'WOD.Mode.unlockHint' : 'WOD.Mode.lockHint');

  const icon = button.querySelector('i');
  const label = button.querySelector('span');

  if (icon instanceof HTMLElement) {
    icon.className = isPlayMode ? 'fa-solid fa-lock' : 'fa-solid fa-pen';
  }

  if (label instanceof HTMLElement) {
    label.textContent = game.i18n.localize(isPlayMode ? 'WOD.Mode.play' : 'WOD.Mode.edit');
  }
};

const loadSoak = function (this: WodActorSheet, event: Event): void {
  event.preventDefault();
  loadSoakPool(this);
};

const openPool = function (this: WodActorSheet, event: Event): void {
  event.preventDefault();
  toggleRollBar(this);
};

const rollSheetInitiative = async function (this: WodActorSheet, event: Event): Promise<void> {
  event.preventDefault();

  if (!this.document.isOwner) {
    return;
  }

  await rollInitiative(this.document);
};

const togglePlayMode = function (this: WodActorSheet, event: Event): void {
  event.preventDefault();

  const isNextPlayMode = !isPlayModeOf(this);

  playModes.set(this, isNextPlayMode);

  if (this.element instanceof HTMLElement) {
    applyPlayModeDom(this.element, isNextPlayMode);
  }
};

const sheetSettings = function (this: WodActorSheet, event: Event): void {
  event.preventDefault();

  if (!this.isEditable) {
    return;
  }

  openSheetSettings(this.document);
};

const showPortrait = function (this: WodActorSheet, event: Event): void {
  event.preventDefault();

  const { document } = this;

  new foundry.applications.apps.ImagePopout({
    shareable: true,
    src: document.img,
    uuid: document.uuid,
    window: { title: document.name },
  }).render({ force: true });
};

const registerActorPartials = (): void => {
  void foundry.applications.handlebars.loadTemplates({
    ...SHARED_PARTIALS,
    ...ACTOR_PARTIALS,
  });
};

const syncMoneyInput = (
  input: HTMLInputElement,
  stored: HTMLInputElement,
  shouldKeepCaret: boolean,
): void => {
  const previous = input.value;
  const formatted = formatMoneyInput(previous);
  const start = input.selectionStart ?? previous.length;
  const end = input.selectionEnd ?? start;

  if (previous !== formatted) {
    input.value = formatted;

    if (shouldKeepCaret && document.activeElement === input) {
      input.setSelectionRange(
        moneyCaret(previous, formatted, start),
        moneyCaret(previous, formatted, end),
      );
    }
  }

  stored.value = parseMoneyInput(formatted);
  input.style.width = `${Math.max(formatted.length, 1)}ch`;
};

/*
 * Видимое поле без name: в нём пробелы тысяч.
 * В документ уходит соседнее hidden с голым числом.
 */
const bindMoneyInput = (root: HTMLElement): void => {
  const input = root.querySelector('input.wod-money');
  const stored = root.querySelector('input.wod-money-value');

  if (!(input instanceof HTMLInputElement) || !(stored instanceof HTMLInputElement)) {
    return;
  }

  input.addEventListener('input', () => {
    syncMoneyInput(input, stored, true);
  });
  input.addEventListener('change', () => {
    syncMoneyInput(input, stored, false);
  });
  syncMoneyInput(input, stored, false);
};

const bindNameInput = (root: HTMLElement): void => {
  const input = root.querySelector('textarea.wod-name');

  if (!(input instanceof HTMLTextAreaElement)) {
    return;
  }

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') {
      return;
    }

    event.preventDefault();
    input.blur();
  });
};

const bindSheetMinWidth = (root: HTMLElement, minWidth: number): void => {
  root.style.minWidth = `${minWidth}px`;
};

interface TabScroll {
  id: string;
  top: number;
}

const tabScrolls = new WeakMap<object, TabScroll>();

const captureActiveTabScroll = (root: HTMLElement): TabScroll | undefined => {
  const tab = root.querySelector('.tab.wod-tab.active');

  if (!(tab instanceof HTMLElement)) {
    return undefined;
  }

  const id = tab.dataset['tab'];

  if (isNil(id) || isEmpty(id)) {
    return undefined;
  }

  return { id, top: tab.scrollTop };
};

const restoreActiveTabScroll = (root: HTMLElement, scroll: TabScroll | undefined): void => {
  if (isNil(scroll) || scroll.top === 0) {
    return;
  }

  for (const tab of root.querySelectorAll('.tab.wod-tab')) {
    if (!(tab instanceof HTMLElement) || tab.dataset['tab'] !== scroll.id) {
      continue;
    }

    tab.scrollTop = scroll.top;

    return;
  }
};

const LEVEL_KINDS = ['ability', 'attribute'] as const;

type LevelKind = (typeof LEVEL_KINDS)[number];

const isLevelKind = (value: string | undefined): value is LevelKind => includes(LEVEL_KINDS, value);

const clearTraitLevelTip = (node: HTMLElement): void => {
  delete node.dataset['tooltip'];
  delete node.dataset['tooltipText'];
};

const paintTraitLevelTip = (
  node: HTMLElement,
  actor: WodActorSheet['document'],
  shouldShowTips: boolean,
): void => {
  const kind = node.dataset['levelKind'];
  const id = node.dataset['levelId'];

  if (!isLevelKind(kind) || isNil(id) || isEmpty(id)) {
    return;
  }

  if (!shouldShowTips) {
    clearTraitLevelTip(node);

    return;
  }

  const value = traitRating(actor, kind, id);
  const key = kind === 'ability' ? abilityLevelKey(id, value) : attributeLevelKey(id, value);

  if (isNil(key)) {
    clearTraitLevelTip(node);

    return;
  }

  const text = kind === 'ability' ? abilityLevelText(id, value) : attributeLevelText(id, value);

  writeElementAttribute(node, 'data-tooltip', key);

  if (isNil(text)) {
    delete node.dataset['tooltipText'];

    return;
  }

  writeElementAttribute(node, 'data-tooltip-text', text);
};

const paintTraitLevelTips = (
  root: ParentNode,
  actor: WodActorSheet['document'],
): void => {
  const shouldShowTips = shouldShowLevelTooltips();

  for (const node of root.querySelectorAll('[data-level-kind]')) {
    if (node instanceof HTMLElement) {
      paintTraitLevelTip(node, actor, shouldShowTips);
    }
  }
};

const writeWoundVignette = (root: HTMLElement, boxes: readonly string[]): void => {
  const value = String(shouldShowPortraitWoundVignette() ? woundVignette(boxes) : 0);

  for (const portrait of root.querySelectorAll('.wod-portrait')) {
    if (!(portrait instanceof HTMLElement)) {
      continue;
    }

    portrait.style.setProperty('--wod-wound', value);
  }
};

const syncSidebarDisplays = (root: HTMLElement, actor: WodActorSheet['document']): void => {
  const { system } = actor;
  const wound = describeCurrentWound(system.health.boxes);
  const initiative = traitRating(actor, 'attribute', 'dexterity') + traitRating(actor, 'attribute', 'wits');
  const soak = traitRating(actor, 'attribute', 'stamina');

  const woundBadge = root.querySelector('.wod-portrait__wound');

  if (woundBadge instanceof HTMLElement) {
    woundBadge.textContent = wound.badgeLabel;
    woundBadge.hidden = isEmpty(wound.badgeLabel);
  }

  const healthSummary = root.querySelector('.wod-health-summary');

  if (healthSummary instanceof HTMLElement) {
    healthSummary.textContent = wound.summaryLabel;
    healthSummary.classList.toggle('is-wounded', wound.isWounded);
  }

  const wpReadout = root.querySelector('.wod-willpower-readout');

  if (wpReadout instanceof HTMLElement) {
    wpReadout.textContent = `${system.willpower.temporary} / ${system.willpower.permanent}`;
  }

  const humanity: unknown = Reflect.get(system, 'humanity');
  const soulRating = root.querySelector('.wod-soul-rating');

  if (soulRating instanceof HTMLElement && isNumber(humanity)) {
    soulRating.textContent = `${humanity}/10`;
  }

  const initNode = root.querySelector('.wod-metric-init');

  if (initNode instanceof HTMLElement) {
    initNode.textContent = `1d10 + ${initiative}`;
  }

  const soakNode = root.querySelector('.wod-metric-soak');

  if (soakNode instanceof HTMLElement) {
    soakNode.textContent = `${soak}d10`;
  }

  const woundMetric = root.querySelector('.wod-metric-wound');

  if (woundMetric instanceof HTMLElement) {
    woundMetric.textContent = wound.penaltyShort;
    woundMetric.classList.toggle('is-wounded', wound.isWounded);
  }
};

abstract class WodActorSheet extends SheetBase {
  public static override DEFAULT_OPTIONS = {
    actions: {
      createItem,
      deleteItem,
      loadSoak,
      openItem,
      openPool,
      rollInitiative: rollSheetInitiative,
      sheetSettings,
      showPortrait,
      togglePlayMode,
    },
    classes: ['wod-revised', 'sheet', 'actor'],
    form: { submitOnChange: true },
    position: { height: 800, width: actorSheetMinWidth() },
    window: { resizable: true },
  };

  public static override TABS = {
    [SHEET_TAB_GROUP]: {
      initial: 'stats',
      tabs: map(SHEET_TAB_IDS, id => ({
        id,
        label: `WOD.Tab.${id}`,
      })),
    },
  };

  public override tabGroups: Record<string, string> = {
    [SHEET_TAB_GROUP]: 'stats',
  };

  protected get trackSystemKeys(): readonly string[] {
    return CORE_TRACK_SYSTEM_KEYS;
  }

  protected get traitMax(): number {
    return characterTraitMax(this.document.system);
  }

  /**
   * Меню вешается на рамку окна, она живёт между перерисовками: создаём один раз.
   */
  public override async _onFirstRender(context: unknown, options: unknown): Promise<void> {
    await super._onFirstRender(context, options);
    this._createContextMenu(() => this.getOwnedItemContextOptions(), '[data-item-id]', {
      hookName: 'getWodItemContextOptions',
      parentClassHooks: false,
    });
  }

  public override async _onRender(context: unknown, options: unknown): Promise<void> {
    await super._onRender(context, options);

    const minWidth = actorSheetMinWidth(this.traitMax);

    bindMoneyInput(this.element);
    bindNameInput(this.element);
    bindSheetMinWidth(this.element, minWidth);
    bindPoolUi(this);

    if (this.element instanceof HTMLElement) {
      if (this.element.offsetWidth > 0 && this.element.offsetWidth < minWidth) {
        this.setPosition({ width: minWidth });
      }

      restoreActiveTabScroll(this.element, tabScrolls.get(this));
    }
  }

  public override async _prepareContext(options: unknown): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);
    const { document, traitMax } = this;
    const { system } = document;
    const abilitySet = ABILITY_SETS[system.abilitySet];
    const packedBoxes = packWoundBoxes(system.health.boxes);
    const shouldShowTips = shouldShowLevelTooltips();
    const currency = currencySymbol();
    const wound = describeCurrentWound(packedBoxes);
    const experienceCurrent = system.experience?.current ?? 0;
    const experienceTotal = system.experience?.total ?? 0;
    const experienceSpent = Math.max(0, experienceTotal - experienceCurrent);
    const initiativeModifier = traitRating(document, 'attribute', 'dexterity')
      + traitRating(document, 'attribute', 'wits');
    const soakDice = traitRating(document, 'attribute', 'stamina');

    return {
      ...context,
      abilityColumns: map(ABILITY_CATEGORY_ORDER, category => ({
        category,
        items: map(abilitySet[category], (id) => {
          const base = traitBaseRating(document, 'ability', id);
          const effective = traitRating(document, 'ability', id);
          const bonus = traitBonusOf(document, 'ability', id);

          return {
            bonus,
            bonusLabel: formatTraitBonus(bonus),
            id,
            label: `WOD.Ability.${id}`,
            levelKey: shouldShowTips ? abilityLevelKey(id, effective) : undefined,
            levelTip: shouldShowTips ? abilityLevelText(id, effective) : undefined,
            max: traitMax,
            specializations: specializationRows(document.items.contents, 'ability', id),
            value: base,
          };
        }),
        label: `WOD.AbilityCategory.${category}`,
      })),
      actor: document,
      attributeGroups: map(ATTRIBUTE_GROUP_ORDER, group => ({
        attributes: map(ATTRIBUTE_GROUPS[group], (key) => {
          const base = traitBaseRating(document, 'attribute', key);
          const effective = traitRating(document, 'attribute', key);
          const bonus = traitBonusOf(document, 'attribute', key);

          return {
            bonus,
            bonusLabel: formatTraitBonus(bonus),
            key,
            label: `WOD.Attribute.${key}`,
            levelKey: shouldShowTips ? attributeLevelKey(key, effective) : undefined,
            levelTip: shouldShowTips ? attributeLevelText(key, effective) : undefined,
            max: traitMax,
            specializations: specializationRows(document.items.contents, 'attribute', key),
            value: base,
          };
        }),
        group,
        label: `WOD.AttributeGroup.${group}`,
      })),
      canRollPool: document.isOwner,
      currencySymbol: currency,
      experienceCurrent,
      experienceSpent,
      experienceTotal,
      hasPortrait: document.img !== DEFAULT_ACTOR_IMG && document.img !== '',
      healthIcon: HEALTH_ICON,
      healthLevels: prepareHealthLevels(packedBoxes.length),
      healthStates: join(packedBoxes, '|'),
      initiativeModifier,
      isPlayMode: isPlayModeOf(this),
      isWounded: wound.isWounded,
      meritFlawColumns: prepareMeritFlawColumns(document.items.contents),
      moneyIcon: MONEY_ICON,
      moneyLabel: formatMoneyInput(String(system.money)),
      secondaryAbilityColumns: prepareSecondaryAbilityColumns(document, traitMax),
      sheetTabs: prepareSheetTabs(get(this.tabGroups, SHEET_TAB_GROUP, 'stats')),
      showMoney: shouldShowMoney(),
      showSecondaryAbilities: shouldShowSecondaryAbilities(document),
      soakDice,
      system,
      traitMax,
      useMoneyIcon: currency === '$',
      willpowerMax: WILLPOWER_MAX,
      woundBadgeLabel: wound.badgeLabel,
      woundPenaltyShort: wound.penaltyShort,
      woundSummaryLabel: wound.summaryLabel,
      woundVignette: shouldShowPortraitWoundVignette() ? woundVignette(packedBoxes) : 0,
    };
  }

  public override async _preRender(context: unknown, options: unknown): Promise<void> {
    if (this.rendered && this.element instanceof HTMLElement) {
      const scroll = captureActiveTabScroll(this.element);

      if (isNil(scroll)) {
        tabScrolls.delete(this);
      } else {
        tabScrolls.set(this, scroll);
      }
    }

    await super._preRender(context, options);
  }

  public override async close(options: object = {}): Promise<this> {
    await disposePoolUi(this);
    await super.close(options);

    return this;
  }

  public override async render(options: unknown = {}, extra: unknown = {}): Promise<this> {
    if (this.rendered && shouldPatchTracks(resolveRenderOptions(options, extra), this.trackSystemKeys)) {
      this.syncTracks();

      return this;
    }

    await super.render(options, extra);

    return this;
  }

  public override setPosition(position: object = {}): unknown {
    const next = { ...(position as { height?: number; width?: number }) };
    const minWidth = actorSheetMinWidth(this.traitMax);

    if (isNumber(next.width)) {
      next.width = Math.max(minWidth, next.width);
    }

    const placed = super.setPosition(next);

    if (this.element instanceof HTMLElement) {
      bindSheetMinWidth(this.element, minWidth);
    }

    return placed;
  }

  protected getOwnedItemContextOptions(): object[] {
    return [
      {
        icon: '<i class="fa-solid fa-trash"></i>',
        name: 'DOCUMENT.Delete',
        callback: (target: HTMLElement) => {
          void deleteOwnedItem(this, target);
        },
        condition: () => this.isEditable,
      },
    ];
  }

  protected syncTracks(): void {
    const { document, element } = this;
    const { system } = document;
    const healthStates = join(packWoundBoxes(system.health.boxes), '|');
    const permanent = String(system.willpower.permanent);
    const temporary = String(system.willpower.temporary);

    writeWoundVignette(element, system.health.boxes);

    for (const health of element.querySelectorAll('wod-health')) {
      writeElementAttribute(health, 'states', healthStates);
    }

    for (const willpower of element.querySelectorAll('wod-willpower')) {
      writeElementAttribute(willpower, 'permanent', permanent);
      writeElementAttribute(willpower, 'temporary', temporary);
    }

    for (const dots of element.querySelectorAll('wod-dots')) {
      const name = dots.getAttribute('name');

      if (isNil(name) || isEmpty(name)) {
        continue;
      }

      const uuid = dots.getAttribute('document-uuid');
      const source = isNil(uuid) || isEmpty(uuid) || uuid === document.uuid
        ? document
        : foundry.utils.fromUuidSync(uuid);

      if (isNil(source)) {
        continue;
      }

      writeElementAttribute(dots, 'value', String(Number(get(source, name, 0))));
    }

    paintTraitLevelTips(element, document);
    syncSidebarDisplays(element, document);
    syncPoolAfterTracks(this);
  }
}

export {
  registerActorPartials,
  WodActorSheet,
};

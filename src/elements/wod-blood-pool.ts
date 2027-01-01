import clamp from 'lodash/clamp';
import times from 'lodash/times';

import { BLOOD_POOL_CEILING, BLOOD_POOL_INITIAL } from '../config';
import { WodTrackElement } from './wod-track';

const GRID_MAX_BOXES = 20;
const ELDER_BAR_SEGMENTS = 20;

const buildStepButton = (label: string, index: number, isDisabled: boolean): HTMLButtonElement => {
  const button = document.createElement('button');

  button.type = 'button';
  button.className = 'wod-blood-step';
  button.dataset['index'] = String(index);
  button.textContent = label;
  button.disabled = isDisabled;

  return button;
};

/* eslint-disable unicorn/consistent-class-member-order --
 * custom element callbacks stay together; member order is perfectionist/sort-classes
 */
export class WodBloodPoolElement extends WodTrackElement {
  public static get observedAttributes(): string[] {
    return ['max', 'value'];
  }

  protected override onPointer(index: number, button: 'left' | 'right'): void {
    void this.#commit(index, button);
  }

  protected override paint(): void {
    const max = this.#max();
    const current = this.#value(max);

    this.replaceChildren();

    if (max <= GRID_MAX_BOXES) {
      this.#paintGrid(max, current);

      return;
    }

    this.#paintElderBar(max, current);
  }

  async #commit(index: number, button: 'left' | 'right'): Promise<void> {
    const max = this.#max();
    const current = this.#value(max);

    if (max > GRID_MAX_BOXES) {
      const delta = index < 0 ? -1 : 1;
      const nextElder = clamp(current + delta, 0, max);

      if (nextElder === current) {
        return;
      }

      this.write('value', String(nextElder));
      await this.updateDocument({ system: { bloodPool: { value: nextElder } } });

      return;
    }

    if (index >= max) {
      return;
    }

    const clicked = index + 1;
    const next = clamp(button === 'right' || current === clicked ? index : clicked, 0, max);

    if (next === current) {
      return;
    }

    this.write('value', String(next));
    await this.updateDocument({ system: { bloodPool: { value: next } } });
  }

  #max(): number {
    if (this.hasAttribute('max')) {
      return clamp(this.readNumber('max'), 1, BLOOD_POOL_CEILING);
    }

    return BLOOD_POOL_INITIAL;
  }

  #paintElderBar(max: number, current: number): void {
    const row = document.createElement('div');
    const bar = document.createElement('div');
    const filledSegments = Math.round((current / max) * ELDER_BAR_SEGMENTS);

    row.className = 'wod-blood-elder';
    bar.className = 'wod-blood-elder__bar';

    times(ELDER_BAR_SEGMENTS, (index) => {
      const pip = document.createElement('span');

      pip.className = 'wod-blood-elder__pip';

      if (index < filledSegments) {
        pip.classList.add('is-filled');
      }

      bar.append(pip);
    });

    row.append(
      buildStepButton('−', -1, current <= 0),
      bar,
      buildStepButton('+', 1, current >= max),
    );
    this.append(row);
  }

  #paintGrid(max: number, current: number): void {
    const grid = document.createElement('div');

    grid.className = 'wod-blood-grid';

    times(max, (index) => {
      const box = document.createElement('button');

      box.type = 'button';
      box.dataset['index'] = String(index);
      box.className = 'wod-blood-box';
      box.classList.add(index < current ? 'is-filled' : 'is-empty');
      box.title = `${game.i18n.localize('WOD.Field.bloodPool')}: ${index + 1}/${max}`;
      grid.append(box);
    });

    this.append(grid);
  }

  #value(max: number): number {
    return clamp(this.readNumber('value'), 0, max);
  }
}
/* eslint-enable unicorn/consistent-class-member-order */

export const registerWodBloodPool = (): void => {
  if (customElements.get('wod-blood-pool')) {
    return;
  }

  customElements.define('wod-blood-pool', WodBloodPoolElement);
};

import { MORALITY_TRACK_SYSTEM_KEYS, prepareMoralityContext } from './morality-context';
import { WodActorSheet } from './wod-sheet';

export class MortalActorSheet extends WodActorSheet {
  public static override PARTS = {
    body: { template: 'systems/wod-revised/templates/actor/mortal.hbs' },
  };

  protected override get trackSystemKeys(): readonly string[] {
    return [...super.trackSystemKeys, ...MORALITY_TRACK_SYSTEM_KEYS];
  }

  public override async _prepareContext(options: unknown): Promise<Record<string, unknown>> {
    const context = await super._prepareContext(options);

    return {
      ...context,
      ...prepareMoralityContext(this.document),
    };
  }
}

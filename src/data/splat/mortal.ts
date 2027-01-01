import type { ArchetypeSystem, CharacterSystem, MoralitySystem } from '../actor/rules';

import { CharacterDataModel } from '../actor/character';
import { archetypesSchema, moralitySchema } from '../actor/schema';

interface MortalSystem extends ArchetypeSystem, CharacterSystem, MoralitySystem {}

class MortalDataModel extends CharacterDataModel {
  public static override defineSchema(): Record<string, unknown> {
    return {
      ...super.defineSchema(),
      ...archetypesSchema(),
      ...moralitySchema(),
    };
  }
}

export type { MortalSystem };
export { MortalDataModel };

import includes from 'lodash/includes';

const RESOURCE_IDS = [
  'blood',
  'conviction',
  'gnosis',
  'rage',
  'willpower',
] as const;

type ResourceId = (typeof RESOURCE_IDS)[number];

interface ResourceState {
  current: number;
  max: number;
  perTurn?: number;
}

const isResourceId = (value: unknown): value is ResourceId => includes(
  RESOURCE_IDS as readonly unknown[],
  value,
);

const hasEnoughResource = (state: ResourceState | undefined, amount = 1): boolean => (
  state !== undefined && amount > 0 && state.current >= amount
);

export type {
  ResourceId,
  ResourceState,
};
export {
  hasEnoughResource,
  isResourceId,
  RESOURCE_IDS,
};

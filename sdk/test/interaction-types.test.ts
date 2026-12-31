import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  InputKeys,
  InputRequest,
  InputState,
  PlayerState,
  WorldState,
} from '../src/types.ts';
import { makeState } from './helpers.ts';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Expect<T extends true> = T;

type _AttackKey = Expect<Equal<InputKeys['attack'], boolean | undefined>>;
type _UseKey = Expect<Equal<InputKeys['use'], boolean | undefined>>;
type _RequiredKeyNames = Expect<
  Equal<
    keyof Required<InputKeys>,
    'forward' | 'back' | 'left' | 'right' | 'jump' | 'sneak' | 'sprint' | 'attack' | 'use'
  >
>;
type _InputStateKeys = Expect<Equal<InputState['keys'], Required<InputKeys>>>;
type _SelectSlot = Expect<Equal<InputRequest['select_slot'], number | undefined>>;
type _CloseScreen = Expect<Equal<InputRequest['close_screen'], boolean | undefined>>;
type _ScreenOpen = Expect<Equal<WorldState['screen_open'], boolean | undefined>>;
type _ScreenType = Expect<Equal<WorldState['screen_type'], string | null | undefined>>;
type _Hotbar = Expect<
  Equal<PlayerState['hotbar'], { slot: number; item: string; count: number }[] | undefined>
>;
type _OffHand = Expect<Equal<PlayerState['off_hand'], { item: string; count: number } | undefined>>;
type _AttackStrength = Expect<Equal<PlayerState['attack_strength'], number | undefined>>;
type _UsingItem = Expect<
  Equal<
    PlayerState['using_item'],
    | {
        active: boolean;
        item?: { item: string; count: number };
        remaining_ticks?: number;
        ticks_used?: number;
      }
    | undefined
  >
>;
type _Breaking = Expect<
  Equal<
    PlayerState['breaking'],
    | { active: boolean; progress: number; x?: number; y?: number; z?: number }
    | undefined
  >
>;

const allFalseKeys: Required<InputKeys> = {
  forward: false,
  back: false,
  left: false,
  right: false,
  jump: false,
  sneak: false,
  sprint: false,
  attack: false,
  use: false,
};

test('interaction request fields type-check and preserve their values', () => {
  const request: InputRequest = {
    seq: 12,
    lease_ms: 250,
    keys: { forward: true, attack: true, use: true },
    select_slot: 8,
    close_screen: true,
  };

  assert.equal(request.keys?.attack, true);
  assert.equal(request.keys?.use, true);
  assert.equal(request.select_slot, 8);
  assert.equal(request.close_screen, true);
  assert.equal(Object.keys(allFalseKeys).length, 9);
  assert.deepEqual(Object.keys(allFalseKeys).sort(), [
    'attack',
    'back',
    'forward',
    'jump',
    'left',
    'right',
    'sneak',
    'sprint',
    'use',
  ]);
});

test('interaction observations carry screen, hotbar, off-hand, attack, using, and breaking fields', () => {
  const hotbar: NonNullable<PlayerState['hotbar']> = [
    { slot: 0, item: 'minecraft:diamond_sword', count: 1 },
    { slot: 1, item: 'minecraft:bow', count: 1 },
    { slot: 2, item: 'minecraft:arrow', count: 32 },
    { slot: 3, item: 'minecraft:golden_apple', count: 2 },
    { slot: 4, item: 'minecraft:oak_planks', count: 64 },
    { slot: 5, item: 'minecraft:torch', count: 16 },
    { slot: 6, item: 'minecraft:water_bucket', count: 1 },
    { slot: 7, item: 'minecraft:bread', count: 5 },
    { slot: 8, item: 'minecraft:iron_pickaxe', count: 1 },
  ];
  const usingItem: NonNullable<PlayerState['using_item']> = {
    active: true,
    item: { item: 'minecraft:golden_apple', count: 2 },
    remaining_ticks: 24,
    ticks_used: 8,
  };
  const breaking: NonNullable<PlayerState['breaking']> = {
    active: true,
    progress: 0.5,
    x: 1,
    y: 64,
    z: 2,
  };
  const input: InputState = {
    active: true,
    seq: 5,
    lease_ms: 250,
    remaining_ms: 200,
    keys: { ...allFalseKeys, use: true },
  };

  const state: WorldState = makeState(
    {
      hotbar,
      off_hand: { item: 'minecraft:shield', count: 1 },
      attack_strength: 0.8,
      using_item: usingItem,
      breaking,
    },
    {
      screen_open: true,
      screen_type: 'minecraft:crafting',
      input,
    },
  );

  assert.equal(state.screen_open, true);
  assert.equal(state.screen_type, 'minecraft:crafting');
  assert.equal(state.player?.hotbar?.length, 9);
  assert.deepEqual(
    state.player?.hotbar?.map((slot) => slot.slot),
    [0, 1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(state.player?.off_hand, { item: 'minecraft:shield', count: 1 });
  assert.equal(state.player?.attack_strength, 0.8);
  assert.deepEqual(state.player?.using_item, usingItem);
  assert.deepEqual(state.player?.breaking, breaking);
  assert.equal(state.input?.keys.attack, false);
  assert.equal(state.input?.keys.use, true);
  assert.equal(Object.keys(state.input?.keys ?? {}).length, 9);
});

test('screen_type accepts null and inactive using/breaking observations remain valid', () => {
  const state: WorldState = makeState(
    {
      using_item: { active: false },
      breaking: { active: false, progress: 0 },
    },
    { screen_open: false, screen_type: null },
  );

  assert.equal(state.screen_open, false);
  assert.equal(state.screen_type, null);
  assert.equal(state.player?.using_item?.active, false);
  assert.equal(state.player?.using_item?.item, undefined);
  assert.equal(state.player?.breaking?.active, false);
  assert.equal(state.player?.breaking?.progress, 0);
});

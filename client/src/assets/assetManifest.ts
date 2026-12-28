export type AssetType = 'model' | 'texture';

export interface CollisionHint {
  shape: 'none' | 'box' | 'cylinder';
  /** Informative hint only — server/client collisions always use shared map AABB configs. */
  note: string;
}

export type AssetFallbackId =
  | 'blockout'
  | 'char_survivor'
  | 'char_granny'
  | 'door_wood'
  | 'door_exit_metal'
  | 'hide_wardrobe'
  | 'hide_under_bed'
  | 'hide_shower_curtain'
  | 'hide_locker'
  | 'station_breaker'
  | 'station_relay'
  | 'item_key'
  | 'item_fuse'
  | 'item_battery'
  | 'item_cell'
  | 'item_noise_maker'
  | 'bear_trap'
  | 'prop_sofa'
  | 'prop_armchair'
  | 'prop_coffee_table'
  | 'prop_tv_stand'
  | 'prop_bookshelf'
  | 'prop_dining_table'
  | 'prop_chair'
  | 'prop_kitchen_counter'
  | 'prop_fridge'
  | 'prop_stove'
  | 'prop_sink_unit'
  | 'prop_toilet'
  | 'prop_bath_vanity'
  | 'prop_bed_frame'
  | 'prop_nightstand'
  | 'prop_desk'
  | 'prop_radiator'
  | 'prop_floor_lamp'
  | 'prop_ceiling_lamp'
  | 'prop_coat_rack'
  | 'prop_picture_frame'
  | 'prop_stair_step'
  | 'prop_rug'
  | 'hide_pantry'
  | 'hide_laundry'
  | 'hide_garage_cabinet'
  | 'prop_washer'
  | 'prop_dryer'
  | 'prop_workbench'
  | 'prop_storage_shelf'
  | 'prop_car_sedan'
  | 'prop_porch_chair'
  | 'prop_grandfather_clock'
  | 'prop_bathtub'
  | 'hide_bush'
  | 'hide_hollow_log'
  | 'hide_tent'
  | 'hide_dumpster'
  | 'prop_campfire'
  | 'prop_ruin_pillar'
  | 'prop_ruin_arch'
  | 'prop_rock_boulder'
  | 'prop_wooden_sign'
  | 'prop_picnic_table'
  | 'prop_lantern_post'
  | 'prop_dead_log'
  | 'prop_crate_stack'
  | 'item_keycard'
  | 'hide_desk'
  | 'hide_server_cage'
  | 'hide_copier_cabinet'
  | 'hide_restroom_stall'
  | 'prop_office_chair'
  | 'prop_monitor_setup'
  | 'prop_server_rack'
  | 'prop_copier_machine'
  | 'prop_vending_machine'
  | 'prop_conference_table'
  | 'prop_water_cooler';

export const REGISTERED_FALLBACK_IDS: readonly AssetFallbackId[] = [
  'blockout',
  'char_survivor',
  'char_granny',
  'door_wood',
  'door_exit_metal',
  'hide_wardrobe',
  'hide_under_bed',
  'hide_shower_curtain',
  'hide_locker',
  'hide_pantry',
  'hide_laundry',
  'hide_garage_cabinet',
  'hide_bush',
  'hide_hollow_log',
  'hide_tent',
  'hide_dumpster',
  'hide_desk',
  'hide_server_cage',
  'hide_copier_cabinet',
  'hide_restroom_stall',
  'station_breaker',
  'station_relay',
  'item_key',
  'item_keycard',
  'item_fuse',
  'item_battery',
  'item_cell',
  'item_noise_maker',
  'bear_trap',
  'prop_sofa',
  'prop_armchair',
  'prop_coffee_table',
  'prop_tv_stand',
  'prop_bookshelf',
  'prop_dining_table',
  'prop_chair',
  'prop_kitchen_counter',
  'prop_fridge',
  'prop_stove',
  'prop_sink_unit',
  'prop_toilet',
  'prop_bath_vanity',
  'prop_bed_frame',
  'prop_nightstand',
  'prop_desk',
  'prop_radiator',
  'prop_floor_lamp',
  'prop_ceiling_lamp',
  'prop_coat_rack',
  'prop_picture_frame',
  'prop_stair_step',
  'prop_rug',
  'prop_washer',
  'prop_dryer',
  'prop_workbench',
  'prop_storage_shelf',
  'prop_car_sedan',
  'prop_porch_chair',
  'prop_grandfather_clock',
  'prop_bathtub',
  'prop_campfire',
  'prop_ruin_pillar',
  'prop_ruin_arch',
  'prop_rock_boulder',
  'prop_wooden_sign',
  'prop_picnic_table',
  'prop_lantern_post',
  'prop_dead_log',
  'prop_crate_stack',
  'prop_office_chair',
  'prop_monitor_setup',
  'prop_server_rack',
  'prop_copier_machine',
  'prop_vending_machine',
  'prop_conference_table',
  'prop_water_cooler',
];

export interface AssetManifestEntry {
  id: string;
  url: string;
  type: AssetType;
  scale: number;
  fallbackId: AssetFallbackId;
  collisionHint: CollisionHint;
  /** True when a packaged binary file ships inside /client/public/assets/. */
  packaged: boolean;
  category: 'character' | 'door' | 'hiding_spot' | 'station' | 'item' | 'prop' | 'trap';
  source: string;
  license: string;
}

export interface AssetManifest {
  version: number;
  dracoDecoderPath: string;
  assets: AssetManifestEntry[];
}

const COMMON_GAME_ASSETS: readonly string[] = [
  'char_survivor',
  'char_granny',
  'door_wood',
  'door_exit_metal',
  'item_key',
  'item_keycard',
  'item_fuse',
  'item_battery',
  'item_cell',
  'item_noise_maker',
  'station_breaker',
  'station_relay',
  'bear_trap',
];

const MAP_ASSET_IDS: Readonly<Record<'apartment' | 'house' | 'forest' | 'office', readonly string[]>> = {
  apartment: [
    'hide_under_bed', 'hide_shower_curtain', 'hide_wardrobe', 'hide_locker',
    'prop_armchair', 'prop_bath_vanity', 'prop_bed_frame', 'prop_bookshelf', 'prop_chair',
    'prop_coat_rack', 'prop_coffee_table', 'prop_desk', 'prop_dining_table', 'prop_floor_lamp',
    'prop_fridge', 'prop_kitchen_counter', 'prop_nightstand', 'prop_radiator', 'prop_sofa',
    'prop_stove', 'prop_toilet', 'prop_tv_stand',
  ],
  house: [
    'hide_wardrobe', 'hide_under_bed', 'hide_pantry', 'hide_laundry', 'hide_garage_cabinet',
    'prop_armchair', 'prop_bathtub', 'prop_bath_vanity', 'prop_bed_frame', 'prop_bookshelf',
    'prop_car_sedan', 'prop_chair', 'prop_coat_rack', 'prop_coffee_table', 'prop_desk',
    'prop_dining_table', 'prop_dryer', 'prop_floor_lamp', 'prop_fridge', 'prop_grandfather_clock',
    'prop_kitchen_counter', 'prop_nightstand', 'prop_porch_chair', 'prop_radiator', 'prop_sofa',
    'prop_storage_shelf', 'prop_stove', 'prop_toilet', 'prop_tv_stand', 'prop_washer', 'prop_workbench',
  ],
  forest: [
    'hide_bush', 'hide_hollow_log', 'hide_wardrobe', 'hide_tent', 'hide_dumpster',
    'prop_campfire', 'prop_crate_stack', 'prop_dead_log', 'prop_lantern_post', 'prop_picnic_table',
    'prop_rock_boulder', 'prop_ruin_arch', 'prop_ruin_pillar', 'prop_wooden_sign',
  ],
  office: [
    'hide_desk', 'hide_wardrobe', 'hide_server_cage', 'hide_copier_cabinet', 'hide_locker', 'hide_restroom_stall',
    'prop_bath_vanity', 'prop_bookshelf', 'prop_coffee_table', 'prop_conference_table', 'prop_copier_machine',
    'prop_crate_stack', 'prop_desk', 'prop_dining_table', 'prop_fridge', 'prop_monitor_setup',
    'prop_office_chair', 'prop_server_rack', 'prop_sofa', 'prop_storage_shelf', 'prop_toilet',
    'prop_vending_machine', 'prop_water_cooler',
  ],
};

export function getAssetIdsForMap(mapId: 'apartment' | 'house' | 'forest' | 'office'): Set<string> {
  return new Set<string>([...COMMON_GAME_ASSETS, ...MAP_ASSET_IDS[mapId]]);
}

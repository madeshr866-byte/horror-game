# Asset Credits & Licenses

All assets packaged in `/client/public/assets` are **CC0-1.0 (Public Domain)** procedural placeholders generated inside this repository so the game runs offline with zero external dependencies and zero licensing risk.

The `AssetManager` (`client/src/assets/AssetManager.ts`) supports **GLTF/GLB**, **DRACO**, and **Meshopt** compression. To replace any placeholder with a production CC0 model from **Kenney** (kenney.nl), **Quaternius** (quaternius.com), or **Poly Haven** (polyhaven.com):

1. Drop the `.glb` file into `client/public/assets/models/<id>.glb`.
2. Ensure `"packaged": true` in `client/public/assets/manifest.json` (and adjust `scale` if needed).
3. Update the row below with the asset author, source URL, and exact license.
4. For DRACO-compressed `.glb` files, place `draco_decoder.wasm` / `draco_decoder.js` / `draco_wasm_wrapper.js` in `client/public/assets/draco/`.

| Asset ID | Path | Source | License | Notes |
| --- | --- | --- | --- | --- |
| `char_survivor` | `/assets/models/char_survivor.glb` (procedural fallback active) | In-repo `proceduralCharacters.ts` (`SkinnedMesh` + `AnimationClip`s) | CC0-1.0 | Drop-in ready for rigged CC0 humanoid GLB (`idle`, `walk`, `sprint`, `crouch`, `caught`, `hide`) |
| `char_granny` | `/assets/models/char_granny.glb` (procedural fallback active) | In-repo `proceduralCharacters.ts` (`SkinnedMesh` + `AnimationClip`s + lantern) | CC0-1.0 | Drop-in ready for rigged CC0 Granny GLB (`idle`, `walk`, `run`, `attack`, `stunned`) |
| `door_wood` | `/assets/models/door_wood.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Panelled apartment interior door |
| `door_exit_metal` | `/assets/models/door_exit_metal.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Reinforced stairwell fire exit door with push bar |
| `hide_wardrobe` | `/assets/models/hide_wardrobe.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Double-door wooden wardrobe with louvered gap |
| `hide_under_bed` | `/assets/models/hide_under_bed.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Raised slatted bed frame with crawlspace |
| `hide_shower_curtain` | `/assets/models/hide_shower_curtain.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Bathtub alcove with pleated shower curtain |
| `station_breaker` | `/assets/models/station_breaker.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Steel breaker box with conduit pipes & switches |
| `station_relay` | `/assets/models/station_relay.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Wall-mounted security relay panel |
| `item_key` | `/assets/models/item_key.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Brass stairwell key |
| `item_fuse` | `/assets/models/item_fuse.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Glass cartridge fuse with metal caps |
| `item_battery` | `/assets/models/item_battery.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Heavy objective battery pack |
| `item_cell` | `/assets/models/item_cell.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Cylindrical flashlight battery cell |
| `item_noise_maker` | `/assets/models/item_noise_maker.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Wind-up distraction noise maker |
| `bear_trap` | `/assets/models/bear_trap.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Steel jaw trap with pressure pan |
| `prop_sofa` | `/assets/models/prop_sofa.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Living room sofa |
| `prop_armchair` | `/assets/models/prop_armchair.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Upholstered armchair |
| `prop_coffee_table` | `/assets/models/prop_coffee_table.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Low wooden coffee table |
| `prop_tv_stand` | `/assets/models/prop_tv_stand.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Media stand with CRT television |
| `prop_bookshelf` | `/assets/models/prop_bookshelf.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Wooden bookcase with shelves |
| `prop_dining_table` | `/assets/models/prop_dining_table.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Kitchen dining table |
| `prop_chair` | `/assets/models/prop_chair.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Dining/desk chair (instanced in scenes) |
| `prop_kitchen_counter` | `/assets/models/prop_kitchen_counter.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Base kitchen cabinet counter with sink basin |
| `prop_fridge` | `/assets/models/prop_fridge.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Retro apartment refrigerator |
| `prop_stove` | `/assets/models/prop_stove.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Gas range stove with burners |
| `prop_toilet` | `/assets/models/prop_toilet.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Porcelain toilet |
| `prop_bath_vanity` | `/assets/models/prop_bath_vanity.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Bathroom sink vanity and mirror |
| `prop_desk` | `/assets/models/prop_desk.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Study/bedroom desk |
| `prop_nightstand` | `/assets/models/prop_nightstand.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Bedside table |
| `prop_bed_frame` | `/assets/models/prop_bed_frame.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Guest bedroom bed (non-hiding prop) |
| `prop_floor_lamp` | `/assets/models/prop_floor_lamp.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Standing lamp with warm emissive shade |
| `prop_radiator` | `/assets/models/prop_radiator.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Cast-iron wall radiator |
| `prop_coat_rack` | `/assets/models/prop_coat_rack.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Standing entry hall coat rack |
| `hide_pantry` | `/assets/models/hide_pantry.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Tall wooden kitchen pantry cabinet with louvered gap |
| `hide_laundry` | `/assets/models/hide_laundry.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Slatted laundry hamper shelf enclosure |
| `hide_garage_cabinet` | `/assets/models/hide_garage_cabinet.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Heavy steel garage double-door storage cabinet |
| `prop_washer` | `/assets/models/prop_washer.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Front-loading washing machine |
| `prop_dryer` | `/assets/models/prop_dryer.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Utility clothes dryer |
| `prop_workbench` | `/assets/models/prop_workbench.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Garage timber workbench with pegboard |
| `prop_storage_shelf` | `/assets/models/prop_storage_shelf.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Metal utility storage shelving with crates |
| `prop_car_sedan` | `/assets/models/prop_car_sedan.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Parked suburban sedan in garage |
| `prop_porch_chair` | `/assets/models/prop_porch_chair.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Weathered front porch rocking chair |
| `prop_grandfather_clock` | `/assets/models/prop_grandfather_clock.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Antique foyer grandfather clock |
| `prop_bathtub` | `/assets/models/prop_bathtub.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Classic porcelain bathtub |
| `hide_bush` | `/assets/models/hide_bush.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Dense fern thicket hiding spot |
| `hide_hollow_log` | `/assets/models/hide_hollow_log.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Fallen mossy hollow log hiding spot |
| `hide_tent` | `/assets/models/hide_tent.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Canvas A-frame campsite tent hiding spot |
| `hide_dumpster` | `/assets/models/hide_dumpster.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Weathered green metal campsite dumpster |
| `prop_campfire` | `/assets/models/prop_campfire.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Stone fire ring with charred logs and embers |
| `prop_ruin_pillar` | `/assets/models/prop_ruin_pillar.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Weathered mossy stone ruin column |
| `prop_ruin_arch` | `/assets/models/prop_ruin_arch.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Weathered mossy stone ruin archway |
| `prop_rock_boulder` | `/assets/models/prop_rock_boulder.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Faceted granite boulder cluster |
| `prop_wooden_sign` | `/assets/models/prop_wooden_sign.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Weathered wooden trail signpost |
| `prop_picnic_table` | `/assets/models/prop_picnic_table.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Campsite timber picnic table |
| `prop_lantern_post` | `/assets/models/prop_lantern_post.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Wooden trail lantern post |
| `prop_dead_log` | `/assets/models/prop_dead_log.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Fallen mossy timber log prop |
| `prop_crate_stack` | `/assets/models/prop_crate_stack.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Ranger shack wooden supply crate stack |
| `item_keycard` | `/assets/models/item_keycard.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | RFID corporate service-elevator keycard |
| `hide_desk` | `/assets/models/hide_desk.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Office desk with recessed hiding cavity |
| `hide_server_cage` | `/assets/models/hide_server_cage.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Wire-mesh server rack cage bay |
| `hide_copier_cabinet` | `/assets/models/hide_copier_cabinet.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Print-room tall metal supply cabinet |
| `hide_restroom_stall` | `/assets/models/hide_restroom_stall.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Restroom partition stall hiding spot |
| `prop_office_chair` | `/assets/models/prop_office_chair.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Rolling mesh office chair |
| `prop_monitor_setup` | `/assets/models/prop_monitor_setup.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Desktop LCD monitor and keyboard |
| `prop_server_rack` | `/assets/models/prop_server_rack.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | 42U server rack with emissive LED strips |
| `prop_copier_machine` | `/assets/models/prop_copier_machine.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Commercial multifunction copier/printer |
| `prop_vending_machine` | `/assets/models/prop_vending_machine.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Break-room vending machine |
| `prop_conference_table` | `/assets/models/prop_conference_table.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Meeting room conference table |
| `prop_water_cooler` | `/assets/models/prop_water_cooler.glb` | In-repo `client/scripts/generate_assets.mjs` | CC0-1.0 | Bottled office water cooler |
| Procedural PBR Textures | Generated in-memory by `client/src/assets/proceduralTextures.ts` | In-repo procedural CanvasTexture (256/512/1024px) | CC0-1.0 | Plaster, wood, carpet, tiles, concrete, popcorn ceiling, metal, fabric, light pool, forest ground, dirt trail, stone ruins, office carpet, scuffed linoleum, drop ceiling |

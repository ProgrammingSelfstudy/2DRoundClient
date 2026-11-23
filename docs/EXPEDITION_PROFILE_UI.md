# Expedition exchange, friend assist, and personal space

The expedition map routes 远征商城 through `MallWindow2` → `MallSonPanel` → 征战, as in `heroexpedit/view/heroexpedit_window.lua`, `mall/mall_controller.lua`, and `mall/view/mall_son_panel.lua`. The overlay exports the order, prices, bundles, and limits of `Config.ExchangeData.data_shop_exchage_expediton`. The client reads the 征战勋章 balance from `10302` and purchase counts from `13401` type `8`, where `item_id` is the exchange row ID and `ext` key `1` is the count in the current period. `13402` spends medals and credits the reward through the existing transactional shop ledger. The 2026-10-21 `seer-shop.jsonl` capture records the same commands for shop type `31`. Type `8` comes from the restored expedition and mall Lua. H5 omits the three four-star shard bundles. The exchange, bag, and quantity confirmation reuse the original mall layouts.

Friend assist uses `heroexpedit/empoly_panel` and `empoly_panel_item`. The command shapes come from `heroexpedit_controller.lua`, `hero/view/form/form_go_fight_panel.lua`, and `internal/proto/protocols.json`. The capture set has no `24403` or `24405`–`24409` exchanges. The supported list comes from same-server friends who explicitly dispatch an eligible hero. The formation sends the lender's role ID, server ID, and real hero ID. `expedition_data.lua` gives three hires per day, the 150% power rule, one loan per fight, and retirement of the loan after a win. The server retains the hired hero's level, star, break step, displayed power, and ongoing health. The simulation uses base growth stats for borrowed heroes. The original `ext_data` keys are unverified, so replies carry an empty array.

The main HUD portrait opens `roleinfo/role_personal_space_panel` with `role_personal_space_tab_info_panel`. The profile uses the original attribute slots for power, role ID, and VIP in addition to level, guild, and followers. The six-position showcase uses `11211` formation type `22` and the eligible H5 roster. The 2026-10-27 `13-space-friend.jsonl` capture records personal space reads and `10325`, and the 2026-10-22 `newrole-guide.jsonl` capture records the first `10343` rename. The later rename price of 200 diamonds comes from `role_personal_space_tab_info_panel.lua`. The H5 server charges only on a committed rename after the first free one. Built-in portraits use `10325` and `10327`. Secondary personal-space tabs and decoration tabs remain visible as disabled controls. Custom photo upload (`10330`–`10333`) is unavailable.

## Resource pack

Use the integrated `build/dev54-h5` release as the base. It already includes the shop, dungeon and hero layouts and the other integrated H5 features. The overlay adds the personal-space layouts, the original art, and the expedition exchange table.

```sh
assets=/Users/test0/Documents/code/2DRoundAssets
out=$(mktemp -d /tmp/h5-wire3-release.XXXXXX)
mkdir "$out/tables"
python3 -B pipeline/build_expedition_profile_ui.py "$assets/source/restored-source" "$assets/build/dev54-h5" "$out/fragment"
python3 -B pipeline/apply_release_overlay.py "$assets/build/dev54-h5" "$out/fragment" "$out/tables" "$out/final/dev54" --version dev54
```

Run the fixture suite from `web/`. Set `WIRE3_RELEASE` to the final pack, along with the Cocos bundle and TypeScript paths in [H5_BUILD_AND_TIMING.md](H5_BUILD_AND_TIMING.md).

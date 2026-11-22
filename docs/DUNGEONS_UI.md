# H5 历练与副本原版对照

原版视图 Lua 从 `2DRoundAssets/source/restored-source/outputs/lua-restored-paths/0zWHhlnBORyiROK6lvI6VBn6vAbJRQqS/` 读取。数据表来自同一恢复包里的 `readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW/`。下表的 CSB 路径相对于原版 `SI4YKjtXKGfkpPZhfeZcJEE6b4gGZbox/`，图像和图集路径相对于 `resource/`。

| 界面 | 原版 Lua 与 CSB | 原图及运行时布置 |
| --- | --- | --- |
| 历练 | `mainui/mainui_const.lua`、`mainui/view/main_ui_view.lua` 指向第 5 个底部页签；`esecsice/view/esecsice_window.lua` 与 `dailyplay_data.lua` → `esercise/esercise_window.csb`、`esercise/esercise_item.csb` | `bigbg/bigbg_63.jpg`，`activity/activity.plist`，`activity/activity_big/txt_cn_activity_item_{12,11,14,13}.png`。沿用四张卡的顺序、一列 658×305 横幅、间距 18 及原奖励位。 |
| 材料／日常与英雄副本 | `stone_dungeon/view/stone_dungeon_window.lua`、`stone_dungeon_item.lua` 与 `dungeon_stone_data.lua` → `stonedungeon/stone_dungeon_window.csb`、`stone_dungeon_tab.csb`、`stone_dungeon_item.csb` | `activity/activity_big/activity_top.png`、`txt_cn_activity_banner_{1–5}.png`，`activity/activity_tab/activity_tab_{1–5}.png`，`activity_21–24` 难度条、`common_1098` 原按钮、`E20997` 选中效果。依原顺序列出金币、经验、英雄、神器、符文。每个难度一行 125 px，奖励格取自 `backpack/goods_item.csb` 和 `item/` 原物品图。 |
| 远征地图及宝箱 | `heroexpedit/view/heroexpedit_window.lua`、`browse_panel.lua` 与 `expedition_data.lua` → `heroexpedit/hero_expedit_window.csb`、`browse_reward_panel.csb` | `bigbg/heroexpedit/heroexpedit_bg.jpg`，`heroexpedit/heroexpedit.plist` 的地图钉、当前／已过标记及标题，`E51087` 三态宝箱。15 处守卫和 5 处宝箱使用 Lua 坐标，地图可左右拖动。 |
| 远征难度 | `heroexpedit/view/mode_choose_window.lua` → `heroexpedit/mode_choose.csb`、`mode_choose_item.csb` | `heroexpedit/banner/txt_cn_heroexpedit_{1–3}.png`，`common.plist` 的窗口及按钮，原三行难度和奖励格。 |
| 远征守卫 | `heroexpedit/view/heroexpedit_level.lua` → `heroexpedit/level_message.csb` | 原玩家头像组件、头像框、`headicon/`、英雄星级及 `common_90005/90006` 血条。守卫头像保持横排 119 px 间距，按服务端返回的当前星级显示。 |
| 派遣与借将 | `heroexpedit/view/empoly_panel.lua` → `heroexpedit/empoly_panel.csb`、`empoly_panel_item.csb` | `heroexpedit_1–3` 页签帧，`bigbg/bigbg_3.png` 空列表，原头像和战力图标。确认使用 `common/common_alert.csb`，派遣和借用列表有各自的状态。 |
| 布阵 | `hero/view/form/form_go_fight_panel.lua` → `hero/form_go_fight_panel.csb`，更换阵型沿用 `hero/formation_select_panel.csb` | `form/form.plist`、`common.plist` 和原英雄头像／Spine。五列 128 px；远征沿用原血条和雇佣标记 `txt_cn_heroexpedit_1`。 |
| 战斗和结算 | `battle/new_view/battle_scene_view.lua`、`battle_result_view.lua`、`battle_fail_view.lua`、`battle_result_showinfo_window.lua`，以及 `heroexpedit/view/heroexpedit_result_window.lua` → `battle/battle_result_view.csb`、`battle_fail_view.csb`、`battle_result_showinfo.csb` | 材料地图 10007、远征地图 10015，怪物模型从 `unit_data*.lua` 的实际单位定义提取。原 `bigbg_97/98`、`E51300` 胜利、`E51301` 失败及 `battle.plist` 数据统计图。 |
| 扫荡及领取 | `mainui/mainui_controller.lua:handle12742`、`mainui/view/item_exhibition_view.lua` → `mainui/item_exhibition_view.csb` | `levupgrade.plist`、`E51020` 获得道具、`txt_cn_common_notice` 和原物品格。远征自动扫荡沿用旧远征的战斗结算窗。 |

## 入口和服务端

- 第 5 个底部页签的标题按恢复版 Lua 显示「海贼试炼」。第 6 个是公会入口。英雄副本是日常副本的类型 2，关卡为 301–309，和其他材料副本共用 13030–13032。
- 恢复版的历练第三张「长环岛冒险」由 `esecsice_controller.lua` 转入 `PlanesafkController:sender28601`，对应 `planesafk/planesafk_main_window.csb`。旧版英雄远征由 `heroexpedit` 的 244xx 协议和视图提供。这次沿用第三张原图及原卡片，在原说明位置标出「英雄远征」。`adventure/adventure_main_window.csb` 是另一套冒险。无尽试炼与霸气修炼对应 `endlesstrail/endlesstrail_main_window.csb`、`primus/primus_main_window.csb`，点击提示「暂未开放」。
- `practisetower/practise_tower_window.csb` 是修炼塔。现有海底监狱走 `startower/star_tower_main.csb`，从主城及 `?module=tower` 进入，其独立资源叠加见 [PATHS.md](PATHS.md)。
- 日常挑战先按 11211／11212 读写服务端当前采用的主线阵容，再发 13031。扫荡读取 12742 掉落、13030 次数及背包推送。付费确认后重读次数和价格。远征读 24400／24401，守卫布阵读取 24409 并按 24403 提交位置、英雄 ID 和借将所属角色及区服。
- H5 筛选依据现有服务端规则判断实际星级，支持已升到五星的英雄及五星模板的觉醒形态。初始英雄为索隆（和之国，70501）。英雄副本的预览合并原 29903／29904／29905 数量为 29905，实际结算以服务端掉落和背包推送为准。现有 `web/src/proto` 字段已覆盖这些流程。

## 打包与验证

`/tmp/dungeons-ui-release.JZsZxz/dev54-dungeons` 的 manifest 版本是 `dev54`。共 10,517 条路径，其中 10,379 条与指定公会基础包逐项一致。新增 138 条路径，包括 18 份原 CSB 转换、两份原版数据表和 118 条图像、图集及骨骼资源路径。运行资源脚本需要 Pillow 和 LuaJIT。

```sh
ASSETS=/Users/test0/Documents/code/2DRoundAssets
BASE=/tmp/guild-ui-release.RMDJHD/dev54-guild
OUT="$(mktemp -d /tmp/dungeons-ui-release.XXXXXX)"
python3 -B pipeline/build_dungeons_ui.py "$ASSETS/source/restored-source" "$BASE" "$OUT/fragment"
mkdir "$OUT/tables"
python3 -B pipeline/apply_release_overlay.py "$BASE" "$OUT/fragment" "$OUT/tables" "$OUT/dev54-dungeons" --version dev54
```

Web 夹具使用 `DUNGEON_RELEASE` 指向上面的目录、`COCOS_JS_DIR` 指向 Creator 3.8.8 的 `cocos-js`、`COCOS_TYPESCRIPT` 指向其 `typescript/lib/typescript.js`。在 `web/` 下运行 `npm test`，`CAPTURES` 指向服务端 `testdata/captures`，`ASSETS` 指向原资源仓库。现有 `GUILD_RELEASE`、`HERO_GROWTH_RELEASE`、`BACKPACK_RELEASE`、`MAIL_WELFARE_RELEASE`、`SHOP_RELEASE`、`SOCIAL_RELEASE` 也可指向同一合并包。夹具运行实际 Cocos 事件命中、协议编码解码与布局坐标，使用离线战斗渲染和服务端响应。

## 缺项

- 恢复包里找到的是写有「长环岛冒险」的第三张入口图。旧版「英雄远征」独立入口横幅缺失。
- 八个原 NPC 的 `action2.png` 缺失，分别为 `H30029`、`H30032`、`H30037`、`H30049`、`H30052`、`H30057`、`H31052`、`H31061`。清单见 `dungeons-fragment/missing-original-resources.json`。135 个配置单位均定位到原模型的待机素材。
- 远征商店、远征录像播放及其他历练玩法属于本期范围外。远征录像按钮显示原空列表提示。海底监狱的独立叠加包按既有流程发布。

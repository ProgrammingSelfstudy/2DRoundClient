# H5 历练与副本原版对照

原版视图 Lua 从 `2DRoundAssets/source/restored-source/outputs/lua-restored-paths/0zWHhlnBORyiROK6lvI6VBn6vAbJRQqS/` 读取。数据表来自同一恢复包里的 `outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW/`。下表的 CSB 路径相对于原版 `SI4YKjtXKGfkpPZhfeZcJEE6b4gGZbox/`，图像和图集路径相对于 `resource/`。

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
- 恢复版的历练第三张「长环岛冒险」由 `esecsice_controller.lua` 转入 `PlanesafkController:sender28601`，对应 `planesafk/planesafk_main_window.csb`。装有长环岛资源叠加时走 `286xx`，不装时保留原来的「英雄远征」入口说明及 `244xx` 接线；也可用 `?module=expedition` 进入旧远征。`adventure/adventure_main_window.csb` 是另一套冒险。无尽试炼与霸气修炼对应 `endlesstrail/endlesstrail_main_window.csb`、`primus/primus_main_window.csb`，点击提示「暂未开放」。
- 历练末尾另有修炼塔和砸金蛋原版资源入口；主城另有护送及训练营原版图标。四项探索玩法的完整叠加命令、协议及待补项见 [新增探索玩法](H5_FEATURE_STATUS.md#新增探索玩法)。
- `practisetower/practise_tower_window.csb` 是[修炼塔（兔丼监狱）](#修炼塔兔丼监狱)。现有海底监狱走 `startower/star_tower_main.csb`，从主城及 `?module=tower` 进入，其独立资源叠加见 [PATHS.md](PATHS.md)。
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

## 长环岛冒险布局

参照 `planesafk/view/` 和 `planes/view/` 的 Lua，运行时坐标自容器左下角换算成 Cocos 本地坐标；滚动内容以左上角定位。协议、资源叠加及缺项见 [H5 功能状态](H5_FEATURE_STATUS.md#长环岛冒险)。

| 界面 | 原版来源及布局 |
| --- | --- |
| 地图、入口和楼层 | `esercise/esercise_item.csb` 第三幅原图，`planesafk/planesafk_main_window.csb` 及 `planes_map.plist`。地图可视区域宽 720、高 1080 加高屏补偿；路线纵向步长 140，保留底部与首领端余量；HUD 固定在可视区，不随路线拖动。`planesafk_choose_difficulty_panel.csb` 使用原难度按钮、图片与横向奖励格。 |
| 英雄、回复和复活 | `planes/planes_hero_list_panel.csb` 与 `planes_board_window.csb` 及公用原头像格。英雄列表五列使用原版 0.9 缩放；回复／复活四列使用独立裁切窗，滚动范围按所有行计算。 |
| 守卫、布阵、胜负 | `planes_master_info.csb`、`hero/form_go_fight_panel.csb`、`guildboss/guildboss_result_window.csb`、`battle_fail_view.csb`、`battle_result_showinfo.csb`。头像、原竖排奖励格及结算栏各用自己的容器，战斗复用类型 40 原背景 11005。 |
| 遗物、雇佣和旅行商人 | `planes_buff_chose.csb`／`planes_buff_list.csb` 使用 195×362 遗物卡和原三列间距；`planes_hire_hero_window.csb` 使用 597×141 原候选行及 5 px 间距；`planesafk_evt_shop_panel.csb` 使用原 125×194 商品卡，在 600 px 宽可视区内按 150 px 间距定位四格。 |
| 征战之证、掉落与完成 | `planesafk_orderaction_window.csb`／`planesafk_orderaction_reward_item.csb` 逐级使用原 720×139 奖励行。宝箱和本轮总掉落沿用 `mainui/item_exhibition_view.csb`；末层领箱展示掉落后打开原 `planesafk_result_panel.csb`，未接任务数据的奖励成就位留空。 |

## 修炼塔（兔丼监狱）

恢复版从节日活动的 `action/view/action_practise_tower_panel.lua` 进入，既不占用历练原四张卡，也不是主城 4 号建筑「海底监狱」。H5 将原活动面板接在「海贼试炼」列表末尾，点击「前往挑战」进入；也可用 `?module=practisetower` 直达。没有此资源叠加的版本保留原四张卡。

| 界面 | 原版来源 |
| --- | --- |
| 入口 | `action/action_practise_tower_panel.csb`、`actionpractisetower/actionpractisetower.plist`、`bigbg/action/txt_cn_pt.png`。 |
| 塔身、楼层 | `practisetower/practise_tower_window.csb`、`practise_tower_item.csb`、`practisetower.plist`、`practisetower_bg_2.png`。`holiday_practise_tower_data.lua` 提供 40 层、推荐战力、奖励及预览单位，`unit_data*.lua` 定位原 Boss 模型。 |
| 布阵和战斗 | `hero/form_go_fight_panel.csb` 和 `hero/formation_select_panel.csb`；`battle_bg_data.lua` 为战斗类型 43 指定地图 11007，战斗复用 `battleflow.ts`。 |
| 结算及排名 | `practisetower_result_window.lua` 使用 `battle/battle_result_view.csb`，复用原胜负效果 `E51300/E51301` 及 `battle_result_showinfo.csb`。排名两页使用 `practise_tower_rank_{window,panel,item}.csb` 和 `practise_tower_awards_{panel,item}.csb`。 |

- 从当前层继续挑战。显示 Boss 剩余血量、下一层预览、锁定层、已通关标记、下一档里程碑奖励和原道具详情。首通奖励由服务端自动入账；排行奖励页只预览配置档位。
- 独立布阵类型 **39**，只列实际达到五星的合格英雄（沿用 H5 现有筛选）。推荐战力不足只提示，玩家仍可确认挑战。剩余次数及战斗结果以服务端为准。
- 每日 4 次免费、最多购买 4 次，每次 100 钻石，购买时最多持有 8 次。失败且仍可重试时，「重新挑战」撤销刚才一战的 Boss 血量变化并返还该次机会，再打开同层布阵；每日上限 15 次。它不是清塔重置，也不是扫荡。

### 协议

| ID | 用途 |
| --- | --- |
| `29100` | 查询／接收推送：已过楼层、Boss 血量百分比、剩余挑战／购买次数、活动截止时间、自身排名和可否撤销上一战。 |
| `29101`、`29102` | 提交当前楼层、阵型和位置；接收挑战确认和结算（`flag=1` 胜，其余按未通关处理），含伤害、首通奖励及剩余重试次数。 |
| `29103`、`29104` | 撤销上一战／购买一次挑战，确认后读取服务端的新状态。 |
| `29105`、`29106` | 查询排行和自己的记录／接收自身排名更新。 |
| `11025`、`11211`、`11212` | 英雄列表；读取、保存修炼塔阵容。 |
| `20027`、`20001`、`20002`、`20019`、`20004`、`20005` | 战斗开场、就绪和回合播放／确认；已确认的本场播放失败且连接仍在时，用 `20062` 请求直接结算，不重发挑战。 |
| `10302`、`10500` | 共享 Store 消费的货币／背包更新。首通后端也可能刷新其他背包分类。 |

原版 `29107` 为入口埋点，服务端无实际操作，H5 不发送。原版 `sweepCount` 只是刷新楼层显示，没有扫荡或手动领取首通奖励的入口／协议。当前后端用同一个 `502306` 狱卒结算所有楼层（战斗显示服务端单位，塔内预览显示原配置模型），未实现神技、排行榜录像、活动排期和排行发奖；不显示未提供的录像入口。待办见独立的[服务端提交备注](PRACTISETOWER_SERVER_FOLLOWUP.md)。

### 资源与验证

在上文完整 `dev54-dungeons` 基础包上叠加；脚本通过 `csb_tree.py` 转换原 CSB，提取原 plist、图像、模型与 Lua 数值，不改基础包。实测新增 16 条路径（含 8 份新增布局和 `tables/practise_tower_ui.json`），无缺失资源。

```sh
ASSETS=/Users/test0/Documents/code/2DRoundAssets
BASE=/tmp/dungeons-ui-release.JZsZxz/dev54-dungeons
OUT="$(mktemp -d /tmp/practisetower-release.XXXXXX)"
python3 -B pipeline/build_practise_tower_ui.py "$ASSETS/source/restored-source" "$BASE" "$OUT/fragment"
mkdir "$OUT/tables"
python3 -B pipeline/apply_release_overlay.py "$BASE" "$OUT/fragment" "$OUT/tables" "$OUT/dev54-practisetower" --version dev54
```

在 `web/` 下，用前文的 `COCOS_JS_DIR`、`COCOS_TYPESCRIPT`、`CAPTURES`、`ASSETS`，并令 `PRACTISE_TOWER_RELEASE`、`DUNGEON_RELEASE` 指向合并包，运行 `node --experimental-strip-types --no-warnings --test test/practisetower.test.ts test/dailydungeons.test.ts test/dungeonflow.test.ts`。Creator 类型检查和 10 项针对性用例通过，包括真实 Cocos 点击、购买取消／确认、五星布阵、失败回滚、首通发奖和排行。当前沙箱无法绑定 Go 测试所需的本地端口；Creator `web-mobile` CLI 启动即返回 134，未生成本次构建。

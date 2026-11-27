# H5 功能入口核对（2026-11-23）

依据：`tables/functions.json`（图标栏 74 项）、`tables/city.json`（主城建筑 7 个）、`game.ts`/`polishnav.ts`/`mailwelfaredata.ts`/`paydata.ts` 的实际处理。"已接"表示点击后进入真实页面，不代表每个商品都有服务端支持。

## 主城建筑（7）
| bid | 名称 | 状态 |
|---|---|---|
| 1 | 商城 | 已接 |
| 3 | 竞技场 | 已接 |
| 4 | 深海监狱 | 已接 |
| 5 | 召唤 | 已接 |
| 7 | 祭坛 | 未接 |
| 8 | 伟大召唤处 | 未接 |
| 10 | 酒吧柜台 | 未接 |

## 图标栏（74）
已接：好友(1)、邮件(2)、福利/签到(12)、八天登陆(508)、排行榜(5)、日常(3)、录像馆(6)、冠军赛(14)、周冠军赛(16)、天梯争霸(24)、护送(17)、训练营(36)，充值族 15 项（人工收款码）。底部页签另有英雄、背包、闯关、历练、公会、神技。历练子页见[历练内部](#历练内部)。

客户端已接、待服务端发布开放状态：冲榜活动(108)、七日目标(503/604/605)、冒险日记(1503/602)、魔盒秘密(603)、旅行游记(2503)、华彩绘章(3503)、星梦奇缘(4503)、英灵战令(617)，以及下文列出的 17 个登录、节日、回归和季节活动图标。

另有下文列出的 15 个充值、VIP 和付费活动入口；未开放的商品只展示原版窗口。

未接，按类：
- 玩法：顶上战争(18)、公会战(22)、巅峰冠军赛(26)、协力段位赛(812)、扫一扫(30)
- 目标/成长活动：冒险战纪(608)（其余成长活动客户端已接，等服务端开放）
- 其他活动：合服活动总入口(21，不是合服登录 909)
- 付费/礼包：新服限购(513)、限时钜惠(802)、强力橙武(905)、全套神装(906)
- 其他：游戏中心(111)、下载有礼(100)、实名送礼(110)、风王降临(504)、勇者征召(606)、勇者夺宝(607)、圣夜奇境(805)、新年瑞兽(807)、水色悠梦(134)

## 目标/成长活动接线

入口只接受 `store.icons` 中服务器报为开放的 ID，仍服从原图标的等级限制。`10922/10924` 加入或更新列表，显式 `status=0` 或 `10923` 关闭推送移除图标、关闭相应窗口。直达入口也不绕过开放状态。各皮肤共用一个延迟加载窗口、任务/奖励行、领取防重复和回包后刷新流程；倒计时以服务端截止时间为准，不在客户端推算下一期。

| 入口 | 原版界面 | 已接内容 |
|---|---|---|
| 七日目标 503/604/605、冒险日记 1503、旅行游记 2503、华彩绘章 3503、星梦奇缘 4503 | `action/action_seven_goal_window` 和原版主题图集；604/605 同 503，4503 按原版共用主题 4 | 按日浏览已开放的目标、目标进度与领取、等级/累计充值奖励明细 |
| 冒险日记 602 | `seven_goal/seven_goal_adventure_windown` | 目标进度、等级经验与下一级奖励、累计充值明细，领取已达成奖励 |
| 魔盒秘密 603 | `seven_goal/seven_goal_secret_window` | 原版三列目标、当日进度、魔盒经验、等级和累计充值奖励明细与领取 |
| 英灵战令 617 | `neworderaction/neworderaction_window` 和原版进阶赠礼弹窗 | 每日、每周/周期任务，免费及进阶等级奖励；已激活可补领进阶轨道 |

- `sevengoal`（上述除 617 的入口）：`13604` 期数、开放天数、进度和截止；`13605` 目标推送；`13606` 领取任务/累计充值奖励；`13607` 已领等级列表（服务端当前固定返回 `lev=1`，等级取 `13604/13609`）；`13608` 领取等级奖励；`13609` 经验及等级推送。多个旧入口是同一服务端活动的皮肤，不是独立活动；旧 `13601–13603` 为关闭桩，未接旧版日奖励箱、折扣和福利。
- `orderaction`（617）：`25300` 期数、任务和进阶状态；`25301` 任务推送；`25302` 领任务；`25303` 免费/进阶已领记录；`25304` 按级领取；`25305` 经验和等级推送；`25306` 进阶卡状态；`25308` 已激活后补领先前等级的进阶奖励。617 的原服 Lua 使用 `28700–28708`；此处按 H5 约定用 `253xx` 的活动数据和奖励，不混用两套进度。原 617 界面未接 `25307` 钻石购买等级；`25309` 结期提醒服务端当前不弹。进阶卡购买、付费经验、充值跳转和未实现玩法的任务跳转未接。
- **原版资源**：`pipeline/build_growth_activity_ui.py` 通过 `csb_tree.py` 和原版 plist/图片导出布局，按原 Lua 导出 `tables/growth_activities.json`。只显示服务端返回的目标，英雄及英雄碎片限制为五星起。以 `dev54-h5` 为底包验证新增/更新 47 个逻辑文件，`missing-original-resources.json` 为 `[]`；缺图时保留原空槽，不画替代图。不复刻旧玩法的开箱动画或战令纵向等级进度动画。
- **服务端待补**：当前 `internal/game/loginday.go` 的 `10922/10924` 只发布 508，`10925` 对这些活动返回关闭。按活跃周期发布相应 ID，切期/结束显式关闭旧入口，并在按 ID 查询时返回一致状态。原版 `602` 对应期数 2/5/8/10/12，`603` 对应 3/6/9/11/13；旧皮肤别名由运营按需开放。仅在 `warorder.go` 的 `25300` 有有效赛季时发布 617，或先明确改用 `287xx` 的独立状态。部分两类任务仍缺事件，`sevengoal` 缺累计充值入账，需服务端补齐后才能完成这些目标。
- **验证**：按 `H5_BUILD_AND_TIMING.md` 叠加资源，使用 `GROWTH_ACTIVITY_RELEASE`、`COCOS_JS_DIR`、`COCOS_TYPESCRIPT` 运行 `web/test/growthactivity.test.ts`。夹具使用原版 CSB、Cocos 命中测试和真实协议编解码，覆盖全部 10 个入口、关闭推送以及任务/等级/进阶领取。

## 开服冲榜（七天排行 / daysrank）

原版「冲榜活动」图标 `108` 仅在 `store.icons` 中有开放状态且达到原图标的 6 级门槛时显示。`?module=daysrank`（也可用 `108`）服从相同限制。`10922/10924` 列表及 `10923/10925` 单项更新沿用共用状态；关闭 `108` 会同时收起冲榜、说明和详细排行。七个页签依次为剧情冲刺、爬塔达人、寻宝专家、最强伙伴、武道宗师、无尽试炼、超神阵容。

| 协议 | H5 行为 |
|---|---|
| `22700` | 请求本服（`is_cluster=0`）已开放的榜及 `end_time`；不以「七天」或页签日序推算截止。当前服务端七榜统一结算于开服第 12 个北京时间日历日末。 |
| `22701` | 按榜 ID 请求前三、详细排行（最多 20 名）和自己的 `rank`（0 显示「未上榜」）。详细排行只用活动回包中的名次、姓名和等级，不查询普通实时榜或捏造积分。`1169` 校时，截止后显示「已结束」并禁领。 |
| `22703` / `22702` | 打开及领取回包后请求 14 个目标；按原 Lua 分到七榜，每榜两个，不把目标改写成同榜指标。客户端接收 `22702` 增量，当前服务端未发送。进度和可领奖状态以服务端为准，原样移除已领行。 |
| `22704` | 发送 `quest_id`，只允许已达成且未到期的目标；领取期间挡重复点击，断线不重放，下一次领取前重读目标状态。实际道具及资产由服务端更新。名次奖由服务端发邮件，窗口只预览每个档位。 |

**原版布局与缺项。** `pipeline/build_daysrank_ui.py` 通过 `csb_tree.py` 转出 `action_seven_rank_window/tab/item`，详细排行沿用原 `rank/rank_window`。预览和任务表取自 `days_rank_data.lua`，素材取自原版图片和 plist。横向页签按容器左下 `(10 + 133i, 2)` 放置；底部列表裁剪 `686×222`，从顶边放 `686×124` 行；`320×100` 奖励条按 `10/4` 左／上边距排列 `119×0.7` 的道具格，间隔 6，第一名奖励条另外上移 20。详细排行裁剪区是面板左下 `(45,170)` 起的 `640×430`，行距 126。低于五星的英雄和英雄碎片不显示；恢复版道具表没有 `10008`、`10102`、`70003` 的图标映射，保留三个道具 ID 对应的空格；缺失的玩家头像也留空，不画替代图。未接跨服榜、冠军挂饰/角色模型、玩家资料和奖励光效。幸运探宝在 H5 没有可跳转入口，其余「前往」及充值按钮走现有导航。

**服务端待补（此改动未修改服务端）。**
- `10922/10924/10925` 发布真实的 `108` 开关，变化时发 `10923`。用一致的开服窗口校验查询和领取，明确原表 `close_shop_time`（第 9 天关图标）与现用第 12 天结算的关系。
- 补圣器精华消耗、星命、神界探索、宝石、蓝钻消费累计与 `22702` 推送；当前 14 个目标中只有 2 个通关和 2 个英雄突破目标可推进。限制 `22704` 只领取榜 1–7 的 14 个目标，核对旧道具 ID，原子保存已领状态和发奖。
- 最强伙伴、阵容战力和突破任务按 H5 规则筛掉低星英雄；统一同分规则和阵容战力口径（原说明为历史上阵战力，当前按现有五个最高战力英雄计算）。在截止点冻结并幂等发邮件，而非用截止后的首次访问数据；补发 `rank_title1–7` 对应的称号。

**本地叠加。** 以下从 `dev54-h5` 重组前置片段；已有合并包时，设置 `ASSETS`、`OUT` 并创建空的 `"$OUT/tables"` 后，可把 `BASE` 指向该包并执行最后两个命令。前置片段目录是本机已生成的产物，其他机器替换为同一功能的片段路径。

```sh
ASSETS=/Users/test0/Documents/code/2DRoundAssets
OUT=$(mktemp -d /private/tmp/daysrank-h5.XXXXXX)
mkdir "$OUT/tables"
cp -cR "$ASSETS/build/dev54-h5" "$OUT/base"
BASE="$OUT/base"
for OVERLAY in /private/tmp/practisetower-release.PHxReI/fragment \
  /private/tmp/round-growth.Eyfyf9/polished-overlay \
  /private/tmp/h5-pay-final.eZIuHz/fragment \
  /private/tmp/arenaplus-qa.SSxALT/fragment \
  /private/tmp/festival-qa.qANWFA/festival \
  /private/tmp/planesafk-h5.zFfEFk/planesafk-overlay \
  /private/tmp/exploration-ui.prgwph/endless-final \
  /private/tmp/exploration-ui.prgwph/escort \
  /private/tmp/exploration-ui.prgwph/trainingcamp \
  /private/tmp/exploration-ui.prgwph/smashegg-final; do
  STEP=$(mktemp -d "$OUT/step.XXXXXX")
  rmdir "$STEP"
  python3 -B pipeline/apply_release_overlay.py "$BASE" "$OVERLAY" "$OUT/tables" "$STEP" --version dev54 || exit 1
  BASE="$STEP"
done
PYTHONPATH=/private/tmp/guild-python.0mk8e702 python3 -B pipeline/build_daysrank_ui.py \
  "$ASSETS/source/restored-source" "$BASE" "$OUT/daysrank"
python3 -B pipeline/apply_release_overlay.py "$BASE" "$OUT/daysrank" "$OUT/tables" \
  "$OUT/dev54-daysrank" --version dev54 --preserve-existing
```

此基包新增 12 条逻辑路径，`missing-original-resources.json` 为 `[]`（上述三个 ID 没有可解析的道具映射）。按 [H5 构建步骤](H5_BUILD_AND_TIMING.md) 同步共享 TS 并类型检查；以 `DAYSRANK_RELEASE="$OUT/dev54-daysrank"` 和 `COCOS_JS_DIR`、`COCOS_TYPESCRIPT` 在 `web/` 运行 `npm test`。`web/test/daysrank.test.ts` 用原版 CSB、Cocos 命中测试及实际协议编解码验证七榜切换、任务领取、推送关闭，以及列表首尾和奖励条的裁剪。

## 登录、节日、回归与季节活动

这 17 个入口共用一个延迟加载的 `Windows` 弹窗和领取流程。图标及直达入口以 `store.icons` 为准，同时检查原图标等级。启动和在线期间按收到顺序处理 `10922/10924` 列表与 `10923/10925` 单项状态；`status=0` 移除图标、关掉对应窗口。`16601` 只提供已打开容器的页签和活动数据，不自行点亮主城图标。英雄和英雄碎片预览沿用 H5 五星限制，低星格留空。

| 图标 | 原版布局与内容 | 协议 |
|---|---|---|
| 七天登陆 `505` | `action_seven_login_window/item` 七张日卡、每日奖励、可领和已领状态；不接管八天登陆 `508` | `21100` 只接受 `type=0` 的七天状态；`21101` 按 `day` 领取 |
| 元宵登录 `908`、春节登录 `1101`、女神节登录 `1102`、合服登录 `909` | `action_festval_login_window` 和 `action_festval_item` 的倒计时、目标与奖励；优先匹配图标分组，未分组时使用原 `bid`：`991011/991024/991025/1011` | `16601` 开放列表；`16603` 详情；`16604 {bid,aim,arg:0}` 领取；`16606/16607` 刷新 |
| 限时活动 `13`、主题活动 `15` | `welfare_main_view` 和 `welfare_tab`，按 `cli_type=13/15` 分组、排序；`action_hero_expedit_panel` 与 `luxury_item` 展示通用目标、规则、倒计时和奖励 | 同上，另用 `16602` 获取页签红点 |
| 荣耀回归 `801`、重逢之旅 `806` | 共用 `returnaction_main_window` 和原版重逢之礼、英雄祈愿、重聚作战、专属签到面板。801 作为同一回归活动的别名 | `27902` 资格/开放天数；`27900/01` 礼物；`27903/04` 祈愿（需补钻时先确认）；`27905/06/07` 任务/推送/领取；`27908/09` 签到/领取 |
| 季节战令 `609–616` | `orderaction_main_window1`、`reward_panel1`、`tesk_panel1`；分别对应第 `3–10` 期。按回包期数展示每日、每周及周期任务、免费/进阶奖励，支持一键领取。期数不匹配时不读该期奖励状态、不发送领取 | `25300` 总览；`25301` 任务推送；`25302` 领任务；`25303` 奖励状态；`25304` 领等级奖励（`id=0` 为批领）；`25305/06` 进度与进阶状态 |

**构建叠加。** 在 `dev54-h5` 和前置 UI 叠加的基础上使用 `pipeline/build_festival_activity_ui.py`。脚本用 `csb_tree.py` 转出原 CSB，提取原 plist/图片与 Lua 登录和回归页签表；回归数值读取同版本服务端 `returnaction.json`。季节任务及各级奖励复用 `growth_activities.json`。本机验证命令（已合入成长叠加时直接以合并包作为 `with-growth`）：

```sh
asset_root=/Users/test0/Documents/code/2DRoundAssets
server_data=/Users/test0/Documents/code/2DRoundServer/internal/game/data
original="$asset_root/source/restored-source"
work=$(mktemp -d /private/tmp/festival-activity.XXXXXX)
mkdir "$work/tables"
cp -cR "$asset_root/build/dev54-h5" "$work/base"
export PYTHONPATH=/private/tmp/guild-python.0mk8e702
python3 -B pipeline/build_growth_activity_ui.py "$original" "$work/base" "$work/growth"
python3 -B pipeline/apply_release_overlay.py "$work/base" "$work/growth" "$work/tables" "$work/with-growth" --version dev54 --preserve-existing
python3 -B pipeline/build_festival_activity_ui.py "$original" "$work/with-growth" "$work/festival" "$server_data"
python3 -B pipeline/apply_release_overlay.py "$work/with-growth" "$work/festival" "$work/tables" "$work/dev54-festival" --version dev54 --preserve-existing
```

**未恢复/未接。** 原图缺失的背景槽不补画：`bigbg/action/txt_cn_action_festval_login_bg{,1,2}.png`（元宵、春节、女神节），合服登录独立背景，`bigbg/orderaction/orderaction_{top,buttom}{3,4,5}.png`，以及配置中的 `bigbg/returnaction/txt_cn_return_summon_1.png`（祈愿保留 CSB 自带底图）。`missing-original-resources.json` 记录脚本无法恢复的原路径；运营动态指定而未打包的页签图标/横幅也留空。不接专属礼包、兑换、充值、排行等活动子玩法，容器只接通用目标奖励；未接回归红包/商店及祈愿的额外预览面板、季节战令购买/补领专窗和结期提醒 `25307–25309`。不合成图片、动画或奖励数据。

**服务端待补。** 当前 `loginday.go` 的入口协议仅发布 `508`。`10922/10924/10925` 需按账号和区服返回活动资格（13/15 按活跃 `cli_type`，节日按对应排期，806 按回归资格，609–616 按有效战令期数），结束或切期发 `10923` 关闭旧图标。505 需要独立七天进度和 `21100 type=0`；`21101` 目前仅有 `day`，若七、八天并行，必须有明确的活动区分，不能领取成 508 奖励。`warorder.go` 只排第 5–10 期，609/610 还需第 3/4 期排期。801 若要与 806 独立上线，需另接原版回归资格及奖励状态。

**验证。** 用 `FESTIVAL_ACTIVITY_RELEASE="$work/dev54-festival"` 和 `H5_BUILD_AND_TIMING.md` 中的 `COCOS_JS_DIR`、`COCOS_TYPESCRIPT` 运行 `web/test/festivalactivity.test.ts`。原版 CSB 和真实协议编解码夹具覆盖图标开关、各模板的领取、卡片锚点及滚到头/尾仍在裁剪区内、横向页签、加高屏幕和低星奖励留空。

## H5 充值、VIP 和付费活动

图标栏沿用 `functions.json` 的可见和解锁条件，主城钻石与快乐币入口分别打开充值档位和礼包展示。调试可用 `?module=10`、`?module=9001` 或 `?module=vip`。窗口由原版 CSB（`vip/`、`action/`、`newfirstcharge/`、`welfare/`、`common/`）和原版图集、背景、骨骼组成；数据以同版本服务端表和回包为准。

| 入口 | 协议 | 当前行为 |
|---|---|---|
| 充值、VIP 等级与每日礼包 (10) | `16700` 档位；`10301` VIP 等级/经验；`16710/16711` VIP 礼包状态/领取或兑换；`21006` 每日礼包次数；`10302/10303` 钻石/快乐币 | 展示每档价格、钻石、首购和返利，原版 VIP 等级/特权说明、每日礼包及快乐币礼包页。钻石档位与礼包同样走人工扫码订单（服务端 `5e2b870` 起支持，档位名称和价格取自 `16700`，服务端按自己的价目表定价）；其他可下单商品如 `302/303/325`、`30001–30020`（排除含 19 星英雄的 `30017`）。`301` 的领取转到 531。 |
| VIP 特权 (803 / 充值窗口的特权商城) | `24502` 特权状态/到期时间；`24501` 钻石兑换 | 原版 Special VIP 窗口及特权商城；按角色等级和持有状态开放。现金特权 `304/305/307/310` 走人工扫码。原平台客服必须另行配置，H5 不跳旧渠道。 |
| 每日首充 (501) | `10906` 开服天数，`21010/21011` 状态/领取 | 按服务端累计和配置展示当天奖励；已到账、可领取后才发领取请求。 |
| 超值首充 (502/512/522–524) | `502/522`: `21000/21001`；`512`: `21012/21013/21014`（含自选）；`523`: `21030/21031`；`524`: `21032/21033`；`16712` 实际累计 | 五个原版窗口，两档多日奖励，支持领取和 512 的一次性五星自选；524 显示五星图鉴，未接原定制战斗试用，522/523 的试用按钮留空。 |
| 超值基金 (507) | `24700/24701/24702` 列表/详情/领奖；`24703` 刷新提示 | 原版基金及奖励预览，按开放状态展示 `102/103`，可下单、购买后按服务端状态领取。 |
| 限时礼包 (506) | `21210` 可售档位及到期时间，`21211` 刷新 | 只展示后端当前开放的等级/养成礼包；未接服务端未实现的神装触发礼包。 |
| 0.1 元 / 1 元礼包 (530/531) | `16651/16652` 状态/领取 | `301` 支持第 1 期扫码购买和战力奖励。530 保留原版窗口，但 `1705` 尚无交付钩子，不开单。 |
| 钜惠礼包 (804/809) | `28000` / `28900` 查询、`28901` 刷新 | 原版窗口，服务端目前只回空状态，没有可购买商品或发货回调。 |
| 海楼石商城 (9001) | `16601` 活动 `993028`；`16688/16689` 限额/兑换 | 后台开启活动后按真实背包数和限额单件兑换；可通过说明进入 `30014` 海楼石礼包扫码下单。 |

**人工支付。** 确认商品后先用 `21016 {charge_id}` 校验商品，再发 `10947 {charge_id, notify_url:""}`；只接受成功且格式正确的 `/pay/order/<订单号>`（也支持 `/loginapi/pay/order/<订单号>`）。显示待付款和订单号，玩家另点按钮打开服务端页面、核对金额扫码、上传凭证，等后台审核发货。客户端不判定已支付、不本地加余额/奖励；服务端 `21002` 推送后刷新相关活动。失败或未知结果不自动重下单。开发代理转发该页面所需的 `order/status/proof`；部署时应配置 `login_http.public_base`（HTTPS 的 H5 要求 HTTPS 付款页）和实际收款码，并确保公网代理可达 `/pay/order/*`、`/pay/status/*`、`/pay/proof/*`（现有服务端页面用根路径）。

**服务端缺口。** 钻石档位已可人工扫码下单（2026-11-27 起客户端不再拦截）；旧 `pay_web` 是余额扣款且没有绑定 H5 登录凭证，H5 不调用。`1705`、`28000/28900` 的真实活动状态、购买校验和发货仍需服务端支持。月卡与累计充值领奖页不在本次范围（`16712` 仅用累计字段）。

**资源缺失。** 以下原图未找到，不使用替代绘图，原位留空：`resource/bigbg/action/txt_cn_action_bigbg_{1,3}.png`、`resource/bigbg/limit_gift/txt_cn_action_limit_gift_{7–13,level}.jpg`、`resource/bigbg/vip/txt_cn_vip_lev_{14–30}.png`。完整路径可在导出的 `missing-original-resources.json` 核对。资源随 H5 发布叠加，见 `docs/H5_BUILD_AND_TIMING.md`；`PAY_RELEASE` 指向叠加后的包时，`web/test/payflow.test.ts` 用原版布局和协议夹具回归。

## 历练内部
已接：材料副本、英雄副本、长环岛冒险、修炼塔（兔丼监狱）、海底监狱、无尽试炼、砸金蛋、空岛冒险。旧远征（含商店、好友助战）仍可直达。主城图标另接护送、训练营。未接：水晶秘境。

## 长环岛冒险

安装资源叠加后，历练第三张卡走 `planesafk`，30 级开放；`?module=planesafk` 同样检查等级，旧英雄远征保留 `?module=expedition`。未安装叠加时第三张卡保持旧远征入口。长环岛冒险不是 `10922` 的活动图标。界面只列入、展示及提交已拥有或已雇佣的五星及以上英雄；阵中至少一位且最多五位存活英雄。所有扣款、奖励、路径、血量与进度以服务端为准；连接中断后重新读取，不自动重发扣款、选路或挑战。

| 范围 | 已接协议与行为 |
|---|---|
| 进入、地图与续玩 | `28601` 开始或打开当前轮，`28602` 读取到期时间及层数，`28603` 全量地图，`28606` 局部地图、同层路线状态和换层提示。原版地图可拖动，只准点击可达节点。`1169` 对时，48 小时到期由服务器重开；退出 `28626`，重开窗口、重连均读取已保存的状态。 |
| 节点与英雄 | `28600` 预览／确认守卫、回复、复活、雇佣、商人和遗物；`28607` 守卫预览，`28609` 局部血量，`28613` 全量英雄，`28622` 雇佣候选，`28624` 血量及奖励更新。回复／复活确认后才发请求（服务端预览也会推进）。 |
| 守卫、首领与结算 | `28610/28611/28612` 计算阵容战力、保存／读回阵容，`28600` 发起挑战，`20027` 验证战斗类型 40 并进 `battleflow`（`20001/20002/20019/20004/20005`）；`28608` 决定胜负、掉落与统计，`20062` 只用于已开始但无法正常播放时结束战斗。用原版战斗地图 11005。失败后仍可按当前血量重新布阵。 |
| 遗物与商店 | `28614` 本节点待选遗物，`28600` 确认选一件，`28620` 已得遗物。旅行商人用 `28621` 查看状态、价格取原配置，`28600` 的扩展 `6/7/8` 进店、确认购买、离开；独立远征勋章商店复用 `13401/13402` 类型 8。货币、背包变动由共用 `10302/10500` 处理。 |
| 宝箱、下一层与战令 | `28605` 领本层首领宝箱，末层先展示掉落再显示完成页；`28604` 进入下一层，第三层困难按原版检查角色战力 30 万及海底监狱进度 (`11320`)。`28625` 本轮掉落汇总，可从副本信息查看。`28616/28617` 征战之证免费轨道进度及逐级领取，付费栏仅展示。 |

**布局与素材。** `pipeline/build_planesafk_ui.py` 用 `csb_tree.py` 转出 `planesafk`、`planes` 以及原版结算窗；地图、图集、遗物、商人、战令和 Spine 均来自原版。[原版对照及布局尺寸](DUNGEONS_UI.md#长环岛冒险布局)记录各窗口的定位。已选用的素材在 `missing-original-resources.json` 无缺失；没有对手玩家身份、头像或小精灵素材数据时，对应装饰位留空，不生成替代图。未接：独立雇佣详情 `28623`、进阶征战之证购买、战令角标／活动弹窗 `28618/28619`、金卡恢复／手动重置、原版限时活动及外观。客户端不会生成战报录像或未返回的战斗数据。

**服务端待补（未修改服务端）。**
- 按 H5 规则筛选后再选开局七人、计算守卫预览的五名对手及生成雇佣候选；保存阵容也要校验英雄归属、星级、存活和人数，不能只在开战时限制。
- 将遗物候选、雇佣候选及商人状态绑定到当前轮次和节点，保持重复预览的候选稳定；进店必须锁定本行分支，未进店不能购买，回复／复活的预览须为只读。
- 遗物及神器目前只记录、不影响战斗；`28608` 的伤害统计使用战力代替，回血／承伤及录像 ID 未提供真实数据。结算应绑定轮次，避免跨过期时间结算到新轮。
- 在服务端补齐困难所需战力及层级限制、上一层先领宝箱的约束，并按各层所选难度发箱子；补全灭队后的救济操作、战令换期和付费轨道。原规则暂不提供手动重置。

**本地打包。** 依次叠加修炼塔、成长活动、充值族与竞技扩展的已有片段，再保留它们的资源加入长环岛；其他机器需将片段路径换为对应目录。先把只读基础包克隆到可写目录，避免 `apply_release_overlay.py` 硬链接时受工作区限制。

```sh
ASSETS=/Users/test0/Documents/code/2DRoundAssets
OUT=$(mktemp -d /private/tmp/planesafk-h5.XXXXXX)
mkdir "$OUT/no-table-overrides"
cp -cR "$ASSETS/build/dev54-h5" "$OUT/base"
BASE="$OUT/base"
for OVERLAY in /private/tmp/practisetower-release.PHxReI/fragment \
  /private/tmp/round-growth.Eyfyf9/polished-overlay \
  /private/tmp/h5-pay-final.eZIuHz/fragment \
  /private/tmp/arenaplus-qa.SSxALT/fragment; do
  STEP="$OUT/base-$(basename "$(dirname "$OVERLAY")")"
  python3 pipeline/apply_release_overlay.py "$BASE" "$OVERLAY" "$OUT/no-table-overrides" "$STEP" --version dev54 || exit 1
  BASE="$STEP"
done
PYTHONPATH=/private/tmp/guild-python.0mk8e702 python3 pipeline/build_planesafk_ui.py \
  "$ASSETS/source/restored-source" "$BASE" "$OUT/planesafk-overlay"
python3 pipeline/apply_release_overlay.py "$BASE" "$OUT/planesafk-overlay" "$OUT/no-table-overrides" \
  "$OUT/dev54-planesafk" --version dev54 --preserve-existing
```

叠加在上述基包新增 88 条逻辑路径，全包共 11,300 条。用 `PLANES_AFK_RELEASE="$OUT/dev54-planesafk"` 跑 `web/test/planesafk.test.ts`；旧第三卡远征用例的 `DUNGEON_RELEASE` 仍指向叠加长环岛前的 `$BASE`。测试同时使用 [Cocos 离线夹具环境](DUNGEONS_UI.md#打包与验证)，覆盖真实界面点击、列表首尾裁切、局部地图与血量推送、断线购买不重复、胜负重试、领奖／换层及到期重开。

## 空岛冒险

装有空岛资源叠加时，历练列表末尾多一张卡（原版 `AdventureController`，50 级开放，每 2 天重置）。卡片横幅和窗口的 `resource/adventure/background/<n>/{top,bottom,title}.png` 不在恢复包里，留空。英雄选择只列五星及以上英雄。

| 范围 | 已接协议与行为 |
|---|---|
| 进入与英雄 | `20600` 本轮信息与倒计时，`20604/20605` 本轮英雄（选 1–5 名），`20610` 出战英雄，`20601` 增益，`1169` 对时。 |
| 地图 | `20602` 全层 5×5，`20603` 服务器逐个揭开的房间（客户端不发 `20608`）。守卫 7/9/17/19，中间 13 号先是神秘人，四个守卫倒下后变首领，首领倒下后变时之门。 |
| 守卫与首领 | `20620 action 0` 打开挑战窗（`20624` 守卫血量），`action 1` 回 code 2 后进 `battleflow`，战斗类型核对 `ADVENTURE_COMBAT`。点遮罩关窗。 |
| 事件房 | 答题 `20623`（三题、对错标记、当前奖励、结束语与奖励）；NPC `20627/20628`；猜拳 `20621`（押注和出拳不分先后，选中高亮、再点取消，结束语 0.8 秒逐字出现，3 秒后关窗发奖励）；远古秘宝 `20630`；神秘商人 `20631`；奖励、增益、矿石等房间直接领取，`12741` 的“获得…”转成提示。 |
| 药剂与商城 | `20609` 生命药剂、驱魂药剂、召唤商人及剩余次数；冒险商城 `20632/20633`，点货物先问“是否消耗…购买…”，已售的提示“该物品已被购买”。 |
| 目标奖励 | `20634` 击杀守卫进度，`20635 {id 0}` 领取所有已达成的宝箱，提示服务器回的“领取成功”（原版也只提示这句）。 |
| 换层 | 时之门确认后 `20620 action 1, room 13`，`20606` 弹出离开那层的收获。 |

**布局与素材。** `pipeline/build_adventure_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT SERVER_DATA_DIR` 导出原版布局、图集、地砖、事件图、事件模型和用到的物品图标，事件表取服务端 `internal/game/data/adventure.json`，写入 `tables/adventure_ui.json`。再用 `pipeline/apply_release_overlay.py` 叠加到基包。本次包为 `2DRoundAssets/build/h5-20261127-adventure`（在 `h5-20261127-acceptance` 上新增 113 条，共 11,571 条）。缺图：上面的三张背景；猜拳双手动画（effect 134 = `E50082`）在任何恢复来源里都没有，位置留空。

**验证。** `ADVENTURE_RELEASE` 指向叠加包时，`web/test/adventure.test.ts` 用 Cocos 夹具走一遍：选英雄（四星不出现）、5×5 布局、守卫窗口与遮罩关闭、答题、关闭答题奖励、猜拳（先出拳后押注、发送后不再重复、3 秒后关窗）、`12741` 提示、换层收获。2026-11-27 在浏览器里用测试角色打完第 1 层全部房间：四个守卫和首领、答题全对、猜拳、NPC 交换、神秘商人、冒险商城确认与已售提示、驱魂药剂、领取 5 杀宝箱、进入第 2 层。

## 录像馆、天梯与冠军赛
安装原版资源叠加包后，主城开放录像馆（20 级）、天梯争霸（55 级）、冠军赛（8 级）、周冠军赛（55 级）。三个竞技入口在 `10922/10924` 不提供图标状态时仍可进等候页；能否参赛由服务器接口决定。调试时可将 `?module=` 设为 `recordings`、`ladder`、`champion` 或 `weekly-champion`（仍检查等级）。新入口的阵容、英雄卡和回放只展示五星及以上英雄。

| 入口 | 已接界面和协议 |
|---|---|
| 录像馆 | 热门、最新、竞技场分页 `19902`；我的录像及收藏 `19901`；点赞和当日次数 `19903/19906`；收藏/取消 `19904`；公开到录像馆 `19905`；播放走共用回放。 |
| 天梯争霸 | 开放状态 `24312`，默认北京时间周六 00:00 至周日 23:00；主页、对手、详情 `24300–24302`，刷新 `24304`、购买 `24305`、快速挑战 `24306`；布阵 `11211/11212`（类型 0），挑战 `24303`、结算 `24307`；前三、排行和奖励预览、个人/大神战报 `24308–24311`。个人战报可公开 `19905` 或回放。 |
| 冠军赛 / 周冠军赛 | 默认北京时间周三/周六 21:05、周日 12:00。状态和倒计时 `20250/26200`（等待、准备、竞猜、战斗、结束）；角色和对阵 `20251–20253/26201–26203`；布阵 `11211/11212`（类型 6）；下注/记录/赔率推送 `20254/20255/20257`、`26204/26205/26207`；战报 `20258/26208`，分组和四强 `20260–20263/26209–26212`，前三/排行/名次推送 `20280–20282/26213–26215`，结算 `20256/26206`。战斗由服务器结算；在对阵页收到开战推送时播放可用的录像，也可从对阵或战报手动播放。 |

倒计时以 `1169` 对时。回放复用竞技场和 `battleflow`：`20036` 请求，`20027` 入场，`20001/20002/20019/20004/20005` 推进回合，`20006` 结束，`20062` 退出；不是重新挑战，也不会再次结算奖励。

**原版素材。** `pipeline/build_arena_plus_ui.py` 通过 `csb_tree.py` 转出 `vedio`、`ladder`、`arena`、`crosschampion` 及通用面板，抽取原始 plist、功能图标、战斗背景、奖励图标和周赛 Spine 特效；`tables/arena_plus_ui.json` 取自原 Lua 表。用已含通用界面、竞技场、布阵和战斗资源的基础包（见 `docs/DUNGEONS_UI.md` 中原版路径）：

```sh
OUT=$(mktemp -d /tmp/arena-plus-ui.XXXXXX)
mkdir "$OUT/tables"
python3 -B pipeline/build_arena_plus_ui.py "$ASSETS/source/restored-source" "$BASE" "$OUT/fragment"
python3 -B pipeline/apply_release_overlay.py "$BASE" "$OUT/fragment" "$OUT/tables" "$OUT/dev54-arena-plus" --version dev54
```

验证的 dev54 叠加包含 61 条逻辑路径，`missing-original-resources.json` 为空。实际回放没有地图编号且无固定原版地图时（例如主线），背景留空；前三展示中的造型 ID 无原版映射或缺 `show` 素材时，模型位置留空；新回放不绘制合成地板、血条及模型占位。未使用的原版按钮（如天梯商店和膜拜）不显示，不用自制素材替代。

离线 Cocos 测试用 `ARENA_PLUS_RELEASE` 指向合并包，并按 `docs/DUNGEONS_UI.md` 设置 `COCOS_JS_DIR` 和 `COCOS_TYPESCRIPT`。`web/test/arenaplusflow.test.ts` 覆盖主城四个入口及实际界面点击；`web/test/arenaplus.test.ts` 单独校验协议和计时边界。

**服务端边界及待补。** `19902` 不处理 `cond_type` 筛选，只支持热门/最新及普通竞技场分类；`19905` 仅公开，不发频道消息，`19907/19908` 的详情/聊天录像卡未接。服务器回放 `20000.combat_map` 为 0，列表回合和部分英雄统计也未存。天梯 `24305` 服务端应补开放期和参赛资格校验；`24312` 只给开闭，不给截止时间；`24313/24314` 无处理，`24316/24318` 不提供英雄详情/频道分享。两项冠军赛目前都按服务端 128 → 32 → 4 赛制展示，周赛是单服模拟跨服，不按原周赛 256 → 64 → 8；机器人之间的场次无录像，一些战报统计未填，客户端不补造。

## 新增探索玩法

### 无尽试炼（endless_trail）

- 「海贼试炼」第二张原版卡片，25 级开启；`?module=endless` / `?module=endless_trail` 同样检查等级和资源。独立 `endlesstrail_main_window`，综合及轮换页、闯关记录、增益选择、连续战斗、首通领取、排行与奖励预览，以及支援派遣／借用／归还。原版六个阵位只允许五星及以上英雄，轮换试炼按原版阵营筛选；借将带服务端所有者及真实英雄 ID。
- 综合及轮换页的 `Image_16`（`endless_10.png`）是原版 Lua 动态填入好友提示或已选英雄信息的气泡背景。H5 在好友支援弹窗展示支援信息，因此主界面隐藏气泡及其 `friend_container`，保留原版「好友助阵」图标与标题。
- `23900/23902/23903` 概况、波次／恢复、首通状态；`23904` 领取；`23905–23909` 好友支援；`23910/23911` 增益；`23913` 排行；`11025/11211` 英雄及 7、34–37 号阵容参考；`23901` 提交试炼阵容。用 `20027/20001/20002/20019/20004/20005/20006` 播放类型 11（原图 10011），`20008` 在增益选择时确认退出。断线可恢复待选增益；进行中的战斗没有可重放的会话，返回时可确认结束，不自动重发挑战。`23912` 是关闭桩，未接新模式补领奖和原版战斗内增益／累计奖励条。
- **服务端待补**：`23911` 存储增益及持续波数，但未把攻击类效果或治疗应用到战斗。轮换开放期已校验，阵营和最高关数仍未校验；每日常规奖励达限后发放固定小额奖励，守卫目前按玩家英雄战力构造。`20008` 未取消仍活跃的 FightService 脚本，且缺少断线恢复当前波的协议；`23913` 无其他玩家头像／等级／战力，所以原头像位留空。需核对每日排行结算是否应使用日切快照，而不是玩家下次访问时的榜单。

**叠加与验证。** 从仓库根目录运行（已有更完整的 H5 叠加包可替换 `BASE`；受硬链接权限限制时先把底包复制至可写临时目录）。原 CSB／plist／Lua 由 `build_endless_ui.py` 导出，验证新增或更新 30 条逻辑路径，无导出缺图。`ENDLESS_RELEASE` 指向合成包，配合 `docs/DUNGEONS_UI.md` 的 Cocos 变量运行 `web/test/endless.test.ts`，覆盖箱奖领取、榜单、六个阵位的五星筛选、轮换阵营、连续波次和列表首尾／增益边界。

```sh
ASSETS="$HOME/Documents/code/2DRoundAssets"
SRC="$ASSETS/source/restored-source"
BASE="$ASSETS/build/dev54-h5"
OUT="$(mktemp -d /private/tmp/exploration-ui.XXXXXX)"
export PYTHONPATH=/private/tmp/guild-python.0mk8e702
mkdir "$OUT/tables"
python3 -B pipeline/build_practise_tower_ui.py "$SRC" "$BASE" "$OUT/practise"
python3 -B pipeline/apply_release_overlay.py "$BASE" "$OUT/practise" "$OUT/tables" "$OUT/dev54-practise" --version dev54
python3 -B pipeline/build_endless_ui.py "$SRC" "$OUT/dev54-practise" "$OUT/endless"
python3 -B pipeline/apply_release_overlay.py "$OUT/dev54-practise" "$OUT/endless" "$OUT/tables" "$OUT/dev54-endless" --version dev54
```

### 护送（escort）

- 32 级解锁主城原版 17 号图标「护送」；独立「萌兽寻宝」原版 CSB。横向滚动三条护送路线（H5 将目标停在可点击的位置），含自己的倒计时、五种雇佣品质、刷新／刷橙、雇佣、钻石立即完成、领取、双倍时段标识、掠夺预览／布阵／战斗、攻防日志、复仇和公会求助。付费动作先确认、再检查报价；阵容只使用和展示五星及以上英雄。
- `24000/24006/24020` 目标、个人状态及双倍时段；`24001–24004` 刷新／雇佣／加速／领取；`24010/24011/24012` 目标阵容、挑战及结算；`24013/24014/24015/24017` 攻防日志、复仇阵容、复仇及求助；操作后重读日志，不依赖 `24018` 推送。`11025/11211/11212` 读取英雄及读写 0 号阵容；战斗类型 13、原版地图 10012，走通用 `200xx` 回合和 `20062` 跳过协议。
- **缺图／待补**：恢复包缺 `E20000/E20010/E20020/E20030/E20040` 的原版雇佣兽骨骼，模型位留空（原版框、底图保留）。服务端需要好友／公会求助的可发现消息或列表、实时护送列表刷新、可回放的日志（目前 `replay_id=0`），并将五星限制用于 H5 掠夺的对手阵容；当前客户端不显示低星英雄。未返回雇佣时的双倍标记或 `24004` 详细奖励；实际到账由资产／背包推送更新，以服务端为准。`24005/24019` 未接，开服第 2 天限制后端未执行。

**叠加与验证。** 延续上面的 `OUT`；`ESCORT_RELEASE` 指到合成包。`web/test/escort.test.ts` 覆盖图标门槛、雇佣与付费确认、武装掠夺、求助及目标／日志／雇佣列表的首尾边界。导出 16 条原版逻辑资源路径。

```sh
python3 -B pipeline/build_escort_ui.py "$SRC" "$OUT/dev54-endless" "$OUT/escort"
python3 -B pipeline/apply_release_overlay.py "$OUT/dev54-endless" "$OUT/escort" "$OUT/tables" "$OUT/dev54-escort" --version dev54
```

### 训练营（trainingcamp / practise）

- 20 级解锁主城原版 36 号图标，与限时修炼塔独立。初阶七课（种族克制、控制、减益、出手顺序、增益、站位、阵法）和进阶一课（阵容）按服务端进度解锁。原版列表、VS 布阵及提示页；五星关卡借将、必上阵英雄、禁用站位、阵法课更换阵法、一次性通关奖励和进度。点击空位再选借将可以指定站位，点击已上阵借将可撤下；不读取或覆盖玩家阵容。
- `27600` 完成和进阶标志；`27602` 进入课程及首次提示；`27603` 阵法提示已阅（无回包）；`27601` 以原版借将 unit ID、阵型和阵位挑战。通用 `200xx` 战斗类型 36、原图 10030，`20006` 结算，`20062` 跳过；完成后重读进度，奖品由服务端发放。
- **缺图／待补**：课件 `trainingcamp_10` 到 `trainingcamp_17` 的独立插图位和未恢复的教官标题特效留空；未接原版光环详情、主城小助手气泡和拖拽演出。服务端使用通用对战，尚未按具体课件校验禁用站位、锁定必上阵英雄的位置、各课程应演示的技能／速度／阵法效果，也未保证每课的教学阵容难度。原版课件说明保留，不以客户端计算替代服务端结算。

**叠加与验证。** 延续上面的 `OUT`；`TRAININGCAMP_RELEASE` 指向合成包。`web/test/trainingcamp.test.ts` 对拍全部八课、解锁、借将槽和奖励、提示页及首尾卡片边界。导出 26 条逻辑路径。

```sh
python3 -B pipeline/build_trainingcamp_ui.py "$SRC" "$OUT/dev54-escort" "$OUT/trainingcamp"
python3 -B pipeline/apply_release_overlay.py "$OUT/dev54-escort" "$OUT/trainingcamp" "$OUT/tables" "$OUT/dev54-trainingcamp" --version dev54
```

### 砸金蛋（smashegg）

- 10 级开启「海贼试炼」末尾的独立卡片，也可从 `?module=smashegg` 进入。原活动面板 `action/action_smash_egg_panel.csb` 包含六枚普通／极品蛋、幸运值、剩余时间、极品奖励预览、刷新和单砸／全砸。用原版小金锤道具、购买面板、击打特效 `E20982` 和 `action/action_dial_record_window.csb` 的个人／全服获奖记录。全开时先展示服务端这一批奖励，确认后再显示自动补齐的六枚蛋。小金锤每个 200 钻石并送 5000 船长经验；每日一次免费刷新，用完后钻石刷新要确认 500000 钻石。购买及刷新确认后重新核对状态，不自动重发扣费指令。
- `16680` 状态和刷新推送；`16681` 刷新；`16682/16683` 单砸／全砸（最后一枚打开时收到展示和补齐两帧 `16680`）；`16684` 购买小金锤；`16685` 个人(1)／全服(2)记录。`1169` 校准倒计时，`10302/10500` 更新钻石／背包。
- **缺图／待补**：未恢复独立历练横幅，卡片的横幅位留空，只用原版标题条和蛋图；未接原版活动日历入口、极品奖励光效和摇晃演出。恢复版说明里的旧奖品名称与实际配置不同，说明窗不展示旧概率条目。服务端应提供真实开放/结束时间并在写入时校验等级和活动期（现在常开，每次返回 `now+7d`）；增加报价／棋盘版本与幂等保护，原子提交扣锤、发奖和保存棋盘／日志，避免断线或并发造成重复消费或状态不一致。

**叠加与验证。** 延续同一个 `OUT` 和 `PYTHONPATH`。新增或更新 9 条逻辑路径。`SMASHEGG_RELEASE` 指向合成包，`web/test/smashegg.test.ts` 覆盖真实点击、付费取消与确认、六项奖励的第二行、自动补齐、以及卡片和两类记录首尾的裁剪边界。

```sh
python3 -B pipeline/build_smashegg_ui.py "$SRC" "$OUT/dev54-trainingcamp" "$OUT/smashegg"
python3 -B pipeline/apply_release_overlay.py "$OUT/dev54-trainingcamp" "$OUT/smashegg" "$OUT/tables" "$OUT/dev54-smashegg" --version dev54
```

## 已知服务端空缺
进阶历练 116 项仅统计 8 项；巅峰冠军赛/神战等实时玩法为关闭桩；约 200 种成长之路事件未做；原服抓包未核对。

## 排期（用户 2026-11-22：先多做，之后再按需要调整玩法）
并行已完成并合并：修炼塔、成长活动族、充值/VIP/首充/礼包族、录像馆+天梯+冠军赛、长环岛冒险、登录与节日活动族、无尽试炼/护送/训练营/砸金蛋（客户端）。2026-11-27 完成空岛冒险客户端。随后：水晶秘境、其余杂项。

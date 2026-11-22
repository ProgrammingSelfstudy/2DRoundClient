# H5 邮件、福利与八日登录原版对照

原版 Lua 在 `2DRoundAssets/source/restored-source/outputs/lua-restored-paths/0zWHhlnBORyiROK6lvI6VBn6vAbJRQqS/`。配置表在同一恢复源的 `outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW/`。

| 界面 | 原版 Lua 和 CSB | 原图 |
|---|---|---|
| 邮箱与公告列表 | `mail/view/mail_window.lua`、`mail_cell.lua`，以及 `base/baseview.lua` 的通用页签窗。对应 `common/common_window_tab.csb`、`mail/mail_window.csb`、`mail/mail_item.csb`。普通邮件每行 616×124，单列放在 `good_cons` 的 615×696 视口内。公告页复用条目中的 `notice_con` 和 615×761 视口。 | `common.plist` 的纸面、页签、删除/领取/返回按钮，`mail.plist` 的 `mail_icon1–4`，以及空列表的 `resource/bigbg/bigbg_3.png`。 |
| 邮件与公告详情 | `mail/view/mail_info_window.lua` 和 `backpack/view/backpack_item.lua`。对应 `mail/mail_info_window.csb`、`backpack/goods_item.csb`、`tips/backpack_tips.csb`。有附件时正文视口高 330，领取后切回 522。附件滚动视口高 120。 | `mail.plist` 的信封状态，`common.plist` 的窗体和按钮（`common_1017` 领取，`common_1018` 删除）、原物品品质框和 `resource/item/` 图标。 |
| 八日登录窗口 | `action/action_controller.lua` 和 `action/view/action_eight_login_window.lua` 的 `ActionEightLoginWindow`、`EightLoginItem`。对应 `action/action_eight_login_window.csb` 和 `action/action_eight_login_item.csb`，按 `day1…day8` 排成两行四列。`register_event` 在 `background` 和 `main_panel/close_btn` 上绑定关闭。 | `resource/bigbg/action/action_eight_bg.png`、`action_eight_bg1–3.png`、`txt_cn_action_eight_login_title.png` 和 `txt_cn_action_eight_login_title1–3.png`。关闭图、卡片和已领印章取自 `actioneightlogin.plist`，可领奖用 `E31336/action`，奖励图按原版直接取 `resource/item/{id}.png`，包括 `10403.png`。 |
| 主城入口 | `function_data.lua` 的邮件功能 ID 2，`activate=lev 5`、`type=3`、`index=2`。`MainUiView` 按索引把邮件放入右下 `hide_container/icon_container_3` 的横排，由「＋」展开和收起。`MainuiController.iconClickHandle` 打开 `MailController.openMailPanel`。 | `mainui/function_icon_right.csb`、`resource/functionicon/icon_2.png` 和 `FunctionIcon.ctor` 使用的 `mainui_1034.png` 红色数字底图。H5 从 `function_icon_left.csb` 复用原文字样式，显示「邮件」。福利和八天登陆沿用 `icon_48.png`（ID 12）和 `icon_133.png`（ID 508）。 |
| 日常签到和礼包兑换 | `welfare/view/welfare_main_window.lua`、`welfare_tab.lua`，以及 `sign_panel.lua` 中的 `SignPanel`、`SignItem`。对应 `welfare_main_view.csb`、`welfare_tab.csb`、`sign_panel.csb`、`sign_item.csb`。兑换弹窗来自 `role/view/role_system_set_panel.lua` 和 `common_alert.lua` 的 `common/common_alert.csb`。 | `resource/bigbg/welfare/` 的 `welfare_bg.png`、`welfare_bg_1.png`、`welfare_tab.png`，`welfare.plist`、`welfaretab.plist`、签到横幅 `txt_cn_welfare_banner2.png`、签到高亮 `E31314/action`（`EffectData[262]`）、`welfare_icon_3.png` 和 `welfare_icon_83.png`，兑换输入底图 `common_1021`。 |

`login_days_new_data.lua` 确认八天奖励的 `is_spe_day` 都为 0，因此展示原物品图。导出的奖励表和服务端 `loginday.json` 一致。八日登录海报保留原图，页面中的「查看详情」预览原版白胡子或罗（和之国）的五星资料。测试角色以五星索隆（和之国，`70501`）进城。

客户端收到 `21100` 后确定每档是否可领，使用 `1169` 心跳校准北京时间倒计时。跨午夜重新请求 `21100`，成功和重复领取回执后也会同步状态。第八档领完由 `10923` 隐藏主城图标。邮件附件请求超时后可重新点击；服务器回复已无附件时重新读取 `10800`，更新详情按钮，并以服务端的资产和背包推送为准。邮箱保留一键领取、删除已读和公告页。

`MailWindow.open_callback` 的 `(10, 30)` 从 `common_window_tab.csb` 中 `container` 的左下角起算。该容器宽 640，H5 直接用节点位置时会从横向锚点起算，造成列表和两个按钮右移 320。转换后，纸底横向为 49–671，邮件和公告行横向为 52–668。「删除已读」和「一键领取」在纸底下方，中心坐标分别为 `(138.42, 276.49)` 和 `(582.5, 276.49)`。原版视口宽 615、条目宽 616，H5 将裁切区补足到 616，让整行可见并在纸底两侧各留 3 像素。邮件和公告仍分别使用 696、761 的原版视口高度。

八日登录右上角的 × 保留原 CSB 中心位置，用 56×56 显示原版 `action_eight_2.png`，触区为 64×64。主面板外的遮罩也可关闭。

福利主容器锚在可见顶边下 196 像素。`welfare_main_view.csb` 的 `scroll_container` 以顶部为锚，在 720×1280 设计画布上覆盖 y=998–1280。`welfare_main_window.lua` 的 `createSubType` 从 720×282 滚动区左下角放置页签，位置是 `(50, 79)` 和 `(178, 79)`。H5 使用相同的滚动原点和 `welfare_tab.lua` 的 `(0, 0.5)` 锚点。选中光效使用 120×211 原图，原位置会超出上沿 3 像素，H5 将光效下移 3 像素。返回键按 `MainUiView.getBottomHeight()` 加 25 定位，标准画布下中心 y=153。

签到采用 694×646 视口，五列 107×107 的奖励格之间横向间距 28、纵向间距 30。每格显示累计签到档次、物品、数量和状态。当天可点击带原版高亮的「开始签到」格，成功后根据 `14101` 回执盖原版「已领取」章并拉取背包。`14100` 只包含累计天数和当天状态，奖励取自与服务端 `checkin.json` 一致的 `CheckinData.data_award`。十二个月共 366 档，奖品均为每日签到礼包 `99955 × 1`，图片为物品表映射的 `34013.png`。

邮箱和福利属于 `WinType.Full`。原版 `BaseView.needHideMainScene` 调用 `MainSceneController.handleSceneStatus(false)`，后者通过 `MainUiView.close` 隐藏主城功能图标及右下折叠菜单。`view_manager.lua` 的 `TOP_TAG` 在 `WIN_TAG` 上方，顶部资源栏和底部主菜单留在全屏窗口上层，并可通过底部主菜单离开。八日登录属于 `WinType.Big`，在 `DIALOGUE_TAG` 上用原 CSB 的半透明遮罩覆盖主城与 HUD，触摸遮罩关闭。邮件详情和兑换弹窗也在 HUD 上方。

H5 登录及重连时请求 `10800`，未读或有待领取附件的每封邮件计入主城红标数字。收信推送 `10803`、阅读、领取和删除都会更新红标。右下原版图标对照如下。

| 原图 | 位置 | H5 点击行为 |
|---|---|---|
| `icon_5.png` 奖杯 | 横排第 1 个，排行榜 | 显示「排行榜：暂未开放」 |
| `icon_2.png` 带信封的电话虫 | 横排第 2 个，邮件 | 打开原版邮箱 |
| `icon_1.png` 双人 | 横排第 3 个，好友 | 显示「好友：暂未开放」 |
| `icon_4.png` 摄像机 | 横排第 4 个，录像馆 | 显示「录像馆：暂未开放」 |
| `icon_3.png` 卷轴 | 「＋」上方纵排，日常 | 打开既有日常任务窗口 |
| `icon_108.png` 扫码框 | 「＋」上方纵排，扫一扫 | 显示「扫一扫：暂未开放」 |

## 资源包

布局修复复用 `/tmp/mail-welfare-browser-fix.yqv0bN/dev54-mail-welfare`。`manifest.web.json` 的版本为 `dev54`，共 10,240 条记录。邮箱、福利和八日登录布局已与解包的原版 CSB 核对。坐标转换和窗口层级在客户端脚本中修正。

后续叠加资源使用装有 Pillow 的 Python。

~~~sh
ASSETS=/Users/test0/Documents/code/2DRoundAssets
BASE=/tmp/mail-welfare-browser-fix.yqv0bN/dev54-mail-welfare
WORK="$(mktemp -d /tmp/mail-welfare-overlay.XXXXXX)"
python3 -I -B pipeline/build_mail_welfare_ui.py \
  "$ASSETS/source/restored-source" "$BASE" "$WORK/overlay"
mkdir "$WORK/tables"
python3 -B pipeline/apply_release_overlay.py \
  "$BASE" "$WORK/overlay" "$WORK/tables" "$WORK/dev54-mail-welfare" --version dev54
~~~

本次固定界面资源齐全，叠加包的缺图清单为空。原背包资源包还有 91 个物品图号未找到原文件。若邮件附带这类道具，附件格保留原品质框，详情仍从表中显示道具名称和数量。受影响的图号为 `0`、`11020–11031`、`11101–11103`、`19000`、`26915`、`37016`、`52127`、`59201–59203`、`59901–59905`、`59911–59915`、`59921–59925`、`59931–59934`、`59981–59985`、`80157`、`100401–100405`、`100501–100540`。

## 验证

`web/test/mailwelfareflow.test.ts` 用 Cocos 3.8.8 验证邮件和公告的纸底及列表世界坐标、616 像素原版行宽、按行点击对应邮件，以及「删除已读」的位置与触区。夹具也检查了全屏窗口与弹窗的层级、福利页签在标准和加高视口中的包围盒、顶部贴图及兑换触区。协议夹具使用账号 28 的同构数据，覆盖未读红标、附件领取、回执丢失后的幂等重试、单封和批量删除、八日 × 和遮罩关闭、北京时间午夜解锁和末档图标隐藏，以及当日签到、到账、重复点击和重开状态。

运行 `web/` 下的 `npm test` 时设置 `CAPTURES` 为服务端抓包目录，`ASSETS` 为原资源仓库，`COCOS_JS_DIR` 与 `COCOS_TYPESCRIPT` 指向 Cocos 3.8.8 的引擎包及 `typescript/lib/typescript.js`。`MAIL_WELFARE_RELEASE`、`BACKPACK_RELEASE`、`SHOP_RELEASE` 和 `HERO_GROWTH_RELEASE` 均可指向本次合并包。全量 85 项通过，Cocos TypeScript 检查通过。真实账号的 Chrome 联机复测待做。充值额外签到和排行榜、录像馆、好友、扫一扫页面尚未接入。

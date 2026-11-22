# H5 邮件与八日登录原版对照

原版 Lua 在 `2DRoundAssets/source/restored-source/outputs/lua-restored-paths/0zWHhlnBORyiROK6lvI6VBn6vAbJRQqS/`。配置表在同一恢复源的 `outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW/`。

| 界面 | 原版 Lua 和 CSB | 原图 |
|---|---|---|
| 邮箱与公告列表 | `mail/view/mail_window.lua`、`mail_cell.lua`，以及 `base/baseview.lua` 的通用页签窗。对应 `common/common_window_tab.csb`、`mail/mail_window.csb`、`mail/mail_item.csb`。普通邮件每行 616×124，单列放在 `good_cons` 的 615×696 视口内。公告页复用条目中的 `notice_con` 和 615×761 视口。 | `common.plist` 的纸面、页签、删除/领取/返回按钮，`mail.plist` 的 `mail_icon1–4`，以及空列表的 `resource/bigbg/bigbg_3.png`。 |
| 邮件与公告详情 | `mail/view/mail_info_window.lua` 和 `backpack/view/backpack_item.lua`。对应 `mail/mail_info_window.csb`、`backpack/goods_item.csb`、`tips/backpack_tips.csb`。有附件时正文视口高 330，领取后切回 522。附件滚动视口高 120。 | `mail.plist` 的信封状态，`common.plist` 的窗体和按钮（`common_1017` 领取，`common_1018` 删除）、原物品品质框和 `resource/item/` 图标。 |
| 八日登录窗口 | `action/action_controller.lua` 和 `action/view/action_eight_login_window.lua` 的 `ActionEightLoginWindow`、`EightLoginItem`。对应 `action/action_eight_login_window.csb` 和 `action/action_eight_login_item.csb`，按 `day1…day8` 排成两行四列。 | `resource/bigbg/action/action_eight_bg.png`、`action_eight_bg1–3.png`、`txt_cn_action_eight_login_title.png` 和 `txt_cn_action_eight_login_title1–3.png`。卡片与已领印章取自 `actioneightlogin.plist`，可领奖用 `E31336/action`，奖励图按原版直接取 `resource/item/{id}.png`，包括 `10403.png`。 |
| 主城入口 | `mainui/mainui_controller.lua`、`mainui/view/main_ui_view.lua`、`mainui/icon/function_icon.lua` 和 `function_data.lua`。对应 `mainui/function_icon_left.csb`、`mainui/function_icon_right.csb`。 | `resource/functionicon/icon_2.png`（邮件 2）、`icon_48.png`（福利 12）、`icon_133.png`（八天登陆 508）。等级和折叠布局沿用主城规则。 |
| 日常签到和礼包兑换 | `welfare/view/welfare_main_window.lua`、`welfare_tab.lua`、`sign_panel.lua`，对应 `welfare/welfare_main_view.csb`、`welfare_tab.csb`、`sign_panel.csb`、`sign_item.csb`。兑换弹窗来自 `role/view/role_system_set_panel.lua` 和 `common_alert.lua` 的 `common/common_alert.csb`。 | `resource/bigbg/welfare/` 的 `welfare_bg.png`、`welfare_bg_1.png`、`welfare_tab.png`，`welfare.plist`、`welfaretab.plist`、签到横幅 `txt_cn_welfare_banner2.png`、`welfare_icon_3.png` 和 `welfare_icon_83.png`，兑换输入底图 `common_1021`。H5 将兑换入口放在原先的福利入口下，复用原版兑换弹窗。 |

`login_days_new_data.lua` 确认八天奖励的 `is_spe_day` 都为 0，因此展示原物品图。导出的奖励表和服务端 `loginday.json` 一致。八日登录海报保留原图，页面中的「查看详情」预览原版白胡子或罗（和之国）的五星资料。测试角色以五星索隆（和之国，`70501`）进城。

客户端收到 `21100` 后确定每档是否可领，使用 `1169` 心跳校准北京时间倒计时。跨午夜重新请求 `21100`，成功和重复领取回执后也会同步状态。第八档领完由 `10923` 隐藏主城图标。邮件附件请求超时后可重新点击；服务器回复已无附件时重新读取 `10800`，更新详情按钮，并以服务端的资产和背包推送为准。邮箱保留一键领取、删除已读和公告页。

## 资源包

合并包在 `/tmp/mail-welfare-release.2IOQpT/dev54-mail-welfare`。`manifest.web.json` 的版本为 `dev54`，保留了商店基础包 10,177 条记录，新增 39 条，共 10,216 条。校验了新增 13 份布局中的 73 处原图和图集引用，以及全部合并内容的长度和哈希。

重建时使用装有 Pillow 的 Python：

~~~sh
ASSETS=/Users/test0/Documents/code/2DRoundAssets
BASE=/tmp/shop-release.zg03HO/dev54-shop
WORK="$(mktemp -d /tmp/mail-welfare-release.XXXXXX)"
python3 -I -B pipeline/build_mail_welfare_ui.py \
  "$ASSETS/source/restored-source" "$BASE" "$WORK/overlay"
mkdir "$WORK/tables"
python3 -B pipeline/apply_release_overlay.py \
  "$BASE" "$WORK/overlay" "$WORK/tables" "$WORK/dev54-mail-welfare" --version dev54
~~~

本次固定界面资源齐全，叠加包的缺图清单为空。原背包资源包还有 91 个物品图号未找到原文件。若邮件附带这类道具，附件格保留原品质框，详情仍从表中显示道具名称和数量。受影响的图号为 `0`、`11020–11031`、`11101–11103`、`19000`、`26915`、`37016`、`52127`、`59201–59203`、`59901–59905`、`59911–59915`、`59921–59925`、`59931–59934`、`59981–59985`、`80157`、`100401–100405`、`100501–100540`。

## 验证

`web/test/mailwelfareflow.test.ts` 用 Cocos 3.8.8 触摸、遮罩和布局节点验证了邮箱单列、附件视口、八日四列和签到五列，协议夹具以实际字段表编码和解码。覆盖邮件读取、回执丢失后的幂等重试、单封和批量删除、公告、福利北京时间午夜解锁、重复领取和最后一档的图标关闭推送。

运行 `web/` 下的 `npm test` 时设置 `CAPTURES` 为服务端抓包目录，`ASSETS` 为原资源仓库，`COCOS_JS_DIR` 与 `COCOS_TYPESCRIPT` 指向 Cocos 3.8.8 的引擎包及 `typescript/lib/typescript.js`。`MAIL_WELFARE_RELEASE`、`BACKPACK_RELEASE`、`SHOP_RELEASE` 和 `HERO_GROWTH_RELEASE` 均可指向本次合并包。浏览器联机画面对拍留给有端口权限的环境。

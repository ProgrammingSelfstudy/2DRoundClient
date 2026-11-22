# H5 英雄升星与进阶：原版对照

## 调查结论

原版 Lua 位于 `2DRoundAssets/source/restored-source/outputs/lua-restored-paths/0zWHhlnBORyiROK6lvI6VBn6vAbJRQqS/`。用 `pipeline/csb_tree.py` 核对了以下 CSB；运行时的星级、技能、材料列表和按钮文字由 Lua 填入，并非 CSB 中的占位文字。

| 界面 | 原版 Lua → CSB | 原图和布局核对结果 |
|---|---|---|
| 升星 | `hero/view/hero_main_info_window.lua`、`hero_main_tab_upgrade_star_panel.lua` → `hero/hero_main_info_window.csb`、`hero/hero_main_tab_upgrade_star_panel.csb` | `tab_btn_2` 切换 `tab_container` 里的 680×360 页签，不开弹窗。`hero.plist` 用 `hero_info_tab_2`、`hero_info_24`；`common.plist` 用 `common_2019`（星/技能箭头）、`common_90017`（数值箭头）、`common_1097`（分隔线）、`common_90005`（消耗底图）、`common_1018`（升星按钮）、`common_1014`（红点）。`hero_model.lua:createStar` 使用 `common_90074/90075/90073`。`skill_item.lua` 使用 `common_1005/2018` 和 `resource/skillicon/`；6–10 星预览同一个槽位里第一个发生变化的非普攻技能。`param1..3` 按下一级 `partner_data.lua:attr_show` 显示，纯文案行没有左右值或箭头。 |
| 选材 | 升星面板 `_onClickItemData` → `hero_controller.lua:openHeroUpgradeStarSelectPanel` → `hero/view/hero_upgrade_star_select_panel.lua` → `hero/hero_upgrade_star_select_panel.csb` | 点具体材料格才打开，不是 `hero_bag_window`，也不是按升星才打开。五列（128×140）、`HeroExhibitionItem` 0.9 倍，英魂也是可选格；`一键选取`、`确定` 及已选数量都在原节点。确定只回填当前格，点背景取消。`common.plist` 用 `common_1039/2007/2014/1024/1018/1017`。格子来自 `hero_exhibition_item.lua`：`common_1005`–`1010` 品质框、阵营与星级帧、`common_1043` 勾选、`common_90009` 锁、`common_90026` 来源入口，以及独立图 `resource/hero/txt_cn_hero_temp_01.png`。 |
| 培养／进阶 | `hero_main_tab_train_panel.lua` → `hero/hero_main_tab_train_panel.csb`；`hero_break_panel.lua` → `hero/hero_break_panel.csb` | 培养页 CSB 已在 dev54；进阶窗口由培养打开。进阶沿用 `common_1039/2007/1024/1095/2008/90017/1018`、属性图标 `common_90021/90022/90023/90038`、物品图标及 `resource/bigbg/bigbg_3.png` 空技能画面。原版用已有的 `11016` 读下一阶属性。 |
| 升星返还 | `mainui/mainui_controller.lua:handle12742` → `mainui/view/item_exhibition_view.lua`、`item_exhibition_list.lua` → `mainui/item_exhibition_view.csb` | 原版使用通用物品展示，不是祭坛的 `hero_reset_return_panel.csb`。使用 `levupgrade.plist` 的 `levupgrade_1/3/5`、`txt_cn_common_notice`、原物品格图；标题效果是 `E51020`，格子出现效果是 `E50104`。 |

dev54 已有详情窗口、培养页、公共/英雄/升级图集，以及 `txt_cn_hero_temp_01`。`HeroExhibitionItem:setDefaultHead` 实际走原版 `resource/item/`，并不走 `resource/headicon/`：随机材料英雄按 `random_hero_icon` 使用 `29999.png`，英魂按 `item_data` 使用原物品图标。有指定英雄的材料格仍用该英雄的原头像。进阶空图和返还的两个效果在原提取源中有，但 dev54 未发布。

H5 的配方和可消耗条件以现有 `herogrowthrules.ts`、`herogrowthdata.ts`、服务端返回的英雄和库存为准。原版 `attr_show`、技能槽号、材料来源展示等不用于决定合法性；不把 Lua 中与 H5 不同的配方带进请求。

## H5 点击与动态图集修复

- 两个材料格的名称在头像框下方，原先不在卡片的 `TOUCH_END` 命中范围内，点名称会落到底层的输入拦截。现在整个材料格（头像、计数、名称）共用同一命中区，原布局位置不变。浏览器网络面板中的选材布局请求是清单对应的 `f/<哈希前两位>/<哈希>.json`，不是逻辑路径。
- 点头像能请求布局，但选材窗首次渲染时，原版 CSB 背景填色用的 Cocos 内置 `white-texture`（2×2 RGBA、`Uint8Array`）被动态图集当成 `TexImageSource` 传给 WebGL2，触发 `texSubImage2D` 重载错误。勾选遮罩也用同一纹理。现在将同样的像素放进 `HTMLCanvasElement` 后再交给 Cocos，保留填色和透明度，不改 CDN 图片，也不关动态图集。
- 升星按钮上的富文本默认参与触摸命中。如果按下在文字内，松手稍微移到文字外但仍在按钮图内，Cocos 会取消该触点，原按钮收不到 `TOUCH_END`。升星文字和消耗提示现在只负责显示，点击仍由原图的 `up_btn` 处理。
- Cocos 的 H5 发布构建把 `[...ids]` 编译成 `[].concat(ids)`，不会展开选材 `Set`。确认时英雄 ID 丢失，选中数量全被记成英魂，因此计数满了但指定英雄格校验失败、不发 `11005`。确认回填和重开时的筛选都改用 `Array.from(ids)`，保留英雄 ID 和按实例去重的逻辑。
- 提交前复核材料失败或请求结果未确认时，若同步后目标英雄的成长状态未变，则不重建详情页、保留选材草稿。成功时仍由 `11002` 和 `11006` 更新英雄列表，再由 `11005` 确认并重绘升星页，`11063` 刷新实际属性。

## 打包与交接

本次合并包位于 `/tmp/hero-growth-release.3GSBsE/dev54-growth`；`fragment` 是独立叠加包。新增 137 条资源路径：4 份 CSB 转换（升星、选材、进阶、物品展示）、1 份 `tables/hero_growth_ui.json`、125 张技能图标、1 张 `bg/bigbg_3.webp`、`E51020` 和 `E50104` 的骨骼、图集、原贴图各一份。合并后的清单共有 9,955 条，`apply_release_overlay.py` 已逐文件校验长度和哈希；另核对了 743 条界面依赖路径、CSB 节点、图集帧和返还 `action3`。没有覆盖或发布已有 dev54。

从客户端工作目录重建（`python3` 需安装 Pillow）：

```sh
ASSETS="$HOME/Documents/code/2DRoundAssets"
WORK="$(mktemp -d /tmp/hero-growth-release.XXXXXX)"
python3 -I pipeline/build_hero_growth_ui.py \
  "$ASSETS/source/restored-source" "$ASSETS/build/dev54" "$WORK/fragment"
mkdir "$WORK/tables"
cp -R "$ASSETS/build/dev54" "$WORK/base"
python3 -B pipeline/apply_release_overlay.py \
  "$WORK/base" "$WORK/fragment" "$WORK/tables" "$WORK/dev54-growth" --version dev54
```

`--version dev54` 让输出清单与服务器的 `release.version` 一致，不需要手改；输出目录名仍可用来区分测试包。

复制基础包是为避免沙箱禁止对只读目录建立硬链接；允许硬链接时可直接把基础包路径交给合并脚本。转包脚本也能从相邻的 `source/decrypted-images.zip` 读取尚未解包的原素材，并按解密索引验 SHA-256。协调者验收时须同时使用新 H5 客户端和合并包；没有升星布局与展示表的旧清单不会显示升星页签，也不会回退到绘制弹窗。

## 缺项与验证

- 四份 CSB 和可定位的原图均已找到。原版 `partner_data.lua` 在部分 15–20 星记录引用 `509104/509204/509304/509404`（`10504`）和 `227104/227204/227304`（`50501`），但原 `skill_data*.lua` 无这些技能定义，无法确定对应原图。遇到这些配置时不显示该技能预览，不用猜测图标或自绘素材顶替。
- 祭坛和材料获取跳转不属于现有 H5 功能：保留原按钮/入口和位置，点击提示暂未开放。培养页现有的 H5「技能预览」快捷入口仍可用，改用原 `common_1017` 按钮图；它不冒充原版培养页节点。
- `web/test/herogrowth.test.ts` 原断言不变；现有测试覆盖对比行、技能槽和一键选取。带新合并包和本机抓包夹具的 `npm test` 全部 55 项、资源脚本回归 8 项、Cocos TypeScript 检查均通过。
- 用 Cocos 3.8.8 节点事件及动态图集代码做离线回归（WebGL 调用及服务端回包用夹具）：两格均能打开原版五列选材窗，勾选、取消和分组回填正常，材料齐全后发出的 `11005` 包分别包含指定英雄、通用英雄和英魂。两种遮罩共用的填色纹理仍能进动态图集。未启动服务或构建 H5，Chrome 联机对拍由协调者完成。

`web/test/herogrowthflow.test.ts` 使用真实 Cocos 3.8.8 触摸分派和富文本命中逻辑，并复刻 H5 打包的数组展开行为；渲染与服务端回包由夹具代替。用八个同 `bid` 的五星索隆（和之国）覆盖手选一个指定英雄、一键选六个通用英雄、跨文字边缘点击和两个互不重复且不含本体的 `11005` 材料数组。同样覆盖重开选材及失败后保留草稿、成功推送后的重绘，以及只有五个材料英雄时提示不足且不发包。无需启动服务。在 `web/` 下运行：

```sh
COCOS_JS_DIR=/path/to/mini/build/web-mobile/cocos-js \
COCOS_TYPESCRIPT=/path/to/typescript/lib/typescript.js \
HERO_GROWTH_RELEASE=/path/to/dev54-growth \
node --experimental-strip-types --no-warnings --test test/herogrowthflow.test.ts
```

也可带同样的三个环境变量运行 `npm test`；未设置时跳过这项外部夹具测试。抓包目录不在默认位置时，可用 `CAPTURES` 指向实际的 `testdata/captures`。

# H5 构建、发布与耗时测量

## 构建 web-mobile

使用 Cocos Creator 3.8.8 和 Node.js 22。新 worktree 首次用 Creator 打开 `mini`，等编辑器生成 `mini/temp/tsconfig.cocos.json` 与引擎声明。从客户端仓库根目录执行以下命令。并行 worktree 用 `CAPTURES` 指向自己的服务端仓库抓包夹具，用 `ASSETS` 指向已有的只读资源目录。

```sh
creator_app=/Applications/Cocos/Creator/3.8.8/CocosCreator.app
asset_root=/Users/test0/Documents/code/2DRoundAssets
server_root=/Users/test0/Documents/code/2DRoundServer
capture_root="$server_root/testdata/captures"

(cd web && CAPTURES="$capture_root" ASSETS="$asset_root" npm test)
python3 shared/sync_ts.py
node "$creator_app/Contents/Resources/app.asar.unpacked/node_modules/typescript/bin/tsc" --project mini/tsconfig.json

mkdir -p tmp
creator_exit=0
"$creator_app/Contents/MacOS/CocosCreator" --project "$PWD/mini" \
  --build 'platform=web-mobile;debug=false' > tmp/h5-build.log 2>&1 || creator_exit=$?
printf 'Creator exit %s\n' "$creator_exit"
```

构建产物在 `mini/build/web-mobile/`。Creator 3.8.8 的成功构建可能返回 `36`，应核对日志 `Finished` 以及本次生成的 `index.html` 和脚本。也可以在 Creator 的构建面板选择 Web Mobile，关闭 Debug 后构建到同一路径。

## 第一轮引擎裁剪（Creator 3.8.8）

复核范围含 `mini/assets/scripts` 的导入、组件创建和事件处理，以及唯一的序列化场景 `mini/assets/scenes/main.scene`。场景含正交 Camera、Canvas、Widget、UITransform 和 SceneGlobals。另读取 `h5-20261127-campaign-status` 清单中的 356 份布局，包含 53 个 ScrollView、3 个 Slider 和 2 个 TextField 节点。这些 CSB 类型先经过 `ui.ts/buildLayout`，部分控件由页面脚本补建。

`cc.config.json/features` 定义构建特性及其模块、脚本和内置资产。编辑器的 `editor/engine-features/render-config.json` 另定义开关、选项组和依赖。逐键核对后，`engine.json` 的 55 个 cache 名称均能在后一份配置找到，13 个 `includeModules` 均是前一份的有效特性。`physics`、`physics-2d`、`spine`、`render-pipeline` 是有效的面板组选项。Creator 会补写后端对应的 `LOAD_*_MANUALLY` 字段，工程保留编辑器写出的配置。启用的 Spine 3.8 保持自动加载。旧裁剪构建日志记录了构建器追加的 `custom-pipeline-builtin-scripts`。

| 保留的特性 | 源码依赖、项目使用点和核对界面 |
|---|---|
| `base`、`2d`、`ui` | `exports/base.ts` 导出场景、资源和 input，HTML5 的 `pal/input/web/index.ts` 导出触摸、键盘和鼠标实现。`ui` 带入 `2d`，后者还带入基础 sorting。登录和社交输入使用 EditBox，`heroskilltip.ts` 创建 ScrollView，`shoppage.ts` 创建购买数量 Slider。`widgets.ts` 还直接处理拖动，副本和背包监听滚轮，召唤弹窗监听 DOM Escape。 |
| `mask`、`graphics`、`rich-text` | 三者均依赖 2D。面板依赖另将 Graphics 列为 Mask 的前提。`moduleui.uiScroll` 和技能说明使用 GRAPHICS_RECT，战场与弹窗使用 Graphics，技能说明、物品详情、副本规则和聊天使用 RichText。 |
| `tween`、`spine-3.8`、`profiler` | `exports/tween.ts` 导出独立补间系统，`iconbar.ts` 与 `battlescene.ts` 使用它。`spine-3.8` 打开 SPINE_3_8、依赖 2D。`spine.ts` 为原版转换资源新建 SkeletonData，设置页面和混合方式。`boot.ts` 在场景启动时直接调用 `profiler.hideStats()`。 |
| `gfx-webgl2`、`gfx-webgl`、`custom-pipeline` | `gfx/device-manager.ts` 在允许时先试 WebGL2，初始化未成功时可试 WebGL1。两份现有产物的 `rendering.customPipeline` 都为 true、`effectSettingsPath` 都指向 `src/effect.bin`。`game.ts` 需要 `cclegacy.rendering` 并使用默认 Builtin 管线。须在两种实际图形后端检查模板裁剪和 Spine 混合。 |
| `affine-transform` | `exports/affine-transform.ts` 导出兼容数学 API。本项目脚本未直接导入 AffineTransform。本轮沿用对照过的 13 项集合，将进一步删除留作独立对照。 |

| 关闭的特性（同列的名称均已核对） | 依据与剩余风险 |
|---|---|
| `gfx-webgpu` | 旧 Web Mobile 任务的 `useWebGPU=false`。目标路径为 WebGL2 和 WebGL1。 |
| `3d`、`meshopt`、`primitive` | 面板中 3D 带入 meshopt，primitive 依赖 3D。场景及脚本没有 MeshRenderer、网格压缩解码或几何体构造入口。相机、Vec3 和 SceneGlobals 由基础模块提供。 |
| `animation`、`skeletal-animation` | 后者带入 animation。项目没有 Animation/AnimationClip 播放器或 3D 蒙皮组件。角色、技能和 UI 动效分别走 sp.Skeleton 或 tween。 |
| `marionette`、`procedural-animation` | 动画图与程序化动画的编译开关，面板依赖 animation。场景与项目数据未使用动画图、姿势图或 AnimationController。 |
| `sorting-2d`、`ui-skew` | 业务用父子顺序、`setSiblingIndex` 和层节点排布，用 scale、角度、翻转还原 CSB。无 Sorting2D / UISkew 组件。检查叠窗遮挡、镜像按钮和斜向战斗特效。 |
| `particle`、`particle-2d` | 前者走 3D，后者依赖 2D。脚本、场景和布局未创建粒子发射器。战斗和召唤特效由 Spine/精灵绘制。 |
| `physics`、`physics-ammo`、`physics-cannon`、`physics-physx`、`physics-builtin` | 未见 3D 刚体、Collider、物理射线或 PhysicsSystem。各后端带入的 `physics-framework` 无需单列。已有裁剪产物中没有 Bullet 的 JS/WASM 文件。 |
| `physics-2d`、`physics-2d-box2d`、`physics-2d-box2d-wasm`、`physics-2d-box2d-jsb`、`physics-2d-builtin`、`intersection-2d` | 没有 RigidBody2D、Collider2D、关节或 Intersection2D 调用。各 2D 后端带入的框架是 `physics-2d-framework`。JSB 选项仅供原生。UI 点选和拖动通过 UITransform、Mask 与节点事件命中。 |
| `occlusion-query`、`geometry-renderer`、`debug-renderer` | 面板将三者归为依赖 3D 的能力。场景没有遮挡查询、几何调试线或调试视图。业务遮罩和实心矩形用 2D Graphics。前、后两项还控制内置资源。 |
| `terrain`、`light-probe`、`tiled-map` | 无 Terrain、光照探针组或 TMX/TiledMap。主城、冒险和矿洞使用分层 Sprite、CSB 布局及地图配表。 |
| `audio`、`video`、`webview` | `profileprefs.ts` 的音乐和点击声用 HTML Audio，项目没有 cc.AudioSource、VideoPlayer 或 WebView。浏览器须在用户手势后检查音效、音乐及各自的设置开关。 |
| `websocket`、`websocket-server`、`vendor-google` | cc.config 把前两项标为 native-only，业务 `shared/net.ts` 直接使用浏览器 WebSocket。Google 扩展的面板条件为 Android。检查 H5 登录和断线恢复。 |
| `spine-4.2`、`dragon-bones` | 项目选择 3.8 运行时，实际导入 sp。未见 DragonBones Armature 或 4.2 数据消费入口。抽查 `E51130/action.json` 与 `E55000/action.json` 的来源版本字段为 3.4.02。 |
| `custom-pipeline-post-process`、`legacy-pipeline`、`xr` | 没有后处理链、自定义相机后效或 XR 会话。启动设置选择 custom 管线及其内置脚本。保留挂载 Canvas 的相机和遮罩深度/模板路径。`gfx-empty` 是无画面后端，本次 H5 清单也未选择它。 |

### 可复核的体积

第一轮从 `full/build/web-mobile` 和 `trim/build/web-mobile` 两份快照对单文件做 gzip -9，单位为十进制 KB。`mini/build/web-mobile` 随最近一次构建变化，复核时使用明确命名的快照。

| 单文件 | 完整 | 裁剪 |
|---|---:|---:|
| 引擎主块 `cocos-js/_virtual_cc-*.js` | 771 KB | 418 KB |
| 内置合并 JSON `assets/internal/import/*/*.json` | 109 KB | 19 KB |
| 业务 `assets/main/index.js` | 535 KB | 535 KB |

裁剪产物仍含 Spine 的 WASM 与 asm.js 备选文件。目录大小包含备选后端。实际传输量须以导航的 Network 记录核对。

## 准备发布包

### 补原版翻转（2026-11-27）

原版 CSB 的 flipX/flipY（WidgetOptions 第 12、13 槽）以前没有导出，102 个 CSB 的 163 个节点因此画反（如无尽试炼左侧幕布、页签按钮的半边图）。`pipeline/csb_tree.py` 现在只在设了翻转时写 `"flip": [x, y]`，`ui.ts` 的 `buildLayout` 按它把节点缩放取反、子节点再镜像回来（cocos2d-x 的翻转只翻自身图片）。旧包里的布局用补丁补上：

```sh
python3 -B pipeline/apply_csb_flips.py "$asset_root/source/restored-source" "$asset_root/reports" "$base" "$work/flips"
mkdir -p "$work/empty-tables"
python3 -B pipeline/apply_release_overlay.py "$base" "$work/flips" "$work/empty-tables" "$out" --version "$version"
```

以 `h5-20261125-75f9445` 为底包补了 32 个布局、42 个节点，生成 `h5-20261127-acceptance`。`guild/guild_notice_window` 在资源映射里找不到来源 CSB，未补。

### 叠加本次 H5 资源

以已经验证的竞技场叠加包作为底包。该底包同时包含升星、背包、商店、邮件福利、社交、公会和副本。使用 Python 3、Pillow 和 LuaJIT 导出原版 CSB、图集、骨骼和 Lua 表。召唤和充值活动表读取同一后端版本的 `internal/game/data/`。

```sh
original="$asset_root/source/restored-source"
base=/tmp/arena-ui-release.snQr2O/dev54-arena
work="$(mktemp -d /tmp/h5-polish-release.XXXXXX)"
mkdir "$work/tables"

python3 pipeline/build_campaign_ui.py "$original" "$base" "$work/campaign"
python3 pipeline/build_star_tower_ui.py "$original" "$base" "$work/tower"
python3 pipeline/build_summon_ui.py "$original" "$base" "$work/summon" "$server_root/internal/game/data/summon.json"
python3 pipeline/build_pay_ui.py "$original" "$base" "$work/pay" "$server_root/internal/game/data"
python3 pipeline/build_polish_ui.py "$original" "$base" "$work/polish"

for group in campaign tower summon pay; do
  python3 pipeline/apply_release_overlay.py "$base" "$work/$group" "$work/tables" "$work/with-$group" --version dev54 --preserve-existing
  base="$work/with-$group"
done
python3 pipeline/apply_release_overlay.py "$base" "$work/polish" "$work/tables" "$work/polished" --version dev54
python3 pipeline/build_growth_activity_ui.py "$original" "$work/polished" "$work/growth"
python3 pipeline/apply_release_overlay.py "$work/polished" "$work/growth" "$work/tables" "$work/release/dev54" --version dev54
```

前三份叠加只填补缺失逻辑路径，保留已验证的共用窗口、任务列表和战斗结算布局。`polish` 用带样式字段的导出更新主城 HUD、主线按钮和英雄包，补入原版收益宝箱和引导手势。`growth` 补入目标/成长活动的原版 CSB、图集和 Lua 配表。使用 `$work/release/dev54` 作为发布资源目录。
前四份叠加只填补缺失逻辑路径，保留已验证的共用窗口、任务列表和战斗结算布局。最后一份用带样式字段的导出更新主城 HUD、主线按钮和英雄包三个布局，补入原版收益宝箱和引导手势。使用 `$work/release/dev54` 作为发布资源目录。

| 界面 | 原版 Lua | CSB 和图片 |
|---|---|---|
| 主城场景和建筑 | `scene/view/center_city_scene.lua`、`scene/element/build_item.lua`、`main_scene_data.lua` | 原版 Lua 定位。使用 `centerscene/centercity/1/{2,3}.png`、`4.jpg` 和 `centerscene.plist` 的 `scene_icon_bg_1`、`txt_cn_scene_*` |
| 顶栏、底栏和功能入口 | `mainui/view/main_ui_view.lua`、`mainui/icon/function_icon.lua`、`function_data.lua` | `mainui/{mainui_view,function_icon_left,function_icon_right}.csb`，`mainui.plist`、`common.plist`、`functionicon/icon_*.png` 和底栏闯关特效 `E51130`。红点来自 CSB 的 `tips` 和 `tips_point` |
| 首次主线指引 | `guide/view/guide_main_view.lua`、`guide/guide_controller.lua`、`drama_data.lua` 的 `10030` | 指引用 Lua 创建。手势使用 `effect_data.lua` 的 240（`E55000/action`），跳过使用 `common.plist` 的 `txt_cn_common_30011`。直接指向 `mainui_view.csb` 的 `mainui_tab_4` 和 `battle_button_list.csb` 的 `guildsign_battle_boss_btn` |
| 闯关和奖励入口 | `battle_drama/view/battle_drama_top_view.lua` 及 `task/`、`hallows/`、`voyage/` 的对应窗口 | `battle/{battle_button_list,battle_resources_collect}.csb`、`battledrama/`、`task/` 等原版布局，`battledrama.plist`、`mainui.plist`、章节 `small_map.jpg` 和挂机箱 `E31324` |
| 英雄包空态 | `hero/view/hero_bag_window.lua` | `hero/hero_bag_window.csb` 的 `no_vedio_label`、`no_vedio_image` 和 `bigbg_3.png` |
| 海底监狱 | `startower/view/star_tower_{window,main_window,item,award_window,video_window}.lua` | `startower/star_tower_*.csb`、`startower.plist` 及原版大图 |
| 目标/成长活动 | `action/view/action_seven_goal_window.lua`、`sevengoal/view/` 和 `neworderaction/view/` | `action/action_seven_goal_*.csb`、`seven_goal/`、`neworderaction/` 和对应原版图集/活动大图 |
| 高级召唤 | `newpartnersummon/view/newpartnersummon_window.lua`、`partnersummon/view/partnersummon_gain_window.lua`、`partnersummon/partnersummon_controller.lua` | `newpartnersummon/newpartnersummon_window.csb`、`partnersummon/partnersummon_hero_info.csb`、`seerpalace/seerpalace_preview_window.csb`、`common/common_explain_view.csb`，两套召唤图集和原版背景、Spine 特效 |
| H5 召唤拒绝弹窗 | 原版召唤用 `CommonAlert.show` 显示确认和名单不足。`chat/chat_controller.lua` 接收 `12741`，`role/role_controller.lua` 接收 `12745` 并调用道具来源提示 | H5 统一使用 `common/common_alert.csb`，包括 `common_1039` 窗体、`common_1024` 标题底图和 `common_1017` 确定按钮。票券文案取道具名及服务端的 `need_num`、`num` |

H5 指引在尚未通关的角色上显示，跳过按区服和角色保存。原版后续指定角色的布阵指令超出这两个指引入口。新号起始英雄由服务端发放索隆（和之国，`70501`）。H5 英雄名册和图鉴只列符合五星门槛的英雄，召唤转化的低星奖励以碎片显示。付费抽状态推送 `23204` 仍待接入。

### WIP 评审

| 文件 | 处理 |
|---|---|
| `backpackpage.ts`、`herocell.ts`、`boot.ts` | 采用已验收的背包滚动和交互、英雄装备及升星卡片、H5 登录入口。登录计时迁入 `h5login.ts` |
| `battleflow.ts`、`campaign.ts`、`cdn.ts`、`app.ts` | 保留战斗场景就绪回调、共用导航和素材错误处理，合并录像、首回合结算、资源配置和缓存重试 |
| `game.ts`、`iconbar.ts`、`mainpage.ts` | 保留统一入口、红点和换页保护，接回商店、竞技场、好友、邮件福利、公会与历练。功能图标使用原版 CSB，邮件和好友继续显示数量 |
| `citybg.ts`、`campaignextras.ts`、`dramapage.ts`、`campaignhud.ts` | 继续使用原版背景、地图、首领头像和图集红点。主城固定原版绘制顺序，闯关页清除过期首领头像。删去自制图像缺失牌和额外的在线礼包红点 |
| `heropage.ts`、`moduleui.ts`、`tasks.ts`、`milestones.ts` | 英雄包恢复原版空态节点，保留释放旧格子和失败后重载读取。任务空态沿用现有的原版窗口。有尺寸要求的滚动内容沿用集成偏移和裁剪 |
| `campaignmodules.ts`、`hallows.ts`、`startower.ts` | 共用闯关入口状态、解锁提示和服务器回应。任务窗口、海底监狱和战斗切页继续使用现有生命周期 |

### 离线回归

第二轮使用 Node 22、Creator 内置 TypeScript、同一发布清单及抓包。两份预构建引擎都加载当前 worktree 的业务源码。运行前先生成共享 TS。发布变量名包含数字，例如 `WIRE3_RELEASE`。

```sh
export CAPTURES="$capture_root" ASSETS="$asset_root"
export COCOS_TYPESCRIPT="$creator_app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js"
snapshot_root=/private/tmp/claude-501/-Users-test0-Documents-code-2DRoundClient/eb204757-689a-4b77-8b0a-ad257f296be0/scratchpad
test_release="$asset_root/build/h5-20261127-campaign-status"
while IFS= read -r key; do export "$key=$test_release"; done < <(
  rg --no-filename -o 'process\.env\.[A-Z0-9_]+_RELEASE\b' web/test | cut -d. -f3 | sort -u
)
for variant in r2-trim r2-full; do
  (cd web && COCOS_JS_DIR="$snapshot_root/$variant/build/web-mobile/cocos-js" npm test)
done
```

| 条件 | 总数 | 通过 | 失败 | 跳过 |
|---|---:|---:|---:|---:|
| 第一轮留存的未改 HEAD 对照（`840963d`），完整引擎，全部发布变量 | 180 | 176 | 4 | 0 |
| 第二轮源码，`r2-trim` | 196 | 192 | 4 | 0 |
| 第二轮源码，`r2-full` | 196 | 192 | 4 | 0 |

两份引擎的失败用例及断言均与上述 HEAD 对照一致。

| 原编号 | 对照中的失败位置和输入 |
|---|---|
| 31 | `dailydungeons.test.ts` 断言清单版本为 `dev54`，指定清单为 `h5-20261127-campaign-status`。 |
| 34 | `dungeonflow.test.ts` 点击历练第三张卡后等待远征 `mode_choose`。当前清单含 `tables/planesafk_ui.json`，`dailydungeons.openEntry` 走长环岛并发送 28601，旧夹具将其报告为意外命令。 |
| 37 | `expeditionprofileflow.test.ts` 使用 `WIRE3_RELEASE`。同一张卡在此发布包上进入长环岛，用例等待的 `hero_expedit_window` 未出现。 |
| 79 | `itemicons.test.ts` 的 `dev54` 版本断言遇到同一份清单。后面的图标断言在这个输入上尚未执行。 |

### 预乘 Alpha 与 Label

`cdn.texturePma` 按逻辑路径合并在途请求。HTTP 状态和响应体在主线程异步读取。Worker 收到 Blob 才解码、绘制、读回和预乘，传回 RGBA 缓冲区。Worker 报告无 2D 上下文时，本页后续请求直接使用页面解码器。格式不支持时按请求回退。Worker 启动失败、发送异常、error 或 messageerror 时，在途调用能在主线程继续使用原 Blob。若子线程静默消失，单个任务超过 30 秒未应答会退回全部在途任务。计时从下载完成并派发后开始。页面解码也失败才向调用方抛错并移除对应的失败 Promise。正常位图按 `premultiplyAlpha: "none"` 解码，两个上下文调用同一个同步像素函数。缺少页面位图解码能力时使用以该 Blob 创建的 Image。

Node 隔离测试遍历 256 × 256 个通道值与 Alpha 的组合，RGB 对应 `round(channel × alpha / 255)`，Alpha 原样保留。测试还覆盖乱序并发、Worker 崩溃、静默退出与替换、上下文缺失、解码失败、404、重试和实际 CDN 缓存入口。另用安装包内 TypeScript 降至 ES5，再用随附 Terser 压缩业务模块，将生成的 Worker 文本放入独立 JS 上下文执行通过。真实 WebP 色彩转换、Canvas 读回及 GPU 混合须对照同一构建中的 Worker 和页面路径。

`mini/assets/scripts` 有 16 处直接 `addComponent(Label)`。按创建入口核对如下。

| 创建入口 | 文字来源与本轮处理 |
|---|---|
| `ui.buildLayout → addText`（原 Text 节点、Button 子节点）、`addInput`（输入和占位） | CSB 文字可由页面改写，包含 SHRINK、描边、密码框、空字符串。保留引擎默认 NONE。 |
| `moduleui.uiLabel`，以及调用它的 `uiButton`、`uiItem` | 通用入口支持换行、SHRINK，调用方可再加描边或改字，沿用默认缓存模式。 |
| `herocell.heroCellMaker`（阶数、等级两处）、`mainpage.buildVipNumber`（缺数字图集时）、`toast.toast` | 小号描边数字、VIP 回退和任意长度提示，分别保留现有方式。 |
| `loginpage.text`、`herodetail.label`、`skillpreview.label` | 登录状态、详情属性和预览文字的本地创建函数。 |
| `battlescene.text`、`battlemvp.text`、`battlefail.text`、`hookreward.text`、`quickwindow.text` | 战斗飘字、结果、奖励和快捷弹窗各有局部样式和寿命，保留默认。 |

间接创建普通文字的公共包装包括 `arenaLine`、`labelIn`、`practiseLabel`、`quantityLabel`、`festivalwidgets.note/centeredNote`、`payNote`、`socialstyle.textAt`、`guildwidgets.captionAt` 和 `profileText`，最终走统一的文字创建路径。`formText`、`dungeonText`、`towerText` 等还会修改已创建的 Label。RichText 有独立组件入口，涉及背包、英雄技能/成长、社交、矿洞、副本和商店。

| 待显示的内容 | 3.8.8 源码中的取舍 |
|---|---|
| 固定短标题 | NONE 与 BITMAP 都走整段 TTF/系统字体排版。BITMAP 额外尝试将整段图放进动态图集，可与适合的精灵合批。改字、大小和样式时仍需重新栅格化并处理图集。动态图集启用取决于 `!macro.CLEANUP_IMAGE_CACHE`，管理器默认最多 5 张 2048² 图，单图块上限 512。须实测实际入图与 draw call。 |
| 频繁变化、字符种类少的数字 | 固定字号、固定样式且无阴影时可试 CHAR，重复数字复用字形。引擎为 CHAR 共享一张 1024² 图集，满时 `warnID(12100)` 并返回空字形，场景切换时重置。同一场景隐藏窗口不会重置。字号、字体、颜色和描边宽/色参与键，变字号会继续占空间。CHAR 的排版器与 TTF 不同，SHRINK、字距和基线要逐项看。本轮没有通用数字启用 CHAR。 |
| 长文、富文本、描边或阴影 | 多样中文、混排、频繁换样式先用 NONE。CHAR 的系统/TTF 字形执行 `strokeText` 支持描边，每套描边样式单独占位，阴影在 CHAR 下禁用。BITMAP 保留整段绘制路径。RichText 的 `cacheMode` 默认 NONE，并传给内部每段 Label，混合字号、颜色、图片和换行须单独验收。 |

实现依据为引擎 `cocos/2d/components/{label,rich-text}.ts`、`assembler/label/{index,ttfUtils,letter-font,font-utils}.ts`、`utils/dynamic-atlas/atlas-manager.ts`（后两组路径相对于 `cocos/2d`）。待测候选包括余额/数量、结算倒计时、英雄卡等级。登录密码输入、公告长文、RichText 技能描述、飘字的描边/阴影需检查换行、对齐及半透明边缘。

### 资源统计与后续释放方案

默认关闭。用 `?assetStats=1` 重新导航，从登录前开始记数。到登录、主城、英雄列表、首战和返回主城后分别在控制台运行 `h5AssetStats()`。每次调用打印 TOTAL 和按当前清单 `files[logical].group` 汇总的行，并返回 `{total, byGroup}` 供比较。去掉参数重新加载即关闭。

| 列 | 统计口径 |
|---|---|
| `textures`、`pmaTextures`、`rgbaBytes` | 成功建成的 CDN 普通与 PMA Texture2D 实例总数，其中 PMA 是子集。每张按实际宽 × 高 × 4 估算一个 RGBA 层级。同一逻辑图同时被两种路径持有时计两张。CPU 侧图片、暂存区、mipmap、驱动、引擎内置图和 Label 图集均在估算范围外。 |
| `models`、`atlasJson` | 加载 Promise 已完成的 SkeletonData（按模型 JSON 所属组）与图集索引。模型的 WASM 解析结果需单独核对。失败、在途和同一缓存命中不会增加计数。 |
| `cachedFrames`、`atlasFramesCreated`、`reachableFrames` | 整图缓存帧数、逐次裁切成功创建的累计帧数、采样时弱引用仍可取得且 Cocos isValid 的帧数。可达数受 GC 时机影响。没有 WeakRef 的浏览器显示 null。诊断器仅保留弱引用，统计范围为 CDN 工厂创建的帧。布局自身的 clone、纯色帧和内部字体帧在范围外。 |

**分步释放设计，待下一轮实施**

1. **先核对持有关系。** `pages/pmaPages` 持有 Texture2D，普通页还涉及 `assetManager.loadRemote` 缓存的 ImageAsset，PMA 页持有自建像素 ImageAsset。`frames` 持有整图 SpriteFrame。每次 `atlasFrame` 读共享索引及底图，产生独立的帧。`models` 持有 SkeletonData、解析缓存和它的多张页面。Sprite/Skeleton 组件、英雄格子自己的帧 Map、技能预加载和 `Windows.define` 保存的隐藏窗口仍可能使用它们。先对照同一组页面往返的计数和内存快照，区分累计分配与可达数。
2. **只记录引用。** 在 CDN/Spine 缓存条目集中保存消费者数和在途 Promise，键包含发布版本/哈希、资源种类及 PMA 状态。窗口、战斗、预加载各有明确的持有者。帧和模型各持有其依赖页，跨 group 共享按实际依赖计数。新增 acquire/release 成对的记录，先记录潜在释放，观察计数下溢和未配对调用。节点隐藏继续持有，根节点销毁、模型替换、预览取消或预加载移交时才归还。
3. **在途和切页。** 加载前登记消费者。页面每次打开分配代次，完成时核对代次、节点有效性及缓存条目身份。旧页面只归还自己的引用。另一个页面仍等待同一资源时继续加载。最后一个消费者离开时可取消可中止的请求，其余等待落地后清理。拒绝时只移除同一 Promise、回滚已获得的依赖，下次正常重试。发布切换允许旧代持有到最后一帧。
4. **小范围释放。** 先对单个可重建弹窗试运行。所有持有者及在途计数归零，解绑组件，等最后一次绘制和延迟销毁完成，再清理该窗口的独立帧/模型、底图、最后的 ImageAsset。为手工依赖配对 `Asset.addRef/decRef`。对引擎缓存与自行 new 的对象分别核对析构责任。`Texture2D.destroy` 会清理纹理，`SkeletonData.destroy` 还会销毁共享动画及 WASM 缓存。对仍有引用的图调用强制 `assetManager.releaseAsset` 有误删风险。常驻 HUD、跨窗口公共图集和战斗中的 SkeletonData 先保留。
5. **灰度与回退。** 比较释放前后再次入场、快速切页、断网重试、WebGL1 首战及同屏多骨骼。观察黑图、丢字、反复解码、内存峰值和帧时间。出现异常时关闭驱逐开关，恢复缓存复用，必要时重建失败页面。经走查后再扩到更多窗口及预算/空闲回收。本轮代码只启用可选统计。冒险页面、冒险事件、矿洞弹窗会修改返回帧的九宫格 inset，释放设计继续保留它们的独立帧。

### 打包 H5 构建

下列命令把 H5 构建和新生成的 `dev54` CDN 资源复制到当前 worktree 的发布暂存目录，供服务端部署流程使用。

```sh
release_source="$work/release/dev54"
stage_root="$(mktemp -d "$PWD/tmp/h5-release.XXXXXX")"
test -s mini/build/web-mobile/index.html &&
  test -s "$release_source/manifest.web.json" &&
  mkdir -p "$stage_root/h5" "$stage_root/cdn" &&
  rsync -a mini/build/web-mobile/ "$stage_root/h5/" &&
  rsync -a "$release_source/" "$stage_root/cdn/" &&
  tar -czf "$stage_root.tar.gz" -C "$stage_root" h5 cdn
```

发布时按服务端仓库的 `deploy/README.md` 上传 `h5/` 和 `cdn/`，从后台「客户端资源」登记并发布 H5 清单。资源清单地址需指向该版本的 `manifest.web.json`，`cdn_base` 需指向同一版本的哈希文件根目录，`ws_url` 使用目标环境的网关。发布后在目标环境验证页面与清单，确认配置中的版本和清单内容一致。

```sh
curl --fail --silent --show-error "$preview_origin/" -o /dev/null
curl --fail --silent --show-error "$preview_origin/loginapi/client/config?platform=h5&ver=0.1"
# manifest_url 取上一步配置返回的 release.manifest_url
curl --fail --silent --show-error "$manifest_url" -o "$stage_root/verified-manifest.json"
```

使用隔离试玩环境验收。根据任务分配端口配置网关、登录和预览服务，SQLite 放在该服务端 worktree 的 `tmp/`。测量使用新建测试角色。

## Web Mobile 插屏与发布缓存

**插屏。** 两份已有产物的 `src/settings.json → splashScreen.totalTime` 均为 2000 ms。安装包 `app.asar/builtin/builder/package.json` 的项目配置项为 `splash-setting`，默认 2000 ms。当前项目的 `mini/settings/v2/packages/builder.json` 只有版本字段。面板 `static/contributions/splash-setting.html` 的最小输入值为 500 ms。可在「项目设置 → 插屏设置」配置最短时长、Logo 与背景。引擎 `cocos/game/splash-screen.ts` 从 `SettingsCategory.SPLASH_SCREEN` 读取配置（缺时长字段时运行时回落为 3000 ms）。H5 的 `game._updateCallback` 在插屏完成前逐帧累计 dt，之后才调用 `director.loadScene`。2000 ms 是配置的播放时长，墙钟时间还受帧调度影响。[Creator 3.8 项目设置](https://docs.cocos.com/creator/3.8/manual/zh/editor/project/)

**命令行和许可。** 3.8.8 实际构建任务有布尔字段 `useSplashScreen`（旧日志为 true），构建面板也绑定此键。CLI 可通过面板导出的 `configPath` 载入任务。在有相应项目权限时，关闭对应 `useSplashScreen=false`，缩短则使用已保存的项目 `splash-setting.totalTime` 并启用该设置。未找到受支持的独立顶层 CLI `totalTime` 参数。手册的 `replaceSplashScreen` 描述的是替换。引擎内部接受零时长。编辑器另有自定义/移除插屏激活流程，校验失败提示会回到默认插屏。随安装包的 `License/License_and_terms_en.rtf` §1.9 对替换 Logo 有提交项目信息的条件，手册也注明地区差异。本项目自定义、缩短或移除的授权状态及 CLI 生效结果均未核实，本轮沿用现有插屏。[命令行发布](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/publish-in-command-line.html) · [构建面板说明](https://docs.cocos.com/creator/3.8/manual/en/editor/publish/build-options.html)

**MD5。** 顶层构建参数为 `md5Cache`，例如 `--build 'platform=web-mobile;debug=false;md5Cache=true'`。3.8.8 Builder 声明为 boolean，默认 false。两份旧日志中均为 false，`md5CacheOptions.handleTemplateMd5Link=true` 用于处理模板引用。当前完整产物的实际入口链为 `index.html → src/{polyfills,system}.bundle.js + src/import-map.json + index.js → application.js`，import map 的 `cc` 指向 `cocos-js/cc.js`，Application 再读 `src/settings.json`。启用后构建器为参与处理的文件加内容后缀并改写引用。发布要使用同一次构建的 HTML、映射和所有 JS/WASM/资源。入口 HTML 由固定导航 URL 获得，映射本身是否改名、映射内容是否指向新版，应以新产物逐条引用和 HTTP 200 核实。本轮尚无开启 md5Cache 的构建。[Creator 3.8 MD5 缓存](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/build-options.html)

PMA Worker 来自业务 JS 中的源码和运行时 Blob URL，每页实例化，没有需要由 import map 或 Caddy 重新命名的独立 Worker 文件。策略允许 `worker-src blob:` 时可走 Worker。也应验证现有 CSP 限制下的页面回退。游戏 CDN 的 `/f/<前两位>/<hash>.<ext>` 已由发布清单寻址，与 Creator 的 md5Cache 分别管理。

**给部署仓库的 Caddy 建议**

| 匹配到的响应 | 建议的响应头与验收 |
|---|---|
| 导航 `/`、`index.html`、仍用固定文件名的 import map / settings / 引导 JS、`manifest.web.json` | `Cache-Control: no-cache` 并保留 ETag 或 Last-Modified，使返回用户能重验证。未带版本的 CSS、业务 JS 也按此处理。 |
| 明确为内容寻址且成功返回的构建文件和发布 `/f/<前两位>/<hash>.<ext>` | `Cache-Control: public, max-age=31536000, immutable`。根据新产物中的命名设匹配器。固定名映射和 404 不能套用该规则。先上传新哈希文件再切入口，保留旧哈希供打开中的页面使用。 |
| `/loginapi/client/config` 及登录相关响应 | `Cache-Control: no-store`。当前客户端对配置使用 no-store，对清单使用 no-cache。 |
| 可压缩文本、JSON、JS 和 WASM | 启用合适的 gzip/zstd 协商，核对 Content-Encoding、Vary: Accept-Encoding，以及 WASM 的 Content-Type: application/wasm。跨域 CDN 若需暴露资源计时，给测量页来源配置 Timing-Allow-Origin，并核对加载本身需要的 CORS。 |

配置 Caddy 的 `header` 时，用请求匹配器选中哈希路径，再用响应匹配器限定成功状态。在预发对导航、映射、哈希资源分别查响应头和条件请求，再从同一标签页热启及跨一次发版重载，核对是否命中新清单和完整模块链。[Caddy header 指令](https://caddyserver.com/docs/caddyfile/directives/header)

## 第二轮清单预取

3.8.8 的 `cocos/game/game.ts` 在项目初始化阶段调用 `_loadProjectBundles()`，随后初始化插屏。`r2-full` 和 `r2-trim` 两份快照的 `assets.preloadBundles` 都包含 `main`。业务包求值时，`h5login.ts` 顶层即通过 `prefetchStartupRelease()` 发出配置 GET，取得服务器指定的地址后再发清单 GET。场景启动事件仍负责创建登录页或进入技能预览。把请求写进 HTML 可以再提前到引擎下载之前，但模板需要跨 SystemJS 传递请求状态，并和业务代码同步处理版本、配置地址和错误。这里使用业务入口，与正式流程共用 `fetchRelease`。

| 情况 | 请求与界面行为 |
|---|---|
| 正常打开、技能预览、`?fresh=1` | 首次 `loadRelease` 接手同一个 Promise，包括仍在下载的 config 或 manifest。成功启动各发一次 GET。两个请求均省略 Referer，Cookie 沿用浏览器的同源默认。配置 URL 只带 `platform=h5&ver=0.1`。页面查询参数和本地账号不会被拼进请求。技能预览继续跳过登录，`fresh=1` 继续跳过已存会话。 |
| 失败并点击重试 | 预取立即注册 rejection 处理。场景就绪后，同一次失败进入原有 `retryStartup` 提示。每次有效点击重试从新 config 开始，连续点击由原有 busy 检查合并。预取阶段没有 UI 和自动重试。 |
| 页面长时间挂起、后续刷新 | 首次启动须在发出 config 后 30 秒内接手。到期时丢弃结果并取消仍在途的请求，重新读服务器。接手后由原有 HTTP 时限控制（config 10 秒，manifest 20 秒，含读取响应体）。普通 `loadRelease()` 始终重新获取 config 和 manifest。若两个读取乱序完成，最后生效的是较晚发起且通过校验的版本。 |

HTTP 使用原来的 config `no-store` 与 manifest `no-cache`。配置字段、网关、清单结构和版本仍经过同一套校验，成功后才发布 CDN 地址、清单、公告、强更标志及网关。预取需要 HTTP(S) 页面地址、fetch 和 AbortController，离线单元测试可直接导入模块。

**模拟时序。** Node 测试以业务模块求值为零点，设场景在 2000 ms 就绪，config 固定 200 ms。在虚拟时钟上执行真实的两步加载函数，分别让清单传输早于和晚于场景就绪。

| 假设的清单耗时 | 从场景就绪后才开始，两者均就绪 | 从模块求值开始，两者均就绪 | 理论重叠 |
|---|---:|---:|---:|
| 600 ms | 2800 ms | 2000 ms | 800 ms |
| 2400 ms | 4600 ms | 2600 ms | 2000 ms |

这组数只描述可重叠的等待时间。实际网络竞争、JSON 解析占用主线程和后续登录页绘制都需要浏览器测量。

## 测量首屏与首战

保持游戏标签页在前台，打开 DevTools 的 Performance 面板。首次点击登录和恢复会话应分别采样。`?fresh=1` 可跳过已保存的会话。每组记录构建提交、资源版本、设备、视口和网络条件。冷缓存组在 DevTools 禁用缓存并重新打开页面，热缓存组恢复缓存后先加载一次。首战用未挑战的测试角色走「闯关 → 挑战 BOSS → 布阵 → 开战」。

| User Timing 测量项 | 起点 | 终点 |
|---|---|---|
| `2dround:navigation-to-login` | 浏览器导航起点 | 登录页绑定按钮后的下一次可绘制机会 |
| `2dround:navigation-to-city` | 浏览器导航起点 | 登录页隐藏且主城界面就绪后的下一次可绘制机会 |
| `2dround:login-to-city` | 发起登录或恢复会话 | 同上 |
| `2dround:first-battle-load` | 布阵保存成功后，发送首个成功进入战斗场景的主线 `13003` 之前 | 战场、初始站位显示后的下一次可绘制机会 |

终点通过连续两次 `requestAnimationFrame` 近似首帧可见。注册请求耗时、玩家选英雄的时间、布阵保存耗时和战斗结算时间各在上述测量窗口之外。每次页面加载最多记录一次每类测量，未进入可见战场的请求不写首战测量。该记录留在当前页面的 Performance 时间线。

```js
console.table(performance.getEntriesByType("measure")
  .filter(entry => entry.name.startsWith("2dround:"))
  .map(entry => ({ name: entry.name, ms: Math.round(entry.duration) })));
```

冷、热缓存各跑至少 5 次，记录中位数和最慢样本。需要定位原因时，在 Network 录制中对照对应测量窗口内的请求数量、实际传输字节数和耗时，同时记录失败的资源请求。

### 已测的引擎裁剪对照

以下由项目方在同一份业务代码上测得，比较完整和裁剪引擎。两版均使用原来的场景后清单加载流程。

| 条件 | 完整引擎 | 裁剪引擎 | 观察差值 |
|---|---:|---:|---:|
| 本机直连 | 约 2.30 s | 约 2.30 s | 未观察到差别 |
| 9 Mbps / 60 ms / CPU ×4，冷缓存 5 次中位数 | 9.97 s | 8.72 s | 1.25 s |
| 1.6 Mbps / 150 ms / CPU ×4，冷缓存 | 30.54 s | 26.72 s | 3.82 s |

两组弱网测试传输了未压缩的 2.06 MB 清单，线上 Caddy 的 gzip 响应体约 321 KB，因此弱网绝对耗时偏大。此前固定顺序的单次结果已作废。约 7 s 的空档在复测中没有再出现。第二轮提前下载清单的浏览器收益待测。

### A/B 启动采样

第二轮 A 用场景后下载的业务版本，B 用提前下载的业务版本。两边使用同一裁剪引擎、发布资源、插屏、缓存策略和设备。**要代表线上，两份服务必须都对清单启用 gzip。** 用下例从各自 config 得到实际清单地址，检查两次 GET 都返回 `Content-Encoding: gzip`。在采样的 resources 中再核对 `encoded`（压缩体）和 `decoded`（解压体）。示例使用已部署的测试入口，仅测登录首屏。

```sh
mkdir -p tmp
a='http://localhost:8101/?fresh=1'
b='http://localhost:8102/?fresh=1'
for page in "$a" "$b"; do
  manifest_url=$(node --input-type=module -e '
    const page = process.argv[1];
    const res = await fetch(new URL("/loginapi/client/config?platform=h5&ver=0.1", page));
    if (!res.ok) throw new Error("config HTTP " + res.status);
    console.log(new URL((await res.json()).release.manifest_url, page).href);' "$page") || break
  curl -fsSL -H 'Accept-Encoding: gzip' -D - -o /dev/null "$manifest_url"
done
node tools/h5-startup.mjs "$a" "$b" --gpu metal --runs 5 --cache both --timeout 90 \
  --kbps 9000 --latency 60 --cpu 4 > tmp/prefetch-9m.json
node tools/h5-startup.mjs "$a" "$b" --gpu metal --runs 5 --cache both --timeout 90 \
  --kbps 1600 --latency 150 --cpu 4 > tmp/prefetch-1m6.json
```

脚本使用 Node 22 和 `CHROME` 指定的可执行文件（默认路径同 `tools/shot.mjs`），启动专用 headless Chrome，使用私有 CDP 管道、720×1280、DPR 1。macOS 默认 `--gpu metal`，其他平台默认 `swiftshader`。`--latency` 是发出请求到收到响应头的最低延迟（毫秒），`--kbps` 是上下行各自的十进制 kbit/s 上限（0 表示不限速），`--cpu` 是页面 CPU 减速倍率（1 表示原速）。默认条件为 0 ms、不限速、CPU ×1。限速在每次导航前设置，预热与正式样本条件相同。[CDP 网络参数](https://github.com/ChromeDevTools/devtools-protocol/blob/master/pdl/domains/Network.pdl) · [CDP CPU 参数](https://github.com/ChromeDevTools/devtools-protocol/blob/master/pdl/domains/Emulation.pdl)

每种缓存下 A、B 各 N 次，成对交替 AB / BA。cold 为全新配置目录、禁用 HTTP 缓存。warm 在独立新目录启用缓存，先访问相同 URL 到终点，再开新文档采样，预热不计入 N。两组均绕过 Service Worker。系统文件缓存、DNS、代理/CDN 和服务端缓存需要另外控制。

`--cache cold|warm|both` 选择组，`--until` 指定页面**自己会产生**的 `2dround:*` measure。脚本不会操作账号。主城/首战仍需能到达该终点的流程。标准错误显示每次及分组中位数/最慢值。标准输出 JSON 包含逐次 measures、navigation、截至终点已经完成的资源起止时间、网络阶段、传输/编码/解码字节，以及各组的 `n/median/max`。同一 URL 在同次导航重复时，`resourceMsByURL` 取该次最慢请求，原始记录保留各次。资源并发时 duration 不可直接相加解释墙钟时间。跨域未开放计时或命中本地缓存时，部分字节/时间字段为零。超时或错误样本保留并使脚本非零退出，比较前先核对每组有效 n 和失败记录。

JSON 的 `conditions` 记录所选 GPU、latencyMs、kbps、cpuSlowdown，每个成功样本的 `gpuRenderer` 记录 Chrome 报告的渲染器（取不到时为 null）。比较前核对两边的实际渲染器。模拟 CDP 已验证 GPU 启动参数、导航前的网络/CPU 条件、两种缓存的 A/B 顺序及结果记录。

### 定位慢样本

若新测量出现慢样本，用同一次导航的 Performance 主线程、Network 瀑布及 User Timing 对齐额外耗时的两端。

| 候选阶段 | 建议取证 |
|---|---|
| HTML、polyfills、SystemJS、import map、引擎下载与解析 | 对齐导航 TTFB、各文件的 responseEnd、`System.import('cc')` 完成和 `game.init` 入口。在 Performance 看 Compile/Evaluate Script、长任务、GC 与真正空闲的主线程。分别对照冷、热组和慢样本。 |
| Base / Infrastructure | `game.ts` 先初始化系统和读取 settings，后初始化屏幕、图形设备及交换链。在诊断用 Application 模板注册各阶段 pre/post 事件或代理打点，并标出实际 WebGL 后端。Spine 和完整引擎中的 Bullet 可在 post-infrastructure delegate 等待模块初始化。对照 WASM/asm.js 请求、编译实例化区间和 delegate 完成时间。 |
| Subsystem / Project | `effectSettings.init`、脚本包导入、内置资产加载、项目 bundles、管线设置、预载和内置材质编译依次有等待点。把 `effect.bin`、internal JSON、main 包、Shader 编译及帧时间分别与阶段边界比对。可在本地诊断模板/DevTools logpoint 标记这些边界，保持测量包设置一致。 |
| 插屏与启动场景 | 标记 game-inited、run、插屏首/末次 update、`director.loadScene` 与 `EVENT_AFTER_SCENE_LAUNCH`。核对焦点、页面可见性、rAF 是否间断及实际帧累计 dt。两边现有设置同为 2000 ms。 |
| 业务首屏 | 在 A/B 瀑布中找业务包执行、config、manifest 及首张登录背景。B 的 config 应在场景就绪前开始，场景按需等待该次 manifest。确认成功导航的两个 GET 各一次，核对响应结束、JSON 解析、背景/Logo/CSB、按钮绑定和终点的两次 rAF。单独标出失败或重试的样本。 |

### 构建后的浏览器核对

- 同设备用完整和裁剪包跑登录、注册/密码框、输入法收起、主城和恢复连接。核对插屏、相机、首次可见帧、触摸和布局。用实际 WebGL1 与 WebGL2 各跑一次，记录 `director.root.device.gfxAPI`。
- 在背包、英雄技能说明和物品详情核对 ScrollView、Mask、RichText 描边及拖动/滚轮。在商店拖动 Slider 和召唤弹窗按 Escape。看半透明遮挡、文字基线、换行、九宫格拉伸，以及冒险/矿洞两张同源图同时出现时的边框。
- 在有已存会话的浏览器用 `?fresh=1` 打开登录页，再单独打开技能预览。核对公告、资源版本及网关。用 DevTools 临时阻止 config 或 manifest，等场景显示失败后解除阻止并点一次重试，核对新请求、提示和恢复。
- 用相同的索隆技能、透明边缘、screen/multiply 插槽和普通 Spine 各取同一动画姿势，对比完整包、修订包的 Worker 路径及强制页面回退。可在专用测试页用 DevTools 本地覆盖文档响应头 `Content-Security-Policy: worker-src 'none'`，重载后走页面回退。在独立诊断页取两路同一 WebP 的 RGBA 逐字节比较，再看最终混合。在 Network 核对单次 404 与显式重试。核对首战结算、界面 tween 及用户手势后的点击声/主城音乐。
- 带统计参数重复「主城 → 英雄 → 技能/战斗 → 返回」，保留每组快照供下轮确定首批可释放对象。关闭统计后再跑冷/热启动 A/B。开启 md5Cache 的包需另核对首次加载、热启动、跨发版和回滚后的资源请求。

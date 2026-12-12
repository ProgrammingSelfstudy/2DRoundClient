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

将 `COCOS_JS_DIR` 指向一份 Creator 3.8.8 的 `web-mobile/cocos-js`，再设置以下环境变量运行 Web 测试。夹具用原版资源解析布局，通过 Cocos 命中测试触发点击，并以真实协议字段编解码回包。测试依赖本地文件。

```sh
test_release="$work/release/dev54"
export COCOS_TYPESCRIPT="$creator_app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js"
export ARENA_RELEASE="$test_release" BACKPACK_RELEASE="$test_release" DUNGEON_RELEASE="$test_release" GUILD_RELEASE="$test_release"
export HERO_GROWTH_RELEASE="$test_release" MAIL_WELFARE_RELEASE="$test_release" SHOP_RELEASE="$test_release" SOCIAL_RELEASE="$test_release"
export POLISH_RELEASE="$test_release" GROWTH_ACTIVITY_RELEASE="$test_release"
export PAY_RELEASE="$test_release" POLISH_RELEASE="$test_release"
(cd web && CAPTURES="$capture_root" ASSETS="$asset_root" npm test)
```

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

### 生成登录启动清单并发布两个摘要

最后一个资源叠加包作为输入。以下命令校验全量内容，在新的目录写入完整资源、海底监狱三张原画和登录面板实际使用的切片。登录背景与徽标复用原始资源，完整清单保留游戏内使用的原图集。需要 Pillow。

```sh
version=h5-hardening-fa69fe1
python3 -B pipeline/prepare_h5_release.py "$base" "mini/build/cdn-h5-hardening" --version "$version"
```

正式本地产物为 `mini/build/web-mobile/` 和 `mini/build/cdn-h5-hardening/`。前者由 Creator 构建，后者由上面的命令生成。将整个 CDN 输出目录上传至该版本的 CDN 路径。发布界面填写完整清单 `manifest.web.json` 及其 `manifest_hash`、启动清单 `manifest.boot.json` 及其 `boot_manifest_hash`，然后发布。两个摘要使用脚本最后一行输出的 SHA-256。客户端验证原始字节。HTTPS 和本机回环优先使用 Web Crypto，旧的局域网 HTTP 预览使用相同的 SHA-256 校验。已发布的旧包可以继续只使用完整清单；启用双清单时必须配置两个摘要。

「记住密码」默认关闭。玩家可在登录页主动启用，密码用不可导出的 Web Crypto 密钥加密后存入此浏览器的 IndexedDB。关闭选项会清除该浏览器保存的记录。在局域网明文 HTTP 页面上，正常登录可用，同源密码保存功能不可用。

本地技能调优需要使用回环地址并显式启用写入，例如 `python3 mini/serve.py 127.0.0.1 8767 "$login_base" "$cdn_dir" --enable-tuning`。从启动终端复制一次性运行密钥，在点击保存时输入。普通预览和局域网访问均可沿用原有启动命令。

Web Mobile 项目插屏目标为 500 毫秒。Creator 3.8.8 会读取项目设置中的插屏登记状态；未完成官方登记的构建可能继续输出默认的 2000 毫秒。构建后查看 `mini/build/web-mobile/src/settings.json` 的 `splashScreen.totalTime`，性能验收以产物为准。[Creator 项目设置](https://docs.cocos.com/creator/3.8/manual/zh/editor/project/#插屏设置)

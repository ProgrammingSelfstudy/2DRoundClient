# 路径规范

代码进 git，图片和产物不进 git。三个目录并列放在 `~/Documents/code/` 下。

```
2DRoundServer/     服务器和后台
2DRoundClient/     客户端代码（本仓库）
  mini/            小游戏和网页（Cocos Creator + TypeScript）
  web/             TS 网页开发页（连服务器、协议对拍）
  app/             App（Axmol + Lua）。暂缓，目前不存在
  shared/core/     C++ 核心。规划中，目前不存在；网页端不需要（战斗表现的计算放在 mini/assets/scripts/skillplan.ts，纯 TS），原生包才可能用到
  shared/protogen/ 协议代码生成器
  pipeline/        资源处理脚本；dashboard/ 是进度页和预览页的源文件
  docs/            本文档；docs/reports/ 是各步骤的汇总报告
2DRoundAssets/     图片和产物，不进 git
  source/          原始输入，只读：decrypted-images.zip、restored-source（都是指向原位置的链接，不复制）
  work/            临时文件（抽样、编码中间件），可随时删除
  reports/         体检、引用、分包的数据文件；进度页由这里提供服务
  build/<版本>/    每次构建的产物，一个版本一个目录
  archive/         迁出发布包的资源实体、原版清单和迁移索引
```

## 构建产物和 CDN

```
build/<版本>/
  manifest.<平台>.json              逻辑路径 -> hash、大小、所属分组、原版路径
  f/<hash 前 2 位>/<hash>.<后缀>      文件本体，按内容 hash 命名，永不改动，可长期缓存
CDN：{cdn_base}/<平台>/<版本>/manifest.<平台>.json
     {cdn_base}/f/<前2位>/<hash>.<后缀>
```

服务器后台的 `client_release.manifest_url` 指向清单；发布和回滚只是切换清单，文件本身不动。

H5 图片使用从 APK 和热更新包中恢复的素材。发布清单的 `src` 记录原路径，可用恢复索引核对。缺项先登记，找到原素材后再打包。

选服使用恢复的 `login/server_panel_view.csb`、`login/server_list_item.csb`、`login/server_cell.csb` 和 `resource/login/login2.plist`。三个布局由 `pipeline/build_release.py` 的 `boot` 分组导出。

海底监狱使用恢复的 `startower/star_tower_window.csb`、`startower/star_tower_item.csb`、`resource/startower/startower.plist` 和 `resource/bigbg/bigbg_36.jpg`。运行 `pipeline/build_star_tower_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT`，再用 `pipeline/apply_release_overlay.py BASE_RELEASE FRAGMENT TABLES OUTPUT` 生成新版本。`TABLES` 可以是空目录。任意等级的角色都可用 `?module=tower` 直接进入海底监狱。

英雄升星、选材、进阶和返还界面也走资源叠加；原版来源、打包命令和缺项见 [H5 英雄升星与进阶](HERO_GROWTH_UI.md)。

## 低星展示素材归档（dev53 → dev54，2026-11-11）

dev54 从 dev53 的 H5 发布清单迁出 339 条逻辑路径，范围是初始 1–4 星英雄的 98 组 `show`、`run` 动作和 37 个专用技能图标。归档保存 266 个独占内容文件，共 7,231,626 字节。9 个共用哈希仍由 dev54 中的其他逻辑路径引用。战斗动作、头像、技能特效和玩法表继续由 dev54 提供。

归档位于 `2DRoundAssets/archive/dev53-low-star/`。

| 归档项 | 用途 |
|---|---|
| `f/<哈希前两位>/<哈希>.<后缀>` | 迁出的内容文件，沿用原发布包的哈希路径 |
| `migration.json` | 每条路径的原素材名、哈希、字节数和存放位置，另列 9 个留在 dev54 的共用哈希 |
| `manifest.dev53.web.json` | dev53 的完整原始清单，用于核对及恢复 |

`2DRoundAssets/build/dev53` 保留完整的历史版本作为回滚源。归档及 dev54 采用同卷硬链接，实体内容仍遵循按哈希命名的不可变规则。当前本机 H5 由 `build/dev54` 提供资源。已有打开页面可刷新来加载 dev54。低星图鉴详情使用现有待机回退，归档的 37 个技能图标不再随 dev54 提供。

恢复整个版本时，将本机 H5 发布记录切回 dev53，并以 `build/dev53` 为 `mini/serve.py` 的 CDN 根目录。确认 `/loginapi/client/config?platform=h5&ver=0.1` 与 `/cdn/manifest.web.json` 均返回 dev53。若需重建原始资源目录，可把 dev54 和归档的 `f/` 按哈希路径合并，再用 `manifest.dev53.web.json` 恢复原始清单。单组 Spine 动作恢复时，以原清单和图集为准一并恢复骨骼、图集及各页贴图。

后续延用本次归档范围构建 H5 时，可用 `migration.json` 的 `removed_paths` 在生成和打包前排除相应路径。按保留路径反查内容哈希和图集页，以保留共用文件。dev54 校验了全部 7,177 个文件的哈希、长度及 2,275 个保留图集的依赖。 临时 H5 实测五星索隆技能预览移动和回位，并观察到主线敌人的待机与受击动画。

## 代码里用的逻辑路径

| 类型 | 逻辑路径 | 对应原版 |
|---|---|---|
| 登录和首包 | `boot/...` | `resource/login/` |
| 通用界面图集 | `ui/common/...` | `resource/common/` |
| 界面模块 | `ui/<模块>/<名>.webp` | `resource/<模块>/` |
| 图标 | `icons/<类别>/<编号>.webp`（item、skill、head、headcircle、function、partner） | `resource/item/` 等 |
| 背景 | `bg/<名>.webp` | `resource/bigbg/` |
| 英雄 Spine | `spine/hero/<模型>/<动作>.<后缀>` | `v9o8…/H…/` |
| 特效和怪物 Spine | `spine/fx/<模型>/<动作>.<后缀>` | `v9o8…/E…/` |

原版目录名 `v9o8qm1Y40cbOAlh6LDp0kMDi5CzXlsO` 在新客户端里不保留。清单的 `src` 字段记着原路径，方便对照抓包。

## 常用命令

```
ASSETS=~/Documents/code/2DRoundAssets
SRC=$ASSETS/source/restored-source
python3 -I pipeline/audit.py $ASSETS/source/decrypted-images.zip $ASSETS/reports
python3 -I pipeline/resmap.py $SRC $ASSETS/reports/audit.json $ASSETS/reports
python3 -I pipeline/refs.py $SRC $ASSETS/reports
python3 -I pipeline/csb.py $SRC $ASSETS/reports
python3 -I pipeline/dedupe.py $ASSETS/reports
python3 -I pipeline/bundles.py $SRC $ASSETS/reports
python3 -I pipeline/status.py $ASSETS/reports
sh pipeline/sync_docs.sh        # 把 reports 下的 .md 汇总同步到 docs/reports
```

进度页：`python3 -m http.server 8765 --bind 127.0.0.1 --directory $ASSETS/reports`，打开 http://127.0.0.1:8765/index.html 。

## mini 的代码分层（`mini/assets/scripts/`）

从下往上，上层只用下层：

| 层 | 文件 | 管什么 |
|---|---|---|
| 协议 | `shared/`（由 `web/src` 生成，改 `web/src` 后跑 `python3 shared/sync_ts.py`） | 连接、编解码、签名、请求和推送 |
| 资源 | `cdn.ts`、`spine.ts`、`ui.ts`（按布局建界面）、`widgets.ts`（公共控件，现在是拖动滚动） | 发布包里的文件怎么变成节点 |
| 应用 | `app.ts`、`windows.ts`（窗口管理）、`store.ts`（玩家数据）、`design.ts`（设计尺寸和写死的关卡常量） | 页面共用的东西 |
| 画面 | `*page.ts`、`*window.ts`、`battlescene.ts` 等 `build…()` | 只管画和回调，不发协议 |
| 功能 | `heroes.ts`、`campaign.ts`、`formation.ts`，由 `game.ts` 组装 | 定义自己的窗口、发自己的协议、订阅数据 |
| 启动 | `boot.ts` | 适配屏幕、取资源版本、登录，然后交给 `game.ts` |

加一个新系统：写画面的 `build…()`，再写一个功能文件，在里面用 `windows.define(层, 构建, 关闭)` 登记窗口（第一次打开时才创建），要的数据从 `store` 读并用 `store.follow(主题, 重画)` 跟着变，最后在 `game.ts` 里接上入口。`boot.ts` 不用动。

窗口的层（下到上）：`scene` 主城、`page` 底部页签的页、`full` 全屏窗口（切页签时关掉）、`battle` 战斗、`bar` 顶栏和页签、`popup` 弹窗、`tip` 提示。

调试开关（`?bagdemo=1` 等）都在 `devtools.ts`。

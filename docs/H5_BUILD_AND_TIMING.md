# H5 构建、发布与耗时测量

## 构建 web-mobile

使用 Cocos Creator 3.8.8 和 Node.js 22。新 worktree 首次用 Creator 打开 `mini`，等编辑器生成 `mini/temp/tsconfig.cocos.json` 与引擎声明。从客户端仓库根目录执行以下命令。并行 worktree 用 `CAPTURES` 指向自己的服务端仓库抓包夹具，用 `ASSETS` 指向已有的只读资源目录。

```sh
creator_app=/Applications/Cocos/Creator/3.8.8/CocosCreator.app
asset_root=/Users/test0/Documents/code/2DRoundAssets
capture_root="$(cd ../server/testdata/captures && pwd)"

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

从已验证、与当前客户端匹配的资源版本读取 `manifest.web.json` 和哈希文件。下列命令把 H5 构建与 CDN 资源复制到当前 worktree 的发布暂存目录，供服务端部署流程使用。执行前设置 `asset_release` 为要发布的资源版本。

```sh
release_source="$asset_root/build/$asset_release"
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

# H5 item icon audit (dev54)

The server's `internal/game/data/items.json` and `item_names.json`, the H5 pack's `tables/items.json`, and the restored `item_data*.lua` export contain the same 4,466 base IDs. The ordinary and holy equipment tables define no additional IDs. H5 names and types agree with the server, and H5 icon numbers match the Lua export. This audit uses the **icon field**, not the base ID, to look up `icons/item/<icon>.webp` in `2DRoundAssets/build/dev54-h5`. The original loose filename is `resource/item/<icon>.png`.

| Scope | Before | Recovered | Still missing |
| --- | ---: | ---: | ---: |
| Named item base IDs | 96 | 5 | 91 |
| Distinct nonzero icon numbers | 90 | 5 | 85 |
| Unnamed rows with `icon = 0` (no art expected) | 136 | 0 | 136 |

The initial count of 91 distinct unresolved icon numbers includes `0`. Counting base IDs instead gives 232 unrendered rows before and 227 after, including the unnamed rows.

`BackPackItem.setBaseData` and `setData` use `PathTool.getItemRes(config.icon)` in the restored Lua. It looks for the loose PNG, not an atlas or a hero portrait. If absent, `PathTool.checkRes` can request it from the original CDN and returns the common missing image. H5 continues to leave the original empty slot frame when the icon has no manifest entry.

I checked the local original `build/dev54`, the historical and archived pack manifests (including the packaged dev55), the restored source and named resource indexes, unpacked plists, Spine atlases and CSB texture references, and the original APK, its extracted `assets/HASH` tree and `decrypted-images.zip`. I checked the APK filename hashes for the exact item paths and variants in alternate item, head, hero, skin and feature folders. No live upstream CDN availability was verified.

## Recovered

For `HOME_PET_PHOTO` (type 34), `HomePetCollectionPhotoItem.setData` in `homepet/view/home_pet_collection_panel.lua` passes `config.icon` to `PathTool.getPlistImgForDownLoad("homepet_item", icon, true)`. Despite the helper's name, that resolves the same item's loose `resource/homepet_item/<icon>.jpg`, not a frame. The H5 exporter uses this original photo when the standard item PNG is absent and the icon number belongs only to photo items. It fits the verified original image into a 105 × 105 slot with transparent margins and publishes it under the existing H5 item icon name, so bag, shop and reward lookups need no runtime change. The full-size original is unmodified.

The physical source column is relative to `2DRoundAssets/source/restored-source/outputs/apk-extracted/assets/HASH/`. The exact decoded image is stored under the same hash stem in `source/decrypted-images.zip`.

| Base ID | Name | Expected H5 filename | Original Lua path | APK source |
| ---: | --- | --- | --- | --- |
| 100401 | 橱窗 | `100401.webp` | `resource/homepet_item/100401.jpg` | `E/E81AE512428792E3.jpg` |
| 100402 | 秋景 | `100402.webp` | `resource/homepet_item/100402.jpg` | `9/9777B743E0A4555E.jpg` |
| 100403 | 街道 | `100403.webp` | `resource/homepet_item/100403.jpg` | `5/51B03B7965FBCD88.jpg` |
| 100404 | 沙漠 | `100404.webp` | `resource/homepet_item/100404.jpg` | `C/C1A0B2ED2B90147C.jpg` |
| 100405 | 洞穴 | `100405.webp` | `resource/homepet_item/100405.jpg` | `2/20887AAAECA88483.jpg` |

## Still missing

- **Absent:** No matching original loose item file or referenced atlas frame was found, and there is no verified alternate item-art lookup. The original table explicitly shares `59915`, `59925`, and `59985` with the two higher levels of their respective items; those shared files are also absent.
- **Title only:** `52127` unlocks title `92127`. `role_title_panel.lua` loads `resource/honor/txt_cn_honor_137.png` for the unlocked title, not for this inventory item's icon. The item image itself is absent.
- **Text only:** The item PNG is absent. `HomePetCollectionLetterItem.setData` displays `config.use_desc` as diary text, with no per-diary image lookup.

| Base ID | Name | Expected H5 filename | Reason |
| ---: | --- | --- | --- |
| 11020 | 新星信物·战 | `11020.webp` | Absent |
| 11021 | 新星信物·法 | `11021.webp` | Absent |
| 11022 | 新星信物·坦 | `11022.webp` | Absent |
| 11023 | 新星信物·辅 | `11023.webp` | Absent |
| 11024 | 草帽信物·战 | `11024.webp` | Absent |
| 11025 | 草帽信物·法 | `11025.webp` | Absent |
| 11026 | 草帽信物·坦 | `11026.webp` | Absent |
| 11027 | 草帽信物·辅 | `11027.webp` | Absent |
| 11028 | 强者信物·战 | `11028.webp` | Absent |
| 11029 | 强者信物·法 | `11029.webp` | Absent |
| 11030 | 强者信物·坦 | `11030.webp` | Absent |
| 11031 | 强者信物·辅 | `11031.webp` | Absent |
| 11101 | 自由原石 | `11101.webp` | Absent |
| 11102 | 欢乐原石 | `11102.webp` | Absent |
| 11103 | 梦想原石 | `11103.webp` | Absent |
| 19000 | 冰冻果实碎片 | `19000.webp` | Absent |
| 26915 | 猫蝮蛇碎片 | `26915.webp` | Absent |
| 37016 | 告白情书 | `37016.webp` | Absent |
| 52127 | 库赞 | `52127.webp` | Title only |
| 59201 | 三角形宝石 | `59201.webp` | Absent |
| 59202 | 四方形宝石 | `59202.webp` | Absent |
| 59203 | 五角星宝石 | `59203.webp` | Absent |
| 59901 | 命运星魄 | `59901.webp` | Absent |
| 59902 | 命运之石 | `59902.webp` | Absent |
| 59903 | 命盘进阶石 | `59903.webp` | Absent |
| 59911 | 1级宝石自选箱 | `59911.webp` | Absent |
| 59912 | 2级宝石自选箱 | `59912.webp` | Absent |
| 59913 | 3级宝石自选箱 | `59913.webp` | Absent |
| 59914 | 4级宝石自选箱 | `59914.webp` | Absent |
| 59915 | 5级宝石自选箱 | `59915.webp` | Absent |
| 59916 | 6级宝石自选箱 | `59915.webp` | Absent |
| 59917 | 7级宝石自选箱 | `59915.webp` | Absent |
| 59921 | 1级随机宝石 | `59921.webp` | Absent |
| 59922 | 2级随机宝石 | `59922.webp` | Absent |
| 59923 | 3级随机宝石 | `59923.webp` | Absent |
| 59924 | 4级随机宝石 | `59924.webp` | Absent |
| 59925 | 5级随机宝石 | `59925.webp` | Absent |
| 59926 | 6级随机宝石 | `59925.webp` | Absent |
| 59927 | 7级随机宝石 | `59925.webp` | Absent |
| 59931 | 1、2级宝石随机自选箱 | `59931.webp` | Absent |
| 59932 | 2、3级宝石随机自选箱 | `59932.webp` | Absent |
| 59933 | 3、4级宝石随机自选箱 | `59933.webp` | Absent |
| 59934 | 4、5级宝石随机自选箱 | `59934.webp` | Absent |
| 59981 | 随机1级任意属性宝石 | `59981.webp` | Absent |
| 59982 | 随机2级任意属性宝石 | `59982.webp` | Absent |
| 59983 | 随机3级任意属性宝石 | `59983.webp` | Absent |
| 59984 | 随机4级任意属性宝石 | `59984.webp` | Absent |
| 59985 | 随机5级任意属性宝石 | `59985.webp` | Absent |
| 59986 | 随机6级任意属性宝石 | `59985.webp` | Absent |
| 59987 | 随机7级任意属性宝石 | `59985.webp` | Absent |
| 80157 | 时光微粒 | `80157.webp` | Absent |
| 100501 | 日记1 | `100501.webp` | Text only |
| 100502 | 日记2 | `100502.webp` | Text only |
| 100503 | 日记3 | `100503.webp` | Text only |
| 100504 | 日记4 | `100504.webp` | Text only |
| 100505 | 日记5 | `100505.webp` | Text only |
| 100506 | 日记6 | `100506.webp` | Text only |
| 100507 | 日记7 | `100507.webp` | Text only |
| 100508 | 日记8 | `100508.webp` | Text only |
| 100509 | 日记9 | `100509.webp` | Text only |
| 100510 | 日记10 | `100510.webp` | Text only |
| 100511 | 日记11 | `100511.webp` | Text only |
| 100512 | 日记12 | `100512.webp` | Text only |
| 100513 | 日记13 | `100513.webp` | Text only |
| 100514 | 日记14 | `100514.webp` | Text only |
| 100515 | 日记15 | `100515.webp` | Text only |
| 100516 | 日记16 | `100516.webp` | Text only |
| 100517 | 日记17 | `100517.webp` | Text only |
| 100518 | 日记18 | `100518.webp` | Text only |
| 100519 | 日记19 | `100519.webp` | Text only |
| 100520 | 日记20 | `100520.webp` | Text only |
| 100521 | 日记21 | `100521.webp` | Text only |
| 100522 | 日记22 | `100522.webp` | Text only |
| 100523 | 日记23 | `100523.webp` | Text only |
| 100524 | 日记24 | `100524.webp` | Text only |
| 100525 | 日记25 | `100525.webp` | Text only |
| 100526 | 日记26 | `100526.webp` | Text only |
| 100527 | 日记27 | `100527.webp` | Text only |
| 100528 | 日记28 | `100528.webp` | Text only |
| 100529 | 日记29 | `100529.webp` | Text only |
| 100530 | 日记30 | `100530.webp` | Text only |
| 100531 | 日记31 | `100531.webp` | Text only |
| 100532 | 日记32 | `100532.webp` | Text only |
| 100533 | 日记33 | `100533.webp` | Text only |
| 100534 | 日记34 | `100534.webp` | Text only |
| 100535 | 日记35 | `100535.webp` | Text only |
| 100536 | 日记36 | `100536.webp` | Text only |
| 100537 | 日记37 | `100537.webp` | Text only |
| 100538 | 日记38 | `100538.webp` | Text only |
| 100539 | 日记39 | `100539.webp` | Text only |
| 100540 | 日记40 | `100540.webp` | Text only |

## No icon specified

These rows have an empty name and `icon = 0` in Lua. No file is expected or exported; none should resolve `icons/item/0.webp`.

```text
3110102 3110103 3110104 3110201 3110202 3110203 3110204 3120204 3130204 4110001
4110002 4110003 4110004 4110101 4110102 4110103 4110104 4110201 4110202 4110203
4110204 4120204 4130204 5110001 5110002 5110003 5110004 5110101 5110102 5110103
5110104 5110201 5110202 5110203 5110204 5120204 5130204 6110001 6110002 6110003
6110004 6110101 6110102 6110103 6110104 6110201 6110202 6110203 6110204 6120204
6130204 7110001 7110002 7110003 7110004 7110101 7110102 7110103 7110104 7110201
7110202 7110203 7110204 7120204 7130204 8110001 8110002 8110003 8110004 8110101
8110102 8110103 8110104 8110201 8110202 8110203 8110204 8120204 8130204 9110001
9110002 9110003 9110004 9110101 9110102 9110103 9110104 9110201 9110202 9110203
9110204 9120204 9130204 10110001 10110002 10110003 10110004 10110101 10110102 10110103
10110104 10110201 10110202 10110203 10110204 10120204 10130204 11110001 11110002 11110003
11110004 11110101 11110102 11110103 11110104 11110201 11110202 11110203 11110204 11120204
11130204 12110001 12110002 12110003 12110004 12110101 12110102 12110103 12110104 12110201
12110202 12110203 12110204 12120204 12130204 14110204
```

## Rebuild and verify

From the client repository root, using the normal pipeline Python environment (with Pillow):

```sh
assets=/Users/test0/Documents/code/2DRoundAssets
base="$assets/build/dev54-h5"
work=$(mktemp -d /tmp/h5-icons-release.XXXXXX)
mkdir "$work/tables"
python3 -B pipeline/build_item_icons.py "$assets/source/restored-source" "$base" "$work/fragment"
python3 -B pipeline/apply_release_overlay.py "$base" "$work/fragment" "$work/tables" "$work/final/dev54" --version dev54 --preserve-existing
printf '%s\n' "$work/final/dev54"
```

The final manifest includes all base entries and all five additions. The backpack UI exporter also uses the item icon lookup. To run the release-backed fixture, set `ITEM_ICONS_RELEASE="$work/final/dev54"` with the Cocos fixture variables from [H5 build and timing](H5_BUILD_AND_TIMING.md), then run `npm test` in `web/` with `CAPTURES` pointing to the server capture fixtures.

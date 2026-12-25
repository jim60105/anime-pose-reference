# 人工審查

請開啟 `previews/<id>.avif` 檢查 52 份 VRoid 姿勢，並在下表的「使用者結論」填寫「保留」或「刪除」。圖中橘色代表角色右側，青色代表角色左側。標記為刪除的姿勢依 [tasks.md](tasks.md) 的「Workflow follow-up」處理。

## 檢查項目

- 身體朝向是否為正面。
- 左右是否對調。
- 手勢是否大致符合名稱。
- 構圖是否裁掉手腳。所有姿勢都使用 `standing-neutral` 的全身相機，因此坐姿在主相機畫面中較小，位置也偏低。
- 描述是否符合圖片，左右以角色為準。
- AVIF 壓縮後，手指與關節線條是否仍清楚，可與同名 PNG 比對。

## 取得比對用的 PNG

PNG 由 Git 忽略，不會隨合併進入工作目錄。在專案根目錄執行以下指令取得。

五張手工姿勢的原圖從 Git 歷史取出：

```bash
for id in standing-neutral seated look-back wave-casual hands-on-hips; do
  mkdir -p out/png && git show dc256bf:previews/$id.png > out/png/$id.png
done
```

52 張 `vroid-` 圖重新產生，圖片寫入 `previews/<id>.png`：

```bash
npm run build && env -u ANIME_POSE_MODEL npm run gallery
```

## 手工姿勢的 AVIF

| 檢查項目 | 使用者結論 |
| --- | --- |
| 五張手工姿勢（`standing-neutral`、`seated`、`look-back`、`wave-casual`、`hands-on-hips`）的 AVIF 與原 PNG 相比沒有明顯失真 | |

## VRoid 姿勢

「警告數」是 `import` 回報的角度警告數，「裁切」是產生圖庫時記錄的 `clipped`，`false` 表示主相機畫面沒有裁到角色。

| ID | 警告數 | 裁切 | 預覽圖 | 描述 | 使用者結論 |
| --- | --- | --- | --- | --- | --- |
| `vroid-001-vtubertachie01` | 2 | false | `previews/vroid-001-vtubertachie01.avif` | 踮起腳尖站立，雙臂向兩側斜下張開，左小腿往外側斜伸。 | |
| `vroid-002-vtubertachie02` | 1 | false | `previews/vroid-002-vtubertachie02.avif` | 以右腳踮腳站立，左小腿向後抬起，右手放在下腹前，左手舉到胸前。 | |
| `vroid-003-2-tachi11` | 5 | false | `previews/vroid-003-2-tachi11.avif` | 右手舉到臉頰旁，頭向右傾，左臂往左下方張開。 | |
| `vroid-003-vtubertachie03` | 4 | false | `previews/vroid-003-vtubertachie03.avif` | 左手舉到臉頰旁，右臂往右下方張開，以右腳站立，左小腿往外後方抬起。 | |
| `vroid-004-oshieteageru01` | 1 | false | `previews/vroid-004-oshieteageru01.avif` | 左手豎起食指，右手叉腰，像在解說。 | |
| `vroid-005-furimukikatatenobashi` | 2 | false | `previews/vroid-005-furimukikatatenobashi.avif` | 上身轉向左側並回頭看右前方，雙臂往兩側張開，以右腳站立，左小腿向後抬起。 | |
| `vroid-006-tachiushirode01` | 3 | false | `previews/vroid-006-tachiushirode01.avif` | 右臂垂在身側，左手繞到背後伸向右前臂，左小腿向後抬起，頭向右傾。 | |
| `vroid-007-galpeace01` | 4 | false | `previews/vroid-007-galpeace01.avif` | 雙臂向前平伸，雙手比 YA，指尖朝下。 | |
| `vroid-008-tachikatatetsukidashi` | 2 | false | `previews/vroid-008-tachikatatetsukidashi.avif` | 左臂往左前方伸直並豎起食指，右手半握靠近右肩，以左腳站立，右小腿往外側抬起。 | |
| `vroid-009-peace01` | 1 | false | `previews/vroid-009-peace01.avif` | 左手在臉旁比 YA，頭向左傾，右臂往右下方張開。 | |
| `vroid-010-ibari01` | 1 | false | `previews/vroid-010-ibari01.avif` | 雙腳併攏，雙手叉腰，挺起胸膛。 | |
| `vroid-011-tachi1` | 2 | false | `previews/vroid-011-tachi1.avif` | 右手舉到右肩旁，左臂自然下垂，左腳往外側跨開。 | |
| `vroid-012-tachi2` | 3 | false | `previews/vroid-012-tachi2.avif` | 上身轉向右側，左肘抬高，左手靠近臉頰，右臂往右下方張開。 | |
| `vroid-013-tachi3` | 1 | false | `previews/vroid-013-tachi3.avif` | 右手叉腰，手肘朝後，左臂下垂，雙腳分開站立。 | |
| `vroid-014-tachi4` | 2 | false | `previews/vroid-014-tachi4.avif` | 上身轉向右側，左手叉在腰前，右臂垂在身後。 | |
| `vroid-015-tachi5` | 3 | false | `previews/vroid-015-tachi5.avif` | 右腳交叉到左腳前方，右手叉腰，左手舉到左肩後方。 | |
| `vroid-016-tachi6` | 2 | false | `previews/vroid-016-tachi6.avif` | 左肘向外彎，左手垂在胯旁，右臂下垂並張開手掌，右腳踮在後方。 | |
| `vroid-017-tachi7` | 0 | false | `previews/vroid-017-tachi7.avif` | 右手扶在腦後，左前臂往前抬，右腳交叉到左腳前方。 | |
| `vroid-018-tachi8` | 4 | false | `previews/vroid-018-tachi8.avif` | 右手舉到右耳後方，頭轉向左側，左臂垂在身後，左小腿向後抬起。 | |
| `vroid-019-tachi9` | 2 | false | `previews/vroid-019-tachi9.avif` | 雙膝彎曲並踮起腳尖，雙手半握放在胯部兩側，頭向右傾。 | |
| `vroid-020-tachi10` | 2 | false | `previews/vroid-020-tachi10.avif` | 右手舉到額前，像在遠眺，左臂往左後方垂下。 | |
| `vroid-060-tachi12` | 3 | false | `previews/vroid-060-tachi12.avif` | 左手豎起食指，右臂往右下方垂放，以右腳站立，左小腿往外側抬起。 | |
| `vroid-061-tachi13` | 2 | false | `previews/vroid-061-tachi13.avif` | 右臂往右後方伸展，左手半握舉到左肩前，以左腳站立，右小腿向後抬起。 | |
| `vroid-062-tachi14` | 3 | false | `previews/vroid-062-tachi14.avif` | 右手放在腰後，左手舉到胸前，右腳踮在後方。 | |
| `vroid-063-tachi15` | 4 | false | `previews/vroid-063-tachi15.avif` | 右臂垂在身側，左手繞到背後伸向右前臂，右膝靠向左腿，右小腿向後抬起。 | |
| `vroid-064-tachi16` | 1 | false | `previews/vroid-064-tachi16.avif` | 左手在左眼旁比 YA，右臂往右後方張開，以左腳站立，右小腿向後抬起。 | |
| `vroid-065-tachi17` | 3 | false | `previews/vroid-065-tachi17.avif` | 左臂橫過胸前，左手舉到右肩前方，右手伸到胯前，左小腿向後抬起，頭向左傾。 | |
| `vroid-066-tachi18` | 2 | false | `previews/vroid-066-tachi18.avif` | 右肘向外彎，右手放在胯旁，左臂往左下方伸直並張開手掌，右腳交叉到左腳後方。 | |
| `vroid-067-tachi19` | 2 | false | `previews/vroid-067-tachi19.avif` | 右手舉到右肩上方，左前臂往左側伸出，掌心朝上，右腳踮在後方。 | |
| `vroid-068-peace02` | 3 | false | `previews/vroid-068-peace02.avif` | 右手橫在右眼前比 YA，上身向右傾，左臂往後下方伸直。 | |
| `vroid-069-peace03` | 3 | false | `previews/vroid-069-peace03.avif` | 左手在左眼旁比 YA，右手放在腰後，上身前傾並轉向左側。 | |
| `vroid-070-tachi20` | 3 | false | `previews/vroid-070-tachi20.avif` | 右臂往前平伸並比讚，左手叉腰。 | |
| `vroid-071-genkitachi04` | 0 | false | `previews/vroid-071-genkitachi04.avif` | 右前臂往前抬並比 YA，左手握拳舉到左肩旁，左膝彎曲，右小腿向後抬起，像在奔跑。 | |
| `vroid-072-tachi21` | 2 | false | `previews/vroid-072-tachi21.avif` | 右臂往右前方張開，左手半握舉到左肩旁，以左腳踮腳站立，右小腿向後抬起。 | |
| `vroid-073-peace04` | 3 | false | `previews/vroid-073-peace04.avif` | 雙膝彎曲，雙手舉到下巴高度比 YA，頭向右傾並微微抬起。 | |
| `vroid-074-show-tachi2` | 1 | false | `previews/vroid-074-show-tachi2.avif` | 雙臂往兩側伸展，以左腳踮腳站立，右膝抬起，右小腿向後彎。 | |
| `vroid-075-suwari02` | 4 | false | `previews/vroid-075-suwari02.avif` | 側坐在地，雙膝朝向右側，左手撐地，右手舉到頭旁。 | |
| `vroid-076-tachi22` | 2 | false | `previews/vroid-076-tachi22.avif` | 上身前傾，左手扶在左耳旁，右手伸到大腿前方。 | |
| `vroid-077-vtubertachie05` | 2 | false | `previews/vroid-077-vtubertachie05.avif` | 雙腳張開站立，左臂往左下方伸直，手掌張開朝前，右臂自然下垂。 | |
| `vroid-078-vtubertachie06` | 2 | false | `previews/vroid-078-vtubertachie06.avif` | 雙臂往兩側斜下張開，以左腳站立，右膝往前抬起。 | |
| `vroid-079-yubisashi02` | 2 | false | `previews/vroid-079-yubisashi02.avif` | 右臂往前伸直，食指指向前上方，左手叉腰，右腳往前抬起。 | |
| `vroid-080-tachi23` | 4 | false | `previews/vroid-080-tachi23.avif` | 身體轉向右側，右手舉到臉旁，左臂下垂，左腳站在右腳前方。 | |
| `vroid-081-tachi24` | 3 | false | `previews/vroid-081-tachi24.avif` | 雙手交疊在胯前，右腳交叉到左腳後方。 | |
| `vroid-082-vtubertachie07` | 2 | false | `previews/vroid-082-vtubertachie07.avif` | 右手抬到右肩旁，掌心朝上，左臂往左側張開，以右腳站立，左小腿向後抬起。 | |
| `vroid-083-tachi25` | 3 | false | `previews/vroid-083-tachi25.avif` | 右手半握舉到右耳旁，左前臂往左側伸出，右腳交叉到左腳後方。 | |
| `vroid-084-boxercise` | 0 | false | `previews/vroid-084-boxercise.avif` | 右手往前出拳，左手握拳舉到左肩前方，左腳往前跨步。 | |
| `vroid-085-peace05` | 2 | false | `previews/vroid-085-peace05.avif` | 右手在右肩前比 YA，左臂垂在身後，右腳踮在後方。 | |
| `vroid-086-tachi26` | 0 | false | `previews/vroid-086-tachi26.avif` | 左手叉腰，右臂往右下方張開，雙腿分開站立，右腳在前。 | |
| `vroid-087-tachi27` | 3 | false | `previews/vroid-087-tachi27.avif` | 以左腳站立，右膝抬起，右小腿向後彎，右手往前伸，左臂往後擺。 | |
| `vroid-088-peace06` | 2 | false | `previews/vroid-088-peace06.avif` | 左手在左眼旁比 YA，右前臂往右前方伸出，左腿往左側伸直。 | |
| `vroid-089-kakatonaoshi` | 3 | false | `previews/vroid-089-kakatonaoshi.avif` | 上身前傾，以右腳站立，抬起左小腿，左手碰觸左腳跟，右手半握舉到右肩旁。 | |
| `vroid-090-tachi28` | 1 | false | `previews/vroid-090-tachi28.avif` | 右腳交叉到左腳前方，右前臂往右側抬起，左手半握舉到左肩前方。 | |

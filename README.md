# Vocab Builder

家庭用英语单词/短语学习程序：查词 → 列出全部英文释义 → 勾选需要的义项录入 → 用"句子填空"复习。

## 功能

- **查词**：输入单词或短语（如 `run`、`take off`、`sweet as`）。依次查询：
  1. Merriam-Webster Learner's（主数据源，包括该词下的短语和习语）
  2. Merriam-Webster Collegiate（仅当 Learner's 查不到时）
  3. Wiktionary（kaikki.org 数据，覆盖新西兰/澳洲俚语，带地区标签）
  4. AI（以上都查不到时自动调用；也可以点 "Ask AI for missing meanings" 补充遗漏的义项，例如 NZ 用法）
- 每个义项显示词性、标签、英文释义和例句；勾选后保存。AI 生成的义项会标记 **AI**。
- 单个单词同时显示英式（UK）和美式（US）IPA 音标，短语不显示。英式音标优先取自 Wiktionary，美式优先取自 MW Learner's；词性不同读音不同时（如 record 名词/动词）分别列出。美式音标缺失时，用 CMU 发音词典（美式，约 13.5 万词，服务器启动时从 GitHub 下载）补上。词典都没有时（包括 Codral 这类品牌名），最后用 AI 生成，并在音标旁标 **AI**。保存单词时如果还缺音标，服务器会在后台补上；以前保存、缺音标的单词，部署后启动时会自动补齐（每个词只尝试一次）。
- **不规则变化**：不规则动词显示过去式和过去分词（如 go → past **went** · past participle **gone**），不规则名词显示复数（如 child → plural **children**），标 IRREGULAR。数据优先取自 Wiktionary，其次 MW。规则变化（swap → swapped、city → cities）不显示。多个形式都列出（dream → dreamed / dreamt）。查词结果、复习反馈和 My words 里都会显示；以前保存的单词，部署后启动时自动补上。
- **真实照片**：具体的名词（动物、植物、食物、物品、交通工具等），以及看得见的动作动词（swim、juggle、knead、sew、kneel、row 等）显示一张真实照片。动词用描述这个动作的 Wikipedia 条目（如 juggle → Juggling）；抽象动词（think、decide）、泛义动词（get、make）、短语动词和习语不配图，AI 拿不准时宁可不配。AI 先判断这个义项能不能用照片表示，并找出对应的英文 Wikipedia 条目（同形词按义项区分，如 bat 蝙蝠 / 球棒）；然后取该条目的主图，只用自由许可的照片（JPEG），图表、标志、地图和消歧义页面都不用。服务器下载 Wikimedia 标准 500 px 缩略图，压缩成 480 px 的 WebP（约 10–40 KB）存进数据库，每个义项只找一次。照片下方注明作者和许可（Wikimedia 要求署名）。同一次查词中，几个义项对应同一张照片时只在第一个义项显示一次，不同含义的照片（如 bat 蝙蝠 / 球棒）各自显示。查词结果、复习答题后、My words 里都会显示；以前保存的名词和动词，部署后启动时自动补上。抽象名词、人物、职业不配图。My words 里每张照片下有两个按钮：**Another** 换成同一 Wikipedia 条目里的下一张自由许可照片（跳过地图、图表、非自由许可图片；没有其它照片时会提示），**Remove** 去掉照片。只影响当前学习者，去掉后不会再自动补回。
- **发音**：UK、US 各有一个 🔊 按钮，点击才播放。优先播放词典录音（英式来自 Wiktionary，美式来自 MW，其次 Wiktionary），没有录音时（短语、品牌名等），由服务器用 OpenAI 语音生成 MP3 并永久缓存，每个词每种口音只生成一次；这样 iPhone 静音模式下也能发音。生成失败时才用设备自带的语音。短语不显示音标。**默认自动播放美式发音**：查单词或短语后自动读出；复习时提交答案后自动读出原形（如句子需要 `swapped`，读的是 `swap`），有词典录音时用录音。右上角 ⚙ 可以关闭自动发音或改为英式，设置只保存在当前设备。复习时发音按钮在答题后才出现，不会提示答案。
- 查词结果缓存在数据库中 30 天，同一个词不会重复调用 API。
- **复习**：保存义项会立即完成，AI 在服务器后台为每个义项生成 3 个不同的填空句子（通常几秒到十几秒）。如果复习时还没生成好，会当场补生成；服务器重启后也会自动补齐未完成的。复习时显示句子（挖空），下方显示保存的**英文释义**作为提示（释义中如果出现这个词本身或其简单变化形式，会用 ___ 遮住），需要自己**输入**正确的词或短语，并用对形式，例如原形是 `take off`，句子需要 `took off`。
  - 完全正确：等级 +1，按 1/2/4/7/15/30/60/120 天间隔安排下次复习
  - 词对但形式不对（输入原形）：算对，并提示正确形式
  - 错误：等级归零，10 分钟后再出现
  - **拼写练习（Look–Cover–Write–Check）**：答错后，先显示按音节拆分的正确拼写（AI 拆分并缓存），并用红色标出答错的字母；点 "Hide it and write it" 后凭记忆输入，**连续正确 2 次**才出现 Next；每次提交（拼对或拼错）都会自动读一遍正确的单词（按 ⚙ 里选的口音）。中途拼错会回到显示步骤并重新计数。可以点 "Skip practice" 跳过。
  - 每次复习轮换不同的句子
- **已掌握（Mastered）**：
  - **自动**：在 60 天间隔后的复习中仍然答对（即连续答对 8 次），自动标记为已掌握。
  - **手动**：在 My words 点 "I know this"；点 "Not mastered" 可撤销，单词回到正常复习并立即到期。
  - 已掌握的单词不再出现在日常复习和 "Practise any 20" 里，只在 **6 个月后抽查一次**（复习时标 "Spot check"）。抽查答对，保持已掌握，再隔 6 个月；答错，回到正常复习，从头开始。
  - My words 和 Review 页面顶部显示 **All / New / Learning / Mastered** 数量，点击可筛选。New = 还没复习过；Learning = 复习中；Mastered = 已掌握。
- 查词时，如果这个词（或它的原形，如 `swapped` → `swap`）已经在当前学习者的单词库里，结果顶部会显示绿色提示和已保存的义项数，点 "Show in My words" 直接跳到单词库里的这个词。
- **我的单词**：查看、筛选、删除已保存义项，或重新生成练习句子。点击搜索框会清空上一次的搜索内容并显示全部单词。
- **多个学习者**：右上角切换/新增学习者，每人的词库和复习进度独立。
- 一个共享访问密码（`APP_PASSCODE`）保护整个网站，防止他人消耗 API 额度。同一 IP 15 分钟内输错 10 次会被暂时锁定。

## 环境变量

| 变量 | 说明 |
|---|---|
| `DATABASE_URL` | Railway Postgres 连接串（引用 `${{Postgres.DATABASE_URL}}`） |
| `OPENAI_API_KEY` | OpenAI API key |
| `OPENAI_MODEL` | 默认 `gpt-5.6-luna` |
| `OPENAI_TTS_MODEL` | 发音生成模型，默认 `gpt-4o-mini-tts`（OpenAI 已标为弃用，2027-01-06 停用，届时换成替代模型；已生成的音频不受影响） |
| `OPENAI_TTS_VOICE` | 默认 `marin` |
| `OPENAI_REASONING` | 默认 `low`；如果换用不支持 reasoning 的模型，设为空字符串 |
| `MW_LEARNERS_KEY` | Merriam-Webster Learner's Dictionary key |
| `MW_COLLEGIATE_KEY` | Merriam-Webster Collegiate Dictionary key |
| `APP_PASSCODE` | 网站访问密码（不设置则不需要密码，仅限本地测试） |
| `SESSION_SECRET` | 任意一串随机字符，用于登录 cookie 签名 |
| `RAILWAY_PUBLIC_DOMAIN` | Railway 自动提供，用于访问 Wikipedia 时的标识（Wikimedia 要求），无需手动设置 |
| `PGSSL` | 只有用 Postgres 公网地址连接时设为 `true`；Railway 内网不需要 |

数据表都以 `vocab_` 开头，可以和其他程序共用同一个 Postgres，启动时自动建表。

## 部署到 Railway

1. 把这个文件夹推送到一个新的 GitHub 仓库。
2. 在 Railway 的 `pacific-learning` 项目里 **New → GitHub Repo**，选这个仓库。
3. 在新服务的 **Variables** 里添加上表变量；`DATABASE_URL` 用 **Add Reference** 选择现有 Postgres 服务的 `DATABASE_URL`。
4. **Settings → Networking → Generate Domain** 生成网址。
5. 打开网址，输入访问密码，创建学习者名字即可使用。

## 本地运行

```bash
npm install
cp .env.example .env   # 填好变量
node --env-file=.env server.js
npm test               # 离线测试词典解析
```

## 数据来源与许可

- Merriam-Webster API：免费限非商业用途，每个 key 每天 1000 次。页面底部已标注来源。
- Wiktionary 数据来自 kaikki.org，许可为 CC BY-SA 4.0。
- AI 生成的释义和句子可能有错误，已在界面上标记。

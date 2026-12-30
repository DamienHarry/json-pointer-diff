# JSON Pointer Diff

**补丁里的旧值校验通过了，改的还是那条记录吗？** 按编号对比两份 JSON，再把改动放到第三份文件上核对。单文件网页和 Node.js 命令行都能离线使用。

[试试改错站台的例子](https://damienharry.github.io/json-pointer-diff/#drift-zh) · [两份文件对比](https://damienharry.github.io/json-pointer-diff/#stops-zh) · [单文件离线版](index.html) · [命令行](#cli) · [English](README.md)

[![计划把 HILL 的站台从 3 改到 5，原来的位置却已经是 PARK，也用 3 号站台。按编号追踪 HILL 后再动手。](docs/drift-zh.png)](https://damienharry.github.io/json-pointer-diff/#drift-zh)

## 旧值相同，站点已经换了

你在时刻表里把 **HILL** 从 3 号站台改到 5 号。与此同时，同事调整了站点顺序。原路径 `/stops/2/bay` 的值依然是 3，但这里已经是 **PARK**。

| 文件 | 下标 0 | 下标 2 |
| --- | --- | --- |
| [A · 原文件](examples/before.json) | PIER · 2 号 | HILL · 3 号，08:26 |
| [B · 计划修改](examples/edit.json) | PIER · 2 号 | HILL · **5 号**，08:26 |
| [C · 现有文件](examples/current.json) | HILL · 3 号，**08:03** | PARK · 3 号 |
| [C 的修改后副本](examples/merged.json) | HILL · **5 号**，**08:03** | PARK · 3 号 |

[打开示例](https://damienharry.github.io/json-pointer-diff/#drift-zh)，选择「校验编号和字段」。[正向补丁](examples/replay.json)先在新位置核对编号和站台，再改到 5 号。[撤销补丁](examples/reverse.json)可以恢复到 3 号。两者都保留新的到站时间。

```json
[
  {"op":"test", "path":"/stops/0/id", "value":"HILL"},
  {"op":"test", "path":"/stops/0/bay", "value":3},
  {"op":"replace", "path":"/stops/0/bay", "value":5}
]
```

[如果同事已经把 HILL 调到了 6 号呢？](https://damienharry.github.io/json-pointer-diff/#collision-zh) 两份改动都涉及同一个字段。工具会指出冲突，停止整份正向补丁、撤销补丁和副本的导出。

### 在新版上核对改动

点「在新版上核对改动」，会复制你已输入的 A 和 B。可在「查看输入」中打开或粘贴 C，也可以「清空三份输入」后重新开始。填好数组路径和记录内的编号路径，点击「在 C 中核对」。

```sh
node jptr.cjs examples/before.json examples/edit.json --array /stops --onto examples/current.json
node jptr.cjs examples/before.json examples/edit.json --array /stops --onto examples/current.json --format patch --scope fields
node jptr.cjs examples/before.json examples/edit.json --array /stops --onto examples/collision.json
```

- 加 `--onto` 时默认仅输出统计。遇到冲突、待改记录缺失或上层对象缺失时返回 1，此时 `--format patch`、`undo` 和 `merged` 均不输出内容。参数或输入无效时返回 2。工具不会改写输入文件。
- A、B 的记录编号和顺序须一致，并且只能修改所选数组内的记录。C 允许增删和调序。数组与编号路径只能经过对象属性，根数组用 `--root`。记录内的子数组按整个字段核对。
- C 中已生效的改动会跳过。每份有写操作的补丁默认先校验整份起始文件，会携带全部数据。用 `--scope fields` 时，校验涉及的编号和原值。由于 JSON Patch 没有判断某属性不存在的操作，新增属性须校验包含其他字段的上层对象。此模式假定容器类型不变、编号仍然唯一。条件有变请重新对比。
- 请使用遵守 `test`、失败即停止且能整体提交更新的补丁工具。拿不准时保留整份文件校验。除统计外，其他导出都可能含私人数据。

## 按编号对比两份文件

[![HILL 从 A 数组的第 3 站移到 B 数组的第 1 站，站台和时间也有变化。](docs/route-zh.png)](https://damienharry.github.io/json-pointer-diff/#stops-zh)

### 为什么 12 处差异只需 5 步

拿[旧时刻表](examples/before.json)和[新时刻表](examples/after.json)试试。点「按位置」，会看到 12 处差异，乍看有好几个站点换了编号。切回「按编号」，数组路径填 `/stops`，编号填 `/id`。

- **HILL** 从第 3 站移到第 1 站。站台从 3 改成 5，到站时间从 08:26 改为 08:03。
- **PIER**、**MILL** 顺次后移，原有数据都没变，不需要为它们再写移动操作。
- 删除 **LAKE**，新增 **PARK**。**WEST** 保持原样。

点击连线两端的 HILL 之一，看看和这条记录有关的 3 处变化。输入 `/2/bay` 还能查到新位置 `/stops/0/bay` 的编辑。展开「查看补丁执行顺序」，对照补丁每一步实际操作的路径。

[正向补丁](examples/patch.json) · [撤销补丁](examples/undo.json) · [变化清单](examples/changes.json) · [只含统计](examples/summary.json)

## 使用自己的文件

下载 [index.html](index.html)，在现代浏览器里打开即可。无需安装，不上传或保存输入记录。点击「打开 A」「打开 B」，把单个文件拖到相应输入框，或直接粘贴 JSON。首次从示例切换到文件时会清空两侧示例。

| 数据 | 选择 |
| --- | --- |
| 配置文件、普通列表 | 「按位置」比较对应下标，忽略对象属性顺序和排版。 |
| 两份对象数组 | 「按编号」，数组路径留空。编号可填 `/sku`。 |
| 列表位于接口响应的 `data.items` 字段 | 数组路径填 `/data/items`，记录内编号可填 `/meta/id`。 |

路径遵循 [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901)。空字符串代表根节点，`/` 代表名字为空的属性。属性名中的 `~` 写作 `~0`，`/` 写作 `~1`。例如 `{"settings":{"a/b":1}}` 变成 `{"settings":{"a/b":2}}`，差异路径是 `/settings/a~1b`。可以[用基础示例练习](https://damienharry.github.io/json-pointer-diff/#basic)。

每次只对一个指定数组按编号对齐。两边路径都须存在，上层容器的类型须一致。其他数组，包括单条记录中的子数组，仍按位置比较。编号须为稳定、唯一的非空白字符串或安全整数，`1` 和 `"1"` 分开处理。遇到缺失或重复编号会停止并标出位置。更改编号按删除旧记录、添加新记录处理。

## <a name="cli"></a>命令行

在仓库目录内运行，需要 Node.js 22 或 24，无需安装依赖。

```sh
node jptr.cjs examples/before.json examples/after.json --array /stops --key /id
node jptr.cjs examples/before.json examples/after.json --array /stops --format undo --guard
node jptr.cjs examples/before.json examples/after.json --array /stops --format summary
```

省略 `--array` 时按位置比较。顶层数组按编号匹配请用 `--root`。按编号时默认找 `/id`。网页和命令行共用[同一份实现](src/diff.cjs)。

| 输出 | 内容 |
| --- | --- |
| `--format patch` | 默认输出，A → B 的 [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902) 操作。 |
| `--format undo` | B → A 的撤销操作，含还原所需的旧值。 |
| `--format changes` | 供审阅的清单。对齐后的字段用 `beforePath` 表示旧路径、`path` 表示新路径。删除整条记录时使用旧地址。 |
| `--format summary` | 计数、比较模式、内容是否改变，不含字段名、路径、编号或原始值。 |

在持续集成里，`--check any` 遇到任何变化都会返回 1。`--check content` 允许所选数组单纯调序，其他操作会返回 1。按位置比较时，换位通常会被视为内容变化。正常通过返回 0，参数或输入无效返回 2。统计中的总数逐条计算操作，`records` 部分按所选数组中的整条记录统计。

**分享前请先检查内容。** 筛选只影响视图。正向、撤销补丁与变化清单都可能包含敏感信息。`--guard` 会增加一条 `test`，把完整起始文档也放入补丁。请使用能正确执行 `test` 并在失败时停止的工具。未启用时需自行确认起始文件完全匹配。某些工具会拒绝 `__proto__` 等属性名。

## 移动次数怎么算

先从后往前删除消失的编号。把保留记录在旧数组里的排名按新版顺序排出来，找一条最长递增子序列。没有被移动过的记录必须保持相对顺序，因此至少要移动「匹配数减去子序列长度」条。再从后往前，把其余记录放到下一个保留位置之前。用树状数组跟踪当前下标，调序计划的时间复杂度为 O(n log n)。最后插入新记录并修改字段。

这一算法只保证**保留编号之间的移动操作数最少**。可行的移动方案可能有多种，无法据此确定编辑者实际拖动了哪条记录。补丁中每一步的路径都基于上一步的结果，`move` 先移除来源再确定目标下标。撤销时先恢复字段，再反转结构操作。

## 限制与验证

- UTF-8 文件每份最大 4 MiB。每侧最多 4,194,304 个 UTF-16 单元、160 层嵌套。按编号匹配时每侧最多 10 万条记录。差异最多 10 万处，路径长度合计最多 600 万。手工指定的指针最多 4,096 个 UTF-16 单元。
- 拒绝重复属性、非有限数字、不安全整数和写回后数值改变的小数。高精度编号请用字符串。忽略空白与数字书写格式。
- 运行 `node --test test.cjs`。测试包括 2,000 组常规输入、7 个编号的 5,040 种排列、1,500 组混合变化和 5 万条记录倒序。修改 `src/` 或时刻表示例后运行 `node build.cjs`，用 `node build.cjs --check` 核对单文件版。
- 可选的界面测试需要 Python Playwright 及其 Chromium 引擎。运行 `python browser_test.py` 和 `python browser_replay.py`，或把 `TEST_ENGINE` 设为 `firefox` 或 `webkit`。测试从内存提供页面，拒绝其他请求。

反馈问题时，附上两份或三份最小的虚构数据、所选路径和预期结果即可，请勿附真实私人文件。

[MIT 许可证](LICENSE)

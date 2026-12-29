# JSON Pointer Diff

**究竟是记录换了位置，还是数据改了？** 在本机对比两份 JSON，按编号追踪同一条记录，导出正向补丁、撤销补丁或只含统计的报告。

[试用站点调序](https://damienharry.github.io/json-pointer-diff/#stops) · [English](README.md) · [单文件离线版](index.html) · [命令行](#cli)

[![HILL 从 A 数组的第 3 站移到 B 数组的第 1 站，站台和时间也有变化。](docs/route-zh.png)](https://damienharry.github.io/json-pointer-diff/#stops)

## 为什么 12 处差异只需 5 步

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
- 可选的界面测试需要 Python Playwright 及其 Chromium 引擎。运行 `python browser_test.py`，或把 `TEST_ENGINE` 设为 `firefox` 或 `webkit`。测试从内存提供页面，拒绝其他请求。

反馈问题时，附上一对最小的虚构数据、所选路径和预期结果即可，请勿附真实私人文件。

[MIT 许可证](LICENSE)

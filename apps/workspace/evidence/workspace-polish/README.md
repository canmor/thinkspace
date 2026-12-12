# Thinkspace 工作区界面复核

2026-12-13 · 基线 `f199586` · [产品决策](../../../../docs/architecture/adr/0010-product-workspace.md) · [本次改动记录](../../../../docs/architecture/adr/0011-workspace-presentation.md)

在本地产品入口跑通首问、探索、分支、附件、合并草稿和失败恢复。使用独立 SQLite 数据库、手写样例和受控回复。未使用个人工作区、聊天记录或在线模型。

| 375 × 812 原版 | 调整后 | 手机 Focus |
| --- | --- | --- |
| ![原版，底部工具挡住发送区](before/phone-answer.png) | ![工具移到底栏，目标和发送按钮完整可见](after/phone-answer.png) | ![手机上的专注阅读与编辑](after/phone-focus.png) |

[桌面首屏](after/start.png) · [话题与交互卡](after/pair.png) · [参数变化](after/changed.png) · [分支与来源](after/02-canvas-fork.png) · [32 个对象](after/mature.png) · [全部终版截图](after/)

## 评分方法

以下是本次设计自评。每项从任务是否明确、排版和辨识度、状态反馈、不同尺寸下的操作、操作结果是否符合预期五方面各评 0–2 分，允许半分。同一行列出一起使用的元素，分数取组内最低分。任何主操作被遮挡、滚动后仍不可达、焦点跳错位置或数据行为回归，均不能通过。9 分允许小屏需要滚动或概览需要放大等可恢复的限制。分数只覆盖下表所示的产品状态，不代表独立用户评分。

| 复核的元素 | 最低自评 / 10 | 判断依据与截图 |
| --- | ---: | --- |
| 品牌、分支图、首问标题、说明、文本框、发送提示和主按钮 | 9.5 | [原版](before/start.png) → [空白](after/start.png) → [输入后](after/ready.png)。首问只有一个主操作，未输入时禁用。 |
| 命名、创建工作区、空画布 | 9.5 | [手机首问](after/phone-start.png)与[命名后的输入区](after/phone-empty.png)区分两个阶段。[原版](before/empty.png)与[居中后](after/empty.png)可对照。 |
| 侧栏开关、当前项、工作区选择器、名称和创建表单 | 9 | [展开菜单](after/sidebar.png)有当前标记和创建入口。[超长名称](after/long-search.png)在列表内换行，标题栏保留省略显示。 |
| 搜索框、快捷键、结果图标、摘要、选中行、无结果、取消 | 9.5 | [结果](after/search.png)、[无结果](after/no-matches.png)、[320 像素](after/small-search.png)。方向键往返、Enter 打开和带文字时单次 Escape 关闭均已操作。 |
| 新话题、定位、活动、草稿、计数、写作目标、重命名入口 | 9 | [桌面](after/laptop-answer.png)、[平板](after/tablet.png)、[直接缩窄](after/resized.png)。可区分正在查看和正在写入的对象。窄屏收起辅助图标。 |
| 背景、节点标题、类型、状态、选中边框、折叠与展开 | 9 | [双卡原版](before/exploration.png) → [双卡终版](after/exploration.png)。摘要、交互正文和低倍率标题按缩放切换，选中与多选标记不同。 |
| 底栏、本地标记、对象数、缩放、百分比、适配视图、全部连线 | 9 | [原版](before/mature.png) → [32 个对象](after/mature.png) → [定位结果](after/located.png)。缩放操作独占底栏，概览用于找对象，阅读可回到单卡。 |
| 连线、箭头、虚线、关系标签 | 9 | [分支与三个上下文引用](after/02-canvas-fork.png)各自有路径。近邻用相对的端口，长线从卡片上方经过。任意手工摆放仍可能出现交叉。 |
| 用户消息、回复、角色、最新回复、单条与完整路径预览 | 9 | [手机回复](after/phone-answer.png)、[预览](after/preview.png)、[手机预览](after/phone-preview.png)。能核对路径终点与接收目标，长内容可滚动。 |
| 编辑器、发送、等待、草稿标记、重试和关闭提示 | 9.5 | [等待](after/phone-wait.png)、[延迟保存](after/saving.png)、[拒绝保存](after/retry.png)、[重新打开草稿](after/resume.png)。等待期间可以输入，只有当前版本保存失败才出现重试，成功后收起。 |
| Focus 切换、标题、关闭、焦点归还、横屏操作 | 9 | [手机原版](before/phone-focus.png) → [手机终版](after/phone-focus.png)。[横屏阅读](after/landscape.png)、[横屏写作](after/landscape-write.png)与[横屏 Focus](after/landscape-focus.png)可直接切换。 |
| 滑块、参数名、数值、表头、排名和只读副本 | 9.5 | [原版](before/laptop-inline.png) → [完整表格](after/laptop-inline.png)。[只读与实时对照](after/pair.png)有文字标记。[320 像素](after/small-artifact.png)仍可读写参数。 |
| 选项、指标、图形、轴线和箭头 | 9 | [选择舱位后](after/choices.png)额度 32，重量 37 对应费用 75。[结构图](after/graphic.png)可见两条箭头，未开启实验图表。 |
| 附件、捕获与实时值、版本、更新、移除、原始详情 | 9.5 | [原版](before/changed.png) → [终版](after/changed.png)。同一行呈现 40 和 80，更新前仍提交 40。显式更新后草稿为 80。 |
| 上下文检查器、历史、提交内容、活动定位 | 9 | [检查器](after/03-inspector.png)保留来源与原值。[活动结果](after/05-result.png)可定位。已有测试核对历史切片、预览和实际提交内容。 |
| 创建分支、继承历史、取消、长草稿、修改 Artifact | 9 | [手机分支](after/phone-fork.png)中长文本在输入框内滚动。[版本和修改区](after/03-artifact-refinement.png)可区分旧请求和当前版本。 |
| 选源按钮、数量、清空、命名、来源明细、取消和创建 | 9 | [多选](after/selection.png) → [桌面确认](after/discussion.png)或[手机确认](after/phone-discussion.png) → [重开](after/reopen.png)。选源有勾选标志，确认只保存草稿。 |
| 失败原因、原请求重试、修改请求、恢复和回执核查 | 9 | [卡片](after/failure.png)、[Focus](after/focus-failure.png)、[窄屏](after/small.png)、[修改草稿](after/revised.png)、[恢复](after/04-recovered.png)、[回执未知](after/unknown.png)。核查只读，重试与修改有不同动作。 |

## 迭代记录

- 基线 [测量](before/visual.json) 在 375 像素下发现标题栏和页面溢出。发送区被缩放工具覆盖。搜索内容非空时第一次 Escape 只清空输入。
- 第 1 轮的[空白区](iterations/01-center.png)偏离中心，[概览](iterations/01-footer.png)底部被工具挡住。第 2 轮改用实测宽度和独立底栏，但 [Shared history](iterations/02-history.png) 出现 `Received: viewport ratio 0`。第 3 轮让手动定位优先于异步自动滚动。
- 第 4 轮的[移除附件](iterations/04-removal.png)与[变化提示](iterations/04-change.png)都触发 `resolved to 2 elements`。第 5 轮把表格单元格和快照容器分开标识，保留原测试断言。
- 第 6 轮的[控件检查](iterations/06-controls.json)发现滑块没有关联标签。原数值输出抢占了标签关联。另一个按钮来自隐藏的画布。首次多选脚本尝试点击画布外的卡片。第 7 轮改用控件名操作滑块，过滤不可见区域，先适配视图再选择来源。
- 第 8 轮的[横屏](iterations/08-landscape.png)嵌套滚动区挤压正文。第 9 轮改为单区滚动，添加最新回复及发送按钮可达断言。[分支图](iterations/09-fork.png)仍有长线重叠。最后一轮为重叠区间分配不同高度并复跑所有流程。

## 代码审查后的回归验证

[失败与修复后的断言摘录](review.json)来自相同的受控场景。每个手机与恢复案例先用一次受控回复准备工作区，导航和恢复不触发新请求。

| 问题 | 修复前 | 修复后 |
| --- | --- | --- |
| 手机 Focus 仍在等待保存 | [保存失败后未读数消失](iterations/review-unread.png)，保存延迟时写作目标提前切换 | [保存失败保留未读和原始值 40](after/unread.png)。成功保存 67 后才关闭 Focus 并[聚焦草稿](after/mobile-resume.png)。 |
| 两条早期交互回复迟于最后一条文本回复加载 | [最新回复可见比例降至 0](iterations/review-latest.png) | [末尾跟随](after/latest.png)和[活动定位](after/history.png)各自复测，目标回复可见比例均至少为 95%。 |
| 重载时组合草稿引用了当前数据库中不存在的工作区 | [核查弹窗阻塞](iterations/review-missing.png) | 断网时保留核查标记。重新连接并确认工作区缺失后[显示可关闭提示](after/missing.png)，再次刷新可正常进入。只执行了列表查询和读取。 |

## 验证与边界

[浏览器记录](visual.json)包含 36 个状态，视口为 320 × 640、375 × 812、430 × 900、667 × 375、768 × 1024、1024 × 740、1280 × 800 和 1440 × 960。共检查 1,231 次控件，含跨状态重复。未检测到页面和所列容器水平溢出、无标签或原始布局任一边小于 24 CSS 像素的可用控件。抽取的纯色 HTML 文本对比度最低为 5.15∶1。未发生页面异常。Impeccable 静态检查返回空列表。

检查按布局尺寸计算，画布缩放会同步缩放卡片。文字采样不覆盖图标、透明合成、占位符、全部禁用状态或字体渲染。长历史、长草稿和窄屏卡片允许纵向滚动。未进行真机软键盘、WebKit、读屏软件或独立用户验证。工作区构建成功，Vite 对主包体积（572.44 kB，gzip 179.65 kB）和 React Flow 的 `use client` 指令给出警告。

[工作区 22/22](workspace.txt) · [GenUI 35/35](genui.txt) · 8 个浏览器脚本均完成。原有独立断言未修改。覆盖 15 次受控请求、工作线程和写入延迟、失败恢复、切换工作区、上下文一致性、来源变化、组合草稿、重启与回执丢失。32 个对象的定位计时在本轮为 69 ms，仅为一次观测。

## 复现

从仓库根目录使用 Node 26.7.0、npm 12.2.3 和锁定的依赖。实测 Chromium 159.0.8154.6。脚本每次使用新目录，浏览器流程无需凭据。保留输出目录中的 SQLite 和录屏在本地。

```sh
npm ci --prefix apps/genui-lab
(cd apps/genui-lab && npx --no-install playwright install chromium)
(cd apps/genui-lab && npx --no-install vite build --config workspace.config.mjs)
node --test apps/workspace/*.test.mjs
npm run build --prefix apps/genui-lab
GENUI_PROVIDER_PREFLIGHT=openai npm test --prefix apps/genui-lab
out="$(mktemp -d)"
for script in comparison visual-journey journey navigation-journey product-journey fidelity-journey review-journey recovery-journey
do
  node "apps/genui-lab/workspace/$script.mjs" "$out/$script" || exit 1
done
```

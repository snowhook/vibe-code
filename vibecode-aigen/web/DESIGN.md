---
name: WUHOOK-MPOSE · WUHOOK多角色生成台
description: 三库（姿势/服装/人像）合一的角色参考与合成工作台；v2「色卡簿」视觉系统
colors:
  ink: "#101215"
  mid: "#5B6169"
  hair: "#D6D9DE"
  ground: "#F1F2F4"
  paper: "#FFFFFF"
  wash: "#E9EBEE"
  pose-blue: "#1F4BD8"
  costume-red: "#E2432A"
  portrait-amber: "#E8A317"
typography:
  label:
    fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, 'SF Mono', monospace"
    fontSize: "10px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.16em"
  brand:
    fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, 'SF Mono', monospace"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.14em"
  body:
    fontFamily: "'Inter Variable', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "0em"
  small:
    fontFamily: "'Inter Variable', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  micro:
    fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, 'SF Mono', monospace"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.06em"
  title:
    fontFamily: "'Inter Variable', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  stat:
    fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, 'SF Mono', monospace"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.02em"
  nav:
    fontFamily: "'Inter Variable', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: "0em"
rounded:
  chip: "2px"
  control: "2px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  rail: "216px"
  topbar: "92px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-ghost:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  nav-item-active:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "7px 10px"
  chip:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.chip}"
    width: "72px"
    height: "50px"
---

# WUHOOK-MPOSE · WUHOOK多角色生成台

## Overview

线上 v1 是通用后台皮（大圆角白卡、宽留白、灰底 + 紫强调）。v2「色卡簿」把这套工具当成一本可撕的色卡簿：三库各有一枚编码色，配方是三张能扇开的色片。视觉系统只做四件事——给编号、给编码色、给发丝线、给密度；不做装饰。

本文件是 v2 的视觉权威。v1 的样式仍在 `src/index.css` 与 shadcn 默认 token 里，作为被替换的旧世界，不再新增规则。

## Colors

三阶中性 + 三枚编码色，没有第四种颜色。编码色是**数据色**，不是装饰色。

- **ink `#101215`**：文字、实心按钮、选中方点、被选中的滑块。
- **mid `#5B6169`**：次级文字、标签、编号、未选状态。
- **hair `#D6D9DE`**：唯一的线。1px，永不 2px。
- **ground `#F1F2F4`**：内容区地面。
- **paper `#FFFFFF`**：轨道、顶栏、卡片、色片。
- **wash `#E9EBEE`**：hover / 选中底、色片里的缩略图占位。
- **pose-blue `#1F4BD8`**、**costume-red `#E2432A`**、**portrait-amber `#E8A317`**：三库编码。只允许出现在：色片顶沿 4px、侧栏三色片、计数、图例。**禁止**做整卡底色、禁止做图标填充、禁止同时出现两枚以上。

Named rule — **编码色不当地板**：一屏里三枚编码色同时出现时，它们的面积总和不得超过屏幕的 3%。

## Typography

两族：等宽（编号、标签、版本、数字）+ Inter（正文、导航、按钮）。中文回落 PingFang SC / 微软雅黑。

- **label**：10px / 0.16em / 等宽 / 全大写。用于分组名、`配方扇`、`版本`、图例。
- **micro**：11px / 0.06em / 等宽。分段控件、微型编号、`10.5px` 计数位（等宽族允许 10–11.5px 区间）。
- **brand**：15px / 700 / 0.14em / 等宽。`WUHOOK-MPOSE`。
- **body**：13px / 1.55。卡片正文、说明。
- **small**：12px / 1.5。次要说明、表格注脚。
- **nav**：12.5px / 1.3。侧栏条目；选中时 600。
- **title**：22px / 600 / -0.01em。页面标题（PageHeader）。
- **stat**：26px / 600 / 等宽 / tabular。统计块数值。
- **数字一律 `font-variant-numeric: tabular-nums`**：1,439 / 3,224 / 1,499 必须能上下对齐。

Named rule — **字距代替字号**：需要"更响"时先加字距（0.12–0.2em）与 600 字重，不减字号、不加粗到 800 之外。

## Layout

- 外壳：`216px` 轨道 + 内容列；顶栏 `92px` 固定，内容区 `padding: 20px 24px 40px`。
- 网格：8px 基准；卡片内间距 16px；色片 72×50，错位叠放的三张占 232×64。
- 密度：一屏（900px 高）在合成台要放下「配方 3 张 + 素材 8 张 + 参数 5 行」；图库页每行 4 张卡。留白只出现在区块之间，不出现在卡片内部。
- 断点：≥1280 显示完整轨道；<1024 轨道收成 56px 图标条（只留方点与数字）。

## Elevation & Depth

**没有投影层级。** 深度只由两样东西表达：1px 发丝线与 paper/ground 的明度差。

- 色片：`box-shadow: 0 1px 0 rgba(16,18,21,.06)` —— 唯一的"影子"，作用是让叠放的片子能分出前后。
- 顶栏与轨道：不投影，用底部/右侧 1px hair 线与内容区隔开。
- 弹层（选图、参数抽屉）：paper 底 + 1px hair 边 + 全屏 60% ink 遮罩，无模糊、无大圆角。

Named rule — **线不加倍**：两张卡相邻时只画一条线（共享边框），不允许出现 2px 的双线。

## Shapes

- 圆角只有 **2px**（色片、按钮、输入、卡片、弹层一致）。胶囊、8px 以上圆角一律不用。
- 例外（迁移遗留）：v1 的胶囊控件（`.rounded-full`）在标签页、分页器里仍存在，改造时逐个换成 2px 方框；不属于本系统的合法圆角。
- 图标位用 **7px 方点**（侧栏）与 **4px 细条**（色片顶沿）替代图标库，保持"印刷"感。
- 选中态 = `wash` 底 + 600 字重 + 方点变 ink；不描边、不加左边条。

## Components

**侧栏条目**：7px 方点 + 12.5px 文字 + 右侧可选计数（等宽）。hover 换底不改布局；选中 `wash` 底。

**配方扇**：三张 72×50 色片，left 0 / 78 / 156，top 8 / 4 / 10，依次压叠（人像在最上）。每张顶沿 4px 编码色，左下一个 26×20 的 `wash` 缩略位，右下一行 10px 编号，超长用省略号。未选时编号位写 `未选`、顶沿仍是灰 `hair`。

**实心键**：`ink` 底 + `paper` 字 + 2px 圆角 + 10/18 内距 + 600 字重。整屏只允许一个实心键（当前是「进合成台」）。

**幽灵键**：`paper` 底 + 1px `ink` 边 + 同尺寸。次级动作。

**徽标**：1px `hair` 边 + 10px 等宽标签（`V2 预览 · 1118a-v2`）。不用彩色底。

**空状态**：不画虚线大框；一行 13px `mid` 文字 + 一个幽灵键即可。

## Do's and Don'ts

- ✅ 编号（`PT-1499` / `CS-3224` / `PS-0831`）始终可见——配方要能复现。
- ✅ 选中、hover、计数都用 `wash` 与字重表达。
- ✅ 数字等宽、可对齐。
- ❌ 不用编码色做卡片底色或图标填充。
- ❌ 不用投影做层级，不用 4px 以上圆角。
- ❌ 不在卡片里塞第二个强调色按钮。
- ❌ 不用图标库铺满侧栏；方点优先。

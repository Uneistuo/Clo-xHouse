# 「裁间」商家管理后台 · Web 端设计规范提示词（动态版）

> 目标：按 v1.19.0 归档版 Web 管理后台的视觉与交互体系，生成一个**真正可用的动态管理后台**——能登录、能按店铺鉴权、能调用真实 API 完成商品 / 开单 / 订单 / 会员 / 店铺管理，而不是静态截图页。
>
> 来源：`archive/web-admin-v1.19.0/`（v1.19.0 归档实现）、`docs/DESIGN-SPEC-WEB.md`、小程序 `styles/tokens.wxss`。
>
> 适用：与微信小程序共用同一后端与同一套店铺数据的商家 Web 管理端（桌面优先，≤768px 可用）。

---

## 0. 使用方式（这一段不是提示词）

1. 把 **第 1 节到第 15 节** 整段复制给 AI，替换第 2 节与附录 C 中的 `{{占位符}}`。
2. 需要快速生成时，用 **附录 A · 精简版**。
3. 需要逐项验收时，用 **第 14 节 · 验收清单**。
4. 需要对接现有后端时，把 **附录 B · API 契约** 一并提供，避免 AI 臆造接口。

---

## 1. 角色

你是一名资深 B 端前端工程师与设计系统实践者，熟悉收银 / 进销存 / CRM 类后台。你交付的页面必须同时满足三件事：

1. **视觉与「裁间」小程序同源**：蓝紫主色、暖橙点缀、清透玻璃、Soft UI。
2. **信息密度适合桌面操作**：表格、筛选、批量动作、键盘快捷键、弹窗表单。
3. **数据是活的**：所有列表、统计、详情来自真实 API；有加载、空、错误、无权限、会话过期等完整状态。

不要输出静态假数据页面。允许提供 `mock` 开关用于无后端演示，但默认必须走真实接口。

## 2. 任务与输入

为 **{{产品名}}** 生成 Web 商家管理后台（单页应用）。

- 产品定位：{{一句话定位，例如「服装门店的进销存与收银系统」}}
- 使用者：店主（owner）、店员（staff）、平台管理员（platform）
- 终端：桌面浏览器优先（≥1280px），兼容平板与手机浏览器（≤768px 导航转为顶部横条）
- 必须包含的页面：登录 / 注册、店铺初始化（创建或店铺码加入）、仪表盘、商品管理、开单收银、订单管理、会员管理、店铺管理、平台管理（仅平台管理员）
- 数据来源：{{后端基址}}，与微信小程序共用同一套接口与数据
- 技术模式（二选一）：
  - **A（默认，推荐）零构建**：原生 HTML + CSS + ES Modules，无 npm 依赖、无打包步骤，可直接部署到静态托管。
  - **B 框架模式**：若指定 Vue / React，必须保留本文全部设计令牌、组件规格、路由与交互行为，仅替换渲染层。
- 语言：简体中文；金额单位「元」，数量单位「件」，时间按后端返回的东八区时间直接展示。

## 3. 设计定位（必须命中）

**设计语言：Glassmorphism × Soft UI —— 清透质感 × B 端效率。**

| 维度     | 要求                                                               |
| -------- | ------------------------------------------------------------------ |
| 气质     | 轻盈、干净、可信、操作感强；是「每天要用的工具」，不是营销页       |
| 底色     | 浅蓝灰渐变纸面 + 两团固定光晕（左上蓝紫、右下暖橙），不抢内容      |
| 品牌色   | 主色 `#7b8cf7`（hover `#6675e8`），暖橙 `#f2a57c`；暖色只做点缀    |
| 材质     | 五档玻璃：Wash / Standard / Dense / Hero / Overlay；描边为半透明白 |
| 布局     | 左侧 220px 玻璃侧边栏（可折叠 64px）+ 主内容区（max 1280px）       |
| 组件     | 胶囊按钮、18px 圆角卡、12px 圆角输入框、胶囊状态徽标、深色 Toast   |
| 动效     | 150 / 220 / 350ms；位移 1–3px；弹窗弹簧入场；不做夸张弹跳          |
| 与小程序 | 同一套色彩与语义；Web 圆角约为小程序 rpx 的 0.5 倍，单位用 px      |

**一句话画面**：浅蓝灰渐变背景上浮着两团极淡光晕，左侧半透明玻璃侧边栏分组排列着线性图标导航，右侧是细白描边的玻璃卡片与高密度表格，主按钮是蓝紫渐变的胶囊。

## 4. 设计令牌（硬约束）

组件内禁止写死颜色、圆角、阴影、动效时长；只能引用以下变量。深色模式只覆盖语义变量，不写第二套组件样式。

```css
:root {
  color-scheme: light;

  /* 基底 */
  --bg-app: #f3f5fa;
  --bg-gradient: linear-gradient(180deg, #f7f8fc 0%, #eef1f8 100%);
  --bg-card: rgba(255, 255, 255, 0.68);
  --bg-card-strong: rgba(255, 255, 255, 0.86);
  --bg-subtle: rgba(255, 255, 255, 0.46);
  --bg-overlay: rgba(255, 255, 255, 0.82);

  /* 表面层级 */
  --surface-wash: rgba(255, 255, 255, 0.4);
  --surface-hover: rgba(255, 255, 255, 0.5);
  --surface-hover-strong: rgba(255, 255, 255, 0.78);
  --surface-input: rgba(255, 255, 255, 0.55);
  --surface-input-focus: rgba(255, 255, 255, 0.8);
  --sidebar-bg: rgba(255, 255, 255, 0.4);
  --sidebar-brand-bg: rgba(255, 255, 255, 0.28);
  --sidebar-user-bg: rgba(255, 255, 255, 0.24);
  --sidebar-width: 220px;
  --sidebar-collapsed-width: 64px;
  --main-max-width: 1280px;
  --main-padding-x: 32px;
  --auth-card-bg: rgba(255, 255, 255, 0.62);
  --placeholder-grad: linear-gradient(135deg, #eef0f9 0%, #f7f4f0 100%);
  --skeleton-lo: rgba(255, 255, 255, 0.5);
  --skeleton-hi: rgba(255, 255, 255, 0.85);
  --mask-bg: rgba(20, 25, 40, 0.32);
  --toast-bg: rgba(29, 34, 43, 0.86);
  --glow-primary: rgba(140, 150, 255, 0.32);
  --glow-primary-soft: rgba(140, 150, 255, 0.15);
  --glow-warm: rgba(255, 176, 140, 0.26);
  --glow-warm-soft: rgba(255, 176, 140, 0.12);

  /* 描边 */
  --glass-border: rgba(255, 255, 255, 0.72);
  --hairline: rgba(29, 34, 43, 0.06);
  --border: rgba(29, 34, 43, 0.08);
  --border-strong: rgba(29, 34, 43, 0.16);
  --divider: rgba(29, 34, 43, 0.06);
  --border-focus: var(--primary);

  /* 文字 */
  --text-1: #1d222b;
  --text-2: #5a6270;
  --text-3: #97a0ae;
  --text-placeholder: #b6bdc9;

  /* 品牌 */
  --primary: #7b8cf7;
  --primary-dark: #6675e8;
  --primary-hover: #6675e8;
  --primary-tint: rgba(123, 140, 247, 0.12);
  --warm: #f2a57c;
  --warm-tint: rgba(242, 165, 124, 0.16);

  /* 语义色 */
  --success: #3bae76;
  --success-tint: rgba(59, 174, 118, 0.12);
  --warning: #d69a3c;
  --warning-ink: #8a5f12;
  --warning-tint: rgba(214, 154, 60, 0.12);
  --danger: #e05d57;
  --danger-hover: #d95750;
  --danger-tint: rgba(224, 93, 87, 0.12);
  --info: #4c8fe8;
  --info-tint: rgba(76, 143, 232, 0.12);

  /* 模糊 */
  --blur-sm: 14px;
  --blur-md: 20px;
  --blur-lg: 26px;

  /* 圆角 */
  --radius-sm: 8px;
  --radius: 12px;
  --radius-card: 18px;
  --radius-hero: 22px;
  --radius-modal: 22px;
  --radius-input: 12px;
  --radius-pill: 999px;

  /* 阴影 */
  --shadow-xs: 0 1px 2px rgba(35, 45, 75, 0.04);
  --shadow-soft-1: 0 3px 10px rgba(35, 45, 75, 0.06);
  --shadow-soft-2: 0 7px 20px rgba(35, 45, 75, 0.08);
  --shadow-float: 0 12px 30px rgba(35, 45, 75, 0.12);
  --shadow-primary: 0 8px 18px rgba(123, 140, 247, 0.26);
  --inner-light: inset 0 1px 0 rgba(255, 255, 255, 0.85);

  /* 动效 */
  --duration-fast: 150ms;
  --duration-normal: 220ms;
  --duration-slow: 350ms;
  --ease-out: cubic-bezier(0, 0, 0.2, 1);
  --ease-spring: cubic-bezier(0.175, 0.885, 0.32, 1.275);
  --scale-press: 0.98;
  --transition:
    transform var(--duration-normal) var(--ease-out), opacity var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out), background-color var(--duration-normal) var(--ease-out);
}

:root[data-theme='dark'] {
  color-scheme: dark;

  --bg-app: #121722;
  --bg-gradient: linear-gradient(180deg, #161b28 0%, #0f131c 100%);
  --bg-card: rgba(30, 36, 52, 0.72);
  --bg-card-strong: rgba(30, 36, 52, 0.9);
  --bg-subtle: rgba(255, 255, 255, 0.06);
  --bg-overlay: rgba(26, 31, 45, 0.92);

  --surface-wash: rgba(255, 255, 255, 0.06);
  --surface-hover: rgba(255, 255, 255, 0.05);
  --surface-hover-strong: rgba(255, 255, 255, 0.1);
  --surface-input: rgba(255, 255, 255, 0.06);
  --surface-input-focus: rgba(255, 255, 255, 0.1);
  --sidebar-bg: rgba(18, 22, 32, 0.78);
  --sidebar-brand-bg: rgba(255, 255, 255, 0.03);
  --sidebar-user-bg: rgba(255, 255, 255, 0.03);
  --auth-card-bg: rgba(28, 34, 48, 0.78);
  --placeholder-grad: linear-gradient(135deg, #232a3b 0%, #2b3040 100%);
  --skeleton-lo: rgba(255, 255, 255, 0.06);
  --skeleton-hi: rgba(255, 255, 255, 0.14);
  --mask-bg: rgba(0, 0, 0, 0.58);
  --toast-bg: rgba(8, 10, 16, 0.92);
  --glow-primary: rgba(108, 124, 255, 0.2);
  --glow-primary-soft: rgba(108, 124, 255, 0.08);
  --glow-warm: rgba(255, 150, 110, 0.14);
  --glow-warm-soft: rgba(255, 150, 110, 0.06);

  --glass-border: rgba(255, 255, 255, 0.12);
  --hairline: rgba(255, 255, 255, 0.08);
  --border: rgba(255, 255, 255, 0.12);
  --border-strong: rgba(255, 255, 255, 0.22);
  --divider: rgba(255, 255, 255, 0.08);

  --text-1: #e8ecf5;
  --text-2: #aab3c5;
  --text-3: #7c879b;
  --text-placeholder: #5f6a7e;

  --primary: #8e9bff;
  --primary-dark: #aab4ff;
  --primary-hover: #aab4ff;
  --primary-tint: rgba(142, 155, 255, 0.16);
  --warm: #f2a57c;
  --warm-tint: rgba(242, 165, 124, 0.14);

  --success: #4cc78a;
  --success-tint: rgba(76, 199, 138, 0.14);
  --warning: #e2ac54;
  --warning-ink: #f0c674;
  --warning-tint: rgba(226, 172, 84, 0.14);
  --danger: #ef7670;
  --danger-hover: #f08a85;
  --danger-tint: rgba(239, 118, 112, 0.14);
  --info: #6aa6f5;
  --info-tint: rgba(106, 166, 245, 0.14);

  --shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.18);
  --shadow-soft-1: 0 3px 10px rgba(0, 0, 0, 0.25);
  --shadow-soft-2: 0 7px 20px rgba(0, 0, 0, 0.32);
  --shadow-float: 0 12px 30px rgba(0, 0, 0, 0.45);
  --shadow-primary: 0 8px 18px rgba(90, 105, 240, 0.3);
  --inner-light: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}
```

**使用规则**

- 文字只用 `--text-1 / -2 / -3`；正文 `--text-2`，标题与关键数据 `--text-1`，辅助信息 `--text-3`。
- 主色用于「当前态、关键数字、主按钮」；大面积区域只用 `--primary-tint`。
- 阴影只用四档（xs / soft-1 / soft-2 / float）；悬浮从 soft-1 升到 soft-2，弹层用 float。
- 圆角只用 `8 / 12 / 18 / 22 / 999`；输入框与导航项 12，卡片 18，弹窗与登录卡 22。
- 暗色下玻璃必须改用 `--bg-card` 系列；不能沿用浅色 `rgba(255,255,255,…)`。

## 5. 排版

| 层级       | 规格                                                        |
| ---------- | ----------------------------------------------------------- |
| 全局正文   | 14px / 行高 1.5；系统无衬线（PingFang SC、Microsoft YaHei） |
| 页面标题   | 20px / 700 / `letter-spacing: -0.2px` / 下间距 22px         |
| 卡片标题   | 18px / 700 / `-0.3px`（弹窗 `h3`）                          |
| 区块小标题 | 15–16px / 700                                               |
| 统计数字   | 28px / 800 / `--primary-dark` / `-0.5px`；单位 13px 常规    |
| 表头       | 12px / 600 / 大写 / `letter-spacing: .4px` / `--text-3`     |
| 表格正文   | 13.5px / `--text-2`                                         |
| 表单标签   | 13px / 500 / `--text-2`，与控件间距 7px                     |
| 辅助文字   | 12–13px / `--text-3`                                        |
| 徽标       | 11.5px / 600                                                |

**规则**

- 数字列（金额、数量、统计）建议加 `font-variant-numeric: tabular-nums`（扩展项），保证纵向对齐。
- 金额统一 `¥` 前缀，不写「元」；数量写「N 件」；时间直接展示后端字符串。
- 标题不使用纯黑；不使用斜体；中文不加字距。
- 表格中的次要信息（订单号、时间、SKU）用 `--text-3`，主信息用 `--text-1`。

## 6. 布局

### 6.1 应用骨架

```
.layout            display: flex; min-height: 100vh
.sidebar           width 220px; sticky top 0; height 100vh; z-index 50
                   background var(--sidebar-bg); blur(14px) saturate(140%)
                   border-right 1px var(--hairline); shadow-soft-1
.main              flex 1; min-width 0; width 100%; margin 0 auto
                   max-width 1280px; padding 26px 32px
.breadcrumb        12.5px; --text-3; margin-bottom 10px; min-height 18px
.page-title        20px/700; margin-bottom 22px
#view              页面内容挂载点
```

- 背景光晕用 `body::before / ::after` 固定定位：左上 420px 蓝紫径向、右下 380px 暖橙径向，`z-index: -1`，不用 `filter: blur()`。
- 页面切换给 `#app` 加 `.page-fade`：opacity 0→1 + translateY(6px)→0，220ms。
- 登录 / 初始化页不渲染侧边栏，整页居中卡片。

### 6.2 侧边栏

```
.brand              padding 20px 18px; 19px/700; 0.5px 字距; 底部分隔线
.brand-logo         32×32; radius 10px; 渐变 #8a9bf9→#b3a1fb; 白色「裁」字; 阴影
nav                  padding 14px 0; overflow-y auto
.nav-group-title     padding 10px 18px 4px; 11px/600; letter-spacing 1.5px; --text-3
nav a                padding 11px 16px; margin 2px 12px; radius 12px; 14px; gap 10px
                     color --text-2; hover 底 --surface-hover + --text-1
                     active：--primary-tint 底 + --primary-dark 字 + inset 0 0 0 1px 主色 16%
.side-user           padding 14px 18px; 顶部分隔线; 13px
.side-actions        flex; gap 8px; margin-top 12px（主题 / 折叠 / 退出）
```

分组固定为：**工作台**（首页）、**经营**（商品 / 开单 / 订单）、**客户**（会员）、**系统**（店铺 / 平台）。平台项仅 `isPlatform` 为真时出现。

**折叠态（仅 ≥769px）**：宽度 64px；隐藏品牌文字、分组标题、导航文字、用户信息；导航项居中；分组之间用分隔线；退出按钮只剩图标；折叠状态持久化。

### 6.3 响应式（唯一断点 768px）

```
≤768px：
  .layout             flex-direction: column
  .sidebar            width 100%; height auto; position static; 底部分隔线
  nav                 display flex; overflow-x auto; padding 8px 0
  nav a               radius pill; padding 11px 16px; 13px; nowrap
  .nav-group          display: contents；.nav-group-title 隐藏
  .side-user          flex 横排；隐藏折叠按钮
  .main               padding 18px 16px
  .billing-wrap       纵向；.cart-panel 宽度 100%; 取消 sticky
  .modal              width 92vw; padding 22px
  .auth-card          width 90vw; padding 32px 24px
```

## 7. 玻璃层级

| 层级     | 类名             | 背景               | 模糊 | 用途             |
| -------- | ---------------- | ------------------ | ---- | ---------------- |
| Wash     | `.glass-wash`    | `--surface-wash`   | 14px | 搜索框、弱化底   |
| Standard | `.glass-card`    | `--bg-card`        | 20px | 普通卡片、统计卡 |
| Dense    | `.glass-dense`   | `--bg-card-strong` | 无   | 密集表格、信息块 |
| Hero     | `.glass-hero`    | 蓝紫渐变 92%       | 26px | 登录卡、重点卡   |
| Overlay  | `.glass-overlay` | `--bg-overlay`     | 26px | 弹窗、浮层       |

统一加 `1px solid var(--glass-border)`；Standard 用 `shadow-soft-2 + inner-light`，Overlay 用 `shadow-float + inner-light`。

**降级**：`@supports not (backdrop-filter)` 或 `prefers-reduced-transparency: reduce` 时，玻璃退化为 `rgba(255,255,255,.94)` / `#fff`；暗色退化为 `#151b28 / #1b2130`。

## 8. 组件规范

### 8.1 按钮

| 类型   | 规格                                                                                                                                                                      |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 主按钮 | `linear-gradient(135deg,#8a9bf9,#b3a1fb)`；padding 9px 18px；14px/600；pill；`0 4px 12px rgba(123,140,247,.22)`；hover 上移 1px + `--shadow-primary`；active `scale(.98)` |
| 次按钮 | `.ghost`：`--bg-card` 底、`--primary-dark` 字、`--glass-border` 描边、`shadow-soft-1`；hover 底色变 `--surface-hover-strong`                                              |
| 小号   | `.small`：padding 6px 14px；12.5px                                                                                                                                        |
| 危险   | `.danger`：`linear-gradient(135deg,#e87872,#d95750)`；hover 阴影 `0 8px 18px rgba(224,93,87,.24)`                                                                         |
| 弱化   | `.light`：`--bg-subtle` 底、`--text-2` 字、无阴影                                                                                                                         |
| 禁用   | opacity .45；`cursor: not-allowed`；不做灰色重绘                                                                                                                          |
| 加载   | `.loading`：文字透明 + 16px 双色圆环 spinner（0.8s linear infinite），禁用点击                                                                                            |

图标与文字间距 7px；按钮内图标 14–16px；一屏最多一个主按钮。

### 8.2 卡片

```
.card        --bg-card 底；radius 18px；padding 22px；margin-bottom 20px
             border 1px --glass-border；shadow-soft-2 + inner-light
.stat-card   同卡但 padding 20px；.label 13px --text-2；.num 28px/800 --primary-dark
.g-item      开单商品卡：padding 14px；radius 18px；hover 上移 3px + 主色描边 34%
             图片 100%×115px；radius 12px；名称 13px 两行 40px；价格 15px/800
```

### 8.3 表单

```
input / select / textarea
  14px；padding 10px 14px；radius 12px；1px --border；--surface-input 底
  inset 0 1px 2px rgba(35,45,75,.04)；width 100%；outline none
  focus：描边 rgba(123,140,247,.45) + 3px rgba(123,140,247,.14) 外环
  error：描边 --danger；focus 外环 rgba(224,93,87,.1)
label.field    margin-bottom 16px
  .lbl         13px/500 --text-2；margin-bottom 7px
.form-error    12px --danger；margin-top 6px
.row           flex; gap 12px; 子项 flex 1; min-width 130px
```

校验必须前置：必填、长度、数字范围；错误显示在字段下方，提交时滚动到第一个错误。

### 8.4 表格

```
table          width 100%; border-collapse collapse
th             12px/600 大写 0.4px --text-3；padding 12px 10px；nowrap
td             13.5px --text-2；padding 12px 10px；底部 1px --hairline
tr:hover td    background --surface-hover
末行           border-bottom none
.t-center / .t-right 对齐工具类
```

表格外层必须包在 `.card` 内；操作列右对齐，按钮用 `.btn.small`；长文本省略并加 `title`。

### 8.5 状态徽标

```
.badge   inline-flex; gap 5px; padding 3px 10px; pill; 11.5px/600; nowrap
pending   待收款 → warning-tint + warning-ink
paid      已收款 → success-tint + success
done      待售后 → info-tint + info
cancelled 已取消 → bg-subtle + text-2
refunded  已售后 → danger-tint + danger
on / off  上架/下架 → success-tint / bg-subtle
```

状态字典必须与小程序一致：`pending / paid / done / cancelled / refunded`。

### 8.6 弹窗

```
.modal-mask   fixed inset 0; --mask-bg; blur(6px); z-index 200
              flex 居中; padding 24px
.modal        --bg-overlay; radius 22px; width 600px; max-width 94vw
              max-height 88vh; overflow-y auto; padding 28px
              border 1px --glass-border; shadow-float + inner-light; blur 26px
              入场 modalShow 350ms spring：scale(.96) translateY(10px) → 1/0
.modal h3     18px/700; margin-bottom 14px
.modal-actions flex 右对齐; gap 10px; margin-top 22px; padding-top 18px; 顶部分隔线
```

- 点击遮罩关闭；`Esc` 关闭；同一时间只允许一个弹窗与一个 Esc 监听。
- 必须 `role="dialog" aria-modal="true"`，打开后焦点移入第一个输入或主按钮，关闭后焦点归还触发元素。
- 确认框、输入框必须用自定义弹窗，禁止原生 `confirm()` / `prompt()`。

### 8.7 Toast 与成功光雾

```
.toast     fixed; top 24px; left 50%; 深色胶囊; 10px 22px; 14px; z-index 300
           translateY(-100px) → 0; 350ms ease-out; 2.4s 自动消失
.toast.err 红色渐变 #e87872→#d95750
```

成功反馈使用「光雾」：居中玻璃卡 + 绿色对勾 + 呼吸光晕 + 三颗粒子上浮；2.8s 自动关闭，点击立即关闭；必须 `role="status" aria-live="polite"`。用于开单成功、创建店铺等关键动作，普通保存用 Toast 即可。

### 8.8 骨架屏、空态、分页

```
.skeleton  1.2s 流光；高 16px（.h1 24 / .h2 20）；radius 6px
.empty     居中；padding 48px 20px；--text-3；1px 虚线 --border；radius 18px
.pager     flex 居中；gap 12px；margin-top 18px
           文案「第 x 页 / 共 y 页 · 共 n 条」；上一页 / 下一页按钮，边界禁用
```

空态必须写「下一步动作」，例如「今天还没有订单，去「开单」开始第一笔生意吧」，不能只写「暂无数据」。

### 8.9 其他

- 图标按钮：34×34 正圆，1px `--glass-border` 描边，`--bg-subtle` 底；hover 变 `--primary-tint` + `--primary-dark`；active `scale(.98)`。
- `kbd`：22px 最小宽、2px 下边框、圆角 5px、等宽 11.5px。
- 低库存数字用 `--warning-ink` + 700，不用红色。

## 9. 页面规范（视觉 + 数据行为）

### 9.1 登录 / 注册

- 居中 `auth-card`：宽 400px、max 92vw、padding 40px 32px、radius 22px、blur 26px。
- 标题「裁间」24px；副标题「管理后台 · 网页版」/「注册商家账号」13.5px `--text-3`，下间距 26px。
- 字段：账号（3–20 位字母/数字/下划线）、密码（6–32 位）；主按钮全宽 15px。
- 底部切换：「还没有账号？立即注册」/「已有账号？返回登录」。
- 提交：按钮 loading → 成功保存 token/admin → 有 `storeId` 去 `#/dashboard`，否则去 `#/setup`。
- 失败：保留输入，Toast 显示后端 message，密码框不清空焦点。

### 9.2 店铺初始化

- 同一张 `auth-card`：标题「加入店铺」，副标题说明「创建店铺或使用店铺码加入」。
- 上半：创建店铺（名称 ≤30 字）；下半：8 位店铺码加入（`.ghost` 按钮）；虚线分隔；底部「退出登录」。
- 成功后更新 token/admin，跳仪表盘；失败保留输入。

### 9.3 仪表盘

- 标题「今日概览」；统计卡网格 `repeat(auto-fit, minmax(210px,1fr))`、gap 14、下间距 22。
- 四张卡：今日销售额、今日订单数、待收款订单、在售商品（`x / 共 y 件`）。
- 「今日订单」卡：右上「查看全部 →」；表格 5 行：订单号、商品数、金额、状态徽标、时间；行可点开详情。
- 空态文案：「今天还没有订单，去「开单」开始第一笔生意吧」。
- 数据：`GET /api/stats/dashboard` + `GET /api/orders?range=today&page=1&pageSize=5`，可并行请求。

### 9.4 商品管理

- 工具栏：搜索（grow，min 170）、状态筛选、分类筛选、分类管理（ghost）、新增商品（主按钮）。
- 表格列：图片 46×46（radius 8）、名称、分类、价格、库存（低库存预警色）、状态徽标、操作（编辑 / 上下架 / 删除）。
- 分页 15 条/页；搜索 300ms 防抖，Enter 立即触发；筛选变化重置到第 1 页。
- 新增/编辑弹窗：名称、价格、库存、分类、图片（上传预览、可删除）、描述；必填校验；提交 loading；成功后关闭并刷新列表。
- 分类管理弹窗：列表 + 新增 + 重命名 + 删除（删除前确认，提示会影响商品归属）。
- 删除商品：确认弹窗写明「删除后不可恢复」。

### 9.5 开单收银（核心页）

- 双栏：左侧商品网格 `repeat(auto-fill, minmax(150px,1fr))`、gap 14；右侧购物车 340px、`sticky top 26px`。
- 商品卡：图片 115px 高、名称两行、价格、库存；点击加入购物车；分页 30 条 + 「加载更多」。
- 购物车行：名称、SKU、数量控制器（− / 数字 / +，按钮 26×26 radius 10）；数量最小 1、不超过库存；行底虚线。
- 合计行：左侧「合计」，右侧 24px/800 主色金额；顶部分隔线。
- 会员：手机号输入；失焦/输入后按后缀匹配（`POST /api/customer/match`），命中则显示会员卡与折扣提示；未命中可一键创建会员（`POST /api/customer`）。
- 备注、已收款勾选；「确认开单」全宽主按钮。
- 提交 `POST /api/orders`，成功 → 光雾「开单成功」+ 清空购物车 + 刷新今日数据；失败 → 保留购物车与表单，Toast 错误。
- 防重复提交：提交中禁用按钮；网络失败可重试且不重复建单（后端幂等或前端请求锁）。

### 9.6 订单管理

- 工具栏：搜索（订单号/手机号）、状态筛选、时间范围（全部 / 今天 / 近 7 天 / 本月）。
- 表格：订单号、件数、金额、状态、顾客、时间、操作；15 条/页。
- 详情弹窗：商品明细、合计、顾客、备注、时间线；底部动作按状态显示（收款、完成、取消、退款、打印小票）。
- 状态变更必须二次确认；成功后刷新列表与详情。
- 打印：`print.css` 隐藏侧边栏、工具栏、按钮，只留小票区域；打印按钮调用 `window.print()`。

### 9.7 会员管理

- 工具栏：搜索（手机号/姓氏）、新增会员。
- 表格：会员名、手机号、消费次数、累计金额、最近到店、操作（编辑 / 删除）。
- 新增/编辑弹窗：姓名、手机号（11 位校验）、备注；删除确认。
- 分页 15 条/页；搜索防抖。

### 9.8 店铺管理

- 店铺信息卡：店铺名、店主、成员数、创建时间。
- 店铺码：大字号等宽展示 + 复制按钮 + 重置按钮（确认后旧码失效）。
- 成员列表：用户名、角色、加入时间、移除（仅店主可操作，确认后执行）。
- 切换店铺（多店）：下拉或列表；切换后刷新全部数据与侧边栏店铺名。
- 解绑店铺：危险操作，输入店铺名确认后执行。

### 9.9 平台管理（仅平台管理员）

- 店铺列表：店铺名、店主、成员数、授权到期时间、状态。
- 授权时效设置：选择店铺 → 设置到期日 → 保存；到期店铺在列表中用 warning 徽标标记。
- 非平台管理员访问 `#/platform` 时重定向到仪表盘，不显示入口。

## 10. 动态能力（硬性要求）

> 这一节决定「是不是动态网页」。只做静态布局视为未完成。

### 10.1 路由与鉴权状态机

```
hash 路由：#/dashboard #/goods #/billing #/orders #/customers #/store #/platform #/setup

启动 / hashchange：
  无 token 或 admin        → 登录/注册页
  有 token 但无 storeId    → 店铺初始化页
  正常                     → 主框架 + 对应页面
  未知 hash                → 重定向 #/dashboard（replace，不产生历史堆积）
```

- 路由切换只重渲染 `#view`，侧边栏保持；当前项 `aria-current="page"`。
- 面包屑：`首页 / 当前页`，仪表盘只显示当前页。
- 刷新页面必须恢复登录态与当前路由；token 失效时回到登录页并提示。

### 10.2 API 客户端

```
api(path, { method='GET', data, form })
  headers: Authorization: Bearer <token>（有 token 时）
  data → JSON + Content-Type；form → FormData（不手动设 Content-Type）
  响应约定：{ code: 0, data } 成功；code !== 0 失败并带 message
  code === 1001 → 跳转 #/setup
  HTTP 401 → 清除登录态 → 回登录页 → Toast「登录已过期，请重新登录」
  网络错误 / 502 / 503 / 504 → 最多重试 3 次，间隔 1.5s（云托管冷启动）
  最终失败 → Toast 后端 message 或「网络错误，请稍后重试」，抛错给调用方
```

- 基址集中在 `config.js` 的 `BASE_URL`，不散落在页面里。
- 统一解包 `data`，页面不重复判断 `code`。
- 请求期间允许页面显示骨架/加载态；不要阻塞整个应用。

### 10.3 会话与权限

- `token`、`admin` 存 `localStorage`；启动时安全解析（`try/catch`），损坏则视为未登录。
- 平台权限：登录返回 `isPlatform` 则直接用；否则请求 `GET /api/platform/stores`，200 视为平台管理员，结果按 token 缓存，换号自动失效。
- 退出登录 / 401 时清除 `token`、`admin`、平台标记缓存。
- 前端隐藏无权限入口只是体验，不能替代后端鉴权。

### 10.4 渲染生命周期与竞态

每个页面遵循固定顺序：

```
1. 立即渲染页面骨架或「加载中…」
2. 并行请求所需数据（Promise.all）
3. 成功 → 渲染内容（有数据 / 空态）
4. 失败 → 渲染错误态（说明 + 重试按钮），保留页面标题与工具栏
5. 路由已切换 → 丢弃本次结果，禁止覆盖新页面
```

- 用「路由快照 / 请求序号」判断是否过期；不要用全局 loading 遮住整页。
- 全局错误边界：监听 `error` 与 `unhandledrejection`，1.5s 内只提示一次；应用为空时渲染「页面加载失败 + 重新加载」兜底页。
- 任何页面不得出现白屏；异常必须可恢复。

### 10.5 列表状态

- 每个列表维护 `{ keyword, status, categoryId, range, page, pageSize }`。
- 搜索 300ms 防抖；Enter 立即查询；筛选变化 `page = 1`。
- 分页按钮在首页/末页禁用；显示总页数与总条数。
- 操作成功后只刷新当前列表（或当前页），不整页 reload。
- 请求失败保留上一次数据，并给出可重试提示；不要清空成空态。

### 10.6 表单与提交

- 提交前做前端校验；错误定位到字段并聚焦第一个错误。
- 提交中按钮进入 loading 且禁用，防止重复提交。
- 成功后：Toast / 光雾 → 关闭弹窗 → 刷新数据；失败：保留用户输入。
- 数字输入做类型与范围校验（价格 ≥ 0、库存为整数、手机号 11 位）。
- 危险操作（删除、解绑、重置店铺码）必须二次确认并说明后果。

### 10.7 反馈与提示

- 普通成功/失败：顶部深色 Toast，2.4s。
- 关键成功：光雾卡，2.8s，可点击关闭。
- 确认/输入：自定义弹窗，返回 Promise，Esc 视为取消。
- 错误文案要说人话：`登录已过期，请重新登录`、`网络错误，请稍后重试`，不要直接抛后端堆栈。

### 10.8 图片与上传

- 上传走 `POST /api/upload`（FormData），成功后返回 URL；提交商品时保存 URL 数组/逗号串。
- 展示前归一化：`http(s)` 原样；`cloud://` 浏览器不可用 → 占位图并 `console.warn`；相对路径拼 `BASE_URL`。
- 列表图片 `loading="lazy"`；加载失败切换占位图；上传中显示进度/骨架。
- 占位图用 `--placeholder-grad` + 线性图标，不用破图。

### 10.9 打印

- `print.css`：`@media print` 隐藏侧边栏、工具栏、按钮、Toast；小票区域黑字白底、等宽字体、去掉阴影与圆角。
- 只打印当前订单小票；打印前确保详情已加载完成。

### 10.10 快捷键

| 快捷键         | 行为                 |
| -------------- | -------------------- |
| `Ctrl/Cmd + K` | 聚焦当前页搜索框     |
| `S`            | 聚焦搜索框（列表页） |
| `N`            | 新增商品（商品页）   |
| `Alt + 1~7`    | 切换左侧导航         |
| `?`            | 打开快捷键帮助弹窗   |
| `Esc`          | 关闭弹窗 / 菜单      |

输入框聚焦时禁用单键快捷键；`?` 与 `Esc` 除外。

### 10.11 主题与偏好

- `data-theme="light|dark"`；键名 `cj-theme`；无记录时跟随系统；首屏内联脚本防闪白。
- 切换时同步 `<meta name="theme-color">`（`#F3F5FA` / `#121722`）与按钮 `aria-label`。
- 侧边栏折叠键名 `cj-sidebar-collapsed`；`aria-expanded` 同步。
- 监听 `storage` 事件，多标签页同步主题与折叠状态。

### 10.12 安全

- 所有来自接口的字符串进入 `innerHTML` 前必须 `esc()` 转义（`& < > " '`）。
- token 只放 `Authorization` 头，不放 URL、不打印日志。
- 不使用 `eval` / `new Function`；不引入来路不明的 CDN 脚本。
- 权限菜单与路由双重校验；后端仍是最终鉴权方。

### 10.13 性能

- 列表分页 15 条（开单 30 条），不一次性拉全量。
- 独立请求用 `Promise.all` 并行；搜索防抖 300ms。
- 首屏先骨架后内容；避免布局抖动（图片固定尺寸）。
- 事件用委托绑定到容器，页面重渲染后不重复绑定。
- 页面模块按需 `import()`（框架模式）或按路由拆文件（原生模式）。

### 10.14 PWA 与错误边界（增强项）

- `manifest.json` + Service Worker 离线外壳，仅在 HTTPS / localhost 注册；注册失败不影响主流程。
- 全局错误边界 + 兜底重载页；同一错误 1.5s 内不重复 Toast。

## 11. 动效

| 动效        | 参数                                            | 场景          |
| ----------- | ----------------------------------------------- | ------------- |
| `pageFade`  | opacity 0→1；translateY(6px)→0；220ms ease-out  | 路由切换      |
| `modalShow` | scale(.96) translateY(10px) → 1/0；350ms spring | 弹窗入场      |
| `spin`      | 0.8s linear infinite                            | 按钮 loading  |
| `skeleton`  | 背景位移 200%→-200%；1.2s infinite              | 骨架屏        |
| Toast       | translateY(-100px)→0；350ms ease-out            | 通知          |
| `glow-in`   | scale(.85) translateY(10px) → 1/0；350ms spring | 光雾成功卡    |
| `glow-pop`  | 对勾 scale(.4)→1.12→1                           | 光雾图标      |
| 卡片 hover  | translateY(-1~3px)；阴影 soft-1 → soft-2        | 按钮 / 商品卡 |

- 只动 `transform / opacity / box-shadow / background-color`。
- 单次动效 ≤ 400ms；不使用弹跳、旋转超过 10°、缩放超过 1.12。
- `prefers-reduced-motion: reduce`：全部 transition/animation 关闭，按压不缩放。

## 12. 无障碍与降级

- 焦点：`:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px }`，禁止全局 `outline: none`。
- 图标按钮必须有 `aria-label` + `title`；装饰图标 `aria-hidden="true"`。
- 弹窗 `role="dialog" aria-modal="true"`，标题用 `aria-labelledby`；Esc 关闭；焦点管理见 8.6。
- Toast / 光雾 `role="status" aria-live="polite"`；错误 Toast 可加 `aria-live="assertive"`。
- 导航当前项 `aria-current="page"`；折叠按钮 `aria-expanded`；菜单按钮 `aria-controls`。
- 表格 `th scope="col"`；表单 `label for` 或包裹式 label；错误文案与字段 `aria-describedby` 关联。
- 三色降级：
  - `prefers-reduced-transparency: reduce` → 玻璃变纯色。
  - `prefers-reduced-motion: reduce` → 动画全关。
  - `prefers-contrast: more` → 文字加深、描边实心（浅色与暗色各一套变量覆盖）。
  - `@supports not (backdrop-filter)` → 高不透明度兜底。
- 触控目标 ≥ 34×34px；移动端导航项 ≥ 40px 高。
- 键盘可完成：登录 → 导航 → 搜索 → 打开弹窗 → 表单提交 → Esc 关闭。

## 13. 技术约束与文件结构

**模式 A（默认，零构建）**

```
web-admin/
├── index.html            # #app / #toast / #modal-root / #glow-root
├── icons.css             # 图标字体（与小程序同源生成）
├── manifest.json
├── sw.js
├── styles/
│   ├── base.css          # token + 重置 + 背景光晕 + pageFade
│   ├── theme.css         # 暗色变量覆盖 + 暗色表面修正
│   ├── layout.css        # 侧边栏 / 主区 / 面包屑 / 折叠
│   ├── components.css    # 玻璃 / 按钮 / 表单 / 表格 / 弹窗 / Toast / 光雾
│   ├── pages.css         # 登录 / 仪表盘 / 商品 / 开单
│   ├── responsive.css    # 768px 断点 + 无障碍降级
│   └── print.css         # 小票打印
└── js/
    ├── app.js            # 入口 + 错误边界 + PWA
    ├── config.js         # BASE_URL / 状态字典 / 导航
    ├── bus.js            # rerender 事件总线
    ├── store.js          # 登录态 + api 封装 + 重试
    ├── theme.js          # 主题 / 折叠 / 多标签同步
    ├── shortcuts.js      # 全局快捷键
    ├── ui.js             # Toast / Modal / confirm / prompt / loading / 光雾
    ├── utils.js          # $ / $$ / esc / fixImg / debounce / sleep
    └── pages/            # dashboard / goods / billing / orders / customers / shop / platform
```

**模式 B（框架）**：保留同样的模块职责与页面拆分，API 客户端、鉴权状态机、设计令牌不得改写。

**通用约束**

- CSS 加载顺序：`base → theme → layout → components → pages → responsive → print → icons`。
- 命名：轻量 BEM（`.g-item`、`.cart-line`、`.cl-name`、`.is-active`），状态类统一 `is-*`。
- 不使用 UI 框架默认皮肤；不引入第二套图标风格；不使用 emoji 图标。
- 所有金额、数量、订单号、店铺码使用等宽字体或 `tabular-nums`。

## 14. 交付物与验收清单

**交付物**

1. 可运行的动态应用（源码 + 启动/部署说明）。
2. 页面清单与路由表；接口对接说明（基址、鉴权、错误码）。
3. 设计令牌与组件清单；与小程序状态字典的映射说明。
4. 已知限制与扩展项说明。

**视觉与结构**

- [ ] 侧边栏 220px / 折叠 64px，主区 max 1280px、padding 26px 32px。
- [ ] 五档玻璃均按规范使用，暗色下玻璃改为深色表面。
- [ ] 圆角只用 8/12/18/22/999；按钮为胶囊；卡片 18px。
- [ ] 页面标题 20px/700；统计数字 28px/800；表头 12px 大写。
- [ ] ≤768px 导航变顶部横向滚动，主区内边距 18px 16px，无横向滚动。

**动态行为**

- [ ] 未登录 → 登录页；已登录未绑店 → 初始化页；正常 → 主框架。
- [ ] 刷新后保持登录态与当前路由；401 自动清会话并回登录页。
- [ ] 所有列表来自真实 API，具备加载 / 空 / 错误 / 重试状态。
- [ ] 搜索 300ms 防抖；筛选重置页码；分页边界正确。
- [ ] 新增 / 编辑 / 删除 / 上下架 / 状态流转均调用真实接口，成功后刷新。
- [ ] 开单可加购、改数量、匹配会员、提交订单、清空购物车并触发光雾。
- [ ] 表单有字段级校验、提交 loading、防重复提交、失败保留输入。
- [ ] 删除 / 解绑 / 重置店铺码有二次确认并说明后果。
- [ ] 路由快速切换时旧请求不会覆盖新页面。
- [ ] 网络错误 / 502/503/504 自动重试，最终失败有可读提示。

**交互与质量**

- [ ] 主题切换持久化、跟随系统、多标签同步、首屏不闪白。
- [ ] 快捷键 `Ctrl/Cmd+K`、`S`、`N`、`Alt+1~7`、`?`、`Esc` 可用。
- [ ] 弹窗焦点管理、Esc 关闭、点击遮罩关闭；无原生 confirm/prompt。
- [ ] 所有接口字符串经 `esc()` 转义；控制台无报错。
- [ ] 打印只输出小票内容；暗色模式下打印仍为白底黑字。
- [ ] Lighthouse 可访问性 ≥ 90，键盘可完成主要流程。

## 15. 禁止项

- ❌ 只做静态假数据页面，或把接口写死在前端。
- ❌ 用 `alert / confirm / prompt` 原生弹窗。
- ❌ 登录态放内存导致刷新即退出；token 拼进 URL。
- ❌ 列表一次性拉全量；无分页、无防抖、无空态。
- ❌ 表单无校验、无 loading、可重复提交。
- ❌ 组件里写死颜色 / 圆角 / 阴影，绕过 token。
- ❌ 暗色模式简单反色，或玻璃在暗色下仍是白色半透明。
- ❌ 引入 Tailwind / Bootstrap / 第二套图标库覆盖品牌视觉。
- ❌ 大面积紫色渐变铺底、彩色发光描边、夸张弹跳动效。
- ❌ 接口报错直接 `innerHTML` 输出后端 message 而不转义。

---

## 附录 A · 精简版提示词

> 快速生成时复制这一段。

请生成「裁间」商家管理后台 Web 端（动态单页应用，与微信小程序共用后端），零构建原生 HTML/CSS/ES Modules，桌面优先，≤768px 可用。

**视觉**：浅蓝灰渐变底 `#f3f5fa` + 左上蓝紫 / 右下暖橙固定光晕；主色 `#7b8cf7`，暖橙 `#f2a57c`；玻璃五档（Wash 14px / Standard 20px / Dense 无 / Hero 26px / Overlay 26px）；卡片 `rgba(255,255,255,.68)` + 1px 半透明白描边 + 轻阴影 + 18px 圆角；主按钮蓝紫渐变胶囊（9px 18px，hover 上移 1px）；输入框 12px 圆角、聚焦主色外环；暗色用 `data-theme="dark"` 覆盖语义变量。

**布局**：左侧 220px 玻璃侧边栏（可折叠 64px，分组：工作台/经营/客户/系统）+ 主区 max 1280px、padding 26px 32px；面包屑 + 20px 页面标题；≤768px 侧边栏变顶部横向滚动导航。

**页面**：登录/注册、店铺初始化、仪表盘（4 统计卡 + 今日订单）、商品（搜索/筛选/分页/新增编辑/上下架/删除/分类）、开单（商品网格 + 340px sticky 购物车 + 会员匹配 + 提交）、订单（筛选/详情/状态流转/打印）、会员、店铺（店铺码/成员/切换）、平台（仅管理员）。

**动态要求**：Hash 路由 + 鉴权状态机（无 token→登录；无 storeId→初始化；否则主框架）；API 封装带 Bearer token、`{code:0,data}` 解包、401 清会话、1001 跳初始化、502/503/504 重试 3 次×1.5s；每页「骨架→数据→空态/错误重试」；搜索 300ms 防抖、筛选重置页码、分页 15 条（开单 30）；表单校验 + 字段错误 + 提交 loading + 防重复；删除二次确认；Toast 2.4s、关键成功用光雾卡；主题/折叠持久化 + 多标签同步；快捷键 Ctrl/Cmd+K、S、N、Alt+1~7、?、Esc；所有接口字符串 `esc()` 转义；错误边界防白屏。

**禁止**：静态假数据、原生弹窗、全量拉取、写死色值、暗色反色、引入 UI 框架皮肤。

## 附录 B · API 契约（v1.19.0 归档版）

| 域   | 方法与路径                      | 说明                                      |
| ---- | ------------------------------- | ----------------------------------------- |
| 鉴权 | `POST /api/auth/login`          | `{username,password}` → `{token,admin}`   |
| 鉴权 | `POST /api/auth/register`       | 同上                                      |
| 店铺 | `POST /api/store/create`        | `{storeName}` → 新 token/admin            |
| 店铺 | `POST /api/store/bind`          | `{code}` 8 位店铺码                       |
| 店铺 | `GET /api/store/info`           | 店铺信息 + 成员                           |
| 店铺 | `POST /api/store/code`          | 重置店铺码                                |
| 店铺 | `POST /api/store/switch`        | `{storeId}` 多店切换                      |
| 店铺 | `POST /api/store/member/remove` | `{memberId}`                              |
| 店铺 | `POST /api/store/unbind`        | 解绑当前店铺                              |
| 统计 | `GET /api/stats/dashboard`      | 今日销售/订单/待收款/在售商品             |
| 商品 | `GET /api/goods`                | `page,pageSize,keyword,status,categoryId` |
| 商品 | `GET/PUT/DELETE /api/goods/:id` | 详情 / 更新 / 删除                        |
| 商品 | `POST /api/goods`               | 新增                                      |
| 商品 | `PUT /api/goods/:id/status`     | 上下架                                    |
| 分类 | `GET/POST /api/category`        | 列表 / 新增                               |
| 分类 | `PUT/DELETE /api/category/:id`  | 重命名 / 删除                             |
| 上传 | `POST /api/upload`              | FormData 图片                             |
| 订单 | `GET /api/orders`               | `page,pageSize,range,status,keyword`      |
| 订单 | `GET /api/orders/:id`           | 详情                                      |
| 订单 | `POST /api/orders`              | 开单                                      |
| 订单 | `PUT /api/orders/:id/status`    | `{status}` 状态流转                       |
| 订单 | `POST /api/orders/:id/:act`     | 收款 / 完成 / 取消 / 退款等动作           |
| 会员 | `GET /api/customer/list`        | `page,pageSize,keyword`                   |
| 会员 | `GET /api/customer/exists`      | `?phone=`                                 |
| 会员 | `POST /api/customer/match`      | `{suffix}` 手机号后缀匹配                 |
| 会员 | `POST /api/customer`            | 新增                                      |
| 会员 | `PUT/DELETE /api/customer/:id`  | 更新 / 删除                               |
| 平台 | `GET /api/platform/stores`      | 200 = 平台管理员；同时返回店铺列表        |

响应统一 `{ code, message, data }`；`code === 0` 成功；`code === 1001` 未绑定店铺；HTTP 401 会话失效。

## 附录 C · 变量清单

| 变量             | 说明                 | 示例                           |
| ---------------- | -------------------- | ------------------------------ |
| `{{产品名}}`     | 后台名称             | 裁间 · 管理后台                |
| `{{一句话定位}}` | 产品为谁解决什么问题 | 服装门店的进销存与收银         |
| `{{后端基址}}`   | API Base URL         | `https://…tcloudbase.com`      |
| `{{技术模式}}`   | A 零构建 / B 框架    | A                              |
| `{{页面范围}}`   | 必须实现的页面       | 登录、仪表盘、商品、开单、订单 |
| `{{主题键}}`     | 主题持久化键         | `cj-theme`                     |
| `{{折叠键}}`     | 侧边栏持久化键       | `cj-sidebar-collapsed`         |
| `{{品牌字}}`     | 侧边栏 Logo 单字     | 裁                             |

---

_设计规范提示词（Web 管理后台 · 动态版）v1.0 | 2026-11-29_  
_基于 `archive/web-admin-v1.19.0` 与 `docs/DESIGN-SPEC-WEB.md` 提炼；修改设计令牌或接口契约时请同步更新本文件。_

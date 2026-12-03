# 服装店管理系统

简体中文 | [English](README.en.md)

服装零售门店进销存 / 收银管理系统，包含 **微信小程序客户端**、**Web 管理后台** 与 **Node.js 后端服务** 三部分。

> 在线展示页：<https://uneistuo.github.io/Clo-xHouse/>

## 页面预览

<p align="center">
  <img src="docs/screenshots/desktop-light.png" alt="桌面端展示页，浅色主题" width="420" />
  <img src="docs/screenshots/desktop-dark.png" alt="桌面端展示页，深色主题" width="420" />
</p>
<p align="center">
  <img src="docs/screenshots/mobile-light.png" alt="移动端展示页，浅色主题" width="200" />
  <img src="docs/screenshots/mobile-dark.png" alt="移动端展示页，深色主题" width="200" />
</p>

![功能 Bento 布局](docs/screenshots/desktop-features.png)

## 功能特性

### 小程序端

- **账号体系**：账号密码自由注册登录，JWT 登录态持久化
- **店铺管理**：创建店铺（店主上限 3 家）、凭店铺码加入、多店切换、成员管理、重置店铺码
- **商品管理**：商品列表搜索、上下架、颜色 / 尺码 SKU 组合、库存管理、分类拖拽排序
- **开单收银**：选规格组购物车、开单自动扣库存（事务保证）、订单流转（待收款 → 已收款 → 已完成）、取消 / 售后自动归还库存
- **经营看板**：今日销售额、订单数、待收款、商品在售统计、最近单据及今日待办（待收款 / 低库存 / 会员生日，右上角入口 + 居中模态框集中处理）
- **蓝牙打印**：ESC/POS 小票打印机配对、连接、测试打印与补打小票（内置 UTF-8 → GBK 编码表支持中文）
- **平台管理**：平台管理员控制各店铺"开单"功能的授权时效（白名单）

### 项目展示页（GitHub Pages）

`web/` 现为项目介绍展示页：Hero 产品预览、功能 Bento、三端预览、系统架构、工程亮点、快速开始与版本路线图。纯静态、零构建、支持明暗主题与 PWA 安装。原 Web 管理后台已完整归档至 `archive/web-admin-v1.19.0/`。

### 后端服务

- Express + MySQL（mysql2 连接池），bcrypt 密码加密，JWT 鉴权
- 三级中间件守卫：登录鉴权（auth）→ 店铺绑定（requireStore）→ 平台权限（requirePlatform）
- 图片上传：multer 接收（限制 5MB 与 JPG/PNG/WebP），可配置腾讯云 COS，否则落本地磁盘
- 建库建表自动迁移（`schema.sql`），查询索引幂等补全
- 安全与可观测：登录/注册频率限制、CORS 白名单、错误脱敏、pino 结构化日志、增强健康检查、优雅关闭
- 接口文档：Swagger UI（`/api-docs`）；集成测试：jest + supertest（`npm test`）

## 角色体系

| 角色       | 权限                               |
| ---------- | ---------------------------------- |
| 平台管理员 | 查看全部店铺，设置各店开单授权时效 |
| 店主       | 创建 / 管理多家店铺、店铺码、成员  |
| 店员       | 凭店铺码加入店铺，开单收银         |

## 目录结构

```
├── app.js / app.json / app.wxss    # 小程序全局入口与配置
├── pages/                          # 小程序页面
│   ├── index/                      # 首页仪表盘
│   ├── login/                      # 登录 / 注册
│   ├── store/                      # 店铺管理（多店切换）
│   ├── goods/ goods-edit/ category/# 商品与分类管理
│   ├── billing/                    # 开单收银
│   ├── orders/ order-detail/       # 订单列表与详情
│   ├── printer-pair/               # 蓝牙打印机配对
│   └── platform/                   # 平台管理（开单授权）
├── utils/                          # 工具模块（核心工具已迁移 TypeScript）
│   ├── api.ts                      # 请求封装（Token / 401 / 自动重试）
│   ├── util.ts                     # 金额格式化、状态文案等
│   ├── dialog.ts                   # 对话框与提示（Promise 化）
│   ├── escpos.js gbk.js printer.js receipt.js   # ESC/POS 蓝牙打印
│   └── theme.js                    # 主题换肤
├── components/navigation-bar/      # 自定义导航栏组件
├── web/                            # 项目展示页（静态单页，零构建）
│   ├── index.html                  # 展示页入口（Hero / 功能 / 预览 / 架构 / 路线图）
│   ├── manifest.json sw.js         # PWA 清单与 Service Worker
│   ├── js/main.js                  # 主题、导航、Tabs、滚动进场与复制
│   ├── styles/                     # tokens/base/layout/components/animations 五层样式
│   └── assets/                     # PWA 图标与 favicon
├── archive/web-admin-v1.19.0/      # 原 Web 管理后台完整备份（不参与部署）
├── styles/icons.source.json        # Web 与小程序共享的图标源
├── scripts/build-icons.js          # 图标生成 / 校验脚本
├── scripts/build-pwa-icons.js      # PWA 图标生成脚本
├── backend/                        # Node.js 后端
│   ├── server.js config.js db.js   # 服务入口 / 配置 / 数据库
│   ├── swagger.js                  # Swagger/OpenAPI 文档生成（/api-docs）
│   ├── schema.sql                  # MySQL 表结构
│   ├── routes/                     # 业务路由（auth/store/goods/orders/...）
│   ├── middleware/                 # 鉴权与权限守卫
│   ├── utils/logger.js             # pino 结构化日志
│   ├── test/                       # jest + supertest 集成测试
│   └── Dockerfile                  # 云托管部署镜像
├── docs/optimization-plan.md       # 项目优化方案与完成情况
├── docs/screenshots/               # README 展示截图（桌面 / 移动 / 明暗）
└── .github/workflows/              # CI/CD 工作流
```

> 注：`.json` 配置文件因格式限制无法包含注释，各文件用途见对应模块的同名 `.js` / `.wxml` 文件头注释。

## 快速开始

### 后端（本地开发）

```bash
cd backend
npm install            # 或 Windows 下双击 install.bat
npm run start:dev      # 开发模式启动（或双击 start.bat，日志写入 server.log）
npm test               # 运行 jest + supertest 集成测试（无需真实 MySQL）
```

依赖 MySQL，连接参数通过环境变量配置（见 `backend/config.js`），首次启动自动建库建表：

| 环境变量                                                                         | 说明                                                                                      |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `JWT_SECRET`                                                                     | JWT 密钥。**生产环境必填**（未配置拒绝启动）；开发模式用 `npm run start:dev` 可省略       |
| `MYSQL_ADDRESS` / `MYSQL_USERNAME` / `MYSQL_PASSWORD`                            | 云托管自动注入的 MySQL 连接信息                                                           |
| `MYSQL_HOST` / `MYSQL_PORT` / `MYSQL_USER` / `MYSQL_PASSWORD` / `MYSQL_DATABASE` | 本地开发覆盖用                                                                            |
| `CORS_ORIGIN`                                                                    | 浏览器来源白名单（英文逗号分隔），默认仅 `https://uneistuo.github.io`；小程序请求不受影响 |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX`                                        | 登录/注册频率限制（默认 15 分钟 10 次）                                                   |
| `LOG_LEVEL`                                                                      | 日志级别（默认 info；生产输出 JSON 结构化日志）                                           |
| `ENABLE_API_DOCS`                                                                | 设为 `false` 可关闭 `/api-docs` 在线接口文档                                              |
| `UPLOAD_MAX_BYTES` / `REQUEST_TIMEOUT_MS`                                        | 上传大小上限（默认 5MB）/ 请求超时（默认 60s）                                            |

接口文档：启动后访问 `http://127.0.0.1:3000/api-docs`（OpenAPI 原始规范：`/api-docs.json`）。
健康检查：`GET /api/health` 返回数据库状态、内存占用、版本号与运行时间。

### 首次部署：创建首个管理员

出于安全考虑，v1.19.0 起**不再自动创建 `admin/admin123` 默认账号**（该账号同时具备平台管理员权限，属于弱口令后门）。首次部署时若 `admin` 表为空，服务会打印一条 WARN 日志并继续启动，但任何人都无法登录，需手动创建第一个管理员。同时，**默认店铺不再预置永久开单授权**，需平台管理员授权后店员才能开单。

```bash
# 1. 生成密码哈希（bcrypt cost 10；在 backend/ 目录执行）
cd backend && node -e "console.log(require('bcryptjs').hashSync('请替换为强密码', 10))"
```

```sql
-- 2. 在 MySQL 中执行。store_id=1 仅适用于首次启动自动创建的「默认店铺」；
--    若库中已有店铺，请先查实际 id：SELECT id FROM store ORDER BY id LIMIT 1。
--    created_at 按应用层 nowStr() 的规则显式取 UTC+8，不依赖数据库/容器时区。
INSERT INTO admin (username, password, store_id, role, is_platform, created_at)
VALUES ('admin', '<上一步输出的哈希>', 1, 'owner', 1,
        DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 8 HOUR), '%Y-%m-%d %H:%i:%s'));

-- 3. 把默认店铺的 owner_id 指向该管理员（按用户名回查，不依赖 LAST_INSERT_ID）
UPDATE store SET owner_id = (SELECT id FROM admin WHERE username = 'admin') WHERE id = 1;
```

> 生产环境务必使用强密码，并通过环境变量配置 `JWT_SECRET`，否则服务会拒绝启动。
>
> **开单授权**：默认店铺 `billing_expire_at` 为 `NULL`（未授权）。登录后由平台管理员在「平台管理」页设置授权时效（如 30 天）；未授权时开单接口返回 `1002「开单功能未开通」`，授权后恢复正常。

### 后端（Docker / 微信云托管）

`backend/Dockerfile` 基于 node:22-alpine，推送 master 分支后由 GitHub Actions 自动构建验证镜像。
**部署前请在云托管「服务设置-环境变量」中配置 `JWT_SECRET`**（随机长字符串，可用
`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` 生成），否则服务将拒绝启动。

### 小程序

微信开发者工具导入项目根目录即可预览；`utils/api.ts` 自动切换本地 / 云托管请求地址。
核心工具类（`utils/api`、`utils/util`、`utils/dialog`）已迁移 TypeScript，
开发者工具通过 `project.config.json` 的 `useCompilerPlugins: ["typescript"]` 编译；
本地类型检查：根目录执行 `npm install && npm run typecheck`。

### 代码规范（根目录）

```bash
npm run lint           # ESLint 检查小程序端 JS
npm run format         # Prettier 全量格式化（含 TS / JSON / Markdown）
```

Git 提交前由 Husky + lint-staged 自动对暂存文件执行 ESLint/Prettier 修复，格式不合格的提交无法通过。

### 项目展示页

`web/` 目录变更时由 GitHub Actions 自动发布到 GitHub Pages，无需手动部署。

- **展示内容**：Hero 产品预览、功能 Bento、三端预览、系统架构、工程亮点、快速开始、版本路线图与 FAQ。
- **零构建**：原生 HTML / CSS / ES Module，无打包器与框架依赖；本地用任意静态服务器即可预览。
- **主题与动效**：浅色 / 深色主题跟随系统并可记忆；滚动进场、Tabs 切换、代码复制均对 `prefers-reduced-motion` 降级。
- **PWA**：`manifest.json` + `sw.js`（缓存版本 `cj-site-v1`），可安装到桌面，导航与静态资源网络优先、离线回退缓存。
- **归档说明**：原 Web 管理后台完整保存在 `archive/web-admin-v1.19.0/`，恢复方法见该目录的 `README.md`；归档目录不会被 GitHub Pages 发布。

## CI / CD 工作流

| 工作流                            | 触发条件                  | 作用                                    |
| --------------------------------- | ------------------------- | --------------------------------------- |
| `deploy-web.yml`                  | push 修改 `web/**` 或手动 | 发布项目展示页到 GitHub Pages           |
| `docker-image.yml`                | push master / PR          | 构建后端 Docker 镜像验证                |
| `npm-publish-github-packages.yml` | 创建 Release              | 测试通过后发布 npm 包到 GitHub Packages |

## 版本历史

| 版本    | 说明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| v1.11   | 蓝牙小票打印 + 店主多店铺支持                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| v1.12   | Web 版管理系统（GitHub Pages 部署）、平台管理页、权限探测兜底                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| v1.13   | 全站 UI/UX 优化（设计变量、矢量图标、自定义 TabBar）、购物车持久化、成功卡片、低库存预警、批量上下架/删除、订单状态 tab + 时间筛选、近 7 天销售趋势、登录记住账号、Web 端同步优化、后端配套（货号搜索、dashboard 周期/趋势/低库存）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| v1.14.0 | 首页精简（移除快捷入口与今日单据模块，销售额与单数合并同行）；全站导航栏标题统一为「裁间」；商品页分类入口改为三横杠图标按钮并移至行首（无底框）；自定义 TabBar 背景兜底 + 五个标签统一按下反馈；会员弹窗性别选择改为胶囊分段、姓氏与性别同行；空状态文案减淡去粗                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| v1.14.1 | 全面优化（P0-P3）：安全加固（JWT 密钥强制、登录限流、CORS 白名单、上传校验、错误脱敏）；性能优化（SKU 批量查询、订单号唯一防重、开单页分页 + 搜索、图片懒加载占位）；可观测性与稳定性（结构化日志、健康检查、索引自动迁移、优雅关闭）；工程化（TypeScript 迁移、Jest 测试与覆盖率、Swagger 在线文档、Prettier + husky 提交钩子）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| v1.15.0 | 注册与绑定流程重构：登录页精简为纯登录，新增独立「注册+绑定」页（三步：注册账号 → 绑定店铺 → 完成，含步骤条与进度线）；新增欢迎页（品牌 + 成功动效 + 功能引导）；未绑定兜底入口统一（首页 / 我的页 / 接口 1001 / 登录成功）指向注册页 mode=bind；退役 `pages/setup`；后端零改动                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| v1.15.1 | 全站 UI 清透质感改版（Glassmorphism × Soft UI：三层背景光晕、玻璃五档分层、统一圆角/阴影/动效、TabBar 与弹层重做、无障碍降级）；开单页结算栏由底部吸附改为随内容滚动；移除「当场已收款」卡片，开单后订单统一为待收款                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| v1.16.0 | P0–P3 UI/交互修复：经营看板书签配色与凹角过渡；店铺卡右下角把手拖拽展开/收起、收起高度实测、拖拽期间页面滚动锁定与空成员降级；开单页结算栏固定并与自定义 TabBar 融合，无开单权限保持完整胶囊；补充安全区与无障碍降级                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| v1.17.0 | P0–P3 UI/UX 落地：订单状态时间线（后端状态时间戳 + 详情页时间线/脉冲）；商品图片裁剪（原生 `wx.editImage` 裁剪、预览与设封面）；首页快捷开单/拍照上传、今日待办、同比环比与错峰淡入；开单规格选择器（常用规格记忆、低库存虚线橙框、长按每次加 5）；会员 CRM（等级徽章/标签/生日提醒/快捷备注）；打印设置（三模板 + 58/80mm、最近 10 条打印记录、离线提示）；Web 侧边栏导航分组；补充矢量图标与光晕按需渲染；补做：商品图片长按拖拽排序、通用骨架屏组件 `skeleton-card`、补齐 `star/crown/gem/gift/layout/document` 图标、快速开单预置常用商品                                                                                                                                                                                                                                                                                              |
| v1.17.1 | UI 规范审核整改 + 首屏防抖：首页信息层级重排（销售额主卡 → 快捷开单/商品上传 → 今日待办 → 「商品概览 + 近 7 天销售」合并数据卡 → 低库存），移除独立的待收款/本期订单卡；自定义 TabBar 由 `billingDock` 泛化为 `dock`（开单结算栏 / 商品批量栏共用），`attached` 首帧按当前路由推导选中态与拼接态且关闭形变动画，状态未变不下发 `setData`，消除进页面瞬间的跳动与重绘；开单页接入店铺授权缓存首帧渲染、按字段增量更新、购物车无变化不回填、二次进入静默刷新并接入 `skeleton-card`；全局导航栏/窗口底色微调（`app.json`）；依 `UI-AUDIT-REPORT.md` 统一各页间距为 4 的倍数、圆角/字号走 Token                                                                                                                                                                                                                                                |
| v1.17.2 | 请求链路改造（云托管默认域名仅供测试，微信不允许用于正式环境）：业务请求改走 `wx.cloud.callContainer`（云开发 → 云托管，免服务器域名白名单与备案校验，无云开发时回退 `wx.request`）；重试改为指数退避 1.5/3/6/10s 覆盖冷启动，失败提示带 `errMsg` 便于定位；商品图片上传改为压缩后 base64 经后端 `POST /api/upload/base64` 保存（后端新增该接口，JSON 体上限 1MB→8MB，复用 COS 持久化），Web 后台同样可显示，后端不可用时回退云开发存储直传；`resolveImg` 兼容 `cloud://` fileID；部署修复：`Dockerfile` 的 Alpine 源换腾讯镜像且 `tzdata` 安装失败不阻断构建，`nowStr()` 改为显式按 UTC+8 计算（不依赖容器时区/tzdata）                                                                                                                                                                                                                   |
| v1.18.0 | 性能与文档双整改：Web 管理后台拆分为 16 个原生 ES Module（`web/js/`，零构建）+ 7 层 CSS，`bus.js` 解除 store→shell 循环依赖；开单页改 `pageSize=30` 分页 + 加载更多、图片 `loading="lazy"` 懒加载，开单后重置分页；新增面包屑、快捷键、错误边界、小票打印、PWA（SW v5 / 32 项预缓存）、深色模式与侧边栏折叠；小程序购物车数量改为 `setData` 路径更新，15/15 页面补 ARIA，图片上传压缩；新增 `scripts/build-icons.js` 统一生成 Web/小程序图标并校验；补全设计规范、优化方案与两轮审查报告；接入 `lint:web` / `format:check`                                                                                                                                                                                                                                                                                                                 |
| v1.19.0 | 今日待办重构：首页右上角简化为圆形图标入口，待办改为居中模态框（单行条目、数量胶囊定宽右对齐、空态对齐全局规范）；开单成功光雾确认动效（小程序纯 WXSS 复刻 transfer-glow：光晕呼吸 + 三色上浮粒子 + 图标弹入，Web 端新增 `successGlow` 组件替代 toast）与主题切换图标旋转动效；对齐规范落地（模态内间距全 4 倍数、字号全 Token、商品页 FAB 去「新商品」文案）；修复 `wx.getSystemInfoSync` 弃用告警（改用 `getDeviceInfo`/`getWindowInfo`）与组件 wxss 非法标签选择器告警（`custom-tab-bar`/`custom-confirm` 改用 `:host` 声明变量）                                                                                                                                                                                                                                                                                                       |
| v1.20.0 | 自建服务器上线：后端迁至阿里云 ECS（Nginx + systemd + MySQL 8 + Let's Encrypt，域名 `caijian.shop`，`http` 301 跳 `https`）。注册改版：账号由系统派发（1 位大写字母 + 1 位小写字母 + 4 位数字），用户填写手机号 + 账号昵称 + 密码，同一输入框支持「派发账号或手机号」登录。安全加固：错误信息脱敏（43 处 `e.message` 直出改为 `publicMessage` 兜底）、取消/退款改为事务内原子抢占状态（修复并发重复归还库存）、商品分类校验店铺归属、改密码后 `token_version` 自增使旧 Token 立即失效、绑定店铺成员上限 20、`/api` 全局限流、`pageSize` 上限统一、`.env`/凭据文件收紧为 root 600。Web 工作台恢复并部署到 `/admin/`：UI 审计整改（表格横向滚动容器、弹窗焦点陷阱与 `aria-modal`、`:focus-visible`、对比度、1024 断点、骨架屏、空状态结构化）与侧栏重构（店铺卡片原位向上展开、主题分段控件、折叠/展开过渡动画、折叠态图标居中、悬停态统一） |
| v1.20.1 | 交互统一与细节修正：新增全局分段切换组件（`app.wxss` 的 `.tabs`/`.tabs-thumb` + `behaviors/seg-drag.js` 跟手拖拽），开单、注册绑定、进货单、商品与订单筛选统一替换为液态玻璃滑块；开单页新增「零售 / 进货」模式标签并去掉快速开单强制重置零售模式；修复 v1.20 部署后小程序端请求地址被回退到云托管导致无法登录的问题；后端保持 v1.20 的安全能力（改密码 Token 失效、成员上限、错误脱敏、进货表迁移）                                                                                                                                                                                                                                                                                                                                                                                                                                       |

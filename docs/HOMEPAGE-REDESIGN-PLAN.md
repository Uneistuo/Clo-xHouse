# 首页布局优化方案

> 日期：2026-10-27  
> 关联问题：Web 端商品图片无法显示（`cloud://` 兼容问题）

---

## 一、GitHub 参考案例调研

### 1.1 已调研项目

| 项目                                                                                          | Stars | 参考点                                                                                   |
| --------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------- |
| [snownico0722/PaperTodo](https://github.com/snownico0722/PaperTodo)                           | 2613  | 桌面便签风格，两种纸片：Todo（清单）/ Note（Markdown）。**待办项用清单样式，带勾选状态** |
| [sarfraznawaz2005/HTML5Sticky](https://github.com/sarfraznawaz2005/HTML5Sticky)               | 59    | 网页版便签，支持多种颜色、手写体字体、页面卷角效果                                       |
| [ambisign-gavin/todo-sticker](https://github.com/ambisign-gavin/todo-sticker)                 | 23    | Electron + Redux 便签应用，**时间提醒功能**                                              |
| [vincentcheny/watermelon-plan](https://github.com/vincentcheny/watermelon-plan)               | 9     | 微信小程序情侣 TODO List，**基于 slideview 左滑删除**                                    |
| [oopsguy/wechat-miniprogram-examples](https://github.com/oopsguy/wechat-miniprogram-examples) | 650   | 微信官方示例集合，包含 modal/弹窗最佳实践                                                |

### 1.2 设计借鉴结论

- **PaperTodo**：清单式待办，已完成项自动置底或清除 → 借鉴「分类标题 + 列表项」结构
- **HTML5Sticky**：便签卷角效果、不同颜色区分类型 → 借鉴「彩色便签卡片」视觉风格
- **todo-sticker**：时间提醒 → 不实现，保持简单
- **watermelon-plan**：左滑删除（使用 mp-slideview 组件）→ **不采用**，本方案用点击关闭

### 1.3 最终设计风格

```
模态框结构：
┌─────────────────────────────┐
│          今日待办            │  ← 玻璃质感标题栏
├─────────────────────────────┤
│ 📋  待收款订单        [12]  │  ← 黄色便签卡片
│     点击查看全部订单          │
├─────────────────────────────┤
│ 📦  低库存商品        [3]   │  ← 橙色便签卡片
│     点击查看补货建议          │
├─────────────────────────────┤
│ 🎂  会员生日          [1]   │  ← 粉色便签卡片
│     点击查看会员详情          │
└─────────────────────────────┘
       点击外部 / ✕ 关闭
```

---

## 二、首页布局变更方案

### 2.1 变更内容

| 操作     | 涉及文件                 | 说明                                                                                  |
| -------- | ------------------------ | ------------------------------------------------------------------------------------- |
| **删除** | `pages/index/index.wxml` | 移除 `todo-card` 和 `lowStock` 两个 `<view>` 块                                       |
| **删除** | `pages/index/index.wxss` | 移除 `.todo-card`, `.todo-item`, `.low-item` 等样式                                   |
| **新增** | `pages/index/index.wxml` | 在 `.head` 右侧添加图标按钮（使用 `icon-clipboard`）                                  |
| **新增** | `pages/index/index.wxml` | 添加模态框 `<view class="mask">` 含便签列表                                           |
| **修改** | `pages/index/index.js`   | 移除 `onTodoTap`、`goRestock`；新增 `openTodoModal`、`closeTodoModal`、`goToCategory` |
| **修改** | `pages/index/index.js`   | `loadDashboard` 中移除 `todoList` 构建逻辑，改为构建 `modalItems`                     |
| **新增** | `pages/index/index.wxss` | 添加 `.head-action`, `.todo-modal`, `.sticky-note` 等样式                             |

### 2.2 新首页结构（WXML）

```xml
<!-- 顶部日期与标题（新增右侧图标） -->
<view class="head">
  <view class="head-left">
    <view class="head-date">{{dateText}}</view>
    <view class="head-title">经营看板</view>
  </view>
  <!-- 待办图标（始终显示，有事项时显示角标） -->
  <view wx:if="{{totalTodoCount > 0}}"
        class="head-action"
        bindtap="openTodoModal"
        aria-role="button"
        aria-label="查看今日待办，共 {{totalTodoCount}} 项">
    <view class="head-action-inner">
      <view class="icon icon-clipboard" aria-hidden="true"></view>
      <text class="head-action-label">待办</text>
    </view>
    <view class="todo-badge">{{totalTodoCount}}</view>
  </view>
</view>

<!-- 销售额主卡（不变） -->
<!-- 快捷操作（不变） -->
<!-- 商品概览 + 近 7 天趋势（不变） -->

<!-- 待办模态框（新增） -->
<view wx:if="{{showTodoModal}}" class="mask" bindtap="closeTodoModal">
  <view class="todo-modal" catchtap="noop">
    <view class="modal-header">
      <view class="modal-title">今日待办</view>
      <view class="modal-close" bindtap="closeTodoModal" aria-role="button" aria-label="关闭">✕</view>
    </view>
    <scroll-view scroll-y class="modal-body">
      <view wx:for="{{modalItems}}" wx:key="key"
            class="sticky-note {{item.colorClass}}"
            data-key="{{item.key}}"
            bindtap="goToCategory">
        <view class="sticky-header">
          <view class="sticky-icon">{{item.icon}}</view>
          <view class="sticky-title">{{item.text}}</view>
          <view class="sticky-count">{{item.count}}</view>
        </view>
        <view class="sticky-desc">{{item.desc}}</view>
        <view class="sticky-arrow">›</view>
      </view>
      <view wx:if="{{modalItems.length === 0}}" class="sticky-empty">
        今日暂无待办事项 ✨
      </view>
    </scroll-view>
  </view>
</view>
```

### 2.3 样式要点（WXSS）

```css
/* 头部右侧图标 */
.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
}
.head-left {
  flex: 1;
}
.head-action {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4rpx;
  padding: 12rpx 16rpx;
  background: var(--primary-tint);
  border-radius: var(--radius-sm);
}
.head-action-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4rpx;
}
.head-action .icon {
  font-size: 36rpx;
  color: var(--primary-dark);
}
.head-action-label {
  font-size: 20rpx;
  font-weight: 500;
  color: var(--primary-dark);
  letter-spacing: 1rpx;
}
.todo-badge {
  position: absolute;
  top: 4rpx;
  right: 4rpx;
  min-width: 32rpx;
  height: 32rpx;
  padding: 0 8rpx;
  background: var(--danger);
  color: #fff;
  font-size: 20rpx;
  font-weight: bold;
  border-radius: 16rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 模态框 */
.todo-modal {
  width: 600rpx;
  max-height: 70vh;
  background: var(--bg-overlay);
  border: 1rpx solid var(--glass-border);
  border-radius: var(--radius-hero);
  box-shadow: var(--shadow-float), var(--inner-light);
  overflow: hidden;
  -webkit-backdrop-filter: blur(26px) saturate(150%);
  backdrop-filter: blur(26px) saturate(150%);
}
.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 32rpx 32rpx 24rpx;
  border-bottom: 1rpx solid var(--hairline);
}
.modal-title {
  font-size: 34rpx;
  font-weight: bold;
  color: var(--text-1);
}
.modal-close {
  width: 48rpx;
  height: 48rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32rpx;
  color: var(--text-3);
  border-radius: 50%;
  background: var(--bg-card);
}
.modal-body {
  max-height: 60vh;
  padding: 24rpx;
}

/* 便签卡片 */
.sticky-note {
  background: linear-gradient(135deg, #fffbe6 0%, #fff9d6 100%);
  border: 1rpx solid rgba(214, 154, 60, 0.25);
  border-radius: var(--radius-sm);
  padding: 24rpx;
  margin-bottom: 20rpx;
  position: relative;
  box-shadow: 2rpx 4rpx 12rpx rgba(0, 0, 0, 0.06);
  transform: rotate(-0.5deg); /* 轻微倾斜增强便签感 */
  transition: transform var(--duration-fast) var(--ease-out);
}
.sticky-note:active {
  transform: scale(0.98) rotate(0deg);
}
.sticky-note.warning {
  background: linear-gradient(135deg, #fff3e0 0%, #ffe8cc 100%);
  border-color: rgba(242, 165, 124, 0.4);
}
.sticky-note.danger {
  background: linear-gradient(135deg, #ffebee 0%, #ffd6d6 100%);
  border-color: rgba(224, 93, 87, 0.3);
}
.sticky-header {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 12rpx;
}
.sticky-icon {
  font-size: 40rpx;
}
.sticky-title {
  flex: 1;
  font-size: 30rpx;
  font-weight: 500;
  color: var(--text-1);
}
.sticky-count {
  font-size: 28rpx;
  font-weight: 700;
  color: var(--warning);
  background: rgba(214, 154, 60, 0.15);
  padding: 4rpx 16rpx;
  border-radius: var(--radius-pill);
}
.sticky-desc {
  font-size: 24rpx;
  color: var(--text-3);
  margin-bottom: 8rpx;
  padding-left: 56rpx;
}
.sticky-arrow {
  position: absolute;
  right: 24rpx;
  bottom: 24rpx;
  font-size: 40rpx;
  color: var(--text-3);
  opacity: 0.5;
}
.sticky-empty {
  text-align: center;
  padding: 60rpx 0;
  font-size: 28rpx;
  color: var(--text-3);
}
```

### 2.4 JavaScript 变更

```javascript
// data 中新增/修改
// 移除：todoList
// 新增：
showTodoModal: false,
totalTodoCount: 0,
modalItems: []  // [{ key, icon, text, count, desc, colorClass }]

// loadDashboard() 中替换 todoList 构建逻辑
const modalItems = [];
if ((data.pendingOrders || 0) > 0) {
  modalItems.push({
    key: 'pending',
    icon: '📋',
    text: '待收款订单',
    count: data.pendingOrders,
    desc: '点击查看全部订单',
    colorClass: ''
  });
}
if ((data.lowStock || []).length > 0) {
  modalItems.push({
    key: 'lowStock',
    icon: '📦',
    text: '低库存商品',
    count: data.lowStock.length,
    desc: '点击查看补货建议',
    colorClass: 'warning'
  });
}
if ((data.birthdays || []).length > 0) {
  modalItems.push({
    key: 'birthday',
    icon: '🎂',
    text: '会员生日提醒',
    count: data.birthdays.length,
    desc: '点击查看会员详情',
    colorClass: 'danger'
  });
}

this.setData({
  // ... 其他字段保持不变
  modalItems,
  totalTodoCount: modalItems.reduce((sum, item) => sum + item.count, 0)
});

// 移除：onTodoTap, goRestock
// 新增方法：
openTodoModal() {
  this.setData({ showTodoModal: true });
},
closeTodoModal() {
  this.setData({ showTodoModal: false });
},
goToCategory(e) {
  const key = e.currentTarget.dataset.key;
  this.closeTodoModal();
  if (key === 'pending') {
    try { wx.setStorageSync('orders_pending_filter', 1); } catch (e) {}
    wx.switchTab({ url: '/pages/orders/orders' });
  } else if (key === 'lowStock') {
    wx.switchTab({ url: '/pages/goods/goods' });
  } else if (key === 'birthday') {
    wx.navigateTo({ url: '/pages/customer/list' });
  }
}
```

---

## 三、Web 端商品图片修复方案

### 3.1 问题根源

- 数据库中商品图片字段存储的是云存储 fileID：`cloud://.../goods/xxx.jpg`
- 网页端 `web/js/utils.js` 的 `fixImg` 函数只识别 `http://` 和 `https://`
- 遇到 `cloud://` 时直接拼接后端域名，生成无效 URL：
  ```
  https://express-3how-324239-10-1501349049.sh.run.tcloudbase.comcloud://cloudbase-xxx/goods/xxx.jpg
  ```
- 浏览器无法访问该 URL，`naturalWidth = 0`，显示裂图

### 3.2 修复方案（三步走）

#### 第一步：临时修复（立即生效）

在 `web/js/utils.js` 的 `fixImg` 函数中增加 `cloud://` 判断：

```javascript
export const fixImg = (u) => {
  if (!u) return '';
  // 已有合法 URL 直接返回
  if (/^https?:\/\//.test(u)) return u;
  // cloud:// 协议无法在浏览器直接使用，返回空字符串（触发占位图）
  if (/^cloud:\/\//.test(u)) {
    console.warn('[fixImg] cloud:// URL 不支持，请重新上传图片:', u);
    return ''; // 触发前端显示占位图
  }
  // 相对路径拼接后端域名
  return BASE_URL + u;
};
```

同时在商品卡片样式中增加占位图支持（已有 `.goods-img-placeholder`，确保 `fixImg` 返回空时能正确显示）：

```css
/* web/styles/pages.css 中已有 */
.goods-img-placeholder {
  width: 46px;
  height: 46px;
  border-radius: var(--radius-sm);
  background: var(--placeholder-grad);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--text-3);
}
```

#### 第二步：后端支持临时 URL 接口

在 `backend/routes/upload.js` 中新增接口：

```javascript
/**
 * GET /api/images/temp-url
 * 将 cloud:// fileID 转换为浏览器可访问的临时签名 URL
 * 有效期：1 小时
 */
router.get('/images/temp-url', auth, requireStore, async (req, res) => {
  const { fileID } = req.query;
  if (!fileID || !/^cloud:\/\//.test(fileID)) {
    return res.status(400).json({ code: 1, message: '无效 fileID' });
  }

  try {
    // 使用 CloudBase SDK 获取临时 URL
    const cloudbase = require('@cloudbase/js-sdk');
    const app = cloudbase.default({ env: 'cloudbase-d8gi3gmlw2c70f695' });
    const { url } = await app.storage.getTempFileURL({
      fileList: [fileID],
      config: { maxAge: 3600 }
    });
    res.json({ code: 0, data: { url: url[0] } });
  } catch (err) {
    logger.error({ err, fileID }, 'getTempFileURL failed');
    res.status(500).json({ code: 1, message: '获取临时链接失败' });
  }
});
```

**前提条件**：需要在后端 `package.json` 中添加依赖：

```json
"@cloudbase/js-sdk": "^2.10.0"
```

并在后端 `.env` 或云托管环境变量中配置：

```
CLOUDBASE_APIKEY=your_api_key_here
```

#### 第三步：彻底修复（建议）

1. **重新上传图片**：引导用户在管理后台重新上传商品图片，新图片会走 `/api/upload`，返回 HTTP URL
2. **批量迁移**：编写脚本遍历所有 `cloud://` 图片，调用临时 URL 接口下载后重新上传到 COS
3. **配置 COS 公开读**：在腾讯云控制台将商品图片存储桶设置为「公有读私有写」，避免依赖临时 URL

---

## 四、实施顺序

### 阶段一：首页布局改造（约 30 分钟）— 已完成 2026-10-27

- [x] 修改 `pages/index/index.wxml`：删除旧卡片，添加图标和模态框
- [x] 修改 `pages/index/index.wxss`：添加新样式
- [x] 修改 `pages/index/index.js`：更新 data 和方法
- [x] 运行检查：`format:check`, `typecheck`, `lint`

### 阶段二：Web 图片临时修复（约 10 分钟）— 已完成 2026-10-27

- [x] 修改 `web/js/utils.js`：增加 `cloud://` 判断
- [x] 顺带修复 `web/js/pages/goods.js`、`web/js/pages/billing.js` 的裂图条件（改为按 `fixImg` 结果判断，回落到占位块）
- [x] 运行检查：`lint:web`
- [ ] 浏览器测试验证

### 阶段三：Web 图片长期修复（可选，约 1 小时）

- [ ] 后端添加 `/api/images/temp-url` 接口
- [ ] 后端 `package.json` 添加 `@cloudbase/js-sdk` 依赖
- [ ] Web 端调用接口获取临时 URL
- [ ] 配置 COS 公开读或迁移图片

---

## 五、验收标准

| 项目                   | 验收方式                                                       |
| ---------------------- | -------------------------------------------------------------- |
| 首页无待办/低库存卡片  | 目视检查，这两块已消失                                         |
| 首行右侧有待办图标     | 有事项时显示带数字角标的图标，文字为「待办」                   |
| 点击图标弹出模态框     | 模态框出现，包含便签样式的待办列表                             |
| 点击便签跳转到对应页   | 待收款→订单页，低库存→商品页，生日→会员页                      |
| 无事项时角标消失       | `totalTodoCount === 0` 时图标不显示                            |
| Web 商品图片不显示裂图 | 使用 `cloud://` 的图片显示占位图而非裂图                       |
| 所有检查命令通过       | `format:check`, `typecheck`, `lint`, `lint:web`, `icons:check` |

---

## 六、风险与备注

- **图标选择**：使用现有 `icon-clipboard`（清单图标）替代日历图标，配合「待办」文字说明，无需新增图标
- **低库存入口保留**：原「低库存提醒」卡片移除后，通过待办模态框仍可进入商品管理页，不影响业务
- **CloudBase SDK 版本**：`@cloudbase/js-sdk` 需确认与当前 Node 版本兼容性（需 >= 18）
- **无需新增图标**：`icon-clipboard` 已存在于 `styles/icons.source.json` 和 `styles/icons-extra.wxss`，可直接使用

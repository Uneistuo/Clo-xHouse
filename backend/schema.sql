-- ============================================================
-- 服装店商家管理系统 建表 SQL（MySQL 方言，服务启动时自动执行，幂等可重复执行）
-- 多商家版：每个账号绑定一个店铺（store），业务数据按 store_id 隔离
-- 注意：只建表结构，不插入任何商品 / 订单测试数据
-- （默认店铺与管理员账号由 db.js 在首次启动时创建）
-- 时间列统一存 'YYYY-MM-DD HH:mm:ss' 字符串（由应用层 nowStr() 生成，避免服务器时区差异）
-- ============================================================

-- 0. 店铺表（用户自由注册，通过"店铺码"绑定店铺共享商品/订单数据）
-- billing_expire_at：开单白名单到期时间（NULL/空=未授权；大于当前时间=已授权；由平台管理员控制时效）
-- renamed_at：店铺名称最近一次修改时间（店主每月仅可改名一次；空=从未改过，可立即修改）
-- name 全库唯一（由 db.js 启动迁移添加唯一索引，存量重名时告警并跳过）
CREATE TABLE IF NOT EXISTS store (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,  -- 店铺ID
  name              VARCHAR(60)  NOT NULL,                    -- 店铺名称（全小程序唯一）
  bind_code         VARCHAR(16)  NOT NULL UNIQUE,            -- 店铺码（员工绑定店铺用，店主可重置）
  owner_id          INT UNSIGNED NOT NULL DEFAULT 0,         -- 店主账号ID（关联 admin.id）
  billing_expire_at VARCHAR(19)  DEFAULT NULL,                 -- 开单授权到期时间（YYYY-MM-DD HH:mm:ss，NULL=未授权）
  renamed_at        VARCHAR(19)  NOT NULL DEFAULT '',         -- 名称最近修改时间（每月限改一次）
  created_at        VARCHAR(19)  NOT NULL DEFAULT ''         -- 创建时间
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 1. 商家账号表（注册不建店，绑定店铺后获得该店数据：store_id = 0 表示未绑定）
-- is_platform：平台管理员标记（小程序管理员，可控制各店铺开单白名单）
CREATE TABLE IF NOT EXISTS admin (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,  -- 管理员ID
  username    VARCHAR(32) NOT NULL UNIQUE,              -- 商家账号（注册时系统派发：1 位大写字母 + 1 位小写字母 + 4 位数字）
  phone       VARCHAR(20) NOT NULL DEFAULT '',          -- 手机号（注册填写，唯一性由业务层校验）
  nickname    VARCHAR(30) NOT NULL DEFAULT '',          -- 账号昵称（汉字/英文开头，展示用）
  password    VARCHAR(80) NOT NULL,                     -- 密码（bcrypt 加密存储）
  store_id    INT UNSIGNED NOT NULL DEFAULT 0,          -- 绑定店铺ID（0=未绑定，关联 store.id）
  role        VARCHAR(16) NOT NULL DEFAULT 'staff',     -- 角色：owner 店主 / staff 员工
  is_platform TINYINT     NOT NULL DEFAULT 0,            -- 平台管理员：1是 0否
  created_at  VARCHAR(19) NOT NULL DEFAULT ''           -- 创建时间
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. 商品分类表
CREATE TABLE IF NOT EXISTS goods_category (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,  -- 分类ID
  name       VARCHAR(60) NOT NULL,                    -- 分类名称
  sort       INT          NOT NULL DEFAULT 0,         -- 排序（越小越靠前）
  store_id   INT UNSIGNED NOT NULL DEFAULT 0,         -- 所属店铺ID
  created_at VARCHAR(19)  NOT NULL DEFAULT '',        -- 创建时间
  KEY idx_category_store (store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. 商品表（逻辑删除：is_deleted=1 表示已删除，不物理删除记录）
CREATE TABLE IF NOT EXISTS goods (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, -- 商品ID
  name           VARCHAR(100) NOT NULL,                  -- 商品名称
  goods_no       VARCHAR(64)  NOT NULL DEFAULT '',       -- 货号（商家自编号码，选填）
  image          VARCHAR(1000) NOT NULL DEFAULT '',     -- 商品图片（多个用英文逗号分隔，相对路径或完整 URL）
  price          DOUBLE       NOT NULL DEFAULT 0,       -- 售价（元）
  original_price DOUBLE       NOT NULL DEFAULT 0,       -- 原价（元）
  colors         VARCHAR(255) NOT NULL DEFAULT '',      -- 颜色（逗号分隔，如：红色,黑色）
  sizes          VARCHAR(255) NOT NULL DEFAULT '',      -- 尺码（逗号分隔，如：S,M,L,XL）
  stock          INT          NOT NULL DEFAULT 0,       -- 库存数量（= 各规格 SKU 库存之和，冗余字段便于列表展示）
  category_id    INT UNSIGNED NULL,                     -- 分类ID（关联 goods_category.id）
  store_id       INT UNSIGNED NOT NULL DEFAULT 0,       -- 所属店铺ID
  description    VARCHAR(2000) NOT NULL DEFAULT '',     -- 商品描述
  on_sale        TINYINT     NOT NULL DEFAULT 0,        -- 上架状态：1上架 0下架
  is_deleted     TINYINT     NOT NULL DEFAULT 0,       -- 逻辑删除：1已删除 0正常
  created_at     VARCHAR(19) NOT NULL DEFAULT '',      -- 创建时间
  updated_at     VARCHAR(19) NOT NULL DEFAULT '',      -- 更新时间
  KEY idx_goods_name (name),
  KEY idx_goods_category (category_id),
  KEY idx_goods_store (store_id),
  KEY idx_goods_store_deleted_onsale (store_id, is_deleted, on_sale)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3.1 商品规格库存表（SKU：按"颜色+尺码"组合区分库存）
-- 每个商品至少一行；无颜色/尺码属性的商品为一行空规格（color=''、size=''）
CREATE TABLE IF NOT EXISTS goods_sku (
  id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,  -- 规格ID
  goods_id INT UNSIGNED NOT NULL,                    -- 商品ID（关联 goods.id）
  color    VARCHAR(60)  NOT NULL DEFAULT '',         -- 颜色（空串表示无颜色属性）
  size     VARCHAR(60)  NOT NULL DEFAULT '',         -- 尺码（空串表示无尺码属性）
  stock    INT           NOT NULL DEFAULT 0,         -- 该规格库存数量
  KEY idx_goods_sku_goods (goods_id),
  KEY idx_goods_sku_goods_spec (goods_id, color, size)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. 订单表
-- status: pending待收款 / paid已收款 / done已完成 / cancelled已取消 / refunded已退款
-- pay_method: offline 线下收款（现金/顾客微信转账给店主）
-- customer_id / customer_name：会员关联与姓名快照（下单时由 customerId 解析；取消订单不计入会员消费统计）
CREATE TABLE IF NOT EXISTS orders (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, -- 订单ID
  order_no       VARCHAR(32) NOT NULL UNIQUE,            -- 订单号（SO+日期+随机码）
  total_amount   DOUBLE      NOT NULL DEFAULT 0,        -- 订单总金额（元）
  pay_method     VARCHAR(16) NOT NULL DEFAULT 'offline', -- 收款方式
  status         VARCHAR(16) NOT NULL DEFAULT 'pending', -- 订单状态
  customer_phone VARCHAR(20) NOT NULL DEFAULT '',        -- 客户手机号
  customer_id    INT UNSIGNED NOT NULL DEFAULT 0,        -- 会员ID（关联 customer.id，0=未关联会员）
  customer_name  VARCHAR(30) NOT NULL DEFAULT '',        -- 会员姓名快照（如：赵女士，下单时快照）
  remark         VARCHAR(500) NOT NULL DEFAULT '',       -- 订单备注
  store_id       INT UNSIGNED NOT NULL DEFAULT 0,       -- 所属店铺ID
  created_at     VARCHAR(19) NOT NULL DEFAULT '',       -- 创建时间
  updated_at     VARCHAR(19) NOT NULL DEFAULT '',       -- 更新时间
  paid_at        VARCHAR(19) NOT NULL DEFAULT '',       -- 收款时间（订单时间线用）
  done_at        VARCHAR(19) NOT NULL DEFAULT '',       -- 完成时间（订单时间线用）
  cancelled_at   VARCHAR(19) NOT NULL DEFAULT '',       -- 取消时间（订单时间线用）
  refunded_at    VARCHAR(19) NOT NULL DEFAULT '',       -- 售后完成时间（订单时间线用）
  KEY idx_orders_status (status),
  KEY idx_orders_time (created_at),
  KEY idx_orders_store (store_id),
  KEY idx_orders_customer (customer_id),
  KEY idx_orders_store_status_time (store_id, status, created_at),
  KEY idx_orders_store_time (store_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. 订单明细表（goods_name/price 为下单时快照，保证商品后续修改/删除不影响历史订单）
CREATE TABLE IF NOT EXISTS order_item (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,  -- 明细ID
  order_id   INT UNSIGNED NOT NULL,                   -- 订单ID
  goods_id   INT UNSIGNED NOT NULL,                   -- 商品ID
  goods_no   VARCHAR(64)  NOT NULL DEFAULT '',       -- 商品货号快照（下单时的 goods.goods_no）
  goods_name VARCHAR(100) NOT NULL DEFAULT '',       -- 商品名称快照
  color      VARCHAR(60)  NOT NULL DEFAULT '',       -- 选择的颜色
  size       VARCHAR(60)  NOT NULL DEFAULT '',       -- 选择的尺码
  quantity   INT          NOT NULL DEFAULT 1,        -- 购买数量
  price      DOUBLE       NOT NULL DEFAULT 0,        -- 单品价格快照（下单时售价）
  KEY idx_order_item_order (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============================================================
-- 6. 商家间进货（purchase）业务表
-- 与零售 orders / order_item 完全独立：进货交易自包含商品快照与金额，
-- 普通零售订单列表 / 统计 / 打印查询不会被进货流程污染（方案第 5 节）。
-- 金额统一使用 DECIMAL(12,2) 定点小数，避免 DOUBLE 的累计误差。
-- 时间列沿用项目约定：'YYYY-MM-DD HH:mm:ss' 字符串（应用层 nowStr() 生成）。
-- ============================================================

-- 6.1 进货交易主表（供货方创建；采购方确认导入后写入 buyer_store_id）
-- trade_status: awaiting_buyer / confirmed / shipped / partially_received / received / completed / cancelled / after_sales
-- payment_status: unpaid / partial / paid（由已审核通过的付款金额汇总，非客户端提交）
-- source: invoice_qr 线下发票二维码 / miniapp_link 小程序分享链接
CREATE TABLE IF NOT EXISTS purchase_trade (
  id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trade_no               VARCHAR(32)  NOT NULL UNIQUE,          -- 进货单号（PT+日期+随机）
  order_id               INT UNSIGNED NULL,                     -- 预留：关联零售订单（v1 自包含，暂不使用）
  supplier_store_id      INT UNSIGNED NOT NULL,                 -- 供货方店铺 ID
  supplier_name          VARCHAR(60)  NOT NULL DEFAULT '',      -- 供货方店铺名称快照（脱敏预览展示）
  buyer_phone            VARCHAR(20)  NOT NULL DEFAULT '',      -- 采购方手机号（供货方提供，仅内部匹配）
  buyer_store_id         INT UNSIGNED NOT NULL DEFAULT 0,       -- 采购方确认导入后写入
  buyer_admin_id         INT UNSIGNED NOT NULL DEFAULT 0,       -- 采购方确认账号 ID
  trade_status           VARCHAR(24)  NOT NULL DEFAULT 'awaiting_buyer',
  payment_status         VARCHAR(16)  NOT NULL DEFAULT 'unpaid',
  installments_allowed   TINYINT      NOT NULL DEFAULT 0,       -- 是否允许分次结款：1是 0否
  amount_before_discount DECIMAL(12,2) NOT NULL DEFAULT 0.00,   -- 优惠前金额（商品行合计）
  discount_amount        DECIMAL(12,2) NOT NULL DEFAULT 0.00,   -- 整单优惠（下单时锁定）
  amount_due             DECIMAL(12,2) NOT NULL DEFAULT 0.00,   -- 优惠后应付金额
  paid_amount            DECIMAL(12,2) NOT NULL DEFAULT 0.00,   -- 已审核通过的结款金额
  source                 VARCHAR(16)  NOT NULL DEFAULT 'miniapp_link',
  remark                 VARCHAR(500) NOT NULL DEFAULT '',
  logistics_company      VARCHAR(60)  NOT NULL DEFAULT '',      -- 物流公司（第一版仅记录）
  tracking_no            VARCHAR(64)  NOT NULL DEFAULT '',      -- 运单号（第一版仅记录）
  share_token_hash       CHAR(64)     NULL DEFAULT NULL,        -- 分享令牌 SHA-256（只存哈希，NULL 表示已撤销）
  share_expires_at       VARCHAR(19)  NOT NULL DEFAULT '',      -- 分享有效期
  revoked_at             VARCHAR(19)  NOT NULL DEFAULT '',      -- 撤销时间
  buyer_confirmed_at     VARCHAR(19)  NOT NULL DEFAULT '',      -- 采购方确认时间
  imported_at            VARCHAR(19)  NOT NULL DEFAULT '',      -- 商品导入时间
  shipped_at             VARCHAR(19)  NOT NULL DEFAULT '',      -- 发货时间
  received_at            VARCHAR(19)  NOT NULL DEFAULT '',      -- 全部收货时间
  completed_at           VARCHAR(19)  NOT NULL DEFAULT '',      -- 交易完成时间
  cancelled_at           VARCHAR(19)  NOT NULL DEFAULT '',      -- 取消时间
  created_by             INT UNSIGNED NOT NULL DEFAULT 0,       -- 供货方创建账号 ID
  created_at             VARCHAR(19)  NOT NULL DEFAULT '',
  updated_at             VARCHAR(19)  NOT NULL DEFAULT '',
  UNIQUE KEY uniq_purchase_trade_share (share_token_hash),
  KEY idx_purchase_trade_supplier (supplier_store_id, created_at),
  KEY idx_purchase_trade_buyer (buyer_store_id, created_at),
  KEY idx_purchase_trade_phone (buyer_phone),
  KEY idx_purchase_trade_status (trade_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6.2 进货交易商品快照（成交价 / 优惠分摊 / 收发数量 / 导入映射）
CREATE TABLE IF NOT EXISTS purchase_trade_item (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trade_id          INT UNSIGNED NOT NULL,
  source_goods_id   INT UNSIGNED NOT NULL DEFAULT 0,            -- 供货方原商品 ID（仅内部审计）
  source_sku_id     INT UNSIGNED NOT NULL DEFAULT 0,            -- 供货方原规格 ID（仅内部审计）
  goods_no          VARCHAR(64)  NOT NULL DEFAULT '',           -- 商品货号快照
  goods_name        VARCHAR(100) NOT NULL DEFAULT '',           -- 商品名称快照
  image             VARCHAR(1000) NOT NULL DEFAULT '',          -- 商品图片快照
  color             VARCHAR(60)  NOT NULL DEFAULT '',
  size              VARCHAR(60)  NOT NULL DEFAULT '',
  quantity          INT          NOT NULL DEFAULT 0,            -- 订购数量
  unit_price        DECIMAL(12,2) NOT NULL DEFAULT 0.00,        -- 成交单价
  discount_share    DECIMAL(12,2) NOT NULL DEFAULT 0.00,        -- 整单优惠分摊到本行
  line_amount       DECIMAL(12,2) NOT NULL DEFAULT 0.00,        -- 行金额（优惠后）
  shipped_quantity  INT          NOT NULL DEFAULT 0,            -- 已发货数量
  received_quantity INT          NOT NULL DEFAULT 0,            -- 已收货数量
  imported_goods_id INT UNSIGNED NOT NULL DEFAULT 0,            -- 采购方导入后的商品 ID
  imported_sku_id   INT UNSIGNED NOT NULL DEFAULT 0,            -- 采购方导入后的规格 ID
  created_at        VARCHAR(19)  NOT NULL DEFAULT '',
  KEY idx_purchase_trade_item_trade (trade_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6.3 付款凭证（采购方提交，供货方审核；每日提交次数按 trade_id + submit_date 统计）
-- status: pending_review / approved / rejected
CREATE TABLE IF NOT EXISTS purchase_payment (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trade_id        INT UNSIGNED NOT NULL,
  submit_admin_id INT UNSIGNED NOT NULL DEFAULT 0,
  amount          DECIMAL(12,2) NOT NULL DEFAULT 0.00,          -- 本次付款金额
  proof_url       VARCHAR(1000) NOT NULL DEFAULT '',            -- 凭证图片地址
  note            VARCHAR(500)  NOT NULL DEFAULT '',            -- 付款说明
  status          VARCHAR(16)   NOT NULL DEFAULT 'pending_review',
  review_admin_id INT UNSIGNED  NOT NULL DEFAULT 0,
  review_note     VARCHAR(500)  NOT NULL DEFAULT '',            -- 审核说明（驳回原因等）
  submit_date     VARCHAR(10)   NOT NULL DEFAULT '',            -- 北京时间自然日 YYYY-MM-DD（每日限次）
  created_at      VARCHAR(19)   NOT NULL DEFAULT '',
  reviewed_at     VARCHAR(19)   NOT NULL DEFAULT '',
  KEY idx_purchase_payment_trade (trade_id, created_at),
  KEY idx_purchase_payment_daily (trade_id, submit_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6.4 商品导入映射（trade_id 唯一，保证重复导入返回同一结果）
CREATE TABLE IF NOT EXISTS purchase_import (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trade_id       INT UNSIGNED NOT NULL,
  buyer_store_id INT UNSIGNED NOT NULL,
  admin_id       INT UNSIGNED NOT NULL DEFAULT 0,
  request_id     VARCHAR(64)  NOT NULL DEFAULT '',              -- 幂等请求标识（客户端可选传入）
  imported_at    VARCHAR(19)  NOT NULL DEFAULT '',
  UNIQUE KEY uniq_purchase_import_trade (trade_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6.5 收货记录（每次确认收货一条；累计收货量不得超过订购量）
CREATE TABLE IF NOT EXISTS purchase_receipt (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trade_id      INT UNSIGNED NOT NULL,
  trade_item_id INT UNSIGNED NOT NULL,
  quantity      INT          NOT NULL DEFAULT 0,
  admin_id      INT UNSIGNED NOT NULL DEFAULT 0,
  created_at    VARCHAR(19)  NOT NULL DEFAULT '',
  KEY idx_purchase_receipt_trade (trade_id),
  KEY idx_purchase_receipt_item (trade_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 7. 客户/会员表（多租户：按 store_id 隔离；下单时通过手机号识别老客户）
-- gender: 0未知 / 1先生 / 2女士；显示规则：{surname}{先生|女士}
-- phone_last4 冗余字段，用于按手机号后 4 位等值匹配（加速开单时的"老客户"预选）
-- tags：会员标签（逗号分隔）；birthday：生日（YYYY-MM-DD）；remark：快捷备注（最近一次修改内容）
CREATE TABLE IF NOT EXISTS customer (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,  -- 客户ID
  store_id    INT UNSIGNED NOT NULL DEFAULT 0,         -- 所属店铺ID（多租户隔离）
  phone       VARCHAR(20) NOT NULL DEFAULT '',         -- 完整手机号（11 位）
  phone_last4 VARCHAR(4)  NOT NULL DEFAULT '',         -- 手机号后 4 位（冗余，用于快速匹配）
  surname     VARCHAR(20) NOT NULL DEFAULT '',         -- 姓氏
  gender      TINYINT     NOT NULL DEFAULT 0,           -- 性别：0未知 1先生 2女士
  tags        VARCHAR(255) NOT NULL DEFAULT '',         -- 会员标签（逗号分隔，如：改裤脚常客,高端面料）
  birthday    VARCHAR(10) NOT NULL DEFAULT '',          -- 生日（YYYY-MM-DD，用于生日提醒）
  remark      VARCHAR(200) NOT NULL DEFAULT '',         -- 快捷备注（如：左裤脚改窄 2cm）
  created_at  VARCHAR(19) NOT NULL DEFAULT '',         -- 创建时间
  updated_at  VARCHAR(19) NOT NULL DEFAULT '',         -- 更新时间
  UNIQUE KEY uniq_customer_store_phone (store_id, phone),
  KEY idx_customer_store_last4 (store_id, phone_last4),
  KEY idx_customer_store_birthday (store_id, birthday)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

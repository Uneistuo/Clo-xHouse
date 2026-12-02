/**
 * 商家间进货接口测试
 * - 纯函数：优惠分摊（尾差落最后一行）、令牌哈希、付款状态推导、手机号脱敏
 * - 路由：创建（扣库存/库存不足）、分享预览（不泄露手机号）、手机号匹配、
 *         幂等导入、超量收货、每日付款限次、审核通过、权限隔离
 * 数据库使用 jest mock，不依赖真实 MySQL。
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');

const mockDb = { get: jest.fn(), all: jest.fn(), run: jest.fn(), transaction: jest.fn() };
jest.mock('../db', () => ({
  db: mockDb,
  init: jest.fn().mockResolvedValue(),
  closePool: jest.fn().mockResolvedValue(),
  nowStr: () => '2026-12-03 12:00:00',
  daysAgoStr: () => '2026-11-26 12:00:00'
}));

const config = require('../config');
const { createApp } = require('../server');
const { allocateDiscount, hashToken, derivePaymentStatus, maskPhone, phoneHint } = require('../utils/purchase');

const ADMIN = { id: 1, username: 'boss', store_id: 1, role: 'owner', is_platform: 0, token_version: 0 };
const token = jwt.sign({ id: 1, username: 'boss', storeId: 1, role: 'owner' }, config.JWT_SECRET, {
  expiresIn: '1h'
});
const authed = (req) => req.set('Authorization', `Bearer ${token}`);

let app;
beforeAll(() => {
  app = createApp();
});
beforeEach(() => {
  jest.clearAllMocks();
});

describe('进货纯函数', () => {
  test('优惠按行金额比例分摊，尾差落最后一行，合计严格等于应付', () => {
    // 三行金额：100、100、100 元，优惠 10 元 -> 每行分摊 333/333/334 分
    const r = allocateDiscount(
      [
        { unitPrice: 100, quantity: 1 },
        { unitPrice: 100, quantity: 1 },
        { unitPrice: 100, quantity: 1 }
      ],
      10
    );
    expect(r.subtotalCents).toBe(30000);
    expect(r.discountCents).toBe(1000);
    expect(r.shares.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(r.lineAmounts.reduce((a, b) => a + b, 0)).toBe(r.dueCents);
    expect(r.dueCents).toBe(29000);
  });

  test('优惠大于商品总额 -> 抛错', () => {
    expect(() => allocateDiscount([{ unitPrice: 10, quantity: 1 }], 11)).toThrow('不能大于');
  });

  test('非法单价 / 数量 -> 抛错', () => {
    expect(() => allocateDiscount([{ unitPrice: -1, quantity: 1 }], 0)).toThrow('成交价');
    expect(() => allocateDiscount([{ unitPrice: 1, quantity: 0 }], 0)).toThrow('数量');
  });

  test('令牌哈希稳定且不可逆（64 位 hex）', () => {
    const h1 = hashToken('abc');
    const h2 = hashToken('abc');
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
    expect(h1).not.toBe('abc');
  });

  test('付款状态推导', () => {
    expect(derivePaymentStatus(0, 100)).toBe('unpaid');
    expect(derivePaymentStatus(50, 100)).toBe('partial');
    expect(derivePaymentStatus(100, 100)).toBe('paid');
  });

  test('手机号脱敏只保留后四位', () => {
    expect(maskPhone('13800138000')).toBe('138****8000');
    expect(phoneHint('13800138000')).toContain('8000');
    expect(phoneHint('13800138000')).not.toContain('13800138000');
  });
});

/** 事务 mock：按 SQL 模式返回 */
function buildTx(overrides = {}) {
  const tx = {
    get: jest.fn(async (sql) => {
      if (overrides.get) {
        const r = overrides.get(sql);
        if (r !== undefined) return r;
      }
      if (/FROM goods WHERE id = \? AND store_id/.test(sql)) {
        return {
          id: 1,
          store_id: 1,
          name: '纯棉T恤',
          goods_no: 'T001',
          image: '',
          price: 100,
          stock: 10,
          is_deleted: 0
        };
      }
      if (/FROM goods_sku WHERE goods_id = \? AND color = \? AND size = \?/.test(sql)) {
        return { id: 11, goods_id: 1, color: '', size: '', stock: 10 };
      }
      if (/COUNT\(\*\) AS c FROM goods_sku/.test(sql)) return { c: 1 };
      if (/FROM purchase_trade WHERE trade_no/.test(sql)) return null;
      return null;
    }),
    run: jest.fn(async (sql) => {
      if (overrides.run) {
        const r = overrides.run(sql);
        if (r !== undefined) return r;
      }
      if (/INSERT INTO purchase_trade\b/.test(sql)) return { insertId: 500, changes: 1 };
      if (/INSERT INTO purchase_trade_item/.test(sql)) return { insertId: 1, changes: 1 };
      if (/UPDATE goods_sku SET stock = stock -/.test(sql)) return { changes: 1 };
      if (/UPDATE goods SET stock = stock -/.test(sql)) return { changes: 1 };
      return { changes: 1, insertId: 0 };
    }),
    all: jest.fn(async () => [])
  };
  return tx;
}

/** 通用 db.get：认证查询返回 ADMIN */
function dbGetWith(handler) {
  return async (sql, params) => {
    if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
    if (handler) {
      const r = handler(sql, params);
      if (r !== undefined) return r;
    }
    return null;
  };
}

describe('POST /api/purchase-trades 创建进货订单', () => {
  test('成功创建：扣减 SKU 与商品库存，返回一次性分享令牌', async () => {
    const tx = buildTx();
    mockDb.get.mockImplementation(
      dbGetWith((sql) => {
        if (/billing_expire_at FROM store/.test(sql)) return { billing_expire_at: '2099-12-31 23:59:59' };
        if (/SELECT name FROM store/.test(sql)) return { name: '供货店' };
        return undefined;
      })
    );
    mockDb.transaction.mockImplementation(async (fn) => fn(tx));

    const res = await authed(request(app).post('/api/purchase-trades')).send({
      items: [{ goodsId: 1, color: '', size: '', quantity: 2, price: 100 }],
      buyerPhone: '13800138000',
      discountAmount: 10
    });

    expect(res.body.code).toBe(0);
    expect(res.body.data.tradeNo).toMatch(/^PT\d{14}$/);
    expect(res.body.data.shareToken).toMatch(/^[a-f0-9]{64}$/);
    expect(res.body.data.amountDue).toBe('190.00');
    expect(res.body.data.amountBeforeDiscount).toBe('200.00');
    expect(tx.run.mock.calls.some(([sql]) => /INSERT INTO purchase_trade\b/.test(sql))).toBe(true);
    expect(tx.run.mock.calls.some(([sql]) => /UPDATE goods_sku SET stock = stock -/.test(sql))).toBe(true);
    expect(tx.run.mock.calls.some(([sql]) => /UPDATE goods SET stock = stock -/.test(sql))).toBe(true);
  });

  test('库存不足 -> 不写入订单', async () => {
    const tx = buildTx({
      get: (sql) => {
        if (/FROM goods WHERE id = \? AND store_id/.test(sql)) {
          return {
            id: 1,
            store_id: 1,
            name: '纯棉T恤',
            goods_no: 'T001',
            image: '',
            price: 100,
            stock: 0,
            is_deleted: 0
          };
        }
        if (/FROM goods_sku WHERE goods_id = \? AND color = \? AND size = \?/.test(sql)) {
          return { id: 11, goods_id: 1, color: '', size: '', stock: 0 };
        }
        return undefined;
      }
    });
    mockDb.get.mockImplementation(
      dbGetWith((sql) => {
        if (/billing_expire_at FROM store/.test(sql)) return { billing_expire_at: '2099-12-31 23:59:59' };
        if (/SELECT name FROM store/.test(sql)) return { name: '供货店' };
        return undefined;
      })
    );
    mockDb.transaction.mockImplementation(async (fn) => fn(tx));

    const res = await authed(request(app).post('/api/purchase-trades')).send({
      items: [{ goodsId: 1, quantity: 1, price: 100 }],
      buyerPhone: '13800138000'
    });

    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('库存不足');
    expect(tx.run.mock.calls.some(([sql]) => /INSERT INTO purchase_trade\b/.test(sql))).toBe(false);
  });

  test('采购方手机号非法 -> code=1', async () => {
    mockDb.get.mockImplementation(dbGetWith());
    const res = await authed(request(app).post('/api/purchase-trades')).send({
      items: [{ goodsId: 1, quantity: 1, price: 100 }],
      buyerPhone: '123'
    });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('手机号');
  });
});

describe('GET /api/purchase-share/:token 匿名预览', () => {
  test('返回脱敏预览，不包含完整买家手机号', async () => {
    const trade = {
      id: 500,
      supplier_name: '供货店',
      buyer_phone: '13800138000',
      trade_status: 'awaiting_buyer',
      installments_allowed: 1,
      amount_before_discount: '200.00',
      discount_amount: '10.00',
      amount_due: '190.00',
      share_expires_at: '2027-01-02 12:00:00',
      revoked_at: ''
    };
    mockDb.get.mockResolvedValue(trade);
    mockDb.all.mockResolvedValue([
      {
        goods_no: 'T001',
        goods_name: '纯棉T恤',
        image: '',
        color: '',
        size: '',
        quantity: 2,
        unit_price: '100.00',
        discount_share: '10.00',
        line_amount: '190.00'
      }
    ]);

    const res = await request(app).get('/api/purchase-share/abcdef');
    expect(res.body.code).toBe(0);
    expect(res.body.data.supplierName).toBe('供货店');
    expect(res.body.data.items).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain('13800138000');
    expect(res.body.data.items[0].goodsName).toBe('纯棉T恤');
  });

  test('无效令牌 -> code=1', async () => {
    mockDb.get.mockResolvedValue(null);
    const res = await request(app).get('/api/purchase-share/nope');
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('无效');
  });
});

describe('POST /api/purchase-share/:token/match-phone 手机号匹配', () => {
  const trade = {
    id: 500,
    buyer_phone: '13800138000',
    trade_status: 'awaiting_buyer',
    share_expires_at: '2027-01-02 12:00:00',
    revoked_at: ''
  };

  test('不匹配：只返回尾号提示，不返回完整号码', async () => {
    mockDb.get.mockResolvedValue(trade);
    const res = await request(app).post('/api/purchase-share/abc/match-phone').send({ phone: '13900139000' });
    expect(res.body.code).toBe(0);
    expect(res.body.data.matched).toBe(false);
    expect(res.body.data.hint).toContain('8000');
    expect(JSON.stringify(res.body)).not.toContain('13800138000');
  });

  test('匹配且已有账号：返回 hasAccount 与短期票据', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM purchase_trade WHERE share_token_hash/.test(sql)) return trade;
      if (/FROM admin WHERE phone/.test(sql)) return { id: 9 };
      return null;
    });
    const res = await request(app).post('/api/purchase-share/abc/match-phone').send({ phone: '13800138000' });
    expect(res.body.code).toBe(0);
    expect(res.body.data.matched).toBe(true);
    expect(res.body.data.hasAccount).toBe(true);
    expect(res.body.data.flowTicket).toBeTruthy();
  });
});

describe('POST /api/purchase-trades/:id/import 导入幂等', () => {
  test('已导入 -> 直接返回原结果，不重复创建商品', async () => {
    const trade = {
      id: 500,
      trade_no: 'PT20261203123456',
      supplier_store_id: 2,
      supplier_name: '供货店',
      buyer_phone: '13800138000',
      buyer_store_id: 1,
      trade_status: 'confirmed',
      amount_due: '190.00',
      paid_amount: '0.00'
    };
    mockDb.get.mockImplementation(async (sql) => {
      // 注意：phone 查询必须在通用 admin 查询之前判断，否则会被通用分支吞掉
      if (/SELECT phone FROM admin WHERE id/.test(sql)) return { phone: '13800138000' };
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      if (/FROM purchase_import WHERE trade_id/.test(sql)) return { id: 1, buyer_store_id: 1 };
      return null;
    });
    mockDb.all.mockResolvedValue([{ id: 7, goods_name: 'T恤', quantity: 2 }]);

    const res = await authed(request(app).post('/api/purchase-trades/500/import')).send({
      items: [{ itemId: 7, retailPrice: 199 }]
    });
    expect(res.body.code).toBe(0);
    expect(res.body.message).toContain('已导入');
    expect(mockDb.transaction).not.toHaveBeenCalled();
  });

  test('账号手机号与订单不一致 -> 拒绝导入', async () => {
    const trade = {
      id: 500,
      buyer_phone: '13800138000',
      buyer_store_id: 1,
      trade_status: 'awaiting_buyer'
    };
    mockDb.get.mockImplementation(async (sql) => {
      if (/SELECT phone FROM admin WHERE id/.test(sql)) return { phone: '13900139000' };
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      return null;
    });

    const res = await authed(request(app).post('/api/purchase-trades/500/import')).send({
      items: [{ itemId: 7, retailPrice: 199 }]
    });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('8000');
  });
});

describe('POST /api/purchase-trades/:id/receipts 收货', () => {
  test('累计收货超过订购量 -> 拒绝', async () => {
    const trade = { id: 500, buyer_store_id: 1, trade_status: 'shipped', buyer_phone: '13800138000' };
    const tx = buildTx({
      get: (sql) => {
        if (/FROM purchase_trade_item WHERE id = \? AND trade_id/.test(sql)) {
          return { id: 7, trade_id: 500, quantity: 2, received_quantity: 2, goods_name: 'T恤' };
        }
        return undefined;
      }
    });
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      return null;
    });
    mockDb.transaction.mockImplementation(async (fn) => fn(tx));

    const res = await authed(request(app).post('/api/purchase-trades/500/receipts')).send({
      items: [{ itemId: 7, quantity: 1 }]
    });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('超过订购量');
  });
});

describe('POST /api/purchase-trades/:id/payments 付款提交', () => {
  test('每日第 4 次提交 -> 拒绝', async () => {
    const trade = {
      id: 500,
      buyer_store_id: 1,
      trade_status: 'shipped',
      buyer_phone: '13800138000',
      amount_due: '100.00',
      paid_amount: '0.00',
      installments_allowed: 1
    };
    const tx = buildTx({
      get: (sql) => {
        if (/COUNT\(\*\) AS c FROM purchase_payment WHERE trade_id = \? AND submit_date/.test(sql)) return { c: 3 };
        return undefined;
      }
    });
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      return null;
    });
    mockDb.transaction.mockImplementation(async (fn) => fn(tx));

    const res = await authed(request(app).post('/api/purchase-trades/500/payments')).send({
      amount: 100,
      proofUrl: 'https://example.com/proof.jpg'
    });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('上限');
  });

  test('分期关闭时金额不足 -> 要求一次结清', async () => {
    const trade = {
      id: 500,
      buyer_store_id: 1,
      trade_status: 'shipped',
      buyer_phone: '13800138000',
      amount_due: '100.00',
      paid_amount: '0.00',
      installments_allowed: 0
    };
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      return null;
    });

    const res = await authed(request(app).post('/api/purchase-trades/500/payments')).send({
      amount: 50,
      proofUrl: 'https://example.com/proof.jpg'
    });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('一次结清');
  });
});

describe('POST /api/purchase-trades/:id/payments/:pid/review 审核', () => {
  test('通过付款：累加已结金额，全部收货则交易完成', async () => {
    const trade = {
      id: 500,
      supplier_store_id: 1,
      buyer_store_id: 2,
      trade_status: 'received',
      amount_due: '100.00',
      paid_amount: '0.00'
    };
    const payment = { id: 3, trade_id: 500, amount: '100.00', status: 'pending_review' };
    const tx = buildTx({
      get: (sql) => {
        if (/FROM purchase_payment WHERE id = \? AND trade_id/.test(sql)) return payment;
        if (/SELECT amount_due, paid_amount, installments_allowed, trade_status FROM purchase_trade/.test(sql)) {
          return { amount_due: '100.00', paid_amount: '0.00', installments_allowed: 1, trade_status: 'received' };
        }
        if (/COUNT\(\*\) AS c FROM purchase_payment WHERE trade_id = \? AND status = 'approved'/.test(sql)) {
          return { c: 0 };
        }
        return undefined;
      }
    });
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      if (/FROM purchase_payment WHERE id = \? AND trade_id/.test(sql)) return payment;
      return null;
    });
    mockDb.transaction.mockImplementation(async (fn) => fn(tx));

    const res = await authed(request(app).post('/api/purchase-trades/500/payments/3/review')).send({
      action: 'approve'
    });
    expect(res.body.code).toBe(0);
    expect(res.body.data.status).toBe('approved');
    expect(res.body.data.paymentStatus).toBe('paid');
    expect(tx.run.mock.calls.some(([sql]) => /trade_status = 'completed'/.test(sql))).toBe(true);
  });

  test('重复审核 -> 拒绝', async () => {
    const trade = { id: 500, supplier_store_id: 1 };
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      if (/FROM purchase_payment WHERE id = \? AND trade_id/.test(sql)) {
        return { id: 3, trade_id: 500, status: 'approved' };
      }
      return null;
    });

    const res = await authed(request(app).post('/api/purchase-trades/500/payments/3/review')).send({
      action: 'approve'
    });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('已审核');
  });
});

describe('POST /api/purchase-trades/:id/share 重新生成分享', () => {
  test('供货方重新生成：返回一次性令牌并更新哈希', async () => {
    const trade = { id: 500, supplier_store_id: 1, trade_status: 'awaiting_buyer' };
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      return null;
    });
    mockDb.run.mockResolvedValue({ changes: 1 });

    const res = await authed(request(app).post('/api/purchase-trades/500/share'));
    expect(res.body.code).toBe(0);
    expect(res.body.data.shareToken).toMatch(/^[a-f0-9]{64}$/);
    expect(res.body.data.shareExpiresAt).toBeTruthy();
    expect(mockDb.run.mock.calls.some(([sql]) => /share_token_hash = \?/.test(sql))).toBe(true);
  });

  test('非供货方 -> 拒绝', async () => {
    const trade = { id: 500, supplier_store_id: 2, trade_status: 'awaiting_buyer' };
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) return trade;
      return null;
    });

    const res = await authed(request(app).post('/api/purchase-trades/500/share'));
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('无权');
  });
});

describe('权限隔离', () => {
  test('导入前（buyer_store_id=0）手机号一致的采购方可查看详情', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      // phone 查询必须先于通用 admin 查询
      if (/SELECT phone FROM admin WHERE id/.test(sql)) return { phone: '13800138000' };
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) {
        return {
          id: 500,
          supplier_store_id: 2,
          buyer_store_id: 0,
          buyer_phone: '13800138000',
          trade_status: 'awaiting_buyer'
        };
      }
      return null;
    });
    mockDb.all.mockResolvedValue([]);

    const res = await authed(request(app).get('/api/purchase-trades/500'));
    expect(res.body.code).toBe(0);
    expect(res.body.data.role).toBe('buyer');
    expect(res.body.data.tradeStatus).toBe('awaiting_buyer');
  });

  test('导入前手机号不一致 -> 拒绝查看', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/SELECT phone FROM admin WHERE id/.test(sql)) return { phone: '13900139000' };
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) {
        return {
          id: 500,
          supplier_store_id: 2,
          buyer_store_id: 0,
          buyer_phone: '13800138000',
          trade_status: 'awaiting_buyer'
        };
      }
      return null;
    });
    mockDb.all.mockResolvedValue([]);

    const res = await authed(request(app).get('/api/purchase-trades/500'));
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('无权');
  });

  test('无关店铺不能查看交易详情', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT \* FROM purchase_trade WHERE id/.test(sql)) {
        return { id: 500, supplier_store_id: 2, buyer_store_id: 3 };
      }
      return null;
    });

    const res = await authed(request(app).get('/api/purchase-trades/500'));
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('无权');
  });

  test('未登录访问进货列表 -> 401', async () => {
    const res = await request(app).get('/api/purchase-trades');
    expect(res.status).toBe(401);
  });
});

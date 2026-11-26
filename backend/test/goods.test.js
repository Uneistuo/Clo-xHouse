/**
 * 商品接口与安全基线测试（P1-1 / P0-4 / P0-5 / P3-2）
 * 覆盖：商品列表 SKU 批量查询（无 N+1）、图片上传类型/大小/扩展名限制、错误脱敏、未知接口 404
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const mockDb = { get: jest.fn(), all: jest.fn(), run: jest.fn(), transaction: jest.fn() };
jest.mock('../db', () => ({
  db: mockDb,
  init: jest.fn().mockResolvedValue(),
  closePool: jest.fn().mockResolvedValue(),
  nowStr: () => '2026-10-16 12:00:00',
  daysAgoStr: () => '2026-10-09 12:00:00'
}));

const config = require('../config');
const { createApp } = require('../server');

const ADMIN = { id: 1, username: 'boss', store_id: 1, role: 'owner', is_platform: 0 };
const token = jwt.sign({ id: 1, username: 'boss', storeId: 1, role: 'owner' }, config.JWT_SECRET, { expiresIn: '1h' });
const authed = (req) => req.set('Authorization', `Bearer ${token}`);

let app;
beforeAll(() => {
  app = createApp();
});
beforeEach(() => {
  jest.clearAllMocks();
  // 清空 once 队列，避免上一用例残留的 mockResolvedValueOnce 串到下一用例
  mockDb.all.mockReset();
  mockDb.run.mockReset();
  mockDb.transaction.mockReset();
  // 默认：仅满足鉴权中间件的账号查询；各用例可覆盖
  mockDb.get.mockImplementation(async (sql) => {
    if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
    return null;
  });
});

describe('GET /api/goods 商品列表（P1-1 无 N+1）', () => {
  test('SKU 仅一次 IN 批量查询，无论列表多少条商品', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/COUNT\(\*\) AS c FROM goods/.test(sql)) return { c: 3 };
      return null;
    });
    const goodsRows = [
      { id: 1, name: 'A', price: 10, stock: 1, store_id: 1, on_sale: 1, is_deleted: 0 },
      { id: 2, name: 'B', price: 20, stock: 2, store_id: 1, on_sale: 1, is_deleted: 0 },
      { id: 3, name: 'C', price: 30, stock: 3, store_id: 1, on_sale: 1, is_deleted: 0 }
    ];
    const skuRows = [
      { id: 1, goods_id: 1, color: '黑色', size: 'M', stock: 1 },
      { id: 2, goods_id: 2, color: '白色', size: 'L', stock: 2 },
      { id: 3, goods_id: 3, color: '', size: '', stock: 3 }
    ];
    mockDb.all
      .mockResolvedValueOnce(goodsRows) // 1. 商品列表
      .mockResolvedValueOnce(skuRows); // 2. SKU 批量 IN 查询

    const res = await authed(request(app).get('/api/goods?status=on&page=1&pageSize=20'));
    expect(res.body.code).toBe(0);
    expect(res.body.data.list).toHaveLength(3);
    // SKU 查询恰好 2 次 db.all（列表 + SKU 批量），不存在逐条查询
    expect(mockDb.all).toHaveBeenCalledTimes(2);
    expect(mockDb.all.mock.calls[1][0]).toContain('IN (?,?,?)');
    // SKU 按 goods_id 正确分组
    expect(res.body.data.list[0].skus[0]).toMatchObject({ color: '黑色', stock: 1 });
    expect(res.body.data.list[2].skus[0]).toMatchObject({ color: '', stock: 3 });
  });

  test('数据库错误 -> 前端仅收到脱敏信息（P0-5）', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      // 模拟 db 层已脱敏的数据库错误
      const err = new Error('服务器内部错误');
      err.isSanitized = true;
      throw err;
    });

    const res = await authed(request(app).get('/api/goods'));
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('服务器内部错误');
    expect(JSON.stringify(res.body)).not.toMatch(/sql|SELECT|ER_|mysql/i);
  });
});

describe('POST /api/upload 图片上传限制（P0-4）', () => {
  const uploadDir = config.UPLOAD_DIR;
  const created = [];

  afterEach(() => {
    for (const f of created.splice(0)) {
      try {
        fs.unlinkSync(f);
      } catch (e) {
        /* ignore */
      }
    }
  });

  test('非图片类型（text/plain）被拒绝且不落盘', async () => {
    const res = await authed(request(app).post('/api/upload')).attach('file', Buffer.from('not an image'), {
      filename: 'evil.txt',
      contentType: 'text/plain'
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('JPG/PNG/WebP');
  });

  test('图片 MIME 但扩展名伪装（.php）被拒绝', async () => {
    const res = await authed(request(app).post('/api/upload')).attach('file', Buffer.from('fake'), {
      filename: 'shell.php',
      contentType: 'image/jpeg'
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(1);
  });

  test('超过大小限制被拒绝', async () => {
    const big = Buffer.alloc(config.UPLOAD_MAX_BYTES + 1024, 0xff);
    const res = await authed(request(app).post('/api/upload')).attach('file', big, {
      filename: 'big.jpg',
      contentType: 'image/jpeg'
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('大小');
  });

  test('合法图片上传成功：文件名随机、扩展名来自白名单', async () => {
    const res = await authed(request(app).post('/api/upload')).attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), {
      filename: 'photo.jpg',
      contentType: 'image/jpeg'
    });
    expect(res.body.code).toBe(0);
    // 本地存储模式返回 /uploads/<时间戳>-<24位随机hex>.jpg
    expect(res.body.data.url).toMatch(/^\/uploads\/\d+-[a-f0-9]{24}\.jpg$/);
    const saved = path.join(uploadDir, path.basename(res.body.data.url));
    expect(fs.existsSync(saved)).toBe(true);
    created.push(saved);
    // 原始文件名未被使用，随机文件名不可预测
    expect(res.body.data.url).not.toContain('photo');
  });
});

describe('未知 API 与未登录', () => {
  test('未知 /api 路径返回 JSON 404，而非 HTML', async () => {
    const res = await request(app).get('/api/not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 1, message: '接口不存在' });
  });
});

/** 事务 mock：直接执行回调并记录所有 SQL 调用 */
function makeTx(insertId = 7) {
  return {
    get: jest.fn(async () => null),
    all: jest.fn(async () => []),
    run: jest.fn(async (sql) =>
      /INSERT INTO goods \(/.test(sql) ? { insertId, changes: 1 } : { changes: 1, insertId: 0 }
    )
  };
}
function useTx(tx) {
  mockDb.transaction.mockImplementation(async (fn) => fn(tx));
}

describe('POST /api/goods 新增与 parseGoodsBody 边界（M3）', () => {
  test('多 SKU：总库存求和、浮点价格四舍五入、字段 trim、批量写 SKU', async () => {
    const tx = makeTx();
    useTx(tx);
    const res = await authed(request(app).post('/api/goods')).send({
      name: '  纯棉T恤  ',
      price: 99.456,
      goodsNo: ' T001 ',
      skus: [
        { color: ' 红 ', size: ' M ', stock: 2 },
        { color: '', size: ' L ', stock: 3 }
      ]
    });
    expect(res.body.code).toBe(0);
    expect(res.body.data.id).toBe(7);
    const insert = tx.run.mock.calls.find(([sql]) => /INSERT INTO goods \(/.test(sql));
    expect(insert[1][0]).toBe('纯棉T恤'); // name trim
    expect(insert[1][3]).toBe(99.46); // 99.456 -> 99.46
    expect(insert[1][7]).toBe(5); // 2 + 3 总库存
    expect(tx.run.mock.calls.filter(([sql]) => /INSERT INTO goods_sku/.test(sql))).toHaveLength(2);
    const sku = tx.run.mock.calls.find(([sql]) => /INSERT INTO goods_sku/.test(sql));
    expect(sku[1].slice(1)).toEqual(['红', 'M', 2]); // color/size trim
  });

  test('单规格兼容：无 skus 时用 stock 生成一行空规格', async () => {
    const tx = makeTx();
    useTx(tx);
    const res = await authed(request(app).post('/api/goods')).send({ name: '单品', price: 10, stock: 4 });
    expect(res.body.code).toBe(0);
    const skuCalls = tx.run.mock.calls.filter(([sql]) => /INSERT INTO goods_sku/.test(sql));
    expect(skuCalls).toHaveLength(1);
    expect(skuCalls[0][1]).toEqual([7, '', '', 4]);
  });

  test('空商品名 / 非法价格 / 负数库存 / 空 SKU 数组均被拒绝且不写库', async () => {
    const cases = [
      { name: '   ', price: 10 },
      { name: 'A' },
      { name: 'A', price: 10, stock: -1 },
      { name: 'A', price: 10, skus: [] },
      { name: 'A', price: 10, skus: [{ color: '红', size: 'M', stock: -2 }] }
    ];
    for (const body of cases) {
      const tx = makeTx();
      useTx(tx);
      const res = await authed(request(app).post('/api/goods')).send(body);
      expect(res.body.code).toBe(1);
      expect(tx.run).not.toHaveBeenCalled();
    }
  });

  test('事务抛错 -> 返回「新增失败」，不暴露原始错误', async () => {
    // 真实 DB 错误会经 db.js 脱敏为「服务器内部错误」后再抛出
    mockDb.transaction.mockImplementation(async () => {
      throw Object.assign(new Error('服务器内部错误'), { isSanitized: true });
    });
    const res = await authed(request(app).post('/api/goods')).send({ name: 'A', price: 1, stock: 1 });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toBe('服务器内部错误');
    expect(JSON.stringify(res.body)).not.toMatch(/ER_|SELECT|sql/i);
  });
});

describe('GET /api/goods/:id 详情（M3）', () => {
  test('详情返回 SKU 列表', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      return { id: 1, name: 'A', price: 10, store_id: 1 };
    });
    mockDb.all.mockResolvedValueOnce([{ id: 5, color: '红', size: 'M', stock: 2 }]);
    const res = await authed(request(app).get('/api/goods/1'));
    expect(res.body.code).toBe(0);
    expect(res.body.data.skus).toEqual([{ id: 5, color: '红', size: 'M', stock: 2 }]);
  });

  test('商品不存在 -> code 1', async () => {
    const res = await authed(request(app).get('/api/goods/999'));
    expect(res.body).toEqual({ code: 1, message: '商品不存在' });
  });

  test('数据库错误 -> 500 脱敏', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      throw Object.assign(new Error('服务器内部错误'), { isSanitized: true });
    });
    const res = await authed(request(app).get('/api/goods/1'));
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('服务器内部错误');
  });
});

describe('GET /api/goods 筛选（M3）', () => {
  test('关键词与分类筛选拼入 SQL 参数', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/COUNT\(\*\) AS c FROM goods/.test(sql)) return { c: 0 };
      return null;
    });
    mockDb.all.mockResolvedValueOnce([]);
    const res = await authed(request(app).get('/api/goods?keyword=T&categoryId=3'));
    expect(res.body.code).toBe(0);
    const countCall = mockDb.get.mock.calls.find(([sql]) => /COUNT\(\*\)/.test(sql));
    expect(countCall[1]).toEqual([1, '%T%', '%T%', 3]);
    expect(mockDb.all.mock.calls[0][0]).toContain('g.name LIKE ?');
    expect(mockDb.all.mock.calls[0][0]).toContain('g.category_id = ?');
  });
});

describe('PUT /api/goods/:id 编辑与状态/删除（M3）', () => {
  test('编辑商品：全量重建 SKU（DELETE + INSERT）', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      if (/SELECT id FROM goods WHERE id = \? AND store_id/.test(sql)) return { id: 1 };
      return null;
    });
    const tx = makeTx();
    useTx(tx);
    const res = await authed(request(app).put('/api/goods/1')).send({
      name: '新版',
      price: 20,
      skus: [{ color: '黑', size: 'L', stock: 9 }]
    });
    expect(res.body.message).toBe('保存成功');
    expect(tx.run.mock.calls.some(([sql]) => /DELETE FROM goods_sku WHERE goods_id = \?/.test(sql))).toBe(true);
    expect(tx.run.mock.calls.some(([sql]) => /UPDATE goods SET name=/.test(sql))).toBe(true);
    expect(tx.run.mock.calls.filter(([sql]) => /INSERT INTO goods_sku/.test(sql))).toHaveLength(1);
  });

  test('编辑不存在的商品 -> 商品不存在', async () => {
    const res = await authed(request(app).put('/api/goods/999')).send({ name: 'x', price: 1 });
    expect(res.body.message).toBe('商品不存在');
  });

  test('编辑时请求体非法 -> 参数错误', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      return { id: 1 };
    });
    const res = await authed(request(app).put('/api/goods/1')).send({ name: '', price: 1 });
    expect(res.body.code).toBe(1);
  });

  test('事务抛错 -> 保存失败', async () => {
    mockDb.get.mockImplementation(async (sql) => {
      if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
      return { id: 1 };
    });
    mockDb.transaction.mockImplementation(async () => {
      throw Object.assign(new Error('服务器内部错误'), { isSanitized: true });
    });
    const res = await authed(request(app).put('/api/goods/1')).send({ name: 'A', price: 1, stock: 1 });
    expect(res.body.message).toBe('服务器内部错误');
  });

  test('上架 / 下架状态流转，SQL 带 store_id 防越权', async () => {
    mockDb.run.mockResolvedValueOnce({ changes: 1 });
    const up = await authed(request(app).put('/api/goods/1/status')).send({ onSale: 1 });
    expect(up.body.message).toBe('已上架');
    const [sql, params] = mockDb.run.mock.calls[0];
    expect(sql).toContain('on_sale = ?');
    expect(sql).toContain('store_id = ?');
    expect(params[0]).toBe(1);
    expect(params[3]).toBe(1);

    mockDb.run.mockResolvedValueOnce({ changes: 1 });
    const down = await authed(request(app).put('/api/goods/1/status')).send({ onSale: 0 });
    expect(down.body.message).toBe('已下架');
    expect(mockDb.run.mock.calls[1][1][0]).toBe(0);
  });

  test('状态下架到不存在的商品 -> 商品不存在', async () => {
    mockDb.run.mockResolvedValueOnce({ changes: 0 });
    const res = await authed(request(app).put('/api/goods/999/status')).send({ onSale: 1 });
    expect(res.body.message).toBe('商品不存在');
  });

  test('软删除只置 is_deleted = 1', async () => {
    mockDb.run.mockResolvedValueOnce({ changes: 1 });
    const res = await authed(request(app).delete('/api/goods/1'));
    expect(res.body.message).toBe('已删除');
    expect(mockDb.run.mock.calls[0][0]).toContain('is_deleted = 1');
  });

  test('删除不存在的商品 -> 商品不存在', async () => {
    mockDb.run.mockResolvedValueOnce({ changes: 0 });
    const res = await authed(request(app).delete('/api/goods/999'));
    expect(res.body.message).toBe('商品不存在');
  });
});

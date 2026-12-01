/**
 * 认证接口集成测试（P3-2）
 * 覆盖：注册校验/成功、登录失败/成功（db 层使用 jest mock，无需真实 MySQL）
 */
const request = require('supertest');
const bcrypt = require('bcryptjs');

// mock 数据库模块（测试不依赖真实 MySQL）
const mockDb = { get: jest.fn(), all: jest.fn(), run: jest.fn(), transaction: jest.fn() };
jest.mock('../db', () => ({
  db: mockDb,
  init: jest.fn().mockResolvedValue(),
  closePool: jest.fn().mockResolvedValue(),
  nowStr: () => '2026-10-16 12:00:00',
  daysAgoStr: () => '2026-10-09 12:00:00'
}));

const { createApp } = require('../server');

let app;
beforeAll(() => {
  app = createApp();
});
beforeEach(() => {
  jest.clearAllMocks();
});

const ADMIN_VIEW = {
  id: 1,
  username: 'shop01',
  store_id: 0,
  role: 'staff',
  is_platform: 0,
  store_name: null,
  bind_code: null
};

describe('POST /api/auth/register', () => {
  const VALID_BODY = { phone: '13800138000', nickname: '陈裁缝', password: '123456' };

  test('缺少手机号/昵称/密码 -> code=1', async () => {
    const res = await request(app).post('/api/auth/register').send({});
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('手机号');
  });

  test('手机号格式非法 -> code=1', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...VALID_BODY, phone: '12345' });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('手机号');
  });

  test('昵称格式非法 -> code=1', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...VALID_BODY, nickname: '123裁' });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('昵称');
  });

  test('密码过短 -> code=1', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...VALID_BODY, password: '123' });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('密码长度');
  });

  test('手机号已被注册 -> code=1', async () => {
    mockDb.get.mockResolvedValueOnce({ id: 1 });
    const res = await request(app).post('/api/auth/register').send(VALID_BODY);
    expect(res.body.code).toBe(1);
    expect(res.body.message).toContain('已被注册');
  });

  test('注册成功 -> 系统派发账号（1 位大写 + 1 位小写 + 4 位数字）', async () => {
    mockDb.get
      .mockResolvedValueOnce(null) // 手机号查重：不存在
      .mockResolvedValueOnce({ ...ADMIN_VIEW, username: 'Kx3045', nickname: '陈裁缝' }); // findAdminView
    mockDb.run.mockResolvedValue({ insertId: 1, changes: 1 });

    const res = await request(app).post('/api/auth/register').send(VALID_BODY);
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(0);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.admin.username).toMatch(/^[A-Z][a-z]\d{4}$/);
    expect(res.body.data.admin.nickname).toBe('陈裁缝');
    // 派发账号 + bcrypt 密码 + 手机号 + 昵称 写入 admin 表
    const [sql, params] = mockDb.run.mock.calls[0];
    expect(sql).toContain('INSERT INTO admin');
    expect(params[0]).toMatch(/^[A-Z][a-z]\d{4}$/);
    expect(bcrypt.compareSync('123456', params[1])).toBe(true);
    expect(params[2]).toBe('陈裁缝');
    expect(params[3]).toBe('13800138000');
  });

  test('派发撞号（ER_DUP_ENTRY）自动重试', async () => {
    mockDb.get.mockResolvedValueOnce(null).mockResolvedValueOnce(ADMIN_VIEW);
    mockDb.run
      .mockRejectedValueOnce(Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY' }))
      .mockResolvedValueOnce({ insertId: 2, changes: 1 });

    const res = await request(app).post('/api/auth/register').send(VALID_BODY);
    expect(res.body.code).toBe(0);
    expect(mockDb.run).toHaveBeenCalledTimes(2);
  });
});

describe('POST /api/auth/login', () => {
  test('缺少参数 -> code=1', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'shop01' });
    expect(res.body.code).toBe(1);
  });

  test('账号不存在 -> code=1（不暴露具体原因）', async () => {
    mockDb.get.mockResolvedValueOnce(null);
    const res = await request(app).post('/api/auth/login').send({ username: 'nobody', password: '123456' });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toBe('账号或密码错误');
  });

  test('密码错误 -> code=1', async () => {
    mockDb.get.mockResolvedValueOnce({
      id: 1,
      username: 'shop01',
      password: bcrypt.hashSync('right-pass', 10),
      store_id: 0,
      role: 'staff',
      is_platform: 0
    });
    const res = await request(app).post('/api/auth/login').send({ username: 'shop01', password: 'wrong-pass' });
    expect(res.body.code).toBe(1);
    expect(res.body.message).toBe('账号或密码错误');
  });

  test('登录成功 -> 返回 token 与店铺信息', async () => {
    mockDb.get
      .mockResolvedValueOnce({
        id: 1,
        username: 'shop01',
        password: bcrypt.hashSync('123456', 10),
        store_id: 3,
        role: 'owner',
        is_platform: 1
      })
      .mockResolvedValueOnce({
        id: 1,
        username: 'shop01',
        store_id: 3,
        role: 'owner',
        is_platform: 1,
        store_name: '测试店铺',
        bind_code: 'ABCD2345'
      });

    const res = await request(app).post('/api/auth/login').send({ username: 'shop01', password: '123456' });
    expect(res.body.code).toBe(0);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.admin).toMatchObject({
      id: 1,
      username: 'shop01',
      storeId: 3,
      storeName: '测试店铺',
      role: 'owner',
      isPlatform: true
    });
  });

  test('手机号登录 -> 与派发账号等效（username OR phone 查询）', async () => {
    mockDb.get
      .mockResolvedValueOnce({
        id: 1,
        username: 'Kx3045',
        password: bcrypt.hashSync('123456', 10),
        store_id: 3,
        role: 'owner',
        is_platform: 0
      })
      .mockResolvedValueOnce({
        id: 1,
        username: 'Kx3045',
        store_id: 3,
        role: 'owner',
        is_platform: 0,
        store_name: '测试店铺',
        bind_code: 'ABCD2345'
      });

    const res = await request(app).post('/api/auth/login').send({ username: '13800138000', password: '123456' });
    expect(res.body.code).toBe(0);
    // 查询同时命中 username 与 phone 两个条件
    expect(mockDb.get.mock.calls[0][1]).toEqual(['13800138000', '13800138000']);
    expect(mockDb.get.mock.calls[0][0]).toContain('username = ? OR phone = ?');
    expect(res.body.data.admin.username).toBe('Kx3045');
  });
});

describe('GET /api/health', () => {
  test('数据库可用 -> 200 且包含版本/内存/运行时间', async () => {
    mockDb.get.mockResolvedValueOnce({ ok: 1 });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.code).toBe(0);
    expect(res.body.data.status).toBe('up');
    expect(res.body.data.db).toBe('up');
    expect(res.body.data.memory).toBeTruthy();
    expect(res.body.data.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  test('数据库不可用 -> 503 且 status=down', async () => {
    mockDb.get.mockRejectedValueOnce(new Error('数据库不可用'));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.data.status).toBe('down');
    expect(res.body.data.db).toBe('down');
  });
});

/**
 * v1.19.0 发行验收回归测试
 * 覆盖：M2 全局 1MB / 上传路由 8MB 分层限制、S1 base64 magic number 校验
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
  nowStr: () => '2026-11-26 12:00:00',
  daysAgoStr: () => '2026-11-26 12:00:00'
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
  mockDb.get.mockImplementation(async (sql) => {
    if (/FROM admin WHERE id = \?/.test(sql)) return ADMIN;
    return null;
  });
});

describe('M2 body 限制分层', () => {
  test('全局 1MB：匿名 POST 超过 1MB 的 JSON 返回 413', async () => {
    const big = 'x'.repeat(1024 * 1024 + 1024);
    const res = await request(app).post('/api/auth/login').send({ username: big, password: 'x' });
    expect(res.status).toBe(413);
  });

  test('content-length >8MB 预检直接 413（R5，不经过解析）', async () => {
    const res = await request(app)
      .post('/api/upload/base64')
      .set('Content-Length', String(8 * 1024 * 1024 + 1));
    expect(res.status).toBe(413);
    expect(res.body.code).toBe(1);
  });

  test('上传路由专属 8MB：>1MB 的 base64 JSON 不被全局 413 拦截', async () => {
    const big = 'a'.repeat(1024 * 1024 + 1024);
    const res = await authed(request(app).post('/api/upload/base64')).send({ data: big, mime: 'image/png' });
    // 已穿过全局 1MB 限制；进入路由后因 magic number 不符返回 400，而不是 413
    expect(res.status).not.toBe(413);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('图片格式与声明不符');
  });
});

describe('S1 base64 magic number 校验', () => {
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

  test('声明 image/png 但内容是脚本 -> 400 拒绝', async () => {
    const payload = Buffer.from('<script>alert(1)</script>').toString('base64');
    const res = await authed(request(app).post('/api/upload/base64')).send({ data: payload, mime: 'image/png' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('图片格式与声明不符');
  });

  test('声明与内容不符（JPEG 头声明 PNG）-> 400 拒绝', async () => {
    const payload = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64');
    const res = await authed(request(app).post('/api/upload/base64')).send({ data: payload, mime: 'image/png' });
    expect(res.status).toBe(400);
  });

  test('WebP 仅 RIFF 标识（无 WEBP）-> 400 拒绝（R3）', async () => {
    const wav = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]);
    const res = await authed(request(app).post('/api/upload/base64')).send({
      data: wav.toString('base64'),
      mime: 'image/webp'
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('图片格式与声明不符');
  });

  test('合法 WebP（RIFF + WEBP）-> 校验通过（R3）', async () => {
    const webp = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x00]);
    const res = await authed(request(app).post('/api/upload/base64')).send({
      data: webp.toString('base64'),
      mime: 'image/webp'
    });
    expect(res.body.code).toBe(0);
    created.push(path.join(config.UPLOAD_DIR, path.basename(res.body.data.url)));
  });

  test('合法 PNG 文件头 -> 校验通过并异步落盘', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const res = await authed(request(app).post('/api/upload/base64')).send({
      data: png.toString('base64'),
      mime: 'image/png'
    });
    expect(res.body.code).toBe(0);
    expect(res.body.data.url).toMatch(/^\/uploads\/\d+-[a-f0-9]{24}\.png$/);
    created.push(path.join(config.UPLOAD_DIR, path.basename(res.body.data.url)));
  });
});

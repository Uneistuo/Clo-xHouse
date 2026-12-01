/**
 * 商家账号接口（自由注册 + 绑定店铺模式）
 * POST /api/auth/register  注册 { phone, nickname, password }  —— 账号由系统派发，注册不建店，注册后可创建店铺或用店铺码加入
 * POST /api/auth/login     登录 { username, password }
 *
 * 安全（P0-2）：登录/注册接口均带频率限制（默认 15 分钟窗口，每 IP 最多 10 次），
 * 超限返回 429 + { code: 1, message }，防止暴力破解/撞库。
 */
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { db } = require('../db');
const config = require('../config');
const logger = require('../utils/logger');
const { publicMessage } = require('../utils/errors');
const auth = require('../middleware/auth');

/** 构造认证接口频率限制中间件（登录/注册各一个独立计数器） */
function createAuthLimiter() {
  return rateLimit({
    windowMs: config.RATE_LIMIT.WINDOW_MS,
    max: config.RATE_LIMIT.MAX,
    standardHeaders: true, // 返回 RateLimit-* 响应头
    legacyHeaders: false,
    // 超限返回结构与其他业务错误保持一致：{ code: 1, message }
    handler: (req, res) => {
      logger.warn({ ip: req.ip, url: req.originalUrl }, 'auth rate limit exceeded');
      res.status(429).json({ code: 1, message: '尝试次数过多，请 15 分钟后再试' });
    }
  });
}

/** 签发 JWT（storeId=0 表示尚未绑定店铺，绑定后重新签发/重新登录） */
function signToken(admin) {
  return jwt.sign(
    {
      id: admin.id,
      username: admin.username,
      storeId: admin.store_id,
      role: admin.role,
      // 令牌版本：改密码时自增，旧 Token 由 auth 中间件比对后失效
      tv: Number(admin.token_version || 0)
    },
    config.JWT_SECRET,
    { expiresIn: config.JWT_EXPIRES }
  );
}

/** 系统派发登录账号：一位大写字母 + 一位小写字母 + 4 位数字（如 Kx3045） */
function genUsername() {
  const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const LOWER = 'abcdefghijklmnopqrstuvwxyz';
  const digits = String(Math.floor(Math.random() * 1e4)).padStart(4, '0');
  return UPPER[Math.floor(Math.random() * 26)] + LOWER[Math.floor(Math.random() * 26)] + digits;
}

/** 查询账号（含店铺名称），返回给前端的 admin 视图 */
async function findAdminView(username) {
  return db.get(
    `
    SELECT a.id, a.username, a.nickname, a.store_id, a.role, a.is_platform, a.token_version,
           s.name AS store_name, s.bind_code
    FROM admin a LEFT JOIN store s ON s.id = a.store_id
    WHERE a.username = ?
  `,
    [username]
  );
}

/** 统一构造返回给前端的 admin 对象（isPlatform 用于展示平台管理入口） */
function adminPayload(view) {
  return {
    id: view.id,
    username: view.username,
    nickname: view.nickname || '',
    storeId: view.store_id,
    storeName: view.store_name,
    role: view.role,
    isPlatform: !!view.is_platform
  };
}

/**
 * @openapi
 * /api/auth/register:
 *   post:
 *     tags: [认证]
 *     summary: 注册商家账号（账号由系统派发，注册后可创建店铺或用店铺码加入）
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phone, nickname, password]
 *             properties:
 *               phone: { type: string, example: '13800138000', description: 11 位大陆手机号，全库唯一 }
 *               nickname: { type: string, example: 陈裁缝, description: 2-20 位，汉字或英文开头，可含数字 }
 *               password: { type: string, example: '123456', description: 6-32 位 }
 *     responses:
 *       200:
 *         description: 注册成功返回 token 与账号信息（username 为系统派发的登录账号）；失败返回 code=1 + message
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         token: { type: string }
 *                         admin: { type: object, description: '{ id, username, nickname, storeId, storeName, role, isPlatform }' }
 *       429: { description: '频率限制（默认 15 分钟 10 次）' }
 */
// ============ 注册（不建店，不受限制；账号由系统派发） ============
router.post('/register', createAuthLimiter(), async (req, res) => {
  try {
    const body = req.body || {};
    const phone = String(body.phone || '').trim();
    const nickname = String(body.nickname || '').trim();
    const password = String(body.password || '');

    if (!phone || !nickname || !password) {
      return res.json({ code: 1, message: '请填写手机号、昵称和密码' });
    }
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      return res.json({ code: 1, message: '请输入正确的 11 位手机号' });
    }
    if (!/^[\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]{1,19}$/.test(nickname)) {
      return res.json({ code: 1, message: '昵称需为 2-20 位，以汉字或英文开头，可含数字' });
    }
    if (password.length < 6 || password.length > 32) {
      return res.json({ code: 1, message: '密码长度需为 6-32 位' });
    }
    const phoneExists = await db.get('SELECT id FROM admin WHERE phone = ?', [phone]);
    if (phoneExists) {
      return res.json({ code: 1, message: '该手机号已被注册' });
    }

    // 派发登录账号（1 位大写字母 + 1 位小写字母 + 4 位数字）；撞上唯一索引自动重试
    let username = '';
    for (let i = 0; i < 5 && !username; i++) {
      try {
        username = genUsername();
        await db.run(
          "INSERT INTO admin (username, password, nickname, phone, store_id, role) VALUES (?, ?, ?, ?, 0, 'staff')",
          [username, bcrypt.hashSync(password, 10), nickname, phone]
        );
      } catch (e) {
        if (e && e.code === 'ER_DUP_ENTRY') {
          username = '';
          continue;
        }
        throw e;
      }
    }
    if (!username) {
      return res.json({ code: 1, message: '账号派发失败，请重试' });
    }

    const admin = await findAdminView(username);
    res.json({
      code: 0,
      data: { token: signToken(admin), admin: adminPayload(admin) },
      message: '注册成功'
    });
  } catch (e) {
    logger.error({ err: e, phone: (req.body || {}).phone }, 'register failed');
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     tags: [认证]
 *     summary: 登录（支持派发账号或注册手机号 + 密码；默认 15 分钟窗口每 IP 最多 10 次，超限 429）
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, password]
 *             properties:
 *               username: { type: string, example: admin, description: 派发账号（如 Kx3045）或注册手机号，二选一 }
 *               password: { type: string, example: admin123 }
 *     responses:
 *       200:
 *         description: 登录成功返回 token 与账号信息；账号或密码错误返回 code=1
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         token: { type: string }
 *                         admin: { type: object, description: '{ id, username, storeId, storeName, role, isPlatform }' }
 *       429: { description: '登录尝试次数过多' }
 */
// ============ 登录 ============
router.post('/login', createAuthLimiter(), async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.json({ code: 1, message: '请输入账号或手机号和密码' });
    }
    // 同一输入框兼容两种登录方式：系统派发账号 / 注册手机号（两种格式天然不重叠）
    const account = String(username).trim();
    const admin = await db.get('SELECT * FROM admin WHERE username = ? OR phone = ?', [account, account]);
    if (!admin || !bcrypt.compareSync(String(password), admin.password)) {
      return res.json({ code: 1, message: '账号或密码错误' });
    }
    const view = await findAdminView(admin.username);
    res.json({
      code: 0,
      data: { token: signToken(view), admin: adminPayload(view) }
    });
  } catch (e) {
    logger.error({ err: e }, 'login failed');
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

// ============ 修改密码（登录后可调用；成功后旧 Token 全部失效） ============
router.post('/password', auth, async (req, res) => {
  try {
    const body = req.body || {};
    const oldPassword = String(body.oldPassword || '');
    const newPassword = String(body.newPassword || '');

    if (!oldPassword || !newPassword) {
      return res.json({ code: 1, message: '请填写原密码和新密码' });
    }
    if (newPassword.length < 6 || newPassword.length > 32) {
      return res.json({ code: 1, message: '新密码长度需为 6-32 位' });
    }
    if (newPassword === oldPassword) {
      return res.json({ code: 1, message: '新密码不能与原密码相同' });
    }

    const admin = await db.get('SELECT * FROM admin WHERE id = ?', [req.admin.id]);
    if (!admin || !bcrypt.compareSync(oldPassword, admin.password)) {
      return res.json({ code: 1, message: '原密码不正确' });
    }

    // 自增 token_version：所有已签发 Token 立即失效，仅返回本次新签发的 Token
    await db.run('UPDATE admin SET password = ?, token_version = token_version + 1 WHERE id = ?', [
      bcrypt.hashSync(newPassword, 10),
      admin.id
    ]);
    const fresh = await db.get('SELECT * FROM admin WHERE id = ?', [admin.id]);
    const view = await findAdminView(fresh.username);
    logger.info({ adminId: admin.id }, 'password changed, tokens invalidated');
    res.json({
      code: 0,
      data: { token: signToken(fresh), admin: adminPayload(view) },
      message: '密码已修改，其他设备需要重新登录'
    });
  } catch (e) {
    logger.error({ err: e, adminId: req.admin && req.admin.id }, 'change password failed');
    res.status(500).json({ code: 1, message: publicMessage(e, '密码修改失败，请稍后重试') });
  }
});

module.exports = router;

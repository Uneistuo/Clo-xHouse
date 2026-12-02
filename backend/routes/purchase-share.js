/**
 * 进货分享（扫码 / 链接）接口 —— 匿名预览 + 手机号匹配 + 领取 + 注册
 *
 * GET  /api/purchase-share/:token              匿名预览（脱敏：不含手机号/内部 ID/库存）
 * POST /api/purchase-share/:token/match-phone  提交完整手机号，匹配成功返回短期流程票据
 * POST /api/purchase-share/:token/claim        已登录后再次核对账号手机号（返回交易与店铺选择信息）
 * POST /api/purchase-share/:token/register     新账号注册（手机号由服务端从分享记录锁定，客户端不可替换）
 *
 * 安全：令牌只存 SHA-256；预览不返回买家手机号；匹配失败只提示尾号；
 *      匹配 / 注册接口带频率限制，降低号码与令牌枚举风险（方案第 8 节）。
 */
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { publicMessage } = require('../utils/errors');
const { db, nowStr } = require('../db');
const config = require('../config');
const logger = require('../utils/logger');
const auth = require('../middleware/auth');
const { hashToken, phoneHint, serializeTrade, serializePreview } = require('../utils/purchase');

/** 分享相关写接口频率限制：每 IP 每分钟 20 次 */
const shareLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn({ ip: req.ip, url: req.originalUrl }, 'purchase share rate limit exceeded');
    res.status(429).json({ code: 1, message: '操作过于频繁，请稍后再试' });
  }
});

/** 按明文令牌读取有效分享交易（只存哈希；撤销/过期均拒绝） */
async function loadShareTrade(token) {
  const hash = hashToken(token);
  if (!hash || hash === hashToken('')) throw new Error('分享链接无效');
  const trade = await db.get('SELECT * FROM purchase_trade WHERE share_token_hash = ?', [hash]);
  if (!trade) throw new Error('分享链接无效或已撤销');
  if (trade.revoked_at) throw new Error('分享链接已被供货方撤销');
  if (!trade.share_expires_at || trade.share_expires_at <= nowStr())
    throw new Error('分享链接已过期，请联系供货方重新分享');
  return trade;
}

/** 读取交易商品快照 */
async function loadItems(tradeId) {
  return db.all('SELECT * FROM purchase_trade_item WHERE trade_id = ? ORDER BY id ASC', [tradeId]);
}

/** 签发短期扫码流程票据（一次性用途由 claim/import 的账号手机号二次校验兜底） */
function signFlowTicket(trade) {
  return jwt.sign(
    { tid: trade.id, purpose: 'purchase-share', ph: hashToken(trade.buyer_phone).slice(0, 16) },
    config.JWT_SECRET,
    { expiresIn: '30m' }
  );
}

/** 系统派发登录账号：一位大写字母 + 一位小写字母 + 4 位数字（与 auth 路由一致） */
function genUsername() {
  const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const LOWER = 'abcdefghijklmnopqrstuvwxyz';
  const digits = String(Math.floor(Math.random() * 1e4)).padStart(4, '0');
  return UPPER[Math.floor(Math.random() * 26)] + LOWER[Math.floor(Math.random() * 26)] + digits;
}

/** 签发登录 Token（与 auth / store 路由 payload 保持一致） */
function signToken(admin) {
  return jwt.sign(
    {
      id: admin.id,
      username: admin.username,
      storeId: admin.store_id,
      role: admin.role,
      tv: Number(admin.token_version || 0)
    },
    config.JWT_SECRET,
    { expiresIn: config.JWT_EXPIRES }
  );
}

/**
 * @openapi
 * /api/purchase-share/{token}:
 *   get:
 *     tags: [进货]
 *     summary: 匿名获取进货分享预览（脱敏，不含手机号/内部 ID）
 *     security: []
 *     parameters:
 *       - { in: path, name: token, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: 'data = { supplierName, tradeStatus, items[], amountDue, shareExpiresAt }' }
 * /api/purchase-share/{token}/match-phone:
 *   post:
 *     tags: [进货]
 *     summary: 提交完整手机号匹配分享订单（失败只返回尾号提示）
 *     security: []
 *     parameters:
 *       - { in: path, name: token, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phone]
 *             properties:
 *               phone: { type: string, example: '13800138000' }
 *     responses:
 *       200: { description: 'data = { matched, hasAccount, phoneLast4, flowTicket? }' }
 * /api/purchase-share/{token}/claim:
 *   post:
 *     tags: [进货]
 *     summary: 登录后核对账号手机号，返回交易详情与店铺选择信息
 *     parameters:
 *       - { in: path, name: token, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: 'data = { trade, currentStoreId, myStores, hasStore }' }
 * /api/purchase-share/{token}/register:
 *   post:
 *     tags: [进货]
 *     summary: 新账号注册（手机号锁定为分享订单的采购方手机号）
 *     security: []
 *     parameters:
 *       - { in: path, name: token, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [nickname, password]
 *             properties:
 *               nickname: { type: string, example: 采购小陈 }
 *               password: { type: string, example: '123456' }
 *     responses:
 *       200: { description: 'data = { token, admin }' }
 */
router.get('/:token', async (req, res) => {
  try {
    const trade = await loadShareTrade(req.params.token);
    const items = await loadItems(trade.id);
    res.json({ code: 0, data: serializePreview(trade, items) });
  } catch (e) {
    res.json({ code: 1, message: publicMessage(e, '分享链接无效') });
  }
});

router.post('/:token/match-phone', shareLimiter, async (req, res) => {
  try {
    const trade = await loadShareTrade(req.params.token);
    if (trade.trade_status !== 'awaiting_buyer') {
      return res.json({ code: 1, message: '该进货订单已确认，无法再次匹配' });
    }
    const phone = String((req.body || {}).phone || '').trim();
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      return res.json({ code: 1, message: '请输入正确的 11 位手机号' });
    }
    if (phone !== trade.buyer_phone) {
      // 只返回尾号提示，不泄露完整号码
      return res.json({ code: 0, data: { matched: false, hint: phoneHint(trade.buyer_phone) } });
    }
    const account = await db.get('SELECT id FROM admin WHERE phone = ?', [phone]);
    res.json({
      code: 0,
      data: {
        matched: true,
        hasAccount: !!account,
        phoneLast4: phone.slice(-4),
        flowTicket: signFlowTicket(trade)
      }
    });
  } catch (e) {
    res.json({ code: 1, message: publicMessage(e, '手机号匹配失败') });
  }
});

router.post('/:token/claim', auth, async (req, res) => {
  try {
    const trade = await loadShareTrade(req.params.token);
    const admin = await db.get('SELECT id, phone, store_id FROM admin WHERE id = ?', [req.admin.id]);
    if (!admin) return res.json({ code: 1, message: '账号不存在，请重新登录' });
    if (admin.phone !== trade.buyer_phone) {
      return res.json({ code: 1, message: phoneHint(trade.buyer_phone) });
    }
    const items = await loadItems(trade.id);
    const myStores = await db.all('SELECT id, name, created_at FROM store WHERE owner_id = ? ORDER BY id ASC', [
      req.admin.id
    ]);
    res.json({
      code: 0,
      data: {
        trade: serializeTrade(trade, items, { includePhone: true }),
        currentStoreId: req.admin.storeId || 0,
        myStores,
        hasStore: !!req.admin.storeId || myStores.length > 0
      }
    });
  } catch (e) {
    res.json({ code: 1, message: publicMessage(e, '领取失败') });
  }
});

router.post('/:token/register', shareLimiter, async (req, res) => {
  try {
    const trade = await loadShareTrade(req.params.token);
    if (trade.trade_status !== 'awaiting_buyer') {
      return res.json({ code: 1, message: '该进货订单已确认，无需注册' });
    }
    const body = req.body || {};
    const nickname = String(body.nickname || '').trim();
    const password = String(body.password || '');
    if (!nickname || !password) return res.json({ code: 1, message: '请填写昵称和密码' });
    if (!/^[\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9]{1,19}$/.test(nickname)) {
      return res.json({ code: 1, message: '昵称需为 2-20 位，以汉字或英文开头，可含数字' });
    }
    if (password.length < 6 || password.length > 32) {
      return res.json({ code: 1, message: '密码长度需为 6-32 位' });
    }
    // 手机号由服务端从分享记录取得，客户端不能替换
    const phone = trade.buyer_phone;
    const exists = await db.get('SELECT id FROM admin WHERE phone = ?', [phone]);
    if (exists) {
      return res.json({ code: 1, message: '该手机号已注册，请直接登录后领取' });
    }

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
    if (!username) return res.json({ code: 1, message: '账号派发失败，请重试' });

    const admin = await db.get(
      `SELECT a.id, a.username, a.nickname, a.store_id, a.role, a.is_platform, a.token_version,
              s.name AS store_name
       FROM admin a LEFT JOIN store s ON s.id = a.store_id WHERE a.username = ?`,
      [username]
    );
    res.json({
      code: 0,
      data: {
        token: signToken(admin),
        admin: {
          id: admin.id,
          username: admin.username,
          nickname: admin.nickname || '',
          storeId: admin.store_id,
          storeName: admin.store_name || null,
          role: admin.role,
          isPlatform: !!admin.is_platform
        }
      },
      message: '注册成功，请创建或选择店铺后导入商品'
    });
  } catch (e) {
    logger.error({ err: e }, 'purchase share register failed');
    res.status(500).json({ code: 1, message: publicMessage(e, '注册失败，请稍后重试') });
  }
});

module.exports = router;

/**
 * 商家间进货交易接口（供货端 + 采购端）
 *
 * 供货端（当前店铺为 supplier_store_id）：
 *   POST /api/purchase-trades                          创建进货订单（事务扣库存 + 生成分享令牌）
 *   GET  /api/purchase-trades?role=supplier            本店供货交易列表
 *   GET  /api/purchase-trades/:id                      交易详情（含付款审核记录）
 *   POST /api/purchase-trades/:id/revoke-share         撤销尚未确认的分享
 *   POST /api/purchase-trades/:id/ship                 填写发货信息
 *   POST /api/purchase-trades/:id/cancel               未发货时取消并恢复库存
 *   POST /api/purchase-trades/:id/payments/:pid/review 审核付款凭证
 *
 * 采购端（当前店铺为 buyer_store_id）：
 *   POST /api/purchase-trades/:id/import               设置本店零售价并导入商品（幂等）
 *   POST /api/purchase-trades/:id/receipts             确认收货（原子增加可售库存）
 *   POST /api/purchase-trades/:id/payments             提交付款凭证
 *   GET  /api/purchase-trades?role=buyer               本店采购交易列表
 *
 * 所有写入均由后端从认证身份 / 数据库读取店铺、手机号、价格与状态；
 * 不信任客户端提交的 supplierStoreId、手机号、应付金额、已结金额或已收数量。
 */
const express = require('express');
const router = express.Router();
const { publicMessage } = require('../utils/errors');
const { db, nowStr } = require('../db');
const auth = require('../middleware/auth');
const requireStore = require('../middleware/requireStore');
const logger = require('../utils/logger');
const {
  toCents,
  money,
  dbCents,
  allocateDiscount,
  genShareToken,
  hashToken,
  genTradeNo,
  phoneHint,
  derivePaymentStatus,
  serializeTrade
} = require('../utils/purchase');

router.use(auth, requireStore);

/** 交易状态字典（合法值校验用） */
const TRADE_STATUS = {
  awaiting_buyer: '待采购方确认',
  confirmed: '已确认',
  shipped: '已发货',
  partially_received: '部分收货',
  received: '已收货',
  completed: '已完成',
  cancelled: '已取消',
  after_sales: '售后中'
};

/** 北京时间 N 天后的时间字符串 */
function futureStr(days) {
  return nowStr(new Date(Date.now() + days * 86400000));
}

/** 开单授权校验（与零售开单一致）；返回错误文案或 null */
async function billingError(storeId) {
  const store = await db.get('SELECT billing_expire_at FROM store WHERE id = ?', [storeId]);
  const now = nowStr();
  if (!store || !store.billing_expire_at || store.billing_expire_at <= now) {
    const reason = store && store.billing_expire_at ? `开单授权已于 ${store.billing_expire_at} 到期` : '开单功能未开通';
    return `${reason}：请联系平台管理员授权或续期`;
  }
  return null;
}

/** 读取交易（不做权限判断，由调用方按角色校验） */
async function getTrade(id) {
  return db.get('SELECT * FROM purchase_trade WHERE id = ?', [id]);
}

/** 当前店铺是否为该交易的供货方 */
function isSupplier(trade, storeId) {
  return trade.supplier_store_id === storeId;
}

/** 当前店铺是否为该交易的采购方 */
function isBuyer(trade, storeId) {
  return !!trade.buyer_store_id && trade.buyer_store_id === storeId;
}

/** 序列化付款记录 */
function mapPayment(p) {
  return {
    id: p.id,
    amount: money(dbCents(p.amount)),
    proofUrl: p.proof_url || '',
    note: p.note || '',
    status: p.status,
    reviewNote: p.review_note || '',
    createdAt: p.created_at || '',
    reviewedAt: p.reviewed_at || ''
  };
}

/**
 * @openapi
 * /api/purchase-trades:
 *   post:
 *     tags: [进货]
 *     summary: 创建进货订单（事务扣减供货方 SKU / 商品库存，生成分享令牌）
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [items, buyerPhone]
 *             properties:
 *               items:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [goodsId, quantity, price]
 *                   properties:
 *                     goodsId: { type: integer }
 *                     color: { type: string }
 *                     size: { type: string }
 *                     quantity: { type: integer, minimum: 1 }
 *                     price: { type: number, description: 成交单价 }
 *               buyerPhone: { type: string, example: '13800138000' }
 *               discountAmount: { type: number, description: 整单优惠 }
 *               installmentsAllowed: { type: boolean }
 *               source: { type: string, enum: [miniapp_link, invoice_qr] }
 *               remark: { type: string }
 *     responses:
 *       200: { description: 'data = { id, tradeNo, shareToken, shareExpiresAt, amountDue }；shareToken 仅返回一次' }
 *   get:
 *     tags: [进货]
 *     summary: 进货交易列表（role=supplier 供货 / role=buyer 采购）
 *     parameters:
 *       - { in: query, name: role, schema: { type: string, enum: [supplier, buyer], default: supplier } }
 *       - { in: query, name: status, schema: { type: string } }
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: pageSize, schema: { type: integer, default: 20, maximum: 200 } }
 *     responses:
 *       200: { description: 'data = { list, total, page, pageSize, role }' }
 * /api/purchase-trades/{id}:
 *   get:
 *     tags: [进货]
 *     summary: 进货交易详情（仅交易双方可见；含商品、付款、收货、导入信息）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     responses:
 *       200: { description: 'data = Trade + role + payments[] + importInfo + receipts[]' }
 * /api/purchase-trades/{id}/revoke-share:
 *   post:
 *     tags: [进货]
 *     summary: 撤销尚未确认的分享（供货方）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     responses:
 *       200: { description: '分享已撤销' }
 * /api/purchase-trades/{id}/share:
 *   post:
 *     tags: [进货]
 *     summary: 重新生成分享链接（供货方，仅待采购方确认；旧链接立即失效）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     responses:
 *       200: { description: 'data = { shareToken, shareExpiresAt }；shareToken 仅本次返回' }
 * /api/purchase-trades/{id}/ship:
 *   post:
 *     tags: [进货]
 *     summary: 填写发货信息（供货方，采购方确认后）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               logisticsCompany: { type: string }
 *               trackingNo: { type: string }
 *     responses:
 *       200: { description: '已发货' }
 * /api/purchase-trades/{id}/cancel:
 *   post:
 *     tags: [进货]
 *     summary: 取消未发货订单并恢复供货方库存（交易双方）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     responses:
 *       200: { description: '进货订单已取消，未发货库存已恢复' }
 * /api/purchase-trades/{id}/import:
 *   post:
 *     tags: [进货]
 *     summary: 采购方设置本店零售价并导入商品（幂等，库存为 0）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [items]
 *             properties:
 *               items:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     itemId: { type: integer }
 *                     retailPrice: { type: number }
 *               requestId: { type: string, description: 幂等请求标识（可选） }
 *     responses:
 *       200: { description: 'data = Trade' }
 * /api/purchase-trades/{id}/receipts:
 *   post:
 *     tags: [进货]
 *     summary: 采购方确认本次收货（原子增加本店可售库存）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               items:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     itemId: { type: integer }
 *                     quantity: { type: integer }
 *     responses:
 *       200: { description: 'data = Trade' }
 * /api/purchase-trades/{id}/payments:
 *   post:
 *     tags: [进货]
 *     summary: 采购方提交付款金额与凭证（每日最多 3 次；分期关闭时须一次结清）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [amount, proofUrl]
 *             properties:
 *               amount: { type: number }
 *               proofUrl: { type: string }
 *               note: { type: string }
 *     responses:
 *       200: { description: 'data = { id }' }
 * /api/purchase-trades/{id}/payments/{paymentId}/review:
 *   post:
 *     tags: [进货]
 *     summary: 供货方审核付款凭证（approve / reject）
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer } }
 *       - { in: path, name: paymentId, required: true, schema: { type: integer } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [action]
 *             properties:
 *               action: { type: string, enum: [approve, reject] }
 *               note: { type: string }
 *     responses:
 *       200: { description: 'data = { status, paymentStatus? }' }
 */

// ============ 创建进货订单 ============
router.post('/', async (req, res) => {
  try {
    const body = req.body || {};
    const items = Array.isArray(body.items) ? body.items : [];
    const buyerPhone = String(body.buyerPhone || '').trim();
    const discountAmount = Number(body.discountAmount || 0);
    const installmentsAllowed = body.installmentsAllowed ? 1 : 0;
    const source = body.source === 'invoice_qr' ? 'invoice_qr' : 'miniapp_link';
    const remark = String(body.remark || '')
      .trim()
      .slice(0, 500);

    if (items.length === 0) return res.json({ code: 1, message: '进货商品不能为空' });
    if (!/^1[3-9]\d{9}$/.test(buyerPhone)) {
      return res.json({ code: 1, message: '请输入采购方正确的 11 位手机号' });
    }

    const billingMsg = await billingError(req.admin.storeId);
    if (billingMsg) return res.json({ code: 1002, message: billingMsg });

    const store = await db.get('SELECT name FROM store WHERE id = ?', [req.admin.storeId]);
    if (!store) return res.json({ code: 1, message: '店铺不存在' });

    const result = await db.transaction(async (tx) => {
      const rows = [];
      for (const it of items) {
        const goodsId = parseInt(it.goodsId, 10);
        const qty = parseInt(it.quantity, 10);
        const unitPrice = Number(it.price);
        if (!goodsId || !Number.isInteger(qty) || qty < 1) throw new Error('商品或数量不合法');
        if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('商品成交价不合法');

        const g = await tx.get('SELECT * FROM goods WHERE id = ? AND store_id = ? AND is_deleted = 0', [
          goodsId,
          req.admin.storeId
        ]);
        if (!g) throw new Error('商品不存在或不属于当前店铺');

        const color = String(it.color || '').trim();
        const size = String(it.size || '').trim();
        const sku = await tx.get('SELECT * FROM goods_sku WHERE goods_id = ? AND color = ? AND size = ?', [
          g.id,
          color,
          size
        ]);
        const skuCountRow = await tx.get('SELECT COUNT(*) AS c FROM goods_sku WHERE goods_id = ?', [g.id]);
        if (skuCountRow.c > 0 && !sku) {
          throw new Error(`商品【${g.name}】不存在规格【${color || '默认'} / ${size || '默认'}】`);
        }
        const avail = sku ? sku.stock : g.stock;
        if (avail < qty) {
          throw new Error(
            `商品【${g.name}】规格【${color || '默认'} / ${size || '默认'}】库存不足（当前库存 ${avail}）`
          );
        }
        rows.push({
          goodsId: g.id,
          skuId: sku ? sku.id : 0,
          goodsNo: g.goods_no || '',
          goodsName: g.name,
          image: g.image || '',
          color,
          size,
          quantity: qty,
          unitPrice
        });
      }

      // 金额与优惠分摊（分为单位，尾差落最后一行）
      const calc = allocateDiscount(
        rows.map((r) => ({ unitPrice: r.unitPrice, quantity: r.quantity })),
        discountAmount
      );

      const now = nowStr();
      const shareToken = genShareToken();
      const shareExpiresAt = futureStr(30); // 默认 30 天有效

      let tradeId = 0;
      let tradeNo = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        tradeNo = genTradeNo();
        try {
          const exists = await tx.get('SELECT id FROM purchase_trade WHERE trade_no = ?', [tradeNo]);
          if (exists) continue;
          const info = await tx.run(
            `INSERT INTO purchase_trade
              (trade_no, supplier_store_id, supplier_name, buyer_phone, trade_status, payment_status,
               installments_allowed, amount_before_discount, discount_amount, amount_due, paid_amount,
               source, remark, share_token_hash, share_expires_at, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'awaiting_buyer', 'unpaid', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
            [
              tradeNo,
              req.admin.storeId,
              store.name,
              buyerPhone,
              installmentsAllowed,
              money(calc.subtotalCents),
              money(calc.discountCents),
              money(calc.dueCents),
              source,
              remark,
              hashToken(shareToken),
              shareExpiresAt,
              req.admin.id,
              now,
              now
            ]
          );
          tradeId = info.insertId;
          break;
        } catch (e) {
          if (e && e.code === 'ER_DUP_ENTRY') continue; // 并发撞号，换号重试
          throw e;
        }
      }
      if (!tradeId) throw new Error('进货单号生成失败，请重试');

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        await tx.run(
          `INSERT INTO purchase_trade_item
            (trade_id, source_goods_id, source_sku_id, goods_no, goods_name, image,
             color, size, quantity, unit_price, discount_share, line_amount, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tradeId,
            r.goodsId,
            r.skuId,
            r.goodsNo,
            r.goodsName,
            r.image,
            r.color,
            r.size,
            r.quantity,
            money(toCents(r.unitPrice)),
            money(calc.shares[i]),
            money(calc.lineAmounts[i]),
            now
          ]
        );

        // 下单即扣库存：SKU + 商品总库存，WHERE stock >= ? 防并发超卖
        if (r.skuId) {
          const dr = await tx.run('UPDATE goods_sku SET stock = stock - ? WHERE id = ? AND stock >= ?', [
            r.quantity,
            r.skuId,
            r.quantity
          ]);
          if (dr.changes === 0) throw new Error(`商品【${r.goodsName}】规格库存不足`);
        }
        const dg = await tx.run('UPDATE goods SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock >= ?', [
          r.quantity,
          now,
          r.goodsId,
          r.quantity
        ]);
        if (dg.changes === 0) throw new Error(`商品【${r.goodsName}】库存不足`);
      }

      return {
        id: tradeId,
        tradeNo,
        shareToken,
        shareExpiresAt,
        amountBeforeDiscount: money(calc.subtotalCents),
        discountAmount: money(calc.discountCents),
        amountDue: money(calc.dueCents)
      };
    });

    res.json({ code: 0, data: result, message: '进货订单已创建' });
  } catch (e) {
    logger.error({ err: e, storeId: req.admin.storeId }, 'create purchase trade failed');
    res.json({ code: 1, message: publicMessage(e, '创建进货订单失败') });
  }
});

// ============ 进货交易列表 ============
router.get('/', async (req, res) => {
  try {
    const role = req.query.role === 'buyer' ? 'buyer' : 'supplier';
    const storeId = req.admin.storeId;
    const status = String(req.query.status || '');
    const size = Math.min(parseInt(req.query.pageSize, 10) || 20, 200);
    const cur = Math.max(parseInt(req.query.page, 10) || 1, 1);

    let where = role === 'buyer' ? ' WHERE t.buyer_store_id = ?' : ' WHERE t.supplier_store_id = ?';
    const params = [storeId];
    if (status && TRADE_STATUS[status]) {
      where += ' AND t.trade_status = ?';
      params.push(status);
    }

    const totalRow = await db.get(`SELECT COUNT(*) AS c FROM purchase_trade t${where}`, params);
    const rows = await db.all(
      `SELECT t.*,
              (SELECT COUNT(*) FROM purchase_trade_item i WHERE i.trade_id = t.id) AS item_count,
              (SELECT COALESCE(SUM(i.quantity), 0) FROM purchase_trade_item i WHERE i.trade_id = t.id) AS quantity_count
       FROM purchase_trade t${where}
       ORDER BY t.id DESC
       LIMIT ? OFFSET ?`,
      [...params, size, (cur - 1) * size]
    );

    const list = rows.map((t) => ({
      ...serializeTrade(t, [], { includePhone: role === 'supplier' }),
      itemCount: t.item_count || 0,
      quantityCount: t.quantity_count || 0
    }));
    res.json({ code: 0, data: { list, total: totalRow.c, page: cur, pageSize: size, role } });
  } catch (e) {
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

// ============ 进货交易详情 ============
router.get('/:id', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    const supplier = isSupplier(trade, req.admin.storeId);
    let buyer = isBuyer(trade, req.admin.storeId);
    // 导入前 buyer_store_id 仍为 0：允许手机号与订单一致的采购方查看，
    // 否则采购方无法进入「确认导入」页（与 import 接口的手机号校验口径一致）。
    if (!supplier && !buyer && !trade.buyer_store_id) {
      const admin = await db.get('SELECT phone FROM admin WHERE id = ?', [req.admin.id]);
      buyer = !!admin && admin.phone === trade.buyer_phone;
    }
    if (!supplier && !buyer) return res.json({ code: 1, message: '无权查看该进货订单' });

    const items = await db.all('SELECT * FROM purchase_trade_item WHERE trade_id = ? ORDER BY id ASC', [trade.id]);
    const payments = await db.all('SELECT * FROM purchase_payment WHERE trade_id = ? ORDER BY id DESC', [trade.id]);
    const importRow = await db.get('SELECT * FROM purchase_import WHERE trade_id = ?', [trade.id]);
    const receipts = await db.all('SELECT * FROM purchase_receipt WHERE trade_id = ? ORDER BY id DESC', [trade.id]);

    res.json({
      code: 0,
      data: {
        ...serializeTrade(trade, items, { includePhone: true }),
        role: supplier ? 'supplier' : 'buyer',
        payments: payments.map(mapPayment),
        importInfo: importRow ? { buyerStoreId: importRow.buyer_store_id, importedAt: importRow.imported_at } : null,
        receipts
      }
    });
  } catch (e) {
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

// ============ 撤销分享（供货方，仅待确认） ============
router.post('/:id/revoke-share', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    if (!isSupplier(trade, req.admin.storeId)) return res.json({ code: 1, message: '无权操作该进货订单' });
    if (trade.trade_status !== 'awaiting_buyer') {
      return res.json({ code: 1, message: '采购方已确认，无法撤销分享' });
    }
    const now = nowStr();
    const r = await db.run(
      `UPDATE purchase_trade SET share_token_hash = NULL, revoked_at = ?, updated_at = ?
       WHERE id = ? AND supplier_store_id = ? AND trade_status = 'awaiting_buyer'`,
      [now, now, trade.id, req.admin.storeId]
    );
    if (r.changes === 0) return res.json({ code: 1, message: '订单状态已变更，请刷新后重试' });
    res.json({ code: 0, message: '分享已撤销，旧链接立即失效' });
  } catch (e) {
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

// ============ 重新生成分享链接（供货方，仅待确认） ============
router.post('/:id/share', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    if (!isSupplier(trade, req.admin.storeId)) return res.json({ code: 1, message: '无权操作该进货订单' });
    if (trade.trade_status !== 'awaiting_buyer') {
      return res.json({ code: 1, message: '采购方已确认，无需再分享' });
    }
    const shareToken = genShareToken();
    const shareExpiresAt = futureStr(30);
    const now = nowStr();
    const r = await db.run(
      `UPDATE purchase_trade
       SET share_token_hash = ?, share_expires_at = ?, revoked_at = '', updated_at = ?
       WHERE id = ? AND supplier_store_id = ? AND trade_status = 'awaiting_buyer'`,
      [hashToken(shareToken), shareExpiresAt, now, trade.id, req.admin.storeId]
    );
    if (r.changes === 0) return res.json({ code: 1, message: '订单状态已变更，请刷新后重试' });
    res.json({
      code: 0,
      data: { shareToken, shareExpiresAt },
      message: '分享链接已生成，旧链接已失效'
    });
  } catch (e) {
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

// ============ 发货（供货方，采购方确认后） ============
router.post('/:id/ship', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    if (!isSupplier(trade, req.admin.storeId)) return res.json({ code: 1, message: '无权操作该进货订单' });
    if (trade.trade_status !== 'confirmed') {
      return res.json({ code: 1, message: '只有采购方确认后的订单可以发货' });
    }
    const body = req.body || {};
    const logisticsCompany = String(body.logisticsCompany || '')
      .trim()
      .slice(0, 60);
    const trackingNo = String(body.trackingNo || '')
      .trim()
      .slice(0, 64);
    if (!logisticsCompany && !trackingNo) {
      return res.json({ code: 1, message: '请填写物流公司或运单号' });
    }
    await db.transaction(async (tx) => {
      const now = nowStr();
      const moved = await tx.run(
        `UPDATE purchase_trade
         SET trade_status = 'shipped', logistics_company = ?, tracking_no = ?, shipped_at = ?, updated_at = ?
         WHERE id = ? AND supplier_store_id = ? AND trade_status = 'confirmed'`,
        [logisticsCompany, trackingNo, now, now, trade.id, req.admin.storeId]
      );
      if (moved.changes === 0) throw new Error('订单状态已变更，请刷新后重试');
      await tx.run('UPDATE purchase_trade_item SET shipped_quantity = quantity WHERE trade_id = ?', [trade.id]);
    });
    res.json({ code: 0, message: '已发货' });
  } catch (e) {
    res.json({ code: 1, message: publicMessage(e, '发货失败') });
  }
});

// ============ 取消（未发货；恢复未发货库存） ============
router.post('/:id/cancel', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    if (!isSupplier(trade, req.admin.storeId) && !isBuyer(trade, req.admin.storeId)) {
      return res.json({ code: 1, message: '无权操作该进货订单' });
    }
    if (!['awaiting_buyer', 'confirmed'].includes(trade.trade_status)) {
      return res.json({ code: 1, message: '当前状态不可取消；已发货订单请走售后处理' });
    }
    const paid = await db.get("SELECT COUNT(*) AS c FROM purchase_payment WHERE trade_id = ? AND status = 'approved'", [
      trade.id
    ]);
    if (Number(paid.c) > 0) {
      return res.json({ code: 1, message: '已有审核通过的付款，请先线下退款并走售后处理' });
    }
    try {
      await db.transaction(async (tx) => {
        const now = nowStr();
        const moved = await tx.run(
          `UPDATE purchase_trade SET trade_status = 'cancelled', cancelled_at = ?, updated_at = ?
           WHERE id = ? AND trade_status IN ('awaiting_buyer','confirmed')`,
          [now, now, trade.id]
        );
        if (moved.changes === 0) throw new Error('订单状态已变更，请刷新后重试');
        const items = await tx.all('SELECT * FROM purchase_trade_item WHERE trade_id = ?', [trade.id]);
        for (const it of items) {
          const restoreQty = it.quantity - (it.shipped_quantity || 0);
          if (restoreQty <= 0) continue;
          if (it.source_sku_id) {
            await tx.run('UPDATE goods_sku SET stock = stock + ? WHERE id = ?', [restoreQty, it.source_sku_id]);
          }
          await tx.run('UPDATE goods SET stock = stock + ?, updated_at = ? WHERE id = ?', [
            restoreQty,
            now,
            it.source_goods_id
          ]);
        }
      });
      res.json({ code: 0, message: '进货订单已取消，未发货库存已恢复' });
    } catch (e) {
      res.json({ code: 1, message: publicMessage(e, '取消失败') });
    }
  } catch (e) {
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

// ============ 采购方导入商品（幂等；库存为 0） ============
router.post('/:id/import', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    // 采购方 = 当前店铺；未绑定采购店铺时允许首次导入绑定
    if (trade.buyer_store_id && trade.buyer_store_id !== req.admin.storeId) {
      return res.json({ code: 1, message: '该进货订单已绑定其他采购店铺' });
    }
    // 账号手机号必须与订单采购方手机号一致（服务端二次校验，不信任客户端）
    const admin = await db.get('SELECT phone FROM admin WHERE id = ?', [req.admin.id]);
    if (!admin || admin.phone !== trade.buyer_phone) {
      return res.json({ code: 1, message: phoneHint(trade.buyer_phone) });
    }

    // 幂等：已导入直接返回原结果
    const existingImport = await db.get('SELECT * FROM purchase_import WHERE trade_id = ?', [trade.id]);
    if (existingImport) {
      const items = await db.all('SELECT * FROM purchase_trade_item WHERE trade_id = ? ORDER BY id ASC', [trade.id]);
      const fresh = await getTrade(trade.id);
      return res.json({
        code: 0,
        data: serializeTrade(fresh, items, { includePhone: true }),
        message: '该进货订单已导入'
      });
    }
    if (!['awaiting_buyer', 'confirmed'].includes(trade.trade_status)) {
      return res.json({ code: 1, message: '当前状态不可导入' });
    }

    const body = req.body || {};
    const priceList = Array.isArray(body.items) ? body.items : [];
    const priceMap = new Map();
    for (const p of priceList) {
      const itemId = parseInt(p.itemId, 10);
      const retailPrice = Number(p.retailPrice);
      if (!itemId || !Number.isFinite(retailPrice) || retailPrice < 0) {
        return res.json({ code: 1, message: '本店零售价不合法' });
      }
      priceMap.set(itemId, Math.round(retailPrice * 100) / 100);
    }
    const items = await db.all('SELECT * FROM purchase_trade_item WHERE trade_id = ? ORDER BY id ASC', [trade.id]);
    for (const it of items) {
      if (!priceMap.has(it.id)) {
        return res.json({ code: 1, message: `请为【${it.goods_name}】设置本店零售价` });
      }
    }

    const requestId = String(body.requestId || '')
      .trim()
      .slice(0, 64);
    const now = nowStr();

    await db.transaction(async (tx) => {
      // 事务内再次检查幂等（并发重复提交）
      const again = await tx.get('SELECT id FROM purchase_import WHERE trade_id = ?', [trade.id]);
      if (again) return;

      const moved = await tx.run(
        `UPDATE purchase_trade
         SET trade_status = 'confirmed', buyer_store_id = ?, buyer_admin_id = ?,
             buyer_confirmed_at = ?, imported_at = ?, updated_at = ?
         WHERE id = ? AND trade_status = 'awaiting_buyer' AND buyer_store_id = 0`,
        [req.admin.storeId, req.admin.id, now, now, now, trade.id]
      );
      if (moved.changes === 0) throw new Error('订单状态已变更，请刷新后重试');

      for (const it of items) {
        const retailPrice = priceMap.get(it.id);
        const gInfo = await tx.run(
          `INSERT INTO goods
            (name, goods_no, image, price, original_price, colors, sizes, stock, category_id,
             store_id, description, on_sale, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, 1, ?, ?)`,
          [
            it.goods_name,
            it.goods_no || '',
            it.image || '',
            retailPrice,
            retailPrice,
            it.color || '',
            it.size || '',
            req.admin.storeId,
            `由进货单 ${trade.trade_no} 导入`,
            now,
            now
          ]
        );
        const goodsId = gInfo.insertId;
        const sInfo = await tx.run('INSERT INTO goods_sku (goods_id, color, size, stock) VALUES (?, ?, ?, 0)', [
          goodsId,
          it.color || '',
          it.size || ''
        ]);
        await tx.run('UPDATE purchase_trade_item SET imported_goods_id = ?, imported_sku_id = ? WHERE id = ?', [
          goodsId,
          sInfo.insertId,
          it.id
        ]);
      }

      await tx.run(
        `INSERT INTO purchase_import (trade_id, buyer_store_id, admin_id, request_id, imported_at)
         VALUES (?, ?, ?, ?, ?)`,
        [trade.id, req.admin.storeId, req.admin.id, requestId, now]
      );
    });

    const fresh = await getTrade(trade.id);
    const freshItems = await db.all('SELECT * FROM purchase_trade_item WHERE trade_id = ? ORDER BY id ASC', [trade.id]);
    res.json({
      code: 0,
      data: serializeTrade(fresh, freshItems, { includePhone: true }),
      message: '商品已导入，库存为 0，确认收货后自动增加可售库存'
    });
  } catch (e) {
    logger.error({ err: e, tradeId: req.params.id }, 'purchase import failed');
    res.json({ code: 1, message: publicMessage(e, '导入失败') });
  }
});

// ============ 采购方确认收货（原子增加本店可售库存） ============
router.post('/:id/receipts', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    if (!isBuyer(trade, req.admin.storeId)) return res.json({ code: 1, message: '无权确认收货' });
    if (!['shipped', 'partially_received'].includes(trade.trade_status)) {
      return res.json({ code: 1, message: '当前状态不可确认收货' });
    }
    const body = req.body || {};
    const list = Array.isArray(body.items) ? body.items : body.itemId ? [body] : [];
    if (!list.length) return res.json({ code: 1, message: '请选择本次收货商品' });

    try {
      await db.transaction(async (tx) => {
        const now = nowStr();
        for (const r of list) {
          const itemId = parseInt(r.itemId, 10);
          const qty = parseInt(r.quantity, 10);
          if (!itemId || !Number.isInteger(qty) || qty < 1) throw new Error('收货数量不合法');
          const it = await tx.get('SELECT * FROM purchase_trade_item WHERE id = ? AND trade_id = ?', [
            itemId,
            trade.id
          ]);
          if (!it) throw new Error('进货商品不存在');
          if (it.received_quantity + qty > it.quantity) {
            throw new Error(`商品【${it.goods_name}】收货数量超过订购量`);
          }
          // 原子更新：累计收货量不得超过订购量
          const upd = await tx.run(
            `UPDATE purchase_trade_item SET received_quantity = received_quantity + ?
             WHERE id = ? AND received_quantity + ? <= quantity`,
            [qty, itemId, qty]
          );
          if (upd.changes === 0) throw new Error(`商品【${it.goods_name}】收货数量超过订购量`);

          // 只有本次确认数量才增加采购方可售库存（供货方库存不共享）
          if (it.imported_goods_id) {
            if (it.imported_sku_id) {
              await tx.run('UPDATE goods_sku SET stock = stock + ? WHERE id = ?', [qty, it.imported_sku_id]);
            }
            await tx.run('UPDATE goods SET stock = stock + ?, updated_at = ? WHERE id = ?', [
              qty,
              now,
              it.imported_goods_id
            ]);
          }
          await tx.run(
            'INSERT INTO purchase_receipt (trade_id, trade_item_id, quantity, admin_id, created_at) VALUES (?, ?, ?, ?, ?)',
            [trade.id, itemId, qty, req.admin.id, now]
          );
        }

        const remain = await tx.get(
          'SELECT COUNT(*) AS c FROM purchase_trade_item WHERE trade_id = ? AND received_quantity < quantity',
          [trade.id]
        );
        if (Number(remain.c) === 0) {
          await tx.run(
            `UPDATE purchase_trade SET trade_status = 'received', received_at = ?, updated_at = ?
             WHERE id = ? AND trade_status IN ('shipped','partially_received')`,
            [now, now, trade.id]
          );
        } else {
          await tx.run(
            `UPDATE purchase_trade SET trade_status = 'partially_received', updated_at = ?
             WHERE id = ? AND trade_status IN ('shipped','partially_received')`,
            [now, trade.id]
          );
        }

        // 全部收货且已结清 -> 交易完成
        const t = await tx.get('SELECT amount_due, paid_amount, trade_status FROM purchase_trade WHERE id = ?', [
          trade.id
        ]);
        if (t && t.trade_status === 'received' && dbCents(t.paid_amount) >= dbCents(t.amount_due)) {
          await tx.run(
            `UPDATE purchase_trade SET trade_status = 'completed', completed_at = ?, updated_at = ?
             WHERE id = ? AND trade_status = 'received'`,
            [now, now, trade.id]
          );
        }
      });
    } catch (e) {
      return res.json({ code: 1, message: publicMessage(e, '确认收货失败') });
    }

    const fresh = await getTrade(trade.id);
    const freshItems = await db.all('SELECT * FROM purchase_trade_item WHERE trade_id = ? ORDER BY id ASC', [trade.id]);
    res.json({
      code: 0,
      data: serializeTrade(fresh, freshItems, { includePhone: true }),
      message: '收货已确认，可售库存已增加'
    });
  } catch (e) {
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

// ============ 采购方提交付款凭证 ============
router.post('/:id/payments', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    if (!isBuyer(trade, req.admin.storeId)) return res.json({ code: 1, message: '无权提交付款' });
    if (['cancelled', 'completed', 'after_sales'].includes(trade.trade_status)) {
      return res.json({ code: 1, message: '当前状态不可提交付款' });
    }

    const body = req.body || {};
    const amountCents = toCents(body.amount);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      return res.json({ code: 1, message: '付款金额必须大于 0' });
    }
    const dueCents = dbCents(trade.amount_due);
    const paidCents = dbCents(trade.paid_amount);
    const remaining = dueCents - paidCents;
    if (amountCents > remaining) {
      return res.json({ code: 1, message: `付款金额不能超过剩余应付金额（${money(remaining)} 元）` });
    }
    if (!trade.installments_allowed && amountCents !== remaining) {
      return res.json({ code: 1, message: '该订单不支持分次结款，请一次结清剩余金额' });
    }
    const proofUrl = String(body.proofUrl || '')
      .trim()
      .slice(0, 1000);
    if (!proofUrl) return res.json({ code: 1, message: '请上传付款凭证' });
    const note = String(body.note || '')
      .trim()
      .slice(0, 500);
    const today = nowStr().slice(0, 10);

    try {
      const result = await db.transaction(async (tx) => {
        const cnt = await tx.get('SELECT COUNT(*) AS c FROM purchase_payment WHERE trade_id = ? AND submit_date = ?', [
          trade.id,
          today
        ]);
        if (Number(cnt.c) >= 3) throw new Error('该订单今日付款凭证提交次数已达上限（3 次）');
        const approved = await tx.get(
          "SELECT COUNT(*) AS c FROM purchase_payment WHERE trade_id = ? AND status = 'approved'",
          [trade.id]
        );
        if (trade.installments_allowed) {
          if (Number(approved.c) >= 3) throw new Error('该订单已审核通过的付款已达 3 笔上限');
        } else if (Number(approved.c) >= 1) {
          throw new Error('该订单已结清，无需再次提交');
        }
        const now = nowStr();
        const info = await tx.run(
          `INSERT INTO purchase_payment
            (trade_id, submit_admin_id, amount, proof_url, note, status, submit_date, created_at)
           VALUES (?, ?, ?, ?, ?, 'pending_review', ?, ?)`,
          [trade.id, req.admin.id, money(amountCents), proofUrl, note, today, now]
        );
        return { id: info.insertId };
      });
      res.json({ code: 0, data: result, message: '付款凭证已提交，等待供货方审核' });
    } catch (e) {
      res.json({ code: 1, message: publicMessage(e, '提交付款失败') });
    }
  } catch (e) {
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

// ============ 供货方审核付款凭证 ============
router.post('/:id/payments/:paymentId/review', async (req, res) => {
  try {
    const trade = await getTrade(req.params.id);
    if (!trade) return res.json({ code: 1, message: '进货订单不存在' });
    if (!isSupplier(trade, req.admin.storeId)) return res.json({ code: 1, message: '无权审核付款' });
    const payment = await db.get('SELECT * FROM purchase_payment WHERE id = ? AND trade_id = ?', [
      req.params.paymentId,
      trade.id
    ]);
    if (!payment) return res.json({ code: 1, message: '付款记录不存在' });
    if (payment.status !== 'pending_review') return res.json({ code: 1, message: '该付款已审核，请勿重复操作' });

    const body = req.body || {};
    const action = String(body.action || '').trim();
    if (!['approve', 'reject'].includes(action)) return res.json({ code: 1, message: '审核动作不合法' });
    const note = String(body.note || '')
      .trim()
      .slice(0, 500);

    try {
      const result = await db.transaction(async (tx) => {
        const p = await tx.get('SELECT * FROM purchase_payment WHERE id = ? AND trade_id = ?', [payment.id, trade.id]);
        if (!p || p.status !== 'pending_review') throw new Error('该付款已审核，请勿重复操作');
        const now = nowStr();

        if (action === 'reject') {
          const r = await tx.run(
            `UPDATE purchase_payment SET status = 'rejected', review_admin_id = ?, review_note = ?, reviewed_at = ?
             WHERE id = ? AND status = 'pending_review'`,
            [req.admin.id, note, now, payment.id]
          );
          if (r.changes === 0) throw new Error('该付款已审核，请勿重复操作');
          return { status: 'rejected' };
        }

        // approve：再次校验金额与笔数上限，防止并发超额
        const t = await tx.get(
          'SELECT amount_due, paid_amount, installments_allowed, trade_status FROM purchase_trade WHERE id = ?',
          [trade.id]
        );
        const dueCents = dbCents(t.amount_due);
        const paidCents = dbCents(t.paid_amount);
        const amountCents = dbCents(p.amount);
        if (paidCents + amountCents > dueCents) throw new Error('本次付款超过剩余应付金额，无法通过');
        const approved = await tx.get(
          "SELECT COUNT(*) AS c FROM purchase_payment WHERE trade_id = ? AND status = 'approved'",
          [trade.id]
        );
        if (Number(approved.c) >= 3) throw new Error('已审核通过的付款已达 3 笔上限');
        if (!t.installments_allowed && Number(approved.c) >= 1) throw new Error('该订单不支持分次结款');

        const r = await tx.run(
          `UPDATE purchase_payment SET status = 'approved', review_admin_id = ?, review_note = ?, reviewed_at = ?
           WHERE id = ? AND status = 'pending_review'`,
          [req.admin.id, note, now, payment.id]
        );
        if (r.changes === 0) throw new Error('该付款已审核，请勿重复操作');

        const newPaid = paidCents + amountCents;
        const newPaymentStatus = derivePaymentStatus(newPaid, dueCents);
        if (t.trade_status === 'received' && newPaid >= dueCents) {
          await tx.run(
            `UPDATE purchase_trade
             SET paid_amount = ?, payment_status = ?, trade_status = 'completed', completed_at = ?, updated_at = ?
             WHERE id = ?`,
            [money(newPaid), newPaymentStatus, now, now, trade.id]
          );
        } else {
          await tx.run('UPDATE purchase_trade SET paid_amount = ?, payment_status = ?, updated_at = ? WHERE id = ?', [
            money(newPaid),
            newPaymentStatus,
            now,
            trade.id
          ]);
        }
        return { status: 'approved', paymentStatus: newPaymentStatus };
      });
      res.json({
        code: 0,
        data: result,
        message: action === 'approve' ? '付款已通过审核' : '付款已驳回'
      });
    } catch (e) {
      res.json({ code: 1, message: publicMessage(e, '审核失败') });
    }
  } catch (e) {
    res.status(500).json({ code: 1, message: publicMessage(e, '服务器内部错误') });
  }
});

module.exports = router;

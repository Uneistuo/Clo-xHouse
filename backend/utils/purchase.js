/**
 * 商家间进货：纯函数工具（金额分摊 / 分享令牌 / 单号 / 手机号脱敏）
 *
 * 金额一律用「分」为整数运算，避免浮点误差；落库时再转成元（DECIMAL(12,2)）。
 * 整单优惠按商品行金额比例分摊，四舍五入到分，尾差分配到最后一行，
 * 保证各行金额之和严格等于订单应付金额（方案第 5 节）。
 */
'use strict';

const crypto = require('crypto');

/** 元 -> 分（四舍五入） */
function toCents(yuan) {
  const n = Number(yuan);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

/** 分 -> 元（保留两位小数的数字，供 DECIMAL 列使用） */
function fromCents(cents) {
  return Math.round(cents) / 100;
}

/** 金额格式化：分 -> "123.45" 字符串 */
function money(cents) {
  return (Math.round(cents) / 100).toFixed(2);
}

/**
 * 计算商品行金额并分摊整单优惠。
 * @param {Array<{unitPrice:number|string, quantity:number|string}>} lines
 * @param {number|string} discountAmount 整单优惠（元）
 * @returns {{subtotalCents:number, discountCents:number, dueCents:number, lineCents:number[], shares:number[], lineAmounts:number[]}}
 */
function allocateDiscount(lines, discountAmount) {
  const lineCents = lines.map((l) => {
    const price = toCents(l.unitPrice);
    const qty = parseInt(l.quantity, 10);
    if (!Number.isFinite(price) || price < 0) throw new Error('商品成交价不合法');
    if (!Number.isInteger(qty) || qty < 1) throw new Error('商品数量不合法');
    return price * qty;
  });
  const subtotalCents = lineCents.reduce((a, b) => a + b, 0);
  const discountCents = toCents(discountAmount || 0);
  if (!Number.isFinite(discountCents) || discountCents < 0) throw new Error('整单优惠不合法');
  if (discountCents > subtotalCents) throw new Error('整单优惠不能大于商品总额');

  const shares = new Array(lineCents.length).fill(0);
  if (discountCents > 0 && subtotalCents > 0) {
    let allocated = 0;
    for (let i = 0; i < lineCents.length; i++) {
      if (i < lineCents.length - 1) {
        // 按行金额比例四舍五入；clamp 防止前面行分摊过多导致最后一行出现负数
        let share = Math.round((discountCents * lineCents[i]) / subtotalCents);
        share = Math.min(share, discountCents - allocated);
        shares[i] = share;
        allocated += share;
      } else {
        // 尾差全部落到最后一行
        shares[i] = discountCents - allocated;
      }
    }
  }

  const lineAmounts = lineCents.map((c, i) => c - shares[i]);
  const dueCents = lineAmounts.reduce((a, b) => a + b, 0);
  return { subtotalCents, discountCents, dueCents, lineCents, shares, lineAmounts };
}

/** 生成分享令牌（≥32 字节随机，返回 hex 原文；数据库只存哈希） */
function genShareToken() {
  return crypto.randomBytes(32).toString('hex');
}

/** 计算令牌 SHA-256（hex），用于数据库查找 */
function hashToken(token) {
  return crypto
    .createHash('sha256')
    .update(String(token || ''))
    .digest('hex');
}

/** 生成进货单号：PT + 日期 + 6 位随机数 */
function genTradeNo() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const rand = String(Math.floor(Math.random() * 900000) + 100000);
  return `PT${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${rand}`;
}

/** 手机号脱敏提示：只暴露后四位（用于不匹配提示，禁止返回完整号码） */
function phoneHint(phone) {
  const s = String(phone || '');
  return `请用尾号 ${s.slice(-4)} 的手机号登录`;
}

/** 手机号掩码：138****8000 */
function maskPhone(phone) {
  const s = String(phone || '');
  if (s.length < 7) return s;
  return `${s.slice(0, 3)}****${s.slice(-4)}`;
}

/** 由已审核金额推导付款状态 */
function derivePaymentStatus(paidCents, dueCents) {
  if (paidCents <= 0) return 'unpaid';
  if (paidCents >= dueCents) return 'paid';
  return 'partial';
}

/** DECIMAL 列（mysql2 返回字符串）转「分」整数 */
function dbCents(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** 序列化单条进货商品行 */
function serializeItem(r) {
  return {
    id: r.id,
    goodsNo: r.goods_no || '',
    goodsName: r.goods_name || '',
    image: r.image || '',
    color: r.color || '',
    size: r.size || '',
    quantity: r.quantity || 0,
    unitPrice: money(dbCents(r.unit_price)),
    discountShare: money(dbCents(r.discount_share)),
    lineAmount: money(dbCents(r.line_amount)),
    shippedQuantity: r.shipped_quantity || 0,
    receivedQuantity: r.received_quantity || 0,
    importedGoodsId: r.imported_goods_id || 0,
    importedSkuId: r.imported_sku_id || 0
  };
}

/**
 * 序列化进货交易（登录后详情 / 列表用）
 * @param {object} t purchase_trade 行
 * @param {Array} items purchase_trade_item 行
 * @param {{ includePhone?: boolean }} opts includePhone=false 时手机号掩码
 */
function serializeTrade(t, items, opts = {}) {
  const dueCents = dbCents(t.amount_due);
  const paidCents = dbCents(t.paid_amount);
  const remainingCents = Math.max(dueCents - paidCents, 0);
  return {
    id: t.id,
    tradeNo: t.trade_no,
    supplierStoreId: t.supplier_store_id,
    supplierName: t.supplier_name || '',
    buyerPhone: opts.includePhone ? t.buyer_phone || '' : maskPhone(t.buyer_phone),
    buyerPhoneLast4: String(t.buyer_phone || '').slice(-4),
    buyerStoreId: t.buyer_store_id || 0,
    tradeStatus: t.trade_status,
    paymentStatus: t.payment_status || derivePaymentStatus(paidCents, dueCents),
    installmentsAllowed: !!t.installments_allowed,
    amountBeforeDiscount: money(dbCents(t.amount_before_discount)),
    discountAmount: money(dbCents(t.discount_amount)),
    amountDue: money(dueCents),
    paidAmount: money(paidCents),
    remainingAmount: money(remainingCents),
    source: t.source || '',
    remark: t.remark || '',
    logisticsCompany: t.logistics_company || '',
    trackingNo: t.tracking_no || '',
    shareExpiresAt: t.share_expires_at || '',
    revokedAt: t.revoked_at || '',
    buyerConfirmedAt: t.buyer_confirmed_at || '',
    importedAt: t.imported_at || '',
    shippedAt: t.shipped_at || '',
    receivedAt: t.received_at || '',
    completedAt: t.completed_at || '',
    cancelledAt: t.cancelled_at || '',
    createdAt: t.created_at || '',
    updatedAt: t.updated_at || '',
    items: (items || []).map(serializeItem)
  };
}

/** 序列化匿名分享预览：不返回内部 ID、买家手机号、库存等敏感字段 */
function serializePreview(t, items) {
  return {
    supplierName: t.supplier_name || '',
    tradeStatus: t.trade_status,
    installmentsAllowed: !!t.installments_allowed,
    amountBeforeDiscount: money(dbCents(t.amount_before_discount)),
    discountAmount: money(dbCents(t.discount_amount)),
    amountDue: money(dbCents(t.amount_due)),
    shareExpiresAt: t.share_expires_at || '',
    items: (items || []).map((r) => ({
      goodsNo: r.goods_no || '',
      goodsName: r.goods_name || '',
      image: r.image || '',
      color: r.color || '',
      size: r.size || '',
      quantity: r.quantity || 0,
      unitPrice: money(dbCents(r.unit_price)),
      discountShare: money(dbCents(r.discount_share)),
      lineAmount: money(dbCents(r.line_amount))
    }))
  };
}

module.exports = {
  toCents,
  fromCents,
  money,
  allocateDiscount,
  genShareToken,
  hashToken,
  genTradeNo,
  phoneHint,
  maskPhone,
  derivePaymentStatus,
  dbCents,
  serializeItem,
  serializeTrade,
  serializePreview
};

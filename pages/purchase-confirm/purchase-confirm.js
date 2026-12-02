// 采购确认页：核对进货商品，逐款设置本店零售价后导入（库存初始为 0）
const { request } = require('../../utils/api');
const { fmtMoney, PURCHASE_STATUS_TEXT } = require('../../utils/util');
const { toast } = require('../../utils/dialog');

Page({
  data: {
    id: 0,
    loading: true,
    submitting: false,
    trade: null,
    items: [],
    imported: false,
    amountBeforeText: '0.00',
    discountText: '0.00',
    amountDueText: '0.00',
    statusText: ''
  },

  onLoad(options) {
    if (!getApp().checkLogin()) return;
    this.setData({ id: Number((options && options.id) || 0) });
  },

  onShow() {
    if (this.data.id) this.load();
  },

  async load() {
    this.setData({ loading: true });
    try {
      const t = await request({ url: `/api/purchase-trades/${this.data.id}` });
      const imported = !!t.importInfo;
      const items = (t.items || []).map((it) => ({
        ...it,
        retailPrice: it.retailPrice || '',
        costText: fmtMoney(it.unitPrice)
      }));
      this.setData({
        trade: t,
        imported,
        items,
        amountBeforeText: fmtMoney(t.amountBeforeDiscount),
        discountText: fmtMoney(t.discountAmount),
        amountDueText: fmtMoney(t.amountDue),
        statusText: PURCHASE_STATUS_TEXT[t.tradeStatus] || t.tradeStatus,
        loading: false
      });
    } catch (e) {
      this.setData({ loading: false });
    }
  },

  onPriceInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    let value = String(e.detail.value || '').replace(/[^\d.]/g, '');
    const dot = value.indexOf('.');
    if (dot >= 0)
      value =
        value.slice(0, dot + 1) +
        value
          .slice(dot + 1)
          .replace(/\./g, '')
          .slice(0, 2);
    this.setData({ [`items[${index}].retailPrice`]: value });
  },

  async confirmImport() {
    if (this.data.submitting) return;
    const { items, trade } = this.data;
    if (!trade) return;
    const payload = [];
    for (const it of items) {
      const raw = String(it.retailPrice).trim();
      const price = Number(raw);
      if (raw === '' || !Number.isFinite(price) || price < 0) {
        toast(`请为【${it.goodsName}】填写正确的零售价`, 'none');
        return;
      }
      payload.push({ itemId: it.id, retailPrice: price });
    }
    this.setData({ submitting: true });
    try {
      await request({
        url: `/api/purchase-trades/${this.data.id}/import`,
        method: 'POST',
        data: { items: payload }
      });
      toast('导入成功，库存为 0', 'success');
      wx.redirectTo({ url: `/pages/purchase-detail/purchase-detail?id=${this.data.id}` });
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ submitting: false });
    }
  },

  goDetail() {
    wx.redirectTo({ url: `/pages/purchase-detail/purchase-detail?id=${this.data.id}` });
  }
});

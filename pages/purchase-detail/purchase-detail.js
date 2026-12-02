// 进货订单详情：供货方（分享/发货/取消/审核付款）与采购方（导入/收货/付款）共用
const { request, BASE_URL } = require('../../utils/api');
const {
  fmtMoney,
  resolveImg,
  PURCHASE_STATUS_TEXT,
  PURCHASE_STATUS_CLASS,
  PURCHASE_PAYMENT_TEXT,
  PURCHASE_PAYMENT_CLASS
} = require('../../utils/util');
const { confirm, toast } = require('../../utils/dialog');

const PAY_STATUS_TEXT = { pending_review: '待审核', approved: '已通过', rejected: '已驳回' };
const PAY_STATUS_CLASS = { pending_review: 'tag-orange', approved: 'tag-green', rejected: 'tag-red' };

Page({
  data: {
    id: 0,
    loading: true,
    trade: null,
    role: '',
    items: [],
    payments: [],
    receipts: [],
    timeline: [],

    statusText: '',
    statusClass: 'tag-gray',
    paymentText: '',
    paymentClass: 'tag-gray',
    amountBeforeText: '0.00',
    discountText: '0.00',
    dueText: '0.00',
    paidText: '0.00',
    remainingText: '0.00',

    shareToken: '',
    actionLoading: false,

    shipVisible: false,
    shipCompany: '',
    shipTracking: '',

    reviewVisible: false,
    reviewPaymentId: 0,
    reviewAmountText: '0.00',
    reviewAction: 'approve',
    reviewNote: '',

    receiptVisible: false,
    receiptItems: []
  },

  onLoad(options) {
    if (!getApp().checkLogin()) return;
    const id = Number((options && options.id) || 0);
    this.setData({ id });
  },

  noop() {},

  onShow() {
    if (this.data.id) this.load();
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh());
  },

  /** 分享给采购方：使用最近一次生成的令牌（创建时缓存在本地，或详情页重新生成） */
  onShareAppMessage() {
    const token = this.data.shareToken;
    if (token) {
      const trade = this.data.trade || {};
      return {
        title: `进货订单 ${trade.tradeNo || ''} · ${trade.supplierName || ''}`,
        path: `/pages/purchase-share/purchase-share?token=${token}`
      };
    }
    return { title: '进货订单', path: '/pages/index/index' };
  },

  async load() {
    this.setData({ loading: true });
    try {
      const t = await request({ url: `/api/purchase-trades/${this.data.id}` });
      const items = (t.items || []).map((it) => ({
        ...it,
        amountText: fmtMoney(it.lineAmount),
        remainingQuantity: Math.max((it.quantity || 0) - (it.receivedQuantity || 0), 0)
      }));
      const payments = (t.payments || []).map((p) => ({
        ...p,
        amountText: fmtMoney(p.amount),
        statusText: PAY_STATUS_TEXT[p.status] || p.status,
        statusClass: PAY_STATUS_CLASS[p.status] || 'tag-gray'
      }));
      // 创建时缓存的一次性分享令牌（仅本地，刷新/换设备后需重新生成）
      let shareToken = this.data.shareToken;
      if (!shareToken) {
        try {
          shareToken = wx.getStorageSync(`purchase_share_token_${t.id}`) || '';
        } catch (e) {}
      }
      this.setData({
        trade: t,
        role: t.role,
        items,
        payments,
        receipts: t.receipts || [],
        statusText: PURCHASE_STATUS_TEXT[t.tradeStatus] || t.tradeStatus,
        statusClass: PURCHASE_STATUS_CLASS[t.tradeStatus] || 'tag-gray',
        paymentText: PURCHASE_PAYMENT_TEXT[t.paymentStatus] || t.paymentStatus,
        paymentClass: PURCHASE_PAYMENT_CLASS[t.paymentStatus] || 'tag-gray',
        amountBeforeText: fmtMoney(t.amountBeforeDiscount),
        discountText: fmtMoney(t.discountAmount),
        dueText: fmtMoney(t.amountDue),
        paidText: fmtMoney(t.paidAmount),
        remainingText: fmtMoney(t.remainingAmount),
        shareToken,
        timeline: this.buildTimeline(t),
        loading: false
      });
    } catch (e) {
      this.setData({ loading: false });
    }
  },

  buildTimeline(t) {
    const tl = [
      { key: 'created', label: '创建进货单', time: t.createdAt || '—', done: !!t.createdAt },
      {
        key: 'confirmed',
        label: '采购方确认导入',
        time: t.importedAt || t.buyerConfirmedAt || '—',
        done: !!t.importedAt
      },
      { key: 'shipped', label: '供货方发货', time: t.shippedAt || '—', done: !!t.shippedAt },
      { key: 'received', label: '采购方收货', time: t.receivedAt || '—', done: !!t.receivedAt },
      { key: 'completed', label: '交易完成', time: t.completedAt || '—', done: t.tradeStatus === 'completed' }
    ];
    if (t.tradeStatus === 'cancelled') {
      tl.push({ key: 'cancelled', label: '订单已取消', time: t.cancelledAt || '—', done: true });
    }
    return tl;
  },

  // ===== 供货方：分享 =====
  async generateShare() {
    if (this.data.actionLoading) return;
    this.setData({ actionLoading: true });
    try {
      const data = await request({ url: `/api/purchase-trades/${this.data.id}/share`, method: 'POST' });
      this.setData({ shareToken: data.shareToken });
      try {
        wx.setStorageSync(`purchase_share_token_${this.data.id}`, data.shareToken);
      } catch (e) {}
      toast('分享链接已生成，可点击分享给采购方', 'none');
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ actionLoading: false });
    }
  },

  copySharePath() {
    if (!this.data.shareToken) return;
    const path = `/pages/purchase-share/purchase-share?token=${this.data.shareToken}`;
    wx.setClipboardData({
      data: path,
      success: () => toast('分享路径已复制', 'none')
    });
  },

  async revokeShare() {
    const ok = await confirm({
      title: '撤销分享',
      content: '撤销后旧链接立即失效，采购方将无法再通过链接确认。确定撤销吗？'
    });
    if (!ok) return;
    this.setData({ actionLoading: true });
    try {
      await request({ url: `/api/purchase-trades/${this.data.id}/revoke-share`, method: 'POST' });
      try {
        wx.removeStorageSync(`purchase_share_token_${this.data.id}`);
      } catch (e) {}
      this.setData({ shareToken: '' });
      toast('已撤销分享', 'success');
      await this.load();
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ actionLoading: false });
    }
  },

  // ===== 供货方：发货 =====
  openShip() {
    this.setData({
      shipVisible: true,
      shipCompany: this.data.trade.logisticsCompany || '',
      shipTracking: this.data.trade.trackingNo || ''
    });
  },
  closeShip() {
    this.setData({ shipVisible: false });
  },
  onShipCompanyInput(e) {
    this.setData({ shipCompany: e.detail.value });
  },
  onShipTrackingInput(e) {
    this.setData({ shipTracking: e.detail.value });
  },
  async submitShip() {
    if (this.data.actionLoading) return;
    const logisticsCompany = this.data.shipCompany.trim();
    const trackingNo = this.data.shipTracking.trim();
    if (!logisticsCompany && !trackingNo) {
      toast('请填写物流公司或运单号', 'none');
      return;
    }
    this.setData({ actionLoading: true });
    try {
      await request({
        url: `/api/purchase-trades/${this.data.id}/ship`,
        method: 'POST',
        data: { logisticsCompany, trackingNo }
      });
      toast('已发货', 'success');
      this.setData({ shipVisible: false });
      await this.load();
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ actionLoading: false });
    }
  },

  // ===== 双方：取消 =====
  async cancelTrade() {
    const ok = await confirm({
      title: '取消进货订单',
      content: '取消后未发货数量将恢复供货方库存，操作不可撤销。确定取消吗？',
      confirmText: '确定取消'
    });
    if (!ok) return;
    this.setData({ actionLoading: true });
    try {
      await request({ url: `/api/purchase-trades/${this.data.id}/cancel`, method: 'POST' });
      toast('已取消', 'success');
      await this.load();
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ actionLoading: false });
    }
  },

  // ===== 供货方：审核付款 =====
  openReview(e) {
    const id = Number(e.currentTarget.dataset.id);
    const payment = this.data.payments.find((p) => p.id === id);
    if (!payment) return;
    this.setData({
      reviewVisible: true,
      reviewPaymentId: id,
      reviewAmountText: payment.amountText,
      reviewAction: 'approve',
      reviewNote: ''
    });
  },
  closeReview() {
    this.setData({ reviewVisible: false });
  },
  pickReviewAction(e) {
    this.setData({ reviewAction: e.currentTarget.dataset.action });
  },
  onReviewNoteInput(e) {
    this.setData({ reviewNote: e.detail.value });
  },
  async submitReview() {
    if (this.data.actionLoading) return;
    this.setData({ actionLoading: true });
    try {
      await request({
        url: `/api/purchase-trades/${this.data.id}/payments/${this.data.reviewPaymentId}/review`,
        method: 'POST',
        data: { action: this.data.reviewAction, note: this.data.reviewNote.trim() }
      });
      toast(this.data.reviewAction === 'approve' ? '已通过审核' : '已驳回', 'success');
      this.setData({ reviewVisible: false });
      await this.load();
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ actionLoading: false });
    }
  },

  // ===== 采购方：收货 =====
  openReceipt() {
    const items = this.data.items
      .filter((it) => it.remainingQuantity > 0)
      .map((it) => ({
        id: it.id,
        goodsName: it.goodsName,
        remaining: it.remainingQuantity,
        qty: it.remainingQuantity
      }));
    if (!items.length) {
      toast('没有待收货商品', 'none');
      return;
    }
    this.setData({ receiptVisible: true, receiptItems: items });
  },
  closeReceipt() {
    this.setData({ receiptVisible: false });
  },
  onReceiptQtyInput(e) {
    const index = Number(e.currentTarget.dataset.index);
    const max = this.data.receiptItems[index].remaining;
    let value = parseInt(String(e.detail.value || '').replace(/\D/g, ''), 10);
    if (!Number.isInteger(value) || value < 0) value = 0;
    if (value > max) value = max;
    this.setData({ [`receiptItems[${index}].qty`]: value });
  },
  async submitReceipt() {
    if (this.data.actionLoading) return;
    const list = this.data.receiptItems.filter((it) => it.qty > 0).map((it) => ({ itemId: it.id, quantity: it.qty }));
    if (!list.length) {
      toast('请填写本次收货数量', 'none');
      return;
    }
    this.setData({ actionLoading: true });
    try {
      await request({
        url: `/api/purchase-trades/${this.data.id}/receipts`,
        method: 'POST',
        data: { items: list }
      });
      toast('收货已确认，库存已增加', 'success');
      this.setData({ receiptVisible: false });
      await this.load();
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ actionLoading: false });
    }
  },

  // ===== 采购方：跳转 =====
  goConfirm() {
    wx.navigateTo({ url: `/pages/purchase-confirm/purchase-confirm?id=${this.data.id}` });
  },
  goPayment() {
    wx.navigateTo({ url: `/pages/purchase-payment/purchase-payment?id=${this.data.id}` });
  },

  previewProof(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    wx.previewImage({ urls: [resolveImg(url, BASE_URL)] });
  }
});

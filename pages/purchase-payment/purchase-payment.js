// 货款页：采购方提交付款金额与凭证，查看审核记录
const { request, uploadFile, BASE_URL } = require('../../utils/api');
const { fmtMoney, resolveImg } = require('../../utils/util');
const { toast } = require('../../utils/dialog');

const PAY_STATUS_TEXT = { pending_review: '待审核', approved: '已通过', rejected: '已驳回' };
const PAY_STATUS_CLASS = { pending_review: 'tag-orange', approved: 'tag-green', rejected: 'tag-red' };

Page({
  data: {
    id: 0,
    loading: true,
    trade: null,
    amount: '',
    note: '',
    proofUrl: '',
    proofPreview: '',
    uploading: false,
    submitting: false,
    dueText: '0.00',
    paidText: '0.00',
    remainingText: '0.00',
    installmentsAllowed: false,
    payments: []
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
      const due = fmtMoney(t.amountDue);
      const paid = fmtMoney(t.paidAmount);
      const remaining = fmtMoney(t.remainingAmount);
      const payments = (t.payments || []).map((p) => ({
        ...p,
        amountText: fmtMoney(p.amount),
        statusText: PAY_STATUS_TEXT[p.status] || p.status,
        statusClass: PAY_STATUS_CLASS[p.status] || 'tag-gray'
      }));
      this.setData({
        trade: t,
        dueText: due,
        paidText: paid,
        remainingText: remaining,
        installmentsAllowed: !!t.installmentsAllowed,
        amount: t.remainingAmount !== '0.00' ? remaining : '',
        payments,
        loading: false
      });
    } catch (e) {
      this.setData({ loading: false });
    }
  },

  onAmountInput(e) {
    let value = String(e.detail.value || '').replace(/[^\d.]/g, '');
    const dot = value.indexOf('.');
    if (dot >= 0)
      value =
        value.slice(0, dot + 1) +
        value
          .slice(dot + 1)
          .replace(/\./g, '')
          .slice(0, 2);
    this.setData({ amount: value });
  },
  onNoteInput(e) {
    this.setData({ note: e.detail.value });
  },

  chooseProof() {
    if (this.data.uploading) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: async (res) => {
        const file = res.tempFiles && res.tempFiles[0];
        if (!file) return;
        this.setData({ uploading: true, proofPreview: file.tempFilePath });
        try {
          const url = await uploadFile(file.tempFilePath);
          this.setData({ proofUrl: url, uploading: false });
        } catch (e) {
          this.setData({ uploading: false, proofPreview: '' });
          toast('凭证上传失败，请重试', 'none');
        }
      }
    });
  },

  removeProof() {
    this.setData({ proofUrl: '', proofPreview: '' });
  },

  async submitPayment() {
    if (this.data.submitting) return;
    const amount = Number(this.data.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast('请输入正确的付款金额', 'none');
      return;
    }
    if (!this.data.proofUrl) {
      toast('请上传付款凭证', 'none');
      return;
    }
    this.setData({ submitting: true });
    try {
      await request({
        url: `/api/purchase-trades/${this.data.id}/payments`,
        method: 'POST',
        data: { amount, proofUrl: this.data.proofUrl, note: this.data.note.trim() }
      });
      toast('已提交，等待供货方审核', 'success');
      setTimeout(() => wx.navigateBack(), 700);
    } catch (e) {
      // 错误提示已由请求封装统一处理
    } finally {
      this.setData({ submitting: false });
    }
  },

  previewProof(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    wx.previewImage({ urls: [resolveImg(url, BASE_URL)] });
  }
});

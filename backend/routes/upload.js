/**
 * 图片上传接口（商品图片）
 * POST /api/upload  multipart/form-data，字段名 file
 * - 配置了 COS 环境变量时：上传到腾讯云对象存储（持久化，返回完整 https URL）
 * - 未配置 COS 时：保存到容器本地磁盘，返回相对路径 /uploads/xxx（仅本地开发用）
 */
const express = require('express');
const router = express.Router();
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const logger = require('../utils/logger');
const auth = require('../middleware/auth');
const requireStore = require('../middleware/requireStore');

/** base64 上传限流：每 IP 每分钟最多 10 次，防止大 body 上传耗尽资源（M2） */
const base64UploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn({ ip: req.ip, url: req.originalUrl }, 'base64 upload rate limit exceeded');
    res.status(429).json({ code: 1, message: '上传图片过于频繁，请稍后再试' });
  }
});

/** 图片文件头（magic number），用于校验客户端声明的 MIME 是否属实（S1） */
const IMAGE_MAGIC = {
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/webp': [0x52, 0x49, 0x46, 0x46] // RIFF
};

/** 文件头与声明 MIME 不一致时拒绝（长度不足按不匹配处理，避免 readUInt8 抛错） */
function verifyMagic(buffer, mime) {
  const magic = IMAGE_MAGIC[mime];
  if (!magic) return true;
  if (buffer.length < magic.length) return false;
  if (!magic.every((byte, i) => buffer.readUInt8(i) === byte)) return false;
  // WebP 是 RIFF 容器，仅校验前 4 字节会把 WAV 等其它 RIFF 格式误放行；
  // 需继续校验第 8–11 字节的 'WEBP' 标识（R3）。JPEG 三字节标识已足够。
  if (mime === 'image/webp') {
    if (buffer.length < 12) return false;
    return buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  return true;
}

// 仅允许的图片类型：MIME 类型 -> 落盘扩展名（P0-4：不接受其它类型，防止伪装脚本上传）
const ALLOWED_IMAGE_TYPES = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

// 内存存储：文件先读入内存，再按配置写入 COS 或本地磁盘
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.UPLOAD_MAX_BYTES }, // 单张最大 5MB（可通过 UPLOAD_MAX_BYTES 调整）
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_IMAGE_TYPES[file.mimetype]) {
      return cb(new Error('只能上传 JPG/PNG/WebP 格式的图片'));
    }
    // 原文件名若带扩展名，则扩展名也必须在白名单内（双重校验，拒绝 .php/.js 等伪装文件名）
    if (ext && !ALLOWED_EXTENSIONS.includes(ext)) {
      return cb(new Error('图片扩展名不合法，仅支持 jpg/jpeg/png/webp'));
    }
    cb(null, true);
  }
});

/** 是否启用腾讯云 COS 持久化 */
const useCos = !!(config.COS.BUCKET && config.COS.REGION);
let cos = null;
if (useCos) {
  const COS = require('cos-nodejs-sdk-v5');

  // 云托管集成对象存储使用内部临时授权（http://api.weixin.qq.com/_/cos/getauth），
  // 不需要配置固定 SecretId/SecretKey；若配置了固定密钥则优先用固定密钥。
  const cosOptions =
    config.COS.SECRET_ID && config.COS.SECRET_KEY
      ? { SecretId: config.COS.SECRET_ID, SecretKey: config.COS.SECRET_KEY }
      : {
          getAuthorization(options, callback) {
            const http = require('http');
            http
              .get('http://api.weixin.qq.com/_/cos/getauth', (res) => {
                let body = '';
                res.on('data', (chunk) => {
                  body += chunk;
                });
                res.on('end', () => {
                  try {
                    const data = JSON.parse(body);
                    callback({
                      TmpSecretId: data.TmpSecretId,
                      TmpSecretKey: data.TmpSecretKey,
                      SecurityToken: data.Token,
                      ExpiredTime: data.ExpiredTime
                    });
                  } catch (e) {
                    callback({ error: e });
                  }
                });
              })
              .on('error', (err) => callback({ error: err }));
          }
        };
  cos = new COS(cosOptions);
}

/** 生成文件名：时间戳 + 加密随机串 + 白名单扩展名（P0-4：文件名不可预测，杜绝路径遍历/覆盖） */
function genFilename(mimetype) {
  const ext = ALLOWED_IMAGE_TYPES[mimetype] || '.jpg';
  return `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${ext}`;
}

/**
 * 保存图片并返回可访问地址
 * - 配置 COS：上传对象存储，返回 https 完整地址（持久化，Web 后台可直接显示）
 * - 未配置 COS：写容器本地磁盘，返回 /uploads/xxx（容器重启会丢失，仅临时可用）
 */
async function saveImage(buffer, mimetype) {
  const filename = genFilename(mimetype);
  if (useCos) {
    const Key = `uploads/${filename}`;
    await new Promise((resolve, reject) => {
      cos.putObject({ Bucket: config.COS.BUCKET, Region: config.COS.REGION, Key, Body: buffer }, (err, data) =>
        err ? reject(err) : resolve(data)
      );
    });
    return `https://${config.COS.BUCKET}.cos.${config.COS.REGION}.myqcloud.com/${Key}`;
  }
  // 异步写盘：同步 writeFileSync 会阻塞事件循环，影响并发请求延迟（S1）
  await fs.promises.mkdir(config.UPLOAD_DIR, { recursive: true });
  await fs.promises.writeFile(path.join(config.UPLOAD_DIR, filename), buffer);
  return `/uploads/${filename}`;
}

/** multer 中间件包装：把上传错误（大小超限/类型不符）转成统一的 JSON 返回 */
function uploadSingle(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `图片大小不能超过 ${Math.round(config.UPLOAD_MAX_BYTES / 1024 / 1024)}MB`
        : err.message || '图片上传失败';
    logger.warn({ err, ip: req.ip }, 'upload rejected');
    res.status(400).json({ code: 1, message });
  });
}

/**
 * @openapi
 * /api/upload:
 *   post:
 *     tags: [上传]
 *     summary: 上传商品图片（multipart/form-data，字段名 file）
 *     description: 仅允许 JPG/PNG/WebP，单张最大 5MB；配置 COS 时返回 https 完整地址，否则返回 /uploads/xxx 相对路径（文件名随机不可预测）
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file: { type: string, format: binary }
 *     responses:
 *       200: { description: 'data = { url }' }
 *       400: { description: '文件类型不合法或超过大小限制' }
 */
router.post('/', auth, requireStore, uploadSingle, async (req, res) => {
  if (!req.file) return res.json({ code: 1, message: '未收到图片文件' });
  try {
    const url = await saveImage(req.file.buffer, req.file.mimetype);
    res.json({ code: 0, data: { url } });
  } catch (e) {
    // 完整错误（含 COS 返回信息）仅写日志，前端返回脱敏提示（P0-5）
    logger.error({ err: e }, 'upload failed');
    res.status(500).json({ code: 1, message: '图片上传失败，请稍后重试' });
  }
});

/**
 * @openapi
 * /api/upload/base64:
 *   post:
 *     tags: [上传]
 *     summary: 以 base64 上传商品图片（供小程序走云托管调用通道，免 uploadFile 域名白名单）
 *     requestBody:
 *       required: true
 *     responses:
 *       200: { description: 'data = { url }' }
 *       400: { description: '图片类型/大小不合法' }
 */
router.post('/base64', auth, requireStore, base64UploadLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const raw = String(body.data || '');
    // 支持 data URL（data:image/png;base64,xxx）或纯 base64 + mime 字段
    const matched = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([\s\S]*)$/i);
    let mime = String(body.mime || '').toLowerCase();
    let b64 = raw;
    if (matched) {
      mime = matched[1].toLowerCase();
      b64 = matched[2];
    }
    if (!mime) mime = 'image/jpeg';
    if (mime === 'image/jpg') mime = 'image/jpeg';
    if (!ALLOWED_IMAGE_TYPES[mime]) {
      return res.status(400).json({ code: 1, message: '只能上传 JPG/PNG/WebP 格式的图片' });
    }
    const buffer = Buffer.from(b64, 'base64');
    if (!buffer.length) return res.status(400).json({ code: 1, message: '未收到图片数据' });
    if (buffer.length > config.UPLOAD_MAX_BYTES) {
      return res
        .status(400)
        .json({ code: 1, message: `图片大小不能超过 ${Math.round(config.UPLOAD_MAX_BYTES / 1024 / 1024)}MB` });
    }
    if (!verifyMagic(buffer, mime)) {
      return res.status(400).json({ code: 1, message: '图片格式与声明不符' });
    }
    const url = await saveImage(buffer, mime);
    res.json({ code: 0, data: { url } });
  } catch (e) {
    logger.error({ err: e }, 'upload(base64) failed');
    res.status(500).json({ code: 1, message: '图片上传失败，请稍后重试' });
  }
});

module.exports = router;

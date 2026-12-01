/**
 * 错误信息脱敏：区分「业务提示」与「系统错误」
 *
 * 背景：路由里大量 `res.json({ message: e.message })` 会把 MySQL 驱动错误
 * （表名、字段名、唯一约束、SQL 片段）直接暴露给客户端。
 * 业务代码主动 throw 的中文提示需要保留，驱动/连接类错误需要替换成兜底文案。
 */
'use strict';

/** 系统级错误码前缀（MySQL 驱动、网络、连接池等） */
const SYSTEM_CODES = [
  'ER_', // mysql2 的 ER_* 错误
  'ECONN', // ECONNREFUSED / ECONNRESET
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EREFUSED',
  'PROTOCOL_',
  'POOL_'
];

/** 判断错误是否属于「系统错误」（不应原样返回给客户端） */
function isSystemError(e) {
  if (!e) return false;
  const code = String(e.code || '');
  if (SYSTEM_CODES.some((p) => code.startsWith(p))) return true;
  // 驱动错误会带 sqlMessage / sqlState / errno
  if (e.sqlMessage || e.sqlState || e.errno) return true;
  return false;
}

/**
 * 取可安全返回给客户端的提示
 * @param {Error} e 捕获到的异常
 * @param {string} fallback 系统错误时使用的兜底文案
 */
function publicMessage(e, fallback) {
  if (!isSystemError(e) && e && typeof e.message === 'string' && e.message) {
    return e.message;
  }
  return fallback || '操作失败，请稍后重试';
}

module.exports = { isSystemError, publicMessage };

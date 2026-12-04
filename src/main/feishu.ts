import { createHmac } from 'node:crypto';
import { StoredPost } from './types.js';

const MAX_MESSAGE_BYTES = 19_000; // 飞书限制整个请求体 20 KB，预留 JSON 与签名字段空间。
const MAX_TEXT_BYTES = 17_000;

export const utf8Bytes = (value: string) => Buffer.byteLength(value, 'utf8');

export function truncateUtf8(value: string, maxBytes: number, suffix = '…'): string {
  if (utf8Bytes(value) <= maxBytes) return value;
  let output = '';
  for (const char of value) {
    if (utf8Bytes(output) + utf8Bytes(char) + utf8Bytes(suffix) > maxBytes) break;
    output += char;
  }
  return output + suffix;
}

// 以 JSON 编码后的字节计算，换行和引号转义后也不会超出请求上限。
export function splitText(text: string, maxEncodedBytes = MAX_TEXT_BYTES): string[] {
  if (!text) return [''];
  const chunks: string[] = [];
  let current = '', bytes = 0;
  for (const char of text) {
    const charBytes = utf8Bytes(JSON.stringify(char)) - 2;
    if (bytes + charBytes > maxEncodedBytes && current) {
      chunks.push(current); current = ''; bytes = 0;
    }
    current += char; bytes += charBytes;
  }
  if (current) chunks.push(current);
  return chunks;
}

export function validateFeishuWebhook(value: string): string {
  let url: URL;
  try { url = new URL(value.trim()); }
  catch { throw new Error('飞书机器人 Webhook 格式无效'); }
  if (url.protocol !== 'https:' || !['open.feishu.cn', 'open.larksuite.com'].includes(url.hostname) ||
      url.port || url.username || url.password || url.search || url.hash ||
      !/^\/open-apis\/bot\/v2\/hook\/[\w-]+$/.test(url.pathname)) {
    throw new Error('请填写飞书群自定义机器人生成的 V2 Webhook 地址');
  }
  return url.toString();
}

export function signFeishuRequest(timestamp: string, secret: string): string {
  return createHmac('sha256', `${timestamp}\n${secret}`).update('').digest('base64');
}

async function parseResponse(res: Response) {
  let body: Record<string, unknown>;
  try { body = await res.json() as Record<string, unknown>; }
  catch { throw new Error(`飞书机器人返回了无法解析的响应（HTTP ${res.status}）`); }
  if (!res.ok || body.code !== 0) {
    throw new Error(`飞书机器人推送失败：${String(body.msg || body.message || `HTTP ${res.status}`)}`);
  }
}

export class FeishuWebhookClient {
  private webhook: string;
  private queue = Promise.resolve();
  private nextSendAt = 0;

  constructor(webhook: string, private signSecret = '') {
    this.webhook = validateFeishuWebhook(webhook);
  }

  sendText(text: string): Promise<void> {
    const job = this.queue.then(() => this.sendChunks(text));
    this.queue = job.catch(() => undefined);
    return job;
  }

  private async sendChunks(text: string) {
    const chunks = splitText(text);
    for (let i = 0; i < chunks.length; i++) {
      const wait = Math.max(0, this.nextSendAt - Date.now());
      if (wait) await new Promise(resolve => setTimeout(resolve, wait));
      this.nextSendAt = Date.now() + 250; // 同一机器人最多约 4 条/秒，低于飞书 5 条/秒限制。
      const prefix = chunks.length > 1 ? `X Insight Monitor（${i + 1}/${chunks.length}）\n` : '';
      const timestamp = String(Math.floor(Date.now() / 1000));
      const body = {
        ...(this.signSecret ? { timestamp, sign:signFeishuRequest(timestamp, this.signSecret) } : {}),
        msg_type:'text', content:{ text:prefix + chunks[i] }
      };
      if (utf8Bytes(JSON.stringify(body)) > MAX_MESSAGE_BYTES) throw new Error('飞书消息超过请求大小限制');
      let error: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(this.webhook, {
            method:'POST', headers:{ 'content-type':'application/json; charset=utf-8' }, body:JSON.stringify(body)
          });
          await parseResponse(res);
          error = undefined;
          break;
        } catch (cause) {
          error = cause;
          if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
        }
      }
      if (error) throw error;
    }
  }

  async test() {
    await this.sendText('X Insight Monitor｜飞书机器人连接成功\n新帖将只发送中文原文翻译，不再发送 AI 分析。');
  }
}

export function renderTranslationText(post: StoredPost, timezone: string) {
  const time = new Intl.DateTimeFormat('zh-CN', { dateStyle:'medium', timeStyle:'medium', timeZone:timezone }).format(new Date(post.publishedAt));
  return `X Insight Monitor｜新帖翻译｜@${post.username}\n发布时间：${time}\n\n${post.translation?.translatedText || post.text}\n\n原帖：${post.url}`;
}

export function renderDailySummary(posts: StoredPost[], date: string) {
  const rows = posts.slice(0, 30).map((post, index) =>
    `${index + 1}. @${post.username}\n${truncateUtf8(post.translation?.translatedText || '译文暂不可用', 300)}\n${post.url}`
  ).join('\n\n');
  return `X Insight Monitor｜${date} 每日译文汇总\n新帖 ${posts.length} 条\n\n${rows}${posts.length > 30 ? `\n\n另有 ${posts.length - 30} 条，请在桌面应用查看。` : ''}`;
}

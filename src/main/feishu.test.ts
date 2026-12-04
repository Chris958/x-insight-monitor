import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeishuWebhookClient, renderDailySummary, renderTranslationText, signFeishuRequest, splitText, truncateUtf8, utf8Bytes, validateFeishuWebhook } from './feishu.js';
import { StoredPost } from './types.js';

const webhook = 'https://open.feishu.cn/open-apis/bot/v2/hook/00000000-0000-0000-0000-000000000000';
const success = () => new Response(JSON.stringify({ code:0, msg:'success' }), { status:200 });

afterEach(() => vi.unstubAllGlobals());

describe('Feishu text limits', () => {
  it('preserves Chinese, emoji, newlines and quotes across chunks', () => {
    const source = '中文😆\n"引号"'.repeat(6000);
    const chunks = splitText(source);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(source);
    expect(chunks.every(chunk => utf8Bytes(JSON.stringify(chunk)) < 19_000)).toBe(true);
    expect(utf8Bytes(truncateUtf8(source, 12))).toBeLessThanOrEqual(12);
  });
});

describe('Feishu webhook messages', () => {
  it('accepts only official V2 webhook URLs', () => {
    expect(validateFeishuWebhook(webhook)).toBe(webhook);
    expect(() => validateFeishuWebhook('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc')).toThrow('V2 Webhook');
    expect(() => validateFeishuWebhook('https://open.feishu.cn.evil.com/open-apis/bot/v2/hook/a')).toThrow('V2 Webhook');
    expect(() => validateFeishuWebhook('not-a-url')).toThrow('格式无效');
  });

  it('sends plain text with the official request structure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success());
    vi.stubGlobal('fetch', fetchMock);
    await new FeishuWebhookClient(webhook).sendText('X Insight Monitor｜译文');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(webhook);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ msg_type:'text', content:{ text:'X Insight Monitor｜译文' } });
  });

  it('signs requests only when a signing secret is configured', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success());
    vi.stubGlobal('fetch', fetchMock);
    await new FeishuWebhookClient(webhook, 'secret').sendText('X Insight Monitor');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.timestamp).toMatch(/^\d+$/);
    expect(body.sign).toBe(signFeishuRequest(body.timestamp, 'secret'));
  });

  it('does not duplicate successfully sent chunks when a later chunk retries', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(success())
      .mockResolvedValueOnce(new Response(JSON.stringify({ code:19021, msg:'temporary' }), { status:200 }))
      .mockResolvedValue(success());
    vi.stubGlobal('fetch', fetchMock);
    await new FeishuWebhookClient(webhook).sendText('A'.repeat(20_000));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const texts = fetchMock.mock.calls.map(call => JSON.parse(call[1].body).content.text);
    expect(texts[0]).toContain('（1/2）');
    expect(texts[1]).toBe(texts[2]);
    expect(texts.every(text => text.includes('X Insight Monitor'))).toBe(true);
  });

  it('reports Feishu API errors after retries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ code:19021, msg:'sign match fail' }), { status:200 }))));
    await expect(new FeishuWebhookClient(webhook).sendText('test')).rejects.toThrow('sign match fail');
  });
});

describe('translation-only notifications', () => {
  const post = {
    username:'analyst', url:'https://x.com/analyst/status/1', publishedAt:'2026-12-04T03:00:00Z',
    text:'Long original post', translation:{language:'en',translatedText:'第一段完整翻译\n\n第二段保留数字 42。'},
    investmentReview:{coreViewpoint:'旧版分析'}
  } as unknown as StoredPost;

  it('sends the full translated text and original link, not AI analysis', () => {
    const notification = renderTranslationText(post, 'Asia/Shanghai');
    expect(notification).toContain('第一段完整翻译\n\n第二段保留数字 42。');
    expect(notification).toContain(post.url);
    expect(notification).not.toContain('旧版分析');
  });

  it('uses translated excerpts without review conclusions in the optional daily summary', () => {
    const summary = renderDailySummary([post], '2026-12-04');
    expect(summary).toContain('第一段完整翻译');
    expect(summary).not.toContain('旧版分析');
  });
});

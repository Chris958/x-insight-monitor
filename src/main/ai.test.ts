import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiClient } from './ai.js';

afterEach(() => vi.unstubAllGlobals());

describe('translation-only model call', () => {
  it('requests only language and the complete translation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ output_text:JSON.stringify({ language:'en', translatedText:'完整翻译\n第二段' }) }), { status:200 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await new AiClient('https://api.openai.com/v1', 'test-key').translate('translation-model', 'Full original\nSecond paragraph');
    expect(result.translatedText).toBe('完整翻译\n第二段');
    expect(fetchMock).toHaveBeenCalledOnce();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.text.format.schema.required).toEqual(['language','translatedText']);
    expect(body.input).toBe('Full original\nSecond paragraph');
    expect(body.instructions).toContain('不得概括、删减');
  });
});

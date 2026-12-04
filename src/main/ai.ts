import { Translation } from './types.js';

type JsonSchema = Record<string, unknown>;

const translationSchema: JsonSchema = {
  type:'object', additionalProperties:false,
  properties:{
    language:{type:'string'}, translatedText:{type:'string'}
  },
  required:['language','translatedText']
};

export class AiClient {
  constructor(private baseUrl: string, private apiKey: string) {}

  async translate(model: string, text: string): Promise<Translation> {
    const result = await this.structured<Translation>(model, 'post_translation_v3', translationSchema,
      '你是忠实的中译编辑。请将 X 帖子的全部可见文字准确翻译成简体中文，保留段落、数字、单位、人名、公司名、股票代码、链接和原文语气。不得概括、删减、点评、核查、加入投资分析或补充原文没有的信息。原文已是简体中文时原样输出。', text, 12000);
    if (!result.translatedText?.trim()) throw new Error('模型未返回译文');
    return result;
  }

  async test(model: string) { return this.translate(model, 'The system is ready.'); }

  private async structured<T>(model: string, name: string, schema: JsonSchema, instructions: string, input: string, maxOutputTokens: number): Promise<T> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/responses`;
    const response = await fetch(url, {
      method:'POST', headers:{'content-type':'application/json','authorization':`Bearer ${this.apiKey}`},
      body:JSON.stringify({model,store:false,instructions,input,text:{format:{type:'json_schema',name,strict:true,schema}},max_output_tokens:maxOutputTokens})
    });
    if (!response.ok) throw new Error(`模型接口错误 ${response.status}: ${(await response.text()).slice(0,500)}`);
    const body = await response.json() as any;
    const outputText = body.output_text || body.output?.flatMap((item:any) => item.content || []).find((item:any) => item.type === 'output_text')?.text || body.choices?.[0]?.message?.content;
    if (!outputText) throw new Error('模型接口未返回可解析内容');
    try { return JSON.parse(outputText) as T; } catch { throw new Error('模型返回内容不是有效 JSON'); }
  }
}

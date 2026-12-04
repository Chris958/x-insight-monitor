import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DataStore } from './store.js';

vi.mock('electron', () => ({
  app:{ getPath:() => '' },
  safeStorage:{
    isEncryptionAvailable:() => true,
    decryptString:(bytes:Buffer) => bytes.toString('utf8'),
    encryptString:(value:string) => Buffer.from(value)
  }
}));

let directory: string;
afterEach(async () => { if (directory) await rm(directory, { recursive:true, force:true }); });

describe('v0.3.3 settings migration', () => {
  it('keeps history and migrates every existing account to 10 minutes', async () => {
    directory = await mkdtemp(join(tmpdir(), 'x-monitor-store-test-'));
    await writeFile(join(directory, 'data.json'), JSON.stringify({
      version:2,
      settings:{ pollIntervalSec:60, analysisModel:'old-model', realtimeWebhookEnabled:true, groupDailySummaryEnabled:true },
      accounts:[{ id:'1', username:'analyst', intervalSec:60, nextPollAt:'2030-01-01T00:00:00.000Z' }],
      posts:[{ id:'old', postId:'1', text:'历史帖', status:'REPORT_COMPLETE' }],
      logs:[], usage:{}, dailySummaryDates:[]
    }));
    await writeFile(join(directory, 'secrets.bin'), JSON.stringify({
      openaiApiKey:'existing-key', wecomWebhookUrl:'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=old'
    }));

    const store = new DataStore(directory);
    await store.init();
    expect(store.snapshot().version).toBe(3);
    expect(store.snapshot().posts[0].text).toBe('历史帖');
    expect(store.getSettings().pollIntervalSec).toBe(600);
    expect(store.getAccount('1')?.intervalSec).toBe(600);
    expect(store.getAccount('1')?.nextPollAt).toBeUndefined();
    expect((store.getSettings() as any).analysisModel).toBeUndefined();
    expect((await store.getSecrets()).feishuWebhookUrl).toBe('');
    expect((await store.getSecrets()).openaiApiKey).toBe('existing-key');
    expect(JSON.parse(await readFile(join(directory, 'data.json'), 'utf8')).accounts[0].intervalSec).toBe(600);

    await store.saveSettings({ pollIntervalSec:30 });
    expect(store.getSettings().pollIntervalSec).toBe(600);
    const added = await store.addAccount({ username:'another', intervalSec:30 });
    expect(added.intervalSec).toBe(600);
    await store.updateAccount(added.id, { intervalSec:30 });
    expect(store.getAccount(added.id)?.intervalSec).toBe(600);
  });
});

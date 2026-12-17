import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function loadConfig() {
  const local = new URL('./llm.config.json', import.meta.url);
  let config;
  if (existsSync(local)) {
    config = JSON.parse(readFileSync(local, 'utf8'));
  } else {
    const pi = join(process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent'), 'models.json');
    if (!existsSync(pi)) throw new Error('未找到 Pi 配置，请创建 llm.config.json。');
    const provider = JSON.parse(readFileSync(pi, 'utf8')).providers?.volcengine;
    if (!provider?.baseUrl) throw new Error('Pi 配置中未找到 Volcengine，请创建 llm.config.json。');
    config = {
      endpoint: `${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`,
      model: provider.models?.[0]?.id,
      api_key: provider.apiKey
    };
  }
  const { endpoint, model } = config;
  const raw = config.api_key;
  const variable = typeof raw === 'string' && (raw.match(/^\$\{([A-Z_][A-Z0-9_]*)\}$/)?.[1] || raw.match(/^[A-Z_][A-Z0-9_]*$/)?.[0]);
  const apiKey = variable ? process.env[variable] : raw;
  if (typeof endpoint !== 'string' || new URL(endpoint).protocol !== 'https:' || typeof model !== 'string' || !model.trim() || typeof apiKey !== 'string' || !apiKey.trim() || apiKey.startsWith('!')) {
    throw new Error('LLM 配置无效，请检查 endpoint、model 和 api_key。');
  }
  return { endpoint, model, apiKey };
}

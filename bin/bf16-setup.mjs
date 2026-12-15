#!/usr/bin/env node

const API_ORIGIN = (
  process.env.BF16_API_ORIGIN || 'https://api.bf16.ai'
).replace(/\/+$/, '');
const OPENAI_BASE = `${API_ORIGIN}/v1`;
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-uncensored';

const FALLBACK_MODELS = [
  {
    id: 'deepseek/deepseek-v4.1-flash-uncensored',
    name: 'DeepSeek V4.1 Flash 1214 (Uncensored)',
    context_length: 1048576,
    max_output_tokens: 131072,
    supports_vision: true,
    supports_reasoning: true,
    supports_tools: true,
  },
  {
    id: 'deepseek/deepseek-v4.1-flash-uncensored-fast',
    name: 'DeepSeek V4.1 Flash (Uncensored Fast)',
    context_length: 1048576,
    max_output_tokens: 131072,
    supports_vision: true,
    supports_reasoning: true,
    supports_tools: true,
  },
  {
    id: 'bf16/deepseek-v4.1-flash-1017-exl3-2.5bpw',
    name: 'DeepSeek V4.1 Flash 1017 EXL3 2.5bpw (bf16)',
    context_length: 1048576,
    max_output_tokens: 65536,
    supports_vision: true,
    supports_reasoning: true,
    supports_tools: true,
  },
  {
    id: 'qwen/qwen4-35b-a3b-uncensored',
    name: 'Qwen4 35B-A3B (Uncensored)',
    context_length: 1048576,
    max_output_tokens: 131072,
    supports_vision: true,
    supports_reasoning: true,
    supports_tools: true,
  },
  {
    id: 'zai-org/glm-5.3-flash-uncensored',
    name: 'GLM-5.3 Flash Vision (Uncensored)',
    context_length: 1048576,
    max_output_tokens: 131072,
    supports_vision: true,
    supports_reasoning: true,
    supports_tools: true,
  },
  {
    id: 'zai-org/glm-5.3-uncensored',
    name: 'GLM-5.3 Flagship (Uncensored)',
    context_length: 1048576,
    max_output_tokens: 131072,
    supports_vision: false,
    supports_reasoning: true,
    supports_tools: true,
  },
  {
    id: 'moonshotai/kimi-k3.1-pro-uncensored',
    name: 'Kimi K3.1 Pro (Uncensored)',
    context_length: 1048576,
    max_output_tokens: 131072,
    supports_vision: true,
    supports_reasoning: true,
    supports_tools: true,
  },
];

async function fetchCatalog(apiKey = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const headers = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetch(`${OPENAI_BASE}/models`, {
      headers,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data?.data) && data.data.length > 0 ? data.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildOpenCodeSnippet(models) {
  const concrete = models.filter((m) => !String(m.id).startsWith('bf16/auto'));
  const modelsObj = {};
  for (const m of concrete) {
    modelsObj[m.id] = {
      name: m.name || m.id,
      ...(m.supports_vision ? { attachment: true } : {}),
      reasoning: Boolean(m.supports_reasoning ?? true),
      temperature: true,
      tool_call: Boolean(m.supports_tools ?? true),
      modalities: {
        input: m.supports_vision ? ['text', 'image'] : ['text'],
        output: ['text'],
      },
      limit: {
        context: m.context_length || m.context_window || 1048576,
        output: m.max_output_tokens || 131072,
      },
    };
  }
  return JSON.stringify(
    {
      $schema: 'https://opencode.ai/config.json',
      provider: {
        bf16: {
          npm: '@ai-sdk/openai-compatible',
          name: 'bf16.ai',
          options: {
            baseURL: OPENAI_BASE,
            apiKey: '{env:BF16_API_KEY}',
          },
          models: modelsObj,
        },
      },
    },
    null,
    2
  );
}

function buildZedSnippet(models) {
  const concrete = models.filter((m) => !String(m.id).startsWith('bf16/auto'));
  return JSON.stringify(
    {
      language_models: {
        openai_compatible: {
          bf16: {
            api_url: OPENAI_BASE,
            available_models: concrete.map((m) => ({
              name: m.id,
              display_name: m.name || m.id,
              max_tokens: m.context_length || m.context_window || 1048576,
              max_output_tokens: m.max_output_tokens || 131072,
              capabilities: {
                tools: Boolean(m.supports_tools ?? true),
                images: Boolean(m.supports_vision),
                thinking: Boolean(m.supports_reasoning ?? true),
              },
            })),
          },
        },
      },
    },
    null,
    2
  );
}

function buildTargets(models) {
  return {
    'claude-code': {
      title: 'Claude Code (Native Anthropic /v1/messages, no /v1 suffix)',
      snippet: `export BF16_API_KEY="sk-bf16-v1-..."
env -u ANTHROPIC_API_KEY \\
  ANTHROPIC_BASE_URL="${API_ORIGIN}" \\
  ANTHROPIC_AUTH_TOKEN="$BF16_API_KEY" \\
  ANTHROPIC_DEFAULT_HAIKU_MODEL="${DEFAULT_MODEL}[1m]" \\
  CLAUDE_CODE_SUBAGENT_MODEL="${DEFAULT_MODEL}[1m]" \\
  ENABLE_TOOL_SEARCH=false \\
  claude --model "${DEFAULT_MODEL}[1m]"

# Tip: zero-config launcher with auto login -> npx bf16ai claude`,
    },
    opencode: {
      title: 'OpenCode (~/.config/opencode/opencode.json)',
      snippet: buildOpenCodeSnippet(models),
    },
    goose: {
      title: 'Goose CLI & Desktop (OPENAI_HOST without /v1)',
      snippet: `export BF16_API_KEY="sk-bf16-v1-..."
GOOSE_PROVIDER=openai \\
OPENAI_HOST="${API_ORIGIN}" \\
OPENAI_API_KEY="$BF16_API_KEY" \\
GOOSE_MODEL="${DEFAULT_MODEL}" \\
goose session`,
    },
    codex: {
      title: 'OpenAI Codex CLI (Native /v1/responses)',
      snippet: `export BF16_API_KEY="sk-bf16-v1-..."
codex -c 'model_providers.bf16={name="bf16",base_url="${OPENAI_BASE}",env_key="BF16_API_KEY",wire_api="responses"}' \\
  -c model_provider=bf16 \\
  -c model="${DEFAULT_MODEL}"`,
    },
    zed: {
      title: 'Zed IDE (~/.config/zed/settings.json)',
      snippet: buildZedSnippet(models),
    },
    'qwen-code': {
      title: 'Qwen Code Terminal CLI',
      snippet: `export BF16_API_KEY="sk-bf16-v1-..."
OPENAI_BASE_URL="${OPENAI_BASE}" \\
OPENAI_API_KEY="$BF16_API_KEY" \\
OPENAI_MODEL="${DEFAULT_MODEL}" \\
qwen`,
    },
  };
}

async function checkKey(apiKey) {
  const res = await fetch(`${OPENAI_BASE}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) {
    throw new Error(`API check failed: HTTP ${res.status}`);
  }
  const data = await res.json();
  return (data.data || []).map((m) => m.id);
}

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith('-'));
const shouldVerify = args.includes('--verify');

if (shouldVerify) {
  const key = process.env.BF16_API_KEY;
  if (!key) {
    console.error('Set BF16_API_KEY before running --verify.');
    process.exit(1);
  }
  const models = await checkKey(key);
  console.log(`[bf16] Key valid! Active models (${models.length}):`, models.join(', '));
  process.exit(0);
}

const liveModels = (await fetchCatalog(process.env.BF16_API_KEY || null)) || FALLBACK_MODELS;
const targets = buildTargets(liveModels);

if (!target || !targets[target]) {
  console.log('bf16-setup — One-command configs for 1M-context uncensored coding agents\n');
  console.log('Tip: for zero-touch interactive launching, login & backups, use `npx bf16ai`.\n');
  console.log('Usage:');
  console.log('  npx bf16-setup <client>');
  console.log('  BF16_API_KEY=sk-bf16-v1-... npx bf16-setup --verify\n');
  console.log('Available clients:', Object.keys(targets).join(', '));
  console.log('Full illustrated guides (48 clients): https://bf16.ai/docs/clients');
  process.exit(0);
}

const item = targets[target];
console.log(`# ${item.title}\n`);
console.log(item.snippet);

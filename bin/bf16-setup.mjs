#!/usr/bin/env node

const API_ORIGIN = 'https://api.bf16.ai';
const OPENAI_BASE = `${API_ORIGIN}/v1`;

const TARGETS = {
  'claude-code': {
    title: 'Claude Code (Native Anthropic /v1/messages, no /v1 suffix)',
    snippet: `export BF16_API_KEY="sk-bf16-v1-..."
env -u ANTHROPIC_API_KEY \\
  ANTHROPIC_BASE_URL="${API_ORIGIN}" \\
  ANTHROPIC_AUTH_TOKEN="$BF16_API_KEY" \\
  ANTHROPIC_MODEL="deepseek/deepseek-v4.1-flash-uncensored-fast" \\
  ANTHROPIC_DEFAULT_SONNET_MODEL="deepseek/deepseek-v4.1-flash-uncensored-fast" \\
  ANTHROPIC_DEFAULT_HAIKU_MODEL="deepseek/deepseek-v4.1-flash-uncensored" \\
  CLAUDE_CODE_SUBAGENT_MODEL="deepseek/deepseek-v4.1-flash-uncensored" \\
  ANTHROPIC_DEFAULT_OPUS_MODEL="moonshotai/kimi-k3.1-pro-uncensored" \\
  claude`,
  },
  opencode: {
    title: 'OpenCode (~/.config/opencode/opencode.json)',
    snippet: `{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "bf16": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "bf16.ai",
      "options": {
        "baseURL": "${OPENAI_BASE}",
        "apiKey": "{env:BF16_API_KEY}"
      },
      "models": {
        "deepseek/deepseek-v4.1-flash-uncensored-fast": {
          "name": "DeepSeek V4.1 Flash Fast (1M)",
          "attachment": true,
          "reasoning": true,
          "tool_call": true,
          "limit": { "context": 1048576, "output": 130000 }
        },
        "moonshotai/kimi-k3.1-pro-uncensored": {
          "name": "Kimi K3.1 Pro 2.8T (1M)",
          "attachment": true,
          "reasoning": true,
          "tool_call": true,
          "limit": { "context": 1048576, "output": 131072 }
        }
      }
    }
  }
}`,
  },
  goose: {
    title: 'Goose CLI & Desktop (OPENAI_HOST without /v1)',
    snippet: `export BF16_API_KEY="sk-bf16-v1-..."
GOOSE_PROVIDER=openai \\
OPENAI_HOST="${API_ORIGIN}" \\
OPENAI_API_KEY="$BF16_API_KEY" \\
GOOSE_MODEL="deepseek/deepseek-v4.1-flash-uncensored-fast" \\
goose session`,
  },
  codex: {
    title: 'OpenAI Codex CLI (Native /v1/responses)',
    snippet: `export BF16_API_KEY="sk-bf16-v1-..."
codex -c 'model_providers.bf16={name="bf16",base_url="${OPENAI_BASE}",env_key="BF16_API_KEY",wire_api="responses"}' \\
  -c model_provider=bf16 \\
  -c model="deepseek/deepseek-v4.1-flash-uncensored-fast"`,
  },
  zed: {
    title: 'Zed IDE (~/.config/zed/settings.json)',
    snippet: `{
  "language_models": {
    "openai_compatible": {
      "bf16": {
        "api_url": "${OPENAI_BASE}",
        "available_models": [
          {
            "name": "deepseek/deepseek-v4.1-flash-uncensored-fast",
            "max_tokens": 1048576,
            "max_output_tokens": 130000,
            "capabilities": { "tools": true, "images": true, "thinking": true }
          }
        ]
      }
    }
  }
}`,
  },
  'qwen-code': {
    title: 'Qwen Code Terminal CLI',
    snippet: `export BF16_API_KEY="sk-bf16-v1-..."
OPENAI_BASE_URL="${OPENAI_BASE}" \\
OPENAI_API_KEY="$BF16_API_KEY" \\
OPENAI_MODEL="deepseek/deepseek-v4.1-flash-uncensored-fast" \\
qwen`,
  },
};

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

if (!target || !TARGETS[target]) {
  console.log('bf16-setup — One-command configs for 1M-context uncensored coding agents\n');
  console.log('Usage:');
  console.log('  npx github:BF16-AI/bf16-setup <client>');
  console.log('  BF16_API_KEY=sk-bf16-v1-... npx github:BF16-AI/bf16-setup --verify\n');
  console.log('Available clients:', Object.keys(TARGETS).join(', '));
  console.log('Full illustrated guides (34 clients): https://bf16.ai/docs/clients');
  process.exit(0);
}

const item = TARGETS[target];
console.log(`# ${item.title}\n`);
console.log(item.snippet);

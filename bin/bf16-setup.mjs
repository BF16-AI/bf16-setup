#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const API_ORIGIN = (
  process.env.BF16_API_ORIGIN || 'https://api.bf16.ai'
).replace(/\/+$/, '');
const APP_ORIGIN = 'https://bf16.ai';
const DOCS_CLIENTS_URL = `${APP_ORIGIN}/docs/clients`;
const OPENAI_BASE = `${API_ORIGIN}/v1`;
const MANIFEST_URL = `${OPENAI_BASE}/cli-manifest.json`;
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-uncensored';
const DEFAULT_CLIENT_COUNT = 48;
// Clients without a template that use the Anthropic address, not the OpenAI one.
const ANTHROPIC_CLIENTS = ['t3-code'];
const MANIFEST_TTL_MS = 5 * 60 * 1000;
// Output limit written into client configs. Models accept more (see
// max_output_tokens), but clients send this value with every request and the
// full amount is reserved from the balance until the reply ends.
const CLIENT_OUTPUT_LIMIT = 32768;

export const FALLBACK_MODELS = [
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
    name: 'DeepSeek V4.1 Flash 1214 Fast (Uncensored)',
    context_length: 1048576,
    max_output_tokens: 131072,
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
    id: 'zai-org/glm-5.4-uncensored',
    name: 'GLM-5.4 (Uncensored)',
    context_length: 1048576,
    max_output_tokens: 131072,
    supports_vision: true,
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

let cachedManifest = null;
let cachedManifestAt = 0;

export function clearCliManifestCache() {
  cachedManifest = null;
  cachedManifestAt = 0;
}

export async function fetchCliManifest({
  timeoutMs = 3000,
  forceRefresh = false,
  url = MANIFEST_URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedManifest && now - cachedManifestAt < MANIFEST_TTL_MS) {
    return cachedManifest;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 3000));
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (
      !json ||
      typeof json !== 'object' ||
      typeof json.schema_version !== 'number' ||
      !Array.isArray(json.models) ||
      json.models.length === 0
    ) {
      return null;
    }
    cachedManifest = json;
    cachedManifestAt = Date.now();
    return json;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()+/&-]{0,127}$/;

/** Model IDs end up in config files and shell commands, so odd ones are dropped. */
function isModelId(value) {
  return typeof value === 'string' && MODEL_ID.test(value);
}

function modelNameOr(value, fallback) {
  return typeof value === 'string' && MODEL_NAME.test(value) ? value : fallback;
}

/** A model ID for a shell command: as is if it is plain, else in single quotes. */
export function shellArg(value, quote = '') {
  return MODEL_ID.test(value)
    ? `${quote}${value}${quote}`
    : `'${value.replace(/'/g, `'\\''`)}'`;
}

function positiveIntOr(value, fallback) {
  const n = Math.floor(Number(value));
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

function getManifestDefaults(manifest) {
  const d = manifest?.defaults || {};
  const pick = (id, fallback) => (isModelId(id) ? id : fallback);
  return {
    flagship: pick(d.flagship, DEFAULT_MODEL),
    fast: pick(d.fast, DEFAULT_MODEL),
    coding: pick(d.coding, 'zai-org/glm-5.3-uncensored'),
    reasoning: pick(d.reasoning, 'moonshotai/kimi-k3.1-pro-uncensored'),
    budget: pick(d.budget, 'qwen/qwen4-35b-a3b-uncensored'),
  };
}

function normalizeModels(list) {
  return list.filter((m) => isModelId(m?.id)).map((m) => ({
    ...m,
    name: modelNameOr(m.name, m.id),
    context_length: positiveIntOr(m.context_length || m.context_window, 1048576),
    max_output_tokens: positiveIntOr(m.max_output_tokens, 131072),
  }));
}

export function normalizeManifestModels(manifest) {
  if (!manifest || !Array.isArray(manifest.models)) return [];
  return normalizeModels(manifest.models).map((m) => ({
    id: m.id,
    name: m.name,
    is_router: Boolean(m.is_router),
    context_length: m.context_length,
    max_output_tokens: m.max_output_tokens,
    supports_vision: Boolean(m.capabilities?.vision),
    supports_reasoning: Boolean(m.capabilities?.reasoning ?? true),
    supports_tools: Boolean(m.capabilities?.tool_calling ?? true),
  }));
}

export async function fetchCatalog(
  apiKey = null,
  { fetchImpl = globalThis.fetch, manifestUrl = MANIFEST_URL } = {}
) {
  const manifest = await fetchCliManifest({
    timeoutMs: 3000,
    url: manifestUrl,
    fetchImpl,
  });
  if (manifest) {
    const models = normalizeManifestModels(manifest);
    if (models.length > 0) {
      return { models, manifest };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const headers = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetchImpl(`${OPENAI_BASE}/models`, {
      headers,
      signal: controller.signal,
    });
    if (!res.ok) return { models: FALLBACK_MODELS, manifest: null };
    const data = await res.json();
    const list = normalizeModels(Array.isArray(data?.data) ? data.data : []);
    return { models: list.length > 0 ? list : FALLBACK_MODELS, manifest: null };
  } catch {
    return { models: FALLBACK_MODELS, manifest: null };
  } finally {
    clearTimeout(timer);
  }
}

function clientOutputLimit(model) {
  return Math.min(
    model.max_output_tokens || CLIENT_OUTPUT_LIMIT,
    CLIENT_OUTPUT_LIMIT
  );
}

function buildOpenCodeSnippet(models, fastModel) {
  const concrete = models.filter(
    (m) => !m.is_router && !String(m.id).startsWith('bf16/auto')
  );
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
        output: clientOutputLimit(m),
      },
    };
  }
  return JSON.stringify(
    {
      $schema: 'https://opencode.ai/config.json',
      small_model: `bf16/${fastModel}`,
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
  const concrete = models.filter(
    (m) => !m.is_router && !String(m.id).startsWith('bf16/auto')
  );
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
              max_output_tokens: clientOutputLimit(m),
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

function buildWorkBuddySnippet(models, defaultModel) {
  const flagship =
    models.find((m) => m.id === defaultModel) ||
    models.find((m) => !m.is_router) ||
    FALLBACK_MODELS[0];
  return JSON.stringify(
    [
      {
        id: flagship.id,
        name: flagship.name || flagship.id,
        vendor: 'Custom',
        url: OPENAI_BASE,
        apiKey: '$BF16_API_KEY',
        maxInputTokens: Math.min(262144, flagship.context_length || 1048576),
        maxOutputTokens: Math.min(8192, flagship.max_output_tokens || 131072),
        supportsToolCall: Boolean(flagship.supports_tools ?? true),
        supportsImages: false,
        supportsReasoning: Boolean(flagship.supports_reasoning ?? true),
        reasoning: {
          defaultEffort: 'medium',
          supportedEfforts: ['low', 'medium', 'high'],
        },
        useCustomProtocol: false,
      },
    ],
    null,
    2
  );
}

function buildPiSnippet(models) {
  const concrete = models.filter(
    (m) => !m.is_router && !String(m.id).startsWith('bf16/auto')
  );
  return JSON.stringify(
    {
      providers: {
        bf16: {
          name: 'bf16.ai',
          baseUrl: API_ORIGIN,
          api: 'anthropic-messages',
          apiKey: '!printenv BF16_API_KEY',
          models: concrete.map((m) => ({
            id: m.id,
            name: m.name || m.id,
            reasoning: Boolean(m.supports_reasoning ?? true),
            input: m.supports_vision ? ['text', 'image'] : ['text'],
            contextWindow: m.context_length || 1048576,
            maxTokens: clientOutputLimit(m),
          })),
        },
      },
    },
    null,
    2
  );
}

/**
 * What the tool prints for each client. Only model IDs, names, and numbers come
 * from the manifest; addresses and commands are fixed here.
 */
export function buildTargets(models, manifest = null) {
  const { flagship, fast, coding, reasoning, budget } =
    getManifestDefaults(manifest);
  const spec = (id) => models.find((m) => m.id === id) || {};
  const contextWindow = (id) => spec(id).context_length || 1048576;
  const claudeId = (id) => (contextWindow(id) >= 1_000_000 ? `${id}[1m]` : id);
  const openai = { protocol: 'openai-completions', base_url: OPENAI_BASE };
  const dynamicTitle = (slug, protocol = 'openai-completions') =>
    `${slug} (${protocol} · ${DOCS_CLIENTS_URL}/${slug})`;

  return {
    'claude-code': {
      title: 'Claude Code (Native Anthropic /v1/messages, no /v1 suffix)',
      snippet: `export BF16_API_KEY="sk-bf16-v1-..."
(unset ANTHROPIC_API_KEY && ANTHROPIC_BASE_URL="${API_ORIGIN}" ANTHROPIC_AUTH_TOKEN="$BF16_API_KEY" ANTHROPIC_DEFAULT_HAIKU_MODEL=${shellArg(claudeId(fast), "'")} CLAUDE_CODE_SUBAGENT_MODEL=${shellArg(claudeId(fast), "'")} ENABLE_TOOL_SEARCH=false claude --model ${shellArg(claudeId(coding), "'")})

# Tip: zero-config launcher with auto login -> npx bf16ai claude`,
    },
    opencode: {
      title: 'OpenCode (~/.config/opencode/opencode.json)',
      snippet: buildOpenCodeSnippet(models, fast),
    },
    goose: {
      title: 'Goose CLI & Desktop (OPENAI_HOST without /v1)',
      snippet: `export BF16_API_KEY="sk-bf16-v1-..."
GOOSE_PROVIDER=openai OPENAI_HOST="${API_ORIGIN}" OPENAI_API_KEY="$BF16_API_KEY" GOOSE_MODEL=${shellArg(flagship, '"')} goose session`,
    },
    codex: {
      title: 'OpenAI Codex CLI (Native /v1/responses)',
      snippet: `# ~/.codex/bf16.config.toml  (Codex 0.134+ profile file)
model = ${JSON.stringify(flagship)}
model_provider = "bf16"
model_context_window = ${contextWindow(flagship)}
model_auto_compact_token_limit = ${Math.min(900000, Math.floor(contextWindow(flagship) * 0.86))}

[model_providers.bf16]
name = "bf16.ai"
base_url = ${JSON.stringify(OPENAI_BASE)}
wire_api = "responses"
env_key = "BF16_API_KEY"`,
    },
    zed: {
      title: 'Zed IDE (~/.config/zed/settings.json)',
      snippet: buildZedSnippet(models),
    },
    workbuddy: {
      title: 'WorkBuddy (~/.workbuddy/models.json · useCustomProtocol: false)',
      snippet: buildWorkBuddySnippet(models, flagship),
    },
    'qwen-code': {
      title: 'Qwen Code Terminal CLI',
      snippet: `export BF16_API_KEY="sk-bf16-v1-..."
OPENAI_BASE_URL="${OPENAI_BASE}" \\
OPENAI_API_KEY="$BF16_API_KEY" \\
OPENAI_MODEL=${shellArg(flagship, '"')} \\
qwen`,
    },
    'deepseek-harness': {
      title: dynamicTitle('deepseek-harness'),
      snippet: JSON.stringify(
        {
          ...openai,
          anthropic_base_url: API_ORIGIN,
          start_command: 'npx @deepseek-ai/dsh web',
          provider_id: 'bf16',
          default_model: flagship,
          context_window: contextWindow(flagship),
          max_output_tokens: clientOutputLimit(spec(flagship)),
          notes:
            'Settings -> Models -> Add model provider -> Custom model API. Use a provider ID that DSH does not already know; a built-in ID shows its bundled model list. DSH Desktop has the same page.',
        },
        null,
        2
      ),
    },
    cursor: {
      title: dynamicTitle('cursor'),
      snippet: JSON.stringify(
        {
          ...openai,
          default_model: coding,
          recommended_models: [...new Set([coding, flagship, reasoning, budget])],
          override_openai_base_url: OPENAI_BASE,
          notes:
            'Add bf16 model IDs under Cursor Settings -> Models, uncheck stock OpenAI entries before clicking Verify, and enable Override OpenAI Base URL.',
        },
        null,
        2
      ),
    },
    cline: {
      title: dynamicTitle('cline'),
      snippet: JSON.stringify(
        {
          ...openai,
          api_provider: 'OpenAI Compatible',
          default_model: flagship,
          plan_model: coding,
          act_model: flagship,
          context_window: contextWindow(flagship),
          max_output_tokens: clientOutputLimit(spec(flagship)),
          supports_images: Boolean(spec(flagship).supports_vision),
        },
        null,
        2
      ),
    },
    openclaw: {
      title: dynamicTitle('openclaw'),
      snippet: `openclaw onboard --non-interactive --accept-risk --auth-choice custom-api-key --custom-provider-id bf16 --custom-compatibility openai --custom-base-url ${OPENAI_BASE} --custom-api-key "$BF16_API_KEY" --custom-model-id ${shellArg(flagship)} --skip-health`,
    },
    pi: {
      title: dynamicTitle('pi', 'anthropic'),
      snippet: buildPiSnippet(models),
    },
    hermes: {
      title: dynamicTitle('hermes'),
      snippet: `hermes plugins install bf16-provider --enable && hermes config set model.provider bf16 && hermes config set model.default ${shellArg(coding)}`,
    },
    'cherry-studio': {
      title: dynamicTitle('cherry-studio'),
      snippet: JSON.stringify(
        {
          ...openai,
          api_host: API_ORIGIN,
          provider_type: 'OpenAI',
          default_model: flagship,
          recommended_models: [...new Set([flagship, coding, reasoning, budget])],
          auto_discover_models_url: `${OPENAI_BASE}/models`,
        },
        null,
        2
      ),
    },
  };
}

/** For a client the manifest lists but this version has no template for. */
export function buildGenericTarget(slug, manifest) {
  if (!manifest?.clients?.slugs?.includes?.(slug)) return null;
  const isAnthropic = ANTHROPIC_CLIENTS.includes(slug);
  return {
    title: `${slug} (${isAnthropic ? 'anthropic' : 'openai-completions'} · ${DOCS_CLIENTS_URL}/${slug})`,
    snippet: `Base URL: ${isAnthropic ? API_ORIGIN : OPENAI_BASE}\nDefault model: ${getManifestDefaults(manifest).flagship}`,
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
  return (data.data || []).map((m) => m?.id).filter(isModelId);
}

async function main() {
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
    console.log(
      `[bf16] Key valid! Active models (${models.length}):`,
      models.join(', ')
    );
    process.exit(0);
  }

  const { models: liveModels, manifest } = await fetchCatalog(
    process.env.BF16_API_KEY || null
  );
  const targets = buildTargets(liveModels, manifest);
  const totalClients = positiveIntOr(
    manifest?.clients?.total_count,
    DEFAULT_CLIENT_COUNT
  );
  const item = target && (targets[target] || buildGenericTarget(target, manifest));

  if (!item) {
    console.log(
      'bf16-setup — One-command configs for 1M-context uncensored coding agents\n'
    );
    console.log(
      'Tip: for zero-touch interactive launching, login & backups, use `npx bf16ai`.\n'
    );
    console.log('Usage:');
    console.log('  npx bf16-setup <client>');
    console.log('  BF16_API_KEY=sk-bf16-v1-... npx bf16-setup --verify\n');
    console.log('Available clients:', Object.keys(targets).join(', '));
    console.log(`Full illustrated guides (${totalClients} clients): ${DOCS_CLIENTS_URL}`);
    process.exit(0);
  }

  console.log(`# ${item.title}\n`);
  console.log(item.snippet);
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(process.argv[1]) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  main().catch((err) => {
    console.error(err?.message || String(err));
    process.exit(1);
  });
}

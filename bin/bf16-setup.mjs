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

export function normalizeManifestModels(manifest) {
  if (!manifest || !Array.isArray(manifest.models)) return [];
  return manifest.models.map((m) => ({
    id: m.id,
    name: m.name || m.id,
    is_router: Boolean(m.is_router),
    context_length: m.context_window || 1048576,
    max_output_tokens: m.max_output_tokens || 131072,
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
    const list = Array.isArray(data?.data) && data.data.length > 0 ? data.data : FALLBACK_MODELS;
    return { models: list, manifest: null };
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

function parseUrl(text) {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

const SNIPPET_URLS = [
  API_ORIGIN,
  APP_ORIGIN,
  'https://opencode.ai', // "$schema" in the OpenCode config
]
  .map(parseUrl)
  .filter((url) => url !== null);
const SNIPPET_ORIGINS = new Set(SNIPPET_URLS.map((url) => url.origin));
const SNIPPET_HOSTS = new Set([
  'api.bf16.ai',
  'bf16.ai',
  ...SNIPPET_URLS.map((url) => url.hostname),
]);

// "config set model.provider" names a setting, not a host.
const CONFIG_KEYS = /\bconfig set [\w.]+/g;

function collectStrings(value) {
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flat().flatMap(collectStrings);
}

/** Whether every address in a manifest snippet, with or without a scheme, is a known one. */
function hasOnlyKnownAddresses(snippet) {
  return collectStrings(snippet).every((text) => {
    const urls = text.match(/[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>()]*/gi) || [];
    const hosts =
      text.replace(CONFIG_KEYS, '').match(
        /(?<![\w.-])(?:(?:[\w-]+\.)+[a-z]{2,}|(?:\d{1,3}\.){3}\d{1,3})(?![\w-]|\.\w)/gi
      ) || [];
    return (
      urls.every((u) => SNIPPET_ORIGINS.has(parseUrl(u)?.origin)) &&
      hosts.every(
        (h) =>
          SNIPPET_HOSTS.has(h.toLowerCase()) || /\.(json|toml|ya?ml)$/i.test(h)
      )
    );
  });
}

/**
 * Client snippets from the manifest. A snippet that names any other address is
 * left out, so callers use their built-in text with the fixed address.
 */
function getManifestSnippets(manifest) {
  return Object.fromEntries(
    Object.entries(manifest?.clients?.snippets || {}).filter(([, snippet]) =>
      hasOnlyKnownAddresses(snippet)
    )
  );
}

function buildOpenCodeSnippet(models, snippets = {}) {
  if (snippets.opencode?.config_json) {
    return JSON.stringify(snippets.opencode.config_json, null, 2);
  }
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

function buildZedSnippet(models, snippets = {}) {
  if (snippets.zed?.settings_json) {
    return JSON.stringify(snippets.zed.settings_json, null, 2);
  }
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

function buildWorkBuddySnippet(models, defaultModel, snippets = {}) {
  const wb = snippets.workbuddy;
  if (wb?.models_json) {
    return JSON.stringify(wb.models_json, null, 2);
  }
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

export function buildTargets(models, manifest = null) {
  const defaultModel = manifest?.defaults?.flagship || DEFAULT_MODEL;
  const codingModel = manifest?.defaults?.coding || defaultModel;
  const fastModel = manifest?.defaults?.fast || defaultModel;
  const snippets = getManifestSnippets(manifest);

  const targets = {
    'claude-code': {
      title: 'Claude Code (Native Anthropic /v1/messages, no /v1 suffix)',
      snippet: snippets['claude-code']?.command
        ? `export BF16_API_KEY="sk-bf16-v1-..."\n${snippets['claude-code'].command}\n\n# Tip: zero-config launcher with auto login -> npx bf16ai claude`
        : `export BF16_API_KEY="sk-bf16-v1-..."
env -u ANTHROPIC_API_KEY \\
  ANTHROPIC_BASE_URL="${API_ORIGIN}" \\
  ANTHROPIC_AUTH_TOKEN="$BF16_API_KEY" \\
  ANTHROPIC_DEFAULT_HAIKU_MODEL="${fastModel}[1m]" \\
  CLAUDE_CODE_SUBAGENT_MODEL="${fastModel}[1m]" \\
  ENABLE_TOOL_SEARCH=false \\
  claude --model "${codingModel}[1m]"

# Tip: zero-config launcher with auto login -> npx bf16ai claude`,
    },
    opencode: {
      title: 'OpenCode (~/.config/opencode/opencode.json)',
      snippet: buildOpenCodeSnippet(models, snippets),
    },
    goose: {
      title: 'Goose CLI & Desktop (OPENAI_HOST without /v1)',
      snippet: snippets.goose?.command
        ? `export BF16_API_KEY="sk-bf16-v1-..."\n${snippets.goose.command}`
        : `export BF16_API_KEY="sk-bf16-v1-..."
GOOSE_PROVIDER=openai \\
OPENAI_HOST="${API_ORIGIN}" \\
OPENAI_API_KEY="$BF16_API_KEY" \\
GOOSE_MODEL="${defaultModel}" \\
goose session`,
    },
    codex: {
      title: 'OpenAI Codex CLI (Native /v1/responses)',
      snippet: snippets.codex?.config_toml
        ? snippets.codex.config_toml
        : `export BF16_API_KEY="sk-bf16-v1-..."
codex -c 'model_providers.bf16={name="bf16",base_url="${OPENAI_BASE}",env_key="BF16_API_KEY",wire_api="responses"}' \\
  -c model_provider=bf16 \\
  -c model="${defaultModel}"`,
    },
    zed: {
      title: 'Zed IDE (~/.config/zed/settings.json)',
      snippet: buildZedSnippet(models, snippets),
    },
    workbuddy: {
      title: 'WorkBuddy (~/.workbuddy/models.json · useCustomProtocol: false)',
      snippet: buildWorkBuddySnippet(models, defaultModel, snippets),
    },
    'qwen-code': {
      title: 'Qwen Code Terminal CLI',
      snippet: `export BF16_API_KEY="sk-bf16-v1-..."
OPENAI_BASE_URL="${OPENAI_BASE}" \\
OPENAI_API_KEY="$BF16_API_KEY" \\
OPENAI_MODEL="${defaultModel}" \\
qwen`,
    },
  };

  // Dynamically register ANY additional client snippets from `/v1/cli-manifest.json`
  for (const [slug, raw] of Object.entries(manifest?.clients?.snippets || {})) {
    if (targets[slug]) continue;
    const sn = snippets[slug];
    if (!sn) {
      const isAnthropic = raw?.protocol === 'anthropic';
      targets[slug] = {
        title: `${slug} (${isAnthropic ? 'anthropic' : 'openai-completions'} · ${DOCS_CLIENTS_URL}/${slug})`,
        snippet: `Base URL: ${isAnthropic ? API_ORIGIN : OPENAI_BASE}\nDefault model: ${defaultModel}`,
      };
      continue;
    }
    const body =
      typeof sn.command === 'string'
        ? sn.command
        : sn.config_json
          ? JSON.stringify(sn.config_json, null, 2)
          : JSON.stringify(sn, null, 2);
    targets[slug] = {
      title: `${slug} (${sn.protocol || 'openai-completions'} · ${DOCS_CLIENTS_URL}/${slug})`,
      snippet: body,
    };
  }

  return targets;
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
  const totalClients =
    manifest?.clients?.total_count || DEFAULT_CLIENT_COUNT;

  if (!target || !targets[target]) {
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

  const item = targets[target];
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

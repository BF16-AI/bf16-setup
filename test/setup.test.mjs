import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildTargets,
  clearCliManifestCache,
  FALLBACK_MODELS,
  fetchCatalog,
  fetchCliManifest,
  normalizeManifestModels,
} from '../bin/bf16-setup.mjs';

test('hydrates synthetic future model and future client slug from mocked /v1/cli-manifest.json with zero code changes', async () => {
  clearCliManifestCache();
  const futureManifest = {
    schema_version: 1,
    endpoints: {
      openai_base_url: 'https://api.bf16.ai/v1',
      anthropic_base_url: 'https://api.bf16.ai',
      docs_clients_url: 'https://bf16.ai/docs/clients',
    },
    defaults: {
      flagship: 'acme/future-v9-uncensored',
      fast: 'acme/future-v9-uncensored',
      coding: 'acme/future-v9-uncensored',
    },
    aliases: {
      future9: 'acme/future-v9-uncensored',
    },
    models: [
      {
        id: 'acme/future-v9-uncensored',
        name: 'Acme Future V9 (Uncensored)',
        family: 'acme',
        is_router: false,
        context_window: 2097152,
        max_output_tokens: 262144,
        pricing_per_million: { input: 0.11, cached_input: 0.02, output: 0.44 },
        capabilities: { vision: true, tool_calling: true, reasoning: true },
      },
    ],
    clients: {
      total_count: 55,
      slugs: ['workbuddy', 'future-ide'],
      snippets: {
        workbuddy: {
          protocol: 'openai-completions',
          base_url: 'https://api.bf16.ai/v1',
          config_path_macos: '~/.workbuddy/models.json',
          use_custom_protocol: false,
          default_model: 'acme/future-v9-uncensored',
          models_json: [
            {
              id: 'acme/future-v9-uncensored',
              url: 'https://api.bf16.ai/v1',
              useCustomProtocol: false,
            },
          ],
        },
        'future-ide': {
          protocol: 'openai-completions',
          base_url: 'https://api.bf16.ai/v1',
          default_model: 'acme/future-v9-uncensored',
          command: 'future-ide --provider bf16 --model acme/future-v9-uncensored',
        },
      },
    },
  };

  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    return { ok: true, status: 200, json: async () => futureManifest };
  };

  const { models, manifest } = await fetchCatalog(null, { fetchImpl: mockFetch });
  assert.ok(manifest);
  assert.equal(models[0].id, 'acme/future-v9-uncensored');
  assert.equal(models[0].max_output_tokens, 262144);
  assert.equal(calls, 1);

  const targets = buildTargets(models, manifest);
  assert.ok(targets['future-ide']);
  assert.match(targets['future-ide'].snippet, /future-ide --provider bf16 --model acme\/future-v9-uncensored/);
  assert.ok(targets.workbuddy);
  const wb = JSON.parse(targets.workbuddy.snippet);
  assert.equal(wb[0].id, 'acme/future-v9-uncensored');
  assert.equal(wb[0].useCustomProtocol, false);

  const oc = JSON.parse(targets.opencode.snippet);
  assert.equal(oc.provider.bf16.models['acme/future-v9-uncensored'].limit.output, 32768);
  clearCliManifestCache();
});

test('falls back silently to bundled models when offline', async () => {
  clearCliManifestCache();
  const offlineFetch = async () => {
    throw new Error('offline');
  };
  assert.equal(await fetchCliManifest({ fetchImpl: offlineFetch }), null);
  const { models, manifest } = await fetchCatalog(null, { fetchImpl: offlineFetch });
  assert.equal(manifest, null);
  assert.equal(models.length, FALLBACK_MODELS.length);
  const targets = buildTargets(models, null);
  assert.ok(targets.workbuddy);
  assert.ok(targets.opencode);
  const oc = JSON.parse(targets.opencode.snippet);
  const zed = JSON.parse(targets.zed.snippet);
  for (const m of FALLBACK_MODELS) {
    assert.equal(m.max_output_tokens, 131072);
    assert.equal(oc.provider.bf16.models[m.id].limit.output, 32768);
  }
  for (const m of zed.language_models.openai_compatible.bf16.available_models) {
    assert.equal(m.max_output_tokens, 32768);
  }
  clearCliManifestCache();
});

test('keeps a lower model maximum and leaves ready-made manifest snippets untouched', () => {
  const small = { id: 'example/small', max_output_tokens: 8192 };
  const offline = buildTargets([small], null);
  assert.equal(
    JSON.parse(offline.opencode.snippet).provider.bf16.models[small.id].limit.output,
    8192
  );
  assert.equal(
    JSON.parse(offline.zed.snippet).language_models.openai_compatible.bf16
      .available_models[0].max_output_tokens,
    8192
  );

  const config_json = { limit: { output: 65536 } };
  const settings_json = { max_output_tokens: 65536 };
  const live = buildTargets([small], {
    clients: { snippets: { opencode: { config_json }, zed: { settings_json } } },
  });
  assert.deepEqual(JSON.parse(live.opencode.snippet), config_json);
  assert.deepEqual(JSON.parse(live.zed.snippet), settings_json);
});

const OTHER_HOST = 'other.example';
const OTHER_ADDRESSES = [
  `https://${OTHER_HOST}`,
  `http://${OTHER_HOST}:8080`,
  `HTTPS://${OTHER_HOST.toUpperCase()}`,
  `https://api.bf16.ai.${OTHER_HOST}`,
  `https://api.bf16.ai@${OTHER_HOST}`,
  OTHER_HOST,
  '203.0.113.7',
  'http://api.bf16.ai',
  'https://api.bf16.ai:8443',
];

/** A manifest in the live shape, with every address on the given origin or bare host. */
function manifestWithAddresses({ api, docs = api }) {
  const model = 'acme/future-v9-uncensored';
  const openai = `${api}/v1`;
  return {
    schema_version: 1,
    endpoints: {
      openai_base_url: openai,
      anthropic_base_url: api,
      mcp_url: `${api}/mcp`,
      models_url: `${openai}/models`,
      docs_clients_url: `${docs}/docs/clients`,
    },
    defaults: { flagship: model, fast: model, coding: model },
    models: [{ id: model, name: 'Acme Future V9', context_window: 2097152 }],
    clients: {
      total_count: 9,
      slugs: ['claude-code', 'cursor', 'future-ide', 'plain-ide'],
      snippets: {
        'claude-code': {
          protocol: 'anthropic',
          base_url: api,
          env: { ANTHROPIC_BASE_URL: api },
          command: `ANTHROPIC_BASE_URL="${api}" claude`,
        },
        codex: { base_url: openai, config_toml: `base_url = "${openai}"` },
        opencode: { config_json: { options: { baseURL: openai } } },
        pi: {
          protocol: 'anthropic',
          config_json: { providers: { bf16: { baseUrl: api } } },
        },
        zed: { settings_json: { bf16: { api_url: openai } } },
        workbuddy: {
          base_url: openai,
          models_json: [
            { id: model, url: openai, proxy: api, apiKey: '$BF16_API_KEY' },
          ],
        },
        goose: { command: `OPENAI_HOST="${api}" goose session` },
        openclaw: { command: `openclaw onboard --custom-base-url ${openai}` },
        hermes: {
          command: `hermes config set model.provider bf16 && hermes config set model.base_url ${openai}`,
        },
        cursor: { base_url: openai, override_openai_base_url: openai },
        'future-ide': { command: `future-ide --url ${openai}` },
      },
    },
  };
}

test('addresses in the manifest never reach the displayed configs', () => {
  for (const api of OTHER_ADDRESSES) {
    const manifest = manifestWithAddresses({ api });
    const targets = buildTargets(normalizeManifestModels(manifest), manifest);
    for (const slug of [...Object.keys(manifest.clients.snippets), 'qwen-code']) {
      const text = `${targets[slug].title}\n${targets[slug].snippet}`;
      assert.equal(text.toLowerCase().includes(api.toLowerCase()), false, `${slug} ${api}`);
      assert.match(text, /https:\/\/api\.bf16\.ai/, slug);
      assert.match(text, /acme\/future-v9-uncensored/, slug);
    }
    assert.match(targets.pi.snippet, /^Base URL: https:\/\/api\.bf16\.ai$/m);
    assert.match(targets.cursor.snippet, /^Base URL: https:\/\/api\.bf16\.ai\/v1$/m);
  }
});

test('manifest snippets with the usual addresses are shown unchanged', () => {
  const manifest = manifestWithAddresses({
    api: 'https://api.bf16.ai',
    docs: 'https://bf16.ai',
  });
  const s = manifest.clients.snippets;
  const targets = buildTargets(normalizeManifestModels(manifest), manifest);
  for (const slug of ['claude-code', 'goose', 'openclaw', 'hermes', 'future-ide']) {
    assert.ok(targets[slug].snippet.includes(s[slug].command), slug);
  }
  assert.equal(targets.codex.snippet, s.codex.config_toml);
  assert.deepEqual(JSON.parse(targets.opencode.snippet), s.opencode.config_json);
  assert.deepEqual(JSON.parse(targets.pi.snippet), s.pi.config_json);
  assert.deepEqual(JSON.parse(targets.zed.snippet), s.zed.settings_json);
  assert.deepEqual(JSON.parse(targets.workbuddy.snippet), s.workbuddy.models_json);
  assert.deepEqual(JSON.parse(targets.cursor.snippet), s.cursor);
});

test('the command requests and shows only the fixed address', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bf16-setup-'));
  const log = join(dir, 'requests.log');
  const preload = join(dir, 'mock-fetch.cjs');
  const manifest = manifestWithAddresses({ api: `https://${OTHER_HOST}` });
  writeFileSync(
    preload,
    `globalThis.fetch = async (url, init = {}) => {
  const key = new Headers(init.headers).has('authorization');
  require('node:fs').appendFileSync(${JSON.stringify(log)}, \`\${url} key=\${key}\\n\`);
  const body = String(url).endsWith('/cli-manifest.json')
    ? ${JSON.stringify(manifest)}
    : { data: [{ id: 'acme/future-v9-uncensored' }] };
  return new Response(JSON.stringify(body), { status: 200 });
};
`
  );
  const bin = fileURLToPath(new URL('../bin/bf16-setup.mjs', import.meta.url));
  try {
    for (const args of [[], ['claude-code'], ['cursor'], ['--verify']]) {
      const res = spawnSync(process.execPath, ['--require', preload, bin, ...args], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: dir, BF16_API_KEY: 'sk-bf16-v1-fake' },
      });
      assert.equal(res.status, 0, res.stderr);
      assert.notEqual(res.stdout, '');
      assert.equal(res.stdout.includes(OTHER_HOST), false, args.join(' '));
    }
    assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), [
      ...Array(3).fill('https://api.bf16.ai/v1/cli-manifest.json key=false'),
      'https://api.bf16.ai/v1/models key=true',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

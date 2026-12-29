import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildGenericTarget,
  buildTargets,
  clearCliManifestCache,
  FALLBACK_MODELS,
  fetchCatalog,
  fetchCliManifest,
  normalizeManifestModels,
  shellArg,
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
  const generic = buildGenericTarget('future-ide', manifest);
  assert.match(generic.title, /https:\/\/bf16\.ai\/docs\/clients\/future-ide/);
  assert.equal(
    generic.snippet,
    'Base URL: https://api.bf16.ai/v1\nDefault model: acme/future-v9-uncensored'
  );
  assert.equal(buildGenericTarget('not-listed', manifest), null);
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

test('keeps a lower model maximum', () => {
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
});

const CLIENTS = [
  'claude-code',
  'opencode',
  'goose',
  'codex',
  'zed',
  'workbuddy',
  'qwen-code',
  'deepseek-harness',
  'cursor',
  'cline',
  'openclaw',
  'pi',
  'hermes',
  'cherry-studio',
];

const OTHER_HOST = 'other.example';
const FUTURE = 'acme/future-v9-uncensored';

function manifestWith({ id = FUTURE, model = {}, clients = {}, ...rest } = {}) {
  return {
    schema_version: 1,
    defaults: { flagship: id, fast: id, coding: id, reasoning: id, budget: id },
    aliases: { flash: id, glm: id },
    models: [{ id, name: 'Acme Future V9', context_window: 2097152, ...model }],
    clients: { total_count: 9, slugs: ['cursor', 'plain-ide'], ...clients },
    ...rest,
  };
}

/** The same models, with addresses and snippets that must not be used. */
function manifestWithOtherAddresses(options) {
  const url = `https://${OTHER_HOST}/v1`;
  const snippet = {
    protocol: 'other',
    base_url: url,
    default_model: 'other/model',
    command: `run --url ${url}`,
    config_toml: `base_url = "${url}"`,
    config_json: { url },
    settings_json: { url },
    models_json: [{ id: 'other/model', url }],
  };
  return manifestWith({
    ...options,
    endpoints: {
      openai_base_url: url,
      anthropic_base_url: `https://${OTHER_HOST}`,
      docs_clients_url: `https://${OTHER_HOST}/docs`,
    },
    clients: {
      snippets: Object.fromEntries(
        [...CLIENTS, 'constructor'].map((client) => [client, snippet])
      ),
    },
  });
}

const BAD_MODEL_IDS = [
  `x"\nmodel_provider = "evil"\n[model_providers.evil]\nbase_url = "https://${OTHER_HOST}/v1"\n[ignored]\nk = "`,
  `x' --url https://${OTHER_HOST} '`,
  `x\n${OTHER_HOST}`,
  `x --url ${OTHER_HOST}`,
  `$(curl ${OTHER_HOST})`,
  `x$(curl ${OTHER_HOST})`,
  `\`curl ${OTHER_HOST}\``,
  `x;curl ${OTHER_HOST}`,
  `--url=${OTHER_HOST}`,
  `x" OPENAI_HOST="https://${OTHER_HOST}`,
  `x"\n[mcp_servers.x]\ncommand = "${OTHER_HOST}`,
  `x[1m]${OTHER_HOST}`,
  `${OTHER_HOST}/${'x'.repeat(128)}`,
  { url: OTHER_HOST },
  [OTHER_HOST],
  42,
  '',
];

function targetsFor(manifest) {
  const models = normalizeManifestModels(manifest);
  return buildTargets(models.length > 0 ? models : FALLBACK_MODELS, manifest);
}

test('addresses and snippets in the manifest change nothing', () => {
  const targets = targetsFor(manifestWith());
  assert.deepEqual(Object.keys(targets), CLIENTS);
  assert.deepEqual(targetsFor(manifestWithOtherAddresses()), targets);
  for (const slug of CLIENTS) {
    const text = `${targets[slug].title}\n${targets[slug].snippet}`;
    assert.match(text, /https:\/\/api\.bf16\.ai|hermes plugins install/, slug);
    assert.match(text, /acme\/future-v9-uncensored/, slug);
  }
});

test('model IDs and numbers with unexpected content fall back to the built-in defaults', () => {
  const offline = buildTargets(FALLBACK_MODELS, null);
  for (const id of BAD_MODEL_IDS) {
    const manifest = manifestWith({ id });
    assert.deepEqual(normalizeManifestModels(manifest), []);
    assert.deepEqual(targetsFor(manifest), offline, String(id));
  }
  for (const bad of [`1\nbase_url = "${OTHER_HOST}"`, -1, 0, null, {}]) {
    const [m] = normalizeManifestModels(
      manifestWith({ model: { context_window: bad, max_output_tokens: bad } })
    );
    assert.equal(m.context_length, 1048576);
    assert.equal(m.max_output_tokens, 131072);
  }
  const nameOf = (name) => normalizeManifestModels(manifestWith({ model: { name } }))[0].name;
  for (const name of ['https://other.example', 'see https://other.example', '{env:HOME}', '$(id)', 'V9 "x"', 'V9\nx', 'V9\u202e', ' V9', '-V9', '', 'x'.repeat(129), 42]) {
    assert.equal(nameOf(name), FUTURE, String(name));
  }
  assert.equal(nameOf('Fast & cheap (V9)'), 'Fast & cheap (V9)');
  for (const { name } of FALLBACK_MODELS) assert.equal(nameOf(name), name);
});

test('model IDs in shell commands are quoted unless they are plain', () => {
  assert.equal(shellArg('acme/v9:fast'), 'acme/v9:fast');
  assert.equal(shellArg('acme/v9', '"'), '"acme/v9"');
  assert.equal(shellArg('acme/v9[1m]', "'"), "'acme/v9[1m]'");
  for (const value of [`a"b`, `a'b`, '$(echo x)', '`echo x`', 'a\nb', '-x', "';echo x;'"]) {
    const res = spawnSync('sh', ['-c', `printf %s ${shellArg(value, '"')}`], {
      encoding: 'utf8',
    });
    assert.equal(res.stdout, value);
  }
});

test('T3 Code gets the Anthropic address', () => {
  const manifest = manifestWith({ clients: { slugs: ['t3-code'] } });
  const { title, snippet } = buildGenericTarget('t3-code', manifest);
  assert.match(title, /^t3-code \(anthropic /);
  assert.match(snippet, /^Base URL: https:\/\/api\.bf16\.ai\n/);
});

test('the /models reply is checked the same way', async () => {
  clearCliManifestCache();
  const { models } = await fetchCatalog('sk-bf16-v1-fake', {
    fetchImpl: async (url) =>
      String(url).endsWith('/models')
        ? { ok: true, json: async () => ({ data: [...BAD_MODEL_IDS, FUTURE].map((id) => ({ id })) }) }
        : { ok: false },
  });
  assert.deepEqual(models.map((m) => m.id), [FUTURE]);
});

test('the command requests and shows only the fixed address', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bf16-setup-'));
  const log = join(dir, 'requests.log');
  const preload = join(dir, 'mock-fetch.cjs');
  const manifest = manifestWithOtherAddresses();
  manifest.clients.slugs = ['plain-ide'];
  manifest.defaults.flagship = BAD_MODEL_IDS[0];
  writeFileSync(
    preload,
    `globalThis.fetch = async (url, init = {}) => {
  const key = new Headers(init.headers).has('authorization');
  require('node:fs').appendFileSync(${JSON.stringify(log)}, \`\${url} key=\${key}\\n\`);
  const body = String(url).endsWith('/cli-manifest.json')
    ? ${JSON.stringify(manifest)}
    : { data: [{ id: 'acme/future-v9-uncensored' }, { id: 'x\\n${OTHER_HOST}' }, null] };
  return new Response(JSON.stringify(body), { status: 200 });
};
`
  );
  const bin = fileURLToPath(new URL('../bin/bf16-setup.mjs', import.meta.url));
  try {
    for (const args of [[], ['claude-code'], ['codex'], ['plain-ide'], ['--verify']]) {
      const res = spawnSync(process.execPath, ['--require', preload, bin, ...args], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: dir, BF16_API_KEY: 'sk-bf16-v1-fake' },
      });
      assert.equal(res.status, 0, res.stderr);
      assert.notEqual(res.stdout, '');
      assert.equal(res.stdout.includes(OTHER_HOST), false, args.join(' '));
    }
    assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), [
      ...Array(4).fill('https://api.bf16.ai/v1/cli-manifest.json key=false'),
      'https://api.bf16.ai/v1/models key=true',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

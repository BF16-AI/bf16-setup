import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTargets,
  clearCliManifestCache,
  FALLBACK_MODELS,
  fetchCatalog,
  fetchCliManifest,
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

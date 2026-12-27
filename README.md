# bf16-setup

Zero-dependency CLI to print live-synced drop-in configurations for [**bf16.ai**](https://bf16.ai) across **Claude Code**, **OpenCode**, **Codex CLI**, **Goose**, **Zed**, and **Qwen Code**.

> **Recommended:** For zero-touch launching, automatic browser login, backups, rollback (`undo`), and diagnostics (`doctor`), use the full official CLI: `npx bf16ai claude` ([`bf16ai`](https://www.npmjs.com/package/bf16ai)).

## Quick Start

```bash
# Print Claude Code config
npx bf16-setup claude-code

# Print OpenCode / Goose / Codex / Zed / Qwen Code configs (dynamically synced with GET /v1/models)
npx bf16-setup opencode
npx bf16-setup goose
npx bf16-setup codex
npx bf16-setup zed
npx bf16-setup qwen-code

# Verify your API key against GET https://api.bf16.ai/v1/models (free, 0 tokens)
BF16_API_KEY="sk-bf16-v1-..." npx bf16-setup --verify
```

## Live 1M-Context Models (USD per 1M tokens)

Live catalog and real-time rates are always served at `GET https://api.bf16.ai/v1/models` and [bf16.ai/pricing](https://bf16.ai/pricing):

| Model ID | Input | Cached Input | Output | Context / Max Out |
| --- | ---: | ---: | ---: | --- |
| `deepseek/deepseek-v4.1-flash-uncensored` (1214) | `$0.0765` | `$0.030` | `$0.342` | 1M / 131K |
| `deepseek/deepseek-v4.1-flash-uncensored-fast` (1214 Fast, ~200+ tok/s) | `$0.108` | `$0.050` | `$0.405` | 1M / 131K |
| `qwen/qwen4-35b-a3b-uncensored` | `$0.058` | `$0.02` | `$0.34` | 1M / 131K |
| `zai-org/glm-5.3-flash-uncensored` | `$0.30` | `$0.065` | `$1.12` | 1M / 131K |
| `zai-org/glm-5.3-uncensored` | `$1.35` | `$0.25` | `$4.20` | 1M / 131K |
| `zai-org/glm-5.4-uncensored` (slower output than GLM-5.3) | `$2.00` | `$0.28` | `$4.40` | 1M / 131K |
| `moonshotai/kimi-k3.1-pro-uncensored` | `$1.95` | `$0.28` | `$6.90` | 1M / 131K |

*\*DeepSeek V4.1 Flash 1214 base uncached rates (`$0.0765/$0.342`) sit below DeepSeek Official Peak (`$0.30/$1.20`) and Off-Peak (`$0.15/$0.60`) uncached list rates 24/7; cached input (`$0.030/1M`) is priced separately — see [pricing disclosure](https://bf16.ai/pricing#pricing-footnote).*

Smart routers: `bf16/auto`, `bf16/auto:fast`, `bf16/auto:coding`, `bf16/auto:reasoning`.

## Links

- Full Illustrated Guides (48 clients): [https://bf16.ai/docs/clients](https://bf16.ai/docs/clients)
- Official Full CLI: [`npx bf16ai`](https://www.npmjs.com/package/bf16ai)
- API Keys ($0.20 in trial credit for eligible new accounts): [https://bf16.ai/dashboard/keys](https://bf16.ai/dashboard/keys)

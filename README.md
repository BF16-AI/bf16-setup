# bf16-setup

Zero-dependency CLI to print and verify drop-in configurations for [**bf16.ai**](https://bf16.ai) across **Claude Code**, **OpenCode**, **Codex CLI**, **Goose**, **Zed**, and **Qwen Code**.

## Quick Start

```bash
# Print ready-to-run Claude Code setup (native Anthropic /v1/messages)
npx github:BF16-AI/bf16-setup claude-code

# Print OpenCode / Goose / Codex / Zed / Qwen Code configs
npx github:BF16-AI/bf16-setup opencode
npx github:BF16-AI/bf16-setup goose
npx github:BF16-AI/bf16-setup codex
npx github:BF16-AI/bf16-setup zed

# Verify your API key against live https://api.bf16.ai/v1/models
BF16_API_KEY="sk-bf16-v1-..." npx github:BF16-AI/bf16-setup --verify
```

## Live 1M-Context Uncensored Models

| Model ID | Input / 1M | Cached / 1M | Output / 1M | Context |
| :--- | :---: | :---: | :---: | :---: |
| `deepseek/deepseek-v4.1-flash-uncensored-fast` | `$0.28` | `$0.055` | `$1.12` | 1M |
| `deepseek/deepseek-v4.1-flash-uncensored` | `$0.26` | `$0.045` | `$1.00` | 1M |
| `zai-org/glm-5.3-flash-uncensored` | `$0.30` | `$0.065` | `$1.12` | 1M |
| `zai-org/glm-5.3-uncensored` | `$1.35` | `$0.25` | `$4.20` | 1M |
| `moonshotai/kimi-k3.1-pro-uncensored` | `$2.90` | `$0.45` | `$9.90` | 1M |

- Full guides for 34 clients: https://bf16.ai/docs/clients
- Cost calculator: https://bf16.ai/tools/cost-calculator
- License: MIT

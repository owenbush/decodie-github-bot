<p align="center"><img src="assets/decodie-logo.png" alt="Decodie" width="200"></p>

# Decodie Bot

An interactive GitHub bot that responds to `@decodie-bot` mentions in pull request comments. Mention it on highlighted code to get an explanation, or in a top-level comment to generate [Decodie](https://decodie.owenbush.dev) learning entries for the PR.

Runs the official [Decodie skill](https://github.com/owenbush/decodie-skill) on demand from PR conversations. It uses [OpenCode](https://opencode.ai), so you can choose models from Anthropic, OpenAI, Google, Mistral, xAI, DeepSeek and others.

## How It Works

The bot responds to two types of PR comments:

### Inline review comments (code explanations)

When you highlight lines of code in a PR review and mention `@decodie-bot`, the bot explains the highlighted code and replies in the same thread with:

- **Summary** — what the code does at a high level
- **Detailed breakdowns** — non-obvious sections explained with patterns identified
- **Potential issues** — bugs, security concerns, edge cases with severity levels
- **Improvements** — refactoring opportunities and modern alternatives
- **Key concepts** — transferable patterns and principles

This is ephemeral — nothing is committed to the repo.

### Top-level PR comments (entry generation)

When you mention `@decodie-bot` in a regular PR comment, the bot analyzes the PR's changed files and generates structured Decodie learning entries. These can optionally be committed to `.decodie/` in the PR branch.

### Overview a file, directory, or project (explicit trigger)

Start your request with `overview` or `summarize` to get an overview instead of the default. The output is a single high-level entry — purpose, structure, optional entry points, optional dependencies — useful as an onboarding starting point. Re-running on the same target overwrites the existing overview rather than chaining superseded versions.

### Questions

Any other top-level comment that mentions `@decodie-bot` is treated as a question about the code or the PR.

## Quick Start

```yaml
name: Decodie Bot
on:
  issue_comment:
    types: [created]
  pull_request_review_comment:
    types: [created]

jobs:
  bot:
    if: contains(github.event.comment.body, '@decodie-bot')
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
      issues: write
    steps:
      - uses: actions/checkout@v4
      - uses: owenbush/decodie-github-bot@v2
        with:
          model: anthropic/claude-sonnet-5-5
          api-key: ${{ secrets.ANTHROPIC_API_KEY }}
```

## Usage Examples

### Explain highlighted code

In a PR review, select some lines of code, start a review comment, and write:

> `@decodie-bot explain this`

or simply:

> `@decodie-bot`

The bot replies in the review thread with a detailed explanation.

### Analyze the whole PR

In a top-level PR comment, write:

> `@decodie-bot analyze this PR`

or simply:

> `@decodie-bot`

The bot analyzes changed files and replies with a summary of the generated entries.

### Analyze a specific file or folder

> `@decodie-bot analyze src/auth/middleware.ts`

### Ask a question

> `@decodie-bot what happens when the token has expired?`

### Explain a specific file from a top-level comment

> `@decodie-bot explain src/auth/middleware.ts`

### Overview a directory or the whole project

> `@decodie-bot overview src/auth/`

> `@decodie-bot summarize this PR`

> `@decodie-bot overview`

The bot replies with a high-level summary entry (purpose, structure, entry points, dependencies). If `commit: true`, the entry is also persisted to `.decodie/` on the PR branch.

## Inputs

| Input | Description | Default |
|-------|-------------|---------|
| `model` | Model to use, as `provider/model` | required |
| `api-key` | API key for that provider | required |
| `base-url` | Base URL of an OpenAI-compatible API, for providers OpenCode does not know about | `""` |
| `trigger-phrase` | The mention phrase that triggers the bot | `@decodie-bot` |
| `mode` | Mode for analyze: `selective` or `exhaustive` | `selective` |
| `max-files` | Maximum files to analyze (0 for no limit) | `10` |
| `include` | Comma-separated glob patterns for files to include in analysis | `""` |
| `exclude` | Comma-separated glob patterns for files to exclude from analysis | `""` |
| `commit` | Whether to commit generated entries from analyze and overview to `.decodie/` | `false` |
| `github-token` | GitHub token with repo and pull request permissions | `${{ github.token }}` |

See [Models](https://github.com/owenbush/decodie-github-action#models) for provider names and for using any OpenAI-compatible API. Store the API key as a GitHub repository secret, and set a spending limit on it if your provider allows that.

### Moving from v1

v1 only supports Claude and stays available. To move to v2, replace `anthropic-api-key` with `api-key`, and add the provider to `model` (`claude-sonnet-5-5` becomes `anthropic/claude-sonnet-5-5`). `model` is now required. v2 does not support Claude subscription tokens (`claude-code-oauth-token`), so stay on v1 if you use one.

The command (`analyze`, `explain`, `overview`) now has to come right after the mention. Anything else is treated as a question, or as a request to explain the highlighted code.

## Permissions

The workflow needs these permissions:

```yaml
permissions:
  contents: read        # To read repository files
  pull-requests: write  # To post PR comments
  issues: write         # To respond to issue comments on PRs
```

The bot checks out the pull request itself. To save entries and overviews in `.decodie/`, set `commit: 'true'` and change `contents` to `write`. Entries are not committed to pull requests from forks. See [Checks on Decodie's commits](https://github.com/owenbush/decodie-github-action#checks-on-decodies-commits) if your branch requires checks to pass.

GitHub does not give secrets to workflows started by review comments on pull requests from forks, so the bot can only answer top-level comments there.

## Security

- Only people with write access to the repository get an answer. The bot checks this before it does anything else.
- The model has no shell or web tools and is never given the GitHub token. It can read files and write only its answer. The bot posts comments and commits entries itself.
- The model works in a copy of the repository without `.git`, symbolic links or `.env` files, and OpenCode config, plugins and agent instructions in the repository are ignored.

After the bot has run, the pull request's code is checked out. Do not add later steps to the same job that run code from the repository.

## Cost Control

The bot calls the model for every matching comment, so costs scale with usage. To keep costs predictable:

- Use `max-files` to cap the number of files analyzed per invocation (default: 10)
- Use `include`/`exclude` to limit analysis scope
- `selective` mode (the default) generates 3-5 entries per file
- Inline explain requests are typically cheap — they operate on a single code selection

## Decodie Bot vs Decodie GitHub Action

| | [Decodie Bot](https://github.com/owenbush/decodie-github-bot) | [Decodie GitHub Action](https://github.com/owenbush/decodie-github-action) |
|---|---|---|
| **Trigger** | On demand, via `@decodie-bot` mention | Automatic, on every PR open/update |
| **Commands** | Explain, analyze, overview and questions | Analyze only |
| **Output** | Reply comment in the PR thread | PR comment and/or committed entries |
| **Commits to `.decodie/`** | Off by default (opt-in) | On by default (opt-out) |
| **Cost model** | Per invocation (user-triggered) | Per PR (automatic) |
| **Best for** | Interactive code review, on-demand explanations | Automatic documentation as part of CI |

You can use both together — the action documents every PR automatically, and the bot answers specific questions during review.

## The Decodie Ecosystem

| Project | Description |
|---------|-------------|
| [decodie-skill](https://github.com/owenbush/decodie-skill) | Claude Code skill for real-time and retroactive code documentation |
| [decodie-ui](https://github.com/owenbush/decodie-ui) | Web-based browser with lessons, progress tracking, and Q&A |
| [decodie-vscode](https://marketplace.visualstudio.com/items?itemName=owenbush.decodie-vscode) | VSCode extension for browsing entries in your editor |
| [decodie-github-action](https://github.com/owenbush/decodie-github-action) | GitHub Action for automatic PR analysis |
| [decodie-ddev](https://github.com/owenbush/decodie-ddev) | DDEV add-on for local development |
| [decodie-core](https://github.com/owenbush/decodie-core) | Shared data layer (types, parser, reference resolver) |
| [decodie.owenbush.dev](https://decodie.owenbush.dev) | Project homepage |

## License

MIT

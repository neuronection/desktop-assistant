# Contributing

Thanks for contributing to Desktop Assistant — part of the Neuronection
assistant family. This page summarises the public
[CONTRIBUTING.md](https://github.com/neuronection/desktop-assistant/blob/main/CONTRIBUTING.md)
guide; the full text and the
[Code of Conduct](https://github.com/neuronection/desktop-assistant/blob/main/CODE_OF_CONDUCT.md)
live at the repository root.

## Ground rules

1. **Never commit untested code.** Run the verification gate before every
   commit (`npm run verify`), plus `npm run i18n` and
   `npm run check:zh-hans` when user-facing strings change; tests for new
   behavior land in the same commit.
2. **Docs ship with code.** Behavior, schema or API changes update the
   matching docs and `CHANGELOG.md` (`## [Unreleased]`) in the same commit.
3. **No comments in code** unless requested; mimic the existing style.
4. **Secrets stay out.** `.env` is gitignored; never commit keys or
   tokens.
5. **Model access goes through the AI layer.** App code never imports
   provider SDKs directly — see [Architecture](architecture.md) and
   [AI runtime](ai-runtime.md).

## Development setup

```bash
npm install
npm run prisma:generate
npm run dev        # vite + tsc watch + electron
```

Verification gate:

```bash
npm run verify    # prisma generate + lint + typecheck + named contract gates + coverage + vitest + extension conformance + build + workflow/notices/preload checks
```

See [Development](development.md) for the full command list, data
locations and debugging notes, and [Testing](testing.md) for the test
layers and what to mock.

## Pull requests

- One logical change per PR; the verification gate stays green in CI.
- User-visible changes include a changelog entry.
- AI-related changes follow the family patterns: structured outputs,
  audited calls and provider-agnostic configuration.

## Getting help

- Read the [developer overview](README.md) for the page map.
- Report bugs and feature requests at
  [github.com/neuronection/desktop-assistant/issues](https://github.com/neuronection/desktop-assistant/issues);
  keep secrets and personal data out of public posts.
- Security issues follow the repository
  [security policy](https://github.com/neuronection/desktop-assistant/blob/main/SECURITY.md).

## See also

- [Pack SDK overview](sdk/overview.md) — the pack and mini-app authoring
  contract.
- [Desktop Assistant extensions](https://neuronection.com/en/extensions/desktop/)
  — the family extension catalog.

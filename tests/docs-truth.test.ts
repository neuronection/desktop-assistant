import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILES = ['README.md', 'docs/STATUS.md', 'AGENTS.md'];

const FORBIDDEN: { pattern: RegExp; reason: string }[] = [
  { pattern: /\bNeedle\b/i, reason: 'retired decision engine' },
  { pattern: /Whisper-compatible/i, reason: 'retired STT claim' },
  { pattern: /\b1,?320\b/, reason: 'stale test count' },
  { pattern: /\b2,?313\b/, reason: 'stale test count' },
  { pattern: /Latest tagged release: v0\.2\.1/i, reason: 'stale release header' },
];

describe('retired-terms wall (plan 37 S3)', () => {
  it.each(FILES)('%s carries no retired or stale truth', (file) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    for (const { pattern, reason } of FORBIDDEN) {
      expect(source, `${file}: ${reason}`).not.toMatch(pattern);
    }
  });
});


describe('security and privacy claims match implemented controls (DA-009)', () => {
  const read = (file: string): string => readFileSync(join(process.cwd(), file), 'utf8');

  it('SECURITY.md states OAuth loopback/tokens, shell cwd-only confinement and no raw Markdown HTML', () => {
    const security = read('SECURITY.md');
    expect(security).toMatch(/127\.0\.0\.1.*loopback callback/i);
    expect(security).toMatch(/refresh tokens|access\/refresh tokens/i);
    expect(security).toMatch(/run_shell` confines only its working directory/i);
    expect(security).toMatch(/react-markdown`?, no raw\s+HTML/i);
    expect(security).toMatch(/eight HTML\s+entries/i);
    expect(security).not.toMatch(/CSP on both entries/i);
    expect(security).not.toMatch(/no cookies, no tokens, no local HTTP listener/i);
  });

  it('privacy docs list STT audit, background calls, data inventory and uninstall cleanup', () => {
    const privacy = read('docs/user/privacy-and-security.md');
    expect(privacy).toMatch(/STT/);
    expect(privacy).toMatch(/tool-results\//);
    expect(privacy).toMatch(/logs\/main\.log/);
    expect(privacy).toMatch(/periodic background (?:token )?refresh/i);
    expect(privacy).toMatch(/Uninstalling and cleaning up/);
    expect(privacy).toMatch(/autostart/i);
    expect(privacy).toMatch(/ssh|wl-paste|Linux primary selection/i);
    expect(privacy).not.toMatch(/The only traffic that leaves your machine is the AI calls/i);
  });

  it('dev security model states truthful entries, IPC workflow and STT audit', () => {
    const model = read('docs/dev/security-model.md');
    expect(model).toMatch(/eight renderer HTML entries/i);
    expect(model).toMatch(/react-markdown/);
    expect(model).not.toMatch(/marked \+\s*highlight\.js/);
    expect(model).not.toMatch(/\+ Refactor|hold on/i);
    expect(model).toMatch(/preload\.generated\.ts/);
    expect(model).toMatch(/STT/);
    expect(model).toMatch(/shell commands run with a\s+working\s+directory/i);
  });

  it('README documents unsigned installs, accessibility, uninstall and current shortcuts', () => {
    const readme = read('README.md');
    expect(readme).toMatch(/unsigned/i);
    expect(readme).toMatch(/## Accessibility/);
    expect(readme).toMatch(/## Uninstall and data cleanup/);
    expect(readme).toMatch(/Ctrl\+\/\*\*/);
    expect(readme).not.toMatch(/Screenshot placeholder/i);
    expect(readme).not.toMatch(/3,500\+ tests/i);
  });
});

describe('user guide navigation and settings labels (DA-114)', () => {
  it('links every user guide page and uses current settings paths', () => {
    const userDir = join(process.cwd(), 'docs', 'user');
    const index = readFileSync(join(userDir, 'README.md'), 'utf8');
    const guides = readdirSync(userDir).filter((name) => name.endsWith('.md') && name !== 'README.md');
    for (const guide of guides) {
      expect(index, `docs/user/README.md must link ${guide}`).toContain(`(${guide})`);
    }
    const stale = /Settings → Apps\b|Settings → Commands\b|Apps tab|Settings → General → Hotkeys|Settings → API →\s*Tasks/;
    const files = [
      ...readdirSync(join(process.cwd(), 'docs', 'user')).map((name) => join('docs', 'user', name)),
      'README.md',
      'docs/dev/architecture.md',
      'docs/dev/sdk/quickstart.md',
      'docs/dev/sdk/examples-and-use-cases.md',
      'docs/dev/sdk/installation-and-modes.md',
      'docs/dev/sdk/troubleshooting-and-faq.md',
    ];
    for (const file of files) {
      const full = join(process.cwd(), file);
      if (!existsSync(full) || !file.endsWith('.md')) continue;
      const source = readFileSync(full, 'utf8');
      expect(source, `${file} carries a stale settings path label`).not.toMatch(stale);
    }
  });
});

describe('T2 code-pack documentation truth (DA-007)', () => {
  it('every doc mentioning T2/sandboxed code packs states they are blocked on every platform', () => {
    const files = [
      'docs/user/mini-apps-sources.md',
      'docs/user/mini-apps-safety.md',
      'docs/user/mini-apps-troubleshooting.md',
      'docs/dev/sdk/security-and-gotchas.md',
      'docs/dev/sdk/overview.md',
      'docs/dev/sdk/examples-and-use-cases.md',
      'docs/dev/sdk/core-concepts.md',
      'docs/dev/sdk/installation-and-modes.md',
      'docs/dev/sdk/authoring-and-configuration.md',
      'docs/dev/sdk/reference.md',
      'docs/dev/sdk/versioning-and-migration.md',
      'docs/dev/sdk/troubleshooting-and-faq.md',
      'docs/dev/sdk/quickstart.md',
    ];
    for (const file of files) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      if (/T2|sandboxed Tier|code[- ]pack/i.test(source)) {
        expect(source, `${file} must carry the blocked-every-platform notice while the grade is none`).toMatch(
          /blocked on every platform|blocked on every platform today|Shipped status: blocked/i
        );
        expect(source, `${file} must name the none grade`).toMatch(/grade.{0,20}none|containment grade is (?:`|“)none/i);
        expect(source, `${file} must not claim code packs are runnable today`).not.toMatch(
          /code packs? (?:can be )?installed now|installs? and runs? today/i
        );
      }
    }
  });
});

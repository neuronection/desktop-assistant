import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG } from '@shared/config/AppConfig';
import { resolveVerification, ToolPolicyEngine } from '@main/ai/tools/policy';

const defaults = {
  toolSettings: DEFAULT_CONFIG.tools.toolSettings,
  classDefaults: DEFAULT_CONFIG.tools.classDefaults,
};

describe('default tool verification (Cautious)', () => {
  it('ships the Cautious preset as the class default', () => {
    expect(DEFAULT_CONFIG.tools.classDefaults).toEqual({ stateChanging: 'standard' });
  });

  it('leaves state-changing tools on the standard ask-until-approved path by default', () => {
    const { settings } = resolveVerification('some_state_tool', 'state-changing', defaults);
    expect(settings.mode).toBe('standard');
    const engine = new ToolPolicyEngine(() => ({
      toolGrants: DEFAULT_CONFIG.tools.toolGrants,
      disabledTools: DEFAULT_CONFIG.tools.disabledTools,
      grantedRoots: DEFAULT_CONFIG.tools.grantedRoots,
      toolSettings: DEFAULT_CONFIG.tools.toolSettings,
      classDefaults: DEFAULT_CONFIG.tools.classDefaults,
    }));
    expect(engine.decision('file_write', 'state-changing')).toBe('approve');
    engine.grantSession('file_write');
    expect(engine.decision('file_write', 'state-changing')).toBe('run');
  });

  it('asks for network and capture tools by default even though they are read-only', () => {
    const cases: Array<[string, 'read-only']> = [
      ['web_fetch', 'read-only'],
      ['web_search', 'read-only'],
      ['translate', 'read-only'],
      ['screen_capture', 'read-only'],
      ['recall_screenshot', 'read-only'],
      ['mcp_resource', 'read-only'],
    ];
    for (const [name, risk] of cases) {
      expect(resolveVerification(name, risk, defaults).settings.mode).toBe('always_ask');
    }
  });

  it('keeps Trusted workspace available as an explicit opt-in', () => {
    const { settings } = resolveVerification('some_state_tool', 'state-changing', {
      toolSettings: {},
      classDefaults: { stateChanging: 'never' },
    });
    expect(settings.mode).toBe('never');
  });

  it('leaves destructive tools on the standard (always-confirm) path', () => {
    const { settings } = resolveVerification('some_destructive_tool', 'destructive', defaults);
    expect(settings.mode).toBe('standard');
  });
});

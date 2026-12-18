import { describe, it, expect } from 'vitest';
import { openAppTool } from '@main/ai/tools/native/open-app';

describe('open_app argument validation', () => {
  it('accepts plain application names', () => {
    for (const name of ['firefox', 'Visual Studio Code', 'google-chrome', 'LibreOffice Calc', 'notepad_plus']) {
      expect(openAppTool.schema.safeParse({ name }).success, name).toBe(true);
    }
  });

  it('rejects shell metacharacters and paths', () => {
    for (const name of [
      'calc & whoami',
      'calc && bitsadmin',
      'calc | powershell',
      'calc > out.txt',
      'calc; rm -rf ~',
      '$(whoami)',
      'calc %TEMP%',
      '../bin/sh',
      '/usr/bin/firefox',
      'calc`whoami`',
      'calc" & whoami & "',
      '',
    ]) {
      expect(openAppTool.schema.safeParse({ name }).success, name).toBe(false);
    }
  });
});

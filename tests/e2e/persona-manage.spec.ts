import { test, expect } from 'playwright/test';
import { TEXT } from '../../src/shared/constants/text';
import { launchDemoApp } from './demo-app';

test.describe('launcher persona manage layering (plan 248)', () => {
  test('Manage closes the picker, hides the launcher, opens settings and editor inputs are clickable', async () => {
    test.setTimeout(120_000);
    const { app, window } = await launchDemoApp();

    const personaButton = window.getByRole('button', { name: /Persona: / });
    await personaButton.waitFor({ timeout: 30_000 });
    await personaButton.click();
    const panel = window.getByRole('region', { name: TEXT.PERSONA_PANEL_TITLE });
    await panel.waitFor({ timeout: 20_000 });

    const settingsPromise = app.waitForEvent('window', {
      predicate: (page) => page.url().includes('settings.html'),
    });
    await panel.getByRole('button', { name: TEXT.PERSONA_MANAGE }).click();
    const settings = await settingsPromise;
    await settings.waitForLoadState('domcontentloaded');
    await settings.waitForSelector('#settings-root', { timeout: 60_000 });

    await expect(panel).toHaveCount(0);
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }, launcherUrl) => {
          const launcher = BrowserWindow.getAllWindows().find(
            (candidate) => candidate.webContents.getURL() === launcherUrl
          );
          return launcher ? launcher.isVisible() : false;
        }, window.url())
      )
      .toBe(false);
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => {
          const settingsWindow = BrowserWindow.getAllWindows().find((candidate) =>
            candidate.webContents.getURL().includes('settings.html')
          );
          return settingsWindow ? settingsWindow.isVisible() : false;
        })
      )
      .toBe(true);

    await settings.getByRole('link', { name: 'Edit General assistant' }).waitFor({ timeout: 30_000 });
    await settings.getByRole('button', { name: TEXT.PERSONA_CREATE }).click();
    const name = settings.locator('#persona-name');
    await name.waitFor({ timeout: 30_000 });
    await name.click();
    await name.fill('E2E persona');
    await expect(name).toHaveValue('E2E persona');

    // A real hit test: the editor input is the topmost element at its centre
    // (no launcher/modal overlay intercepts pointer events).
    const topmost = await name.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return hit === element || element.contains(hit);
    });
    expect(topmost).toBe(true);

    // Discard the dirty draft before closing so no beforeunload dialog blocks teardown.
    await settings.getByRole('button', { name: TEXT.PERSONA_EDITOR_BACK }).click();
    await settings.getByRole('button', { name: TEXT.PERSONA_DISCARD_CONFIRM }).click();
    await settings.getByRole('link', { name: 'Edit General assistant' }).waitFor({ timeout: 30_000 });

    await app.close();
  });
});

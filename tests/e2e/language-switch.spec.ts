import { test, expect } from 'playwright/test';
import { TEXT } from '../../src/shared/constants/text';
import de from '../../src/shared/i18n/dictionaries/de.json';
import { launchDemoApp } from './demo-app';

test.describe('language switch end-to-end', () => {
  test('Settings → General language change saves, reloads both windows and localizes labels', async () => {
    test.setTimeout(120_000);
    const { app, window } = await launchDemoApp();

    await window.keyboard.press('Control+e');
    const settingsButton = window.locator(`[title="${TEXT.LAUNCHER_SETTINGS_TITLE}"]`);
    await settingsButton.waitFor({ timeout: 30_000 });
    const settingsPromise = app.waitForEvent('window');
    await settingsButton.click();
    const settings = await settingsPromise;
    await settings.waitForLoadState('domcontentloaded');
    await settings.waitForSelector('#settings-root', { timeout: 60_000 });

    const language = settings.locator('#language-select');
    await language.waitFor({ timeout: 30_000 });
    await language.click();
    await settings.getByRole('option', { name: /Deutsch/ }).click();
    await settings.getByRole('button', { name: TEXT.SETTINGS_SAVE_CHANGES }).click();

    await settings.getByText(de.SETTINGS_NAV_GENERAL).first().waitFor({ timeout: 30_000 });
    await expect(settings.locator('#language-select')).toBeVisible();
    await expect(settings.getByText(de.LANGUAGE_PICKER_LIST).first()).toBeVisible();

    await window.getByRole('textbox').waitFor({ timeout: 30_000 });
    await expect(window.getByRole('textbox')).toHaveAttribute('placeholder', de.COMPOSER_PLACEHOLDER);

    await app.close();
  });
});

// src/main/utils/config.ts
import { app } from 'electron';
import { join } from 'path';

export const isDev = !(app as typeof app | undefined)?.isPackaged;

export const getAppDataPath = (): string => {
  if (!process.argv.includes('--demo')) {
    const override = process.env.DESKTOP_ASSISTANT_DATA_DIR;
    if (override) {
      return override;
    }
  }
  return app.getPath('userData');
};

export const getDatabasePath = (): string => {
  return join(getAppDataPath(), 'conversations.db');
};

export const getAssetsPath = (): string => {
  let path;
  if (isDev) {
    path = join(process.cwd(), 'assets');
  }
  else{
    path = join(process.resourcesPath, 'assets');
  }
  console.log("Assets path: ", path);
  return path;
}

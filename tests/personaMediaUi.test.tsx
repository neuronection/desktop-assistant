// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PersonaAvatarPicker } from '@neuronection/assistant-ui/persona-fields';
import { PersonaHeaderIdentity } from '@renderer/chat-react/PersonaHeaderIdentity';
import { PersonasTab } from '@renderer/settings-react/tabs/PersonasTab';
import {
  PERSONA_AVATAR_THUMB_SIZE,
  PERSONA_AVATAR_UPLOAD_SIZE,
  PERSONA_TAG_THUMB_SIZE,
  PERSONA_TAG_UPLOAD_SIZE,
  createPersonaUploadHandler,
  encodePersonaUploadAssets,
  encodePersonaUploadFile,
  personaAvatarDisplayFields,
  personaAvatarFromPickerAsset,
  personaAvatarFromPickerValue,
  personaAvatarToPickerValue,
  personaContractMediaPath,
  personaTagsFromPickerTags,
  personaTagsToPickerTags,
  uploadPersonaPickerFile,
} from '@renderer/shared/personaMedia';
import { TEXT } from '@shared/constants/text';
import { personaMediaUrl } from '@shared/personas';
import { installSettingsApi } from './helpers/persona-settings-harness';
import { makePersona } from './helpers/persona-harness';
import { makePng } from './helpers/image-fixtures';

beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    Object.defineProperty(window, 'ResizeObserver', {
      writable: true,
      value: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    });
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

const AVATAR_ID = 'b'.repeat(64);
const TAG_ID = 'c'.repeat(64);

function pngFile(name = 'avatar.png'): File {
  return new File([new Uint8Array(makePng())], name, { type: 'image/png' });
}

function uploadContext(kind: 'avatar' | 'tag' = 'avatar', size = 128) {
  return {
    kind,
    maxBytes: kind === 'avatar' ? 96 * 1024 : 32 * 1024,
    size,
    onProgress: vi.fn(),
  };
}

function assetResult(assetId: string, kind: 'avatar' | 'tag') {
  return {
    assetId,
    sha256: assetId,
    kind,
    width: kind === 'avatar' ? 512 : 128,
    height: kind === 'avatar' ? 512 : 128,
    bytes: 128,
    contentType: 'image/webp',
    thumbWidth: kind === 'avatar' ? 128 : 64,
    thumbHeight: kind === 'avatar' ? 128 : 64,
    thumbBytes: 64,
    thumbContentType: 'image/webp',
    url: personaMediaUrl(assetId),
    thumbUrl: personaMediaUrl(assetId, true),
  };
}

describe('persona media upload handler', () => {
  it('pre-checks the 5 MiB raw cap before encoding or IPC', async () => {
    const encode = vi.fn(async () => 'data:image/webp;base64,AAAA');
    const upload = vi.fn(async () => ({ ok: true as const, asset: assetResult(AVATAR_ID, 'avatar') }));
    const huge = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.png', {
      type: 'image/png',
    });
    await expect(
      uploadPersonaPickerFile(huge, uploadContext('avatar', huge.size) as never, { encode, upload })
    ).rejects.toMatchObject({ code: 'too-large' });
    expect(encode).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it('uploads the client-cropped data URL and returns local protocol asset refs', async () => {
    const progress = vi.fn();
    const context = { ...uploadContext('avatar'), onProgress: progress };
    const encode = vi.fn(async () => 'data:image/webp;base64,AAAA');
    const upload = vi.fn(async () => ({
      ok: true as const,
      asset: assetResult(AVATAR_ID, 'avatar'),
    }));
    const result = await uploadPersonaPickerFile(pngFile(), context as never, { encode, upload });
    expect(encode).toHaveBeenCalledWith(expect.any(File), 'avatar');
    expect(upload).toHaveBeenCalledWith({
      kind: 'avatar',
      dataUrl: 'data:image/webp;base64,AAAA',
    });
    expect(result).toEqual({
      asset_id: AVATAR_ID,
      url: personaMediaUrl(AVATAR_ID),
      thumb_url: personaMediaUrl(AVATAR_ID, true),
    });
    expect(progress).toHaveBeenCalledWith(null);
    expect(progress).toHaveBeenCalledWith(100);
  });

  it('surfaces a typed upload failure so the picker falls back to local encoding', async () => {
    const encode = vi.fn(async () => 'data:image/webp;base64,AAAA');
    const upload = vi.fn(async () => ({
      ok: false as const,
      error: 'disabled' as const,
      reason: 'media_upload_disabled',
    }));
    await expect(
      uploadPersonaPickerFile(pngFile(), uploadContext() as never, { encode, upload })
    ).rejects.toMatchObject({ code: 'upload' });
    expect(encode).toHaveBeenCalled();
  });

  it('wires the picker upload path for success and disabled-upload fallback', async () => {
    const onChange = vi.fn();
    const onChangeAsset = vi.fn();
    const first = render(
      <PersonaAvatarPicker
        value={null}
        onChange={onChange}
        onChangeAsset={onChangeAsset}
        cropPreview={false}
        onUpload={createPersonaUploadHandler({
          encode: async () => 'data:image/webp;base64,AAAA',
          upload: async () => ({ ok: true, asset: assetResult(AVATAR_ID, 'avatar') }),
        })}
      />
    );
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [pngFile()] } });
    await waitFor(() =>
      expect(onChangeAsset).toHaveBeenCalledWith(
        expect.objectContaining({
          asset_id: AVATAR_ID,
          url: personaMediaUrl(AVATAR_ID),
          thumb_url: personaMediaUrl(AVATAR_ID, true),
        })
      )
    );
    expect(onChange).toHaveBeenCalledWith(personaMediaUrl(AVATAR_ID));
    first.unmount();

    const fallbackChange = vi.fn();
    const fallbackAsset = vi.fn();
    const second = render(
      <PersonaAvatarPicker
        value={null}
        onChange={fallbackChange}
        onChangeAsset={fallbackAsset}
        cropPreview={false}
        encodeImageFile={async () => 'data:image/webp;base64,AAAA'}
        onUpload={createPersonaUploadHandler({
          encode: async () => 'data:image/webp;base64,AAAA',
          upload: async () => ({ ok: false, error: 'disabled', reason: 'media_upload_disabled' }),
        })}
      />
    );
    const fallbackInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fallbackInput, { target: { files: [pngFile()] } });
    await waitFor(() =>
      expect(fallbackChange).toHaveBeenCalledWith('data:image/webp;base64,AAAA')
    );
    expect(fallbackAsset).toHaveBeenCalledWith(
      expect.objectContaining({ data_url: 'data:image/webp;base64,AAAA' })
    );
    second.unmount();

    const errorChange = vi.fn();
    render(
      <PersonaAvatarPicker
        value={null}
        onChange={errorChange}
        cropPreview={false}
        labels={{ errorTooLarge: 'Too large test' }}
        onUpload={createPersonaUploadHandler({
          encode: async () => {
            const { PersonaImageError } = await import('@neuronection/assistant-ui/persona-fields');
            throw new PersonaImageError('too-large');
          },
          upload: async () => ({ ok: false, error: 'disabled' }),
        })}
      />
    );
    const errorInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(errorInput, { target: { files: [pngFile()] } });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(errorChange).not.toHaveBeenCalled();
  });
});

describe('persona media renderer encode/crop path', () => {
  function stubImageAndCanvas(width: number, height: number) {
    const sizes: number[] = [];
    Object.defineProperty(window, 'Image', {
      configurable: true,
      writable: true,
      value: class FakeImage {
        naturalWidth = width;
        naturalHeight = height;
        width = width;
        height = height;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_value: string) {
          this.onload?.();
        }
      },
    });
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement
    ) {
      sizes.push(this.width);
      return {
        drawImage: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((mime: string) =>
      `data:${mime || 'image/png'};base64,${'A'.repeat(40)}`
    );
    return {
      sizes,
      restore: () => {
        HTMLCanvasElement.prototype.getContext = originalGetContext;
        HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
      },
    };
  }

  it('encodes PNG/JPEG source files through the canvas path with bounded primary/thumb sizes', async () => {
    const stub = stubImageAndCanvas(900, 600);
    try {
      const jpeg = new File([new Uint8Array(makePng())], 'photo.jpg', { type: 'image/jpeg' });
      const dataUrl = await encodePersonaUploadFile(jpeg, 'avatar');
      expect(dataUrl).toMatch(/^data:image\/webp;base64,/);
      expect(stub.sizes).toContain(PERSONA_AVATAR_UPLOAD_SIZE);
      expect(stub.sizes).toContain(PERSONA_AVATAR_THUMB_SIZE);

      stub.sizes.length = 0;
      const assets = await encodePersonaUploadAssets(jpeg, 'tag');
      expect(assets.dataUrl).toMatch(/^data:image\/webp;base64,/);
      expect(assets.thumbDataUrl).toMatch(/^data:image\/webp;base64,/);
      expect(stub.sizes).toContain(PERSONA_TAG_UPLOAD_SIZE);
      expect(stub.sizes).toContain(PERSONA_TAG_THUMB_SIZE);
    } finally {
      stub.restore();
    }
  });

  it('documents the library custom-crop 128x128 source limit on avatar uploads', async () => {
    const stub = stubImageAndCanvas(128, 128);
    try {
      const cropped = new File([new Uint8Array(makePng())], 'cropped.webp', {
        type: 'image/webp',
      });
      await encodePersonaUploadFile(cropped, 'avatar');
      expect(Math.max(...stub.sizes)).toBe(128);
    } finally {
      stub.restore();
    }
  });

  it('sends renderer-provided primary and bounded thumbnail bytes to upload IPC', async () => {
    const upload = vi.fn(async () => ({
      ok: true as const,
      asset: assetResult(AVATAR_ID, 'avatar'),
    }));
    const encode = vi.fn(async () => ({
      dataUrl: 'data:image/webp;base64,AAAA',
      thumbDataUrl: 'data:image/webp;base64,BBBB',
    }));
    await uploadPersonaPickerFile(pngFile(), uploadContext('avatar') as never, {
      encode,
      upload,
    });
    expect(upload).toHaveBeenCalledWith({
      kind: 'avatar',
      dataUrl: 'data:image/webp;base64,AAAA',
      thumbDataUrl: 'data:image/webp;base64,BBBB',
    });
  });
});

describe('persona media display refs', () => {
  it('maps asset refs to local protocol thumbnails and rejects remote URLs', () => {
    expect(
      personaAvatarDisplayFields({ assetId: AVATAR_ID, url: personaContractMediaPath(AVATAR_ID) })
    ).toEqual({
      avatarAssetId: AVATAR_ID,
      avatarThumbUrl: personaMediaUrl(AVATAR_ID, true),
    });
    expect(
      personaAvatarDisplayFields({ dataUrl: 'data:image/png;base64,AAAA' })
    ).toEqual({ avatarUrl: 'data:image/png;base64,AAAA' });
    expect(
      personaAvatarDisplayFields({ dataUrl: 'https://example.com/avatar.png' })
    ).toEqual({});
  });

  it('renders uploaded asset avatars and tag logos in settings cards without base64 blobs', async () => {
    const assetPersona = makePersona({
      id: 'persona-asset',
      key: 'user-asset',
      scope: 'user',
      name: 'Asset persona',
      isDefault: false,
      avatar: { assetId: AVATAR_ID, url: personaContractMediaPath(AVATAR_ID) },
      tags: [
        {
          label: 'Work',
          assetId: TAG_ID,
          url: personaContractMediaPath(TAG_ID),
        },
      ],
    });
    installSettingsApi({ personas: [assetPersona] });
    render(<PersonasTab enabled />);
    await screen.findByRole('link', { name: 'Edit Asset persona' });

    const avatarImg = document.querySelector('[data-as="persona-avatar"] img');
    expect(avatarImg?.getAttribute('src')).toBe(personaMediaUrl(AVATAR_ID, true));
    const tagImg = document.querySelector('[data-as="persona-tag-chip"] img');
    expect(tagImg?.getAttribute('src')).toBe(personaMediaUrl(TAG_ID, true));
    expect(document.body.innerHTML).not.toContain('data:image');
  });

  it('keeps portable data URLs working and drops remote URLs to deterministic fallback', async () => {
    const dataPersona = makePersona({
      id: 'persona-data',
      key: 'user-data',
      scope: 'user',
      name: 'Data persona',
      isDefault: false,
      avatar: { dataUrl: 'data:image/png;base64,AAAA' },
      tags: [{ label: 'Data', imageUrl: 'data:image/png;base64,AAAA' }],
    });
    const remotePersona = makePersona({
      id: 'persona-remote',
      key: 'user-remote',
      scope: 'user',
      name: 'Remote persona',
      isDefault: false,
      avatar: { dataUrl: 'https://evil.example/avatar.png' },
      tags: [{ label: 'Remote', imageUrl: 'https://evil.example/logo.png' }],
    });
    installSettingsApi({ personas: [dataPersona, remotePersona] });
    render(<PersonasTab enabled />);
    await screen.findByRole('link', { name: 'Edit Data persona' });
    expect(document.querySelector('[data-as="persona-avatar"] img')?.getAttribute('src')).toBe(
      'data:image/png;base64,AAAA'
    );
    expect(document.querySelector('[data-as="persona-tag-chip"] img')?.getAttribute('src')).toBe(
      'data:image/png;base64,AAAA'
    );
    expect(document.body.innerHTML).not.toContain('evil.example');
  });

  it('maps picker asset values to desktop contract refs and rejects remote URLs', () => {
    expect(
      personaAvatarFromPickerAsset({
        asset_id: AVATAR_ID,
        url: personaMediaUrl(AVATAR_ID),
        thumb_url: personaMediaUrl(AVATAR_ID, true),
      })
    ).toEqual({ assetId: AVATAR_ID, url: personaContractMediaPath(AVATAR_ID) });
    expect(personaAvatarFromPickerValue(personaMediaUrl(AVATAR_ID))).toEqual({
      assetId: AVATAR_ID,
      url: personaContractMediaPath(AVATAR_ID),
    });
    expect(personaAvatarFromPickerValue('https://evil.example/avatar.png')).toBeNull();
    expect(personaAvatarFromPickerValue('data:image/png;base64,AAAA')).toEqual({
      dataUrl: 'data:image/png;base64,AAAA',
    });
    expect(
      personaAvatarToPickerValue({ assetId: AVATAR_ID, url: personaContractMediaPath(AVATAR_ID) })
    ).toEqual({
      asset_id: AVATAR_ID,
      url: personaMediaUrl(AVATAR_ID),
      thumb_url: personaMediaUrl(AVATAR_ID, true),
    });
    expect(
      personaTagsFromPickerTags([
        {
          label: 'Work',
          assetId: TAG_ID,
          url: personaMediaUrl(TAG_ID),
          thumbUrl: personaMediaUrl(TAG_ID, true),
          imageUrl: personaMediaUrl(TAG_ID),
        },
        { label: 'Legacy', imageUrl: 'data:image/png;base64,AAAA' },
        { label: 'Remote', imageUrl: 'https://evil.example/logo.png' },
      ])
    ).toEqual([
      { label: 'Work', assetId: TAG_ID, url: personaContractMediaPath(TAG_ID) },
      { label: 'Legacy', imageUrl: 'data:image/png;base64,AAAA' },
      { label: 'Remote' },
    ]);
    expect(personaTagsToPickerTags([{ label: 'Work', assetId: TAG_ID }])).toEqual([
      {
        label: 'Work',
        assetId: TAG_ID,
        url: personaMediaUrl(TAG_ID),
        thumbUrl: personaMediaUrl(TAG_ID, true),
      },
    ]);
  });

  it('keeps uploaded asset refs when duplicating a persona', async () => {
    const assetPersona = makePersona({
      id: 'persona-asset',
      key: 'user-asset',
      scope: 'user',
      name: 'Asset persona',
      isDefault: false,
      avatar: { assetId: AVATAR_ID, url: personaContractMediaPath(AVATAR_ID) },
      tags: [{ label: 'Work', assetId: TAG_ID, url: personaContractMediaPath(TAG_ID) }],
    });
    const harness = installSettingsApi({ personas: [assetPersona] });
    render(<PersonasTab enabled />);
    await screen.findByRole('link', { name: 'Edit Asset persona' });
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Asset persona' }));
    await waitFor(() => expect(harness.api.duplicatePersona).toHaveBeenCalledWith(assetPersona.id));
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
    expect(document.querySelector('[data-as="persona-avatar-preview"] img')?.getAttribute('src')).toBe(
      personaMediaUrl(AVATAR_ID)
    );
    expect(document.querySelector('[data-as="persona-tag-editor"] img')?.getAttribute('src')).toBe(
      personaMediaUrl(TAG_ID, true)
    );
  });

  it('renders asset avatars and tag logos in the launcher/header picker', async () => {
    const assetPersona = makePersona({
      id: 'persona-asset',
      key: 'user-asset',
      scope: 'user',
      name: 'Asset persona',
      isDefault: false,
      avatar: { assetId: AVATAR_ID, url: personaContractMediaPath(AVATAR_ID) },
      tags: [{ label: 'Work', assetId: TAG_ID, url: personaContractMediaPath(TAG_ID) }],
    });
    render(
      <PersonaHeaderIdentity
        personas={[assetPersona]}
        currentId={assetPersona.id}
        onSelect={vi.fn()}
        onManage={vi.fn()}
        size="sm"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Persona: Asset persona/ }));
    await screen.findByRole('dialog');
    const avatarImg = document.querySelector('[data-as="persona-avatar"] img');
    expect(avatarImg?.getAttribute('src')).toBe(personaMediaUrl(AVATAR_ID, true));
    expect(
      document.querySelector('[data-as="persona-tag-chip"] img')?.getAttribute('src')
    ).toBe(personaMediaUrl(TAG_ID, true));
  });
});

import {
  PERSONA_AVATAR_MAX_BYTES,
  PERSONA_IMAGE_MAX_SOURCE_BYTES,
  PERSONA_IMAGE_MAX_SOURCE_DIMENSION,
  PERSONA_IMAGE_MAX_SOURCE_PIXELS,
  PERSONA_TAG_IMAGE_MAX_BYTES,
  PersonaImageError,
  dataUrlByteLength,
  isPersonaImageType,
  safePersonaDataUrl,
  type PersonaMediaAsset,
  type PersonaMediaValue,
  type PersonaTag as PickerPersonaTag,
  type PersonaUploadContext,
} from '@neuronection/assistant-ui/persona-fields';
import {
  PERSONA_MEDIA_ASSET_ID_RE,
  personaMediaUrl,
  type ContractPersonaMedia,
} from '@shared/personas';
import type {
  PersonaAvatar,
  PersonaMediaKind,
  PersonaMediaUploadResult,
  PersonaTag,
} from '@shared/types';

export const PERSONA_MEDIA_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
export const PERSONA_AVATAR_UPLOAD_SIZE = 512;
export const PERSONA_TAG_UPLOAD_SIZE = 128;
export const PERSONA_AVATAR_THUMB_SIZE = 128;
export const PERSONA_TAG_THUMB_SIZE = 64;
export const PERSONA_AVATAR_THUMB_MAX_BYTES = 32 * 1024;
export const PERSONA_TAG_THUMB_MAX_BYTES = 16 * 1024;

export function isPersonaAssetId(value: unknown): value is string {
  return typeof value === 'string' && PERSONA_MEDIA_ASSET_ID_RE.test(value);
}

export function personaContractMediaPath(assetId: string, thumb = false): string {
  return `/api/v1/personas/media/${assetId}${thumb ? '/thumb' : ''}`;
}

export function personaAssetIdFromUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  const local = /^persona-media:\/\/asset\/([0-9a-f]{64})(?:\/thumb)?$/.exec(trimmed);
  if (local) {
    return local[1];
  }
  const contract = /^\/api\/v1\/personas\/media\/([0-9a-f]{64})(?:\/thumb)?$/.exec(trimmed);
  return contract?.[1];
}

export function personaAvatarFromPickerAsset(asset: PersonaMediaAsset | null): PersonaAvatar | null {
  if (!asset) {
    return null;
  }
  if (isPersonaAssetId(asset.asset_id)) {
    return {
      assetId: asset.asset_id,
      url: personaContractMediaPath(asset.asset_id),
    };
  }
  const dataUrl = asset.data_url ? safePersonaDataUrl(asset.data_url) : undefined;
  return dataUrl ? { dataUrl } : null;
}

export function personaAvatarFromPickerValue(src: string | null): PersonaAvatar | null {
  if (src === null) {
    return null;
  }
  const dataUrl = safePersonaDataUrl(src);
  if (dataUrl) {
    return { dataUrl };
  }
  const assetId = personaAssetIdFromUrl(src);
  return assetId ? { assetId, url: personaContractMediaPath(assetId) } : null;
}

export function personaAvatarToPickerValue(avatar: PersonaAvatar | null | undefined): PersonaMediaValue {
  if (!avatar) {
    return null;
  }
  if (isPersonaAssetId(avatar.assetId)) {
    return {
      asset_id: avatar.assetId,
      url: personaMediaUrl(avatar.assetId),
      thumb_url: personaMediaUrl(avatar.assetId, true),
    };
  }
  const dataUrl = avatar.dataUrl ? safePersonaDataUrl(avatar.dataUrl) : undefined;
  return dataUrl ?? null;
}

export function personaTagToPickerTag(tag: PersonaTag): PickerPersonaTag {
  const base: PickerPersonaTag = { label: tag.label };
  const icon = typeof tag.icon === 'string' ? tag.icon.trim() : '';
  if (icon) {
    base.icon = icon;
  }
  if (isPersonaAssetId(tag.assetId)) {
    base.assetId = tag.assetId;
    base.url = personaMediaUrl(tag.assetId);
    base.thumbUrl = personaMediaUrl(tag.assetId, true);
    return base;
  }
  const dataImage = tag.imageUrl ? safePersonaDataUrl(tag.imageUrl) : undefined;
  if (dataImage) {
    base.imageUrl = dataImage;
  }
  return base;
}

export function personaTagsToPickerTags(tags: PersonaTag[]): PickerPersonaTag[] {
  return tags.map(personaTagToPickerTag);
}

export function personaTagsFromPickerTags(tags: PickerPersonaTag[]): PersonaTag[] {
  return tags.map((tag) => {
    const next: PersonaTag = { label: tag.label };
    const icon = typeof tag.icon === 'string' ? tag.icon.trim() : '';
    if (icon) {
      next.icon = icon;
    }
    const assetId =
      isPersonaAssetId(tag.assetId)
        ? tag.assetId
        : personaAssetIdFromUrl(tag.url) ??
          personaAssetIdFromUrl(tag.thumbUrl) ??
          personaAssetIdFromUrl(tag.imageUrl);
    if (assetId) {
      next.assetId = assetId;
      next.url = personaContractMediaPath(assetId);
      return next;
    }
    const dataImage = tag.imageUrl ? safePersonaDataUrl(tag.imageUrl) : undefined;
    if (dataImage) {
      next.imageUrl = dataImage;
    }
    return next;
  });
}

export function personaAvatarDisplayFields(avatar: PersonaAvatar | null | undefined): {
  avatarUrl?: string;
  avatarAssetId?: string;
  avatarThumbUrl?: string;
} {
  if (!avatar) {
    return {};
  }
  if (isPersonaAssetId(avatar.assetId)) {
    return {
      avatarAssetId: avatar.assetId,
      avatarThumbUrl: personaMediaUrl(avatar.assetId, true),
    };
  }
  const dataUrl = avatar.dataUrl ? safePersonaDataUrl(avatar.dataUrl) : undefined;
  return dataUrl ? { avatarUrl: dataUrl } : {};
}

export function normalizePersonaAvatarForSave(avatar: PersonaAvatar | null | undefined): PersonaAvatar | null {
  if (!avatar) {
    return null;
  }
  if (isPersonaAssetId(avatar.assetId)) {
    const url = avatar.url && /^\/api\/v1\/personas\/media\/[0-9a-f]{64}(?:\/thumb)?$/.test(avatar.url)
      ? avatar.url
      : personaContractMediaPath(avatar.assetId);
    return {
      assetId: avatar.assetId,
      url,
      ...(avatar.dataUrl && safePersonaDataUrl(avatar.dataUrl) ? { dataUrl: avatar.dataUrl } : {}),
    };
  }
  const dataUrl = avatar.dataUrl ? safePersonaDataUrl(avatar.dataUrl) : undefined;
  return dataUrl ? { dataUrl } : null;
}

export function normalizePersonaTagForSave(tag: PersonaTag): PersonaTag {
  const next: PersonaTag = { label: tag.label };
  const icon = typeof tag.icon === 'string' ? tag.icon.trim() : '';
  if (icon) {
    next.icon = icon;
  }
  if (isPersonaAssetId(tag.assetId)) {
    next.assetId = tag.assetId;
    next.url =
      tag.url && /^\/api\/v1\/personas\/media\/[0-9a-f]{64}(?:\/thumb)?$/.test(tag.url)
        ? tag.url
        : personaContractMediaPath(tag.assetId);
    return next;
  }
  const imageUrl = tag.imageUrl ? safePersonaDataUrl(tag.imageUrl) : undefined;
  if (imageUrl) {
    next.imageUrl = imageUrl;
  }
  return next;
}

export function personaTagMediaDisplayFields(tag: PersonaTag): PickerPersonaTag {
  return personaTagToPickerTag(tag);
}

export interface PersonaUploadDeps {
  encode?: (
    file: File,
    kind: PersonaMediaKind
  ) => Promise<string | PersonaEncodedUpload>;
  upload?: (input: {
    kind: PersonaMediaKind;
    dataUrl: string;
    thumbDataUrl?: string;
  }) => Promise<PersonaMediaUploadResult>;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new PersonaImageError('decode'));
      }
    };
    reader.onerror = () => reject(new PersonaImageError('decode'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new PersonaImageError('decode'));
    image.src = src;
  });
}

function canvasDataUrl(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): string {
  try {
    return canvas.toDataURL(mime, quality);
  } catch {
    return '';
  }
}

function withinCap(dataUrl: string, mime: string, maxBytes: number): boolean {
  return dataUrl.startsWith(`data:${mime};base64,`) && dataUrlByteLength(dataUrl) <= maxBytes;
}

function encodedCanvas(canvas: HTMLCanvasElement, maxBytes: number): string {
  for (const quality of [0.9, 0.8, 0.65, 0.5, 0.35]) {
    const attempt = canvasDataUrl(canvas, 'image/webp', quality);
    if (withinCap(attempt, 'image/webp', maxBytes)) {
      return attempt;
    }
  }
  const png = canvasDataUrl(canvas, 'image/png');
  if (withinCap(png, 'image/png', maxBytes)) {
    return png;
  }
  for (const quality of [0.9, 0.75, 0.6, 0.45, 0.3]) {
    const attempt = canvasDataUrl(canvas, 'image/jpeg', quality);
    if (withinCap(attempt, 'image/jpeg', maxBytes)) {
      return attempt;
    }
  }
  throw new PersonaImageError('too-large');
}

function drawSquareCanvas(
  image: HTMLImageElement,
  width: number,
  height: number,
  maxSize: number
): HTMLCanvasElement {
  const size = Math.max(1, Math.min(maxSize, Math.max(width, height)));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new PersonaImageError('decode');
  }
  const scale = Math.max(size / width, size / height);
  const drawWidth = width * scale;
  const drawHeight = height * scale;
  const dx = -(drawWidth - size) / 2;
  const dy = -(drawHeight - size) / 2;
  context.drawImage(image, dx, dy, drawWidth, drawHeight);
  return canvas;
}

export interface PersonaEncodedUpload {
  dataUrl: string;
  thumbDataUrl: string;
}

export async function encodePersonaUploadAssets(
  file: File,
  kind: PersonaMediaKind
): Promise<PersonaEncodedUpload> {
  if (!isPersonaImageType(file.type)) {
    throw new PersonaImageError('unsupported');
  }
  if (file.size > PERSONA_IMAGE_MAX_SOURCE_BYTES) {
    throw new PersonaImageError('too-large');
  }
  const source = await readFileAsDataUrl(file);
  const image = await loadImage(source);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) {
    throw new PersonaImageError('decode');
  }
  if (
    width > PERSONA_IMAGE_MAX_SOURCE_DIMENSION ||
    height > PERSONA_IMAGE_MAX_SOURCE_DIMENSION ||
    width * height > PERSONA_IMAGE_MAX_SOURCE_PIXELS
  ) {
    throw new PersonaImageError('too-large');
  }
  const maxSize = kind === 'avatar' ? PERSONA_AVATAR_UPLOAD_SIZE : PERSONA_TAG_UPLOAD_SIZE;
  const maxBytes = kind === 'avatar' ? PERSONA_AVATAR_MAX_BYTES : PERSONA_TAG_IMAGE_MAX_BYTES;
  const dataUrl = encodedCanvas(drawSquareCanvas(image, width, height, maxSize), maxBytes);
  const thumbSize =
    kind === 'avatar' ? PERSONA_AVATAR_THUMB_SIZE : PERSONA_TAG_THUMB_SIZE;
  const thumbMaxBytes =
    kind === 'avatar' ? PERSONA_AVATAR_THUMB_MAX_BYTES : PERSONA_TAG_THUMB_MAX_BYTES;
  const thumbDataUrl = encodedCanvas(
    drawSquareCanvas(image, width, height, thumbSize),
    thumbMaxBytes
  );
  return { dataUrl, thumbDataUrl };
}

export async function encodePersonaUploadFile(
  file: File,
  kind: PersonaMediaKind
): Promise<string> {
  return (await encodePersonaUploadAssets(file, kind)).dataUrl;
}

export async function resolvePortablePersonaMedia(input: {
  avatar: PersonaAvatar | null;
  tags: PersonaTag[];
}): Promise<ContractPersonaMedia> {
  const readDataUrl = async (assetId: string): Promise<string> => {
    const result = await window.electronAPI.readPersonaMedia({ assetId });
    if (!result.ok || !safePersonaDataUrl(result.dataUrl)) {
      throw new PersonaImageError('decode');
    }
    return result.dataUrl;
  };
  let avatar: ContractPersonaMedia['avatar'] = null;
  if (input.avatar) {
    if (input.avatar.dataUrl && safePersonaDataUrl(input.avatar.dataUrl)) {
      avatar = { data_url: input.avatar.dataUrl };
    } else if (isPersonaAssetId(input.avatar.assetId)) {
      avatar = { data_url: await readDataUrl(input.avatar.assetId) };
    }
  }
  const tags: ContractPersonaMedia['tags'] = [];
  for (const tag of input.tags) {
    let imageUrl = tag.imageUrl && safePersonaDataUrl(tag.imageUrl) ? tag.imageUrl : undefined;
    if (!imageUrl && isPersonaAssetId(tag.assetId)) {
      imageUrl = await readDataUrl(tag.assetId);
    }
    tags.push({
      label: tag.label,
      ...(tag.icon ? { icon: tag.icon } : {}),
      ...(imageUrl ? { image_url: imageUrl } : {}),
    });
  }
  return { avatar, tags };
}

export async function deleteUnreferencedPersonaMedia(assetId: string): Promise<void> {
  if (!isPersonaAssetId(assetId) || typeof window === 'undefined') {
    return;
  }
  try {
    await window.electronAPI?.deletePersonaMedia?.({ assetId });
  } catch {
    // Best-effort cleanup; referenced assets reject and unreferenced ones are
    // also reclaimed on save/create and at boot.
  }
}

export async function uploadPersonaPickerFile(
  file: File,
  context: PersonaUploadContext,
  deps: PersonaUploadDeps = {}
): Promise<PersonaMediaAsset> {
  if (context.size > PERSONA_MEDIA_UPLOAD_MAX_BYTES || file.size > PERSONA_MEDIA_UPLOAD_MAX_BYTES) {
    throw new PersonaImageError('too-large');
  }
  if (!isPersonaImageType(file.type)) {
    throw new PersonaImageError('unsupported');
  }
  context.onProgress(null);
  const encode = deps.encode ?? encodePersonaUploadAssets;
  const encoded = await encode(file, context.kind);
  const rawDataUrl = typeof encoded === 'string' ? encoded : encoded.dataUrl;
  const dataUrl = safePersonaDataUrl(rawDataUrl);
  if (!dataUrl) {
    throw new PersonaImageError('decode');
  }
  if (dataUrlByteLength(dataUrl) > PERSONA_MEDIA_UPLOAD_MAX_BYTES) {
    throw new PersonaImageError('too-large');
  }
  let thumbDataUrl: string | undefined;
  if (typeof encoded !== 'string' && encoded.thumbDataUrl !== undefined) {
    const safeThumb = safePersonaDataUrl(encoded.thumbDataUrl);
    if (!safeThumb) {
      throw new PersonaImageError('decode');
    }
    thumbDataUrl = safeThumb;
  }
  context.onProgress(45);
  const upload =
    deps.upload ??
    ((input: { kind: PersonaMediaKind; dataUrl: string; thumbDataUrl?: string }) =>
      window.electronAPI.uploadPersonaMedia(input));
  let result: PersonaMediaUploadResult;
  try {
    result = await upload({
      kind: context.kind,
      dataUrl,
      ...(thumbDataUrl !== undefined ? { thumbDataUrl } : {}),
    });
  } catch {
    throw new PersonaImageError('upload');
  }
  if (!result.ok) {
    // Upload unavailable/disabled/rejected: the picker falls back to the
    // local data-URL encode path when `fallbackToEncode` is enabled.
    throw new PersonaImageError('upload');
  }
  const assetId = result.asset.assetId;
  if (!isPersonaAssetId(assetId)) {
    throw new PersonaImageError('upload');
  }
  context.onProgress(100);
  return {
    asset_id: assetId,
    url: personaMediaUrl(assetId),
    thumb_url: personaMediaUrl(assetId, true),
  };
}

export function createPersonaUploadHandler(deps: PersonaUploadDeps = {}) {
  return (file: File, context: PersonaUploadContext): Promise<PersonaMediaAsset> =>
    uploadPersonaPickerFile(file, context, deps);
}

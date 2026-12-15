import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  personaMediaFromContract,
  personaMediaToContract,
} from '@shared/personas';
import { makePng, toDataUrl } from './helpers/image-fixtures';

describe('persona media contract mapping (plan 248)', () => {
  it('round-trips a real contract-shaped fixture between camelCase IPC and snake_case pack shapes', () => {
    const avatar = toDataUrl('png', makePng());
    const logo = toDataUrl('png', makePng());
    const fixture = {
      avatar: { data_url: avatar },
      tags: [
        { label: 'Work', icon: '💼', image_url: logo },
        { label: 'Personal' },
      ],
    };

    const ipc = personaMediaFromContract(fixture);
    expect(ipc).toEqual({
      avatar: { dataUrl: avatar },
      tags: [
        { label: 'Work', icon: '💼', imageUrl: logo },
        { label: 'Personal' },
      ],
    });
    expect(personaMediaToContract(ipc)).toEqual(fixture);
    expect(personaMediaFromContract({ avatar: null, tags: [] })).toEqual({ avatar: null, tags: [] });
  });

  it('uses the vendored contract schema field names (data_url / image_url)', () => {
    const schema = JSON.parse(
      readFileSync(path.resolve(__dirname, '../contracts/personas/persona.schema.json'), 'utf8')
    ) as {
      $defs: {
        persona: {
          properties: {
            avatar: { properties: Record<string, unknown> };
            tags: { items: { properties: Record<string, unknown> } };
          };
        };
      };
    };
    expect(Object.keys(schema.$defs.persona.properties.avatar.properties)).toEqual(
      expect.arrayContaining(['data_url', 'asset_id', 'url'])
    );
    expect(Object.keys(schema.$defs.persona.properties.tags.items.properties)).toEqual(
      expect.arrayContaining(['image_url', 'asset_id', 'url'])
    );

    const mapped = personaMediaToContract({
      avatar: { dataUrl: 'data:image/png;base64,AAAA' },
      tags: [{ label: 'Tag', imageUrl: 'data:image/png;base64,AAAA' }],
    });
    expect(mapped).toEqual({
      avatar: { data_url: 'data:image/png;base64,AAAA' },
      tags: [{ label: 'Tag', image_url: 'data:image/png;base64,AAAA' }],
    });
  });

  it('maps asset_id + optional same-origin url refs without inventing data URLs', () => {
    const assetId = 'a'.repeat(64);
    const fixture = {
      avatar: {
        asset_id: assetId,
        url: `/api/v1/personas/media/${assetId}/thumb`,
      },
      tags: [{ label: 'Work', asset_id: assetId, url: `/api/v1/personas/media/${assetId}` }],
    };
    const ipc = personaMediaFromContract(fixture);
    expect(ipc).toEqual({
      avatar: {
        assetId,
        url: `/api/v1/personas/media/${assetId}/thumb`,
      },
      tags: [
        {
          label: 'Work',
          assetId,
          url: `/api/v1/personas/media/${assetId}`,
        },
      ],
    });
    expect(personaMediaToContract(ipc)).toEqual(fixture);
    expect(personaMediaToContract({ avatar: { assetId }, tags: [] })).toEqual({
      avatar: { asset_id: assetId },
      tags: [],
    });
  });
});

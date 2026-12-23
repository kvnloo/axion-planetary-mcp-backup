import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { STACClient } from '../src/aws/stac/client';
import { get } from '../src/mcp/registry';
import { registerLayer } from '../src/mcp/tools-aws/axion_map';
import '../src/mcp/tools-aws/axion_classification';
import '../src/mcp/tools-aws/axion_data';
import '../src/mcp/tools-aws/axion_export';
import '../src/mcp/tools-aws/axion_process';

// axion_export reads this at import; mock the module export so .env.local cannot override it.
vi.mock('../src/utils/aws-config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/utils/aws-config')>();
  return { ...actual, S3_EXPORTS_BUCKET: 'test-bucket' };
});

const dates = { startDate: '2024-06-01', endDate: '2024-06-30' };

// Every operation that reads bbox, with the other params it needs to reach it.
const operations: [string, Record<string, unknown>][] = [
  ['axion_data', { operation: 'search' }],
  ['axion_data', { operation: 'filter', collectionId: 'sentinel-2-l2a' }],
  ['axion_process', { operation: 'composite' }],
  ['axion_process', { operation: 'fcc' }],
  ['axion_process', { operation: 'ndvi' }],
  ['axion_process', { operation: 'indices', indexType: 'ndvi' }],
  ['axion_process', { operation: 'model', modelType: 'flood' }],
  ['axion_process', { operation: 'stats' }],
  ['axion_process', { operation: 'mosaic' }],
  [
    'axion_process',
    {
      operation: 'change_detect',
      beforeStartDate: '2023-06-01',
      beforeEndDate: '2023-06-30',
      afterStartDate: '2024-06-01',
      afterEndDate: '2024-06-30',
    },
  ],
  ['axion_process', { operation: 'terrain' }],
  ['axion_process', { operation: 'mask_clouds' }],
  ['axion_process', { operation: 'resample' }],
  ['axion_classification', { operation: 'threshold' }],
  ['axion_classification', { operation: 'landcover' }],
  ['axion_export', { operation: 'thumbnail' }],
  ['axion_export', { operation: 'tiles' }],
  ['axion_export', { operation: 'export' }],
  ['axion_export', { operation: 'download' }],
  ['axion_export', { operation: 'analysis', analysisType: 'ndvi' }],
  ['axion_export', { operation: 'timeseries', ...dates }],
  ['axion_export', { operation: 'statistics' }],
  ['axion_map', { operation: 'view', region: 'San Francisco' }],
];

const call = (tool: string, params: Record<string, unknown>) =>
  get(tool).handler(params);

describe('tool handlers and bbox', () => {
  let searchItems: MockInstance<STACClient['searchItems']>;

  beforeEach(() => {
    searchItems = vi
      .spyOn(STACClient.prototype, 'searchItems')
      .mockResolvedValue([]);
    vi.spyOn(STACClient.prototype, 'getCollection').mockResolvedValue({
      id: 'sentinel-2-l2a',
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.each(operations)('%s %o', (tool, params) => {
    it.each([
      ['six values', '1,2,3,4,5,6'],
      ['trailing garbage', '1,2,3,4 x'],
      ['not a bbox', 'bad'],
      ['only whitespace', '   '],
      ['a six-element array', [1, 2, 3, 4, 5, 6]],
    ])('returns an error for %s without searching', async (_name, bbox) => {
      const result = await call(tool, { ...params, bbox });

      expect(result).toEqual({
        success: false,
        operation: params.operation,
        error: expect.stringContaining('"west,south,east,north"'),
      });
      expect(searchItems).not.toHaveBeenCalled();
    });

    it('searches with a valid bbox', async () => {
      await call(tool, { ...params, bbox: '1,2,3,4' });

      expect(searchItems).toHaveBeenCalledWith(
        expect.objectContaining({ bbox: [1, 2, 3, 4] }),
      );
    });
  });

  it('axion_map add returns an error instead of using the layer bbox', async () => {
    const layerId = registerLayer({
      name: 'layer',
      type: 'custom',
      tileUrl: 'https://example.com/{z}/{x}/{y}.png',
      metadata: { source: 'test', bbox: [1, 2, 3, 4] },
    });

    expect(
      await call('axion_map', {
        operation: 'add',
        layerId,
        bbox: '1,2,3,4,5,6',
      }),
    ).toMatchObject({
      success: false,
      error: expect.stringContaining('"west,south,east,north"'),
    });
  });

  it.each([
    ['omitted', undefined],
    ['empty', ''],
    ['empty array', []],
  ])('still searches without a bbox when it is %s', async (_name, bbox) => {
    const result = await call('axion_data', { operation: 'search', bbox });

    expect(result).toMatchObject({
      success: true,
      ...(Array.isArray(bbox) ? {} : { searchParams: { bbox: 'global' } }),
    });
    for (const [tool, operation] of [
      ['axion_process', 'composite'],
      ['axion_classification', 'threshold'],
      ['axion_export', 'export'],
    ]) {
      await call(tool, { operation, bbox });
    }

    expect(searchItems).toHaveBeenCalledTimes(4);
    for (const [params] of searchItems.mock.calls) {
      expect(params).toHaveProperty('bbox', undefined);
    }
  });
});

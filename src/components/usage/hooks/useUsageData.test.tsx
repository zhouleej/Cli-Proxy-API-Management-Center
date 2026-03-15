import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUsageData } from './useUsageData';

const mocks = vi.hoisted(() => ({
  loadUsageStatsMock: vi.fn(async () => undefined),
  showNotificationMock: vi.fn(),
  getModelPricesMock: vi.fn(async () => ({ 'model-prices': {} })),
  setRemoteModelPricesMock: vi.fn(async () => undefined),
  loadModelPricesMock: vi.fn(() => ({})),
  saveModelPricesMock: vi.fn()
}));

vi.mock('@/stores', () => ({
  USAGE_STATS_STALE_TIME_MS: 240_000,
  useNotificationStore: () => ({ showNotification: mocks.showNotificationMock }),
  useUsageStatsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      usage: null,
      loading: false,
      error: null,
      lastRefreshedAt: null,
      loadUsageStats: mocks.loadUsageStatsMock
    })
}));

vi.mock('@/services/api/usage', () => ({
  usageApi: {
    getUsage: vi.fn(),
    exportUsage: vi.fn(),
    importUsage: vi.fn(),
    getModelPrices: mocks.getModelPricesMock,
    setModelPrices: mocks.setRemoteModelPricesMock
  }
}));

vi.mock('@/utils/usage', async () => {
  const actual = await vi.importActual<typeof import('@/utils/usage')>('@/utils/usage');
  return {
    ...actual,
    loadModelPrices: mocks.loadModelPricesMock,
    saveModelPrices: mocks.saveModelPricesMock
  };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}));

describe('useUsageData shared pricing sync (RED)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadModelPricesMock.mockReturnValue({});
    mocks.getModelPricesMock.mockResolvedValue({ 'model-prices': {} });
  });

  it('loads model prices from server as primary source', async () => {
    const localPrices = {
      'gpt-4-local': { prompt: 1, completion: 1, cache: 1 }
    };
    const remotePrices = {
      'gpt-5': { prompt: 1.25, completion: 10, cache: 0.5 }
    };

    mocks.loadModelPricesMock.mockReturnValue(localPrices);
    mocks.getModelPricesMock.mockResolvedValue({ 'model-prices': remotePrices });

    const { result } = renderHook(() => useUsageData());

    await waitFor(() => {
      expect(mocks.getModelPricesMock).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(result.current.modelPrices).toEqual(remotePrices);
    });
  });

  it('persists updated model prices to server when saving', async () => {
    const nextPrices = {
      'gpt-5': { prompt: 1.35, completion: 11, cache: 0.6 }
    };

    const { result } = renderHook(() => useUsageData());

    act(() => {
      result.current.setModelPrices(nextPrices);
    });

    await waitFor(() => {
      expect(mocks.setRemoteModelPricesMock).toHaveBeenCalledWith(nextPrices);
    });

    expect(mocks.showNotificationMock).not.toHaveBeenCalledWith(expect.stringContaining('error'), 'error');
  });

  it('imports local prices to server when remote prices are empty', async () => {
    const localPrices = {
      'gpt-5': { prompt: 1.11, completion: 9.99, cache: 0.33 }
    };

    mocks.loadModelPricesMock.mockReturnValue(localPrices);
    mocks.getModelPricesMock.mockResolvedValue({ 'model-prices': {} });

    const { result } = renderHook(() => useUsageData());

    await waitFor(() => {
      expect(mocks.setRemoteModelPricesMock).toHaveBeenCalledWith(localPrices);
    });

    expect(result.current.modelPrices).toEqual(localPrices);
  });

  it('falls back to local prices when remote fetch fails', async () => {
    const localPrices = {
      'gpt-4-local': { prompt: 2, completion: 3, cache: 1 }
    };

    mocks.loadModelPricesMock.mockReturnValue(localPrices);
    mocks.getModelPricesMock.mockRejectedValue(new Error('network')); 

    const { result } = renderHook(() => useUsageData());

    await waitFor(() => {
      expect(result.current.modelPrices).toEqual(localPrices);
    });
  });
});

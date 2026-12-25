import type { ConnectionStatus, LLMProviderConfig, LLMProviderType, ModelInfo, ProviderMeta } from '@folio-mapper/core';
import { KeySourceBadge } from './KeySourceBadge';

export type KeySaveStatus = { pending?: boolean; error?: string };

interface ProviderCardProps {
  keySaveStatus?: KeySaveStatus;
  meta: ProviderMeta;
  config: LLMProviderConfig;
  isActive: boolean;
  models: ModelInfo[];
  isLoadingModels: boolean;
  isTesting: boolean;
  isDesktop?: boolean;
  testMessage?: string;
  probeResults?: Record<string, { available: boolean; reason?: string | null }>;
  isProbing?: boolean;
  onSelect: (provider: LLMProviderType) => void;
  onUpdateConfig: (provider: LLMProviderType, updates: Partial<LLMProviderConfig>) => void;
  onTest: (provider: LLMProviderType) => void;
  onRefreshModels: (provider: LLMProviderType) => void;
  onSaveToKeychain?: (provider: LLMProviderType) => void;
  onRememberKey?: (provider: LLMProviderType, remember: boolean) => void;
  onClearSavedKey?: (provider: LLMProviderType) => void;
  prices?: Record<string, number>;
}

function maskKey(key: string): string {
  if (!key || key.length < 8) return key ? '••••••••' : '';
  return key.slice(0, 3) + '••••' + key.slice(-4);
}

function statusIndicator(status: ConnectionStatus) {
  switch (status) {
    case 'valid':
      return <span className="text-green-600 text-sm font-medium">&#10003; Valid</span>;
    case 'invalid':
      return <span className="text-red-600 text-sm font-medium">&#10007; Invalid</span>;
    default:
      return null;
  }
}

function formatCost(cost: number): string {
  if (cost >= 0.01) return `~$${cost.toFixed(3)}`;
  return `~$${cost.toFixed(4)}`;
}

export function ProviderCard({
  meta,
  config,
  isActive,
  models,
  isLoadingModels,
  isTesting,
  isDesktop,
  keySaveStatus,
  testMessage,
  probeResults,
  isProbing,
  onSelect,
  onUpdateConfig,
  onTest,
  onRefreshModels,
  onSaveToKeychain,
  onRememberKey,
  onClearSavedKey,
  prices,
}: ProviderCardProps) {
  const showKeyInput = meta.requiresApiKey;
  const showUrlInput = meta.isLocal || meta.type === 'custom';
  const isLocal = meta.isLocal;
  const keySource = config.keySource ?? 'none';
  const isEnvKey = keySource === 'env';
  const hasSavedKey = keySource === 'keychain' || keySource === 'saved';

  const costLabel = (() => {
    if (!config.model) return null;
    if (isLocal) return 'Free (local)';
    if (!prices || Object.keys(prices).length === 0) return null;
    const cost = prices[config.model];
    if (cost == null) return null;
    return `Est. cost: ${formatCost(cost)} per pipeline node`;
  })();

  return (
    <div
      className={`rounded-lg border p-3 transition-colors ${
        isActive ? 'border-blue-300 bg-blue-50/50' : 'border-gray-200 bg-white'
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Radio button */}
        <label className="mt-0.5 flex cursor-pointer items-center">
          <input
            type="radio"
            name="llm-provider"
            checked={isActive}
            onChange={() => onSelect(meta.type)}
            className="h-4 w-4 text-blue-600"
            aria-label={meta.displayName}
          />
        </label>

        <div className="min-w-0 flex-1">
          {/* Provider name + badge + test button + status */}
          <div className="flex items-center gap-2">
            <span className="font-medium text-gray-900">{meta.displayName}</span>
            <KeySourceBadge source={keySource} saveUnconfirmed={!!keySaveStatus?.error} />
            <button
              onClick={() => onTest(meta.type)}
              disabled={isTesting || (meta.requiresApiKey && !config.apiKey && !isEnvKey)}
              className="rounded bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isTesting ? 'Testing...' : 'Test'}
            </button>
            {statusIndicator(config.connectionStatus)}
          </div>

          {/* Reason for a failed test — categorized, safe message from the backend */}
          {config.connectionStatus === 'invalid' && testMessage && (
            <p className="mt-1 text-xs text-red-600">{testMessage}</p>
          )}

          {keySaveStatus?.error && (
            <p role="alert" className="mt-2 text-xs text-red-600">{keySaveStatus.error}</p>
          )}
          {keySaveStatus?.pending && (
            <p role="status" className="mt-2 text-xs text-gray-500">Saving encrypted key…</p>
          )}

          {/* API key input */}
          {showKeyInput && (
            <div className="mt-2">
              {isEnvKey ? (
                <div className="flex items-center gap-2">
                  <label className="w-10 shrink-0 text-xs text-gray-500">Key:</label>
                  <span className="flex-1 text-sm text-green-700">Provided via server environment</span>
                  <button
                    onClick={() => {
                      onUpdateConfig(meta.type, { keySource: 'manual' as const });
                    }}
                    className="text-xs text-gray-400 hover:text-gray-600"
                  >
                    Override
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <label className="w-10 shrink-0 text-xs text-gray-500">Key:</label>
                    <input
                      type="password"
                      value={config.apiKey || ''}
                      onChange={(e) =>
                        onUpdateConfig(meta.type, {
                          apiKey: e.target.value,
                          connectionStatus: 'untested',
                          keySource: e.target.value ? 'manual' : 'none',
                          ...(!isDesktop && { rememberKey: true }),
                        })
                      }
                      placeholder={`Enter ${meta.displayName} API key`}
                      aria-label={`${meta.displayName} API key`}
                      className="flex-1 rounded border border-gray-300 px-2 py-1 text-sm focus:border-blue-400 focus:outline-none"
                    />
                    {config.apiKey && (
                      <span className="shrink-0 text-xs text-gray-400">{maskKey(config.apiKey)}</span>
                    )}
                  </div>
                  {/* Key persistence actions */}
                  {config.apiKey && (
                    <div className="mt-1.5 ml-12">
                      {/* Prominent save prompt — shown when key is verified but not saved */}
                      {!hasSavedKey && config.connectionStatus === 'valid' && keySource === 'manual' && (
                        <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
                          <svg className="h-4 w-4 shrink-0 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                          </svg>
                          <span className="flex-1 text-xs font-medium text-amber-800">
                            Key verified — save it so you don&apos;t have to re-enter it?
                          </span>
                          {isDesktop && onSaveToKeychain ? (
                            <button
                              onClick={() => onSaveToKeychain(meta.type)}
                              className="shrink-0 rounded bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700"
                            >
                              Save to keychain
                            </button>
                          ) : onRememberKey ? (
                            <button
                              onClick={() => onRememberKey(meta.type, true)}
                              disabled={keySaveStatus?.pending}
                              className="shrink-0 rounded bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700"
                            >
                              Save (encrypted)
                            </button>
                          ) : null}
                        </div>
                      )}
                      {/* Quiet keychain save (desktop only). Web keys auto-persist on a successful test. */}
                      {!hasSavedKey && config.connectionStatus !== 'valid' && isDesktop && onSaveToKeychain && (
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => onSaveToKeychain(meta.type)}
                            className="text-xs text-blue-500 hover:text-blue-700"
                          >
                            Save to keychain
                          </button>
                        </div>
                      )}
                      {/* Already saved — show status + forget option */}
                      {hasSavedKey && onClearSavedKey && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-green-600">
                            <svg className="mr-0.5 inline h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                            Key saved
                          </span>
                          <button
                            onClick={() => onClearSavedKey(meta.type)}
                            className="text-xs text-gray-400 hover:text-red-500"
                          >
                            Forget
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Base URL input (local / custom) */}
          {showUrlInput && (
            <div className="mt-2 flex items-center gap-2">
              <label className="w-10 shrink-0 text-xs text-gray-500">URL:</label>
              <input
                type="text"
                value={config.baseUrl || ''}
                onChange={(e) =>
                  onUpdateConfig(meta.type, {
                    baseUrl: e.target.value,
                    connectionStatus: 'untested',
                  })
                }
                placeholder={meta.defaultBaseUrl}
                aria-label={`${meta.displayName} URL`}
                className="flex-1 rounded border border-gray-300 px-2 py-1 text-sm focus:border-blue-400 focus:outline-none"
              />
            </div>
          )}

          {/* Model dropdown */}
          <div className="mt-2 flex items-center gap-2">
            <label className="w-10 shrink-0 text-xs text-gray-500">Model:</label>
            <select
              value={config.model || ''}
              onChange={(e) => onUpdateConfig(meta.type, { model: e.target.value })}
              aria-label={`${meta.displayName} model`}
              className="flex-1 rounded border border-gray-300 px-2 py-1 text-sm focus:border-blue-400 focus:outline-none"
            >
              {config.model && models.length === 0 && (
                <option value={config.model}>{config.model}</option>
              )}
              {!config.model && <option value="">Select a model...</option>}
              {models.map((m) => {
                const probe = probeResults?.[m.id];
                const mark = probe ? (probe.available ? ' ✓' : ' ✗') : '';
                return (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.context_window ? ` (${Math.round(m.context_window / 1000)}K)` : ''}
                    {mark}
                  </option>
                );
              })}
            </select>
            <button
              onClick={() => onRefreshModels(meta.type)}
              disabled={isLoadingModels}
              className="rounded bg-gray-100 px-2 py-1 text-xs text-gray-600 hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-50"
              title="Refresh models"
              aria-label={`Refresh ${meta.displayName} models`}
            >
              {isLoadingModels ? '...' : '↻'}
            </button>
          </div>

          {/* Which models work with this key — shown after a model-specific test failure */}
          {isProbing && (
            <div className="mt-1 ml-12 flex items-center gap-1.5 text-xs text-gray-500">
              <svg className="h-3 w-3 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Checking which models work with your key…
            </div>
          )}
          {!isProbing && probeResults && (() => {
            const available = models.filter((m) => probeResults[m.id]?.available);
            const currentUnavailable =
              !!config.model && probeResults[config.model] && !probeResults[config.model].available;
            if (available.length === 0) {
              return (
                <div className="mt-1 ml-12 text-xs text-amber-600">
                  None of the listed models worked with this key.
                </div>
              );
            }
            return (
              <div className="mt-1 ml-12 text-xs text-green-700">
                <span className="font-medium">&#10003; Works with your key:</span>{' '}
                {available.map((m) => m.name).join(', ')}
                {currentUnavailable && (
                  <button
                    onClick={() =>
                      onUpdateConfig(meta.type, { model: available[0].id, connectionStatus: 'untested' })
                    }
                    className="ml-2 font-medium text-blue-600 hover:underline"
                  >
                    Use {available[0].name}
                  </button>
                )}
              </div>
            );
          })()}

          {/* Per-model cost estimate */}
          {costLabel && (
            <div className="mt-1 ml-12 text-xs text-gray-400">
              {costLabel}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

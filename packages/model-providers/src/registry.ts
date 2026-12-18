import type { ModelRegistryEntry, ProviderId } from '@nexus/shared-types';

export const MODEL_REGISTRY: ModelRegistryEntry[] = [
  {
    id: 'nexus-coder-v1',
    provider: 'nexus-builtin',
    displayName: 'NEXUS Built-in Workspace Assistant',
    description:
      'Local deterministic project-aware tool runner (no external API key required). Executes real file reads, searches, patches, git, and tests.',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: false,
      structuredOutput: true,
      contextWindow: 128000,
      maxOutputTokens: 8192,
    },
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    requiresApiKey: false,
  },
  {
    id: 'gpt-4.1',
    provider: 'openai',
    displayName: 'GPT-4.1',
    description: 'OpenAI flagship coding and agentic reasoning model.',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      contextWindow: 1000000,
      maxOutputTokens: 32768,
    },
    inputCostPer1M: 2.0,
    outputCostPer1M: 8.0,
    requiresApiKey: true,
  },
  {
    id: 'gpt-4o',
    provider: 'openai',
    displayName: 'GPT-4o',
    description: 'OpenAI multimodal model with fast streaming and tool calling.',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      contextWindow: 128000,
      maxOutputTokens: 16384,
    },
    inputCostPer1M: 2.5,
    outputCostPer1M: 10.0,
    requiresApiKey: true,
  },
  {
    id: 'claude-3-7-sonnet-20250219',
    provider: 'anthropic',
    displayName: 'Claude 3.7 Sonnet',
    description: 'Anthropic hybrid reasoning coding model with deep architecture awareness.',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      contextWindow: 200000,
      maxOutputTokens: 64000,
    },
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
    requiresApiKey: true,
  },
  {
    id: 'claude-3-5-haiku-20241022',
    provider: 'anthropic',
    displayName: 'Claude 3.5 Haiku',
    description: 'Fast, low-latency Anthropic model for quick edits and code review.',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: false,
      structuredOutput: true,
      contextWindow: 200000,
      maxOutputTokens: 8192,
    },
    inputCostPer1M: 0.8,
    outputCostPer1M: 4.0,
    requiresApiKey: true,
  },
  {
    id: 'gemini-2.5-pro',
    provider: 'gemini',
    displayName: 'Gemini 2.5 Pro',
    description: 'Google Gemini flagship model with large repository context.',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      contextWindow: 1000000,
      maxOutputTokens: 65536,
    },
    inputCostPer1M: 1.25,
    outputCostPer1M: 10.0,
    requiresApiKey: true,
  },
  {
    id: 'gemini-2.5-flash',
    provider: 'gemini',
    displayName: 'Gemini 2.5 Flash',
    description: 'High-speed Google Gemini model for interactive coding.',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      contextWindow: 1000000,
      maxOutputTokens: 65536,
    },
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    requiresApiKey: true,
  },
  {
    id: 'anthropic/claude-3.7-sonnet',
    provider: 'openrouter',
    displayName: 'Claude 3.7 Sonnet (OpenRouter)',
    description: 'Anthropic Claude 3.7 Sonnet routed via OpenRouter.',
    capabilities: {
      streaming: true,
      toolCalling: true,
      vision: true,
      structuredOutput: true,
      contextWindow: 200000,
      maxOutputTokens: 16384,
    },
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
    requiresApiKey: true,
  },
  {
    id: 'deepseek/deepseek-r1',
    provider: 'openrouter',
    displayName: 'DeepSeek R1 (OpenRouter)',
    description: 'Reasoning model via OpenRouter.',
    capabilities: {
      streaming: true,
      toolCalling: false,
      vision: false,
      structuredOutput: false,
      contextWindow: 128000,
      maxOutputTokens: 16384,
    },
    inputCostPer1M: 0.55,
    outputCostPer1M: 2.19,
    requiresApiKey: true,
  },
];

export function getModelSpec(modelId: string, provider?: ProviderId): ModelRegistryEntry | undefined {
  return MODEL_REGISTRY.find(
    (m) => m.id === modelId && (!provider || m.provider === provider),
  );
}

export function estimateCostUsd(modelId: string, inputTokens: number, outputTokens: number): number {
  const spec = getModelSpec(modelId);
  if (!spec) return 0;
  return (
    (inputTokens / 1_000_000) * spec.inputCostPer1M +
    (outputTokens / 1_000_000) * spec.outputCostPer1M
  );
}

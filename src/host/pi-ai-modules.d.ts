/**
 * Ambient declarations for the two pi-ai modules this plugin imports.
 *
 * Both live inside the Host's own module graph (`@deepseek-ai/dsh-llm-pi-ai`
 * ships no `types` and `@earendil-works/pi-ai` ships types this package does not
 * depend on), and neither is a published dependency of this package: they are
 * resolved at runtime by the cordis Loader from the Host's installation. So the
 * surface is declared here rather than pulled in as a devDependency, which keeps
 * `npm pack` honest about what the plugin actually needs and keeps a version skew
 * between this file and the Host a compile-time signal instead of a runtime
 * crash.
 *
 * The declarations cover exactly what this plugin calls. Widening them without a
 * call site would be inventing an API.
 */

declare module '@deepseek-ai/dsh-llm-pi-ai' {
  /** The config `PiAiAdapter` reads. Only the fields this plugin sets. */
  export interface PiAiAdapterConfig {
    /** The live profile map, read by reference to detect staleness. */
    profiles(): Map<string, Record<string, unknown>>
    /** Resolve one route's API key for a request. */
    resolveApiKey(provider: string, profile: Record<string, unknown>): Promise<string | undefined>
    /** pi-ai's credential/auth plumbing. */
    auth: unknown
    /** The attachment service, or a resolver returning undefined. */
    resolveAttachments?: () => unknown
    /** Resolve image access for an offloaded image. */
    resolveImageAccess?: (...args: unknown[]) => unknown
    /** Called when a replayed message loses provider-specific state. */
    onReplayDegrade?: (event: { provider: string; model: string; reason: string }) => void
  }

  /** The adapter that serves pi-ai provider routes. */
  export class PiAiAdapter {
    constructor(config: PiAiAdapterConfig)
  }
}

declare module '@earendil-works/pi-ai' {
  /** Assemble a single-protocol provider from models and an `api`. */
  export function createProvider(input: {
    id: string
    name: string
    baseUrl?: string
    auth: unknown
    models: Record<string, unknown>[]
    api: unknown
  }): unknown
}

declare module '@earendil-works/pi-ai/api/openai-completions.lazy' {
  /** The lazily-loaded OpenAI-completions protocol implementation. */
  export function openAICompletionsApi(): unknown
}

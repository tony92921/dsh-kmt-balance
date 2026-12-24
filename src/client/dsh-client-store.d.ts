/**
 * Minimal store contracts used by the slot typings. The packaged DSH install
 * provides `@deepseek-ai/dsh-client-store` at runtime in the browser module
 * table, but does not ship it as a build-time dependency of this plugin.
 */

declare module '@deepseek-ai/dsh-client-store' {
  export interface ObservableSnapshot<T> {
    getSnapshot(): T
    subscribe(listener: () => void): () => void
  }

  export type SnapshotSelectorHook<Snapshot> = {
    (): Snapshot
    <Selected>(
      selector: (snapshot: Snapshot) => Selected,
      equal?: (left: Selected, right: Selected) => boolean,
    ): Selected
  }
}

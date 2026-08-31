const loaded = await import(
  // @ts-expect-error public p0 graph does not include host adapter sources
  "./host/tauri/adapter.js"
) as {
  createTauriHost: () => unknown;
};

export const createTauriHost: () => unknown = loaded.createTauriHost;

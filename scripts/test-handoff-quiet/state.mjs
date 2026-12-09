// Shared in-memory world for the fakes.
export const W = globalThis.__W ??= { blobs: new Map(), mc: [], sms: [], ai: [], afters: [] };

// Push notifications are disabled in offline mode. Keep stubs so any screen
// that still imports from this module compiles without touching the network.

export const registerForPush = async (_userId: string): Promise<null> => null;
export const unregisterForPush = async (): Promise<void> => {};

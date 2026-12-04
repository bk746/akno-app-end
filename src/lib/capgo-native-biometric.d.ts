declare module "@capgo/capacitor-native-biometric" {
  export const NativeBiometric: {
    verifyIdentity(options: Record<string, unknown>): Promise<void>
    isAvailable(options: { useFallback: boolean }): Promise<{ isAvailable: boolean }>
  }
}
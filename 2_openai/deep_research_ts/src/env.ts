export const loadEnvFile = (): void => {
  try {
    process.loadEnvFile()
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : undefined
    if (code === "ENOENT") return
    throw error
  }
}

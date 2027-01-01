// Side-effect import: loads <repo>/.env for local runs. Real environment variables win.
// Skipped in production, where secrets come from the platform.
if (process.env.NODE_ENV !== 'production') {
  try {
    process.loadEnvFile(new URL('../../../../.env', import.meta.url));
  } catch {
    // no .env: values may come from the environment
  }
}

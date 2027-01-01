// Fail fast at startup in production if a secret or safety switch is missing or unsafe.
// Values are never echoed, only the variable names.
export function assertProductionConfig(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const problems: string[] = [];
  if (!env.DATABASE_URL) problems.push('DATABASE_URL is not set');
  if ((env.INTERNAL_API_TOKEN ?? '').length < 32)
    problems.push('INTERNAL_API_TOKEN must be set (at least 32 characters)');
  if (env.API_AUTH === 'off') problems.push('API_AUTH=off is not allowed');
  if (env.CALCULATION_RECORDS === 'off')
    problems.push('CALCULATION_RECORDS=off is not allowed');
  for (const name of ['DEV_API_KEY', 'DEV_INTERNAL_TOKEN'])
    if (env[name]) problems.push(`${name} is a development-only setting`);
  if (problems.length)
    throw new Error(
      `Unsafe production configuration:\n- ${problems.join('\n- ')}`,
    );
}

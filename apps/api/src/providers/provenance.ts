// Provider results carry provider and provider version, never an internal release reference.
export const providerProvenance = (providerKey: string, version: string) => ({
  provider: providerKey,
  provider_version: version,
});

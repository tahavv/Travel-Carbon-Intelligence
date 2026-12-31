# Source manifests

One YAML file per source document, validated against `manifest.schema.json` by
`pnpm lint:registry`. Original files are stored in object storage and referenced by `object_key`;
they are committed to git only if their license and repository visibility permit it.

# Flight methodology decisions (closed 2026-12-31)

User delegated these to the maintainers. Releases are set to `review`; `approved` still needs the user's explicit approval.

1. **DEFRA haul assignment** - both ends in {GBR, GGY, IMN, JEY} = domestic; one end = haul of the other end; neither = international. Confirmed by the DEFRA methodology paper pp. 93-94.
2. **Unpublished cabin class for a haul** - reject (`UNSUPPORTED_INPUT`). The source defines no fallback except "unknown class -> average"; methodology paper p. 97 says no finer breakdown is provided.
3. **ADEME seat band** - optional `seat_band` field on flight legs; the ADEME calculator rejects requests without it (`INVALID_INPUT`).
4. **ADEME band edges** - half-open `[min, max)`: exactly 1000 km belongs to 1000-2000. Maintainer convention, recorded in the release and in the audit trace.
5. **Country codes** - alpha-2 to alpha-3 pairs from `country-codes` used as an internal lookup only (ISO permits free use of the codes), file not redistributed, manifest `restricted`. Override `XK` -> `XKX` (DEFRA row "Kosovo"). Unmapped or absent countries are rejected.

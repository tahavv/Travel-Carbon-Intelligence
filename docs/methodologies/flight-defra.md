# UK DESNZ/DEFRA GHG Conversion Factors - Business travel, air (`defra`)

<!-- GENERATED from registry/ by `pnpm docs:methodologies`. Do not edit. -->

## Release 2026 (approved)

- Publisher: UK Department for Energy Security and Net Zero (DESNZ) and DEFRA
- Publication date: 2026-06-11
- Effective: unknown to unknown
- License: OGL-UK-3.0, redistribution allowed: true
- Implementation: `flight.defra`
- Boundaries: gas basis CO2e, lifecycle TTW, non-CO2 included false
- Required inputs: origin, destination, passengers
- Optional inputs: cabin_class

### Limitations

- Only the "Without RF" (direct effects) factor set is included, by user decision 2026-12-31. With-RF factors are excluded.
- Domestic has only an average-passenger factor; short-haul has average, economy and business only. Other requested classes are not published and must be rejected, not guessed.
- Territories missing from the DEFRA haul table (for example AD, MC, LI, SM, VA) have no haul and must be rejected.
- Well-to-tank emissions are in a separate DEFRA sheet and are not included.
- effective_from is unknown: the sheet gives year 2026 only.
- Haul assignment confirmed against the methodology paper pages 93-94.

### Rules

- `haul-by-territory` (lookup): defra-2026-full-set sheet=Haul definition row=6-220
- `haul-assignment` (selection): defra-2026-full-set sheet=Business travel- air row=41; defra-2026-full-set sheet=Business travel- air row=36; defra-2026-full-set sheet=Business travel- air row=32; defra-2026-methodology page=93; defra-2026-methodology page=94
- `distance-uplift` (distance): defra-2026-full-set sheet=Business travel- air row=49
- `class-unknown-fallback` (fallback): defra-2026-full-set sheet=Business travel- air row=18
- `direct-flights-only` (scope): defra-2026-full-set sheet=Business travel- air row=53
- `formula` (formula-description): defra-2026-full-set sheet=Business travel- air row=18
- `unpublished-class` (reject): defra-2026-full-set sheet=Business travel- air row=23-36; defra-2026-methodology page=97
- `country-code-mapping` (lookup): defra-2026-full-set sheet=Haul definition row=Kosovo

### Factors (14)

| Factor | Value | Unit | Conditions | Evidence |
| --- | --- | --- | --- | --- |
| defra-2026.air.domestic.average.without-rf | 0.13552 | kgCO2e/passenger.km | {"haul":"domestic","cabin_class":"average","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=23 |
| defra-2026.air.short_haul.average.without-rf | 0.07559 | kgCO2e/passenger.km | {"haul":"short_haul","cabin_class":"average","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=24 |
| defra-2026.air.short_haul.economy.without-rf | 0.07435 | kgCO2e/passenger.km | {"haul":"short_haul","cabin_class":"economy","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=25 |
| defra-2026.air.short_haul.business.without-rf | 0.11152 | kgCO2e/passenger.km | {"haul":"short_haul","cabin_class":"business","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=26 |
| defra-2026.air.long_haul.average.without-rf | 0.09043 | kgCO2e/passenger.km | {"haul":"long_haul","cabin_class":"average","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=27 |
| defra-2026.air.long_haul.economy.without-rf | 0.06926 | kgCO2e/passenger.km | {"haul":"long_haul","cabin_class":"economy","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=28 |
| defra-2026.air.long_haul.premium_economy.without-rf | 0.11081 | kgCO2e/passenger.km | {"haul":"long_haul","cabin_class":"premium_economy","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=29 |
| defra-2026.air.long_haul.business.without-rf | 0.20083 | kgCO2e/passenger.km | {"haul":"long_haul","cabin_class":"business","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=30 |
| defra-2026.air.long_haul.first.without-rf | 0.27701 | kgCO2e/passenger.km | {"haul":"long_haul","cabin_class":"first","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=31 |
| defra-2026.air.international.average.without-rf | 0.0842 | kgCO2e/passenger.km | {"haul":"international","cabin_class":"average","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=32 |
| defra-2026.air.international.economy.without-rf | 0.06449 | kgCO2e/passenger.km | {"haul":"international","cabin_class":"economy","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=33 |
| defra-2026.air.international.premium_economy.without-rf | 0.10318 | kgCO2e/passenger.km | {"haul":"international","cabin_class":"premium_economy","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=34 |
| defra-2026.air.international.business.without-rf | 0.18701 | kgCO2e/passenger.km | {"haul":"international","cabin_class":"business","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=35 |
| defra-2026.air.international.first.without-rf | 0.25794 | kgCO2e/passenger.km | {"haul":"international","cabin_class":"first","radiative_forcing":false} | defra-2026-full-set sheet=Business travel- air row=36 |

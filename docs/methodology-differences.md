# Flight methodology differences

Results from different methodologies are never merged or substituted. The aggregator only sums results whose
unit, gas basis, lifecycle scope and non-CO2 treatment are identical and known.

| | DEFRA 2026 | ADEME V23.6 | TIM (Google, provider) |
|---|---|---|---|
| Kind | registry factors | registry factors | external API |
| Needs per leg | origin, destination | origin, destination, `seat_band` (+ `propulsion` below 500 km for 20-100 seats) | origin, destination, `operating_carrier`, `flight_number`; item `travel_date`, `cabin_class` |
| Cabin class | optional; unknown = average | not used (no dimension) | required |
| Distance | great-circle; 8% uplift already inside factors | great-circle; uplift unknown | not used |
| Gas / scope | CO2e, TTW | CO2e, other (fuel + upstream + manufacturing) | CO2e, WTW |
| Non-CO2 | excluded (without RF) | unknown (no contrails; other effects unknown) | included (SLCP, contrails) |
| Geography | UK-relative haul | "France continentale" | worldwide |
| Aggregable | yes, alone | no (non-CO2 unknown) | yes, alone |
| Provenance | release + package hash | release + package hash | provider + provider version |
| Licence | OGL v3.0, attribution | Licence Ouverte, attribution | CC BY-SA 4.0, attribution |

For the same flight the three answers differ because boundaries, distance treatment and data differ, not because one is wrong.

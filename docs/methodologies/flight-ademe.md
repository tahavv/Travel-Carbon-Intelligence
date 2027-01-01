# ADEME Base Carbone - Avion passagers (per aircraft capacity) (`ademe`)

<!-- GENERATED from registry/ by `pnpm docs:methodologies`. Do not edit. -->

## Release V23.6 (approved)

- Publisher: ADEME
- Publication date: 2025-07-03
- Effective: unknown to unknown
- License: etalab-lo, redistribution allowed: true
- Implementation: `flight.ademe`
- Boundaries: gas basis CO2e, lifecycle other, non-CO2 included unknown
- Required inputs: origin, destination, passengers, seat_band
- Optional inputs: propulsion

### Limitations

- Only SANS trainées (without contrails) factors are included, matching the user decision 2026-12-31.
- Factors are labelled "France continentale"; applying them to other regions is a scope decision not made by the source.
- No cabin-class dimension exists in the source.
- Factor choice needs the aircraft seat band, which is not in the current request contract. There is no average factor, so requests without seat_band must be rejected.
- Below 500 km the source splits jet and turboprop (20-50 and 51-100 seats only for turboprop); 101-220 and over-220 have a single factor.
- Whether distances include a routing uplift is unknown: no ADEME methodology document was found.
- No published worked example found.
- Value is the Elément-level total; its post breakdown (combustion + upstream + manufacturing) was cross-checked within rounding.
- Band boundaries use the half-open convention [min,max), which is a maintainer convention, not stated by ADEME.

### Rules

- `formula` (formula-description): ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv
- `factor-selection` (selection): ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv
- `contrail-boundary` (scope): ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=43741
- `seat-band-required` (reject): ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv
- `band-boundary` (engineering-convention): ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv
- `missing-combination` (reject): ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv

### Factors (17)

| Factor | Value | Unit | Conditions | Evidence |
| --- | --- | --- | --- | --- |
| ademe-v23.6.air.101-220.0-500.jet.sans-trainees | 0.159 | kgCO2e/passenger.km | {"seat_band":"101-220","distance_km_min":0,"distance_km_max":500,"contrails":false,"propulsion":"jet"} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1152 |
| ademe-v23.6.air.101-220.500-1000.sans-trainees | 0.124 | kgCO2e/passenger.km | {"seat_band":"101-220","distance_km_min":500,"distance_km_max":1000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1116 |
| ademe-v23.6.air.101-220.1000-2000.sans-trainees | 0.102 | kgCO2e/passenger.km | {"seat_band":"101-220","distance_km_min":1000,"distance_km_max":2000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1044 |
| ademe-v23.6.air.101-220.2000-5000.sans-trainees | 0.0918 | kgCO2e/passenger.km | {"seat_band":"101-220","distance_km_min":2000,"distance_km_max":5000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1080 |
| ademe-v23.6.air.101-220.5000-inf.sans-trainees | 0.0979 | kgCO2e/passenger.km | {"seat_band":"101-220","distance_km_min":5000,"distance_km_max":null,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1188 |
| ademe-v23.6.air.20-50.0-500.jet.sans-trainees | 0.356 | kgCO2e/passenger.km | {"seat_band":"20-50","distance_km_min":0,"distance_km_max":500,"contrails":false,"propulsion":"jet"} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1296 |
| ademe-v23.6.air.20-50.0-500.turboprop.sans-trainees | 0.256 | kgCO2e/passenger.km | {"seat_band":"20-50","distance_km_min":0,"distance_km_max":500,"contrails":false,"propulsion":"turboprop"} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1332 |
| ademe-v23.6.air.20-50.500-1000.sans-trainees | 0.259 | kgCO2e/passenger.km | {"seat_band":"20-50","distance_km_min":500,"distance_km_max":1000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1260 |
| ademe-v23.6.air.20-50.1000-2000.sans-trainees | 0.332 | kgCO2e/passenger.km | {"seat_band":"20-50","distance_km_min":1000,"distance_km_max":2000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1206 |
| ademe-v23.6.air.51-100.0-500.jet.sans-trainees | 0.233 | kgCO2e/passenger.km | {"seat_band":"51-100","distance_km_min":0,"distance_km_max":500,"contrails":false,"propulsion":"jet"} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1440 |
| ademe-v23.6.air.51-100.0-500.turboprop.sans-trainees | 0.139 | kgCO2e/passenger.km | {"seat_band":"51-100","distance_km_min":0,"distance_km_max":500,"contrails":false,"propulsion":"turboprop"} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1476 |
| ademe-v23.6.air.51-100.500-1000.sans-trainees | 0.169 | kgCO2e/passenger.km | {"seat_band":"51-100","distance_km_min":500,"distance_km_max":1000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1404 |
| ademe-v23.6.air.51-100.1000-2000.sans-trainees | 0.143 | kgCO2e/passenger.km | {"seat_band":"51-100","distance_km_min":1000,"distance_km_max":2000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1350 |
| ademe-v23.6.air.over-220.500-1000.sans-trainees | 0.182 | kgCO2e/passenger.km | {"seat_band":"over-220","distance_km_min":500,"distance_km_max":1000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1548 |
| ademe-v23.6.air.over-220.1000-2000.sans-trainees | 0.13 | kgCO2e/passenger.km | {"seat_band":"over-220","distance_km_min":1000,"distance_km_max":2000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1494 |
| ademe-v23.6.air.over-220.2000-5000.sans-trainees | 0.0931 | kgCO2e/passenger.km | {"seat_band":"over-220","distance_km_min":2000,"distance_km_max":5000,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1530 |
| ademe-v23.6.air.over-220.5000-inf.sans-trainees | 0.0832 | kgCO2e/passenger.km | {"seat_band":"over-220","distance_km_min":5000,"distance_km_max":null,"contrails":false} | ademe-base-carbone-v23-6 table=Base_Carbone_V23.6.csv row=1584 |

# ADEME flight rules (T047)

Source: `Base_Carbone_V23.6.csv` (cp1252, `;` separated, decimal comma). Rows: Type Ligne = Elément, Statut = Valide générique,
Nom base = "Avion passagers", Nom frontière = "SANS trainées", unit kgCO2e/passager.km. 17 factors.

## Formula

`emissions_kgCO2e = distance_km x factor x passengers`. Formula text is implied by the unit; ADEME document not found.

## Factor dimensions

- seat band: 20-50, 51-100, 101-220, >220 seats
- distance band: <500, 500-1000, 1000-2000, 2000-5000, >5000 km (not every seat band has every band; see release file)
- propulsion: jet or turboprop, only below 500 km and only for 20-50 and 51-100 seats
- Value = `Total poste non décomposé` of the Elément row; equals sum of Combustion + Amont (fuel) + Fabrication posts within rounding.

## Unknown (reject, no guess)

- Seat band is not in our request. No average factor exists. Requests need a `seat_band` input, or ADEME is unusable for them.
- Boundary inclusivity: 500, 1000, 2000, 5000 km each end one band and start the next.
- Combinations missing from the data (for example 20-50 seats above 2000 km, over-220 seats below 500 km).
- Cabin class: no dimension in the source.
- Geography: rows say "France continentale".
- Routing uplift on distance: no document found.
- Non-CO2 effects other than contrails: unknown.

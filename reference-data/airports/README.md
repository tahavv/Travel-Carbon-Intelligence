# Airport reference data (OurAirports)

## License and usage review (task T034)

| Item           | Finding                                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| Source         | OurAirports open data, `airports.csv` ([download page](https://ourairports.com/data/))                           |
| Mirror used    | `https://davidmegginson.github.io/ourairports-data/airports.csv` (GitHub repo `davidmegginson/ourairports-data`) |
| License        | Released to the **Public Domain** (site terms of use, read 2026-12-31)                                           |
| Warranty       | None: "no guarantee of accuracy or fitness for use"                                                              |
| Attribution    | Appreciated, not required. This project credits OurAirports anyway                                               |
| Update cadence | Regenerated nightly                                                                                              |
| Intended use   | Airport code resolution, coordinates and great-circle distance for flight calculations                           |
| Decision       | Approved by the product owner on 2026-12-31                                                                      |

Because there is no accuracy guarantee, every calculation records the dataset release and checksum it
used (see `provenance.ts`), and the importer rejects malformed rows instead of repairing them.

## Loading the data

The CSV is not committed (about 13 MB, changes nightly). Download it, then import it:

```bash
curl -L https://davidmegginson.github.io/ourairports-data/airports.csv -o reference-data/airports/data/airports.csv
pnpm db:migrate
pnpm airports:import reference-data/airports/data/airports.csv   # optional: --release 2026-12-31
```

An import creates one immutable `reference_data_releases` row (dataset, release label, SHA-256 of the
file, license status) and its `airports` rows. Importing the same file again is a no-op; a different
file under an existing release label is refused. The API serves the most recently loaded release.

## What is imported

Rows that have an IATA or ICAO code (`iata_code`, `icao_code`). `closed` rows are kept with
status `closed`; every other type is `active`. No other columns are interpreted.

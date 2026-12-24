# Where everything comes from

What is in this repository but was made by others, and under which licence. Not legal advice; look at the open points before publishing.

## Open before publishing

| What | Why |
|---|---|
| New York's game: code and data in `cities/nyc/original/` and `cities/nyc/game/` | [Bike NYC](https://bikenyc.netlify.app/) by [Anmol Tukrel](https://x.com/anmoltukrel) ([post](https://x.com/anmoltukrel/status/2135147978532737435)); no licence for the game itself found in it. Ask its creator |
| San Francisco's game: code and data in `cities/sf/original/` and `cities/sf/game/` | [Ride Around SF](https://ridearoundsf.com/) by [Asadbek Noyibjonov](https://x.com/asadbek) ([post](https://x.com/asadbek/status/2135543819357819005)); no licence for the game itself found in it. Its bicycles and scooter are marked "own work". Ask its creator |
| New York's table of bike stations (Citi Bike, Lyft) | the game's credits say it "is not offered for reuse". Ask, or take it out |
| The website's pictures and films, `docs/media/` | recorded from both games, so they show the models above; publish them once those are settled |
| Names and logos of Waymo and Jaguar on the robotaxi | trademarks of their owners. Safer to take them off |
| The text of the licences | MIT, ISC, Apache and OFL ask that their text comes along; for the fonts in `shared/` it does not yet |

## Our own

Jaywalk's own code (`jaywalk/`, `shared/*.js`, `cities/*/city.js`, scenes, tests, examples and the website) is [MIT](LICENSE).
Who made what in each city: [New York](cities/nyc/LICENSE.md), [San Francisco](cities/sf/LICENSE.md).

## Shared by all cities

| Where | What | Licence |
|---|---|---|
| `shared/cars/` | 21 car models | CC BY 4.0, [who made them](shared/cars/CREDITS.md) |
| `shared/people/` | 22 people and their movements, Microsoft Rocketbox | MIT, [credits](shared/people/CREDITS.md) |
| `docs/fonts/` | the typefaces Overpass and Overpass Mono, by The Overpass Project Authors | SIL OFL 1.1, text included |
| `docs/fonts/yellowtail.woff2` | the typeface Yellowtail, by Astigmatic | Apache 2.0, text included |
| `docs/fonts/instrument-serif-*.woff2` | the typeface Instrument Serif, by Rodrigo Fuenzalida and Jordan Egstad | SIL OFL 1.1, text included |
| `shared/figtree-*.woff2` | the typeface Figtree, by The Figtree Project Authors | SIL OFL 1.1 |

## New York

The full list, with every name and link, is the game's own credits page: [credits](cities/nyc/game/files/credits__index-b68c093139.html). Licences of its program parts: [notices](cities/nyc/game/files/notices-ba4b257550.txt).

| What | From | Licence |
|---|---|---|
| Streets, buildings (also `cities/nyc/map.json`, `streets.json`) | OpenStreetMap, Overture Maps | ODbL 1.0: name them, and share changed map data under the same licence |
| Shops' trades | Overture Maps places | CDLA Permissive 2.0, Apache 2.0, CC0 |
| Kerbs, heights, trees, subway entrances | City of New York, MTA | open data, with their own terms |
| Bike stations | Lyft | Bikeshare data licence, see above |
| Surfaces and skies | ambientCG, Poly Haven, ShareTextures | CC0 |
| Models: things in the street, cars, food, animals, people, clothes | many makers, mostly on Sketchfab | mostly CC BY 4.0: name each |
| Sounds | Freesound and others | many CC BY 3.0: name each |
| Voices | made with Maya-1 and SNAC | Apache 2.0, MIT |
| Typefaces | many | mostly SIL OFL 1.1 |
| Program parts | three.js, earcut and others | MIT, ISC, Apache 2.0 |

## San Francisco

The full list, with every name, link and change, is [credits.json](cities/sf/original/credits.json).

| What | From | Licence |
|---|---|---|
| Streets, buildings (also `cities/sf/map.json`, `streets.json`) | OpenStreetMap | ODbL 1.0, as above |
| Building footprints, trees, addresses | City and County of San Francisco | PDDL 1.0 |
| Hills | Terrain tiles: Mapzen, USGS | open data |
| Land around the bay | ESA WorldCover | CC BY 4.0 |
| Surfaces, leaves, bark | ambientCG | CC0 |
| Cars, rider, birds, sea lions | makers on Sketchfab | CC BY 4.0: name each |
| People, dogs | Microsoft Rocketbox | MIT |
| Sounds | radio aporee, LibriVox, Wikimedia Commons | mostly public domain, some CC0 |
| Typefaces | many | SIL OFL 1.1 |
| Program parts | three.js, earcut | MIT, ISC |

# flight-position

Tiny Vercel serverless functions behind [Will My Flight Be Delayed?](https://kennedyjohnson.github.io/will-my-flight-be-delayed/): live aircraft positions and FAA airport delays. Browsers can't read these feeds directly (no CORS) and the ADS-B feeds refuse Cloudflare Workers, so this runs on Vercel.

- `GET /api/position?callsign=DAL660`: the aircraft flying that callsign now
- `GET /api/position?reg=N389DN`: that tail number, wherever it is
- `GET /api/faa?airports=MSP,ORD` (or `?all=1`): FAA ground stops, delay programs, closures, deicing, expected end times and ground-stop extension chances

Run locally: `node test_faa.js` (offline parser test) and `node test.js` (live lookups).

Data: community ADS-B feeds ([adsb.lol](https://adsb.lol), [adsb.fi](https://adsb.fi)) and the [FAA National Airspace System status feed](https://nasstatus.faa.gov/) plus its airport-events feed (public, not FAA SWIM/ASDI), no API key. Runs on [Vercel](https://vercel.com/docs/functions), free on the Hobby plan. MIT license.

Similar tools: [FlightAware](https://www.flightaware.com/), [Flightradar24](https://www.flightradar24.com/), and the [OpenSky Network](https://opensky-network.org/) for open ADS-B data.

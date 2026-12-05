# flight-position

Tiny Vercel serverless functions behind [Will My Flight Be Delayed?](https://kennedyjohnson.github.io/will-my-flight-be-delayed/): live aircraft positions and FAA airport delays. Browsers can't read these feeds directly (no CORS) and the ADS-B feeds refuse Cloudflare Workers, so this runs on Vercel.

- `GET /api/position?callsign=DAL660`: the aircraft flying that callsign now
- `GET /api/position?reg=N389DN`: that tail number, wherever it is
- `GET /api/faa?airports=MSP,ORD` (or `?all=1`): FAA ground stops, delay programs and closures

Run locally: `node test_faa.js` (offline parser test) and `node test.js` (live lookups).

Data: community ADS-B feeds ([adsb.lol](https://adsb.lol), [adsb.fi](https://adsb.fi)) and the FAA airport status feed, no API key. Free on the Vercel Hobby plan. MIT license.

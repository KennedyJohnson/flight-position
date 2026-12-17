# flight-position

Vercel serverless functions (plain Node, no dependencies, no build step) that the Will My Flight Be Delayed? site calls from the browser:
- `api/position.js`: live aircraft position by `?callsign=` or `?reg=`, from adsb.fi with adsb.lol as fallback.
- `api/faa.js`: relay of the FAA airport status XML feed (ground stops, delay programs, closures) merged with the NAS Status airport-events JSON (deicing, expected end times, ground-stop extension chances), parsed to JSON.

## Commands
```bash
cd ~/Documents/Github/flight-position
bash scripts/check.sh   # offline parser test (CI runs this)
node test.js       # hits the live ADS-B feeds; prints sample lookups (no asserts, needs network)
node test_faa.js   # parses faa_sample.xml + synthetic blocks; throws on failure
vercel dev         # local server on :3000 (optional)
vercel --prod      # deploy (repo is linked via .vercel/project.json)
```

## Rules
- Each `api/*.js` exports the handler plus `run` (and `parse`/`lookup`) so the tests can call them without Vercel. Keep that shape.
- CORS: `ALLOWED` origins are duplicated in both files; change them together.
- No API keys: both feeds are free community/government feeds. Send the descriptive `User-Agent` the code already uses.
- `.vercel/` and `.env*` are gitignored because they hold deployment and local credentials; never commit them.

Done when: `bash scripts/check.sh` passes, `node test.js` returns a position for the sample aircraft, and the live site (https://kennedyjohnson.github.io/will-my-flight-be-delayed/) still shows a plane after deploy.

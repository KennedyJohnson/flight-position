// Vercel serverless function: current FAA airport delays, ground stops and ground delay programs.
//   GET /api/faa?airports=DFW,CVG -> { updated, delays: [{ airport, kind, text, trend, reason, ends?, extend? }] }
//   GET /api/faa?all=1            -> every current program nationwide, plus en-route airspace flow programs
//                                    (airport: null, area: "FCAA08") and full airport closures
// Sources: FAA National Airspace System Status public XML feed, plus the dashboard's airport-events JSON
// for deicing, expected end times and ground-stop extension chances (merged when available; XML alone is
// enough). Neither sends CORS headers, so browsers can't read them directly; this function relays them.
// Answers are cached for 60 s.
const ALLOWED = ["https://kennedyjohnson.github.io", "http://localhost:8812", "http://localhost:8000", "http://127.0.0.1:8812"];
const UA = "flight-live/1.0 (+https://kennedyjohnson.github.io/will-my-flight-be-delayed/)";
const FAA = "https://nasstatus.faa.gov/api/airport-status-information";
const FAA_EVENTS = "https://nasstatus.faa.gov/api/airport-events";

const tag = (s, t) => (s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) ?? [])[1]?.trim() ?? null;

function reason(raw) {
  if (!raw) return null;
  const r = raw.toLowerCase();
  if (/thunder|\btstm|\bts\b/.test(r)) return "thunderstorms";
  if (/wind/.test(r)) return "wind";
  if (/snow|ice|winter/.test(r)) return "snow and ice";
  if (/fog|^low\b|low (ceiling|cig|visib)|lifr|ifr|\bcig\b/.test(r)) return "low clouds or visibility";
  if (/volume|vol:/.test(r)) return "high traffic volume";
  if (/rwy|runway/.test(r)) return "runway work";
  if (/eq:|equip/.test(r)) return "equipment problems";
  if (/wx|weather/.test(r)) return "weather";
  if (/initiatives|mit/.test(r)) return "traffic management";
  const tail = raw.split(":").pop().trim();
  return tail && tail.length < 40 ? tail.toLowerCase() : null;
}

// Parse the FAA XML into one plain item per airport program.
function parse(xml) {
  const out = [];
  const updated = tag(xml, "Update_Time");
  for (const sec of xml.matchAll(/<Delay_type>([\s\S]*?)<\/Delay_type>/g)) {
    const name = tag(sec[1], "Name") ?? "";
    if (/airspace flow/i.test(name)) {
      for (const blk of sec[1].matchAll(/<Airspace_Flow>([\s\S]*?)<\/Airspace_Flow>/g)) {
        const b = blk[1], area = tag(b, "CTL_Element"), avg = tag(b, "Avg"), end = tag(b, "AFP_EndTime");
        if (!area) continue;
        out.push({ airport: null, area, kind: "airspace flow program", trend: null, reason: reason(tag(b, "Reason")),
          text: `flights routed through this airspace are being held${avg ? ` for about ${avg}` : ""}${end ? `, until ${end.replace(/^(\d\d)(\d\d)$/, "$1:$2")} UTC` : ""}` });
      }
      continue;
    }
    if (/closure/i.test(name)) {
      // Most closure entries are NOTAMs limiting general aviation ("CLSD TO NON SKED TRANSIENT GA ...").
      // Keep only ones that close the airport to everyone.
      for (const blk of sec[1].matchAll(/<Airport>([\s\S]*?)<\/Airport>/g)) {
        const b = blk[1], airport = tag(b, "ARPT"), raw = tag(b, "Reason") ?? "";
        if (!airport || /CLSD TO|\bEXC\b|\bPPR\b|VTOL|TRANSIENT|\bGA\b|\bACFT\b/i.test(raw)) continue;
        const reopen = tag(b, "Reopen");
        out.push({ airport, kind: "closed", trend: null, reason: /NOTAM|CLSD|^!/.test(raw) ? null : reason(raw),
          text: `${airport} is closed${reopen ? `, expected to reopen ${reopen.replace(/\.$/, "")}` : ""}` });
      }
      continue;
    }
    for (const blk of sec[1].matchAll(/<(Delay|Program|Ground_Delay|Ground_Stop|Airport)>([\s\S]*?)<\/\1>/g)) {
      const b = blk[2], airport = tag(b, "ARPT");
      if (!airport) continue;
      const why = reason(tag(b, "Reason"));
      const end = tag(b, "End_Time");
      if (/ground stop/i.test(name) || end) {
        out.push({ airport, kind: "ground stop", text: `ground stop (flights to ${airport} are being held at their departure airports)${end ? `, expected to end ${end}` : ""}`, trend: null, reason: why });
      } else if (/ground delay/i.test(name) || tag(b, "Avg")) {
        const avg = tag(b, "Avg"), max = tag(b, "Max");
        out.push({ airport, kind: "ground delay program", text: `flights to ${airport} are being held for about ${avg ?? "a while"}${max ? ` (up to ${max})` : ""}`, trend: null, reason: why });
      } else {
        for (const ad of b.matchAll(/<Arrival_Departure Type="(\w+)">([\s\S]*?)<\/Arrival_Departure>/g)) {
          const kind = ad[1].toLowerCase(), min = tag(ad[2], "Min"), max = tag(ad[2], "Max"), trend = (tag(ad[2], "Trend") ?? "").toLowerCase();
          out.push({
            airport, kind: `${kind} delay`, trend: trend || null, reason: why,
            text: `${kind}s are delayed ${min && max ? `${min.replace(" minutes", "")} to ${max}` : (min ?? max ?? "")}`.trim(),
          });
        }
      }
    }
  }
  return { updated, delays: out };
}

// Add details from the NAS Status dashboard's airport-events JSON: deicing, expected end times and
// ground-stop extension chances. Missing fields are ignored, so an empty or changed feed leaves XML data intact.
function withEvents(delays, events) {
  if (!Array.isArray(events)) return delays;
  const has = (airport, kind) => delays.some((d) => d.airport === airport && d.kind === kind);
  for (const ev of events) {
    const airport = ev?.airportId;
    if (!airport) continue;
    if (ev.deicing && !has(airport, "deicing")) {
      delays.push({
        airport, kind: "deicing", trend: null, reason: null,
        text: "departing aircraft are being deiced", ends: ev.deicing.expTime ?? null,
      });
    }
    if (ev.groundStop) {
      for (const d of delays) {
        if (d.airport !== airport || d.kind !== "ground stop") continue;
        if (ev.groundStop.endTime) d.ends = ev.groundStop.endTime;
        if (ev.groundStop.probabilityOfExtension) d.extend = String(ev.groundStop.probabilityOfExtension).toLowerCase();
      }
      if (!has(airport, "ground stop") && ev.groundStop.startTime) {
        // XML and JSON can be a moment out of step; keep the ground stop if only the JSON has it.
        delays.push({
          airport, kind: "ground stop", trend: null, reason: reason(ev.groundStop.impactingCondition),
          text: `ground stop (flights to ${airport} are being held at their departure airports)`,
          ends: ev.groundStop.endTime ?? null,
          extend: ev.groundStop.probabilityOfExtension ? String(ev.groundStop.probabilityOfExtension).toLowerCase() : null,
        });
      }
    }
    if (ev.groundDelay) {
      for (const d of delays) {
        if (d.airport === airport && d.kind === "ground delay program" && ev.groundDelay.endTime) d.ends = ev.groundDelay.endTime;
      }
    }
  }
  return delays;
}

async function run(req, res, fetchFn = fetch) {
  const origin = req.headers.origin ?? "";
  res.setHeader("Access-Control-Allow-Origin", ALLOWED.includes(origin) ? origin : ALLOWED[0]);
  res.setHeader("Vary", "Origin");
  res.setHeader("Content-Type", "application/json");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const q = new URL(req.url, "http://x").searchParams;
  const all = q.get("all") === "1";
  const want = String(q.get("airports") ?? "").toUpperCase().split(",").filter(Boolean);
  if (!all && (!want.length || want.length > 4 || !want.every((a) => /^[A-Z]{3}$/.test(a)))) { res.statusCode = 400; return res.end(JSON.stringify({ error: "bad request" })); }
  try {
    const opts = { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(7000) };
    const [xmlRes, eventsRes] = await Promise.allSettled([fetchFn(FAA, opts), fetchFn(FAA_EVENTS, opts)]);
    if (xmlRes.status !== "fulfilled" || !xmlRes.value.ok) throw new Error("FAA status feed unavailable");
    const { updated, delays } = parse(await xmlRes.value.text());
    if (eventsRes.status === "fulfilled" && eventsRes.value.ok) {
      try { withEvents(delays, await eventsRes.value.json()); } catch { /* keep the XML-only data */ }
    }
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=60");
    res.end(JSON.stringify({ updated, delays: all ? delays : delays.filter((d) => want.includes(d.airport)) }));
  } catch {
    res.setHeader("Cache-Control", "public, s-maxage=30");
    res.end(JSON.stringify({ unavailable: true, delays: [] }));
  }
}

module.exports = (req, res) => run(req, res);
module.exports.run = run;
module.exports.parse = parse;
module.exports.withEvents = withEvents;

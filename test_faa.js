const { parse, run, withEvents } = require("./api/faa.js");
const fs = require("fs");
const live = fs.readFileSync("faa_sample.xml", "utf8");
console.log("LIVE:", JSON.stringify(parse(live)));
// synthetic blocks in the FAA's ground delay / ground stop layouts (not present in the feed right now)
const synth = `<AIRPORT_STATUS_INFORMATION><Update_Time>t</Update_Time>
<Delay_type><Name>Ground Delay Programs</Name><Ground_Delay_List><Ground_Delay><ARPT>EWR</ARPT><Reason>thunderstorms</Reason><Avg>73 minutes</Avg><Max>2 hours and 10 minutes</Max></Ground_Delay></Ground_Delay_List></Delay_type>
<Delay_type><Name>Ground Stops</Name><Ground_Stop_List><Program><ARPT>DFW</ARPT><Reason>WX:Thunderstorms</Reason><End_Time>8:45 pm EDT</End_Time></Program></Ground_Stop_List></Delay_type>
<Delay_type><Name>General Arrival/Departure Delay Info</Name><Arrival_Departure_Delay_List><Delay><ARPT>CVG</ARPT><Reason>RWY:CONSTRUCTION</Reason><Arrival_Departure Type="Arrival"><Min>1 hour</Min><Max>1 hour and 30 minutes</Max><Trend>Increasing</Trend></Arrival_Departure></Delay></Arrival_Departure_Delay_List></Delay_type>
<Delay_type><Name>Airspace Flow Programs</Name><Airspace_Flow_List><Airspace_Flow><CTL_Element>FCAA08</CTL_Element><Reason>WEATHER / THUNDERSTORMS</Reason><AFP_StartTime>1900</AFP_StartTime><AFP_EndTime>0259</AFP_EndTime><Avg>65 minutes</Avg></Airspace_Flow></Airspace_Flow_List></Delay_type>
<Delay_type><Name>Airport Closures</Name><Airport_Closure_List><Airport><ARPT>LAX</ARPT><Reason>!LAX 05/277 LAX AD AP CLSD TO NON SKED TRANSIENT GA ACFT EXC 24HR PPR</Reason><Start>May 27</Start><Reopen>May 28 at 16:00 UTC.</Reopen></Airport><Airport><ARPT>MCO</ARPT><Reason>!MCO 09/001 MCO AD AP CLSD 2609281200-2609301200</Reason><Start>Sep 28</Start><Reopen>Sep 30 at 12:00 UTC.</Reopen></Airport></Airport_Closure_List></Delay_type>
<Delay_type><Name>Ground Delay Programs</Name><Ground_Delay_List><Ground_Delay><ARPT>PHX</ARPT><Reason>LOW</Reason><Avg>43 minutes</Avg></Ground_Delay></Ground_Delay_List></Delay_type></AIRPORT_STATUS_INFORMATION>`;
const d = parse(synth).delays, assert = require("assert");
assert(d.some((x) => x.kind === "airspace flow program" && x.area === "FCAA08" && /02:59 UTC/.test(x.text)), "AFP");
assert(d.some((x) => x.kind === "closed" && x.airport === "MCO"), "full closure kept");
assert(!d.some((x) => x.airport === "LAX"), "GA-only closure dropped");
assert.equal(d.find((x) => x.airport === "PHX").reason, "low clouds or visibility");
console.log("SYNTH:", JSON.stringify(parse(synth).delays));

// airport-events JSON adds deicing, expected end times and ground-stop extension chances.
const events = [
  { airportId: "EWR", groundDelay: { endTime: "2026-10-08T23:00:00Z" } },
  { airportId: "DFW", groundStop: { startTime: "2026-10-08T20:00:00Z", endTime: "2026-10-08T23:00:00Z", probabilityOfExtension: "MEDIUM", impactingCondition: "thunderstorms" } },
  { airportId: "SLC", deicing: { expTime: "2026-10-09T03:00:00Z" } },
];
const merged = withEvents(parse(synth).delays, events);
assert.equal(merged.find((x) => x.kind === "ground delay program" && x.airport === "EWR").ends, "2026-10-08T23:00:00Z", "GDP end time");
assert.equal(merged.find((x) => x.kind === "ground stop" && x.airport === "DFW").extend, "medium", "ground stop extension chance");
assert(merged.some((x) => x.kind === "deicing" && x.airport === "SLC" && x.ends === "2026-10-09T03:00:00Z"), "deicing added");
assert.equal(withEvents(parse(synth).delays, null).length, d.length, "missing events feed leaves XML data intact");
// JSON-only ground stop (XML and JSON momentarily out of step)
const onlyJson = withEvents(parse(synth).delays, [{ airportId: "BOS", groundStop: { startTime: "2026-10-08T20:00:00Z", endTime: "2026-10-08T22:00:00Z", probabilityOfExtension: "LOW", impactingCondition: "WX:Thunderstorms" } }]);
assert(onlyJson.some((x) => x.kind === "ground stop" && x.airport === "BOS" && x.reason === "thunderstorms"), "JSON-only ground stop kept");

const resp = (body) => ({ ok: true, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), json: async () => (typeof body === "string" ? JSON.parse(body) : body) });
const feeds = (xml = synth, evs = events) => async (url) => {
  if (String(url).includes("airport-events")) return evs === null ? { ok: false, status: 503 } : resp(evs);
  return resp(xml);
};
const call = (qs, f) => new Promise((resolve) => { const res = { statusCode: 200, setHeader() {}, end: (b) => resolve([res.statusCode, b]) }; run({ method: "GET", url: "/api/faa?" + qs, headers: {} }, res, f); });
(async () => {
  console.log("filter ORD:", (await call("airports=ORD,DFW", feeds())).join(" "));
  const filtered = JSON.parse((await call("airports=SLC", feeds()))[1]).delays;
  assert.deepEqual(filtered.map((x) => x.kind), ["deicing"], "airports filter includes deicing");
  const [st, body] = await call("all=1", feeds());
  assert(st === 200 && JSON.parse(body).delays.length === d.length + 1, "all=1 returns everything plus deicing");
  console.log("all=1:", JSON.parse(body).delays.length, "items");
  const fallback = JSON.parse((await call("all=1", feeds(synth, null)))[1]).delays;
  assert(fallback.length === d.length && !fallback.some((x) => x.kind === "deicing"), "XML fallback when airport-events fails");
  console.log("no events feed:", fallback.length, "items");
  console.log("bad:", (await call("airports=ORD;x", feeds())).join(" "));
  console.log("faa down:", (await call("airports=ORD", async () => { throw new Error("x"); })).join(" "));
})();

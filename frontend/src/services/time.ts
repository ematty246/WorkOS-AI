// HTML datetime-local has no offset. Resolve the wall clock against the business's IANA zone.
export function wallTime(date: Date, zone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return (
    get("year") +
    "-" +
    get("month") +
    "-" +
    get("day") +
    "T" +
    get("hour") +
    ":" +
    get("minute")
  );
}
export function businessInstant(value: string, zone: string) {
  const target = Date.parse(value + ":00Z");
  if (!Number.isFinite(target)) throw Error("Choose a valid date and time.");
  let candidate = target;
  for (let i = 0; i < 4; i++) {
    const formatted = wallTime(new Date(candidate), zone);
    if (formatted === value) return new Date(candidate).toISOString();
    candidate += target - Date.parse(formatted + ":00Z");
  }
  throw Error("This local time does not exist in the business timezone.");
}

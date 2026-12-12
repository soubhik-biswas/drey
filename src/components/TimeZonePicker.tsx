"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { deviceTimeZone, zoneCity, zoneGroups, zoneLabel, zoneOffset } from "@/client/time-zones";
import { Input, Select } from "@/components/ui";

function optionText(zone: string) {
  const offset = zoneOffset(zone);
  return offset ? `${zoneCity(zone)} (${offset})` : zoneCity(zone);
}

export function TimeZonePicker({ value, onChange, zones }: { value: string; onChange: (zone: string) => void; zones?: string[] }) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [device, setDevice] = useState("");
  const [known, setKnown] = useState<string[]>(zones ?? []);

  useEffect(() => {
    setDevice(deviceTimeZone());
    if (!zones) setKnown(Intl.supportedValuesOf("timeZone"));
  }, [zones]);

  const groups = useMemo(() => zoneGroups(known, query), [known, query]);
  const found = groups.reduce((n, g) => n + g.zones.length, 0);
  const listed = groups.some((g) => g.zones.includes(value));

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={searchId}
        variant="search"
        icon="search"
        type="search"
        aria-label="Search time zones"
        placeholder="Search a city or region"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      <Select block value={value} onChange={(e) => onChange(e.target.value)}>
        {!listed && value && <option value={value}>{zoneLabel(value)}</option>}
        {device && !query && (
          <optgroup label="This device">
            <option value={device}>{zoneLabel(device)}</option>
          </optgroup>
        )}
        {groups.map((g) => (
          <optgroup key={g.region} label={g.region}>
            {g.zones.map((z) => (
              <option key={z} value={z}>
                {optionText(z)}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
      <p className="text-small text-muted" aria-live="polite">
        {query ? (found ? `${found.toLocaleString("en-GB")} ${found === 1 ? "match" : "matches"}. Pick one from the list.` : "No time zone matches that. Try a nearby big city.") : `Now: ${zoneLabel(value)}`}
      </p>
    </div>
  );
}

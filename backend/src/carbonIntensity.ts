const API_BASE_URL = "https://api.carbonintensity.org.uk/generation";
const SLOT_DURATION_MS = 30 * 60 * 1000;
const DAY_DURATION_MS = 24 * 60 * 60 * 1000;
const CLEAN_FUELS = new Set(["biomass", "nuclear", "hydro", "wind", "solar"]);
const KNOWN_FUELS = [
  "biomass",
  "coal",
  "gas",
  "hydro",
  "imports",
  "nuclear",
  "other",
  "solar",
  "wind",
];

export type GenerationInterval = {
  from: Date;
  fuelPercentages: Record<string, number>;
  cleanEnergyPercentage: number;
};

export type GenerationLoader = (
  from: Date,
  toExclusive: Date,
) => Promise<GenerationInterval[]>;

type GenerationApiSlot = {
  from: string;
  generationmix: Array<{ fuel: string; perc: number }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function roundPercentage(value: number): number {
  return Math.round(value * 100) / 100;
}

function utcDayStart(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function apiTimestamp(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function parseSlot(value: unknown): GenerationInterval | null {
  if (!isRecord(value) || typeof value.from !== "string") {
    return null;
  }

  const timestamp = new Date(value.from);
  if (Number.isNaN(timestamp.getTime()) || !Array.isArray(value.generationmix)) {
    return null;
  }

  const fuelPercentages: Record<string, number> = {};
  for (const fuelValue of value.generationmix) {
    if (
      !isRecord(fuelValue) ||
      typeof fuelValue.fuel !== "string" ||
      typeof fuelValue.perc !== "number" ||
      !Number.isFinite(fuelValue.perc) ||
      fuelValue.perc < 0 ||
      fuelValue.perc > 100
    ) {
      continue;
    }

    fuelPercentages[fuelValue.fuel.toLowerCase()] = fuelValue.perc;
  }

  if (Object.keys(fuelPercentages).length === 0) {
    return null;
  }

  const cleanEnergyPercentage = Object.entries(fuelPercentages).reduce(
    (total, [fuel, percentage]) =>
      CLEAN_FUELS.has(fuel) ? total + percentage : total,
    0,
  );

  return {
    from: timestamp,
    fuelPercentages,
    cleanEnergyPercentage,
  };
}

export async function loadGenerationIntervals(
  from: Date,
  toExclusive: Date,
  request: typeof fetch = fetch,
): Promise<GenerationInterval[]> {
  const lastSlotStart = new Date(toExclusive.getTime() - SLOT_DURATION_MS);
  const url = `${API_BASE_URL}/${apiTimestamp(from)}/${apiTimestamp(lastSlotStart)}`;
  const response = await request(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Carbon Intensity API returned HTTP ${response.status}`);
  }

  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body.data)) {
    throw new Error("Carbon Intensity API returned an invalid response");
  }

  const intervals = new Map<number, GenerationInterval>();
  for (const item of body.data) {
    const interval = parseSlot(item);
    if (!interval) {
      continue;
    }

    const timestamp = interval.from.getTime();
    if (
      timestamp < from.getTime() ||
      timestamp >= toExclusive.getTime() ||
      timestamp % SLOT_DURATION_MS !== 0
    ) {
      continue;
    }

    intervals.set(timestamp, interval);
  }

  return [...intervals.values()].sort(
    (left, right) => left.from.getTime() - right.from.getTime(),
  );
}

export async function getThreeDayEnergyMix(
  now: Date = new Date(),
  loadIntervals: GenerationLoader = loadGenerationIntervals,
) {
  const start = utcDayStart(now);
  const endExclusive = new Date(start.getTime() + 3 * DAY_DURATION_MS);
  const intervals = await loadIntervals(start, endExclusive);

  return {
    timezone: "UTC",
    days: Array.from({ length: 3 }, (_, dayOffset) => {
      const dayStart = new Date(start.getTime() + dayOffset * DAY_DURATION_MS);
      const dayEnd = new Date(dayStart.getTime() + DAY_DURATION_MS);
      const dayIntervals = intervals.filter(
        ({ from }) => from >= dayStart && from < dayEnd,
      );
      const fuels = new Set(KNOWN_FUELS);
      dayIntervals.forEach((interval) =>
        Object.keys(interval.fuelPercentages).forEach((fuel) => fuels.add(fuel)),
      );

      const sourceAverages = Object.fromEntries(
        [...fuels].sort().map((fuel) => [
          fuel,
          dayIntervals.length === 0
            ? null
            : roundPercentage(
                dayIntervals.reduce(
                  (total, interval) => total + (interval.fuelPercentages[fuel] ?? 0),
                  0,
                ) / dayIntervals.length,
              ),
        ]),
      );
      const cleanEnergyPercentage =
        dayIntervals.length === 0
          ? null
          : roundPercentage(
              dayIntervals.reduce(
                (total, interval) => total + interval.cleanEnergyPercentage,
                0,
              ) / dayIntervals.length,
            );

      return {
        date: dayStart.toISOString().slice(0, 10),
        sourceAverages,
        cleanEnergyPercentage,
        availableIntervals: dayIntervals.length,
        expectedIntervals: 48,
        missingIntervals: 48 - dayIntervals.length,
      };
    }),
  };
}

export async function getBestChargingWindow(
  hours: number,
  now: Date = new Date(),
  loadIntervals: GenerationLoader = loadGenerationIntervals,
) {
  const start = new Date(utcDayStart(now).getTime() + DAY_DURATION_MS);
  const endExclusive = new Date(start.getTime() + 2 * DAY_DURATION_MS);
  const intervals = await loadIntervals(start, endExclusive);
  const expectedIntervals = (2 * DAY_DURATION_MS) / SLOT_DURATION_MS;
  const intervalByStart = new Map(
    intervals.map((interval) => [interval.from.getTime(), interval]),
  );
  const durationSlots = hours * 2;
  let bestWindow:
    | { start: Date; end: Date; cleanEnergyPercentage: number }
    | undefined;

  for (
    let startTime = start.getTime();
    startTime + durationSlots * SLOT_DURATION_MS <= endExclusive.getTime();
    startTime += SLOT_DURATION_MS
  ) {
    let cleanTotal = 0;
    let isComplete = true;

    for (let slot = 0; slot < durationSlots; slot += 1) {
      const interval = intervalByStart.get(
        startTime + slot * SLOT_DURATION_MS,
      );
      if (!interval) {
        isComplete = false;
        break;
      }

      cleanTotal += interval.cleanEnergyPercentage;
    }

    if (!isComplete) {
      continue;
    }

    const average = cleanTotal / durationSlots;
    if (!bestWindow || average > bestWindow.cleanEnergyPercentage) {
      bestWindow = {
        start: new Date(startTime),
        end: new Date(startTime + durationSlots * SLOT_DURATION_MS),
        cleanEnergyPercentage: average,
      };
    }
  }

  const coverage = {
    availableIntervals: intervals.length,
    expectedIntervals,
    missingIntervals: expectedIntervals - intervals.length,
  };

  if (!bestWindow) {
    return {
      available: false as const,
      coverage,
    };
  }

  return {
    available: true as const,
    hours,
    startTime: bestWindow.start.toISOString(),
    endTime: bestWindow.end.toISOString(),
    averageCleanEnergyPercentage: roundPercentage(
      bestWindow.cleanEnergyPercentage,
    ),
    coverage,
  };
}

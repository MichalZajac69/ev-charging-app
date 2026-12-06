import assert from "node:assert/strict";
import { describe, it } from "vitest";
import {
  getBestChargingWindow,
  getThreeDayEnergyMix,
  loadGenerationIntervals,
  type GenerationInterval,
} from "../src/carbonIntensity";

const fixedNow = new Date("2026-04-10T12:00:00.000Z");

function interval(from: string, cleanEnergyPercentage: number): GenerationInterval {
  return {
    from: new Date(from),
    fuelPercentages: {
      biomass: cleanEnergyPercentage,
      gas: 100 - cleanEnergyPercentage,
    },
    cleanEnergyPercentage,
  };
}

describe("Carbon Intensity aggregation", () => {
  it("returns daily averages and reports missing half-hour intervals", async () => {
    const result = await getThreeDayEnergyMix(fixedNow, async () => [
      interval("2026-04-10T00:00:00.000Z", 40),
      interval("2026-04-10T00:30:00.000Z", 60),
    ]);

    assert.equal(result.days.length, 3);
    assert.equal(result.days[0].cleanEnergyPercentage, 50);
    assert.equal(result.days[0].sourceAverages.biomass, 50);
    assert.equal(result.days[0].availableIntervals, 2);
    assert.equal(result.days[0].missingIntervals, 46);
    assert.equal(result.days[1].cleanEnergyPercentage, null);
    assert.equal(result.days[1].missingIntervals, 48);
  });

  it("finds the cleanest complete window across midnight", async () => {
    const start = new Date("2026-04-11T00:00:00.000Z");
    const forecast = Array.from({ length: 96 }, (_, index) =>
      interval(
        new Date(start.getTime() + index * 30 * 60 * 1000).toISOString(),
        index === 47 || index === 48 ? 100 : 10,
      ),
    );

    const result = await getBestChargingWindow(
      1,
      fixedNow,
      async () => forecast,
    );

    assert.equal(result.available, true);
    if (result.available) {
      assert.equal(result.startTime, "2026-04-11T23:30:00.000Z");
      assert.equal(result.endTime, "2026-04-12T00:30:00.000Z");
      assert.equal(result.averageCleanEnergyPercentage, 100);
    }
  });

  it("does not claim a charging window when forecast gaps break every window", async () => {
    const result = await getBestChargingWindow(1, fixedNow, async () => []);
    assert.equal(result.available, false);
    assert.equal(result.coverage.missingIntervals, 96);
  });

  it("builds the Carbon Intensity URL and skips malformed slots", async () => {
    let requestedUrl = "";
    const intervals = await loadGenerationIntervals(
      new Date("2026-04-11T00:00:00.000Z"),
      new Date("2026-04-11T01:00:00.000Z"),
      async (input) => {
        requestedUrl = String(input);
        return new Response(
          JSON.stringify({
            data: [
              {
                from: "2026-04-11T00:00Z",
                generationmix: [
                  { fuel: "biomass", perc: 5 },
                  { fuel: "nuclear", perc: 10 },
                  { fuel: "hydro", perc: 15 },
                  { fuel: "wind", perc: 30 },
                  { fuel: "solar", perc: 20 },
                  { fuel: "gas", perc: 20 },
                ],
              },
              { from: "not-a-date", generationmix: [] },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    );

    assert.match(
      requestedUrl,
      /^https:\/\/api\.carbonintensity\.org\.uk\/generation\//,
    );
    assert.match(requestedUrl, /2026-04-11T00:30:00Z$/);
    assert.equal(intervals.length, 1);
    assert.equal(intervals[0].cleanEnergyPercentage, 80);
  });
});

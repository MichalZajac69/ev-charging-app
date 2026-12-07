import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "vitest";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app";
import type { GenerationLoader } from "../src/carbonIntensity";
import type { ReservationStore } from "../src/reservationStore";

const unusedReservationStore: ReservationStore = {
  async listChargers() {
    return [];
  },
  async listReservations() {
    return [];
  },
  async transaction() {
    throw new Error("Reservation routes are not used in this test.");
  },
  async deleteReservation() {
    return false;
  },
};

async function withServer(
  loadIntervals: GenerationLoader,
  run: (baseUrl: string) => Promise<void>,
) {
  const server = createApp({
    loadIntervals,
    reservations: unusedReservationStore,
  }).listen(0);
  await once(server, "listening");

  const address = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

describe("energy API endpoints", () => {
  it("returns 400 for a charging duration outside the supported range", async () => {
    let loaderCalled = false;
    await withServer(
      async () => {
        loaderCalled = true;
        return [];
      },
      async (baseUrl) => {
        const response = await fetch(
          `${baseUrl}/api/best-charging-window?hours=7`,
        );
        assert.equal(response.status, 400);
        assert.equal(loaderCalled, false);
      },
    );
  });

  it("returns a service-unavailable response instead of HTTP 500 on API failure", async () => {
    await withServer(
      async () => {
        throw new Error("upstream unavailable");
      },
      async (baseUrl) => {
        const response = await fetch(`${baseUrl}/api/energy-mix`);
        assert.equal(response.status, 503);
        assert.equal((await response.json()).code, "CARBON_API_UNAVAILABLE");
      },
    );
  });

  it("returns 503 when incomplete data contains no continuous charging window", async () => {
    await withServer(
      async () => [],
      async (baseUrl) => {
        const response = await fetch(
          `${baseUrl}/api/best-charging-window?hours=2`,
        );
        assert.equal(response.status, 503);
        assert.equal(
          (await response.json()).code,
          "INSUFFICIENT_FORECAST_DATA",
        );
      },
    );
  });
});

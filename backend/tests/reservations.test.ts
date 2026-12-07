import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "vitest";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app";
import type {
  ChargerRecord,
  NewReservation,
  ReservationStore,
  ReservationTransaction,
  ReservationWithCharger,
} from "../src/reservationStore";

const startTime = "2030-05-10T10:00:00.000Z";
const chargerFixtures: ChargerRecord[] = [
  {
    id: "charger-1",
    name: "Central",
    location: "London",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  },
  {
    id: "charger-2",
    name: "North",
    location: "Manchester",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  },
];

function createMemoryStore(): ReservationStore & { transactionCount: number } {
  const chargers = new Map(chargerFixtures.map((charger) => [charger.id, charger]));
  const saved = new Map<string, ReservationWithCharger>();
  let nextId = 1;
  const store: ReservationStore & { transactionCount: number } = {
    transactionCount: 0,
    async listChargers() {
      return [...chargers.values()].sort((a, b) => a.name.localeCompare(b.name));
    },
    async listReservations() {
      return [...saved.values()].sort(
        (a, b) => a.startTime.getTime() - b.startTime.getTime(),
      );
    },
    async transaction<T>(
      work: (transaction: ReservationTransaction) => Promise<T>,
    ) {
      store.transactionCount += 1;
      return work({
        async lockCharger() {},
        async chargerExists(chargerId) {
          return chargers.has(chargerId);
        },
        async hasOverlap(reservation) {
          return [...saved.values()].some(
            (existing) =>
              existing.chargerId === reservation.chargerId &&
              existing.startTime < reservation.endTime &&
              existing.endTime > reservation.startTime,
          );
        },
        async createReservation(reservation: NewReservation) {
          const charger = chargers.get(reservation.chargerId);
          assert.ok(charger);
          const created: ReservationWithCharger = {
            id: `reservation-${nextId++}`,
            ...reservation,
            charger,
            createdAt: new Date(),
          };
          saved.set(created.id, created);
          return created;
        },
      });
    },
    async deleteReservation(id) {
      return saved.delete(id);
    },
  };
  return store;
}

async function withServer(
  store: ReservationStore,
  run: (baseUrl: string) => Promise<void>,
) {
  const server = createApp({ reservations: store }).listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

async function postReservation(
  baseUrl: string,
  input: Record<string, unknown>,
) {
  return fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

describe("charger reservation endpoints", () => {
  it("lists chargers and chronological reservations with their chargers", async () => {
    const store = createMemoryStore();
    await withServer(store, async (baseUrl) => {
      const chargerResponse = await fetch(`${baseUrl}/api/chargers`);
      assert.equal(chargerResponse.status, 200);
      assert.equal((await chargerResponse.json()).length, 2);

      await postReservation(baseUrl, {
        chargerId: "charger-1",
        startTime: "2030-05-10T12:00:00.000Z",
        hours: 1,
      });
      await postReservation(baseUrl, {
        chargerId: "charger-2",
        startTime,
        hours: 1,
      });

      const response = await fetch(`${baseUrl}/api/reservations`);
      const reservations = await response.json();
      assert.equal(response.status, 200);
      assert.equal(reservations.length, 2);
      assert.equal(reservations[0].charger.id, "charger-2");
      assert.equal(reservations[1].charger.id, "charger-1");
    });
  });

  it("rejects reservations in the past with a Polish message", async () => {
    const store = createMemoryStore();
    await withServer(store, async (baseUrl) => {
      const response = await postReservation(baseUrl, {
        chargerId: "charger-1",
        startTime: "2020-05-10T10:00:00.000Z",
        hours: 1,
      });
      const body = await response.json();
      assert.equal(response.status, 400);
      assert.match(body.error, /przeszłości/);
      assert.equal(store.transactionCount, 0);
    });
  });

  it("accepts only whole-hour durations from one through six", async () => {
    const store = createMemoryStore();
    await withServer(store, async (baseUrl) => {
      for (const hours of [0, 7, 1.5, "2"]) {
        const response = await postReservation(baseUrl, {
          chargerId: "charger-1",
          startTime,
          hours,
        });
        assert.equal(response.status, 400);
      }

      const minimum = await postReservation(baseUrl, {
        chargerId: "charger-1",
        startTime,
        hours: 1,
      });
      assert.equal(minimum.status, 201);

      const maximum = await postReservation(baseUrl, {
        chargerId: "charger-2",
        startTime,
        hours: 6,
      });
      assert.equal(maximum.status, 201);
      const result = await maximum.json();
      assert.equal(result.endTime, "2030-05-10T16:00:00.000Z");
    });
  });

  it("returns 409 for overlapping reservations on the same charger", async () => {
    const store = createMemoryStore();
    await withServer(store, async (baseUrl) => {
      const first = await postReservation(baseUrl, {
        chargerId: "charger-1",
        startTime,
        hours: 2,
      });
      assert.equal(first.status, 201);

      const overlapping = await postReservation(baseUrl, {
        chargerId: "charger-1",
        startTime: "2030-05-10T11:00:00.000Z",
        hours: 1,
      });
      const body = await overlapping.json();
      assert.equal(overlapping.status, 409);
      assert.match(body.error, /ładowarka jest już zajęta/);
      assert.equal(store.transactionCount, 2);
    });
  });

  it("allows identical time slots on different chargers", async () => {
    const store = createMemoryStore();
    await withServer(store, async (baseUrl) => {
      const first = await postReservation(baseUrl, {
        chargerId: "charger-1",
        startTime,
        hours: 2,
      });
      const second = await postReservation(baseUrl, {
        chargerId: "charger-2",
        startTime,
        hours: 2,
      });
      assert.equal(first.status, 201);
      assert.equal(second.status, 201);
    });
  });

  it("returns 404 for an unknown charger and cancels existing reservations", async () => {
    const store = createMemoryStore();
    await withServer(store, async (baseUrl) => {
      const unknownCharger = await postReservation(baseUrl, {
        chargerId: "missing",
        startTime,
        hours: 1,
      });
      assert.equal(unknownCharger.status, 404);

      const created = await postReservation(baseUrl, {
        chargerId: "charger-1",
        startTime,
        hours: 1,
      });
      const reservation = await created.json();

      const deleted = await fetch(
        `${baseUrl}/api/reservations/${reservation.id}`,
        { method: "DELETE" },
      );
      assert.equal(deleted.status, 204);

      const missing = await fetch(
        `${baseUrl}/api/reservations/${reservation.id}`,
        { method: "DELETE" },
      );
      assert.equal(missing.status, 404);
      assert.deepEqual(await (await fetch(`${baseUrl}/api/reservations`)).json(), []);
    });
  });
});

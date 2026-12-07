import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

const THEME_STORAGE_KEY = "zielona-trasa-theme";
const CHARGERS = [
  {
    id: "charger-1",
    name: "Bristol Harbour",
    location: "Harbourside, Bristol",
  },
  {
    id: "charger-2",
    name: "Edinburgh West",
    location: "Haymarket, Edinburgh",
  },
];

type MockReservation = {
  id: string;
  chargerId: string;
  startTime: string;
  endTime: string;
  charger: (typeof CHARGERS)[number];
};

const ENERGY_MIX = {
  timezone: "UTC",
  days: [
    {
      date: "2030-05-10",
      sourceAverages: { wind: 20, gas: 60, nuclear: 20 },
      cleanEnergyPercentage: 40,
      availableIntervals: 48,
      expectedIntervals: 48,
      missingIntervals: 0,
    },
    {
      date: "2030-05-11",
      sourceAverages: { wind: 35, gas: 45, nuclear: 20 },
      cleanEnergyPercentage: 55,
      availableIntervals: 48,
      expectedIntervals: 48,
      missingIntervals: 0,
    },
    {
      date: "2030-05-12",
      sourceAverages: { wind: 62, gas: 18, nuclear: 20 },
      cleanEnergyPercentage: 82,
      availableIntervals: 24,
      expectedIntervals: 48,
      missingIntervals: 24,
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function makeWindow(hours: number) {
  const startTime = "2030-05-10T10:00:00.000Z";
  return {
    available: true,
    hours,
    startTime,
    endTime: new Date(
      new Date(startTime).getTime() + hours * 60 * 60 * 1000,
    ).toISOString(),
    averageCleanEnergyPercentage: hours === 5 ? 85.3 : 72.4,
    coverage: {
      availableIntervals: 96,
      expectedIntervals: 96,
      missingIntervals: 0,
    },
  };
}

let reservations: MockReservation[];
let conflictOnCreate: boolean;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  reservations = [];
  conflictOnCreate = false;

  const storedValues = new Map<string, string>();
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(
    (key) => storedValues.get(key) ?? null,
  );
  vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => {
    storedValues.set(key, value);
  });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation((key) => {
    storedValues.delete(key);
  });
  vi.spyOn(Storage.prototype, "clear").mockImplementation(() => {
    storedValues.clear();
  });
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((media: string) => ({
      matches: false,
      media,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );

  fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input), "http://localhost");
      const path = `${url.pathname}${url.search}`;

      if (path === "/api/energy-mix") return jsonResponse(ENERGY_MIX);
      if (path === "/api/chargers") return jsonResponse(CHARGERS);
      if (path === "/api/reservations" && (!init || init.method === "GET")) {
        return jsonResponse(reservations);
      }

      if (path.startsWith("/api/best-charging-window")) {
        return jsonResponse(makeWindow(Number(url.searchParams.get("hours"))));
      }

      if (path === "/api/reservations" && init?.method === "POST") {
        if (conflictOnCreate) {
          return jsonResponse(
            {
              error: "Wybrana ładowarka jest już zajęta w tym terminie.",
              code: "CHARGER_UNAVAILABLE",
            },
            409,
          );
        }

        const request = JSON.parse(String(init.body)) as {
          chargerId: string;
          startTime: string;
          hours: number;
        };
        const charger = CHARGERS.find(({ id }) => id === request.chargerId);
        if (!charger) return jsonResponse({ error: "Not found" }, 404);

        const created: MockReservation = {
          id: "reservation-1",
          chargerId: request.chargerId,
          startTime: request.startTime,
          endTime: new Date(
            new Date(request.startTime).getTime() +
              request.hours * 60 * 60 * 1000,
          ).toISOString(),
          charger,
        };
        reservations = [...reservations, created];
        return jsonResponse(created, 201);
      }

      if (path.startsWith("/api/reservations/") && init?.method === "DELETE") {
        const id = decodeURIComponent(path.slice("/api/reservations/".length));
        reservations = reservations.filter((reservation) => reservation.id !== id);
        return jsonResponse(null, 204);
      }

      throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${path}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderAt(view: "start" | "energia" | "okno" | "rezerwacje") {
  window.history.replaceState({}, "", view === "start" ? "/" : `/#${view}`);
  return render(<App />);
}

describe("widoki i przepływy Zielonej Trasy", () => {
  it("pokazuje miks trzech dni, najczystszy dzień i niepełną prognozę", async () => {
    renderAt("energia");

    expect(await screen.findByText("Dziś")).toBeInTheDocument();
    expect(screen.getByText("Jutro")).toBeInTheDocument();
    expect(screen.getByText("Pojutrze")).toBeInTheDocument();
    expect(document.querySelectorAll(".energy-card")).toHaveLength(3);
    expect(screen.getByText("✳ Najczystszy")).toBeInTheDocument();
    expect(screen.getByText("82%")).toBeInTheDocument();
    expect(
      screen.getByText(/Dane częściowe · 24\/48 przedziałów 30 min/),
    ).toBeInTheDocument();
  });

  it("aktualizuje najlepsze okno i przenosi wybrany termin do rezerwacji", async () => {
    const user = userEvent.setup();
    renderAt("okno");

    expect(await screen.findByText("72,4%")).toBeInTheDocument();
    const initialWindowTimes = document.querySelector(".window-times")?.textContent;
    await user.click(screen.getByRole("button", { name: /5\s*h/ }));
    expect(await screen.findByText("85,3%")).toBeInTheDocument();
    expect(document.querySelector(".window-times")?.textContent).not.toBe(
      initialWindowTimes,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/best-charging-window?hours=5"),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    await user.click(
      screen.getByRole("button", {
        name: "Użyj tego terminu w rezerwacji",
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "Zaplanuj postój." }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe("#rezerwacje");
    const expectedStart = new Date("2030-05-10T10:00:00.000Z");
    const expectedLocalStart = new Date(
      expectedStart.getTime() - expectedStart.getTimezoneOffset() * 60_000,
    )
      .toISOString()
      .slice(0, 16);
    expect(screen.getByLabelText("Data i godzina")).toHaveValue(
      expectedLocalStart,
    );
    expect(
      screen.getByRole("combobox", { name: "Czas ładowania" }),
    ).toHaveValue("5");
  });

  it("tworzy rezerwację, pokazuje ją na osi czasu i usuwa po anulowaniu", async () => {
    const user = userEvent.setup();
    renderAt("rezerwacje");

    await screen.findByRole("option", { name: /Bristol Harbour/ });
    await user.click(
      screen.getByRole("button", { name: "Potwierdź rezerwację" }),
    );

    expect(await screen.findByText("Rezerwacja została zapisana.")).toBeInTheDocument();
    expect(
      await screen.findByText("Bristol Harbour", { selector: ".reservation-details strong" }),
    ).toBeInTheDocument();
    expect(document.querySelector(".timeline-booking")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: /Anuluj rezerwację: Bristol Harbour/,
      }),
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3000/api/reservations/reservation-1",
        { method: "DELETE" },
      );
      expect(document.querySelector(".reservation-item")).not.toBeInTheDocument();
    });
    expect(await screen.findByText("Twój kalendarz jest wolny")).toBeInTheDocument();
  });

  it("pokazuje czytelny polski komunikat przy konflikcie 409", async () => {
    const user = userEvent.setup();
    conflictOnCreate = true;
    renderAt("rezerwacje");

    await screen.findByRole("option", { name: /Bristol Harbour/ });
    await user.click(
      screen.getByRole("button", { name: "Potwierdź rezerwację" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Wybrana ładowarka jest już zajęta w tym terminie.",
    );
    expect(document.querySelector(".reservation-item")).not.toBeInTheDocument();
  });

  it("przełącza motyw i zapisuje wybór w localStorage", async () => {
    const user = userEvent.setup();
    renderAt("start");

    const themeButton = screen.getByRole("button", {
      name: "Przełącz tryb kolorów",
    });
    await waitFor(() => {
      expect(document.documentElement).toHaveAttribute("data-theme", "light");
    });

    await user.click(themeButton);

    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(themeButton).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(Storage.prototype.setItem).toHaveBeenCalledWith(
      THEME_STORAGE_KEY,
      "dark",
    );
  });
});

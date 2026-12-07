# Zielona Trasa

## Wdrożenie online — Live Demo

- **Frontend:** https://ev-charging-app-gold-one.vercel.app/
- **Backend API:** https://zielona-trasa-api.onrender.com

## Opis aplikacji

Zielona Trasa pomaga zaplanować ładowanie samochodu elektrycznego wtedy, gdy miks energetyczny jest czystszy. Aplikacja pobiera prognozy brytyjskiej produkcji energii z publicznego [UK Carbon Intensity API](https://api.carbonintensity.org.uk/generation/), a rezerwacje ładowarek zapisuje w PostgreSQL.

## Funkcje

- **Miks energetyczny na 3 dni** — średni udział źródeł energii dla dziś, jutra i pojutrza, pokazany na wykresach kołowych; wyróżniony jest udział czystej energii.
- **Najlepszy czas ładowania** — kalkulator wyszukuje najczystsze okno dla ładowania trwającego od 1 do 6 pełnych godzin. Analizuje prognozę w interwałach 30-minutowych, uwzględnia przejście przez północ i oznacza niepełne dane.
- **Rezerwacje ładowarek** — trwały zapis w PostgreSQL, lista rezerwacji i harmonogram zajętości. Transakcyjna blokada dla wybranej ładowarki zapobiega kolizjom; konflikt terminu zwraca `409 Conflict`.
- **Nawigacja zakładkowa** — osobne widoki: Start, Energia, Najlepszy czas i Rezerwacje.

## Stos technologiczny

Repozytorium jest monorepo z dwoma niezależnymi projektami i własnymi zależnościami:

| Katalog | Technologie |
| --- | --- |
| `backend/` | Node.js, Express 5, TypeScript, Prisma, PostgreSQL (w tym Neon), Vitest |
| `frontend/` | React, TypeScript, Vite, Tailwind CSS |

## Decyzje projektowe

- **Monorepo z osobnym `backend/` i `frontend/`:** każda część ma własne zależności, komendy i odpowiedzialność, a wspólne repozytorium ułatwia rozwój i uruchomienie kompletnej aplikacji.
- **PostgreSQL w Neon i Prisma:** rezerwacje oraz ładowarki są relacyjnymi danymi z kluczem obcym i wymaganiami trwałości. Prisma zapewnia typowany dostęp do modeli i transakcji, a Neon udostępnia zarządzany PostgreSQL.
- **Blokada kolizji w transakcji bazodanowej:** utworzenie rezerwacji blokuje konkretną ładowarkę w zakresie transakcji, a następnie sprawdza nakładanie terminów i zapisuje rekord. Równoczesne żądania dla tej samej ładowarki są serializowane, natomiast inne ładowarki pozostają niezależne; konflikt zwraca `409`.
- **Odporność na prognozy Carbon Intensity API:** kalkulator pracuje na slotach 30-minutowych i dopuszcza okna przekraczające północ. Brakujące sloty nie są traktowane jako kompletna prognoza; odpowiedzi wskazują pokrycie danych, a niedostępność API lub brak pełnego okna zwracają `503`.
- **Osobne widoki zakładkowe:** Start, Energia, Najlepszy czas i Rezerwacje renderują osobne widoki, ale stan React pozostaje w pamięci podczas przełączania zakładek. Pozwala to zachować wprowadzone dane i uniknąć ponownego pobierania danych przy samym przełączaniu.

## Dodatki i usprawnienia

- Tryb jasny i ciemny z wykrywaniem preferencji systemowej oraz zapamiętywaniem wyboru w `localStorage`.
- Przeniesienie najlepszego terminu i czasu ładowania do formularza jednym kliknięciem.
- Siedmiodniowa oś czasu zajętości ładowarek.
- Jawne oznaczanie niepełnych danych prognozy wraz z liczbą dostępnych i oczekiwanych interwałów.

## Wymagania

- Node.js i npm
- Dostęp do bazy PostgreSQL. Możesz użyć lokalnego serwera PostgreSQL lub bazy w Neon.

## Konfiguracja

1. Skopiuj `backend/.env.example` do `backend/.env`.
2. W `backend/.env` ustaw `DATABASE_URL` na swój connection string PostgreSQL. Dla Neon użyj connection stringu z panelu Neon i zachowaj wymagane parametry SSL.
3. Opcjonalnie ustaw:
   - `PORT` — port backendu; domyślnie `3000`.
   - `FRONTEND_URL` — dozwolone źródło CORS; domyślnie `http://localhost:5173`.
4. Frontend domyślnie łączy się z `http://localhost:3000`. Jeśli backend działa pod innym adresem, utwórz `frontend/.env` i ustaw `VITE_API_URL`, na przykład:

   ```env
   VITE_API_URL=http://localhost:3000
   ```

`backend/.env` i `frontend/.env` nie są śledzone przez Git. Nie umieszczaj sekretów w kodzie ani w `VITE_API_URL`. Plik `backend/.env.example` zawiera wyłącznie przykładowe wartości.

## Uruchomienie lokalne

### 1. Instalacja zależności backendu

W katalogu głównym repozytorium:

```powershell
Set-Location backend
npm install
```

### 2. Przygotowanie bazy

Wciąż w `backend/`:

```powershell
npm run db:generate
npm run db:migrate
npm run db:seed
```

Migracje tworzą tabele `Charger` i `Reservation`. Seed dodaje cztery przykładowe ładowarki.

### 3. Uruchomienie backendu

W `backend/`:

```powershell
npm run dev
```

API będzie dostępne domyślnie pod `http://localhost:3000`.

### 4. Instalacja i uruchomienie frontendu

Otwórz drugie okno terminala w katalogu głównym repozytorium:

```powershell
Set-Location frontend
npm install
npm run dev
```

Otwórz adres Vite wyświetlony w terminalu (domyślnie `http://localhost:5173`).

## Endpointy API

Wszystkie endpointy są zdefiniowane w `backend/src/app.ts`.

| Metoda i ścieżka | Opis |
| --- | --- |
| `GET /health` | Stan backendu, np. `{"status":"ok"}`. |
| `GET /api/chargers` | Lista ładowarek. |
| `GET /api/reservations` | Lista rezerwacji wraz z przypisaną ładowarką. |
| `POST /api/reservations` | Tworzy rezerwację. Wymaga JSON z `chargerId`, `startTime` w formacie ISO 8601 ze strefą czasową oraz całkowitym `hours` od 1 do 6. Zwraca `201`; walidacja `400`, brak ładowarki `404`, kolizja terminu tej samej ładowarki `409`. |
| `DELETE /api/reservations/:id` | Usuwa rezerwację; zwraca `204` lub `404`, jeśli jej nie ma. |
| `GET /api/energy-mix` | Średni miks energetyczny i udział czystej energii dla trzech dni w strefie UTC. |
| `GET /api/best-charging-window?hours=3` | Najlepsze okno ładowania. Parametr `hours` przyjmuje pełne wartości od `1` do `6`; błędna wartość zwraca `400`. Niepełna prognoza bez dostępnego pełnego okna lub niedostępność Carbon Intensity API zwraca `503`. |

Przykładowe ciało `POST /api/reservations`:

```json
{
  "chargerId": "id-ladowarki",
  "startTime": "2030-05-10T10:00:00.000Z",
  "hours": 2
}
```

## Testy i buildy

### Strategia testowania

- **Backend (Vitest):** testy logiki miksu sprawdzają agregację źródeł i interwały 30-minutowe, wyszukiwanie okna przechodzącego przez północ oraz zachowanie przy brakujących slotach. Testy tras weryfikują odpowiedzi `503` przy awarii API lub braku kompletnego okna. Testy rezerwacji sprawdzają walidację, `409` dla kolizji tej samej ładowarki i dopuszczenie równoległego terminu na innej ładowarce. Rezerwacje są testowane przez magazyn in-memory, więc testy nie zmieniają danych Neon.
- **Frontend (Vitest, Testing Library, `jsdom`):** testy używają mocków `fetch` i `localStorage`, aby bez usług zewnętrznych weryfikować kluczowe ścieżki użytkownika: trzydniowy miks i częściowe dane, aktualizację okna oraz przeniesienie wybranego terminu do formularza, utworzenie i anulowanie rezerwacji, obsługę `409` oraz przełączanie i zapamiętywanie motywu.
- **Buildy:** build backendu uruchamia TypeScript, a build frontendu kontroluje typy TypeScript i tworzy produkcyjny pakiet Vite.

### Uruchamianie testów i buildów

```powershell
# Testy backendu (Vitest)
Set-Location backend
npm test

# Build backendu
npm run build

# Build frontendu (TypeScript i Vite)
Set-Location ..\frontend
npm test
npm run build
```

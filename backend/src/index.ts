import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { createApp } from "./app";
import { PrismaReservationStore } from "./reservationStore";

const port = Number(process.env.PORT ?? 3000);
const prisma = new PrismaClient();

createApp({ reservations: new PrismaReservationStore(prisma) }).listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});

import type { Prisma, PrismaClient } from "@prisma/client";

export type ChargerRecord = {
  id: string;
  name: string;
  location: string;
  createdAt: Date;
  updatedAt: Date;
};

export type ReservationWithCharger = {
  id: string;
  chargerId: string;
  startTime: Date;
  endTime: Date;
  createdAt: Date;
  charger: ChargerRecord;
};

export type NewReservation = {
  chargerId: string;
  startTime: Date;
  endTime: Date;
};

export interface ReservationTransaction {
  lockCharger(chargerId: string): Promise<void>;
  chargerExists(chargerId: string): Promise<boolean>;
  hasOverlap(reservation: NewReservation): Promise<boolean>;
  createReservation(
    reservation: NewReservation,
  ): Promise<ReservationWithCharger>;
}

export interface ReservationStore {
  listChargers(): Promise<ChargerRecord[]>;
  listReservations(): Promise<ReservationWithCharger[]>;
  transaction<T>(
    work: (transaction: ReservationTransaction) => Promise<T>,
  ): Promise<T>;
  deleteReservation(id: string): Promise<boolean>;
}

export class PrismaReservationStore implements ReservationStore {
  constructor(private readonly prisma: PrismaClient) {}

  listChargers(): Promise<ChargerRecord[]> {
    return this.prisma.charger.findMany({ orderBy: { name: "asc" } });
  }

  listReservations(): Promise<ReservationWithCharger[]> {
    return this.prisma.reservation.findMany({
      include: { charger: true },
      orderBy: { startTime: "asc" },
    });
  }

  transaction<T>(
    work: (transaction: ReservationTransaction) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (transaction) =>
      work({
        lockCharger: async (chargerId) => {
          await transaction.$queryRaw<Array<{ locked: number }>>`
            SELECT 1 AS locked
            FROM pg_advisory_xact_lock(hashtext(${chargerId}))
          `;
        },
        chargerExists: async (chargerId) =>
          (await transaction.charger.findUnique({
            where: { id: chargerId },
            select: { id: true },
          })) !== null,
        hasOverlap: async ({ chargerId, startTime, endTime }) =>
          (await transaction.reservation.findFirst({
            where: {
              chargerId,
              startTime: { lt: endTime },
              endTime: { gt: startTime },
            },
            select: { id: true },
          })) !== null,
        createReservation: ({ chargerId, startTime, endTime }) =>
          transaction.reservation.create({
            data: { chargerId, startTime, endTime },
            include: { charger: true },
          }),
      }),
    );
  }

  async deleteReservation(id: string): Promise<boolean> {
    const result = await this.prisma.reservation.deleteMany({
      where: { id },
    });
    return result.count > 0;
  }
}

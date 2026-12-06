import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const chargers = [
  { name: "London Central", location: "Westminster, London" },
  { name: "Manchester North", location: "Cheetham Hill, Manchester" },
  { name: "Bristol Harbour", location: "Harbourside, Bristol" },
  { name: "Edinburgh West", location: "Haymarket, Edinburgh" },
];

async function main() {
  for (const charger of chargers) {
    await prisma.charger.upsert({
      where: { name: charger.name },
      update: { location: charger.location },
      create: charger,
    });
  }
}

main()
  .catch((error: unknown) => {
    console.error("Failed to seed chargers:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

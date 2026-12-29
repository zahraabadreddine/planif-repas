import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { exigerAdmin } from "@/lib/auth/garde";
import { gererErreur, ErreurApi } from "@/lib/erreurs";

const schema = z.object({
  driverId: z.string().uuid(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await exigerAdmin();
    const { id } = await params;
    const body = schema.parse(await request.json());

    const commande = await prisma.deliveryOrder.findUnique({ where: { id } });
    if (!commande) throw new ErreurApi("INTROUVABLE");
    if (commande.status !== "pending" && commande.status !== "confirmed") {
      throw new ErreurApi("DONNEESINVALIDES", "Cette commande ne peut plus être assignée.");
    }

    const chauffeur = await prisma.driver.findUnique({ where: { id: body.driverId } });
    if (!chauffeur) throw new ErreurApi("INTROUVABLE", "Chauffeur introuvable.");

    const ancienChauffeurId = commande.driverId;

    await prisma.$transaction(async (tx) => {
      // Le filtre sur le statut évite d'assigner une commande annulée entre-temps
      const { count } = await tx.deliveryOrder.updateMany({
        where: { id, status: { in: ["pending", "confirmed"] } },
        data: { driverId: body.driverId, status: "confirmed" },
      });
      if (count !== 1) {
        throw new ErreurApi("DONNEESINVALIDES", "Cette commande ne peut plus être assignée.");
      }

      await tx.driver.update({
        where: { id: body.driverId },
        data: { status: "busy" },
      });

      // Remplacement : l'ancien chauffeur est libéré s'il n'a plus de course en cours
      if (ancienChauffeurId && ancienChauffeurId !== body.driverId) {
        const restantes = await tx.deliveryOrder.count({
          where: { driverId: ancienChauffeurId, status: { in: ["confirmed", "delivering"] } },
        });
        if (restantes === 0) {
          await tx.driver.updateMany({
            where: { id: ancienChauffeurId, status: "busy" },
            data: { status: "available" },
          });
        }
      }
    });

    return NextResponse.json({ id, status: "confirmed", driverId: body.driverId });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

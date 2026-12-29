import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { exigerAdmin } from "@/lib/auth/garde";
import { gererErreur, ErreurApi } from "@/lib/erreurs";

const schemaPatch = z.object({
  phone: z.string().min(6).optional(),
  commune: z.string().min(2).optional(),
  vehicle: z.string().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await exigerAdmin();
    const { id } = await params;
    const body = schemaPatch.parse(await request.json());

    const existant = await prisma.driver.findUnique({ where: { id } });
    if (!existant) throw new ErreurApi("INTROUVABLE");

    const updated = await prisma.driver.update({
      where: { id },
      data: body,
    });

    return NextResponse.json(updated);
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await exigerAdmin();
    const { id } = await params;

    const existant = await prisma.driver.findUnique({ where: { id } });
    if (!existant) throw new ErreurApi("INTROUVABLE");

    const enCours = await prisma.deliveryOrder.count({
      where: { driverId: id, status: { in: ["confirmed", "delivering"] } },
    });
    if (enCours > 0) {
      throw new ErreurApi(
        "DONNEESINVALIDES",
        "Ce chauffeur a une livraison en cours. Réassigne-la avant de le supprimer.",
      );
    }

    await prisma.$transaction([
      prisma.driver.delete({ where: { id } }),
      prisma.user.update({
        where: { id: existant.userId },
        data: { role: "user" },
      }),
    ]);

    return NextResponse.json({ ok: true });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

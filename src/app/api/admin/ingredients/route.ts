import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { exigerAdmin } from "@/lib/auth/garde";
import { gererErreur } from "@/lib/erreurs";
import { ingredientCreationSchema } from "@/lib/validation/admin";

export async function GET() {
  try {
    await exigerAdmin();
    const [ingredients, unites] = await Promise.all([
      prisma.ingredient.findMany({
        include: { units: true, defaultUnit: true },
        orderBy: { name: "asc" },
      }),
      // Unités utilisables avec tous les ingrédients : kg, g, cuillère…
      prisma.marketUnit.findMany({ where: { ingredientId: null }, orderBy: { label: "asc" } }),
    ]);
    return NextResponse.json({ ingredients, unites });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

export async function POST(requete: Request) {
  try {
    await exigerAdmin();
    const { unite, ...corps } = ingredientCreationSchema.parse(await requete.json());
    const ingredient = await prisma.$transaction(async (tx) => {
      const cree = await tx.ingredient.create({ data: corps });
      const propre = unite
        ? await tx.marketUnit.create({ data: { ...unite, ingredientId: cree.id } })
        : null;
      return tx.ingredient.update({
        where: { id: cree.id },
        data: { defaultUnitId: propre?.id ?? corps.defaultUnitId },
        include: { units: true, defaultUnit: true },
      });
    });
    return NextResponse.json({ ingredient }, { status: 201 });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

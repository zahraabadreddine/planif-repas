import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { exigerAdmin } from "@/lib/auth/garde";
import { gererErreur } from "@/lib/erreurs";
import { recetteCreationSchema } from "@/lib/validation/admin";

export async function GET() {
  try {
    await exigerAdmin();
    // Les plats propres à un foyer restent privés : l'administratrice ne voit que le catalogue
    const recettes = await prisma.recipe.findMany({
      where: { householdId: null },
      include: {
        ingredients: {
          include: { ingredient: true, unit: true },
        },
      },
      orderBy: { title: "asc" },
    });
    return NextResponse.json({ recipes: recettes });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

export async function POST(requete: Request) {
  try {
    await exigerAdmin();
    const corps = recetteCreationSchema.parse(await requete.json());
    const { ingredients, ...donnees } = corps;

    const recette = await prisma.$transaction(async (tx) => {
      const created = await tx.recipe.create({ data: donnees });
      await tx.recipeIngredient.createMany({
        data: ingredients.map((ing) => ({ ...ing, recipeId: created.id })),
      });
      return tx.recipe.findUnique({
        where: { id: created.id },
        include: {
          ingredients: {
            include: { ingredient: true, unit: true },
          },
        },
      });
    });

    return NextResponse.json({ recipe: recette }, { status: 201 });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

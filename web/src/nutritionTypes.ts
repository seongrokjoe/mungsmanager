import type { Ingredient, Props, State, Workshop } from './types'

export type NutritionBasis = 'raw' | 'cooked'

export interface Nutrients {
  energyKcal: number
  moistureG: number | null
  proteinG: number
  fatG: number
  nfeG: number
  fiberG: number
  ashG: number
  calciumMg: number
  phosphorusMg: number
}

export interface IngredientNutrition {
  source: string
  basis: NutritionBasis
  per100g: Nutrients
}

export interface NutritionIngredientRecord extends Ingredient {
  nutrition?: IngredientNutrition | null
}

export interface NutritionMenu {
  recipeId: string
  version: number
  name: string
  scale: number
  yield: number
  inputGrams: number
  cookedGrams: number
}

export interface NutritionIngredientLine {
  ingredientId: string
  name: string
  rawGrams: number
  inputGrams: number
  nutrition: IngredientNutrition | null
}

export interface MissingIngredient {
  ingredientId: string
  name: string
  inputGrams: number
  weightPercent: number
}

export interface NutritionReport {
  menus: NutritionMenu[]
  ingredients: NutritionIngredientLine[]
  rawGrams: number
  inputGrams: number
  cookedGrams: number
  rawTotal: Nutrients | null
  total: Nutrients | null
  per100g: Nutrients | null
  feedGrams: number | null
  perFeed: Nutrients | null
  proteinDmPercent: number | null
  fatDmPercent: number | null
  calciumPhosphorusRatio: number | null
  coveragePercent: number
  missingIngredients: MissingIngredient[]
  limitations: string[]
}

export interface NutritionWorkshop extends Omit<Workshop, 'ingredients'> {
  ingredients: NutritionIngredientRecord[]
}

export interface NutritionState extends Omit<State, 'workshop'> {
  workshop: NutritionWorkshop
}

export type NutritionProps = Props

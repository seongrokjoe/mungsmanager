import type { Ingredient, IngredientCategory } from './types'

// 계약 v11 재료 분류. 화면 표시 순서와 이름의 기준이다.
export const categoryOrder: IngredientCategory[] = ['meat', 'vegetable', 'grain', 'other']
export const categoryLabels: Record<IngredientCategory, string> = {
  meat: '육류·생선', vegetable: '채소·과일', grain: '곡물', other: '기타',
}
export const categoryOf = (i: Pick<Ingredient, 'category'> | undefined): IngredientCategory => i?.category ?? 'other'

export function groupByCategory<T>(items: T[], ingredient: (item: T) => Pick<Ingredient, 'category'> | undefined) {
  return categoryOrder
    .map(category => ({ category, label: categoryLabels[category], items: items.filter(item => categoryOf(ingredient(item)) === category) }))
    .filter(group => group.items.length > 0)
}
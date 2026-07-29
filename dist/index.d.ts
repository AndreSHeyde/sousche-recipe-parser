export type RecipeInventoryTrackingMode = "amount" | "status";
export type RecipeInventoryStockStatus = "stocked" | "low" | "out";
export type RecipeIngredientStatus = "available" | "low" | "missing" | "insufficient";
export interface CustomRecipeInput {
    title: string;
    ingredientText: string;
    servings: number;
    targetServings: number;
}
export interface RecipeParserInventoryItem {
    itemId?: string;
    name: string;
    normalizedName?: string;
    trackingMode?: RecipeInventoryTrackingMode;
    quantity?: number;
    unit?: string;
    status?: RecipeInventoryStockStatus;
}
export interface RecipeIngredient {
    name: string;
    amount?: string;
    quantity?: number;
    unit?: string;
    status: RecipeIngredientStatus;
    inventoryItemId?: string;
    inventoryQuantity?: number;
    inventoryUnit?: string;
}
export interface CustomRecipeSuggestion {
    mealId: string;
    title: string;
    source: "custom";
    servings?: number;
    usedIngredientCount: number;
    missedIngredientCount: number;
    ingredients: RecipeIngredient[];
}
export declare function createCustomRecipeSuggestion(input: CustomRecipeInput, inventoryItems: RecipeParserInventoryItem[]): CustomRecipeSuggestion;
export declare function createCustomRecipeSuggestionFromIngredients({ title, servings, mealId, ingredients, inventoryItems }: {
    title: string;
    servings?: number;
    mealId?: string;
    ingredients: RecipeIngredient[];
    inventoryItems: RecipeParserInventoryItem[];
}): CustomRecipeSuggestion;
export declare function parseCustomIngredients(ingredientText: string, servings: number, targetServings: number): RecipeIngredient[];
export declare function normalizeRecipeIngredientName(name: string): string;

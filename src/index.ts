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

interface ParsedRecipeIngredient {
  name: string;
  amount?: string;
  quantity?: number;
  unit?: string;
}

export function createCustomRecipeSuggestion(
  input: CustomRecipeInput,
  inventoryItems: RecipeParserInventoryItem[]
): CustomRecipeSuggestion {
  const ingredients = parseCustomIngredients(input.ingredientText, input.servings, input.targetServings);
  if (ingredients.length === 0) {
    throw new Error("ingredientText must include at least one ingredient line.");
  }

  return createCustomRecipeSuggestionFromIngredients({
    title: input.title,
    servings: input.targetServings,
    mealId: `custom-${createCustomMealSlug(input.title)}`,
    ingredients,
    inventoryItems
  });
}

export function createCustomRecipeSuggestionFromIngredients({
  title,
  servings,
  mealId = `custom-${createCustomMealSlug(title)}`,
  ingredients,
  inventoryItems
}: {
  title: string;
  servings?: number;
  mealId?: string;
  ingredients: RecipeIngredient[];
  inventoryItems: RecipeParserInventoryItem[];
}): CustomRecipeSuggestion {
  const evaluatedIngredients = ingredients.map((ingredient) =>
    evaluateCustomIngredient(
      {
        name: ingredient.name,
        amount: ingredient.amount,
        quantity: ingredient.quantity,
        unit: ingredient.unit
      },
      inventoryItems
    )
  );
  const usedIngredientCount = evaluatedIngredients.filter(
    (ingredient) => ingredient.status === "available" || ingredient.status === "low"
  ).length;
  const missedIngredientCount = evaluatedIngredients.filter(
    (ingredient) => ingredient.status === "missing" || ingredient.status === "insufficient"
  ).length;

  return {
    mealId,
    title,
    source: "custom",
    servings,
    usedIngredientCount,
    missedIngredientCount,
    ingredients: evaluatedIngredients
  };
}

export function parseCustomIngredients(
  ingredientText: string,
  servings: number,
  targetServings: number
): RecipeIngredient[] {
  const scale = targetServings / servings;
  return ingredientText
    .split(/\r?\n/)
    .map(cleanIngredientLine)
    .flatMap(segmentIngredientLine)
    .map((line) => evaluateParsedIngredient(parseCustomIngredientLine(line, scale)));
}

export function normalizeRecipeIngredientName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseCustomIngredientLine(line: string, scale: number): ParsedRecipeIngredient {
  const normalizedLine = replaceUnicodeFractions(line);
  const tokens = normalizedLine.split(/\s+/).filter(Boolean);
  const quantity = parseLeadingQuantity(tokens);

  if (!quantity) {
    const name = cleanIngredientName(normalizedLine);
    return {
      name: name || normalizedLine,
      amount: line
    };
  }

  let tokenIndex = quantity.consumedTokenCount;
  tokenIndex = skipParentheticalTokens(tokens, tokenIndex);

  const parsedUnit = parseParsedUnit(tokens, tokenIndex);
  const unit = parsedUnit?.unit ?? "count";
  if (parsedUnit) {
    tokenIndex += parsedUnit.consumedTokenCount;
  }

  tokenIndex = skipParentheticalTokens(tokens, tokenIndex);
  const name = cleanIngredientName(tokens.slice(tokenIndex).join(" "));
  const scaledQuantity = roundQuantity(quantity.value * scale);

  if (!name) {
    return {
      name: cleanIngredientName(line) || line,
      amount: line,
      quantity: scaledQuantity,
      unit
    };
  }

  return {
    name,
    amount: formatIngredientAmount(scaledQuantity, unit, name),
    quantity: scaledQuantity,
    unit
  };
}

function evaluateParsedIngredient(ingredient: ParsedRecipeIngredient): RecipeIngredient {
  return {
    name: titleCase(ingredient.name),
    amount: ingredient.amount,
    quantity: ingredient.quantity,
    unit: normalizeDisplayUnit(ingredient.unit),
    status: "missing"
  };
}

function evaluateCustomIngredient(
  ingredient: ParsedRecipeIngredient,
  inventoryItems: RecipeParserInventoryItem[]
): RecipeIngredient {
  const inventoryItem = inventoryItems.find((item) => inventoryItemMatchesIngredient(item, ingredient.name));
  return {
    name: titleCase(ingredient.name),
    amount:
      ingredient.quantity !== undefined && ingredient.unit
        ? formatIngredientAmount(ingredient.quantity, ingredient.unit, ingredient.name)
        : ingredient.amount,
    quantity: ingredient.quantity,
    unit: normalizeDisplayUnit(ingredient.unit),
    status: inventoryItem ? getInventoryAvailability(inventoryItem, ingredient) : "missing",
    inventoryItemId: inventoryItem?.itemId,
    inventoryQuantity: inventoryItem?.quantity,
    inventoryUnit: inventoryItem?.unit
  };
}

function inventoryItemMatchesIngredient(item: RecipeParserInventoryItem, ingredientName: string): boolean {
  const itemName = normalizeRecipeIngredientName(item.normalizedName ?? item.name);
  const normalizedIngredientName = normalizeRecipeIngredientName(ingredientName);
  if (!normalizedIngredientName) {
    return false;
  }

  if (normalizedIngredientName.includes(" and ")) {
    return itemName === normalizedIngredientName;
  }

  return (
    itemName === normalizedIngredientName ||
    itemName.includes(normalizedIngredientName) ||
    normalizedIngredientName.includes(itemName)
  );
}

function getInventoryAvailability(
  item: RecipeParserInventoryItem,
  ingredient?: ParsedRecipeIngredient
): RecipeIngredientStatus {
  if (item.trackingMode === "status") {
    if (item.status === "out") {
      return "missing";
    }

    return item.status === "low" ? "low" : "available";
  }

  if ((item.quantity ?? 0) <= 0) {
    return "missing";
  }

  if (ingredient && hasInsufficientComparableQuantity(item, ingredient)) {
    return "insufficient";
  }

  return "available";
}

function hasInsufficientComparableQuantity(item: RecipeParserInventoryItem, ingredient: ParsedRecipeIngredient): boolean {
  if (typeof ingredient.quantity !== "number" || typeof item.quantity !== "number") {
    return false;
  }

  const recipeQuantity = toComparableQuantity(ingredient.quantity, ingredient.unit);
  const inventoryQuantity = toComparableQuantity(item.quantity, item.unit);
  if (!recipeQuantity || !inventoryQuantity || recipeQuantity.family !== inventoryQuantity.family) {
    return false;
  }

  if (recipeQuantity.family === "exact" && recipeQuantity.unit !== inventoryQuantity.unit) {
    return false;
  }

  return inventoryQuantity.value < recipeQuantity.value;
}

function toComparableQuantity(
  quantity: number,
  unit: string | undefined
): { family: "exact" | "volume" | "weight"; unit: string; value: number } | undefined {
  const normalizedUnit = normalizeComparableUnit(unit);
  if (!normalizedUnit) {
    return undefined;
  }

  const weightFactors: Record<string, number> = {
    g: 1,
    kg: 1000,
    oz: 28.3495,
    lb: 453.592
  };
  const volumeFactors: Record<string, number> = {
    tsp: 4.92892,
    tbsp: 14.7868,
    "fl oz": 29.5735,
    cup: 236.588,
    pint: 473.176,
    quart: 946.353,
    gallon: 3785.41,
    ml: 1,
    l: 1000
  };

  if (weightFactors[normalizedUnit]) {
    return {
      family: "weight",
      unit: normalizedUnit,
      value: quantity * weightFactors[normalizedUnit]
    };
  }

  if (volumeFactors[normalizedUnit]) {
    return {
      family: "volume",
      unit: normalizedUnit,
      value: quantity * volumeFactors[normalizedUnit]
    };
  }

  return {
    family: "exact",
    unit: normalizedUnit,
    value: quantity
  };
}

function cleanIngredientLine(line: string): string {
  return line
    .trim()
    .replace(/^[-*\u2013\u2014]+\s+/, "")
    .replace(/^\u2022\s+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .replace(/^\[\s?[xX ]\]\s+/, "")
    .trim();
}

function segmentIngredientLine(line: string): string[] {
  const normalizedLine = normalizeIngredientLineStructure(line);
  const colonSegments = segmentColonLine(normalizedLine) ?? [normalizedLine];
  return colonSegments.flatMap((lineSegment) => {
    if (!lineSegment || isIngredientSeparator(lineSegment) || isIngredientSectionHeader(lineSegment)) {
      return [];
    }

    return segmentDescriptiveDashLine(lineSegment).flatMap(splitIngredientLineOnAnd).filter(Boolean);
  });
}

function normalizeIngredientLineStructure(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

function segmentColonLine(line: string): string[] | undefined {
  const colonIndex = line.indexOf(":");
  if (colonIndex < 0) {
    return undefined;
  }

  const beforeColon = line.slice(0, colonIndex).trim();
  const afterColon = line.slice(colonIndex + 1).trim();
  if (!afterColon) {
    return undefined;
  }

  if (beginsWithQuantity(afterColon)) {
    return [afterColon];
  }

  if (/^(to taste|as needed|optional)$/i.test(afterColon)) {
    return [beforeColon];
  }

  if (isIngredientSectionLabel(beforeColon)) {
    return [];
  }

  return undefined;
}

function segmentDescriptiveDashLine(line: string): string[] {
  const dashMatch = /\s+[-\u2013\u2014]{1,2}\s+/.exec(line);
  if (!dashMatch?.index) {
    return [stripTrailingPreparationNotes(line)];
  }

  const ingredientLabel = line.slice(0, dashMatch.index).trim();
  const description = line.slice(dashMatch.index + dashMatch[0].length).trim();
  const expandedGroup = expandIngredientGroupDescription(ingredientLabel, description);
  return expandedGroup.length > 0 ? expandedGroup : [ingredientLabel];
}

function expandIngredientGroupDescription(label: string, description: string): string[] {
  if (!isGenericIngredientGroup(label)) {
    return [];
  }

  const firstSentence = description.split(/[.!?]/)[0] ?? "";
  const listMatch = /\b(?:combination|blend|mix)\s+of\s+(.+)$/i.exec(firstSentence);
  if (!listMatch) {
    return [];
  }

  return listMatch[1]
    .replace(/\bplus\b/gi, ",")
    .replace(/\band\b/gi, ",")
    .split(",")
    .map((ingredient) => normalizeGroupedIngredientName(ingredient.trim(), label))
    .filter(Boolean);
}

function isGenericIngredientGroup(label: string): boolean {
  const normalizedLabel = normalizeRecipeIngredientName(cleanIngredientName(label));
  return (
    normalizedLabel === "pantry spices" ||
    normalizedLabel === "spices" ||
    normalizedLabel === "seasoning" ||
    normalizedLabel === "seasonings" ||
    normalizedLabel === "spice blend"
  );
}

function normalizeGroupedIngredientName(ingredient: string, label: string): string {
  const cleaned = cleanIngredientName(ingredient);
  if (!cleaned || cleaned.split(/\s+/).length > 3) {
    return "";
  }

  const normalized = normalizeRecipeIngredientName(cleaned);
  const normalizedLabel = normalizeRecipeIngredientName(label);
  if (normalizedLabel.includes("spice") && (normalized === "onion" || normalized === "garlic")) {
    return `${cleaned} powder`;
  }

  return cleaned;
}

function isIngredientSeparator(line: string): boolean {
  return /^[-_\s\u2013\u2014]+$/.test(line);
}

function isIngredientSectionHeader(line: string): boolean {
  return line.endsWith(":") && isIngredientSectionLabel(line.slice(0, -1));
}

function isIngredientSectionLabel(value: string): boolean {
  return value.trim().length > 0 && !/\d/.test(value) && value.trim().split(/\s+/).length <= 5;
}

function splitIngredientLineOnAnd(line: string): string[] {
  const parts = line
    .split(/\s+\band\b\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length < 2) {
    return [line];
  }

  if (parts.every(beginsWithQuantity)) {
    return parts;
  }

  if (parts.length === 2 && parts.every(isShortUnquantifiedIngredientName)) {
    return parts;
  }

  return [line];
}

function stripTrailingPreparationNotes(line: string): string {
  return line.replace(/\s+[-\u2013\u2014]{1,2}\s+.+$/, "").trim();
}

function beginsWithQuantity(line: string): boolean {
  const tokens = replaceUnicodeFractions(line).split(/\s+/).filter(Boolean);
  return Boolean(parseLeadingQuantity(tokens));
}

function isShortUnquantifiedIngredientName(value: string): boolean {
  return !beginsWithQuantity(value) && /^[a-z][a-z\s]+$/i.test(value) && value.trim().split(/\s+/).length <= 2;
}

function cleanIngredientName(name: string): string {
  return name
    .replace(/\([^)]*\)/g, " ")
    .split(",")[0]
    .replace(/^of\s+/i, "")
    .replace(/[.;:]$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function replaceUnicodeFractions(value: string): string {
  const fractions: Record<string, string> = {
    "\u00bc": " 1/4",
    "\u00bd": " 1/2",
    "\u00be": " 3/4",
    "\u2153": " 1/3",
    "\u2154": " 2/3",
    "\u215b": " 1/8",
    "\u215c": " 3/8",
    "\u215d": " 5/8",
    "\u215e": " 7/8"
  };

  return value.replace(/[\u00bc\u00bd\u00be\u2153\u2154\u215b\u215c\u215d\u215e]/g, (fraction) => fractions[fraction] ?? fraction);
}

function parseLeadingQuantity(tokens: string[]): { value: number; consumedTokenCount: number } | undefined {
  const first = parseQuantityToken(tokens[0]);
  if (first === undefined) {
    return undefined;
  }

  const second = parseQuantityToken(tokens[1]);
  if (second !== undefined && /^\d+$/.test(tokens[0] ?? "") && /^\d+\/\d+$/.test(tokens[1] ?? "")) {
    return {
      value: first + second,
      consumedTokenCount: 2
    };
  }

  return {
    value: first,
    consumedTokenCount: 1
  };
}

function parseQuantityToken(token: string | undefined): number | undefined {
  const normalized = token?.replace(/^[~\u2248]/, "").replace(/,$/, "");
  if (!normalized) {
    return undefined;
  }

  if (/^\d+(\.\d+)?$/.test(normalized) || /^\.\d+$/.test(normalized)) {
    return Number(normalized);
  }

  const fractionMatch = /^(\d+)\/(\d+)$/.exec(normalized);
  if (!fractionMatch) {
    return undefined;
  }

  const numerator = Number(fractionMatch[1]);
  const denominator = Number(fractionMatch[2]);
  return denominator > 0 ? numerator / denominator : undefined;
}

function skipParentheticalTokens(tokens: string[], startIndex: number): number {
  let index = startIndex;
  while (tokens[index]?.startsWith("(")) {
    do {
      index += 1;
    } while (index < tokens.length && !tokens[index - 1]?.endsWith(")"));
  }

  return index;
}

function parseParsedUnit(tokens: string[], startIndex: number): { unit: string; consumedTokenCount: number } | undefined {
  const twoTokenUnit = normalizeParsedUnit([tokens[startIndex], tokens[startIndex + 1]].filter(Boolean).join(" "));
  if (twoTokenUnit) {
    return {
      unit: twoTokenUnit,
      consumedTokenCount: 2
    };
  }

  const oneTokenUnit = normalizeParsedUnit(tokens[startIndex]);
  if (!oneTokenUnit) {
    return undefined;
  }

  return {
    unit: oneTokenUnit,
    consumedTokenCount: 1
  };
}

function normalizeParsedUnit(unit: string | undefined): string | undefined {
  const normalized = normalizeUnit(unit);
  if (!normalized) {
    return undefined;
  }

  const aliases: Record<string, string> = {
    bag: "bag",
    bags: "bag",
    bottle: "bottle",
    bottles: "bottle",
    box: "box",
    boxes: "box",
    bunch: "bunch",
    bunches: "bunch",
    can: "can",
    cans: "can",
    carton: "carton",
    cartons: "carton",
    clove: "clove",
    cloves: "clove",
    cup: "cup",
    cups: "cup",
    "fl oz": "fl oz",
    "fluid ounce": "fl oz",
    "fluid ounces": "fl oz",
    g: "g",
    gallon: "gallon",
    gallons: "gallon",
    gram: "g",
    grams: "g",
    head: "head",
    heads: "head",
    jar: "jar",
    jars: "jar",
    kg: "kg",
    kilogram: "kg",
    kilograms: "kg",
    l: "l",
    liter: "l",
    liters: "l",
    litre: "l",
    litres: "l",
    lb: "lb",
    lbs: "lb",
    milliliter: "ml",
    milliliters: "ml",
    millilitre: "ml",
    millilitres: "ml",
    ml: "ml",
    ounce: "oz",
    ounces: "oz",
    oz: "oz",
    package: "package",
    packages: "package",
    pint: "pint",
    pints: "pint",
    pound: "lb",
    pounds: "lb",
    quart: "quart",
    quarts: "quart",
    slice: "count",
    slices: "count",
    stalk: "stalk",
    stalks: "stalk",
    stick: "stick",
    sticks: "stick",
    tablespoon: "tbsp",
    tablespoons: "tbsp",
    tbsp: "tbsp",
    teaspoon: "tsp",
    teaspoons: "tsp",
    tsp: "tsp"
  };

  return aliases[normalized];
}

function normalizeComparableUnit(unit: string | undefined): string | undefined {
  const normalized = normalizeUnit(unit);
  if (!normalized) {
    return "count";
  }

  return normalizeParsedUnit(normalized) ?? countUnitAliases[normalized] ?? undefined;
}

function normalizeDisplayUnit(unit: string | undefined): string | undefined {
  const normalized = normalizeUnit(unit);
  if (!normalized) {
    return undefined;
  }

  return normalizeComparableUnit(normalized) ?? normalized;
}

const countUnitAliases: Record<string, string> = {
  count: "count",
  each: "count",
  egg: "count",
  eggs: "count",
  item: "count",
  items: "count",
  piece: "count",
  pieces: "count"
};

function normalizeUnit(unit: string | undefined): string {
  return (unit ?? "").trim().toLowerCase().replace(/[.,]$/, "");
}

function formatIngredientAmount(quantity: number, unit: string, name: string): string {
  const formattedQuantity = formatQuantity(quantity);
  if (unit === "count") {
    return `${formattedQuantity} ${name.toLowerCase()}`.trim();
  }

  return `${formattedQuantity} ${unit}`.trim();
}

function formatQuantity(quantity: number): string {
  if (Number.isInteger(quantity)) {
    return String(quantity);
  }

  return String(roundQuantity(quantity));
}

function roundQuantity(quantity: number): number {
  return Math.round(quantity * 100) / 100;
}

function createCustomMealSlug(title: string): string {
  return (
    normalizeRecipeIngredientName(title)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "recipe"
  );
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}

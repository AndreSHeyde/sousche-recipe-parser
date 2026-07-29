import { describe, expect, it } from "vitest";
import { createCustomRecipeSuggestion, parseCustomIngredients } from "../src/index";

describe("recipe parser", () => {
  it("parses prose-heavy website ingredient copy into likely real ingredients", () => {
    const ingredientText = [
      "Chicken breast \u2013 Yup, that cut of chicken that ends up in my trolley week after week despite publicly favouring thighs for flavour!",
      "",
      "Pantry spices \u2013 The ever reliable combination of paprika, onion, garlic, cumin powder plus salt and pepper. This is a lovely savoury blend with country vibes that gives the chicken a warm reddish tinge from the paprika and layers of flavour. Here are some substitution options:",
      "",
      "\u2013 Paprika: I use regular, but feel free to use smoky or spicy (if you can handle the heat!).",
      "\u2013 Onion and garlic powder: substitute with more of the other.",
      "\u2013 Cumin: coriander, thyme or other dried herb (crush between fingers to make a bit powdery).",
      "",
      "Flour (tiny amount) \u2013 I know it\u2019s one extra thing, but it\u2019s honestly worth it because it creates an awesome crust on the chicken.",
      "",
      "Butter \u2013 My cooking fat of choice. Because it\u2019s tastier than oil, and it is what makes this simple recipe so good."
    ].join("\n");

    const parsed = parseCustomIngredients(ingredientText, 4, 4);

    expect(parsed.map((ingredient) => ingredient.name)).toEqual([
      "Chicken Breast",
      "Paprika",
      "Onion Powder",
      "Garlic Powder",
      "Cumin Powder",
      "Salt",
      "Pepper",
      "Flour",
      "Butter"
    ]);
  });

  it("ignores separators and splits only safe and-phrases", () => {
    const parsed = parseCustomIngredients(
      ["--", "For the sauce:", "Dressing: 1 cup milk - warmed", "Salt and pepper", "1 cup onions and peppers", "2 tbsp butter and 1 tbsp oil"].join(
        "\n"
      ),
      2,
      4
    );

    expect(parsed).toMatchObject([
      { name: "Milk", amount: "2 cup", quantity: 2, unit: "cup" },
      { name: "Salt", amount: "Salt" },
      { name: "Pepper", amount: "pepper" },
      { name: "Onions And Peppers", amount: "2 cup", quantity: 2, unit: "cup" },
      { name: "Butter", amount: "4 tbsp", quantity: 4, unit: "tbsp" },
      { name: "Oil", amount: "2 tbsp", quantity: 2, unit: "tbsp" }
    ]);
  });

  it("evaluates parsed ingredients against inventory quantities", () => {
    const suggestion = createCustomRecipeSuggestion(
      {
        title: "Pantry Dinner",
        servings: 2,
        targetServings: 4,
        ingredientText: "1 cup milk\n2 eggs\nsalt and pepper"
      },
      [
        { itemId: "milk", name: "Milk", normalizedName: "milk", trackingMode: "amount", quantity: 1, unit: "pint" },
        { itemId: "eggs", name: "Eggs", normalizedName: "eggs", trackingMode: "amount", quantity: 1, unit: "count" },
        { itemId: "salt", name: "Salt", normalizedName: "salt", trackingMode: "status", status: "stocked" }
      ]
    );

    expect(suggestion).toMatchObject({
      mealId: "custom-pantry-dinner",
      usedIngredientCount: 2,
      missedIngredientCount: 2,
      ingredients: [
        { name: "Milk", quantity: 2, unit: "cup", status: "available", inventoryItemId: "milk" },
        { name: "Eggs", quantity: 4, unit: "count", status: "insufficient", inventoryItemId: "eggs" },
        { name: "Salt", status: "available", inventoryItemId: "salt" },
        { name: "Pepper", status: "missing" }
      ]
    });
  });
});

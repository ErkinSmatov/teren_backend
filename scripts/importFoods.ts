/**
 * Загрузка справочника продуктов в Convex.
 *
 *   npm run foods:import-fdc -- FoodData_Central_foundation.json
 *     выгрузка USDA FDC (JSON вида { "FoundationFoods": [ ... ] })
 *   npm run foods:import-snapshot -- documents.jsonl
 *     таблица foods из снапшота другого деплоймента (npx convex export)
 *
 * Пишет через действие foods/ingestFoods (известные продукты обновляет,
 * новые добавляет). Нужны CONVEX_URL и CONVEX_INGEST_TOKEN в .env.local.
 * Векторы потом досчитывает: npx convex run utils/backfillFoodEmbeddings
 */
import { createReadStream } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { config } from "dotenv";
import { chain } from "stream-chain";
import { parser } from "stream-json";
import { parser as jsonlParser } from "stream-json/jsonl/Parser.js";
import { pick } from "stream-json/filters/Pick.js";
import { streamArray } from "stream-json/streamers/StreamArray.js";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import fdcExtractMacros from "../lib/fdc/fdcExtractMacros";
import fdcExtractNutrients from "../lib/fdc/fdcExtractNutrients";
import { fdcFoodSchema, type FoodItem } from "../lib/fdc/fdcFood";

type NewFood = Omit<Doc<"foods">, "_id" | "_creationTime">;

const BATCH_SIZE = 300;

const DATA_TYPE = {
  Foundation: "Foundation",
  "SR Legacy": "Legacy",
  "Survey (FNDDS)": "Survey",
} as const;

function fromFdc(item: FoodItem): NewFood {
  return {
    identity: {
      source: "fdc",
      id: item.fdcId,
      dataType: DATA_TYPE[item.dataType],
    },
    name: { en: item.description },
    category: item.foodCategory && { en: item.foodCategory.description },
    macroNutrients: fdcExtractMacros(item),
    nutrients: fdcExtractNutrients(item),
    hasEmbedding: false,
  };
}

function fromSnapshot(row: Doc<"foods">): NewFood {
  const { _id, _creationTime, ...food } = row;
  return food;
}

/** Записи файла по одной, не читая файл в память целиком. */
async function* readFoods(mode: string, path: string): AsyncGenerator<NewFood> {
  if (mode === "snapshot") {
    for await (const { value } of chain([
      createReadStream(path),
      jsonlParser(),
    ])) {
      yield fromSnapshot(value as Doc<"foods">);
    }
    return;
  }
  // Единственный ключ верхнего уровня: FoundationFoods, SRLegacyFoods, ...
  const items = chain([
    createReadStream(path),
    parser(),
    pick({ filter: /^[^.]+$/ }),
    streamArray(),
  ]);
  for await (const { value } of items) {
    const parsed = fdcFoodSchema.safeParse(value);
    if (parsed.success) yield fromFdc(parsed.data);
    else console.warn("пропущена запись с неожиданной структурой");
  }
}

async function main() {
  const [mode, path] = process.argv.slice(2);
  if ((mode !== "fdc" && mode !== "snapshot") || !path) {
    throw new Error("usage: importFoods.ts fdc|snapshot <file>");
  }
  config({ path: ".env.local" });
  const url = process.env.CONVEX_URL;
  const token = process.env.CONVEX_INGEST_TOKEN;
  if (!url || !token) throw new Error("Set CONVEX_URL and CONVEX_INGEST_TOKEN");

  const client = new ConvexHttpClient(url);
  const total = { inserted: 0, updated: 0 };
  let batch: NewFood[] = [];

  const flush = async () => {
    if (batch.length === 0) return;
    const result = await client.action(api.foods.ingestFoods.default, {
      token,
      docs: batch,
    });
    batch = [];
    total.inserted += result.inserted;
    total.updated += result.updated;
    console.log(`добавлено ${total.inserted}, обновлено ${total.updated}`);
  };

  for await (const food of readFoods(mode, path)) {
    batch.push(food);
    if (batch.length >= BATCH_SIZE) await flush();
  }
  await flush();
  console.log("готово");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

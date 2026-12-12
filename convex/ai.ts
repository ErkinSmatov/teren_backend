import { createOpenRouter } from "@openrouter/ai-sdk-provider";

/** Все языковые модели идут через OpenRouter (ключ в env деплоймента). */
export const openrouter = createOpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY,
});

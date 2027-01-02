import type { WebSearchAdapter } from "../core/search.js";
import { TAVILY } from "./tavily.js";
import { ANYSEARCH, BRAVE_SEARCH, DEEPSEEK_SEARCH } from "./web-providers.js";

export const BUILT_IN_WEB_SEARCH_ADAPTERS: readonly WebSearchAdapter[] = Object.freeze([
  TAVILY, ANYSEARCH, DEEPSEEK_SEARCH, BRAVE_SEARCH,
]);

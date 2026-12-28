// ============================================================================
// FEATURE: Pre-built, free, zero-API-key tool presets for Tool Agents.
// All endpoints use HTTPS GET with standard query parameters so they work
// out of the box with lib/ai/tool-chat.ts and pass ssrf-guard.ts.
// ============================================================================

export type PrebuiltToolPreset = {
  id: string;
  name: string;
  label: string;
  category: string;
  provider: string;
  summary: string;
  method: "GET" | "POST";
  url: string;
  description: string;
  paramsSchema: Record<string, unknown>;
};

export const PREBUILT_TOOLS: PrebuiltToolPreset[] = [
  {
    id: "weather",
    name: "get_weather",
    label: "Live Weather",
    category: "Weather",
    provider: "Open-Meteo",
    summary: "Current temperature, wind speed, and conditions by coordinates.",
    method: "GET",
    url: "https://api.open-meteo.com/v1/forecast",
    description:
      "Get real-time current weather (temperature, wind speed, weather code) for any city or location by passing its latitude and longitude coordinates.",
    paramsSchema: {
      type: "object",
      properties: {
        latitude: {
          type: "number",
          description: "Latitude of the location (e.g. 28.6139 for New Delhi, 40.7128 for New York)",
        },
        longitude: {
          type: "number",
          description: "Longitude of the location (e.g. 77.2090 for New Delhi, -74.0060 for New York)",
        },
        current_weather: {
          type: "boolean",
          description: "Always set to true to fetch current weather conditions",
        },
      },
      required: ["latitude", "longitude", "current_weather"],
    },
  },
  {
    id: "geocoding",
    name: "find_coordinates",
    label: "City Geocoding",
    category: "Location",
    provider: "Open-Meteo",
    summary: "Convert any city or place name into latitude and longitude.",
    method: "GET",
    url: "https://geocoding-api.open-meteo.com/v1/search",
    description:
      "Look up latitude, longitude, country, and timezone for any city or place name. Pair this with get_weather when coordinates are unknown.",
    paramsSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "City or location name to search (e.g. Tokyo, Mumbai, London)",
        },
        count: {
          type: "number",
          description: "Maximum number of matching locations to return (default 3)",
        },
      },
      required: ["name"],
    },
  },
  {
    id: "currency",
    name: "convert_currency",
    label: "Currency Exchange",
    category: "Finance",
    provider: "Frankfurter",
    summary: "Real-time exchange rates and amount conversion between currencies.",
    method: "GET",
    url: "https://api.frankfurter.app/latest",
    description:
      "Convert an amount or get live exchange rates between world currencies using 3-letter ISO currency codes (e.g. USD, EUR, INR, GBP).",
    paramsSchema: {
      type: "object",
      properties: {
        amount: {
          type: "number",
          description: "Amount of money to convert (e.g. 100)",
        },
        from: {
          type: "string",
          description: "Source 3-letter ISO currency code (e.g. USD)",
        },
        to: {
          type: "string",
          description: "Target 3-letter ISO currency code (e.g. INR, EUR)",
        },
      },
      required: ["from", "to"],
    },
  },
  {
    id: "wikipedia",
    name: "search_wikipedia",
    label: "Wikipedia Search",
    category: "Knowledge",
    provider: "Wikipedia",
    summary: "Search encyclopedia articles and snippets on any topic.",
    method: "GET",
    url: "https://en.wikipedia.org/w/api.php",
    description:
      "Search English Wikipedia for factual information, definitions, historical events, and people. Always pass action='query', list='search', and format='json'.",
    paramsSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          description: "Must always be 'query'",
        },
        list: {
          type: "string",
          description: "Must always be 'search'",
        },
        format: {
          type: "string",
          description: "Must always be 'json'",
        },
        srsearch: {
          type: "string",
          description: "Topic or search query to look up on Wikipedia",
        },
        srlimit: {
          type: "number",
          description: "Number of results to return (e.g. 3)",
        },
      },
      required: ["action", "list", "format", "srsearch"],
    },
  },
  {
    id: "books",
    name: "search_books",
    label: "Book Search",
    category: "Knowledge",
    provider: "Open Library",
    summary: "Find books, authors, and publication years by title or topic.",
    method: "GET",
    url: "https://openlibrary.org/search.json",
    description:
      "Search Open Library for books by title, author, or subject. Returns matching titles, authors, and first publish year.",
    paramsSchema: {
      type: "object",
      properties: {
        q: {
          type: "string",
          description: "Book title, author name, or subject keyword",
        },
        limit: {
          type: "number",
          description: "Maximum number of books to return (e.g. 5)",
        },
      },
      required: ["q"],
    },
  },
  {
    id: "tech_news",
    name: "search_tech_news",
    label: "Tech News Search",
    category: "News",
    provider: "Hacker News",
    summary: "Search latest startups, AI, and engineering stories on HN.",
    method: "GET",
    url: "https://hn.algolia.com/api/v1/search",
    description:
      "Search Hacker News stories, tech news, software releases, and developer discussions for a given topic.",
    paramsSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Topic or keyword to search in tech news (e.g. Next.js, OpenAI)",
        },
        hitsPerPage: {
          type: "number",
          description: "Number of stories to return (e.g. 5)",
        },
      },
      required: ["query"],
    },
  },
];

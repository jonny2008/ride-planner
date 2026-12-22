// The AI services the rider can choose from. Prices, limits and data terms were checked on 22 December 2026
// and change often, so check them again before editing.
// `garmin` says whether data from Garmin, or any other connected service, may ever go there. It is false wherever a service, or a free plan of it,
// may train on what it is sent, because Garmin's terms don't allow that. The app can't see which plan a key is on.
export const PROVIDERS = [
  {
    id: 'groq', name: 'Groq', who: 'Groq', price: 'Free', model: 'openai/gpt-oss-120b', secret: 'groq', garmin: true,
    about: 'No card needed. Allows a limited number of messages a minute and a day.', data: 'Groq’s terms bar it from training on what you send. You need to be 18 or over.',
    keys: 'https://console.groq.com/keys', base: 'https://api.groq.com/openai/v1', turns: 8, extra: { max_completion_tokens: 2500, reasoning_effort: 'low' },
  },
  {
    id: 'gemini', name: 'Google Gemini', who: 'Google', price: 'Free', model: 'gemini-3.5-flash-lite', secret: 'gemini', garmin: false,
    about: 'No card needed. Google sets a daily limit for each account.', data: 'On the free plan Google may use what you send to improve its products and people may read it, except in the UK, EEA and Switzerland. You need to be 18 or over.',
    keys: 'https://aistudio.google.com/apikey', base: 'https://generativelanguage.googleapis.com/v1beta/openai', turns: 20, extra: { max_tokens: 8000, reasoning_effort: 'low' },
  },
  {
    id: 'openrouter', name: 'OpenRouter free models', who: 'OpenRouter', price: 'Free', model: 'openrouter/free', secret: 'openrouter', garmin: false,
    about: '50 messages a day. It picks a free model at random each time, so answers vary in quality.', data: 'Each message goes to whichever company runs the model it picks, and some may keep it or train on it.',
    keys: 'https://openrouter.ai/settings/keys', base: 'https://openrouter.ai/api/v1', check: '/key', turns: 12, extra: { max_tokens: 6000, provider: { require_parameters: true } },
  },
  {
    id: 'mistral', name: 'Mistral Small', who: 'Mistral', price: 'Free', model: 'mistral-small-latest', secret: 'mistral', garmin: false,
    about: 'A French company. Free on its trial plan, which needs a phone number but no card.', data: 'On the free plan Mistral may train on what you send.',
    keys: 'https://console.mistral.ai/api-keys', base: 'https://api.mistral.ai/v1', turns: 20, extra: { max_tokens: 4000 },
  },
  {
    id: 'claude-haiku', name: 'Claude Haiku 5.5', who: 'Claude', price: 'Under 1 US cent a message', model: 'claude-haiku-5-5', secret: 'anthropic', garmin: true, claude: true,
    about: 'You buy credit first, from 5 US dollars. A Claude subscription doesn’t cover it.', data: 'Anthropic doesn’t train on what you send through a key.',
    keys: 'https://platform.claude.com/settings/keys', turns: 20,
  },
  {
    id: 'openai', name: 'OpenAI GPT-6 Luna', who: 'OpenAI', price: 'Under 1 US cent a message', model: 'gpt-6-luna', secret: 'openai', garmin: true,
    about: 'You buy credit first. A ChatGPT subscription is separate.', data: 'OpenAI doesn’t train on what you send through a key unless you opt in.',
    keys: 'https://platform.openai.com/api-keys', base: 'https://api.openai.com/v1', turns: 20, extra: { max_completion_tokens: 8000, reasoning_effort: 'low', store: false },
  },
  {
    id: 'claude-opus', name: 'Claude Opus 5.6', who: 'Claude', price: 'Roughly 3 US cents a message', model: process.env.RIDE_PLANNER_MODEL || 'claude-opus-5-6', secret: 'anthropic', garmin: true, claude: true, opus: true,
    about: 'The strongest here and the dearest. Uses the same key and credit as Claude Haiku.', data: 'Anthropic doesn’t train on what you send through a key, but keeps it for 30 days for this model. If it declines a message, another Claude model answers.',
    keys: 'https://platform.claude.com/settings/keys', turns: 20,
  },
];
export const provider = id => PROVIDERS.find(p => p.id === id);

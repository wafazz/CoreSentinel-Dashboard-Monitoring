// Multi-AI Pricing table (USD per 1M tokens)
const PRICING = {
  // Anthropic Claude
  'claude-3-7-sonnet': { in: 3.0, out: 15.0, name: 'Claude 3.7 Sonnet', provider: 'claude' },
  'claude-3-7-sonnet-20250219': { in: 3.0, out: 15.0, name: 'Claude 3.7 Sonnet', provider: 'claude' },
  'claude-3-5-sonnet': { in: 3.0, out: 15.0, name: 'Claude 3.5 Sonnet', provider: 'claude' },
  'claude-3-5-sonnet-20241022': { in: 3.0, out: 15.0, name: 'Claude 3.5 Sonnet', provider: 'claude' },
  'claude-3-5-haiku': { in: 0.8, out: 4.0, name: 'Claude 3.5 Haiku', provider: 'claude' },
  'claude-3-5-haiku-20241022': { in: 0.8, out: 4.0, name: 'Claude 3.5 Haiku', provider: 'claude' },
  'claude-3-opus': { in: 15.0, out: 75.0, name: 'Claude 3 Opus', provider: 'claude' },
  'claude-opus-5': { in: 5.0, out: 25.0, name: 'Claude Opus 5', provider: 'claude' },
  'claude-opus-4-8': { in: 5.0, out: 25.0, name: 'Claude Opus 4.8', provider: 'claude' },
  'claude-opus-4-7': { in: 5.0, out: 25.0, name: 'Claude Opus 4.7', provider: 'claude' },
  'claude-opus-4-6': { in: 5.0, out: 25.0, name: 'Claude Opus 4.6', provider: 'claude' },
  'claude-opus-4-5': { in: 5.0, out: 25.0, name: 'Claude Opus 4.5', provider: 'claude' },
  'claude-sonnet-5': { in: 3.0, out: 15.0, name: 'Claude Sonnet 5', provider: 'claude' },
  'claude-sonnet-4-6': { in: 3.0, out: 15.0, name: 'Claude Sonnet 4.6', provider: 'claude' },
  'claude-sonnet-4-5': { in: 3.0, out: 15.0, name: 'Claude Sonnet 4.5', provider: 'claude' },
  'claude-haiku-4-5': { in: 1.0, out: 5.0, name: 'Claude Haiku 4.5', provider: 'claude' },
  'claude-fable-5': { in: 10.0, out: 50.0, name: 'Claude Fable 5', provider: 'claude' },
  'claude-mythos-5': { in: 10.0, out: 50.0, name: 'Claude Mythos 5', provider: 'claude' },

  // Google Gemini / Antigravity
  'gemini-3.7-flash': { in: 0.10, out: 0.40, name: 'Gemini 3.7 Flash', provider: 'gemini' },
  'gemini 3.7 flash': { in: 0.10, out: 0.40, name: 'Gemini 3.7 Flash', provider: 'gemini' },
  'gemini 3.7 flash (high)': { in: 0.10, out: 0.40, name: 'Gemini 3.7 Flash (High)', provider: 'gemini' },
  'gemini-3.7-pro': { in: 1.25, out: 5.0, name: 'Gemini 3.7 Pro', provider: 'gemini' },
  'gemini-2.5-pro': { in: 1.25, out: 5.0, name: 'Gemini 2.5 Pro', provider: 'gemini' },
  'gemini-2.5-flash': { in: 0.075, out: 0.30, name: 'Gemini 2.5 Flash', provider: 'gemini' },
  'gemini-2.0-flash': { in: 0.10, out: 0.40, name: 'Gemini 2.0 Flash', provider: 'gemini' },
  'gemini-2.0-flash-exp': { in: 0.10, out: 0.40, name: 'Gemini 2.0 Flash Exp', provider: 'gemini' },
  'gemini-1.5-pro': { in: 1.25, out: 5.0, name: 'Gemini 1.5 Pro', provider: 'gemini' },
  'gemini-1.5-flash': { in: 0.075, out: 0.30, name: 'Gemini 1.5 Flash', provider: 'gemini' },
  'gemini': { in: 0.10, out: 0.40, name: 'Gemini 3.7 Flash', provider: 'gemini' },

  // OpenAI Codex / Models
  'gpt-4o': { in: 2.50, out: 10.0, name: 'GPT-4o', provider: 'codex' },
  'gpt-4o-mini': { in: 0.15, out: 0.60, name: 'GPT-4o Mini', provider: 'codex' },
  'o1': { in: 15.0, out: 60.0, name: 'OpenAI o1', provider: 'codex' },
  'o1-preview': { in: 15.0, out: 60.0, name: 'OpenAI o1 Preview', provider: 'codex' },
  'o1-mini': { in: 1.10, out: 4.40, name: 'OpenAI o1 Mini', provider: 'codex' },
  'o3-mini': { in: 1.10, out: 4.40, name: 'OpenAI o3 Mini', provider: 'codex' },
  'gpt-4-turbo': { in: 10.0, out: 30.0, name: 'GPT-4 Turbo', provider: 'codex' },
  'codex': { in: 2.50, out: 10.0, name: 'OpenAI Codex', provider: 'codex' },

  // DeepSeek / Open Standard
  'deepseek-chat': { in: 0.14, out: 0.28, name: 'DeepSeek V3', provider: 'generic' },
  'deepseek-reasoner': { in: 0.55, out: 2.19, name: 'DeepSeek R1', provider: 'generic' }
}

const DEFAULT_PRICE = { in: 2.5, out: 10.0, name: 'Default Model', provider: 'generic' }

function priceFor(model) {
  const raw = String(model || '').toLowerCase().replace(/\[[^\]]*\]\s*$/, '').trim()
  for (const [key, p] of Object.entries(PRICING)) {
    if (raw.includes(key.toLowerCase())) return p
  }
  return PRICING[raw] || DEFAULT_PRICE
}

function usdFor(usage, model) {
  const p = priceFor(model)
  const inTok = usage.input_tokens || usage.prompt_tokens || usage.input || 0
  const outTok = usage.output_tokens || usage.completion_tokens || usage.output || 0
  const cc = usage.cache_creation || {}
  const w5 = cc.ephemeral_5m_input_tokens || 0
  const w1 = cc.ephemeral_1h_input_tokens || 0
  const declared = usage.cache_creation_input_tokens || usage.cacheWrite || 0
  const wRest = Math.max(0, declared - w5 - w1)
  const read = usage.cache_read_input_tokens || usage.cached_input_tokens || usage.cacheRead || 0
  return (
    inTok * p.in +
    outTok * p.out +
    read * p.in * 0.1 +
    (w5 + wRest) * p.in * 1.25 +
    w1 * p.in * 2
  ) / 1e6
}

module.exports = {
  PRICING,
  DEFAULT_PRICE,
  priceFor,
  usdFor
}

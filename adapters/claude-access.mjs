// Claude through a subscription is not offered (#61): Anthropic does not let a third-party product offer claude.ai login or
// rate limits without prior approval. Claude stays available through an API key. Nothing the person has is changed or removed.
export const CLAUDE_SUBSCRIPTION_OFFERED = false
export const CLAUDE_SUBSCRIPTION_CLOSED = 'Claude through a subscription is not available in this version of MYRMIND. To use Claude, add an Anthropic API provider with an API key: the API is billed separately from a Claude subscription. Your configuration and files are kept.'

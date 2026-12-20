// A stand-in for a model, for the tests and for trying the extension without any call. `answer` receives what the backend
// receives, may act in the working copy it is given (as a client with tools would), and returns the object a model would.
// It is named for what it is in every journal.
//
// It can also stand in for a client that keeps conversations, to test what depends on them:
//  - `resume`: it keeps sessions; a request that resumes a handle continues that conversation, and `answer` receives `history`, the prompts that conversation has received;
//  - `continuity`: it DECLARES that a resumed handle carries the conversation with it (the backend capability `continuity: 'conversation'`); without it, a resumed handle proves nothing;
//  - `loses({call, session})`: what happens to a resumption, call by call: `'lost'` (the client no longer has the session: an error), `'replaced'` (it opens another session and answers with its handle),
//    `'silent'` (it answers with the same handle but the conversation is gone: nothing in the reply shows it).
/** @param {{answer: (o: any) => any, resume?: boolean, continuity?: boolean, loses?: ((o: {call: number, session: string}) => 'lost' | 'replaced' | 'silent' | null | undefined) | null, usage?: (round: number) => any}} options */
export function fakeBackend({ answer, resume = false, continuity = false, loses = null, usage = undefined }) {
  let n = 0
  let calls = 0
  /** @type {Map<string, string[]>} handle → the prompts that conversation has received */
  const conversations = new Map()
  return {
    resume,
    ...continuity ? { continuity: 'conversation' } : {},
    /** What a conversation holds: for the tests to look at. */
    conversation: handle => conversations.get(handle) ?? [],
    async ask(o) {
      const requested = o.session?.resume ? o.session.provider : undefined
      const fate = requested && loses ? loses({ call: ++calls, session: requested }) : (++calls, null)
      if (fate === 'lost') throw new Error('no conversation found')
      const history = requested && fate !== 'replaced' && fate !== 'silent' ? conversations.get(requested) ?? [] : []
      const value = await answer({ ...o, history })
      const handle = resume ? (fate === 'replaced' ? `stand-in-${++n}` : o.session?.provider ?? `stand-in-${++n}`) : undefined
      if (handle) conversations.set(handle, [...history, o.prompt])
      return { text: JSON.stringify(value), raw: '', session: handle,
        usage: usage ? usage(calls) : { source: 'simulated', durationMs: 1, input: Math.ceil(o.prompt.length / 4), output: 50 } }
    },
  }
}

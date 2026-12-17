// A stand-in for a model, for the tests and for trying the extension without any call. `answer` receives what the backend
// receives, may act in the working copy it is given (as a client with tools would), and returns the object a model would.
// It is named for what it is in every journal.
/** @param {{answer: (o: any) => any, resume?: boolean}} options */
export function fakeBackend({ answer, resume = false }) {
  let n = 0
  return {
    resume,
    async ask(o) {
      const value = await answer(o)
      return { text: JSON.stringify(value), raw: '', session: resume ? o.session?.provider ?? `stand-in-${++n}` : undefined,
        usage: { source: 'simulated', durationMs: 1, input: Math.ceil(o.prompt.length / 4), output: 50 } }
    },
  }
}

// A stand-in for a model, for the tests and for trying the extension without any call: `answer` returns the object a
// model would. It is named for what it is in every journal.
export function fakeBackend({ answer }) {
  return {
    async ask({ prompt, schema, signal }) {
      const value = await answer({ prompt, schema, signal })
      return { text: JSON.stringify(value), raw: '', usage: { source: 'simulated', durationMs: 1, input: Math.ceil(prompt.length / 4), output: 50 } }
    },
  }
}

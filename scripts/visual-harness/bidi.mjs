// A minimal WebDriver BiDi client (Node 22 global WebSocket): no dependency. Experimental harness for the visual checks. Firefox is used because the Chromium of the cache cannot start here without
// disabling its sandbox (the system restricts unprivileged user namespaces), and that protection is not bypassed.
export async function connect(url) {
  const ws = new WebSocket(url); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('cannot connect to the browser')) })
  let id = 0; const pending = new Map(), handlers = new Map()
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.type === 'success' || m.type === 'error') { const p = pending.get(m.id); pending.delete(m.id); m.type === 'error' ? p?.rej(new Error(`${m.error}: ${m.message}`)) : p?.res(m.result) }
    else if (m.type === 'event') for (const h of handlers.get(m.method) ?? []) h(m.params)
  }
  return {
    send: (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })) }),
    on: (method, h) => handlers.set(method, [...(handlers.get(method) ?? []), h]),
    close: () => ws.close(),
  }
}

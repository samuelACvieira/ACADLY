const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1'
let csrfToken

export async function api(path, options = {}) {
  const method = options.method || 'GET'
  const headers = new Headers(options.headers || {})
  let body

  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken)
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method, headers, body, credentials: 'include',
  })
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (data?.csrfToken) csrfToken = data.csrfToken
  if (!response.ok) throw new Error(data?.error || 'Falha na solicitação.')
  return data
}

import { describe, it, expect, vi, beforeEach } from 'vitest'

const getSessionMock = vi.fn()
const sqlMock = vi.fn()
sqlMock.transaction = vi.fn()
sqlMock.unsafe = vi.fn(s => s)

vi.mock('@/lib/session', () => ({
  getSession: () => getSessionMock(),
}))
vi.mock('@/lib/db', () => ({
  default: sqlMock,
}))
vi.mock('@/lib/ddlOnce', () => ({
  ddlOnce: (_key, fn) => fn(),
}))
vi.mock('@/lib/noteImages', () => ({
  reapOrphanImages: vi.fn(),
}))
vi.mock('@/lib/reminderWindow', () => ({
  invalidateReminderWindow: vi.fn(),
}))

const { GET, POST } = await import('./route')

beforeEach(() => {
  getSessionMock.mockReset()
  sqlMock.mockReset()
})

describe('/api/sync auth guard', () => {
  it('returns 401 on GET when signed out', async () => {
    getSessionMock.mockResolvedValue(null)
    const res = await GET()
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Not signed in' })
    expect(sqlMock).not.toHaveBeenCalled()
  })

  it('returns 401 on POST when signed out', async () => {
    getSessionMock.mockResolvedValue(null)
    const res = await POST(new Request('http://localhost/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: [] }),
    }))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'Not signed in' })
    expect(sqlMock).not.toHaveBeenCalled()
  })
})

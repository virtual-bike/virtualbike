import type { Activity } from './ride.ts'

// List summaries independently so a sync page doesn't deserialize every GPS
// track and power stream already stored in the browser.
function metadata(a: Activity) {
  const { distance, t } = a.points.at(-1)!
  const { id, name, start, avg, source, hasPower } = a
  return { id, name, start, avg, source, hasPower, distance, t }
}
export type RideSummary = ReturnType<typeof metadata>

function query<T>(
  mode: IDBTransactionMode,
  operation: (rides: IDBObjectStore, index: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('virtualbike', 2)
    open.onupgradeneeded = (event) => {
      const db = open.result
      const index = db.createObjectStore('summaries', { keyPath: 'id' })
      if (!event.oldVersion) {
        db.createObjectStore('rides', { keyPath: 'id' })
        return
      }
      const cursor = open.transaction!.objectStore('rides').openCursor()
      cursor.onsuccess = () => {
        const row = cursor.result
        if (!row) return
        if (row.value.points?.length) index.put(metadata(row.value))
        row.continue()
      }
    }
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result,
        tx = db.transaction(['rides', 'summaries'], mode)
      db.close()
      const result = operation(tx.objectStore('rides'), tx.objectStore('summaries'))
      tx.oncomplete = () => resolve(result.result)
      tx.onabort = () => reject(tx.error)
    }
  })
}
export function listRides(): Promise<RideSummary[]> {
  return query('readonly', (_, index) => index.getAll())
}
export async function getRide(id: string): Promise<Activity> {
  const activity = await query('readonly', (rides) => rides.get(id))
  if (!activity) throw Error('Activity unavailable. Reopen History.')
  return activity
}
export function saveRide(activity: Activity) {
  return query('readwrite', (rides, index) => {
    index.put(metadata(activity))
    return rides.put(activity)
  })
}
export function deleteRide(id: string) {
  return query('readwrite', (rides, index) => {
    index.delete(id)
    return rides.delete(id)
  })
}

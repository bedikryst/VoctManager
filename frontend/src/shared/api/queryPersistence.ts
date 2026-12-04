/**
 * @file queryPersistence.ts
 * @description Offline-first query cache persistence. Choristers open the
 * panel on the way to rehearsal — trains, church basements, no signal. The
 * last successful snapshot of every query is restored instantly from storage
 * instead of greeting them with a spinner.
 *
 * The store is IndexedDB, not localStorage, because the WRITE is the cost here
 * and the read is not. A manager's dehydrated cache measures ~320 KB, and
 * `localStorage.setItem` of a string that size is synchronous disk I/O on the
 * main thread — repeated every `throttleTime` for as long as the cache stays
 * dirty, i.e. through the whole of an active session. An IndexedDB write
 * resolves off-thread; only the `JSON.stringify` remains, and that is single
 * -digit milliseconds at this size.
 *
 * Serialization stays JSON rather than letting structured clone carry the
 * object: the restored shape is then byte-identical to what the sync persister
 * produced, so nothing downstream has to learn that a `Date` can now survive a
 * reload as a `Date`.
 */
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";

/**
 * Legacy localStorage key. Still read once (see `readLegacySnapshot`) and
 * cleared on the first successful IndexedDB write, so the deploy that moved
 * the store does not strand a user who opens the updated shell with no signal.
 */
export const QUERY_CACHE_STORAGE_KEY = "voctmanager-query-cache";

const IDB_NAME = "voctmanager-query-cache";
const IDB_STORE = "snapshots";
const IDB_KEY = "client";

/**
 * Bump to invalidate persisted snapshots after breaking cache-shape changes.
 *
 * 2026-06-infinite-notifications: the notifications inbox (`["notifications",
 * "list"]`) changed from a plain `useQuery` array to a `useInfiniteQuery`
 * (`{ pages, pageParams }`). Returning users had the old array persisted under
 * the same key; restoring it into the new InfiniteQueryObserver crashed the
 * whole app inside TanStack's `getNextPageParam` (`data.pages.length` on an
 * array with no `.pages`). Bumping the buster evicts those stale snapshots.
 *
 * NOT bumped for the 2026-08 move to IndexedDB: the payload's shape is
 * unchanged, and a bump would discard the legacy snapshot this store migrates.
 *
 * 2026-08-windowed-conversations: a thread/channel detail gained `messages_page`
 * and `pinned_messages`, and its `messages` became one window of a history the
 * client now accumulates itself. A restored pre-window snapshot paints before
 * any fetch can correct it, so the channel banner would read `pinned_messages`
 * off an object that has none.
 *
 * 2026-09-project-leaders: `Project` gained `leaders`. Additive, so nothing
 * crashes without it — but the facts card reads its absence as "no leader",
 * which is a wrong fact rather than a missing one, and a snapshot restored
 * offline would keep saying it.
 *
 * 2026-09-rehearsal-called-sections: `Rehearsal` gained `called_sections`.
 * Additive, but a snapshot without it reads every sectional as a tutti — the
 * roll-call count, the timeline caption and the schedule badge all say the
 * wrong thing until a fetch lands.
 *
 * 2026-09-rehearsal-plan-done: plan rows gained `done`, `is_reserve` and
 * `is_break`. A snapshot without `done` draws a held evening with no ticks —
 * "nothing was done" again — and without `is_break` a break reads as a row
 * that calls everyone.
 *
 * 2026-09-stand-whole-page: editions gained `stand_whole_page`. A snapshot
 * without it opens a one-system-per-page score in the two-thirds fit, which
 * cuts the system on every screen — offline, on stage, until a fetch lands.
 *
 * 2026-09-ledger-only-fees: cast seats and crew bookings no longer carry `fee`,
 * `is_paid` or `paid_at`; the finance ledger holds every fee. A snapshot from
 * before would keep money figures on the device that the server stopped
 * sending and no surface reads.
 *
 * 2026-09-dossier-money: an artist's dossier sends its fee totals as decimal
 * strings and is no longer persisted at all. A snapshot from before holds the
 * totals as numbers, which the dossier now reads as strings, and keeps a
 * person's earnings on the device.
 *
 * 2026-09-assessed-range: the conductor's range on an artist is four MIDI
 * notes (`assessed_*`). A persisted `["artists"]` snapshot from before holds
 * the free-text `vocal_range_bottom/top` instead, and every roster surface
 * would show no assessment until the refetch.
 *
 * 2026-09-trip-plan: a project carries `warmup_day` / `soundcheck_day`, a
 * schedule row carries `joins_on_site`. A snapshot from before holds neither,
 * so a trip's evening-before sound check would read as concert day and a
 * singer who joins on site would see the departure as their own until the
 * refetch.
 *
 * 2026-09-trip-plan-start: a schedule row carries the reader's `plan_start`
 * and `calendar_entry`. A snapshot from before holds neither, so a traveller's
 * card would state the on-site call alone and "Add to calendar" would book the
 * concert without the departure.
 *
 * 2026-10-assistant-plans: a lead sheet carries `may_plan`, a delegate row
 * `can_manage_led_rehearsals`. A snapshot from before holds neither, so the
 * assistant conductor would open their evening to a read-only plan, and the
 * manager's card would show a planning grant as absent — and "Zmień" on that
 * row would save it away before the refetch lands.
 *
 * 2026-10-assistant-plans-door: a schedule row carries `i_plan`. A snapshot
 * from before holds none, so the planner's card would offer only the roll call
 * until the refetch.
 *
 * 2026-11-thread-sides: a thread carries `viewer_is_party`, its messages
 * `author_name`. A snapshot from before holds neither, so an artist's inbox
 * would name the artist as their own counterpart, and the support assistant's
 * reply would read as the manager's, until the refetch.
 *
 * 2026-11-book-copies: the score cockpit carries `book_marks`, a score-marks
 * answer its per-layer `layers`. A snapshot from before holds neither, so the
 * cockpit's copy selector would read an undefined census and the viewer would
 * offer no layer until the refetch.
 *
 * 2026-11-page-one: an edition summary carries `page_one`. A snapshot from
 * before holds none, so the library would draw every piece with the empty slot
 * of a piece without a score until the refetch.
 *
 * 2026-12-channel-state: a channel carries `project_status`. A snapshot from
 * before holds none, so a finished project's channel would stand above the
 * inbox's `Archiwum` fold until the refetch.
 *
 * 2026-12-budget-variance: a budget summary carries `actual_total` and
 * `variance`, a plan line `variance`. A snapshot from before holds none, so
 * Budżet's figures would read an empty actual until the refetch.
 *
 * 2026-12-day-plan: a project carries `day_plan` points instead of
 * `run_sheet` and the two windows, a schedule row's `plan_start` a `kind`
 * instead of a `window`, and the row its seat's `plan_reader` instead of
 * `joins_on_site`. A snapshot from before would draw an empty plan, name the
 * plan's start by a window no longer served and mute nothing, until the
 * refetch.
 *
 * 2026-12-evening-place: a rehearsal carries `project_ordinal` and
 * `project_evenings`, which every "Próba N z M" reads. A snapshot from before
 * holds neither, so the calendar would drop the ordinal until the refetch.
 */
export const QUERY_CACHE_BUSTER = "2026-12-evening-place";

export const QUERY_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Structural mirror of TanStack's `AsyncStorage<string>`. Declared here rather
 * than imported: the type lives in `@tanstack/query-persist-client-core`, which
 * this package depends on transitively and `package.json` does not name.
 */
interface AsyncStringStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

let dbPromise: Promise<IDBDatabase> | null = null;

const openDatabase = (): Promise<IDBDatabase> => {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(IDB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    // A concurrent tab holding an older version open. Nothing to recover from
    // — the caller degrades to localStorage for this session.
    request.onblocked = () => reject(request.error);
  });
  return dbPromise;
};

/**
 * Resolves on transaction completion, not on request success: an IndexedDB
 * write is only durable once its transaction commits, and a logout that clears
 * the store has to be able to await exactly that.
 */
const runInStore = async <T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(IDB_STORE, mode);
    const request = operation(transaction.objectStore(IDB_STORE));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
};

const hasIndexedDb = (): boolean =>
  typeof window !== "undefined" && !!window.indexedDB;

/**
 * The one-time bridge off localStorage. A PWA can boot its updated shell from
 * the service worker with no signal at all, so the release that moves the store
 * must not be the release that hands a chorister an empty panel: if IndexedDB
 * has nothing yet, the old snapshot still answers the restore.
 */
const readLegacySnapshot = (): string | null => {
  try {
    return window.localStorage.getItem(QUERY_CACHE_STORAGE_KEY);
  } catch {
    return null;
  }
};

const dropLegacySnapshot = (): void => {
  try {
    window.localStorage.removeItem(QUERY_CACHE_STORAGE_KEY);
  } catch {
    /* storage disabled — nothing to drop */
  }
};

/**
 * IndexedDB with localStorage as the floor. Every failure path degrades to the
 * behaviour this file had before the move rather than to no persistence at all:
 * a browser that refuses IndexedDB (private windows in some engines, storage
 * switched off) still gets its offline snapshot, just at the old cost.
 */
const snapshotStorage: AsyncStringStorage = {
  getItem: async (key) => {
    if (hasIndexedDb()) {
      try {
        const stored = await runInStore<string | undefined>(
          "readonly",
          (store) => store.get(key),
        );
        if (typeof stored === "string") return stored;
      } catch {
        /* fall through to the legacy read */
      }
    }
    return readLegacySnapshot();
  },

  setItem: async (key, value) => {
    if (hasIndexedDb()) {
      try {
        await runInStore("readwrite", (store) => store.put(value, key));
        dropLegacySnapshot();
        return;
      } catch {
        /* fall through to the synchronous write */
      }
    }
    try {
      window.localStorage.setItem(QUERY_CACHE_STORAGE_KEY, value);
    } catch {
      /* quota or disabled storage — the cache simply does not survive reload */
    }
  },

  removeItem: async (key) => {
    dropLegacySnapshot();
    if (!hasIndexedDb()) return;
    try {
      await runInStore("readwrite", (store) => store.delete(key));
    } catch {
      /* nothing readable to clear */
    }
  },
};

export const createQueryPersister = () =>
  createAsyncStoragePersister({
    storage: snapshotStorage,
    key: IDB_KEY,
    throttleTime: 2000,
  });

/**
 * Awaited by logout before it navigates: on a shared device the next person
 * must not find the previous one's snapshot, and an IndexedDB delete that is
 * merely started is a delete that a hard navigation can still abort.
 */
export const clearPersistedQueryCache = async (): Promise<void> => {
  await snapshotStorage.removeItem(IDB_KEY);
};

/**
 * @file rehearsals.queries.test.tsx
 * @description Roll-call, tested as the write it is. The conductor marks the
 * choir on a tablet held in front of them, so the roster has to react on the tap
 * — which means the row on screen is optimistic and the record behind it may not
 * exist yet. The two failure modes that matter are a tap that shows as marked
 * but never reaches the server, and a bulk "the rest are here" that touches
 * somebody's existing row or cannot be taken back exactly. Both are asserted
 * here against the requests actually sent.
 * @module features/rehearsals/api
 */

import { describe, expect, it } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";

import { renderHookWithPanel } from "@/test/harness";
import { server } from "@/test/server";
import type { Attendance } from "@/shared/types";

import {
  rehearsalKeys,
  useFillAttendanceGaps,
  useUndoAttendanceFill,
  useUpsertAttendanceRecord,
} from "./rehearsals.queries";

const REHEARSAL_ID = "reh-1";
const ATTENDANCES_URL = "*/api/attendances/";
const ATTENDANCE_URL = "*/api/attendances/:attendanceId/";
const FILL_URL = "*/api/rehearsals/:rehearsalId/attendance/fill/";
const UNDO_URL = "*/api/rehearsals/:rehearsalId/attendance/fill/undo/";

interface Captured {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

/** An attendance row already on the roster before the conductor touches it. */
const existingRow: Attendance = {
  id: "att-1",
  rehearsal: REHEARSAL_ID,
  participation: "part-1",
  status: "ABSENT",
  minutes_late: null,
  excuse_note: "",
};

const arrangeRollCall = (
  onWrite?: () => Promise<void>,
): { readonly writes: Captured[] } => {
  const writes: Captured[] = [];

  const record = async (request: Request): Promise<Response> => {
    const body = await request.clone().json();
    writes.push({
      method: request.method,
      url: new URL(request.url).pathname,
      body,
    });
    await onWrite?.();
    return HttpResponse.json({ id: "att-saved", ...(body as object) });
  };

  server.use(
    http.post(ATTENDANCES_URL, ({ request }) => record(request)),
    http.patch(ATTENDANCE_URL, ({ request }) => record(request)),
  );

  return { writes };
};

const readRoster = (
  queryClient: { getQueryData: <T>(key: readonly unknown[]) => T | undefined },
): Attendance[] =>
  queryClient.getQueryData<Attendance[]>(rehearsalKeys.attendances.all) ?? [];

describe("roll-call writes", () => {
  it("marks a chorister on the roster before the server answers, and sends one record", async () => {
    // Hold the response so the optimistic row is observable rather than raced.
    let release: () => void = () => {};
    const inFlight = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { writes } = arrangeRollCall(() => inFlight);

    const { result, queryClient } = renderHookWithPanel(() =>
      useUpsertAttendanceRecord(),
    );
    queryClient.setQueryData(rehearsalKeys.attendances.all, [existingRow]);

    let settled: Promise<unknown> = Promise.resolve();
    await act(async () => {
      settled = result.current.mutateAsync({
        data: {
          rehearsal: REHEARSAL_ID,
          participation: "part-2",
          status: "PRESENT",
          minutes_late: null,
          excuse_note: "",
        },
      });
    });

    // The tap is already on the roster while the request is still open.
    await waitFor(() => expect(readRoster(queryClient)).toHaveLength(2));
    const optimistic = readRoster(queryClient).find(
      (row) => row.participation === "part-2",
    );
    expect(optimistic?.status).toBe("PRESENT");
    expect(optimistic?.id.startsWith("optimistic-")).toBe(true);
    // The row that was already there is untouched.
    expect(
      readRoster(queryClient).find((row) => row.id === existingRow.id)?.status,
    ).toBe("ABSENT");

    release();
    await act(async () => {
      await settled;
    });

    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe("POST");
    expect(writes[0].url).toBe("/api/attendances/");
    expect(writes[0].body).toEqual({
      rehearsal: REHEARSAL_ID,
      participation: "part-2",
      status: "PRESENT",
      minutes_late: null,
      excuse_note: "",
    });
  });

  it("fills the roll's gaps in one request and leaves an existing row alone", async () => {
    const writes: Captured[] = [];
    const filled: Attendance[] = ["part-2", "part-3"].map((participation, index) => ({
      id: `att-bulk-${index}`,
      rehearsal: REHEARSAL_ID,
      participation,
      status: "PRESENT",
      minutes_late: null,
      excuse_note: "",
      filled_in_bulk: true,
    }));
    server.use(
      http.post(FILL_URL, async ({ request }) => {
        writes.push({ method: request.method, url: new URL(request.url).pathname, body: await request.json() });
        return HttpResponse.json({ attendances: filled });
      }),
      // The settle re-reads the register; answer as the server now holds it.
      http.get(ATTENDANCES_URL, () => HttpResponse.json([existingRow, ...filled])),
    );

    const { result, queryClient } = renderHookWithPanel(() => useFillAttendanceGaps());
    queryClient.setQueryData(rehearsalKeys.attendances.all, [existingRow]);

    let written: Attendance[] = [];
    await act(async () => {
      written = await result.current.mutateAsync({
        rehearsalId: REHEARSAL_ID,
        gaps: ["part-2", "part-3"],
      });
    });

    expect(writes).toHaveLength(1);
    expect(writes[0].url).toBe(`/api/rehearsals/${REHEARSAL_ID}/attendance/fill/`);
    expect(written.map((row) => row.id)).toEqual(["att-bulk-0", "att-bulk-1"]);
    const roster = readRoster(queryClient);
    expect(roster.find((row) => row.id === existingRow.id)?.status).toBe("ABSENT");
    expect(roster.filter((row) => row.filled_in_bulk)).toHaveLength(2);
  });

  it("undoes a fill by sending back exactly the rows it wrote", async () => {
    const writes: Captured[] = [];
    const bulkRow: Attendance = { ...existingRow, id: "att-bulk", participation: "part-2", status: "PRESENT", filled_in_bulk: true };
    server.use(
      http.post(UNDO_URL, async ({ request }) => {
        writes.push({ method: request.method, url: new URL(request.url).pathname, body: await request.json() });
        return HttpResponse.json({ removed: 1 });
      }),
      http.get(ATTENDANCES_URL, () => HttpResponse.json([existingRow])),
    );

    const { result, queryClient } = renderHookWithPanel(() => useUndoAttendanceFill());
    queryClient.setQueryData(rehearsalKeys.attendances.all, [existingRow, bulkRow]);

    await act(async () => {
      await result.current.mutateAsync({ rehearsalId: REHEARSAL_ID, ids: [bulkRow.id] });
    });

    expect(writes).toEqual([
      {
        method: "POST",
        url: `/api/rehearsals/${REHEARSAL_ID}/attendance/fill/undo/`,
        body: { ids: [bulkRow.id] },
      },
    ]);
    expect(readRoster(queryClient).map((row) => row.id)).toEqual([existingRow.id]);
  });
});

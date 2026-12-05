/**
 * @file ProjectMaterialGroup.test.tsx
 * @description What a project's section in the songbook opens. The score
 * stand heads a live project's rows and opens on it; a finished project has
 * no stand to open. A member preview is the manager's session wearing the
 * member's screen, so there the stand's row and the project's title stay on
 * the page and open nothing: the stand would be the manager's, with their
 * pencil, and the title would lead into the manager's own pages.
 * @module features/materials/components/ProjectMaterialGroup.test
 */

import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";

import { ArtistPreviewProvider } from "@/app/providers/ArtistPreviewProvider";
import { renderWithPanel } from "@/test/harness";

import { ProjectMaterialGroup } from "./ProjectMaterialGroup";
import type { MaterialsDashboardGroup, MaterialsPiece } from "../types/materials.dto";

vi.mock("./PieceRow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./PieceRow")>()),
  PieceRow: () => null,
}));
vi.mock("./OfflineDownloadControl", () => ({ OfflineDownloadControl: () => null }));

const group = (status = "ACTIVE"): MaterialsDashboardGroup => ({
  project: {
    id: "project-1",
    title: "Pochwała stworzenia",
    date_time: "2026-11-15T18:00:00Z",
    status,
    status_display: status,
    location: null,
    has_score_pdf: true,
  },
  participationId: "participation-1",
  participationStatus: "CON",
  isConducting: false,
  isLeading: false,
  isManaging: false,
  program: [
    {
      order: 1,
      is_encore: false,
      piece: {
        id: "piece-1",
        title: "Ave verum",
        my_readiness: "READY",
        materials_withheld: false,
        may_mark_for_choir: false,
      } as unknown as MaterialsPiece,
    },
  ],
});

const KASIA = {
  id: "artist-7",
  firstName: "Kasia",
  lastName: "Testowa",
  fullName: "Kasia Testowa",
  avatarUrl: null,
  voiceLabel: null,
};

describe("a project's section in the songbook", () => {
  it("heads a live project's rows with its score stand", () => {
    renderWithPanel(<ProjectMaterialGroup group={group()} />);

    expect(screen.getByRole("link", { name: /^Nuty/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pochwała stworzenia" })).toBeTruthy();
    expect(screen.getByText(/1 z 1 gotowych/)).toBeTruthy();
  });

  it("has no stand to open once the project is over", () => {
    renderWithPanel(<ProjectMaterialGroup group={group("DONE")} />);

    expect(screen.queryByText("Nuty")).toBeNull();
  });

  it("opens neither the stand nor the project inside a member preview", () => {
    renderWithPanel(
      <ArtistPreviewProvider artist={KASIA}>
        <ProjectMaterialGroup group={group()} />
      </ArtistPreviewProvider>,
    );

    expect(screen.getByText("Nuty")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

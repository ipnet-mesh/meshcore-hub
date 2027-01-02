import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LinkRow } from "@/components/LinkRow";
import { PathHop } from "@/components/PathHop";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

describe("PathHop", () => {
  it("lists the nodes a hop may stand for, and how many more", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({
      items: [{ public_key: "a1fa", name: "Alpha" }],
      total: 3,
    });
    renderWithProviders(<PathHop hash="A1FA" />);
    fireEvent.click(screen.getByTestId("path-hop"));
    expect(await screen.findByTestId("path-node-link")).toHaveAttribute(
      "href",
      "/nodes/a1fa",
    );
    expect(screen.getByTestId("path-nodes-view-all")).toHaveAttribute(
      "href",
      "/nodes?pubkey_prefix=A1FA",
    );
    fireEvent.click(screen.getByRole("button", { name: "common.close" }));
    expect(screen.queryByTestId("path-nodes-popover")).toBeNull();
  });

  it("closes on a press elsewhere, but not inside", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({ items: [], total: 0 });
    renderWithProviders(<PathHop hash="A1" />);
    fireEvent.click(screen.getByTestId("path-hop"));
    fireEvent.pointerDown(await screen.findByText("packets.path_no_nodes"));
    expect(screen.getByTestId("path-nodes-popover")).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId("path-nodes-popover")).toBeNull();
  });

  it("does not open the row it sits in", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue({ items: [], total: 0 });
    renderWithProviders(
      <LinkRow as="div" to="/elsewhere">
        <PathHop hash="A1" />
      </LinkRow>,
    );
    fireEvent.click(screen.getByTestId("path-hop"));
    fireEvent.click(await screen.findByText("packets.path_no_nodes"));
    expect(screen.getByTestId("path-nodes-popover")).toBeInTheDocument();
  });
});

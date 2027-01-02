import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GlobalSearch } from "@/components/GlobalSearch";
import { makeConfig } from "@/test/makeConfig";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { AppConfig } from "@/types/config";
import * as api from "@/utils/api";

const KEY = "a1fa" + "0".repeat(60);

// jsdom has no modal dialogs.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  vi.spyOn(api, "apiGet").mockImplementation(async (path) => {
    if (path === "/api/v1/nodes") {
      return { items: [{ public_key: KEY, name: "Alpha" }], total: 9 };
    }
    if (path === "/api/v1/channels") {
      return { items: [{ name: "Alps", channel_hash: "11" }] };
    }
    if (path === "/api/v1/user/profiles") {
      return { items: [{ id: "p1", name: "Alan", roles: ["member"] }] };
    }
    return { items: [{ packet_hash: "A1FA99", event_type: "ack" }], total: 1 };
  });
});

const paths = () => vi.mocked(api.apiGet).mock.calls.map(([path]) => path);
const Address = () => <output>{useLocation().pathname}</output>;

function search(text: string, config: Partial<AppConfig> = {}) {
  renderWithProviders(
    <>
      <GlobalSearch />
      <Address />
      <textarea aria-label="notes" />
    </>,
    { config: makeConfig({ oidc_enabled: true, ...config }) },
  );
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
  const input = screen.getByRole("combobox");
  fireEvent.change(input, { target: { value: text } });
  return input;
}
const results = () =>
  screen
    .queryAllByTestId("search-result")
    .map((result) => result.getAttribute("href"));

describe("GlobalSearch", () => {
  it("finds nodes, channels and members, and searches messages", async () => {
    search("al");
    await waitFor(() =>
      expect(results()).toEqual([
        `/nodes/${KEY}`,
        "/nodes?search=al",
        "/messages?channel_idx=17&observed_by=all",
        "/profile/p1",
        "/messages?search=al&observed_by=all",
      ]),
    );
    expect(paths()).not.toContain("/api/v1/packet-groups");
  });

  it("looks up packets by hash", async () => {
    search("A1FA");
    await waitFor(() => expect(results()).toContain("/packets/hash/A1FA99"));
  });

  it("leaves out sections that are turned off", async () => {
    const features = {
      nodes: false,
      members: false,
      packets: false,
      messages: false,
      channels: false,
    };
    search("A1FA", { features });
    await screen.findByText("search.no_results");
    expect(results()).toEqual([]);
    expect(paths()).toEqual([]);
  });

  it("is worked with the keyboard, and waits for results", async () => {
    const input = search("al");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.change(input, { target: { value: "alp" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(screen.queryByTestId("global-search")).toBeNull(),
    );
    expect(await screen.findByText(`/nodes/${KEY}`)).toBeInTheDocument();
  });

  it("opens with / except while typing", () => {
    renderWithProviders(
      <>
        <GlobalSearch />
        <textarea aria-label="notes" />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText("notes"), { key: "/" });
    expect(screen.queryByTestId("global-search")).toBeNull();
    fireEvent.keyDown(document.body, { key: "/" });
    expect(screen.getByTestId("global-search")).toBeInTheDocument();
  });
});

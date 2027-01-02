import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ObserverFilter } from "@/components/ObserverBadges";
import { useObserverFilter } from "@/hooks/useObserverFilter";
import { renderWithProviders } from "@/test/renderWithProviders";
import * as api from "@/utils/api";

const STORAGE_KEY = "meshcore-observers-selected";
const NODES = {
  items: [
    { public_key: "bbb", name: "Zulu", tags: [] },
    {
      public_key: "aaa",
      name: "Advertised",
      tags: [{ key: "name", value: "Tagged" }],
    },
    { public_key: "c".repeat(64), name: null, tags: [] },
  ],
};

function Probe() {
  const { filter, observedBy, ready } = useObserverFilter("/messages");
  return (
    <>
      <ObserverFilter {...filter} />
      <output>{ready ? (observedBy?.join() ?? "everyone") : "waiting"}</output>
    </>
  );
}
const openFilter = async () => fireEvent.click(await screen.findByRole("button"));
const result = () => screen.getByRole("status").textContent;

describe("useObserverFilter", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(api, "apiGet").mockResolvedValue(NODES);
  });

  it("offers every observer by name and defaults to all", async () => {
    renderWithProviders(<Probe />);
    await openFilter();
    const names = screen
      .getAllByRole("checkbox")
      .map((box) => box.closest("label")?.textContent);
    expect(names).toHaveLength(3);
    expect(names).toEqual(expect.arrayContaining(["Tagged", "Zulu"]));
    expect(names[0]).toMatch(/^cccc/);
    expect(result()).toBe("everyone");
  });

  it("remembers one or more observers between visits", async () => {
    const { unmount } = renderWithProviders(<Probe />);
    await openFilter();
    fireEvent.click(screen.getByLabelText("Zulu"));
    fireEvent.click(screen.getByLabelText("Tagged"));
    expect(result()).toBe("aaa,bbb");
    unmount();

    renderWithProviders(<Probe />);
    await waitFor(() => expect(result()).toBe("aaa,bbb"));
    await openFilter();
    fireEvent.click(screen.getByText("common.clear"));
    expect(result()).toBe("everyone");
  });

  it("ignores remembered observers that no longer exist", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["gone"]));
    renderWithProviders(<Probe />);
    expect(result()).toBe("waiting");
    await waitFor(() => expect(result()).toBe("everyone"));
  });

  const Address = () => <p data-testid="address">{useLocation().search}</p>;
  const renderAt = (route: string) =>
    renderWithProviders(
      <>
        <Probe />
        <Address />
      </>,
      { route },
    );
  const address = () => screen.getByTestId("address").textContent;

  it("puts a remembered choice in the address", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["aaa"]));
    renderAt("/messages?sort=time");
    await waitFor(() => expect(address()).toBe("?sort=time&observed_by=aaa"));
  });

  it("prefers the address, without replacing the remembered choice", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["aaa"]));
    renderAt("/messages?observed_by=bbb");
    await waitFor(() => expect(result()).toBe("bbb"));
    expect(localStorage.getItem(STORAGE_KEY)).toBe('["aaa"]');
  });

  it("shows everything for a link from an entity", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["aaa"]));
    renderAt("/messages?observed_by=all");
    await openFilter();
    expect(result()).toBe("everyone");
    expect(address()).toBe("?observed_by=all");
  });

  it("still filters by a linked node that no longer observes", async () => {
    const gone = "d".repeat(64);
    renderAt(`/messages?observed_by=${gone}`);
    await waitFor(() => expect(result()).toBe(gone));
  });

  it("ignores damaged storage", () => {
    localStorage.setItem(STORAGE_KEY, "{oops");
    renderWithProviders(<Probe />);
    expect(result()).toBe("everyone");
  });

  const withCodes = (codes: (string | null)[]) => ({
    items: codes.map((iata, n) => ({ public_key: `k${n}`, name: `N${n}`, iata })),
  });
  const offered = () =>
    screen
      .getAllByRole("checkbox")
      .map((box) => box.closest("label")?.textContent);

  it("limits observers to the chosen regions, then narrows to those picked", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(
      withCodes(["STN", "NWI", null, "STN"]),
    );
    renderWithProviders(<Probe />);
    await openFilter();
    fireEvent.click(screen.getByLabelText("STN"));
    expect(offered()).toEqual(["NWI", "STN", "N0", "N3"]);
    expect(result()).toBe("k0,k3");
    fireEvent.click(screen.getByLabelText("N3"));
    expect(result()).toBe("k3");
    fireEvent.click(screen.getByLabelText("N3"));
    fireEvent.click(screen.getByLabelText("NWI"));
    expect(offered()).toEqual(["NWI", "STN", "N0", "N1", "N3"]);
    expect(result()).toBe("k0,k1,k3");
  });

  it("unticks observers outside a newly chosen region for good", async () => {
    vi.spyOn(api, "apiGet").mockResolvedValue(withCodes(["STN", "NWI", null]));
    renderWithProviders(<Probe />);
    await openFilter();
    for (const name of ["N0", "N1", "N2"]) {
      fireEvent.click(screen.getByLabelText(name));
    }
    fireEvent.click(screen.getByLabelText("STN"));
    expect(result()).toBe("k0");
    fireEvent.click(screen.getByLabelText("STN"));
    expect(result()).toBe("k0");
    expect(offered()).toHaveLength(5);
  });

  it("includes observers that join a remembered region later", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["iata:STN"]));
    vi.spyOn(api, "apiGet").mockResolvedValue(
      withCodes(["STN", "NWI", null, "STN"]),
    );
    renderWithProviders(<Probe />);
    await waitFor(() => expect(result()).toBe("k0,k3"));
  });

  it("ignores a remembered code that can no longer be unticked", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["iata:STN"]));
    vi.spyOn(api, "apiGet").mockResolvedValue({
      items: [
        { public_key: "k0", name: "N0", iata: "STN" },
        { public_key: "k1", name: "N1", iata: null },
      ],
    });
    renderWithProviders(<Probe />);
    await waitFor(() => expect(result()).toBe("everyone"));
  });
});

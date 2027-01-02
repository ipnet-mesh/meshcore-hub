import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChannelRef, MemberRef, NodeRef } from "@/components/EntityLinks";
import { LinkedFilters } from "@/components/LinkedFilters";
import { MessageText } from "@/components/MessageText";
import { PacketLinks, type RelatedEntities } from "@/components/PacketLinks";
import { makeConfig } from "@/test/makeConfig";
import { renderWithProviders } from "@/test/renderWithProviders";

const KEY = "a".repeat(64);
const href = (name: string | RegExp) =>
  screen.getByRole("link", { name }).getAttribute("href");

describe("entity links", () => {
  it("become plain text when the section is disabled", () => {
    renderWithProviders(
      <>
        <NodeRef publicKey={KEY} name="Alpha" />
        <MemberRef profileId="p1">Owner</MemberRef>
      </>,
      { config: makeConfig({ features: { nodes: false } }) },
    );
    expect(screen.getByText(/Alpha/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("lead to a channel's packets when messages are disabled", () => {
    renderWithProviders(<ChannelRef idx={17}>Public</ChannelRef>, {
      config: makeConfig({ features: { messages: false } }),
    });
    expect(href("Public")).toBe("/packets?channel_idx=17&observed_by=all");
  });
});

describe("MessageText", () => {
  it("links a typed sender to a search, not to a node", () => {
    renderWithProviders(<MessageText text="Al & Bo: hi: there" isChannel />);
    expect(href("Al & Bo")).toBe("/nodes?search=Al+%26+Bo");
    expect(document.body).toHaveTextContent("Al & Bo: hi: there");
  });

  it.each([
    ["see https://example.org", true],
    ["Alice: hi", false],
  ])("leaves %j alone", (text, isChannel) => {
    renderWithProviders(<MessageText text={text} isChannel={isChannel} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

describe("PacketLinks", () => {
  const related: RelatedEntities = {
    source_node: { public_key: KEY, name: "Alpha" },
    message: { text: "hello", sender_name: "Alpha" },
    advertisement: { public_key: KEY, name: "Advert name" },
    routes: [{ id: "r1", from_label: "A", to_label: "B" }],
  };
  const packet = {
    packet_hash: "H1",
    channel_idx: 17,
    source_pubkey_prefix: "AAAAAAAAAAAA",
    redacted: false,
    related,
  };
  const names = new Map([[17, "Public"]]);

  it("links everything related to the packet", () => {
    renderWithProviders(<PacketLinks packet={packet} channelNames={names} />);
    expect(href("Alpha")).toBe(`/nodes/${KEY}`);
    expect(href("packets.from_source")).toBe(
      `/packets?source=${KEY}&observed_by=all`,
    );
    expect(href(/hello/)).toContain("/messages?packet_hash=H1");
    expect(href("Advert name")).toContain("packet_hash=H1");
    expect(href("A → B")).toBe("/routes/r1");
    expect(href("Public (17)")).toContain("/messages?channel_idx=17");
  });

  it("links an unresolved sender to the matching nodes", () => {
    renderWithProviders(
      <PacketLinks packet={{ ...packet, related: null }} channelNames={names} />,
    );
    expect(href("AAAAAAAAAAAA")).toBe("/nodes?pubkey_prefix=AAAAAAAAAAAA");
  });

  it("links nothing for a restricted packet", () => {
    renderWithProviders(
      <PacketLinks
        packet={{
          ...packet,
          source_pubkey_prefix: null,
          redacted: true,
          related: null,
        }}
        channelNames={names}
      />,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("LinkedFilters", () => {
  it("removes one filter and returns to the first page", () => {
    renderWithProviders(
      <LinkedFilters
        basePath="/packets"
        filters={[
          { param: "source", label: "Source", value: "aa" },
          { param: "other", label: "Other", value: "" },
        ]}
      />,
      { route: "/packets?source=aa&sort=time&page=3" },
    );
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(href("common.remove_filter")).toBe("/packets?sort=time");
  });
});

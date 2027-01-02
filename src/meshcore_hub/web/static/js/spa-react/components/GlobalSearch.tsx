import { useEffect, useId, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";

import { IconSearch } from "@/components/icons";
import { getChannelLabelsMap, useAppConfig } from "@/context/AppConfigContext";
import { useProfiles } from "@/hooks/useProfiles";
import { apiGet } from "@/utils/api";
import { formatNumber, resolveNodeName, truncateKey } from "@/utils/format";
import {
  channelUrl,
  messagesUrl,
  nodesUrl,
  nodeUrl,
  packetHashUrl,
  packetsUrl,
  profileUrl,
} from "@/utils/links";
import { qk } from "@/utils/queryKeys";

const MIN_LENGTH = 2;
const PER_GROUP = 5;
const TYPING_PAUSE_MS = 250;
/** Enough of a hash to be worth looking up. */
const HASH = /^[0-9a-f]{4,}$/i;

interface Result {
  to: string;
  label: string;
  detail?: string | null;
}

interface ResultGroup {
  title: string;
  results: Result[];
  /** The full list, when it holds more than is shown. */
  more?: string | null;
}

interface FoundNode {
  public_key: string;
  name?: string | null;
  tags?: { key: string; value: string | null }[];
}

function useDebounced(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/** Nodes, channels, members and packets matching a text, on enabled pages. */
function useSearchResults(text: string) {
  const { t } = useTranslation();
  const config = useAppConfig();
  const features = config.features ?? {};
  const on = (feature: string) => features[feature] !== false;
  const settled = useDebounced(text);
  const long = text.length >= MIN_LENGTH;
  const ready = long && settled.length >= MIN_LENGTH;
  const isHash = HASH.test(settled);

  const nodeParams = { search: settled, limit: PER_GROUP };
  const nodes = useQuery({
    queryKey: qk.nodes.list(nodeParams),
    queryFn: ({ signal }) =>
      apiGet<{ items?: FoundNode[]; total?: number }>(
        "/api/v1/nodes",
        nodeParams,
        { signal },
      ),
    enabled: ready && on("nodes"),
    placeholderData: keepPreviousData,
  });

  const packets = useQuery({
    queryKey: qk.packets.groups(nodeParams),
    queryFn: ({ signal }) =>
      apiGet<{
        items?: { packet_hash: string; event_type: string | null }[];
        total?: number;
      }>("/api/v1/packet-groups", nodeParams, { signal }),
    enabled: ready && isHash && on("packets"),
    placeholderData: keepPreviousData,
  });

  const channels = useQuery({
    queryKey: qk.channels.list({}),
    queryFn: ({ signal }) =>
      apiGet<{ items?: { name: string; channel_hash: string }[] }>(
        "/api/v1/channels",
        {},
        { signal },
      ),
    enabled: on("channels"),
  });

  const membersOn = config.oidc_enabled && on("members");
  const { operators, members } = useProfiles({ enabled: membersOn });

  const wanted = text.toLowerCase();
  const fits = (...names: (string | null | undefined)[]) =>
    names.some((name) => name?.toLowerCase().includes(wanted));

  const groups: ResultGroup[] = [];
  const add = (title: string, results: Result[], more?: string | null) => {
    if (results.length > 0) groups.push({ title, results, more });
  };
  if (long) {
    if (on("nodes") && ready) {
      const found = nodes.data?.items ?? [];
      add(
        t("entities.nodes"),
        found.map((node) => ({
          to: nodeUrl(node.public_key),
          label: resolveNodeName(node),
          detail: truncateKey(node.public_key),
        })),
        (nodes.data?.total ?? 0) > found.length
          ? nodesUrl({ search: settled })
          : null,
      );
    }
    if (on("channels")) {
      const names = new Map([
        ...getChannelLabelsMap(config),
        ...(channels.data?.items ?? []).map((channel): [number, string] => [
          parseInt(channel.channel_hash, 16),
          channel.name,
        ]),
      ]);
      const found = [...names].flatMap(([idx, name]) => {
        const to = channelUrl(idx, features);
        return to && fits(name) ? [{ to, label: name }] : [];
      });
      add(
        t("entities.channels"),
        found.slice(0, PER_GROUP),
        found.length > PER_GROUP
          ? `/channels?${new URLSearchParams({ search: text })}`
          : null,
      );
    }
    if (membersOn) {
      const found = [...operators, ...members].filter((member) =>
        fits(member.name, member.callsign),
      );
      add(
        t("entities.members"),
        found.slice(0, PER_GROUP).map((member) => ({
          to: profileUrl(member.id),
          label: member.name || t("common.unnamed"),
          detail: member.callsign,
        })),
        found.length > PER_GROUP
          ? `/members?${new URLSearchParams({ search: text })}`
          : null,
      );
    }
    if (on("packets") && ready && isHash) {
      const found = packets.data?.items ?? [];
      add(
        t("entities.packets"),
        found.map((packet) => ({
          to: packetHashUrl(packet.packet_hash),
          label: packet.packet_hash,
          detail: packet.event_type,
        })),
        (packets.data?.total ?? 0) > found.length
          ? packetsUrl({ search: settled })
          : null,
      );
    }
  }

  return {
    groups,
    long,
    messages: long && on("messages") ? messagesUrl({ search: text }) : null,
    loading:
      long && (settled !== text || nodes.isFetching || packets.isFetching),
    failed: ready && (nodes.isError || packets.isError),
  };
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  const [active, setActive] = useState(0);
  // Enter was pressed before the results arrived.
  const [pending, setPending] = useState(false);
  const text = value.trim();
  const { groups, long, messages, loading, failed } = useSearchResults(text);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  // Closing the dialog itself also gives the focus back.
  const close = () => dialogRef.current?.close();

  const sections = [
    ...groups.map(({ title, results, more }) => ({
      title,
      options: [
        ...results,
        ...(more ? [{ to: more, label: t("common.view_all") }] : []),
      ] as Result[],
    })),
    ...(messages
      ? [
          {
            title: t("entities.messages"),
            options: [
              { to: messages, label: t("search.in_messages", { text }) },
            ] as Result[],
          },
        ]
      : []),
  ];
  const options = sections.flatMap((section) => section.options);
  const current = Math.min(active, options.length - 1);
  const optionId = (index: number) => `${id}-option-${index}`;

  const target = options[current]?.to;
  useEffect(() => {
    if (!pending || loading) return;
    setPending(false);
    if (!target) return;
    dialogRef.current?.close();
    navigate(target);
  }, [pending, loading, target, navigate]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || options.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = (current + step + options.length) % options.length;
      setActive(next);
      document.getElementById(optionId(next))?.scrollIntoView?.({
        block: "nearest",
      });
    } else if (e.key === "Enter") {
      e.preventDefault();
      setPending(true);
    }
  };

  let status = "";
  if (!long) status = t("search.hint");
  else if (failed) status = t("search.failed");
  else if (loading) status = t("common.loading");
  else if (groups.length === 0) status = t("search.no_results", { text });

  let index = -1;
  return (
    <dialog
      ref={dialogRef}
      className="modal modal-top sm:modal-middle"
      aria-label={t("search.title")}
      data-testid="global-search"
      onClose={onClose}
    >
      <div className="modal-box p-0 sm:max-w-xl flex flex-col max-h-[80dvh]">
        <input
          type="search"
          autoFocus
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={`${id}-results`}
          aria-activedescendant={
            options.length > 0 ? optionId(current) : undefined
          }
          aria-autocomplete="list"
          aria-label={t("search.title")}
          placeholder={t("search.placeholder")}
          autoComplete="off"
          spellCheck={false}
          className="input input-ghost input-lg w-full shrink-0 focus:outline-none"
          value={value}
          onChange={(e) => {
            setValue(e.currentTarget.value);
            setActive(0);
            setPending(false);
          }}
          onKeyDown={onKeyDown}
        />
        <p
          role="status"
          className={`px-4 py-2 text-sm opacity-70 ${status ? "" : "sr-only"}`}
        >
          {status || t("search.n_results", { count: formatNumber(options.length) })}
        </p>
        <div
          id={`${id}-results`}
          role="listbox"
          aria-label={t("search.title")}
          aria-busy={loading}
          className="overflow-y-auto pb-2"
        >
          {sections.map(({ title, options: entries }) => (
            <div key={title} role="group" aria-label={title}>
              <div className="px-4 pt-2 text-xs font-semibold opacity-60">
                {title}
              </div>
              {entries.map((option) => {
                index += 1;
                const own = index;
                return (
                  <Link
                    key={option.to}
                    id={optionId(own)}
                    to={option.to}
                    role="option"
                    aria-selected={own === current}
                    tabIndex={-1}
                    data-testid="search-result"
                    className={`flex items-baseline gap-2 px-4 py-2 ${
                      own === current ? "bg-base-300" : ""
                    }`}
                    onPointerMove={() => setActive(own)}
                    onClick={close}
                  >
                    <span className="truncate">{option.label}</span>
                    {option.detail && (
                      <span className="ml-auto shrink-0 font-mono text-xs opacity-70">
                        {option.detail}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button aria-label={t("common.close")} tabIndex={-1} />
      </form>
    </dialog>
  );
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || !!target.closest("input, textarea, select"));

/** Search button of the navigation bar, also opened with Ctrl+K or `/`. */
export function GlobalSearch() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const combination =
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "k";
      const slash =
        e.key === "/" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isTyping(e.target);
      if (!combination && !slash) return;
      // Another dialog may hold unsaved input.
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm btn-square"
        aria-label={t("search.title")}
        aria-keyshortcuts="Control+K /"
        title={`${t("search.title")} (Ctrl+K)`}
        data-testid="global-search-button"
        onClick={() => setOpen(true)}
      >
        <IconSearch className="h-5 w-5" />
      </button>
      {open && <SearchDialog onClose={() => setOpen(false)} />}
    </>
  );
}

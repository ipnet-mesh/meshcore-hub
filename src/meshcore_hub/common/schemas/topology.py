"""Schemas for repeater insights and the topology map."""

from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel, Field

from meshcore_hub.common.path_resolver import PathStatus


class TopologyNode(BaseModel):
    """A node that a path hash resolved (or may resolve) to."""

    public_key: str
    name: Optional[str] = None
    adv_type: Optional[str] = None


class RepeaterStats(BaseModel):
    """Relay activity for one resolved node, or one unresolved hash."""

    rank: int = Field(
        description="Place by packet_count, whatever the search and sort order"
    )
    node: Optional[TopologyNode] = Field(
        None, description="The relaying node; null for an unmatched hash"
    )
    hashes: list[str] = Field(
        description="The unmatched hash, or observed hashes only this node can own"
    )
    status: PathStatus
    candidates: list[TopologyNode] = Field(
        default_factory=list, description="Possible nodes when ambiguous"
    )
    packet_count: int
    inferred_count: int = Field(
        0, description="Part of packet_count matched by path rather than exact hash"
    )
    share: float = Field(description="Fraction (0-1) of all relayed packets")
    daily_average: float
    last_seen: datetime


class RepeaterList(BaseModel):
    """Repeaters ranked by packets relayed."""

    days: int
    total_packets: int = Field(description="Distinct relayed packets in the period")
    unmatched_packets: int = Field(
        description="Relayed packets with a hop that several nodes could own"
    )
    total: int = Field(description="Number of matching entries before limiting")
    ambiguous_count: int = Field(
        description="Hashes with unmatched packets, whether or not they are listed"
    )
    unknown_count: int = Field(
        description="Hashes matching no known node, whether or not they are listed"
    )
    items: list[RepeaterStats]


class RelayDailyPoint(BaseModel):
    """Packets relayed on one UTC day."""

    date: date
    count: int


class RelayNeighbour(BaseModel):
    """A node seen directly before or after this one on flood paths."""

    node: TopologyNode
    status: PathStatus
    received_count: int = Field(description="Packets heard from the neighbour")
    sent_count: int = Field(description="Packets the neighbour heard from this node")
    snr_avg: Optional[float] = None
    last_seen: datetime


class NodeRelayStats(BaseModel):
    """Relay activity for a single node."""

    public_key: str
    days: int
    hashes: list[str] = Field(description="Hashes that identify only this node")
    shared_hashes: list[str] = Field(
        description="Observed hashes this node shares; counted only when inferred"
    )
    packet_count: int
    inferred_count: int = Field(
        description="Part of packet_count matched by path rather than exact hash"
    )
    first_hop_share: float = Field(
        description="Fraction of exact matches relayed as the first hop"
    )
    last_hop_share: float = Field(
        description="Fraction of exact matches heard directly by an observer"
    )
    last_seen: Optional[datetime] = None
    daily: list[RelayDailyPoint]
    hourly: list[int] = Field(
        description="Exactly matched packets per UTC hour of day (24 values)"
    )
    hourly_days: int = Field(
        description="Days covered by hourly, limited by raw packet retention"
    )
    neighbours: list[RelayNeighbour]


class TopologyLink(BaseModel):
    """An undirected link between two located nodes."""

    source: str = Field(description="Public key")
    target: str = Field(description="Public key")
    status: PathStatus
    packet_count: int
    forward_count: int = Field(description="Packets from source to target")
    reverse_count: int = Field(description="Packets from target to source")
    snr_avg: Optional[float] = Field(
        None, description="Average SNR; only known where an observer heard the link"
    )
    last_seen: datetime


class TopologyLinks(BaseModel):
    """Links for the topology map."""

    days: int
    min_packets: int
    items: list[TopologyLink]
    hidden_count: int = Field(
        description="Busy enough links omitted as unresolved or without a location"
    )

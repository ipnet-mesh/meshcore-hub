"""SQLAlchemy database models."""

from meshcore_hub.common.models.base import Base, TimestampMixin
from meshcore_hub.common.models.activity_stats import (
    ActivityDay,
    ActivityHourly,
    NodeActivityDaily,
)
from meshcore_hub.common.models.node import Node
from meshcore_hub.common.models.node_tag import NodeTag
from meshcore_hub.common.models.message import Message
from meshcore_hub.common.models.advertisement import Advertisement
from meshcore_hub.common.models.trace_path import TracePath
from meshcore_hub.common.models.telemetry import Telemetry
from meshcore_hub.common.models.event_log import EventLog
from meshcore_hub.common.models.raw_packet import RawPacket
from meshcore_hub.common.models.user_profile import UserProfile
from meshcore_hub.common.models.user_profile_node import UserProfileNode
from meshcore_hub.common.models.event_observer import EventObserver, add_event_observer
from meshcore_hub.common.models.channel import Channel, ChannelVisibility
from meshcore_hub.common.models.packet_path_hop import PacketPathHop
from meshcore_hub.common.models.path_stats import (
    ObserverLinkDaily,
    PathHashObserverDaily,
    PathHopDaily,
    PathLinkDaily,
    PathNodeDaily,
)
from meshcore_hub.common.models.route import Route, RouteVisibility
from meshcore_hub.common.models.route_node import RouteNode
from meshcore_hub.common.models.route_observer import RouteObserver
from meshcore_hub.common.models.route_recent_match import (
    ROUTE_RECENT_MATCHES_LIMIT,
    RouteRecentMatch,
)
from meshcore_hub.common.models.route_result import (
    RouteResult,
    RouteQuality,
    RouteState,
)
from meshcore_hub.common.models.route_result_history import RouteResultHistory

__all__ = [
    "Base",
    "TimestampMixin",
    "ActivityDay",
    "ActivityHourly",
    "NodeActivityDaily",
    "Node",
    "NodeTag",
    "Message",
    "Advertisement",
    "TracePath",
    "Telemetry",
    "EventLog",
    "RawPacket",
    "UserProfile",
    "UserProfileNode",
    "EventObserver",
    "add_event_observer",
    "Channel",
    "ChannelVisibility",
    "PacketPathHop",
    "PathHashObserverDaily",
    "PathHopDaily",
    "PathLinkDaily",
    "PathNodeDaily",
    "ObserverLinkDaily",
    "Route",
    "RouteVisibility",
    "RouteNode",
    "RouteObserver",
    "RouteRecentMatch",
    "ROUTE_RECENT_MATCHES_LIMIT",
    "RouteResult",
    "RouteResultHistory",
    "RouteQuality",
    "RouteState",
]
